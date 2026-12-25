import unittest
from datetime import datetime, timezone

from nbafantasy.models import Categories, LeagueData, MatchupRow, Player, TeamRoster, Week
from nbafantasy.stats.win_chance import WinChance
from tests.sample_league import SampleLeague


class WinChanceTest(unittest.TestCase):
    # Week 9 runs Monday 2026-12-14 to Sunday 2026-12-20 (New York).
    DATES = {"number": 9, "start": "2026-12-14", "end": "2026-12-20"}
    TUESDAY_NOON = datetime(2026, 12, 15, 17, 0, tzinfo=timezone.utc)
    AVERAGE = {"MIN": 30, "FGM": 8, "FGA": 17, "FTM": 4, "FTA": 5, "3PM": 2, "REB": 6, "AST": 5,
               "STL": 1, "BLK": 0.8, "TO": 2, "PTS": 22}

    @classmethod
    def _games(cls):
        """BOS and DEN play on Tuesday night and Thursday; OKC plays Saturday at a time to be set."""
        return [{"start": "2026-12-15T00:30Z", "away": "BOS", "home": "DEN"},  # Monday night, played
                {"start": "2026-12-16T00:00Z", "away": "BOS", "home": "DEN"},  # Tuesday 7 PM
                {"start": "2026-12-18T00:00Z", "away": "DEN", "home": "BOS"},  # Thursday 7 PM
                {"start": "2026-12-19T17:00Z", "away": "OKC", "home": "MIL", "tbd": True},
                {"start": "2026-12-22T00:00Z", "away": "BOS", "home": "OKC"}]  # next week

    @staticmethod
    def _stats(**kw):
        base = {"FG%": 0.47, "FT%": 0.8, "3PM": 10, "REB": 40, "AST": 25, "STL": 6, "BLK": 4, "TO": 12, "PTS": 120}
        return {**base, **kw}

    def _league(self, stats_a, stats_b, players_a, players_b):
        rows = [MatchupRow("A", "B", 0, 0, 9, "Live", stats_a), MatchupRow("B", "A", 0, 0, 9, "Live", stats_b)]
        return LeagueData(teams=["A", "B"], weeks=[Week(8, True, []), Week(9, False, rows)],
                          rosters={"A": TeamRoster("A", players_a), "B": TeamRoster("B", players_b)},
                          nba_games=self._games(), fantasy_weeks=[self.DATES])

    def _player(self, name, nba, slot="UT", status="", scale=1.0):
        return Player(slot, name, nba, "PG", status, {k: v * scale for k, v in self.AVERAGE.items()})

    def test_chances_add_up_and_are_the_same_every_run(self):
        data = self._league(self._stats(), self._stats(PTS=118),
                            [self._player("a1", "BOS")], [self._player("b1", "DEN")])
        first = WinChance(data, self.TUESDAY_NOON, simulations=2000).payload()
        self.assertEqual(first, WinChance(data, self.TUESDAY_NOON, simulations=2000).payload())
        self.assertEqual(first["week"], 9)
        a, b = first["teams"]["A"], first["teams"]["B"]
        self.assertAlmostEqual(a["win"] + b["win"], 1.0, places=3)
        self.assertEqual(set(a["categories"]), set(Categories.ALL))
        for c in Categories.ALL:
            self.assertAlmostEqual(a["categories"][c] + b["categories"][c], 1.0, places=3)
        self.assertEqual(set(a["projected"]), set(Categories.ALL))
        self.assertGreater(a["projected"]["PTS"], 120)
        self.assertTrue(0.2 < a["win"] < 0.8)  # evenly matched, two games each left

    def test_more_games_left_is_a_better_chance(self):
        even = self._stats()
        data = self._league(even, even, [self._player("a1", "BOS"), self._player("a2", "OKC")],
                            [self._player("b1", "DEN")])
        chance = WinChance(data, self.TUESDAY_NOON, simulations=2000).payload()["teams"]
        self.assertGreater(chance["A"]["win"], 0.75)
        self.assertGreater(chance["A"]["categories"]["PTS"], 0.75)
        self.assertLess(chance["A"]["categories"]["TO"], 0.4)  # more games, more turnovers

    def test_once_every_game_has_started_the_score_decides(self):
        after = datetime(2026, 12, 21, 6, 0, tzinfo=timezone.utc)
        data = self._league(self._stats(PTS=130, REB=41), self._stats(),
                            [self._player("a1", "BOS")], [self._player("b1", "DEN")])
        chance = WinChance(data, after, simulations=200).payload()["teams"]
        self.assertEqual(chance["A"]["win"], 1.0)
        self.assertEqual(chance["A"]["categories"]["PTS"], 1.0)
        self.assertEqual(chance["A"]["categories"]["AST"], 0.5)  # tied
        self.assertEqual(chance["A"]["projected"], self._stats(PTS=130, REB=41))
        data = self._league(self._stats(), self._stats(), [], [])
        self.assertEqual(WinChance(data, after, simulations=200).payload()["teams"]["B"]["win"], 0.5)

    def test_games_left_skip_finished_games_and_other_weeks(self):
        data = self._league(self._stats(), self._stats(), [], [])
        left = WinChance(data, self.TUESDAY_NOON)._games_left(self.DATES)
        self.assertEqual(sorted(left), ["2026-12-15", "2026-12-17", "2026-12-19"])
        self.assertEqual(left["2026-12-15"], {"BOS": 1.0, "DEN": 1.0})
        at = lambda h, m: WinChance(data, datetime(2026, 12, 16, h, m, tzinfo=timezone.utc))._games_left(self.DATES)
        self.assertEqual(at(0, 0)["2026-12-15"]["BOS"], 1.0)  # Tuesday 7 PM: tip-off
        self.assertAlmostEqual(at(1, 15)["2026-12-15"]["BOS"], 0.5)  # halfway through
        self.assertNotIn("2026-12-15", at(2, 30))  # over
        saturday = datetime(2026, 12, 19, 23, 0, tzinfo=timezone.utc)  # time-to-be-set game: all day
        self.assertEqual(sorted(WinChance(data, saturday)._games_left(self.DATES)), ["2026-12-19"])

    def test_a_game_under_way_counts_for_the_share_left(self):
        """The estimate runs down during a game instead of dropping to nothing at tip-off."""
        data = self._league(self._stats(), self._stats(), [self._player("a1", "BOS")], [])
        rest = lambda h, m: WinChance(data, datetime(2026, 12, 16, h, m, tzinfo=timezone.utc)) \
            ._rest_of_week("A", self.DATES, 1)["PTS"]
        before, tip, half, over = rest(0, 0), rest(0, 1), rest(1, 15), rest(2, 30)
        self.assertAlmostEqual(before[0], 2 * 0.9 * 22)
        self.assertGreater(tip[0], 0.99 * before[0])
        self.assertAlmostEqual(half[0], 1.5 * 0.9 * 22)
        self.assertAlmostEqual(half[1], 0.75 * before[1])
        self.assertAlmostEqual(over[0], 0.9 * 22)

    def test_a_near_certain_win_is_not_rounded_to_certain(self):
        wc = WinChance(self._league(self._stats(), self._stats(), [], []), self.TUESDAY_NOON, simulations=10000)
        wins = iter([0] + [1] * 9999)  # one loss in 10,000
        def play(so_far, rest, attempts, rng):
            return {c: (next(wins) if so_far["PTS"] == 1 else 0.5) if c == "PTS" else 0 for c in Categories.ALL}
        wc._play, wc._attempts_so_far = play, lambda so_far, rest: {}
        a, b = wc._simulate({"PTS": 1}, {}, {"PTS": 0}, {}, None)
        self.assertEqual((a["win"], b["win"]), (0.9999, 0.0001))

    def test_injured_benched_and_extra_players(self):
        players = [self._player("star", "BOS", scale=1.5), self._player("ir", "BOS", slot="IR"),
                   self._player("out", "BOS", status="O"), self._player("bench", "BOS", slot="BE", scale=0.5),
                   self._player("dtd", "DEN", status="DTD")]
        data = self._league(self._stats(), self._stats(), players, [self._player("b1", "DEN", slot="PG")])
        wc = WinChance(data, self.TUESDAY_NOON)
        self.assertEqual(wc._starting_slots(), 3)  # star, out and dtd are in starting slots now
        # one slot: only the player with the most minutes on each day (2 games, 90% each)
        rest = wc._rest_of_week("A", self.DATES, 1)
        self.assertAlmostEqual(rest["PTS"][0], 2 * 0.9 * 33)
        # two slots: the day-to-day player (60%) has more minutes than the bench player; the
        # injured ones never play
        rest = wc._rest_of_week("A", self.DATES, 2)
        self.assertAlmostEqual(rest["PTS"][0], 2 * (0.9 * 33 + 0.6 * 22))
        rest = wc._rest_of_week("A", self.DATES, 9)
        self.assertAlmostEqual(rest["PTS"][0], 2 * (0.9 * 33 + 0.6 * 22 + 0.9 * 11))

    def test_nothing_without_a_week_in_progress_or_a_schedule(self):
        data = self._league(self._stats(), self._stats(), [], [])
        data.nba_games = []
        self.assertEqual(WinChance(data, self.TUESDAY_NOON).payload(), {})
        data = SampleLeague.build()
        for w in data.weeks:
            w.final = True
        self.assertEqual(WinChance(data, self.TUESDAY_NOON).payload(), {})


if __name__ == "__main__":
    unittest.main()
