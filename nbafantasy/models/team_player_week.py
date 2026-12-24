from dataclasses import dataclass, field
from typing import Dict


@dataclass(frozen=True)
class TeamPlayerWeek:
    """One player's stats that counted for one fantasy team in one matchup week."""
    player_id: int
    name: str
    games: int = 0
    totals: Dict[str, float] = field(default_factory=dict)
