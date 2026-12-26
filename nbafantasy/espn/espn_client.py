import json
import urllib.request
from dataclasses import replace
from datetime import datetime, timezone
from itertools import combinations
from typing import Dict
from zoneinfo import ZoneInfo

from ..common.logger import Logger
from ..common.retry_policy import RetryPolicy
from ..common.sync_error import SyncError
from ..models.categories import Categories
from ..models.league_data import LeagueData
from ..models.matchup_row import MatchupRow
from ..models.player import Player
from ..models.player_week import PlayerWeek
from ..models.team_player_week import TeamPlayerWeek
from ..models.team_roster import TeamRoster
from ..models.week import Week
from .live_totals import LiveTotals
from .nba_season import NbaSeason
from .starter_days import StarterDays


class EspnClient:
    """Reads one ESPN fantasy basketball league into a LeagueData."""

    POSITIONS = ("PG", "SG", "SF", "PF", "C")
    HEALTHY = (None, "ACTIVE", "NORMAL")
    STATUS_ABBR = {"DAY_TO_DAY": "DTD", "OUT": "O", "INJURY_RESERVE": "IR", "SUSPENSION": "SUSP"}
    FINISHED = ("HOME", "AWAY", "TIE")
    SCHEDULE_DAYS = 8  # NBA games kept from today on: today's for the Teams page, the week ahead for later
    FREE_AGENT_COUNT = 100  # enough choices for category and schedule fits without bloating league.json
    # Public: ESPN's fantasy basketball game, including the season it currently runs (currentSeasonId).
    GAME_URL = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/fba"
    # The week in progress: mLiveScoring adds ESPN's live score (cumulativeScoreLive), which counts
    # games still being played; the plain matchup score (cumulativeScore) can lag by hours.
    LIVE_VIEWS = ["mMatchupScore", "mScoreboard", "mLiveScoring"]
    # ESPN's stat ids for the 9 categories in a matchup score (as espn_api's basketball STATS_MAP)
    CATEGORY_IDS = {"19": "FG%", "20": "FT%", "17": "3PM", "6": "REB", "3": "AST", "2": "STL",
                    "1": "BLK", "11": "TO", "0": "PTS"}

    ZONE = ZoneInfo("America/New_York")

    def __init__(self, config, retry=None, current_season=None, previous=None, today=None):
        """previous: the last published league (website.PublishedLeague) or None. Unless today's full
        refresh hasn't happened yet, its finished weeks, draft order and season are reused instead
        of asked from ESPN again. today: the New York date, "2026-12-03" (default: now)."""
        self.config = config
        self.retry = retry or RetryPolicy()
        self._current_season = current_season or self._espn_current_season
        self.previous = previous
        self.today = today or datetime.now(self.ZONE).date().isoformat()
        self.year = 0  # the season being read, set by fetch()
        self._live_source = "matchup"  # which ESPN score the week in progress came from: "live" or "matchup"

    # ---------------------------------------------------------------- public
    def fetch(self) -> LeagueData:
        """All weekly matchups plus every team's current roster. Raises SyncError on failure."""
        try:
            return self.retry.run("Getting ESPN data", self._fetch)
        except SyncError:
            raise
        except Exception as e:
            if type(e).__name__ == "ESPNAccessDenied" or "HTTP 401" in str(e):
                raise SyncError(f"ESPN refused the request ({e}). Your ESPN cookies probably expired; "
                                f"get fresh ones (docs/SETUP.md step 2) and update the ESPN_S2 / SWID secrets (or config.json).")
            raise SyncError(f"Could not get ESPN data ({e}). Nothing was published.")

    # ---------------------------------------------------------------- internals
    def season_year(self) -> int:
        """season_year from the settings, or else the season ESPN says is current (2027 = 2026-27)."""
        if self.config.season_year:
            return self.config.season_year
        year = self._current_season()
        if not isinstance(year, int) or year < 2000:
            raise SyncError(f"ESPN didn't say which season is current (got {year!r}). Set season_year.")
        return year

    @classmethod
    def _espn_current_season(cls):
        req = urllib.request.Request(cls.GAME_URL, headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as res:
            return json.load(res).get("currentSeasonId")

    def _connect(self, draft=True):
        """espn_api's League, read like League(...) does, but skipping the draft when draft is False
        (one request fewer; the draft order is reused from the last published league)."""
        from espn_api.basketball import League
        from espn_api.basketball.box_score import get_box_scoring_type_class

        kw = {"league_id": self.config.league_id, "year": self.year, "fetch_league": False}
        if self.config.has_cookies:
            kw.update(espn_s2=self.config.espn_s2, swid=self.config.swid)
        league = League(**kw)
        if draft:
            league.fetch_league()
        else:
            league._fetch_teams(league._fetch_league())
            league.BoxScoreClass = get_box_scoring_type_class(league.settings.scoring_type)
        return league

    def _reusable(self):
        """The last published league if this update may reuse it, else None (a full refresh)."""
        prev = self.previous
        if prev and prev.reusable(self.today, self.config.season_year):
            return prev
        return None

    def _fetch(self):
        prev = self._reusable()
        self.year = prev.season_year if prev else self.season_year()
        league = self._connect(draft=prev is None)
        names = {t.team_id: t.team_name.strip() for t in league.teams}
        if prev and sorted(prev.teams) != sorted(names.values()):
            prev = None  # a team was renamed (or added): read everything again
            league._fetch_draft()
        current = league.currentMatchupPeriod
        known = prev.final_weeks() if prev else {}
        live = self._live_schedule(league, current) if current >= 1 else []
        weeks = [known[mp] if mp < current and mp in known else self._week(league, names, mp, current, live)
                 for mp in range(1, current + 1)]
        season = self._nba_season(league)
        today_starters = StarterDays.parse_starters(live, names)  # today's starters, from the same answer
        starters = self._starter_lineups(league, names, current, season["nba_games"], prev)
        saved_lineups = self._saved_starter_lineups(
            league, names, current, season["nba_games"], today_starters)
        today = {team: [pid for pid, _ in s] for team, s in today_starters.items()}
        # Rosters come with the League object, so every team's roster costs no extra request.
        # Each player's games this season take one more request for all of them (plus the players
        # who started this week and were dropped since).
        extra = set(starters["ids"] if starters else ()) | {
            pid for lineup in saved_lineups.values() for ids in lineup.values() for pid in ids}
        # Finished box scores identify everyone whose stats counted, including players dropped or
        # traded since. Their cards provide the individual game lines for best performances.
        extra.update(p.player_id for week in weeks for players in week.players.values() for p in players
                     if p.player_id)
        cards, card_names, card_teams, card_meta = self._player_cards(league, extra_ids=sorted(extra))
        nba_teams = {p.playerId: p.proTeam for team in league.teams for p in team.roster}
        nba_teams.update(card_teams)
        scheduled = self._scheduled_starter_games(starters, saved_lineups, season["nba_games"], nba_teams)
        if weeks:
            self._catch_up_live_week(weeks[-1], league, starters, today, cards)
        player_weeks = self._player_weeks(league, current, cards)
        if weeks and not weeks[-1].final:
            lineups = self._week_lineups(league, starters, today)
            weeks[-1].players = self._team_players_from_lineups(lineups, cards, card_names) \
                or self._current_team_players(league, names, current, player_weeks)
        self._attach_performances(weeks, player_weeks)
        rosters = {names[t.team_id]: self._roster(names[t.team_id], t, player_weeks, card_meta)
                   for t in league.teams}
        order = [names[t.team_id] for t in sorted(league.teams, key=lambda t: t.team_id)]
        player_names = {p.playerId: p.name for t in league.teams for p in t.roster}
        player_names.update(card_names)
        regular_season, playoff_teams = self.league_settings(league)
        return LeagueData(teams=order, weeks=weeks, rosters=rosters,
                          free_agents=self._free_agents(league), season_year=self.year,
                          draft_order=prev.draft_order if prev else self.draft_order(league, names),
                          standings=self.standings_order(league, names),
                          refreshed_on=prev.refreshed_on if prev else self.today,
                          starter_games=self._starter_games(starters, cards, current,
                                                            today=(league.scoringPeriodId, today_starters),
                                                            player_names=player_names, scheduled=scheduled,
                                                            nba_teams=nba_teams),
                          nba_schedule=self._nba_schedule(league),
                          regular_season_weeks=regular_season, playoff_team_count=playoff_teams,
                          future_matchups=self.future_matchups(league, names, current, regular_season),
                          **season)

    @staticmethod
    def draft_order(league, names):
        """Team names in first-round pick order, or [] if the league hasn't drafted."""
        first = sorted((p for p in getattr(league, "draft", None) or []
                        if p.round_num == 1 and p.team is not None and p.round_pick is not None),
                       key=lambda p: p.round_pick)
        order = [names.get(p.team.team_id) for p in first]
        return [t for t in order if t] if len(set(order)) == len(order) else []

    @staticmethod
    def standings_order(league, names):
        """Team names in ESPN's standings order, including the league's configured tiebreakers.
        Fall back to team-id order if an older espn-api object has no complete standings answer."""
        teams = [names.get(t.team_id) for t in league.teams]
        teams = [t for t in teams if t]
        standings = getattr(league, "standings", None)
        ranked = standings() if callable(standings) else []
        order = [names.get(t.team_id) for t in ranked]
        order = [t for t in order if t]
        return order if len(order) == len(teams) and len(set(order)) == len(order) else teams

    @staticmethod
    def league_settings(league):
        """(regular-season matchup periods, playoff teams), or zeros for an older ESPN answer."""
        settings = getattr(league, "settings", None)
        try:
            return int(settings.reg_season_count), int(settings.playoff_team_count)
        except (AttributeError, TypeError, ValueError):
            return 0, 0

    @classmethod
    def future_matchups(cls, league, names, current, regular_season):
        """The already-loaded ESPN schedule after `current`, one entry per matchup.

        espn-api stores each team's schedule in matchup-period order but doesn't keep the period
        number on a Matchup. Requiring both teams' entry at the same index to describe the same
        pair prevents a bye or incomplete schedule from shifting later matchups into a wrong week.
        """
        teams = {t.team_id: t for t in getattr(league, "teams", [])}

        def team_id(value):
            return getattr(value, "team_id", value) or 0

        def pair_at(team, week):
            schedule = getattr(team, "schedule", None) or []
            if len(schedule) < week:
                return None
            match = schedule[week - 1]
            pair = frozenset((team_id(getattr(match, "home_team", 0)),
                              team_id(getattr(match, "away_team", 0))))
            return pair if len(pair) == 2 and team.team_id in pair else None

        out = []
        for week in range(current + 1, regular_season + 1):
            seen = set()
            for team_id_value, team in teams.items():
                pair = pair_at(team, week)
                if not pair or pair in seen:
                    continue
                other_id = next((i for i in pair if i != team_id_value), 0)
                other = teams.get(other_id)
                if not other or pair_at(other, week) != pair:
                    continue
                seen.add(pair)
                if team_id_value in names and other_id in names:
                    out.append({"week": week, "team": names[team_id_value], "opponent": names[other_id]})
        return out

    def _nba_season(self, league):
        """{"nba_games", "fantasy_weeks"} for the Schedule page; empty if ESPN didn't send the schedule."""
        try:
            from espn_api.basketball.constant import PRO_TEAM_MAP
            games = NbaSeason.games(league.pro_schedule, PRO_TEAM_MAP)
            periods = getattr(getattr(league, "settings", None), "matchup_periods", None)
            return {"nba_games": games, "fantasy_weeks": NbaSeason.fantasy_weeks(games, periods)}
        except Exception as e:  # a nice-to-have: never fail the whole update for it
            Logger().warning(f"Couldn't read the NBA season schedule from ESPN ({e}); the Schedule page will be empty.")
            return {"nba_games": [], "fantasy_weeks": []}

    def _nba_schedule(self, league):
        """The NBA games from today on (see nba_schedule); empty if ESPN didn't send the schedule."""
        try:
            from espn_api.basketball.constant import PRO_TEAM_MAP
            return self.nba_schedule(league.pro_schedule, league.scoringPeriodId, PRO_TEAM_MAP)
        except Exception as e:  # a nice-to-have: never fail the whole update for it
            Logger().warning(f"Couldn't read the NBA schedule from ESPN ({e}); the website won't show today's games.")
            return {}

    @classmethod
    def nba_schedule(cls, pro_schedule, today, team_abbr, days=SCHEDULE_DAYS):
        """{team: [{"start", "opp", "home"}]} for the games in the next `days` scoring periods (days),
        starting with today's.

        pro_schedule: espn_api League.pro_schedule, {proTeamId: {"<scoring period>": [game, ...]}},
        where a game has "date" (ms since 1970), "homeProTeamId", "awayProTeamId" and "startTimeTBD".
        today: the current scoring period. team_abbr: {proTeamId: "ORL", ...}."""
        out = {}
        for team_id, periods in (pro_schedule or {}).items():
            team = team_abbr.get(team_id)
            if not team or team == "FA":
                continue
            games = []
            for period, entries in (periods or {}).items():
                if not str(period).isdigit() or not today <= int(period) < today + days:
                    continue
                for g in entries or []:
                    home = g.get("homeProTeamId") == team_id
                    opp = team_abbr.get(g.get("awayProTeamId") if home else g.get("homeProTeamId"))
                    if opp and g.get("date"):
                        start = datetime.fromtimestamp(g["date"] / 1000, timezone.utc)
                        game = {"start": start.isoformat(timespec="minutes").replace("+00:00", "Z"),
                                "opp": opp, "home": home}
                        if g.get("startTimeTBD"):
                            game["tbd"] = True  # the day is set, the time isn't yet
                        games.append(game)
            if games:
                out[team] = sorted(games, key=lambda x: x["start"])
        return out

    def _live_schedule(self, league, current):
        """ESPN's matchups of the week in progress with their live scores and today's lineups
        (the "schedule" of its answer)."""
        filters = {"schedule": {"filterMatchupPeriodIds": {"value": [current]}}}
        data = league.espn_request.league_get(
            params={"view": self.LIVE_VIEWS, "scoringPeriodId": league.current_week},
            headers={"x-fantasy-filter": json.dumps(filters)})
        return data.get("schedule") or []

    def _week(self, league, names, mp, current, live=None):
        week = Week(number=mp, final=mp < current)
        if not week.final:
            return self._live_week(week, names, live or [])
        winners = {}
        for m in league.scoreboard(mp):
            if m.home_team and m.away_team:
                winners[(m.home_team.team_id, m.away_team.team_id)] = m.winner
        for box in league.box_scores(matchup_period=mp):
            h = getattr(box.home_team, "team_id", box.home_team)
            a = getattr(box.away_team, "team_id", box.away_team)
            for side, team_id in (("home", h), ("away", a)):
                if team_id in names:
                    week.players[names[team_id]] = self._box_players(getattr(box, f"{side}_lineup", None) or [])
            if not h or not a:
                continue  # bye
            win = winners.get((h, a), box.winner)
            final = win in self.FINISHED
            for side, me, opp in (("home", h, a), ("away", a, h)):
                week.rows.append(self._matchup_row(box, side, names[me], names[opp], win, final))
        return week

    def _live_week(self, week, names, schedule):
        """The week in progress from ESPN's live matchup scores; "Live" whatever ESPN says of a winner."""
        live_sides = 0
        for m in schedule:
            h, a = (m.get("home") or {}), (m.get("away") or {})
            if not names.get(h.get("teamId")) or not names.get(a.get("teamId")):
                continue  # bye
            for me, opp in ((h, a), (a, h)):
                score, is_live = self.live_score(me)
                live_sides += is_live
                week.rows.append(MatchupRow(
                    team=names[me["teamId"]], opponent=names[opp["teamId"]], cat_wins=score["wins"],
                    cat_losses=score["losses"], cat_ties=score["ties"], result="Live",
                    stats={c: score["stats"].get(c, 0) for c in Categories.ALL}))
        self._live_source = "live" if live_sides else "matchup"
        return week

    @classmethod
    def live_score(cls, side):
        """({"wins", "losses", "ties", "stats": {category: value}}, from_live) for one side of a
        matchup: ESPN's live score where it sent one, else its matchup score."""
        base = side.get("cumulativeScore") or {}
        live = side.get("cumulativeScoreLive") or {}
        by_stat = live.get("scoreByStat") or base.get("scoreByStat") or {}
        pick = lambda k: live[k] if live.get(k) is not None else base.get(k) or 0
        stats = {cls.CATEGORY_IDS[k]: (v or {}).get("score") or 0 for k, v in by_stat.items() if k in cls.CATEGORY_IDS}
        return ({"wins": pick("wins"), "losses": pick("losses"), "ties": pick("ties"), "stats": stats},
                bool(live))

    def _catch_up_live_week(self, week, league, starters, today, cards):
        """Where ESPN's score of the week in progress is behind the players' games, use the totals
        of the games the starters played (LiveTotals). Needs every day's lineup so far."""
        source = self._live_source
        if week.final or not week.rows:
            return
        lineups = self._week_lineups(league, starters, today)
        if lineups is None or not cards:
            Logger().info(f"Week {week.number} score: ESPN's {source} score "
                          "(the starters' games couldn't be added up to check it).")
            return
        replaced = LiveTotals.apply(week, LiveTotals.team_totals(lineups, cards))
        if replaced:
            Logger().info(f"Week {week.number} score: ESPN's {source} score was behind the games played; "
                          f"used the starters' games instead for {', '.join(replaced)}.")
        else:
            Logger().info(f"Week {week.number} score: ESPN's {source} score is up to date.")

    @staticmethod
    def _week_lineups(league, starters, today):
        """{scoring period: {team: [playerId]}} for every day of the week so far, today included,
        or None if a day's lineup is missing."""
        if not starters or not today:
            return None
        sd = starters["days"]
        by_day = dict(starters["reused_lineups"])
        for period, lineup in starters["lineups"].items():
            by_day[sd.day(period)] = lineup
        out = {}
        for period in sd.finished_periods():
            if sd.day(period) not in by_day:
                return None
            out[period] = by_day[sd.day(period)]
        last = sd.last_period()
        if last is None or league.scoringPeriodId <= last:  # not a day after the final week's end
            out[league.scoringPeriodId] = today
        return out

    def _matchup_row(self, box, side, team, opponent, win, final):
        stats = getattr(box, f"{side}_stats") or {}
        if not final:
            result = "Live"
        elif win == "TIE":
            result = "T"
        else:
            result = "W" if win.lower() == side else "L"
        return MatchupRow(
            team=team, opponent=opponent,
            cat_wins=getattr(box, f"{side}_wins"), cat_losses=getattr(box, f"{side}_losses"),
            cat_ties=getattr(box, f"{side}_ties"), result=result,
            stats={c: (stats.get(c) or {}).get("value", 0) for c in Categories.ALL})

    @staticmethod
    def _card_metadata(wrap, card):
        """Roster percentage and acquisition context that espn-api parses but does not expose."""
        raw = wrap if isinstance(wrap, dict) else {}
        inner = raw.get("player") or (raw.get("playerPoolEntry") or {}).get("player") or raw
        ownership = inner.get("ownership") or {}
        percent = ownership.get("percentOwned")
        try:
            percent = float(percent) if percent is not None else None
        except (TypeError, ValueError):
            percent = None

        acquired = raw.get("acquisitionDate") or (raw.get("playerPoolEntry") or {}).get("acquisitionDate")
        dates = []
        try:
            if acquired is not None:
                dates.append(int(acquired))
        except (TypeError, ValueError):
            pass
        player_id = int(getattr(card, "playerId", 0) or 0)
        for transaction in getattr(card, "transactions", None) or []:
            if getattr(transaction, "status", None) != "EXECUTED":
                continue
            relevant = any(int(getattr(item, "playerId", 0) or 0) == player_id
                           and getattr(item, "type", None) in ("ADD", "TRADE")
                           for item in getattr(transaction, "items", None) or [])
            try:
                if relevant and getattr(transaction, "date", None) is not None:
                    dates.append(int(transaction.date))
            except (TypeError, ValueError):
                pass
        return {
            "percent_rostered": percent,
            "acquired_at": max(dates) if dates else None,
            "acquisition_type": str(getattr(card, "acquisitionType", "") or ""),
        }

    def _player_cards(self, league, extra_ids=()):
        """Stats, names, NBA teams and roster context for rostered players and `extra_ids`, from
        ESPN's player cards (one request). Empty mappings if ESPN won't give them."""
        ids = list(dict.fromkeys([p.playerId for t in league.teams for p in t.roster] + list(extra_ids)))
        if not ids:
            return {}, {}, {}, {}
        try:
            wraps = []
            raw_request = getattr(getattr(league, "espn_request", None), "get_player_card", None)
            if callable(raw_request):
                raw = raw_request(ids, getattr(league, "finalScoringPeriod", 0)) or {}
                wraps = raw.get("players") or []
                from espn_api.basketball.player import Player as EspnPlayer
                cards = [EspnPlayer(wrap, self.year, getattr(league, "pro_schedule", None),
                                    player_map=getattr(league, "player_map", None),
                                    get_team_data=getattr(league, "get_team_data", None))
                         for wrap in wraps]
            else:  # small fake leagues in tests, and compatibility with older espn-api objects
                cards = league.player_info(playerId=ids)
        except Exception as e:  # a nice-to-have: never fail the whole update for it
            Logger().warning(f"Couldn't get players' game-by-game stats from ESPN ({e}); "
                             "the website shows season stats only.")
            return {}, {}, {}, {}
        cards = cards if isinstance(cards, list) else [cards] if cards else []
        wraps_by_id = {int(w.get("id") or 0): w for w in wraps if isinstance(w, dict)}
        return ({c.playerId: c.stats or {} for c in cards},
                {c.playerId: c.name for c in cards if getattr(c, "name", None)},
                {c.playerId: c.proTeam for c in cards if getattr(c, "proTeam", None)},
                {c.playerId: self._card_metadata(wraps_by_id.get(int(c.playerId), {}), c) for c in cards})

    @staticmethod
    def _box_players(lineup):
        """The players and applied totals in one completed ESPN matchup-period lineup."""
        out, seen = [], set()
        for player in lineup:
            pid = int(getattr(player, "playerId", 0) or 0)
            name = str(getattr(player, "name", "") or "")
            key = pid or name
            if not key or key in seen:
                continue
            seen.add(key)
            raw = getattr(player, "points_breakdown", None) or {}
            totals = {stat: float(raw.get(stat) or 0) for stat in Categories.PLAYER_STATS}
            games = int(raw.get("GP") or 0)
            if not games and any(totals.values()):
                games = 1  # ESPN's matchup breakdown does not always include GP
            out.append(TeamPlayerWeek(player_id=pid, name=name, games=games, totals=totals))
        return out

    @staticmethod
    def _team_players_from_lineups(lineups, cards, names):
        """Players' games that counted in this week's daily starting lineups, grouped by team."""
        if not lineups or not cards:
            return {}
        sums = {}
        for period, teams in lineups.items():
            for team, ids in teams.items():
                by_player = sums.setdefault(team, {})
                for pid in ids:
                    game = ((cards.get(pid) or {}).get(str(period)) or {}).get("total") or {}
                    if not (game.get("GP") or game.get("MIN")):
                        continue
                    stats = {s: float(game.get(s) or 0) for s in Categories.PLAYER_STATS}
                    player = by_player.setdefault(pid, {"games": 0,
                                                        "totals": {s: 0.0 for s in Categories.PLAYER_STATS},
                                                        "performances": []})
                    player["games"] += 1
                    for stat in Categories.PLAYER_STATS:
                        player["totals"][stat] += stats[stat]
                    player["performances"].append({"period": int(period), "stats": stats})
        return {team: [TeamPlayerWeek(player_id=pid, name=names.get(pid, ""), games=p["games"],
                                     totals=p["totals"], performances=p["performances"])
                       for pid, p in players.items()]
                for team, players in sums.items()}

    @staticmethod
    def _current_team_players(league, names, current, player_weeks):
        """Fallback for a live week when ESPN's daily lineups could not be read."""
        out = {}
        for team in league.teams:
            players = []
            for player in team.roster:
                week = (player_weeks.get(player.playerId) or {}).get(current)
                if week:
                    players.append(TeamPlayerWeek(player_id=player.playerId, name=player.name,
                                                  games=week.games, totals=week.totals,
                                                  performances=week.performances))
            out[names[team.team_id]] = players
        return out

    def _player_weeks(self, league, current, cards):
        """{playerId: {week: PlayerWeek}} from the player cards."""
        periods = {mp: league.matchup_ids.get(mp, []) for mp in range(1, current + 1)}
        return {pid: self.group_games(stats, periods) for pid, stats in cards.items()}

    @staticmethod
    def _performance_partition(players, performances):
        """Disjoint game-line subsets matching each fantasy team's applied totals for one player.

        A midweek trade can put the same player in two teams' box scores. Matching the seven
        counting categories lets each NBA game stay with the fantasy team that actually received
        it. An unmatched ESPN response safely yields no performances instead of a wrong record.
        """
        def matches(player, picked):
            if len(picked) != player.games:
                return False
            return all(abs(sum(float(game["stats"].get(stat) or 0) for game in picked)
                               - float(player.totals.get(stat) or 0)) < 1e-6
                       for stat in Categories.HIGHLIGHTS)

        def solve(index, available):
            if index == len(players):
                return []
            count = players[index].games
            for chosen in combinations(available, count):
                picked = [performances[i] for i in chosen]
                if not matches(players[index], picked):
                    continue
                rest = tuple(i for i in available if i not in chosen)
                answer = solve(index + 1, rest)
                if answer is not None:
                    return [picked, *answer]
            return None

        return solve(0, tuple(range(len(performances))))

    @classmethod
    def _attach_performances(cls, weeks, player_weeks):
        """Attach individual game lines to the team-player weekly totals ESPN already supplied."""
        for week in weeks:
            refs = {}
            for team, players in week.players.items():
                for index, player in enumerate(players):
                    if player.player_id and player.games and not player.performances:
                        refs.setdefault(player.player_id, []).append((team, index, player))
            for player_id, entries in refs.items():
                player_week = (player_weeks.get(player_id) or {}).get(week.number)
                if not player_week or not player_week.performances:
                    continue
                assigned = cls._performance_partition([entry[2] for entry in entries],
                                                      player_week.performances)
                if assigned is None:
                    continue
                for (team, index, player), performances in zip(entries, assigned):
                    week.players[team][index] = replace(player, performances=performances)

    def _starter_lineups(self, league, names, current, games, prev):
        """Who started on each finished day of the week in progress (StarterDays), as
        {"reused": {day: {team: games}}, "lineups": {period: {team: [playerId]}}, "ids": {playerId}}.
        Days already counted by the last published league are reused. None if it can't be read
        (the website then counts the current starters' games instead)."""
        try:
            opening = NbaSeason.opening_day(games)
            if not opening:
                return None
            sd = StarterDays(league, names, current, opening)
            known = prev.starter_days(current) if prev else {}
            known_lineups = prev.starter_lineups(current) if prev else {}
            # a day is reused only with its lineups too (LiveTotals adds up the starters' games)
            reused_days = [sd.day(p) for p in sd.finished_periods()
                           if sd.day(p) in known and sd.day(p) in known_lineups]
            reused = {d: known[d] for d in reused_days}
            reused_lineups = {d: known_lineups[d] for d in reused_days}
            lineups = {p: sd.lineups(p) for p in sd.finished_periods() if sd.day(p) not in reused}
            ids = {pid for day in list(lineups.values()) + list(reused_lineups.values())
                   for team in day.values() for pid in team}
            return {"days": sd, "reused": reused, "reused_lineups": reused_lineups, "lineups": lineups, "ids": ids}
        except Exception as e:  # a nice-to-have: never fail the whole update for it
            Logger().warning(f"Couldn't read this week's daily lineups from ESPN ({e}); "
                             "the Teams page counts the current starters' games instead.")
            return None

    @staticmethod
    def _saved_starter_lineups(league, names, current, games, today_starters):
        """Starting lineups saved on ESPN for today and the rest of this matchup week.

        Future lineups can change, so they are read on every update. A day ESPN does not return is
        omitted; the website then falls back to estimating that day from the current roster."""
        try:
            opening = NbaSeason.opening_day(games)
            if not opening:
                return {}
            sd = StarterDays(league, names, current, opening)
            today = league.scoringPeriodId
            lineups = {}
            if today_starters:
                lineups[today] = {team: [pid for pid, _ in entries]
                                  for team, entries in today_starters.items()}
            for period in sd.periods():
                if period <= today:
                    continue
                try:
                    lineups[period] = sd.lineups(period)
                except Exception as e:
                    Logger().warning(f"Couldn't read saved starting lineups for {sd.day(period)} from ESPN ({e}); "
                                     "the Teams page estimates that day from the current roster.")
            return lineups
        except Exception as e:  # the finished-day counts are still useful if plans cannot be read
            Logger().warning(f"Couldn't read saved starting lineups from ESPN ({e}); "
                             "the Teams page estimates games left from the current roster.")
            return {}

    @staticmethod
    def _scheduled_starter_games(starters, saved_lineups, games, nba_teams):
        """Games scheduled for every saved starting lineup this week, finished days included."""
        if not starters:
            return {}
        sd = starters["days"]
        lineups = dict(saved_lineups)
        for period, lineup in starters["lineups"].items():
            lineups[period] = lineup
        for period in sd.finished_periods():
            reused = starters["reused_lineups"].get(sd.day(period))
            if reused is not None:
                lineups[period] = reused
        return {sd.day(period): StarterDays.scheduled_counts(lineup, period, nba_teams, games)
                for period, lineup in sorted(lineups.items())}

    @staticmethod
    def _starter_games(starters, cards, current, today=None, player_names=None, scheduled=None,
                       nba_teams=None):
        """{"week", "days": {day: {team: games}}, "lineups": {day: {team: [playerId]}},
        "today": {"day", "played": {team: [{"slot", "name"}]},
                  "starters": {team: [{"slot", "name", "nba_team"}]}},
        "scheduled": {day: {team: games}}} (see LeagueData.starter_games), or {}
        without data. today: (today's scoring period, {team: [(playerId, lineupSlotId)]}) or None;
        player_names: {playerId: name} of the rostered players."""
        if not starters or (starters["lineups"] and not cards):
            return {}
        days, lineups = dict(starters["reused"]), dict(starters.get("reused_lineups") or {})
        if cards:
            # A reused day's lineup can't change, but its games are counted again from the latest
            # player cards (a game that finished late, a stat correction).
            periods = {starters["days"].day(p): p for p in starters["days"].finished_periods()}
            for day, lineup in lineups.items():
                if day in periods:
                    days[day] = StarterDays.counts(lineup, periods[day], cards)
        for period, lineup in starters["lineups"].items():
            day = starters["days"].day(period)
            days[day] = StarterDays.counts(lineup, period, cards)
            lineups[day] = lineup
        out = {"week": current, "days": dict(sorted(days.items())), "lineups": dict(sorted(lineups.items()))}
        if scheduled:
            out["scheduled"] = dict(sorted(scheduled.items()))
        period, starters_now = today or (None, None)
        if starters_now and period and (cards or nba_teams):
            out["today"] = {
                "day": starters["days"].day(period),
                "starters": StarterDays.starter_details(starters_now, player_names or {}, nba_teams or {})}
            if cards:  # kept for older website versions while the new script reaches every browser
                out["today"]["played"] = StarterDays.played_today(
                    starters_now, period, cards, player_names or {})
        return out

    @staticmethod
    def group_games(stats, periods) -> Dict[int, PlayerWeek]:
        """Sum a player's games into fantasy weeks.

        stats: espn_api Player.stats, where a game's entry is keyed by its scoring period (day),
        e.g. "12": {"total": {"PTS": 31, ...}}. periods: {week: [scoring period ids]}.
        Weeks without a game played are left out."""
        weeks = {}
        for week, days in periods.items():
            performances, totals = [], {k: 0.0 for k in Categories.PLAYER_STATS}
            for day in days:
                game = (stats.get(str(day)) or {}).get("total") or {}
                if not (game.get("GP") or game.get("MIN")):
                    continue  # no game that day, or did not play
                line = {k: float(game.get(k) or 0) for k in Categories.PLAYER_STATS}
                performances.append({"period": int(day), "stats": line})
                for k in Categories.PLAYER_STATS:
                    totals[k] += line[k]
            if performances:
                weeks[week] = PlayerWeek(games=len(performances), totals=totals,
                                         performances=performances)
        return weeks

    def _roster(self, team_name, team, player_weeks=None, player_meta=None):
        weeks = player_weeks or {}
        metadata = player_meta or {}
        return TeamRoster(team=team_name, players=[self._player(
            p, weeks.get(getattr(p, "playerId", None)),
            metadata=metadata.get(getattr(p, "playerId", None)))
                                                   for p in team.roster])

    def _free_agents(self, league):
        """ESPN's available players, best-first. Recommendations are optional, so a failure here
        never prevents the league's scores and rosters from being published."""
        free_agents = getattr(league, "free_agents", None)
        if not callable(free_agents):
            return []
        try:
            return [self._player(p, slot="FA") for p in free_agents(size=self.FREE_AGENT_COUNT)]
        except Exception as e:
            Logger().warning(f"Couldn't get ESPN's free agents ({e}); "
                             "the GM page will omit waiver recommendations.")
            return []

    def _player(self, p, weeks=None, slot=None, metadata=None):
        key = f"{self.year}_total"
        avg = ((getattr(p, "stats", None) or {}).get(key) or {}).get("avg") or {}
        injury = getattr(p, "injuryStatus", None)
        status = "" if injury in self.HEALTHY else self.STATUS_ABBR.get(injury, injury)
        meta = metadata or {}
        return Player(
            slot=slot or getattr(p, "lineupSlot", "FA"), name=p.name, nba_team=p.proTeam,
            positions=", ".join(s for s in (getattr(p, "eligibleSlots", None) or []) if s in self.POSITIONS),
            status=status,
            stats={k: avg.get(k, 0) for k in Categories.PLAYER_STATS},
            weeks=weeks or {}, player_id=int(getattr(p, "playerId", 0) or 0),
            percent_rostered=meta.get("percent_rostered"), acquired_at=meta.get("acquired_at"),
            acquisition_type=meta.get("acquisition_type") or str(getattr(p, "acquisitionType", "") or ""))
