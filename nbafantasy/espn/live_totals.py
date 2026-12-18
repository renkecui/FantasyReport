from typing import Dict, Iterable, List

from ..models.categories import Categories
from ..models.matchup_row import MatchupRow
from ..models.week import Week


class LiveTotals:
    """The week in progress's category totals, added up from the players' own games.

    ESPN's matchup score for a category league ("cumulativeScore") can lag well behind the games:
    it often doesn't count tonight's games, or even last night's, for hours. The players' cards
    (one entry per game, keyed by scoring period) are current. So each team's total is rebuilt
    the way ESPN counts it: every game a player played while in one of the team's starting slots
    that day (StarterDays' lineups for the finished days, the current lineup for today).

    apply() uses these totals for a matchup only when ESPN's are behind them (fewer points
    scored), so ESPN's own numbers, stat corrections included, are kept whenever they're current."""

    SUMMED = ("FGM", "FGA", "FTM", "FTA", "3PM", "REB", "AST", "STL", "BLK", "TO", "PTS")
    SHOOTING = {"FG%": ("FGM", "FGA"), "FT%": ("FTM", "FTA")}

    @classmethod
    def team_totals(cls, lineups: Dict[int, Dict[str, Iterable[int]]], cards: Dict[int, dict]) -> Dict[str, Dict[str, float]]:
        """{team: {category: value}} for the 9 categories.

        lineups: {scoring period: {team: [playerId in a starting slot that day]}}, every day of
        the week so far, today included. cards: {playerId: espn_api Player.stats}."""
        sums: Dict[str, Dict[str, float]] = {}
        for period, teams in lineups.items():
            for team, ids in teams.items():
                total = sums.setdefault(team, {s: 0.0 for s in cls.SUMMED})
                for pid in ids:
                    game = ((cards.get(pid) or {}).get(str(period)) or {}).get("total") or {}
                    for s in cls.SUMMED:
                        total[s] += float(game.get(s) or 0)
        return {team: cls.categories(s) for team, s in sums.items()}

    @classmethod
    def categories(cls, sums: Dict[str, float]) -> Dict[str, float]:
        out = {}
        for c in Categories.ALL:
            if c in cls.SHOOTING:
                made, tried = cls.SHOOTING[c]
                out[c] = round(sums[made] / sums[tried], 4) if sums[tried] else 0.0
            else:
                out[c] = sums.get(c, 0.0)
        return out

    @staticmethod
    def compare(a: Dict[str, float], b: Dict[str, float]):
        """(wins, losses, ties) of a against b over the 9 categories."""
        wins = losses = ties = 0
        for c in Categories.ALL:
            x, y = a.get(c, 0), b.get(c, 0)
            if x == y:
                ties += 1
            elif (x < y) == Categories.lower_is_better(c):
                wins += 1
            else:
                losses += 1
        return wins, losses, ties

    @classmethod
    def apply(cls, week: Week, totals: Dict[str, Dict[str, float]]) -> List[str]:
        """Replace, in place, the rows of every matchup whose ESPN totals are behind `totals`.
        Returns the "A vs B" of each matchup replaced."""
        replaced, rows, done = [], [], set()
        by_team = {r.team: r for r in week.rows}
        for row in week.rows:
            if row.team in done:
                continue
            other = by_team.get(row.opponent)
            mine, theirs = totals.get(row.team), totals.get(row.opponent)
            if (other is None or other.opponent != row.team or mine is None or theirs is None
                    or not cls._behind(row, other, mine, theirs)):
                continue
            w, l, t = cls.compare(mine, theirs)
            by_team[row.team] = cls._row(row, w, l, t, mine)
            by_team[other.team] = cls._row(other, l, w, t, theirs)
            done.update((row.team, other.team))
            replaced.append(f"{row.team} vs {other.team}")
        week.rows = [by_team[r.team] for r in week.rows]
        return replaced

    @staticmethod
    def _behind(row, other, mine, theirs) -> bool:
        """Whether ESPN's matchup has fewer points than the players' games add up to."""
        espn = (row.stats.get("PTS") or 0) + (other.stats.get("PTS") or 0)
        return mine["PTS"] + theirs["PTS"] > espn

    @staticmethod
    def _row(row: MatchupRow, wins, losses, ties, stats) -> MatchupRow:
        return MatchupRow(team=row.team, opponent=row.opponent, cat_wins=wins, cat_losses=losses,
                          cat_ties=ties, result=row.result, stats={c: stats[c] for c in Categories.ALL})
