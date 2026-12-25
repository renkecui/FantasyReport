import json
from collections import Counter
from datetime import date, timedelta
from typing import Dict, Iterable, List, Optional, Tuple

from .nba_season import NbaSeason


class StarterDays:
    """The games each team's starters played on each finished day of the week in progress.

    A game counts when the player was in a starting slot that day (not Bench or IR) and played, so
    his stats counted for the team: a player dropped later still counts for the days he started,
    and a game he sat on the bench doesn't.

    ESPN keeps every day's lineup: the matchup scores for a past scoring period (one per day) list
    each team's roster as it was that day ("rosterForCurrentScoringPeriod"), with each player's
    slot. That is one request per day; a finished day's lineup doesn't change, so updates reuse it
    from the last published league until the next full refresh. The games are counted again on
    every update, from the latest player cards."""

    NOT_STARTING = (12, 13)  # ESPN lineupSlotId: Bench, IR
    # ESPN lineupSlotId -> the website's slot name (espn_api's POSITION_MAP, with UT as "UTIL")
    SLOT_NAMES = {0: "PG", 1: "SG", 2: "SF", 3: "PF", 4: "C", 5: "G", 6: "F", 7: "SG/SF", 8: "G/F",
                  9: "PF/C", 10: "F/C", 11: "UTIL"}

    def __init__(self, league, names: Dict[int, str], matchup_period: int, opening_day: date):
        self.league = league
        self.names = names
        self.matchup_period = matchup_period
        self.opening_day = opening_day

    # ---------------------------------------------------------------- public
    def finished_periods(self) -> List[int]:
        """The week's scoring periods (days) before today's: from the week's first day to
        yesterday. (ESPN's list of the week's days can miss a day whose score it hasn't counted
        yet, so only its first day is taken from it.) It stops at the week's last day: after the
        fantasy season's final week the NBA, and ESPN's day count, go on."""
        days = [int(d) for d in self.league.matchup_ids.get(self.matchup_period, [])]
        if not days:
            return []
        end, last = self.league.scoringPeriodId, self.last_period()
        return list(range(min(days), end if last is None else min(end, last + 1)))

    def last_period(self) -> Optional[int]:
        """The matchup week's last scoring period from the calendar, or None if it isn't known."""
        calendar = self._calendar_periods()
        return calendar[-1] if calendar else None

    def periods(self) -> List[int]:
        """Every scoring period in this matchup week, including today and future days."""
        calendar = self._calendar_periods()
        if calendar:
            return calendar
        days = [int(d) for d in self.league.matchup_ids.get(self.matchup_period, [])]
        return list(range(min(days), max(days) + 1)) if days else []

    def _calendar_periods(self) -> List[int]:
        """The week's scoring periods worked out from the league's settings; [] if they don't say."""
        # matchup_ids is populated from scored days and can stop at today. The league settings are
        # the authoritative full matchup: each matchup period maps to one or more calendar weeks.
        settings = getattr(self.league, "settings", None)
        matchup_periods = getattr(settings, "matchup_periods", None) or {}
        calendar_ids = matchup_periods.get(str(self.matchup_period),
                                            matchup_periods.get(self.matchup_period))
        # Without a custom mapping, fantasy matchup N is calendar week N.
        if calendar_ids is None:
            calendar_ids = [self.matchup_period]
        try:
            calendar_ids = sorted(int(i) for i in calendar_ids)
        except (TypeError, ValueError):
            calendar_ids = []
        if calendar_ids and calendar_ids[0] >= 1:
            # Ask calendar_weeks for enough dates to include the last configured week, then turn
            # its New York dates back into ESPN scoring-period ids (opening day is period 1).
            last = self.opening_day + timedelta(days=7 * calendar_ids[-1])
            weeks = NbaSeason.calendar_weeks(self.opening_day, last)
            if calendar_ids[-1] <= len(weeks):
                start = weeks[calendar_ids[0] - 1][0]
                end = weeks[calendar_ids[-1] - 1][1]
                first_period = (start - self.opening_day).days + 1
                last_period = (end - self.opening_day).days + 1
                return list(range(first_period, last_period + 1))
        return []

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
        return {team: [pid for pid, _ in starters] for team, starters in cls.parse_starters(schedule, names).items()}

    @classmethod
    def parse_starters(cls, schedule, names: Dict[int, str]) -> Dict[str, List[Tuple[int, int]]]:
        """{team: [(playerId, lineupSlotId), ...]} in a starting slot (see parse_lineups)."""
        out, seen = {}, False
        for m in schedule or []:
            for side in ("home", "away"):
                t = m.get(side) or {}
                team = names.get(t.get("teamId"))
                if not team:
                    continue
                entries = (t.get("rosterForCurrentScoringPeriod") or {}).get("entries") or []
                seen = seen or bool(entries)
                out[team] = [(cls.player_id(e), e.get("lineupSlotId")) for e in entries
                             if e.get("lineupSlotId") not in cls.NOT_STARTING and cls.player_id(e)]
        return out if seen else {}

    @classmethod
    def counts(cls, lineups: Dict[str, Iterable[int]], period: int, cards: Dict[int, dict]) -> Dict[str, int]:
        """{team: games} on one day: starters whose player card has a game that day.
        cards: {playerId: espn_api Player.stats}, a game keyed by its scoring period."""
        return {team: sum(1 for pid in ids if cls.played(pid, period, cards)) for team, ids in lineups.items()}

    @staticmethod
    def scheduled_counts(lineups: Dict[str, Iterable[int]], period: int,
                         nba_teams: Dict[int, str], games: Iterable[dict]) -> Dict[str, int]:
        """{team: games} scheduled for the players saved in each team's starting lineup that day."""
        games_by_team = Counter()
        for game in games or []:
            if game.get("period") != period:
                continue
            games_by_team[game.get("away")] += 1
            games_by_team[game.get("home")] += 1
        return {team: sum(games_by_team[nba_teams.get(pid)] for pid in ids) for team, ids in lineups.items()}

    @classmethod
    def played_today(cls, starters: Dict[str, Iterable[Tuple[int, int]]], period: int,
                     cards: Dict[int, dict], player_names: Dict[int, str]) -> Dict[str, List[dict]]:
        """{team: [{"slot", "name"}, ...]}: today's starters who have played today (their card has
        today's game, finished or under way), with their slot and name ("" for a player no longer
        on a roster). The website counts those games as played, leaves those slots out of today's
        games left and doesn't count those players' games as left."""
        return {team: [{"slot": cls.SLOT_NAMES.get(slot, "UTIL"), "name": player_names.get(pid, "")}
                       for pid, slot in entries if cls.played(pid, period, cards)]
                for team, entries in starters.items()}

    @classmethod
    def starter_details(cls, starters: Dict[str, Iterable[Tuple[int, int]]],
                        player_names: Dict[int, str], nba_teams: Dict[int, str]) -> Dict[str, List[dict]]:
        """Today's active-lineup players with enough information for the website to count their
        starter game when their NBA game begins, including players who finish with a DNP."""
        return {team: [{"slot": cls.SLOT_NAMES.get(slot, "UTIL"),
                        "name": player_names.get(pid, ""), "nba_team": nba_teams.get(pid, "")}
                       for pid, slot in entries]
                for team, entries in starters.items()}

    @staticmethod
    def played(pid, period, cards) -> bool:
        game = ((cards.get(pid) or {}).get(str(period)) or {}).get("total") or {}
        return bool(game.get("GP") or game.get("MIN"))

    # ---------------------------------------------------------------- internals
    @staticmethod
    def player_id(entry):
        return entry.get("playerId") or (entry.get("playerPoolEntry") or {}).get("id")
