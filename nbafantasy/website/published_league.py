from typing import Dict, List, Optional

from ..models.categories import Categories
from ..models.matchup_row import MatchupRow
from ..models.team_player_week import TeamPlayerWeek
from ..models.week import Week


class PublishedLeague:
    """The league.json published by the last update, read back so the next update can skip what
    can't have changed since: finished weeks (their results are final), the draft order, the
    season, and the starters' games on finished days. Saves ESPN two requests per finished week, one
    per finished day, plus the draft and season lookups.

    Once a day (the first update on a new New York date) nothing is reused, so ESPN's stat
    corrections to finished weeks and any other change still come through."""

    def __init__(self, payload: dict):
        self.payload = payload or {}

    @classmethod
    def parse(cls, payload, schema_version) -> Optional["PublishedLeague"]:
        """None unless payload is a league.json of this schema version with weeks in it."""
        ok = isinstance(payload, dict) and payload.get("schema_version") == schema_version and payload.get("weeks")
        return cls(payload) if ok else None

    @property
    def season_year(self) -> int:
        return self.payload.get("season_year") or 0

    @property
    def teams(self) -> List[str]:
        return [t.get("name") for t in self.payload.get("teams") or []]

    @property
    def draft_order(self) -> List[str]:
        return list(self.payload.get("draft_order") or [])

    @property
    def refreshed_on(self) -> str:
        """The New York date ("2026-12-03") of the last update that read everything from ESPN."""
        return self.payload.get("refreshed_on") or ""

    def starter_days(self, week: int) -> Dict[str, Dict[str, int]]:
        """{day: {team: games}} already counted for `week` (finished days don't change)."""
        sg = self.payload.get("starter_games") or {}
        return dict(sg.get("days") or {}) if sg.get("week") == week else {}

    def starter_lineups(self, week: int) -> Dict[str, Dict[str, List[int]]]:
        """{day: {team: [playerId in a starting slot]}} already read for `week`."""
        sg = self.payload.get("starter_games") or {}
        return dict(sg.get("lineups") or {}) if sg.get("week") == week else {}

    def reusable(self, today: str, season_year: int = 0) -> bool:
        """Whether this file can stand in for ESPN today: same season, and already fully refreshed
        today (otherwise this update is the day's full refresh)."""
        return bool(self.season_year) and self.refreshed_on == today \
            and (not season_year or season_year == self.season_year)

    def final_weeks(self) -> Dict[int, Week]:
        """{number: Week} for finished weeks, including their historical team players."""
        out = {}
        for wk in self.payload.get("weeks") or []:
            if not wk.get("final"):
                continue
            try:
                rows = [MatchupRow(team=r["team"], opponent=r["opponent"], cat_wins=r["cat_wins"],
                                   cat_losses=r["cat_losses"], cat_ties=r["cat_ties"], result=r["result"],
                                   stats={c: r["stats"][c] for c in Categories.ALL})
                        for r in wk.get("rows") or []]
            except (KeyError, TypeError):
                continue  # an odd row: ask ESPN for this week again
            if any(r.result not in ("W", "L", "T") for r in rows):
                continue  # ESPN hadn't settled this week's matchups yet: ask again
            players = {}
            for team, entries in (wk.get("players") or {}).items():
                try:
                    players[team] = [TeamPlayerWeek(
                        player_id=int(p.get("id") or 0), name=str(p["name"]), games=int(p.get("games") or 0),
                        totals={s: float((p.get("totals") or {}).get(s) or 0) for s in Categories.PLAYER_STATS},
                        performances=[
                            {"period": int(game["period"]),
                             "stats": {s: float((game.get("stats") or {}).get(s) or 0)
                                       for s in Categories.HIGHLIGHTS}}
                            for game in p.get("performances") or []])
                        for p in entries]
                except (KeyError, TypeError, ValueError):
                    players[team] = []
            out[wk["number"]] = Week(number=wk["number"], final=True, rows=rows, players=players)
        return out
