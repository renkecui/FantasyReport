import unittest
from datetime import date, datetime, timezone
from types import SimpleNamespace

from nbafantasy.common.sync_error import SyncError
from nbafantasy.config.config import Config
from nbafantasy.espn.espn_client import EspnClient


class EspnClientSeasonTest(unittest.TestCase):
    def test_asks_espn_when_season_year_is_not_set(self):
        client = EspnClient(Config(league_id=1), current_season=lambda: 2027)
        self.assertEqual(client.season_year(), 2027)

    def test_a_set_season_year_wins_and_espn_is_not_asked(self):
        def never():
            raise AssertionError("ESPN should not be asked")
        self.assertEqual(EspnClient(Config(league_id=1, season_year=2025), current_season=never).season_year(), 2025)

    def test_a_missing_answer_from_espn_is_a_clear_error(self):
        for answer in (None, "2027", 0):
            with self.assertRaises(SyncError):
                EspnClient(Config(league_id=1), current_season=lambda a=answer: a).season_year()


class EspnClientDraftOrderTest(unittest.TestCase):
    """The first-round picks give the draft order; anything odd gives none."""

    @staticmethod
    def pick(team_id, round_num, round_pick):
        return SimpleNamespace(team=SimpleNamespace(team_id=team_id), round_num=round_num, round_pick=round_pick)

    NAMES = {1: "A", 2: "B", 3: "C"}

    def test_first_round_picks_in_pick_order(self):
        league = SimpleNamespace(draft=[self.pick(2, 1, 1), self.pick(3, 1, 2), self.pick(1, 1, 3),
                                        self.pick(1, 2, 1), self.pick(3, 2, 2), self.pick(2, 2, 3)])
        self.assertEqual(EspnClient.draft_order(league, self.NAMES), ["B", "C", "A"])

    def test_no_draft_yet(self):
        self.assertEqual(EspnClient.draft_order(SimpleNamespace(draft=[]), self.NAMES), [])

    def test_a_team_twice_in_round_one_gives_no_order(self):
        league = SimpleNamespace(draft=[self.pick(2, 1, 1), self.pick(2, 1, 2), self.pick(1, 1, 3)])
        self.assertEqual(EspnClient.draft_order(league, self.NAMES), [])


class EspnClientPlayerWeeksTest(unittest.TestCase):
    """Game-by-game player stats summed into fantasy weeks."""

    PERIODS = {1: ["1", "2", "3"], 2: ["4", "5"], 3: ["6"]}

    @staticmethod
    def game(**stats):
        return {"total": {"GP": 1, **stats}}

    def test_games_are_summed_by_week(self):
        stats = {"2026_total": {"avg": {"PTS": 20}}, "1": self.game(PTS=20, MIN=30), "3": self.game(PTS=10, MIN=20),
                 "5": self.game(PTS=7, MIN=12, TO=2)}
        weeks = EspnClient.group_games(stats, self.PERIODS)
        self.assertEqual(sorted(weeks), [1, 2])  # no game in week 3
        self.assertEqual(weeks[1].games, 2)
        self.assertEqual(weeks[1].totals["PTS"], 30)
        self.assertEqual(weeks[1].totals["MIN"], 50)
        self.assertEqual(weeks[2].totals["TO"], 2)
        self.assertEqual(weeks[2].totals["REB"], 0)

    def test_a_did_not_play_entry_is_not_a_game(self):
        weeks = EspnClient.group_games({"4": {"total": {"GP": 0, "MIN": 0}}, "6": {"total": None}}, self.PERIODS)
        self.assertEqual(weeks, {})

    def league(self, player_info):
        p = SimpleNamespace(playerId=7)
        return SimpleNamespace(teams=[SimpleNamespace(roster=[p])], matchup_ids={1: ["1"]}, player_info=player_info)

    def test_one_request_for_every_player(self):
        asked = []

        def info(playerId):
            asked.append(playerId)
            return SimpleNamespace(playerId=7, stats={"1": self.game(PTS=12)})
        client, league = EspnClient(Config(league_id=1)), self.league(info)
        weeks = client._player_weeks(league, 1, client._player_cards(league, extra_ids=[9, 7]))
        self.assertEqual(asked, [[7, 9]])  # a dropped starter's card comes in the same request
        self.assertEqual(weeks[7][1].totals["PTS"], 12)

    def test_espn_failing_gives_no_weeks_instead_of_failing_the_update(self):
        def info(playerId):
            raise RuntimeError("HTTP 500")
        self.assertEqual(EspnClient(Config(league_id=1))._player_cards(self.league(info)), {})


class EspnClientNbaScheduleTest(unittest.TestCase):
    """Each NBA team's games from today on: opponent, home or away, and start time in UTC."""
    ABBR = {0: "FA", 19: "ORL", 22: "POR", 2: "BOS"}
    # 2026-11-10 03:00 UTC = 10:00 PM in New York on Nov 9
    TIP = int(datetime(2026, 11, 10, 3, tzinfo=timezone.utc).timestamp() * 1000)

    def game(self, home, away, ms=TIP):
        return {"homeProTeamId": home, "awayProTeamId": away, "date": ms}

    def test_both_teams_get_the_game_with_home_and_away(self):
        sched = {22: {"20": [self.game(22, 19)]}, 19: {"20": [self.game(22, 19)]}}
        out = EspnClient.nba_schedule(sched, 20, self.ABBR)
        self.assertEqual(out["POR"], [{"start": "2026-11-10T03:00Z", "opp": "ORL", "home": True}])
        self.assertEqual(out["ORL"], [{"start": "2026-11-10T03:00Z", "opp": "POR", "home": False}])

    def test_keeps_only_today_and_the_days_ahead(self):
        sched = {2: {"19": [self.game(2, 19, 1)], "20": [self.game(2, 19, 2)], "27": [self.game(19, 2, 3)],
                     "28": [self.game(2, 19, 4)], "x": [self.game(2, 19, 5)]}}
        out = EspnClient.nba_schedule(sched, 20, self.ABBR, days=8)
        self.assertEqual([g["home"] for g in out["BOS"]], [True, False])  # days 20 and 27

    def test_a_game_without_a_set_time_is_marked(self):
        g = dict(self.game(22, 19), startTimeTBD=True)
        self.assertTrue(EspnClient.nba_schedule({22: {"20": [g]}}, 20, self.ABBR)["POR"][0]["tbd"])

    def test_free_agents_and_unknown_teams_are_left_out(self):
        sched = {0: {"20": [self.game(0, 19)]}, 99: {"20": [self.game(99, 19)]}, 19: {"20": [self.game(99, 19)]}}
        self.assertEqual(EspnClient.nba_schedule(sched, 20, self.ABBR), {})
        self.assertEqual(EspnClient.nba_schedule(None, 20, self.ABBR), {})


if __name__ == "__main__":
    unittest.main()


class EspnClientReuseTest(unittest.TestCase):
    """Reusing the last published league: finished weeks, draft and season aren't asked again."""
    from nbafantasy.models.categories import Categories as _C

    class FakeLeague:
        def __init__(self, current=3, names=("A", "B")):
            self.teams = [SimpleNamespace(team_id=i + 1, team_name=n, roster=[]) for i, n in enumerate(names)]
            self.currentMatchupPeriod = current
            self.scoringPeriodId, self.pro_schedule, self.matchup_ids, self.settings = 1, {}, {}, None
            self.asked = []

        def scoreboard(self, mp):
            self.asked.append(("scoreboard", mp))
            return []

        def box_scores(self, matchup_period):
            self.asked.append(("box_scores", matchup_period))
            stats = {c: {"value": 1} for c in EspnClientReuseTest._C.ALL}
            return [SimpleNamespace(home_team=1, away_team=2, winner="HOME", home_stats=stats, away_stats=stats,
                                    home_wins=5, home_losses=4, home_ties=0, away_wins=4, away_losses=5, away_ties=0)]

        def _fetch_draft(self):
            self.asked.append(("draft",))

    def published(self, refreshed_on, final_weeks=(1, 2), teams=("A", "B")):
        from nbafantasy.website.published_league import PublishedLeague
        row = lambda t, o: {"team": t, "opponent": o, "cat_wins": 5, "cat_losses": 4, "cat_ties": 0, "result": "W",
                            "stats": {c: 2 for c in self._C.ALL}}
        weeks = [{"number": n, "final": True, "rows": [row("A", "B"), row("B", "A")]} for n in final_weeks]
        return PublishedLeague({"schema_version": 2, "season_year": 2027, "refreshed_on": refreshed_on,
                                "teams": [{"name": t} for t in teams], "draft_order": ["B", "A"], "weeks": weeks})

    def run_with(self, previous, league):
        drafts = []
        client = EspnClient(Config(league_id=1), current_season=lambda: 2027, previous=previous, today="2026-12-03")
        client._connect = lambda draft=True: (drafts.append(draft), league)[1]
        return client._fetch(), drafts

    def test_same_day_reuses_finished_weeks_and_skips_the_draft(self):
        league = self.FakeLeague()
        data, drafts = self.run_with(self.published("2026-12-03"), league)
        self.assertEqual(league.asked, [("box_scores", 3)])  # only the week in progress, no scoreboard
        self.assertEqual(drafts, [False])
        self.assertEqual(data.draft_order, ["B", "A"])
        self.assertEqual(data.weeks[0].rows[0].stats["PTS"], 2)  # from the published file
        self.assertEqual(data.weeks[2].rows[0].result, "Live")
        self.assertEqual(data.refreshed_on, "2026-12-03")

    def test_the_first_update_of_a_new_day_reads_everything(self):
        league = self.FakeLeague()
        data, drafts = self.run_with(self.published("2026-12-02"), league)
        self.assertEqual([a for a in league.asked if a[0] == "box_scores"], [("box_scores", 1), ("box_scores", 2), ("box_scores", 3)])
        self.assertEqual(drafts, [True])
        self.assertEqual(data.refreshed_on, "2026-12-03")

    def test_a_week_that_just_finished_is_read_from_espn(self):
        league = self.FakeLeague(current=3)
        data, _ = self.run_with(self.published("2026-12-03", final_weeks=(1,)), league)
        self.assertEqual([a for a in league.asked if a[0] == "box_scores"], [("box_scores", 2), ("box_scores", 3)])
        self.assertTrue(data.weeks[1].final)

    def test_a_renamed_team_reads_everything(self):
        league = self.FakeLeague(names=("A", "C"))
        data, _ = self.run_with(self.published("2026-12-03"), league)
        self.assertIn(("draft",), league.asked)
        self.assertEqual(len([a for a in league.asked if a[0] == "box_scores"]), 3)


class StarterDaysTest(unittest.TestCase):
    """Games the starters played on each finished day: only games in a starting slot, dropped players included."""
    OPENING = date(2026, 10, 20)  # scoring period 1

    class FakeLeague:
        """Week 7 = scoring periods 42-48 (Mon Nov 30 - Sun Dec 6); today is period 45 (Thu Dec 3)."""
        def __init__(self, lineups, today=45):
            self.matchup_ids = {7: [str(p) for p in range(42, 49)]}
            self.scoringPeriodId = today
            self.lineups = lineups  # {period: {teamId: [(playerId, lineupSlotId)]}}
            self.asked = []
            self.espn_request = SimpleNamespace(league_get=self.league_get)
            self.teams = [SimpleNamespace(team_id=1, team_name="A", roster=[SimpleNamespace(playerId=1)]),
                          SimpleNamespace(team_id=2, team_name="B", roster=[SimpleNamespace(playerId=3)])]

        def league_get(self, params, headers):
            period = params["scoringPeriodId"]
            self.asked.append(period)
            side = lambda tid: {"teamId": tid, "rosterForCurrentScoringPeriod": {"entries": [
                {"playerId": pid, "lineupSlotId": slot} for pid, slot in self.lineups.get(period, {}).get(tid, [])]}}
            return {"schedule": [{"home": side(1), "away": side(2)}]}

    @staticmethod
    def card(*periods):
        return {str(p): {"total": {"GP": 1, "MIN": 30}} for p in periods}

    def test_counts_only_games_played_in_a_starting_slot_including_dropped_players(self):
        PG, BENCH, IR = 0, 12, 13
        league = self.FakeLeague({
            42: {1: [(1, PG), (2, PG)], 2: [(3, PG)]},      # Mon: player 2 starts for A (dropped later)
            43: {1: [(1, BENCH), (2, PG)], 2: [(3, IR)]},   # Tue: player 1 benched, 3 on IR
            44: {1: [(1, PG)], 2: [(3, PG)]},               # Wed: player 2 is gone
        })
        cards = {1: self.card(42, 43, 44), 2: self.card(42, 43), 3: self.card(42, 43, 44)}
        client = EspnClient(Config(league_id=1))
        starters = client._starter_lineups(league, {1: "A", 2: "B"}, 7, [{"start": "2026-10-20T23:00Z", "period": 1}], None)
        self.assertEqual(league.asked, [42, 43, 44])  # finished days only, not today (45)
        self.assertEqual(starters["ids"], {1, 2, 3})
        sg = client._starter_games(starters, cards, 7)
        self.assertEqual(sg, {"week": 7, "days": {"2026-11-30": {"A": 2, "B": 1},
                                                  "2026-12-01": {"A": 1, "B": 0},
                                                  "2026-12-02": {"A": 1, "B": 1}}})
        self.assertEqual(sum(d["A"] for d in sg["days"].values()), 4)  # dropped player's 2 games count; benched day doesn't

    def test_counted_days_are_reused_and_only_new_ones_asked(self):
        league = self.FakeLeague({44: {1: [(1, 0)], 2: []}})
        prev = SimpleNamespace(starter_days=lambda week: {"2026-11-30": {"A": 2, "B": 1}, "2026-12-01": {"A": 1, "B": 0}} if week == 7 else {})
        client = EspnClient(Config(league_id=1))
        starters = client._starter_lineups(league, {1: "A", 2: "B"}, 7, [{"start": "2026-10-20T23:00Z", "period": 1}], prev)
        self.assertEqual(league.asked, [44])
        sg = client._starter_games(starters, {1: self.card(44)}, 7)
        self.assertEqual(sg["days"], {"2026-11-30": {"A": 2, "B": 1}, "2026-12-01": {"A": 1, "B": 0}, "2026-12-02": {"A": 1, "B": 0}})

    def test_missing_lineups_give_nothing_instead_of_zeros(self):
        league = self.FakeLeague({})  # ESPN sends no roster entries
        client = EspnClient(Config(league_id=1))
        starters = client._starter_lineups(league, {1: "A", 2: "B"}, 7, [{"start": "2026-10-20T23:00Z", "period": 1}], None)
        self.assertIsNone(starters)
        self.assertEqual(client._starter_games(starters, {}, 7), {})

    def test_monday_has_no_finished_days_yet(self):
        league = self.FakeLeague({}, today=42)
        client = EspnClient(Config(league_id=1))
        starters = client._starter_lineups(league, {1: "A", 2: "B"}, 7, [{"start": "2026-10-20T23:00Z", "period": 1}], None)
        self.assertEqual(league.asked, [])
        self.assertEqual(client._starter_games(starters, {}, 7), {"week": 7, "days": {}})
