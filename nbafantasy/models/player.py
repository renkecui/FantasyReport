from dataclasses import dataclass, field
from typing import ClassVar, Dict, Optional

from .player_week import PlayerWeek


@dataclass(frozen=True)
class Player:
    """One player on a fantasy roster: lineup slot, NBA team, status, season per-game stats and
    each week's games (whichever team had him then)."""
    slot: str        # ESPN lineup slot, e.g. "PG", "UT", "BE", "IR"
    name: str
    nba_team: str
    positions: str   # e.g. "PG, SG"
    status: str      # "" when healthy, else "DTD", "O", "IR", "SUSP", ...
    stats: Dict[str, float]  # season per-game averages, keys from PLAYER_STATS
    weeks: Dict[int, PlayerWeek] = field(default_factory=dict)  # by fantasy week; weeks without games left out
    player_id: int = 0  # ESPN athlete id; used for the public headshot URL
    percent_rostered: Optional[float] = None  # share of ESPN leagues rostering him, from 0 to 100
    acquired_at: Optional[int] = None  # ESPN transaction time in Unix milliseconds, when available
    acquisition_type: str = ""  # DRAFT, ADD, TRADE, etc.; ESPN may leave this blank

    # ESPN slot names (espn_api POSITION_MAP). Starters first, then UTIL, bench, IR.
    SLOT_ORDER: ClassVar[Dict[str, int]] = {
        "PG": 0, "SG": 1, "SG/SF": 2, "G/F": 3, "G": 4, "SF": 5, "PF": 6, "F": 7,
        "PF/C": 8, "F/C": 9, "C": 10, "UT": 11, "BE": 12, "IR": 13}
    SLOT_LABELS: ClassVar[Dict[str, str]] = {"BE": "Bench", "UT": "UTIL"}

    @property
    def slot_label(self):
        return self.SLOT_LABELS.get(self.slot, self.slot)

    @property
    def slot_rank(self):
        return self.SLOT_ORDER.get(self.slot, self.SLOT_ORDER["UT"])
