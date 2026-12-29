import json
import re
import unittest
from datetime import datetime, timezone
from pathlib import Path

from nbafantasy.models.categories import Categories
from nbafantasy.website.league_json import LeagueJson
from tests.sample_league import SampleLeague


class LeagueJsonTest(unittest.TestCase):
    def setUp(self):
        self.data = SampleLeague.build()
        self.league = LeagueJson(self.data, "Test League", 2027,
                                now=datetime(2026, 11, 9, 13, 0, tzinfo=timezone.utc))
        self.p = self.league.payload()

    def test_top_level_fields(self):
        self.assertEqual(self.p["schema_version"], LeagueJson.SCHEMA_VERSION)
        self.assertEqual(self.p["generated_at"], "2026-11-09T13:00:00+00:00")
        self.assertNotIn("my_team", self.p)  # the website gets "my team" from the login
        self.assertEqual(self.p["categories"], list(Categories.ALL))
        self.assertEqual([t["name"] for t in self.p["teams"]], self.data.teams)  # ESPN order
        self.assertEqual([r["team"] for r in self.p["season"]], self.data.teams)
        self.assertEqual(self.p["lower_is_better"], ["TO"])
        self.assertEqual(self.p["win_chance"], {})  # the sample league has no NBA schedule
        self.assertEqual(self.p["playoff_chance"], {})  # the sample has no ESPN playoff settings

    def test_playoff_projection_is_published_from_league_settings_and_schedule(self):
        self.data.regular_season_weeks = 6
        self.data.playoff_team_count = 4
        self.data.future_matchups = [
            {"week": 6, "team": self.data.teams[i], "opponent": self.data.teams[i + 1]}
            for i in range(0, len(self.data.teams), 2)
        ]
        chance = self.league.payload()["playoff_chance"]
        self.assertEqual(chance["playoff_teams"], 4)
        self.assertEqual(chance["regular_season_weeks"], 6)
        self.assertEqual(chance["remaining_matchups"], 8)  # four live plus four in week 6
        self.assertEqual(set(chance["teams"]), set(self.data.teams))
        self.assertEqual(set(next(iter(chance["teams"].values()))), {"make", "bye", "last", "place"})

    def test_espn_standings_order_is_published(self):
        self.data.standings = list(reversed(self.data.teams))
        self.assertEqual(self.league.payload()["standings"], self.data.standings)

    def test_weeks_rosters_and_season(self):
        self.assertEqual(len(self.p["weeks"]), len(self.data.weeks))
        self.assertFalse(self.p["weeks"][-1]["final"])
        self.assertEqual(self.p["weeks"][-1]["rows"][0]["result"], "Live")
        self.assertEqual(len(self.p["season"]), 8)
        self.assertEqual(len(self.p["season_completed"]), 8)
        first = self.p["season"][0]
        self.assertEqual(first["weeks"], 5)
        self.assertAlmostEqual(first["per_week"]["stats"]["PTS"], first["stats"]["PTS"] / 5, places=2)
        self.assertEqual(set(first["per_week"]["ranks"]), set(Categories.ALL))
        live_pts = sum(r["stats"]["PTS"] for r in self.p["weeks"][-1]["rows"])
        self.assertEqual(sum(r["stats"]["PTS"] for r in self.p["season"])
                         - sum(r["stats"]["PTS"] for r in self.p["season_completed"]), live_pts)
        self.assertEqual(set(self.p["rosters"]), set(self.data.teams))
        player = self.p["rosters"][self.data.teams[0]][0]
        self.assertEqual(player["slot"], "PG")
        self.assertIn("id", player)
        self.assertEqual(set(("percent_rostered", "acquired_at", "acquisition_type")) - set(player), set())
        self.assertIn("FG%", player["stats"])
        credited = self.p["weeks"][0]["players"][self.data.teams[0]][0]
        self.assertEqual(set(credited), {"id", "name", "games", "totals", "performances"})
        self.assertIn("PTS", credited["totals"])
        self.assertTrue(credited["performances"])
        self.assertEqual(set(credited["performances"][0]["stats"]), set(Categories.HIGHLIGHTS))

    def test_free_agents_are_published_without_roster_history(self):
        source = self.data.rosters[self.data.teams[0]].players[0]
        self.data.free_agents = [source]
        player = self.league.payload()["free_agents"][0]
        self.assertEqual(player["name"], source.name)
        self.assertEqual(player["id"], source.player_id)
        self.assertEqual(player["stats"]["PTS"], round(source.stats["PTS"], 2))
        self.assertNotIn("weeks", player)

    def test_player_weeks_are_summed_stats_with_shooting_percentages(self):
        source = self.data.rosters[self.data.teams[0]].in_lineup_order()[0]
        player = self.p["rosters"][self.data.teams[0]][0]
        self.assertTrue(source.weeks)
        self.assertEqual(list(player["weeks"]), [str(w) for w in sorted(source.weeks)])
        week, pw = sorted(source.weeks.items())[0]
        out = player["weeks"][str(week)]
        self.assertEqual(out["games"], pw.games)
        self.assertAlmostEqual(out["totals"]["PTS"], pw.totals["PTS"], places=1)
        self.assertAlmostEqual(out["totals"]["FG%"], pw.totals["FGM"] / pw.totals["FGA"], places=3)

    def test_season_schedule_for_the_schedule_page(self):
        self.data.nba_games = [{"start": "2026-11-10T03:00Z", "away": "ORL", "home": "POR", "period": 21, "tbd": True}]
        self.data.fantasy_weeks = [{"number": 4, "start": "2026-11-09", "end": "2026-11-15"}]
        p = self.league.payload()
        self.assertEqual(p["nba_games"], [{"start": "2026-11-10T03:00Z", "away": "ORL", "home": "POR", "tbd": True}])
        self.assertEqual(p["fantasy_weeks"], self.data.fantasy_weeks)

    def test_finished_weeks_read_back_the_same(self):
        from nbafantasy.website.published_league import PublishedLeague
        self.data.refreshed_on = "2026-11-09"
        back = PublishedLeague.parse(self.league.payload(), LeagueJson.SCHEMA_VERSION)
        self.assertEqual(back.refreshed_on, "2026-11-09")
        self.assertTrue(back.reusable("2026-11-09", 2027) and not back.reusable("2026-11-10"))
        finals = [w for w in self.data.weeks if w.final]
        self.assertEqual(sorted(back.final_weeks()), [w.number for w in finals])
        for w in finals:
            got = back.final_weeks()[w.number]
            self.assertEqual([(r.team, r.result, r.cat_wins) for r in got.rows],
                             [(r.team, r.result, r.cat_wins) for r in w.rows])
            team = self.data.teams[0]
            self.assertEqual([(p.player_id, p.name, p.games) for p in got.players[team]],
                             [(p.player_id, p.name, p.games) for p in w.players[team]])
            if got.players[team]:
                self.assertAlmostEqual(got.players[team][0].totals["PTS"],
                                       w.players[team][0].totals["PTS"], places=1)
                self.assertEqual(got.players[team][0].performances,
                                 self.league.payload()["weeks"][w.number - 1]["players"][team][0]["performances"])
        self.assertIsNone(PublishedLeague.parse({"schema_version": 1, "weeks": [1]}, LeagueJson.SCHEMA_VERSION))

    def test_a_finished_week_without_a_result_yet_is_read_again(self):
        from nbafantasy.website.published_league import PublishedLeague
        payload = json.loads(LeagueJson(self.data, "T", 2027).to_text())
        final = [w for w in payload["weeks"] if w["final"]]
        final[-1]["rows"][0]["result"] = "Live"  # ESPN hadn't settled the matchup
        back = PublishedLeague.parse(payload, LeagueJson.SCHEMA_VERSION)
        self.assertEqual(sorted(back.final_weeks()), [w["number"] for w in final[:-1]])

    def test_starter_games_read_back_for_the_same_week_only(self):
        from nbafantasy.website.published_league import PublishedLeague
        team = self.data.teams[0]
        self.data.starter_games = {"week": 7, "days": {"2026-11-30": {team: 3, "Not a team": 9}}}
        payload = self.league.payload()
        self.assertEqual(payload["starter_games"], {"week": 7, "days": {"2026-11-30": {team: 3}}})
        back = PublishedLeague.parse(payload, LeagueJson.SCHEMA_VERSION)
        self.assertEqual(back.starter_days(7), {"2026-11-30": {team: 3}})
        self.assertEqual(back.starter_days(8), {})

    def test_starter_lineups_read_back_for_the_same_week_only(self):
        from nbafantasy.website.published_league import PublishedLeague
        team = self.data.teams[0]
        self.data.starter_games = {"week": 7, "days": {"2026-11-30": {team: 2}},
                                   "lineups": {"2026-11-30": {team: [11, 12], "Not a team": [13]}}}
        payload = json.loads(LeagueJson(self.data, "T", 2027).to_text())
        self.assertEqual(payload["starter_games"]["lineups"], {"2026-11-30": {team: [11, 12]}})
        back = PublishedLeague.parse(payload, LeagueJson.SCHEMA_VERSION)
        self.assertEqual(back.starter_lineups(7), {"2026-11-30": {team: [11, 12]}})
        self.assertEqual(back.starter_lineups(8), {})

    def test_todays_starters_and_games_so_far_are_published_for_league_teams_only(self):
        team = self.data.teams[0]
        played = [{"slot": "PG", "name": "A"}, {"slot": "UTIL", "name": ""}]
        starters = [{"slot": "PG", "name": "A", "nba_team": "BOS"},
                    {"slot": "UTIL", "name": "", "nba_team": "ORL"}]
        self.data.starter_games = {"week": 7, "days": {}, "today": {
            "day": "2026-12-03",
            "played": {team: played, "Not a team": [{"slot": "C", "name": "B"}]},
            "starters": {team: starters,
                         "Not a team": [{"slot": "C", "name": "B", "nba_team": "POR"}]}}}
        payload = json.loads(LeagueJson(self.data, "T", 2027).to_text())
        self.assertEqual(payload["starter_games"]["today"], {
            "day": "2026-12-03", "played": {team: played}, "starters": {team: starters}})

    def test_saved_lineup_games_are_published_for_league_teams_only(self):
        team = self.data.teams[0]
        self.data.starter_games = {"week": 7, "days": {}, "scheduled": {"2026-12-04": {
            team: 6, "Not a team": 9}}}
        payload = json.loads(LeagueJson(self.data, "T", 2027).to_text())
        self.assertEqual(payload["starter_games"]["scheduled"], {"2026-12-04": {team: 6}})

    def test_the_website_expects_this_schema_version(self):
        source = (Path(__file__).parent.parent / "web/js/state/league.js").read_text(encoding="utf-8")
        found = re.search(r"static SCHEMA_VERSION = (\d+);", source)
        self.assertEqual(int(found.group(1)), LeagueJson.SCHEMA_VERSION)

    def test_payload_is_json_and_has_no_config_fields(self):
        text = json.dumps(self.p)
        for secret in ("espn_s2", "swid", "league_id", "sheet_id"):
            self.assertNotIn(secret, text)


if __name__ == "__main__":
    unittest.main()
