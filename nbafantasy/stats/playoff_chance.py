import random
from typing import Dict, List

from .league_stats import LeagueStats
from ..models.league_data import LeagueData


class PlayoffChance:
    """Estimate each team's chance to finish in one of ESPN's playoff places, earn a first-round
    bye (top two), finish last, and its average finishing place.

    Finished matchup records are the starting point. The week in progress uses WinChance's live
    probability; later regular-season matchups use a smoothed blend of matchup record and category
    record. Equal simulated records are separated by head-to-head results first, matching this
    league's ESPN tiebreaker, then category strength and today's ESPN standings order.
    """

    SIMULATIONS = 10000

    def __init__(self, data: LeagueData, win_chance=None, simulations=SIMULATIONS):
        self.data = data
        self.win_chance = win_chance or {}
        self.simulations = simulations
        self.rows = {r.team: r for r in LeagueStats(data).season_completed}

    def payload(self):
        teams = list(self.data.teams)
        places = min(int(self.data.playoff_team_count or 0), len(teams))
        regular = int(self.data.regular_season_weeks or 0)
        if not teams or not places or not regular:
            return {}

        finished = max((w.number for w in self.data.weeks if w.final), default=0)
        scheduled = self._scheduled_matchups(regular)
        if not scheduled:
            if finished < regular:
                return {}  # don't publish false certainty from an incomplete ESPN schedule
            ranked = self._current_order()
            last = len(ranked) - 1
            results = {t: self._result(i < places, i < 2, i == last, i + 1)
                       for i, t in enumerate(ranked)}
        else:
            first = min((w.number for w in self.data.weeks if not w.final), default=finished + 1)
            expected = (len(teams) // 2) * max(0, regular - first + 1)
            if len(scheduled) < expected:
                return {}  # an incomplete future schedule would overstate every team's certainty
            results = self._simulate(teams, places, scheduled, finished)

        return {
            "simulations": self.simulations,
            "playoff_teams": places,
            "regular_season_weeks": regular,
            "through_week": finished,
            "remaining_matchups": len(scheduled),
            "teams": {t: results[t] for t in teams},
        }

    @staticmethod
    def _result(make, bye, last, place):
        # 4 decimals: 9,996 of 10,000 must not round to a certain 1.0
        return {"make": round(float(make), 4), "bye": round(float(bye), 4),
                "last": round(float(last), 4), "place": round(float(place), 2)}

    def _scheduled_matchups(self, regular):
        """[(week, team, opponent, probability team wins)] for the current and future weeks."""
        out, seen = [], set()
        live_week = next((w for w in self.data.weeks if not w.final and w.number <= regular), None)
        live = self.win_chance.get("teams") or {}
        if live_week:
            for row in live_week.rows:
                pair = frozenset((row.team, row.opponent))
                if len(pair) != 2 or pair in seen:
                    continue
                seen.add(pair)
                probability = live.get(row.team, {}).get("win") \
                    if self.win_chance.get("week") == live_week.number else None
                out.append((live_week.number, row.team, row.opponent,
                            float(probability) if probability is not None
                            else self._pair_probability(row.team, row.opponent)))

        for match in self.data.future_matchups:
            week = int(match.get("week", 0))
            a, b = match.get("team"), match.get("opponent")
            pair = (week, frozenset((a, b)))
            if week <= regular and a in self.rows and b in self.rows and len(pair[1]) == 2 and pair not in seen:
                seen.add(pair)
                out.append((week, a, b, self._pair_probability(a, b)))
        return out

    def _strength(self, team):
        row = self.rows[team]
        games = row.wins + row.losses + row.ties
        matchup = (row.wins + 0.5 * row.ties + 1) / (games + 2)
        cats = row.cat_wins + row.cat_losses + row.cat_ties
        category = (row.cat_wins + 0.5 * row.cat_ties + 9) / (cats + 18)
        return 0.65 * matchup + 0.35 * category

    def _pair_probability(self, a, b):
        """Log5 turns two .500-centered team strengths into a head-to-head probability."""
        sa, sb = self._strength(a), self._strength(b)
        num = sa * (1 - sb)
        den = num + (1 - sa) * sb
        return min(0.95, max(0.05, num / den if den else 0.5))

    def _simulate(self, teams, places, scheduled, finished):
        rng = random.Random(f"playoff-chance-{finished}-{len(scheduled)}")
        made, bye, last, place = ({t: 0 for t in teams} for _ in range(4))
        base_points = {t: self.rows[t].wins + 0.5 * self.rows[t].ties for t in teams}
        base_h2h = self._finished_head_to_head(teams)
        strengths = {t: self._strength(t) for t in teams}
        order = {t: i for i, t in enumerate(self._current_order())}

        for _ in range(self.simulations):
            points = dict(base_points)
            h2h = {t: dict(v) for t, v in base_h2h.items()}
            for _, a, b, probability in scheduled:
                winner, loser = (a, b) if rng.random() < probability else (b, a)
                points[winner] += 1
                h2h[winner][loser] += 1
            ranked = self._rank(teams, points, h2h, strengths, order)
            for i, team in enumerate(ranked):
                made[team] += i < places
                bye[team] += i < 2
                last[team] += i == len(ranked) - 1
                place[team] += i + 1
        n = self.simulations
        return {t: self._result(made[t] / n, bye[t] / n, last[t] / n, place[t] / n)
                for t in teams}

    def _finished_head_to_head(self, teams):
        h2h: Dict[str, Dict[str, float]] = {a: {b: 0.0 for b in teams} for a in teams}
        seen = set()
        for week in self.data.weeks:
            if not week.final:
                continue
            for row in week.rows:
                key = (week.number, frozenset((row.team, row.opponent)))
                if key in seen or row.team not in h2h or row.opponent not in h2h:
                    continue
                seen.add(key)
                if row.result == "W":
                    h2h[row.team][row.opponent] += 1
                elif row.result == "L":
                    h2h[row.opponent][row.team] += 1
                else:
                    h2h[row.team][row.opponent] += 0.5
                    h2h[row.opponent][row.team] += 0.5
        return h2h

    @staticmethod
    def _rank(teams: List[str], points, h2h, strengths, order):
        """Record first; within an equal-record group, head-to-head then stable fallbacks."""
        groups = {}
        for team in teams:
            groups.setdefault(points[team], []).append(team)
        ranked = []
        for score in sorted(groups, reverse=True):
            tied = groups[score]
            head = {t: sum(h2h[t][o] for o in tied if o != t) for t in tied}
            ranked.extend(sorted(tied, key=lambda t: (-head[t], -strengths[t], order.get(t, len(teams)))))
        return ranked

    def _current_order(self):
        standings = list(self.data.standings)
        return standings if len(standings) == len(self.data.teams) else list(self.data.teams)
