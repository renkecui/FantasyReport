from dataclasses import dataclass, field
from typing import Dict, List

from .matchup_row import MatchupRow
from .team_player_week import TeamPlayerWeek


@dataclass
class Week:
    """One scoring week: matchup rows and the players whose stats counted for each team."""
    number: int
    final: bool
    rows: List[MatchupRow] = field(default_factory=list)
    players: Dict[str, List[TeamPlayerWeek]] = field(default_factory=dict)
