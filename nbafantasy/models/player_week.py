from dataclasses import dataclass, field
from typing import Dict, List


@dataclass(frozen=True)
class PlayerWeek:
    """One player's NBA games in one fantasy week: how many, and their summed stats."""
    games: int
    totals: Dict[str, float] = field(default_factory=dict)  # keys from Categories.PLAYER_STATS
    # Individual NBA game lines, kept internally so credited fantasy-team performances can be found.
    performances: List[dict] = field(default_factory=list)
