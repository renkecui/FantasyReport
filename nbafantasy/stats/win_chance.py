import random
from datetime import datetime, timezone
from typing import Dict, List, Optional
from zoneinfo import ZoneInfo

from ..models.categories import Categories
from ..models.league_data import LeagueData
from ..models.player import Player


class WinChance:
    """Each team's chance to win its matchup in the week in progress, for the Weekly page.

    Starts from the 9 category totals so far this week, adds an estimate of the rest of the week
    and plays that rest out many times (a Monte Carlo simulation), counting how often each team wins
    more categories. A matchup tied on categories counts half for each team (the league's
    tiebreaker isn't known here).

    The rest of the week: every NBA game a team's players have that isn't over yet. A game under way
    counts for the share of it still to play, estimated from its start time (GAME_MINUTES). Each day,
    the players with a game fill the starting slots, most minutes first, up to the number of
    starting slots, so a team gets credit for setting its lineup rather than only for today's
    starters. Players on IR, out or suspended don't play. Each game adds the player's season
    per-game averages, times the chance he plays it (PLAYS: rest days, small injuries; less for
    day-to-day players), with the spread of a game's stats (VARIANCE) and of playing or not. Before
    the week starts it's averages only; once every game is over it is 0%, 50% or 100%.

    The same inputs give the same numbers (a fixed random seed), so an update that changes nothing
    publishes nothing."""

    ZONE = ZoneInfo("America/New_York")  # the league's days are New York days
    SIMULATIONS = 10000
    GAME_MINUTES = 150  # about how long an NBA game takes from its start time to the end
    NOT_PLAYING_SLOTS = frozenset({"BE", "IR"})
    NOT_PLAYING_STATUS = frozenset({"O", "OUT", "IR", "SUSP", "SSPD"})
    PLAYS = {"": 0.9, "DTD": 0.6}  # chance a player plays a scheduled game, by injury status
    # Game-to-game spread of a player's stat, as variance ÷ mean of one game (1 = Poisson). Points
    # come in twos and threes and swing more; steals and blocks are close to Poisson.
    VARIANCE = {"3PM": 1.2, "REB": 1.3, "AST": 1.4, "STL": 1.1, "BLK": 1.3, "TO": 1.2, "PTS": 2.5,
                "FGA": 1.5, "FTA": 1.8}
    COUNTING = ("3PM", "REB", "AST", "STL", "BLK", "TO", "PTS")
    SHOOTING = {"FG%": ("FGM", "FGA"), "FT%": ("FTM", "FTA")}

    def __init__(self, data: LeagueData, now: Optional[datetime] = None, simulations=SIMULATIONS):
        self.data = data
        self.now = now or datetime.now(timezone.utc)
        self.simulations = simulations

    def payload(self) -> dict:
        """{"week", "simulations", "teams": {team: {"win": 0.62,
        "categories": {cat: 0.71, ...}, "projected": {cat: value, ...}}}}, or {} when no week is
        in progress or the NBA schedule is missing."""
        week = next((w for w in self.data.weeks if not w.final), None)
        dates = next((f for f in self.data.fantasy_weeks if week and f["number"] == week.number), None)
        if not week or not dates or not self.data.nba_games:
            return {}
        rng = random.Random(f"win-chance-{week.number}")  # str seeds are stable across runs
        slots = self._starting_slots()
        rest = {team: self._rest_of_week(team, dates, slots) for team in self.data.teams}
        teams = {}
        for row in week.rows:
            other = next((r for r in week.rows if r.team == row.opponent and r.opponent == row.team), None)
            if not other or row.team in teams:
                continue
            a, b = self._simulate(row.stats, rest[row.team], other.stats, rest[other.team], rng)
            a["projected"] = self._expected(row.stats, rest[row.team])
            b["projected"] = self._expected(other.stats, rest[other.team])
            teams[row.team], teams[other.team] = a, b
        return {"week": week.number, "simulations": self.simulations,
                "teams": {t: teams[t] for t in self.data.teams if t in teams}}

    # ---------------------------------------------------------------- the rest of the week
    def _starting_slots(self):
        """Starting slots in the league's lineup: the most players any team has in them now."""
        return max((sum(p.slot not in self.NOT_PLAYING_SLOTS for p in r.players)
                    for r in self.data.rosters.values()), default=0)

    def _games_left(self, dates):
        """{NY date: {NBA team: share of its game still to play}} for the games this week that aren't
        over: 1.0 before the start, then down to 0 over GAME_MINUTES."""
        today = self.now.astimezone(self.ZONE).date().isoformat()
        out: Dict[str, Dict[str, float]] = {}
        for g in self.data.nba_games:
            start = datetime.fromisoformat(g["start"].replace("Z", "+00:00"))
            day = start.astimezone(self.ZONE).date().isoformat()
            if not dates["start"] <= day <= dates["end"]:
                continue
            # a game with only its day set hasn't started until its day is over
            if g.get("tbd"):
                left = 1.0 if day >= today else 0.0
            else:
                minutes = (self.now - start).total_seconds() / 60
                left = min(1.0, max(0.0, 1 - minutes / self.GAME_MINUTES))
            if left:
                out.setdefault(day, {}).update({g["away"]: left, g["home"]: left})
        return out

    def _rest_of_week(self, team, dates, slots) -> Dict[str, List[float]]:
        """{stat: [mean, variance]} of the team's totals from what is left of the week's games."""
        roster = self.data.rosters.get(team)
        players = [p for p in (roster.players if roster else []) if self._available(p)]
        players.sort(key=lambda p: (-p.stats.get("MIN", 0), p.name))
        stats = Categories.PLAYER_STATS
        rest = {s: [0.0, 0.0] for s in stats}
        for day, nba_teams in sorted(self._games_left(dates).items()):
            for p in [p for p in players if p.nba_team in nba_teams][:slots]:
                q = self.PLAYS.get(p.status, self.PLAYS[""])
                left = nba_teams[p.nba_team]
                for s in stats:
                    per_game = max(0.0, float(p.stats.get(s, 0)))
                    rest[s][0] += left * q * per_game
                    # a game's spread if he plays, plus the spread of playing (q) or not
                    rest[s][1] += left * (q * self.VARIANCE.get(s, 1.0) * per_game + q * (1 - q) * per_game ** 2)
        return rest

    def _available(self, p: Player):
        return p.slot != "IR" and p.status.upper() not in self.NOT_PLAYING_STATUS

    # ---------------------------------------------------------------- the simulation
    def _simulate(self, so_far_a, rest_a, so_far_b, rest_b, rng):
        """Both teams' {"win", "categories"} after playing the rest of the week out many times."""
        cats = Categories.ALL
        cat_wins = {c: 0.0 for c in cats}
        wins = 0.0
        attempts_a = self._attempts_so_far(so_far_a, rest_a)
        attempts_b = self._attempts_so_far(so_far_b, rest_b)
        for _ in range(self.simulations):
            final_a = self._play(so_far_a, rest_a, attempts_a, rng)
            final_b = self._play(so_far_b, rest_b, attempts_b, rng)
            won = lost = 0
            for c in cats:
                score = self._compare(c, final_a[c], final_b[c])
                cat_wins[c] += score
                won += score == 1
                lost += score == 0
            wins += 1.0 if won > lost else 0.5 if won == lost else 0.0
        n = self.simulations
        # 4 decimals: 9,996 wins in 10,000 must not round to a certain 1.0
        a = {"win": round(wins / n, 4), "categories": {c: round(cat_wins[c] / n, 4) for c in cats}}
        b = {"win": round(1 - wins / n, 4), "categories": {c: round(1 - cat_wins[c] / n, 4) for c in cats}}
        return a, b

    @staticmethod
    def _compare(cat, a, b):
        """1 if a wins the category, 0.5 for a tie, 0 if b wins."""
        if a == b:
            return 0.5
        return 1.0 if (a < b) == Categories.lower_is_better(cat) else 0.0

    @classmethod
    def _attempts_so_far(cls, so_far, rest):
        """Estimated field-goal and free-throw attempts so far this week. The matchup only has the
        percentages, so the attempts are scaled from the points so far with the ratio of attempts to
        points in the rest-of-week estimate (no games left: the exact percentage stays)."""
        pts = rest["PTS"][0]
        return {att: so_far.get("PTS", 0) * rest[att][0] / pts if pts else 0.0
                for _, att in cls.SHOOTING.values()}

    @classmethod
    def _play(cls, so_far, rest, attempts, rng):
        """One possible end of the week: {category: final value}."""
        out = {}
        for c in cls.COUNTING:
            mean, var = rest[c]
            extra = max(0.0, rng.gauss(mean, var ** 0.5)) if var else mean
            out[c] = so_far.get(c, 0) + round(extra)
        for c, (made, att) in cls.SHOOTING.items():
            mean_att, var_att = rest[att]
            pct_now = so_far.get(c, 0)
            if not mean_att:
                out[c] = round(pct_now, 4)
                continue
            rate = rest[made][0] / mean_att
            new_att = max(0.0, rng.gauss(mean_att, var_att ** 0.5))
            new_made = min(new_att, max(0.0, rng.gauss(new_att * rate, (new_att * rate * (1 - rate)) ** 0.5)))
            total_att = attempts[att] + new_att
            out[c] = round((pct_now * attempts[att] + new_made) / total_att, 4) if total_att else round(pct_now, 4)
        return out

    @classmethod
    def _expected(cls, so_far, rest):
        """The expected final category totals: score so far plus the mean rest-of-week estimate."""
        out = {c: round(float(so_far.get(c, 0)) + rest[c][0], 1) for c in cls.COUNTING}
        attempts = cls._attempts_so_far(so_far, rest)
        for c, (made, att) in cls.SHOOTING.items():
            mean_att = rest[att][0]
            pct_now = float(so_far.get(c, 0))
            total_att = attempts[att] + mean_att
            out[c] = round((pct_now * attempts[att] + rest[made][0]) / total_att, 4) \
                if total_att else round(pct_now, 4)
        return {c: out[c] for c in Categories.ALL}
