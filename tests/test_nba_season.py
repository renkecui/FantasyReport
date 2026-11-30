import unittest
from datetime import date, datetime, timezone

from nbafantasy.espn.nba_season import NbaSeason


def ms(y, m, d, h=0):
    """A UTC time in ms since 1970, like ESPN's game dates."""
    return int(datetime(y, m, d, h, tzinfo=timezone.utc).timestamp() * 1000)


class NbaSeasonGamesTest(unittest.TestCase):
    """Every NBA game once, from ESPN's per-team schedule."""
    ABBR = {0: "FA", 19: "ORL", 22: "POR", 2: "BOS"}

    def game(self, gid, home, away, when, **extra):
        return {"id": gid, "homeProTeamId": home, "awayProTeamId": away, "date": when, **extra}

    def test_a_game_listed_under_both_teams_is_kept_once(self):
        g = self.game(1, 22, 19, ms(2026, 11, 10, 3))  # 10 PM in New York on Nov 9
        out = NbaSeason.games({22: {"21": [g]}, 19: {"21": [g]}}, self.ABBR)
        self.assertEqual(out, [{"start": "2026-11-10T03:00Z", "away": "ORL", "home": "POR", "period": 21}])

    def test_sorted_by_start_with_tbd_marked(self):
        late = self.game(1, 2, 19, ms(2026, 11, 12, 0), startTimeTBD=True)
        early = self.game(2, 22, 2, ms(2026, 11, 11, 0))
        out = NbaSeason.games({2: {"23": [late], "22": [early]}}, self.ABBR)
        self.assertEqual([g["home"] for g in out], ["POR", "BOS"])
        self.assertTrue(out[1]["tbd"])

    def test_free_agents_unknown_teams_and_odd_periods_are_left_out(self):
        sched = {0: {"5": [self.game(1, 0, 19, 1)]}, 19: {"5": [self.game(2, 99, 19, 1)], "x": [self.game(3, 2, 19, 1)]}}
        self.assertEqual(NbaSeason.games(sched, self.ABBR), [])
        self.assertEqual(NbaSeason.games(None, self.ABBR), [])


class NbaSeasonWeeksTest(unittest.TestCase):
    """Fantasy weeks: Monday to Sunday from opening day, grouped by the league's matchup periods."""

    # Opening day Tuesday Oct 20, 2026 is scoring period 1; the last game is on Wednesday Nov 4 (period 16).
    GAMES = [{"start": "2026-10-20T23:30Z", "away": "BOS", "home": "ORL", "period": 1},
             {"start": "2026-10-22T02:00Z", "away": "ORL", "home": "POR", "period": 2},  # Oct 21 in New York
             {"start": "2026-11-05T00:00Z", "away": "POR", "home": "BOS", "period": 16}]

    def test_opening_day_comes_from_the_periods(self):
        self.assertEqual(NbaSeason.opening_day(self.GAMES), date(2026, 10, 20))
        self.assertIsNone(NbaSeason.opening_day([]))

    def test_one_week_per_calendar_week_without_settings(self):
        self.assertEqual(NbaSeason.fantasy_weeks(self.GAMES), [
            {"number": 1, "start": "2026-10-20", "end": "2026-10-25"},  # opening day to the first Sunday
            {"number": 2, "start": "2026-10-26", "end": "2026-11-01"},
            {"number": 3, "start": "2026-11-02", "end": "2026-11-08"}])

    def test_a_matchup_period_can_span_two_calendar_weeks(self):
        weeks = NbaSeason.fantasy_weeks(self.GAMES, {"1": [1], "2": [2, 3]})
        self.assertEqual(weeks[1], {"number": 2, "start": "2026-10-26", "end": "2026-11-08"})
        self.assertEqual(len(weeks), 2)

    def test_settings_that_dont_fit_the_calendar_are_ignored(self):
        self.assertEqual(len(NbaSeason.fantasy_weeks(self.GAMES, {"1": [1], "2": [9]})), 3)
        self.assertEqual(len(NbaSeason.fantasy_weeks(self.GAMES, {"1": "x"})), 3)
        self.assertEqual(NbaSeason.fantasy_weeks([]), [])


if __name__ == "__main__":
    unittest.main()
