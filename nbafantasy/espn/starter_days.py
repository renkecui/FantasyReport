import json
from datetime import date, timedelta
from typing import Dict, Iterable, List


class StarterDays:
    """The games each team's starters played on each finished day of the week in progress.

    A game counts when the player was in a starting slot that day (not Bench or IR) and played, so
    his stats counted for the team: a player dropped later still counts for the days he started,
    and a game he sat on the bench doesn't.

    ESPN keeps every day's lineup: the matchup scores for a past scoring period (one per day) list
    each team's roster as it was that day ("rosterForCurrentScoringPeriod"), with each player's
    slot. That is one request per day; finished days don't change, so updates reuse them from the
    last published league until the next full refresh."""

    NOT_STARTING = (12, 13)  # ESPN lineupSlotId: Bench, IR

    def __init__(self, league, names: Dict[int, str], matchup_period: int, opening_day: date):
        self.league = league
        self.names = names
        self.matchup_period = matchup_period
        self.opening_day = opening_day

    # ---------------------------------------------------------------- public
    def finished_periods(self) -> List[int]:
        """The week's scoring periods (days) before today's: from the week's first day to
        yesterday. (ESPN's list of the week's days can miss a day whose score it hasn't counted
        yet, so only its first day is taken from it.)"""
        days = [int(d) for d in self.league.matchup_ids.get(self.matchup_period, [])]
        return list(range(min(days), self.league.scoringPeriodId)) if days else []

    def day(self, period: int) -> str:
        """The New York date of a scoring period: "2026-11-30" (period 1 is opening day)."""
        return (self.opening_day + timedelta(days=period - 1)).isoformat()

    def lineups(self, period: int) -> Dict[str, List[int]]:
        """{team: [playerId, ...]}: who was in a starting slot on that day."""
        filters = {"schedule": {"filterMatchupPeriodIds": {"value": [self.matchup_period]}}}
        data = self.league.espn_request.league_get(
            params={"view": ["mMatchupScore", "mScoreboard"], "scoringPeriodId": period},
            headers={"x-fantasy-filter": json.dumps(filters)})
        out = self.parse_lineups(data.get("schedule"), self.names)
        if not out:  # zeros for everyone would look real: better to show nothing
            raise ValueError(f"no lineups for scoring period {period}")
        return out

    @classmethod
    def parse_lineups(cls, schedule, names: Dict[int, str]) -> Dict[str, List[int]]:
        """{team: [playerId, ...]} in a starting slot, from matchup scores asked for one scoring
        period; {} if ESPN sent no roster entries."""
        out, seen = {}, False
        for m in schedule or []:
            for side in ("home", "away"):
                t = m.get(side) or {}
                team = names.get(t.get("teamId"))
                if not team:
                    continue
                entries = (t.get("rosterForCurrentScoringPeriod") or {}).get("entries") or []
                seen = seen or bool(entries)
                out[team] = [cls.player_id(e) for e in entries
                             if e.get("lineupSlotId") not in cls.NOT_STARTING and cls.player_id(e)]
        return out if seen else {}

    @staticmethod
    def counts(lineups: Dict[str, Iterable[int]], period: int, cards: Dict[int, dict]) -> Dict[str, int]:
        """{team: games} on one day: starters whose player card has a game that day.
        cards: {playerId: espn_api Player.stats}, a game keyed by its scoring period."""
        def played(pid):
            game = ((cards.get(pid) or {}).get(str(period)) or {}).get("total") or {}
            return bool(game.get("GP") or game.get("MIN"))
        return {team: sum(1 for pid in ids if played(pid)) for team, ids in lineups.items()}

    # ---------------------------------------------------------------- internals
    @staticmethod
    def player_id(entry):
        return entry.get("playerId") or (entry.get("playerPoolEntry") or {}).get("id")
