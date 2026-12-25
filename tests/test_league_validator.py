import unittest

from nbafantasy.common.sync_error import SyncError
from nbafantasy.espn.league_validator import LeagueValidator
from nbafantasy.models import Categories, LeagueData, MatchupRow, Player, TeamRoster, Week


class LeagueValidatorTest(unittest.TestCase):
    TEAMS = ["A", "B", "C", "D", "E", "F"]

    @staticmethod
    def week(number, teams, final=True):
        stats = {c: 1 for c in Categories.ALL}
        rows = [MatchupRow(t, teams[i ^ 1], 5, 4, 0, "W", stats) if i % 2 == 0
                else MatchupRow(t, teams[i ^ 1], 4, 5, 0, "L", stats) for i, t in enumerate(teams)]
        return Week(number, final, rows)

    def problems(self, *weeks, regular=2):
        rosters = {t: TeamRoster(t, [Player("PG", "x", "BOS", "PG", "", {})]) for t in self.TEAMS}
        return LeagueValidator().problems(LeagueData(
            teams=self.TEAMS, weeks=list(weeks), rosters=rosters, regular_season_weeks=regular))

    def test_a_playoff_week_with_byes_is_fine(self):
        full = [self.week(1, self.TEAMS), self.week(2, self.TEAMS)]
        self.assertEqual(self.problems(*full, self.week(3, self.TEAMS[:4])), [])
        self.assertEqual(self.problems(*full, self.week(3, self.TEAMS[:4]), self.week(4, self.TEAMS[:2], final=False)), [])

    def test_a_playoff_week_without_matchups_is_refused(self):
        self.assertIn("playoff week 3 has 0 rows", self.problems(self.week(3, []))[0])
        odd = self.week(3, self.TEAMS[:4])
        odd.rows.pop()
        self.assertIn("playoff week 3 has 3 rows", self.problems(odd)[0])

    def test_a_regular_season_week_needs_every_matchup(self):
        for final in (True, False):
            self.assertIn("week 2 has 4 rows, expected 6", self.problems(self.week(2, self.TEAMS[:4], final))[0])
            self.assertIn("week 2 has 0 rows", self.problems(self.week(2, [], final))[0])
        # without ESPN's season length every week is held to the full count
        self.assertEqual(len(self.problems(self.week(9, self.TEAMS[:4]), regular=0)), 1)

    def test_no_weeks_at_all(self):
        with self.assertRaises(SyncError):
            self.problems()


if __name__ == "__main__":
    unittest.main()
