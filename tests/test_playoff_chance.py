import unittest

from nbafantasy.models import Categories, LeagueData, MatchupRow, TeamRoster, Week
from nbafantasy.stats.playoff_chance import PlayoffChance


class PlayoffChanceTest(unittest.TestCase):
    TEAMS = ["A", "B", "C", "D"]

    @staticmethod
    def _stats(points):
        return {"FG%": .48, "FT%": .79, "3PM": 50, "REB": 200, "AST": 120,
                "STL": 30, "BLK": 20, "TO": 60, "PTS": points}

    @classmethod
    def _week(cls, number, pairs, final=True):
        rows = []
        for a, b in pairs:
            rows.extend([
                MatchupRow(a, b, 7, 2, 0, "W" if final else "Live", cls._stats(600)),
                MatchupRow(b, a, 2, 7, 0, "L" if final else "Live", cls._stats(500)),
            ])
        return Week(number, final, rows)

    @classmethod
    def league(cls):
        weeks = [
            cls._week(1, [("A", "D"), ("B", "C")]),
            cls._week(2, [("A", "C"), ("B", "D")]),
            cls._week(3, [("A", "B"), ("C", "D")], final=False),
        ]
        return LeagueData(
            teams=cls.TEAMS, weeks=weeks, rosters={t: TeamRoster(t, []) for t in cls.TEAMS},
            standings=cls.TEAMS, regular_season_weeks=4, playoff_team_count=2,
            future_matchups=[{"week": 4, "team": "A", "opponent": "D"},
                             {"week": 4, "team": "B", "opponent": "C"}],
        )

    def test_probabilities_are_deterministic_and_fill_every_playoff_place(self):
        live = {"week": 3, "teams": {t: {"win": .5} for t in self.TEAMS}}
        first = PlayoffChance(self.league(), live, simulations=4000).payload()
        second = PlayoffChance(self.league(), live, simulations=4000).payload()
        self.assertEqual(first, second)
        self.assertEqual(first["playoff_teams"], 2)
        self.assertEqual(first["regular_season_weeks"], 4)
        self.assertEqual(first["remaining_matchups"], 4)
        self.assertAlmostEqual(sum(x["make"] for x in first["teams"].values()), 2, places=2)
        self.assertGreater(first["teams"]["A"]["make"], first["teams"]["D"]["make"])
        self.assertGreater(first["teams"]["B"]["make"], first["teams"]["C"]["make"])

    def test_missing_espn_playoff_settings_has_no_projection(self):
        data = self.league()
        data.playoff_team_count = 0
        self.assertEqual(PlayoffChance(data).payload(), {})


if __name__ == "__main__":
    unittest.main()
