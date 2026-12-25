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

    def test_bye_last_place_and_average_place(self):
        live = {"week": 3, "teams": {t: {"win": .5} for t in self.TEAMS}}
        teams = PlayoffChance(self.league(), live, simulations=4000).payload()["teams"]
        self.assertAlmostEqual(sum(x["bye"] for x in teams.values()), 2, places=3)
        self.assertAlmostEqual(sum(x["last"] for x in teams.values()), 1, places=3)
        self.assertAlmostEqual(sum(x["place"] for x in teams.values()), 1 + 2 + 3 + 4, places=1)
        self.assertGreater(teams["A"]["bye"], teams["D"]["bye"])
        self.assertLess(teams["A"]["last"], teams["D"]["last"])
        self.assertLess(teams["A"]["place"], teams["D"]["place"])
        for x in teams.values():
            self.assertLessEqual(x["bye"], x["make"])

    def test_when_every_team_qualifies_bye_and_last_chances_tell_them_apart(self):
        data = self.league()
        data.playoff_team_count = 4
        teams = PlayoffChance(data, simulations=2000).payload()["teams"]
        self.assertEqual({x["make"] for x in teams.values()}, {1.0})
        self.assertGreater(teams["A"]["bye"], teams["D"]["bye"])
        self.assertLess(teams["A"]["last"], teams["D"]["last"])

    def test_a_finished_regular_season_is_certain_and_uses_espns_order(self):
        data = self.league()
        data.weeks = [self._week(n, [("A", "D"), ("B", "C")]) for n in (1, 2)]
        data.regular_season_weeks, data.future_matchups = 2, []
        data.standings = ["B", "A", "D", "C"]
        payload = PlayoffChance(data).payload()
        self.assertEqual(payload["remaining_matchups"], 0)
        self.assertEqual(payload["teams"], {
            "A": {"make": 1.0, "bye": 1.0, "last": 0.0, "place": 2.0},
            "B": {"make": 1.0, "bye": 1.0, "last": 0.0, "place": 1.0},
            "C": {"make": 0.0, "bye": 0.0, "last": 1.0, "place": 4.0},
            "D": {"make": 0.0, "bye": 0.0, "last": 0.0, "place": 3.0}})

    def test_an_incomplete_schedule_has_no_projection(self):
        data = self.league()
        data.future_matchups = data.future_matchups[:1]
        self.assertEqual(PlayoffChance(data).payload(), {})
        data = self.league()
        data.weeks, data.future_matchups = data.weeks[:2], []
        self.assertEqual(PlayoffChance(data).payload(), {})

    def test_the_live_week_uses_its_win_chance(self):
        data = self.league()
        sure = {"week": 3, "teams": {"A": {"win": 0.0}, "B": {"win": 1.0}, "C": {"win": 1.0}, "D": {"win": 0.0}}}
        self.assertIn((3, "A", "B", 0.0), PlayoffChance(data, sure)._scheduled_matchups(4))
        other = PlayoffChance(data, {**sure, "week": 2})  # another week's chances aren't used
        self.assertNotIn((3, "A", "B", 0.0), other._scheduled_matchups(4))

    def test_equal_records_are_split_by_head_to_head_then_strength_then_espn_order(self):
        rank = lambda h2h, strengths, order: PlayoffChance._rank(
            ["A", "B", "C"], {"A": 1, "B": 1, "C": 2}, h2h, strengths, order)
        none = {a: {b: 0 for b in "ABC"} for a in "ABC"}
        order = {"A": 0, "B": 1, "C": 2}
        even = {"A": .5, "B": .5, "C": .5}
        self.assertEqual(rank(none, even, order), ["C", "A", "B"])
        self.assertEqual(rank(none, {**even, "B": .6}, order), ["C", "B", "A"])
        beat = {**none, "B": {"A": 1, "B": 0, "C": 0}}
        self.assertEqual(rank(beat, {**even, "A": .6}, order), ["C", "B", "A"])

    def test_a_stronger_team_is_favored_within_limits(self):
        chance = PlayoffChance(self.league())
        self.assertGreater(chance._pair_probability("A", "D"), 0.5)
        self.assertAlmostEqual(chance._pair_probability("A", "D") + chance._pair_probability("D", "A"), 1)
        chance._strength = lambda t: {"A": 1.0, "D": 0.0}[t]
        self.assertEqual((chance._pair_probability("A", "D"), chance._pair_probability("D", "A")), (0.95, 0.05))

    def test_missing_espn_playoff_settings_has_no_projection(self):
        data = self.league()
        data.playoff_team_count = 0
        self.assertEqual(PlayoffChance(data).payload(), {})


if __name__ == "__main__":
    unittest.main()
