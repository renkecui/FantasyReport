import json
import unittest
from datetime import date, datetime, timezone
from types import SimpleNamespace

from nbafantasy.common.sync_error import SyncError
from nbafantasy.config.config import Config
from nbafantasy.espn.espn_client import EspnClient
from nbafantasy.espn.starter_days import StarterDays
from nbafantasy.models import Categories, TeamPlayerWeek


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


class EspnClientStandingsTest(unittest.TestCase):
    NAMES = {1: "A", 2: "B", 3: "C"}

    @staticmethod
    def team(team_id):
        return SimpleNamespace(team_id=team_id)

    def test_uses_espns_tiebreak_order(self):
        teams = [self.team(1), self.team(2), self.team(3)]
        league = SimpleNamespace(teams=teams, standings=lambda: [teams[1], teams[0], teams[2]])
        self.assertEqual(EspnClient.standings_order(league, self.NAMES), ["B", "A", "C"])

    def test_incomplete_answer_falls_back_to_team_order(self):
        teams = [self.team(1), self.team(2), self.team(3)]
        league = SimpleNamespace(teams=teams, standings=lambda: [teams[1]])
        self.assertEqual(EspnClient.standings_order(league, self.NAMES), ["A", "B", "C"])


class EspnClientPlayoffScheduleTest(unittest.TestCase):
    NAMES = {1: "A", 2: "B", 3: "C", 4: "D"}

    @staticmethod
    def matchup(a, b):
        return SimpleNamespace(home_team=a, away_team=b)

    def league(self):
        teams = [SimpleNamespace(team_id=i, schedule=[]) for i in self.NAMES]
        by_id = {t.team_id: t for t in teams}
        weeks = [[(1, 2), (3, 4)], [(1, 3), (2, 4)], [(1, 4), (2, 3)], [(1, 2), (3, 4)]]
        for pairs in weeks:
            for a, b in pairs:
                match = self.matchup(by_id[a], by_id[b])
                by_id[a].schedule.append(match)
                by_id[b].schedule.append(match)
        return SimpleNamespace(teams=teams, settings=SimpleNamespace(reg_season_count=4, playoff_team_count=2))

    def test_reads_playoff_settings_and_future_schedule_already_on_teams(self):
        league = self.league()
        self.assertEqual(EspnClient.league_settings(league), (4, 2))
        self.assertEqual(EspnClient.future_matchups(league, self.NAMES, current=2, regular_season=4), [
            {"week": 3, "team": "A", "opponent": "D"},
            {"week": 3, "team": "B", "opponent": "C"},
            {"week": 4, "team": "A", "opponent": "B"},
            {"week": 4, "team": "C", "opponent": "D"},
        ])

    def test_missing_settings_or_shifted_schedule_is_ignored(self):
        league = self.league()
        league.teams[3].schedule.pop(0)  # D's indexes no longer agree with its opponents
        future = EspnClient.future_matchups(league, self.NAMES, current=2, regular_season=4)
        self.assertNotIn({"week": 3, "team": "A", "opponent": "D"}, future)
        self.assertEqual(EspnClient.league_settings(SimpleNamespace(settings=None)), (0, 0))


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
        self.assertEqual([(g["period"], g["stats"]["PTS"]) for g in weeks[1].performances],
                         [(1, 20), (3, 10)])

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
            return SimpleNamespace(playerId=7, name="Seven", stats={"1": self.game(PTS=12)})
        client, league = EspnClient(Config(league_id=1)), self.league(info)
        cards, names, teams, metadata = client._player_cards(league, extra_ids=[9, 7])
        weeks = client._player_weeks(league, 1, cards)
        self.assertEqual(asked, [[7, 9]])  # a dropped starter's card comes in the same request
        self.assertEqual(names, {7: "Seven"})
        self.assertEqual(teams, {})
        self.assertEqual(metadata[7], {"percent_rostered": None, "acquired_at": None,
                                       "acquisition_type": ""})
        self.assertEqual(weeks[7][1].totals["PTS"], 12)

    def test_espn_failing_gives_no_weeks_instead_of_failing_the_update(self):
        def info(playerId):
            raise RuntimeError("HTTP 500")
        self.assertEqual(EspnClient(Config(league_id=1))._player_cards(self.league(info)), ({}, {}, {}, {}))

    def test_player_card_metadata_keeps_roster_percentage_and_latest_add(self):
        item = lambda kind: SimpleNamespace(playerId=7, type=kind)
        transactions = [
            SimpleNamespace(status="EXECUTED", date=1000, items=[item("ADD")]),
            SimpleNamespace(status="EXECUTED", date=2000, items=[item("DROP")]),
            SimpleNamespace(status="EXECUTED", date=3000, items=[item("TRADE")]),
        ]
        card = SimpleNamespace(playerId=7, acquisitionType="TRADE", transactions=transactions)
        wrap = {"ownership": {"percentOwned": 93.74}}
        self.assertEqual(EspnClient._card_metadata(wrap, card), {
            "percent_rostered": 93.74, "acquired_at": 3000, "acquisition_type": "TRADE",
        })


class EspnClientTeamPlayersTest(unittest.TestCase):
    """Team leaders use the stats ESPN credited to that team and week."""

    def test_completed_matchup_players_keep_espns_applied_stats(self):
        lineup = [
            SimpleNamespace(playerId=11, name="Was here", points_breakdown={"GP": 3, "PTS": 42, "REB": 17}),
            SimpleNamespace(playerId=12, name="No game", points_breakdown={}),
        ]
        players = EspnClient._box_players(lineup)
        self.assertEqual([(p.player_id, p.name, p.games, p.totals["PTS"]) for p in players],
                         [(11, "Was here", 3, 42), (12, "No game", 0, 0)])

    def test_live_players_count_only_days_started_for_that_team(self):
        lineups = {42: {"A": [1]}, 43: {"A": [2], "B": [1]}}
        cards = {
            1: {"42": {"total": {"GP": 1, "MIN": 20, "PTS": 10}},
                "43": {"total": {"GP": 1, "MIN": 25, "PTS": 12}}},
            2: {"43": {"total": {"GP": 1, "MIN": 30, "PTS": 15}}},
        }
        teams = EspnClient._team_players_from_lineups(lineups, cards, {1: "Moved", 2: "Added"})
        a = {p.name: p for p in teams["A"]}
        b = {p.name: p for p in teams["B"]}
        self.assertEqual((a["Moved"].games, a["Moved"].totals["PTS"]), (1, 10))
        self.assertEqual((a["Added"].games, a["Added"].totals["PTS"]), (1, 15))
        self.assertEqual((b["Moved"].games, b["Moved"].totals["PTS"]), (1, 12))
        self.assertEqual((a["Moved"].performances[0]["period"],
                          b["Moved"].performances[0]["period"]), (42, 43))

    def test_completed_week_performances_match_only_games_credited_to_each_team(self):
        totals = lambda pts: {stat: pts if stat == "PTS" else 0 for stat in Categories.PLAYER_STATS}
        performance = lambda period, pts: {"period": period, "stats": totals(pts)}
        players = [
            TeamPlayerWeek(7, "Moved", games=1, totals=totals(10)),
            TeamPlayerWeek(7, "Moved", games=1, totals=totals(20)),
        ]
        assigned = EspnClient._performance_partition(players, [
            performance(1, 10), performance(2, 7), performance(3, 20),
        ])
        self.assertEqual([[game["period"] for game in games] for games in assigned], [[1], [3]])


class EspnClientFreeAgentsTest(unittest.TestCase):
    @staticmethod
    def player(name="Available", injury="ACTIVE"):
        return SimpleNamespace(
            playerId=12345, name=name, proTeam="BOS", injuryStatus=injury, eligibleSlots=["PG", "G", "UT", "BE"],
            stats={"2027_total": {"avg": {"MIN": 28, "FGA": 10, "FGM": 5, "PTS": 15}}})

    def test_reads_the_top_free_agents_as_unrostered_players(self):
        asked = []
        league = SimpleNamespace(free_agents=lambda size: (asked.append(size), [self.player()])[1])
        client = EspnClient(Config(league_id=1))
        client.year = 2027
        players = client._free_agents(league)
        self.assertEqual(asked, [EspnClient.FREE_AGENT_COUNT])
        self.assertEqual((players[0].slot, players[0].name, players[0].positions), ("FA", "Available", "PG"))
        self.assertEqual(players[0].player_id, 12345)
        self.assertEqual((players[0].stats["MIN"], players[0].stats["PTS"]), (28, 15))

    def test_missing_free_agent_method_is_an_empty_optional_extra(self):
        self.assertEqual(EspnClient(Config(league_id=1))._free_agents(SimpleNamespace()), [])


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
            self.current_week = 1
            self.asked = []
            self.espn_request = SimpleNamespace(league_get=self.league_get)

        def league_get(self, params, headers):
            mp = json.loads(headers["x-fantasy-filter"])["schedule"]["filterMatchupPeriodIds"]["value"][0]
            self.asked.append(("live", mp))
            score = lambda w, l: {"wins": w, "losses": l, "ties": 0,
                                  "scoreByStat": {"0": {"score": 7, "result": "WIN"}, "6": {"score": 3, "result": "LOSS"}}}
            return {"schedule": [{"matchupPeriodId": mp, "home": {"teamId": 1, "cumulativeScore": score(5, 4)},
                                  "away": {"teamId": 2, "cumulativeScore": score(4, 5)}}]}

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
        return PublishedLeague({"schema_version": 3, "season_year": 2027, "refreshed_on": refreshed_on,
                                "teams": [{"name": t} for t in teams], "draft_order": ["B", "A"], "weeks": weeks})

    def run_with(self, previous, league):
        drafts = []
        client = EspnClient(Config(league_id=1), current_season=lambda: 2027, previous=previous, today="2026-12-03")
        client._connect = lambda draft=True: (drafts.append(draft), league)[1]
        return client._fetch(), drafts

    def test_same_day_reuses_finished_weeks_and_skips_the_draft(self):
        league = self.FakeLeague()
        data, drafts = self.run_with(self.published("2026-12-03"), league)
        self.assertEqual(league.asked, [("live", 3)])  # only the week in progress, no scoreboard
        self.assertEqual(drafts, [False])
        self.assertEqual(data.draft_order, ["B", "A"])
        self.assertEqual(data.weeks[0].rows[0].stats["PTS"], 2)  # from the published file
        live = data.weeks[2].rows
        self.assertEqual([(r.team, r.result, r.cat_wins, r.cat_losses) for r in live], [("A", "Live", 5, 4), ("B", "Live", 4, 5)])
        self.assertEqual((live[0].stats["PTS"], live[0].stats["REB"], live[0].stats["AST"]), (7, 3, 0))
        self.assertEqual(data.refreshed_on, "2026-12-03")

    def test_the_first_update_of_a_new_day_reads_everything(self):
        league = self.FakeLeague()
        data, drafts = self.run_with(self.published("2026-12-02"), league)
        self.assertEqual([a for a in league.asked if a[0] in ("box_scores", "live")], [("live", 3), ("box_scores", 1), ("box_scores", 2)])
        self.assertEqual(drafts, [True])
        self.assertEqual(data.refreshed_on, "2026-12-03")

    def test_a_week_that_just_finished_is_read_from_espn(self):
        league = self.FakeLeague(current=3)
        data, _ = self.run_with(self.published("2026-12-03", final_weeks=(1,)), league)
        self.assertEqual([a for a in league.asked if a[0] in ("box_scores", "live")], [("live", 3), ("box_scores", 2)])
        self.assertTrue(data.weeks[1].final)

    def test_a_renamed_team_reads_everything(self):
        league = self.FakeLeague(names=("A", "C"))
        data, _ = self.run_with(self.published("2026-12-03"), league)
        self.assertIn(("draft",), league.asked)
        self.assertEqual(len([a for a in league.asked if a[0] in ("box_scores", "live")]), 3)


class StarterDaysTest(unittest.TestCase):
    """Games the starters played on each finished day: only games in a starting slot, dropped players included."""
    OPENING = date(2026, 10, 20)  # scoring period 1

    class FakeLeague:
        """Week 7 = scoring periods 42-48 (Mon Nov 30 - Sun Dec 6); today is period 45 (Thu Dec 3)."""
        def __init__(self, lineups, today=45):
            self.matchup_ids = {7: [str(p) for p in range(42, 49)]}
            self.scoringPeriodId = today
            self.settings = None
            self.lineups = lineups  # {period: {teamId: [(playerId, lineupSlotId)]}}
            self.asked = []
            self.espn_request = SimpleNamespace(league_get=self.league_get)
            self.teams = [SimpleNamespace(team_id=1, team_name="A",
                                          roster=[SimpleNamespace(playerId=1, proTeam="BOS")]),
                          SimpleNamespace(team_id=2, team_name="B",
                                          roster=[SimpleNamespace(playerId=3, proTeam="ORL")])]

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
                                                  "2026-12-02": {"A": 1, "B": 1}},
                              "lineups": {"2026-11-30": {"A": [1, 2], "B": [3]},
                                          "2026-12-01": {"A": [2], "B": []},
                                          "2026-12-02": {"A": [1], "B": [3]}}})
        self.assertEqual(sum(d["A"] for d in sg["days"].values()), 4)  # dropped player's 2 games count; benched day doesn't

    def test_saved_lineups_set_games_for_today_and_each_future_day(self):
        league = self.FakeLeague({
            46: {1: [(1, 0)], 2: [(3, 0)]},
            47: {1: [(1, 0)], 2: [(3, 0)]},
            48: {1: [(1, 0)], 2: [(3, 0)]},
        })
        games = [
            {"start": "2026-10-21T00:00Z", "period": 1, "away": "BOS", "home": "ORL"},
            {"start": "2026-12-04T00:00Z", "period": 45, "away": "BOS", "home": "ORL"},
            {"start": "2026-12-05T00:00Z", "period": 46, "away": "BOS", "home": "POR"},
            {"start": "2026-12-06T00:00Z", "period": 47, "away": "ORL", "home": "POR"},
        ]
        saved = EspnClient._saved_starter_lineups(
            league, {1: "A", 2: "B"}, 7, games, {"A": [(1, 0)], "B": [(3, 0)]})
        self.assertEqual(league.asked, [46, 47, 48])
        self.assertEqual(sorted(saved), [45, 46, 47, 48])
        sd = StarterDays(league, {1: "A", 2: "B"}, 7, self.OPENING)
        starters = {"days": sd, "reused_lineups": {}, "lineups": {}}
        scheduled = EspnClient._scheduled_starter_games(starters, saved, games, {1: "BOS", 3: "ORL"})
        self.assertEqual(scheduled, {
            "2026-12-03": {"A": 1, "B": 1},
            "2026-12-04": {"A": 1, "B": 0},
            "2026-12-05": {"A": 0, "B": 1},
            "2026-12-06": {"A": 0, "B": 0},
        })

    def test_saved_lineups_use_the_full_calendar_week_when_matchup_ids_stop_at_today(self):
        league = self.FakeLeague({
            46: {1: [(1, 0)], 2: [(3, 0)]},
            47: {1: [(1, 0)], 2: [(3, 0)]},
            48: {1: [(1, 0)], 2: [(3, 0)]},
        })
        league.matchup_ids = {7: ["42", "43", "44", "45"]}
        saved = EspnClient._saved_starter_lineups(
            league, {1: "A", 2: "B"}, 7,
            [{"start": "2026-10-20T23:00Z", "period": 1}],
            {"A": [(1, 0)], "B": [(3, 0)]})
        self.assertEqual(league.asked, [46, 47, 48])
        self.assertEqual(sorted(saved), [45, 46, 47, 48])

    def test_counted_days_are_reused_and_only_new_ones_asked(self):
        league = self.FakeLeague({44: {1: [(1, 0)], 2: []}})
        prev = SimpleNamespace(
            starter_days=lambda week: {"2026-11-30": {"A": 2, "B": 1}, "2026-12-01": {"A": 1, "B": 0}} if week == 7 else {},
            starter_lineups=lambda week: {"2026-11-30": {"A": [1, 2], "B": [3]}, "2026-12-01": {"A": [2], "B": []}} if week == 7 else {})
        client = EspnClient(Config(league_id=1))
        starters = client._starter_lineups(league, {1: "A", 2: "B"}, 7, [{"start": "2026-10-20T23:00Z", "period": 1}], prev)
        self.assertEqual(league.asked, [44])
        self.assertEqual(starters["ids"], {1, 2, 3})  # reused days' starters get player cards too
        cards = {1: self.card(42, 44), 2: self.card(42, 43), 3: self.card(42)}
        sg = client._starter_games(starters, cards, 7)
        self.assertEqual(sg["days"], {"2026-11-30": {"A": 2, "B": 1}, "2026-12-01": {"A": 1, "B": 0}, "2026-12-02": {"A": 1, "B": 0}})
        self.assertEqual(sg["lineups"]["2026-11-30"], {"A": [1, 2], "B": [3]})

    def test_a_reused_days_games_are_counted_again_from_the_latest_cards(self):
        """The lineup is reused, but a game that finished late or a stat correction still comes through."""
        league = self.FakeLeague({43: {1: [(1, 0)], 2: []}, 44: {1: [(1, 0)], 2: []}})
        prev = SimpleNamespace(starter_days=lambda week: {"2026-11-30": {"A": 1, "B": 0}},  # counted early: B's game wasn't in yet
                               starter_lineups=lambda week: {"2026-11-30": {"A": [1], "B": [3]}})
        client = EspnClient(Config(league_id=1))
        starters = client._starter_lineups(league, {1: "A", 2: "B"}, 7, [{"start": "2026-10-20T23:00Z", "period": 1}], prev)
        sg = client._starter_games(starters, {1: self.card(42, 44), 3: self.card(42)}, 7)
        self.assertEqual(sg["days"]["2026-11-30"], {"A": 1, "B": 1})
        self.assertEqual(league.asked, [43, 44])  # still no request for Monday's lineup
        # Without player cards the counts published before are kept.
        starters = client._starter_lineups(league, {1: "A", 2: "B"}, 7, [{"start": "2026-10-20T23:00Z", "period": 1}], prev)
        self.assertEqual(client._starter_games(dict(starters, lineups={}), {}, 7)["days"]["2026-11-30"], {"A": 1, "B": 0})

    def test_a_counted_day_without_its_lineups_is_asked_again(self):
        league = self.FakeLeague({42: {1: [(1, 0)], 2: [(3, 0)]}, 43: {1: [(1, 0)], 2: [(3, 0)]}, 44: {1: [(1, 0)], 2: []}})
        prev = SimpleNamespace(starter_days=lambda week: {"2026-11-30": {"A": 2, "B": 1}},  # a file from before lineups were kept
                               starter_lineups=lambda week: {})
        client = EspnClient(Config(league_id=1))
        client._starter_lineups(league, {1: "A", 2: "B"}, 7, [{"start": "2026-10-20T23:00Z", "period": 1}], prev)
        self.assertEqual(league.asked, [42, 43, 44])

    def test_a_day_missing_from_espns_list_of_the_weeks_days_still_counts(self):
        league = self.FakeLeague({42: {1: [(1, 0)], 2: []}, 43: {1: [(1, 0)], 2: []}, 44: {1: [(1, 0)], 2: []}})
        league.matchup_ids = {7: ["42", "43"]}  # ESPN hasn't scored Wednesday yet
        client = EspnClient(Config(league_id=1))
        client._starter_lineups(league, {1: "A", 2: "B"}, 7, [{"start": "2026-10-20T23:00Z", "period": 1}], None)
        self.assertEqual(league.asked, [42, 43, 44])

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
        self.assertEqual(client._starter_games(starters, {}, 7), {"week": 7, "days": {}, "lineups": {}})


class LiveScoreTest(unittest.TestCase):
    """The week in progress: ESPN's live score when it sends one, else its matchup score."""

    @staticmethod
    def score(wins, losses, ties, pts):
        return {"wins": wins, "losses": losses, "ties": ties,
                "scoreByStat": {"0": {"score": pts, "result": "WIN"}, "19": {"score": 0.47, "result": "LOSS"},
                                "99": {"score": 5, "result": None}}}

    def test_the_live_score_wins_over_the_lagging_matchup_score(self):
        side = {"teamId": 1, "cumulativeScore": self.score(2, 7, 0, 248), "cumulativeScoreLive": self.score(6, 2, 1, 301)}
        score, live = EspnClient.live_score(side)
        self.assertTrue(live)
        self.assertEqual((score["wins"], score["losses"], score["ties"]), (6, 2, 1))
        self.assertEqual(score["stats"], {"PTS": 301, "FG%": 0.47})  # unknown stat ids are left out

    def test_without_a_live_score_the_matchup_score_is_used(self):
        score, live = EspnClient.live_score({"teamId": 1, "cumulativeScore": self.score(2, 7, 0, 248)})
        self.assertFalse(live)
        self.assertEqual((score["wins"], score["losses"], score["stats"]["PTS"]), (2, 7, 248))

    def test_no_score_yet_is_zeros(self):
        score, live = EspnClient.live_score({"teamId": 1})
        self.assertEqual((score["wins"], score["losses"], score["ties"], score["stats"]), (0, 0, 0, {}))

    def test_the_live_week_asks_for_live_scores_and_today_in_one_request(self):
        asked = []

        def league_get(params, headers):
            asked.append((params, json.loads(headers["x-fantasy-filter"])))
            return {"schedule": [{"home": {"teamId": 1, "cumulativeScoreLive": self.score(6, 2, 1, 301)},
                                  "away": {"teamId": 2, "cumulativeScoreLive": self.score(2, 6, 1, 250)}},
                                 {"home": {"teamId": 3}, "away": {}}]}  # a bye
        league = SimpleNamespace(current_week=52, espn_request=SimpleNamespace(league_get=league_get))
        client = EspnClient(Config(league_id=1))
        week = client._week(league, {1: "A", 2: "B", 3: "C"}, 9, 9, client._live_schedule(league, 9))
        self.assertIn("mLiveScoring", asked[0][0]["view"])
        self.assertEqual(asked[0][0]["scoringPeriodId"], 52)
        self.assertEqual(asked[0][1]["schedule"]["filterMatchupPeriodIds"]["value"], [9])
        self.assertEqual([(r.team, r.opponent, r.cat_wins, r.cat_losses, r.cat_ties, r.result) for r in week.rows],
                         [("A", "B", 6, 2, 1, "Live"), ("B", "A", 2, 6, 1, "Live")])
        self.assertFalse(week.final)


class LiveTotalsTest(unittest.TestCase):
    """The week in progress added up from the starters' games, used where ESPN's score is behind."""
    from nbafantasy.models.categories import Categories as _C

    @staticmethod
    def game(**s):
        return {"total": {"GP": 1, "MIN": 30, **s}}

    def cards(self):
        return {
            1: {"42": self.game(PTS=30, FGM=10, FGA=20, FTM=8, FTA=10, REB=5, AST=4, STL=1, BLK=0, TO=3),
                "43": self.game(PTS=20, FGM=8, FGA=16, FTM=4, FTA=4, REB=3, AST=6, TO=1)},  # benched on 43
            2: {"43": self.game(PTS=10, FGM=4, FGA=10, FTM=2, FTA=2, **{"3PM": 0}, REB=12, BLK=3, TO=2)},
            3: {"42": self.game(PTS=25, FGM=9, FGA=18, FTM=5, FTA=6, **{"3PM": 2}, REB=8, AST=2, STL=2, BLK=1, TO=4),
                "43": self.game(PTS=12, FGM=5, FGA=9, FTM=2, FTA=4, REB=2, AST=1, TO=0)},
        }

    def test_adds_up_only_the_starters_games_and_works_out_the_percentages(self):
        from nbafantasy.espn.live_totals import LiveTotals
        totals = LiveTotals.team_totals({42: {"A": [1], "B": [3]}, 43: {"A": [2], "B": [3]}}, self.cards())
        self.assertEqual(totals["A"]["PTS"], 40)  # player 1's 30 on Monday + player 2's 10 on Tuesday
        self.assertEqual(totals["A"]["REB"], 17)
        self.assertEqual(totals["A"]["FG%"], round(14 / 30, 4))
        self.assertEqual(totals["A"]["FT%"], round(10 / 12, 4))
        self.assertEqual(totals["B"]["PTS"], 37)
        self.assertEqual(totals["B"]["TO"], 4)

    def test_compare_counts_fewer_turnovers_as_a_win_and_equal_values_as_ties(self):
        from nbafantasy.espn.live_totals import LiveTotals
        a = {c: 1 for c in self._C.ALL}
        b = dict(a, PTS=0, TO=2, REB=2)
        self.assertEqual(LiveTotals.compare(a, b), (2, 1, 6))

    def row(self, team, opp, w, l, t, pts):
        from nbafantasy.models.matchup_row import MatchupRow
        return MatchupRow(team=team, opponent=opp, cat_wins=w, cat_losses=l, cat_ties=t, result="Live",
                          stats={c: (pts if c == "PTS" else 0) for c in self._C.ALL})

    def test_replaces_only_matchups_where_espn_is_behind(self):
        from nbafantasy.espn.live_totals import LiveTotals
        from nbafantasy.models.week import Week
        week = Week(9, False, [self.row("A", "B", 2, 7, 0, 10), self.row("B", "A", 7, 2, 0, 20),
                               self.row("C", "D", 5, 4, 0, 50), self.row("D", "C", 4, 5, 0, 50)])
        totals = LiveTotals.team_totals({42: {"A": [1], "B": [3], "C": [2], "D": [2]}}, self.cards())
        replaced = LiveTotals.apply(week, totals)
        self.assertEqual(replaced, ["A vs B"])  # C vs D: ESPN's 100 points already count every game
        a, b, c = week.rows[0], week.rows[1], week.rows[2]
        self.assertEqual((a.team, a.stats["PTS"], b.stats["PTS"]), ("A", 30, 25))
        self.assertEqual((a.cat_wins + a.cat_losses + a.cat_ties), 9)
        self.assertEqual((a.cat_wins, a.cat_losses, a.cat_ties), (b.cat_losses, b.cat_wins, b.cat_ties))
        self.assertEqual(a.result, "Live")
        self.assertEqual((c.cat_wins, c.stats["PTS"]), (5, 50))

    def test_the_client_adds_up_every_day_of_the_week_so_far_today_included(self):
        from nbafantasy.espn.starter_days import StarterDays
        from nbafantasy.models.week import Week
        league = SimpleNamespace(matchup_ids={7: ["42"]}, scoringPeriodId=43)
        sd = StarterDays(league, {1: "A", 2: "B"}, 7, date(2026, 10, 20))
        starters = {"days": sd, "reused": {}, "reused_lineups": {}, "lineups": {42: {"A": [1], "B": [3]}}, "ids": {1, 3}}
        week = Week(7, False, [self.row("A", "B", 1, 8, 0, 0), self.row("B", "A", 8, 1, 0, 0)])
        EspnClient(Config(league_id=1))._catch_up_live_week(week, league, starters, {"A": [2], "B": [3]}, self.cards())
        self.assertEqual((week.rows[0].stats["PTS"], week.rows[1].stats["PTS"]), (40, 37))

    def test_a_missing_days_lineup_keeps_espns_score(self):
        from nbafantasy.espn.starter_days import StarterDays
        from nbafantasy.models.week import Week
        league = SimpleNamespace(matchup_ids={7: ["42"]}, scoringPeriodId=44)
        sd = StarterDays(league, {1: "A", 2: "B"}, 7, date(2026, 10, 20))
        starters = {"days": sd, "reused": {}, "reused_lineups": {}, "lineups": {42: {"A": [1], "B": [3]}}, "ids": {1, 3}}
        week = Week(7, False, [self.row("A", "B", 1, 8, 0, 0), self.row("B", "A", 8, 1, 0, 0)])
        EspnClient(Config(league_id=1))._catch_up_live_week(week, league, starters, {"A": [2], "B": [3]}, self.cards())
        self.assertEqual(week.rows[0].cat_wins, 1)  # Tuesday's lineup (43) is unknown


    def test_days_after_the_seasons_last_week_do_not_count(self):
        """After the final matchup the NBA (and ESPN's day count) goes on."""
        from nbafantasy.espn.starter_days import StarterDays
        league = SimpleNamespace(matchup_ids={7: ["42", "43"]}, scoringPeriodId=60)  # week 7 is days 42-48
        sd = StarterDays(league, {1: "A"}, 7, date(2026, 10, 20))
        self.assertEqual(sd.finished_periods(), list(range(42, 49)))
        starters = {"days": sd, "reused": {}, "reused_lineups": {}, "lineups": {p: {"A": [1]} for p in range(42, 49)}}
        self.assertEqual(sorted(EspnClient._week_lineups(league, starters, {"A": [2]})), list(range(42, 49)))
        league.scoringPeriodId = 48  # the week's last day is still today
        self.assertEqual(sd.finished_periods(), list(range(42, 48)))
        self.assertEqual(EspnClient._week_lineups(league, starters, {"A": [2]})[48], {"A": [2]})


class TodaySoFarTest(unittest.TestCase):
    """Today's active starters and those with stats, for the live starter-game count."""

    def test_slots_of_the_starters_who_have_played_today(self):
        from nbafantasy.espn.starter_days import StarterDays
        schedule = [{"home": {"teamId": 1, "rosterForCurrentScoringPeriod": {"entries": [
                        {"playerId": 1, "lineupSlotId": 0}, {"playerId": 2, "lineupSlotId": 11},
                        {"playerId": 3, "lineupSlotId": 9}, {"playerId": 4, "lineupSlotId": 12}]}},
                     "away": {"teamId": 2, "rosterForCurrentScoringPeriod": {"entries": [{"playerId": 5, "lineupSlotId": 4}]}}}]
        starters = StarterDays.parse_starters(schedule, {1: "A", 2: "B"})
        self.assertEqual(starters, {"A": [(1, 0), (2, 11), (3, 9)], "B": [(5, 4)]})  # the bench player is left out
        played = {"59": {"total": {"GP": 1, "MIN": 30}}}
        cards = {1: played, 2: played, 3: {"59": {"total": {"GP": 0, "MIN": 0}}}, 4: played}
        names = {1: "Guard", 2: "Wing", 3: "Big"}  # player 2's name kept; a dropped player has no name
        self.assertEqual(StarterDays.played_today(starters, 59, cards, names),
                         {"A": [{"slot": "PG", "name": "Guard"}, {"slot": "UTIL", "name": "Wing"}], "B": []})
        self.assertEqual(StarterDays.played_today(starters, 59, cards, {})["A"][0], {"slot": "PG", "name": ""})
        self.assertEqual(StarterDays.starter_details(starters, names, {1: "BOS", 2: "ORL", 3: "POR", 5: "MIA"}), {
            "A": [{"slot": "PG", "name": "Guard", "nba_team": "BOS"},
                  {"slot": "UTIL", "name": "Wing", "nba_team": "ORL"},
                  {"slot": "PF/C", "name": "Big", "nba_team": "POR"}],
            "B": [{"slot": "C", "name": "", "nba_team": "MIA"}],
        })

    def test_no_today_without_player_cards(self):
        from nbafantasy.espn.starter_days import StarterDays
        sd = StarterDays(SimpleNamespace(matchup_ids={7: ["42"]}, scoringPeriodId=43), {}, 7, date(2026, 10, 20))
        starters = {"days": sd, "reused": {}, "reused_lineups": {}, "lineups": {}, "ids": set()}
        self.assertNotIn("today", EspnClient._starter_games(starters, {}, 7, (43, {"A": [(1, 0)]})))
        sg = EspnClient._starter_games(starters, {1: {"43": {"total": {"GP": 1}}}}, 7,
                                       (43, {"A": [(1, 0)]}), {1: "Guard"}, nba_teams={1: "BOS"})
        self.assertEqual(sg["today"], {
            "day": "2026-12-01",
            "starters": {"A": [{"slot": "PG", "name": "Guard", "nba_team": "BOS"}]},
            "played": {"A": [{"slot": "PG", "name": "Guard"}]},
        })
