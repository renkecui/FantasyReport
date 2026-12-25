from dataclasses import dataclass, field
from typing import Dict, List

from .player import Player
from .team_roster import TeamRoster
from .week import Week


@dataclass
class LeagueData:
    """Everything read from ESPN for one run: teams, weeks of matchups and rosters."""
    teams: List[str]                      # in ESPN team-id order
    weeks: List[Week]
    rosters: Dict[str, TeamRoster]        # every team's current roster, by team name
    free_agents: List[Player] = field(default_factory=list)  # ESPN's best available players
    season_year: int = 0                  # e.g. 2027 for the 2026-27 season
    draft_order: List[str] = field(default_factory=list)  # first-round pick order; empty before the draft
    standings: List[str] = field(default_factory=list)    # ESPN order, including its league tiebreakers
    refreshed_on: str = ""                # New York date of the last update that read everything from ESPN
    # Games the starters played on each finished day of the week in progress, counting only games
    # played in a starting slot (dropped players included): {"week": 7, "days": {"2026-11-30":
    # {team: 3, ...}, ...}, "lineups": {"2026-11-30": {team: [ESPN playerId in a starting slot]}},
    # "today": {"day": "2026-12-03", "played": {team: [{"slot": "PG", "name": "..."}, ...]},
    # "starters": {team: [{"slot", "name", "nba_team"}]}} (today's active lineup, so the website
    # counts a starter game when the NBA game begins even for OUT/DNP players), "scheduled":
    # {"2026-12-04": {team: 6, ...}} (games in the daily active lineups saved on ESPN);
    # {} if ESPN didn't send the daily lineups
    starter_games: dict = field(default_factory=dict)
    # Each NBA team's games from today on, by its ESPN abbreviation (e.g. "ORL"):
    # [{"start": ISO time in UTC, "opp": "POR", "home": False}, ...], plus "tbd": True when the time isn't set
    nba_schedule: Dict[str, List[dict]] = field(default_factory=dict)
    # The whole season's NBA games, by start time: [{"start", "away", "home", "period", "tbd"?}], and the
    # fantasy weeks' dates: [{"number": 7, "start": "2026-11-30", "end": "2026-12-06"}] (Schedule page)
    nba_games: List[dict] = field(default_factory=list)
    fantasy_weeks: List[dict] = field(default_factory=list)
    regular_season_weeks: int = 0         # matchup periods before ESPN's playoffs begin
    playoff_team_count: int = 0           # teams that qualify for ESPN's playoffs
    # One entry per scheduled matchup after the week in progress:
    # {"week": 10, "team": "A", "opponent": "B"}. Kept once, not once per side.
    future_matchups: List[dict] = field(default_factory=list)

    @property
    def live_weeks(self):
        """Numbers of the weeks still in progress."""
        return [w.number for w in self.weeks if not w.final]

    def matchup_rows(self):
        """(week, row) for every row, in week order."""
        return [(wk, row) for wk in self.weeks for row in wk.rows]
