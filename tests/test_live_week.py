"""End to end: an update while ESPN's matchup score lags behind the games (the week in progress)."""
import json
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace

from nbafantasy.config.config import Config
from nbafantasy.espn.espn_client import EspnClient
from nbafantasy.espn.league_validator import LeagueValidator
from nbafantasy.models.categories import Categories
from nbafantasy.website.league_json import LeagueJson
from nbafantasy.website.published_league import PublishedLeague

PG, C, BENCH, IR = 0, 4, 12, 13
# ESPN's stat ids for the categories in a matchup score
IDS = {"FG%": "19", "FT%": "20", "3PM": "17", "REB": "6", "AST": "3", "STL": "2", "BLK": "1", "TO": "11", "PTS": "0"}


def game(pts, fgm, fga, ftm, fta, tpm, reb, ast, stl, blk, to):
    return {"total": {"GP": 1, "MIN": 30, "PTS": pts, "FGM": fgm, "FGA": fga, "FTM": ftm, "FTA": fta,
                      "3PM": tpm, "REB": reb, "AST": ast, "STL": stl, "BLK": blk, "TO": to}}


class FakeEspn:
    """A 2-team league in week 9 = scoring periods 56-62 (Mon Dec 14 - Sun Dec 20, opening day
    Oct 20 = period 1); today is period 59 (Thu Dec 17). ESPN's list of the week's days lacks
    Wednesday (58), and its matchup score (cumulativeScore) still has J losing 2-7, while the players'
    games (their cards) have J well ahead."""

    TODAY = 59

    # who was in a starting slot each day (playerId, lineupSlotId); player 3 was dropped on Wednesday
    LINEUPS = {
        56: {1: [(1, PG), (2, C), (3, PG)], 2: [(11, PG), (12, C)]},
        57: {1: [(1, PG), (2, BENCH), (3, PG)], 2: [(11, PG), (12, C)]},
        58: {1: [(1, PG), (2, C)], 2: [(11, PG), (12, IR)]},
        59: {1: [(1, PG), (2, C), (4, PG)], 2: [(11, PG), (12, C)]},  # today: player 4 just picked up
    }
    CARDS = {
        1: {"56": game(30, 11, 20, 6, 7, 2, 6, 8, 2, 1, 3), "57": game(28, 10, 21, 6, 6, 3, 5, 9, 1, 0, 2),
            "58": game(35, 13, 22, 7, 8, 2, 7, 10, 2, 1, 4), "59": game(26, 9, 19, 6, 7, 2, 4, 7, 1, 0, 2)},
        2: {"56": game(12, 5, 8, 2, 4, 0, 14, 2, 1, 3, 1),
            "57": game(20, 8, 12, 4, 6, 0, 15, 3, 0, 4, 2),  # benched that day: doesn't count
            "58": game(14, 6, 9, 2, 3, 0, 13, 1, 1, 2, 1)},
        3: {"56": game(18, 7, 15, 2, 2, 2, 3, 4, 1, 0, 1), "57": game(22, 8, 16, 3, 4, 3, 4, 5, 2, 0, 2)},
        4: {"59": game(15, 6, 12, 1, 2, 2, 2, 3, 1, 0, 1)},
        11: {"56": game(20, 7, 18, 4, 5, 2, 3, 5, 1, 0, 4), "57": game(18, 6, 16, 4, 6, 2, 4, 6, 0, 0, 5),
             "58": game(16, 6, 15, 2, 4, 2, 3, 4, 1, 0, 3), "59": game(22, 8, 17, 4, 4, 2, 3, 6, 1, 0, 4)},
        12: {"56": game(10, 4, 9, 2, 4, 0, 9, 1, 0, 1, 2), "57": game(8, 3, 8, 2, 2, 0, 8, 1, 1, 2, 1),
             "58": game(9, 4, 7, 1, 2, 0, 10, 0, 0, 1, 1),  # on IR that day: doesn't count
             "59": game(11, 5, 9, 1, 2, 0, 8, 2, 0, 1, 2)},
    }

    def __init__(self, live=None, matchup=None):
        """live/matchup: {teamId: {"wins", "losses", "ties", "stats": {category: value}}} that ESPN
        sends as cumulativeScoreLive / cumulativeScore."""
        self.live, self.matchup = live, matchup or {
            1: self.score(2, 7, 0, {"FG%": 0.47, "FT%": 0.78, "3PM": 5, "REB": 20, "AST": 25, "STL": 4, "BLK": 1, "TO": 9, "PTS": 90}),
            2: self.score(7, 2, 0, {"FG%": 0.48, "FT%": 0.81, "3PM": 6, "REB": 40, "AST": 18, "STL": 3, "BLK": 4, "TO": 12, "PTS": 95}),
        }
        self.asked = []
        self.currentMatchupPeriod, self.scoringPeriodId, self.current_week = 9, self.TODAY, self.TODAY
        self.matchup_ids = {mp: [str(p) for p in range(mp * 7 - 7, mp * 7)] for mp in range(1, 9)}
        self.matchup_ids[9] = ["56", "57"]
        self.pro_schedule, self.settings, self.draft = {}, None, []
        self.espn_request = SimpleNamespace(league_get=self.league_get)
        roster = lambda pids, slots: [self.player(p, s) for p, s in zip(pids, slots)]
        self.teams = [SimpleNamespace(team_id=1, team_name="J", roster=roster([1, 2, 4], ["PG", "C", "PG"])),
                      SimpleNamespace(team_id=2, team_name="F", roster=roster([11, 12], ["PG", "C"]))]

    @staticmethod
    def score(w, l, t, stats):
        return {"wins": w, "losses": l, "ties": t,
                "scoreByStat": {IDS[c]: {"score": v, "result": None} for c, v in stats.items()}}

    @staticmethod
    def player(pid, slot):
        return SimpleNamespace(playerId=pid, lineupSlot=slot, name=f"P{pid}", proTeam="ORL", eligibleSlots=["PG", "C"],
                               injuryStatus="ACTIVE", stats={"2027_total": {"avg": {"PTS": 20}}})

    def league_get(self, params, headers):
        period = params["scoringPeriodId"]
        mp = json.loads(headers["x-fantasy-filter"])["schedule"]["filterMatchupPeriodIds"]["value"][0]
        self.asked.append(("live" if "mLiveScoring" in params["view"] else "day", period))
        assert mp == 9

        def side(tid):
            s = {"teamId": tid, "rosterForCurrentScoringPeriod": {"entries": [
                {"playerId": pid, "lineupSlotId": slot} for pid, slot in self.LINEUPS[period][tid]]}}
            s["cumulativeScore"] = self.matchup[tid]
            if self.live and "mLiveScoring" in params["view"]:
                s["cumulativeScoreLive"] = self.live[tid]
            return s
        return {"schedule": [{"matchupPeriodId": 9, "home": side(1), "away": side(2)}]}

    def player_info(self, playerId):
        self.asked.append(("cards", tuple(playerId)))
        return [SimpleNamespace(playerId=pid, stats=self.CARDS.get(pid, {})) for pid in playerId]

    def scoreboard(self, mp):
        return []

    def box_scores(self, matchup_period):
        stats = {c: {"value": 1} for c in Categories.ALL}
        return [SimpleNamespace(home_team=1, away_team=2, winner="HOME", home_stats=stats, away_stats=stats,
                                home_wins=5, home_losses=4, home_ties=0, away_wins=4, away_losses=5, away_ties=0)]

    def _fetch_draft(self):
        pass


class LiveWeekEndToEndTest(unittest.TestCase):
    SEASON = {"nba_games": [{"start": "2026-10-20T23:00Z", "away": "ORL", "home": "MIA", "period": 1},
                            {"start": "2026-12-18T00:00Z", "away": "ORL", "home": "MIA", "period": 59}],
              "fantasy_weeks": [{"number": 9, "start": "2026-12-14", "end": "2026-12-20"}]}

    def run_update(self, espn, previous=None):
        client = EspnClient(Config(league_id=1), current_season=lambda: 2027, previous=previous, today="2026-12-17")
        client._connect = lambda draft=True: espn
        client._nba_season = lambda league: dict(self.SEASON)
        data = client._fetch()
        LeagueValidator().validate(data)
        return data

    @staticmethod
    def expected():
        """What the starters' games add up to (by hand, from FakeEspn's lineups and cards)."""
        def add(*games):
            t = {k: sum(g["total"][k] for g in games) for k in ("PTS", "FGM", "FGA", "FTM", "FTA", "3PM", "REB", "AST", "STL", "BLK", "TO")}
            return t
        c = FakeEspn.CARDS
        j = add(c[1]["56"], c[2]["56"], c[3]["56"],  # Mon
                c[1]["57"], c[3]["57"],              # Tue: 2 benched
                c[1]["58"], c[2]["58"],              # Wed: 3 dropped
                c[1]["59"], c[4]["59"])              # today (2 has no game yet)
        f = add(c[11]["56"], c[12]["56"], c[11]["57"], c[12]["57"], c[11]["58"],  # Wed: 12 on IR
                c[11]["59"], c[12]["59"])
        return j, f

    def test_espns_lagging_score_is_replaced_by_the_starters_games(self):
        espn = FakeEspn()
        data = self.run_update(espn)
        live = data.weeks[-1]
        self.assertFalse(live.final)
        j, f = (next(r for r in live.rows if r.team == t) for t in ("J", "F"))
        ej, ef = self.expected()
        self.assertEqual(j.stats["PTS"], ej["PTS"])
        self.assertEqual(f.stats["PTS"], ef["PTS"])
        self.assertEqual(j.stats["REB"], ej["REB"])
        self.assertEqual(j.stats["FG%"], round(ej["FGM"] / ej["FGA"], 4))
        self.assertEqual(f.stats["FT%"], round(ef["FTM"] / ef["FTA"], 4))
        self.assertEqual(j.cat_wins + j.cat_losses + j.cat_ties, 9)
        self.assertEqual((j.cat_wins, j.cat_losses, j.cat_ties), (f.cat_losses, f.cat_wins, f.cat_ties))
        # worked out by hand: J 75/142 FG, 35/43 FT, 200 PTS, 17 TO; F 39/92 FG, 19/27 FT, 105 PTS, 21 TO
        self.assertEqual(j.stats, {"FG%": 0.5282, "FT%": 0.814, "3PM": 16, "REB": 58, "AST": 49, "STL": 12,
                                   "BLK": 7, "TO": 17, "PTS": 200})
        self.assertEqual(f.stats, {"FG%": 0.4239, "FT%": 0.7037, "3PM": 8, "REB": 38, "AST": 25, "STL": 4,
                                   "BLK": 4, "TO": 21, "PTS": 105})
        self.assertEqual((j.cat_wins, j.cat_losses, j.cat_ties), (9, 0, 0))  # not ESPN's lagging 2-7
        self.assertEqual((j.result, f.result), ("Live", "Live"))
        # the day ESPN's list missed (58) was read too, and the dropped player's card was asked for
        self.assertEqual([a for a in espn.asked if a[0] in ("live", "day")],
                         [("live", 59), ("day", 56), ("day", 57), ("day", 58),
                          ("day", 60), ("day", 61), ("day", 62)])
        cards = [a for a in espn.asked if a[0] == "cards"]
        self.assertEqual(len(cards), 1)
        self.assertIn(3, cards[0][1])

        now = datetime(2026, 12, 17, 22, 0, tzinfo=timezone.utc)  # Thu 5 PM in New York, before tonight's game
        payload = json.loads(LeagueJson(data, "T", 2027, now=now).to_text())
        self.assertEqual(sorted(payload["starter_games"]["lineups"]), ["2026-12-14", "2026-12-15", "2026-12-16"])
        self.assertEqual(payload["starter_games"]["days"]["2026-12-15"], {"J": 2, "F": 2})
        # today (Thu, period 59) so far: J's two point guards have played (the center has no game yet),
        # both of F's starters have
        self.assertEqual(payload["starter_games"]["today"], {
            "day": "2026-12-17",
            "starters": {
                "J": [{"slot": "PG", "name": "P1", "nba_team": "ORL"},
                      {"slot": "C", "name": "P2", "nba_team": "ORL"},
                      {"slot": "PG", "name": "P4", "nba_team": "ORL"}],
                "F": [{"slot": "PG", "name": "P11", "nba_team": "ORL"},
                      {"slot": "C", "name": "P12", "nba_team": "ORL"}]},
            "played": {
                "J": [{"slot": "PG", "name": "P1"}, {"slot": "PG", "name": "P4"}],
                "F": [{"slot": "PG", "name": "P11"}, {"slot": "C", "name": "P12"}]}})
        chance = payload["win_chance"]
        self.assertEqual(chance["week"], 9)
        self.assertGreater(chance["teams"]["J"]["win"], 0.9)  # from the live totals, not 2-7
        self.assertAlmostEqual(chance["teams"]["J"]["win"] + chance["teams"]["F"]["win"], 1.0, places=6)
        weekly = {r["team"]: r for r in payload["weeks"][-1]["rows"]}
        self.assertEqual((weekly["J"]["cat_wins"], weekly["J"]["result"], weekly["J"]["stats"]["PTS"]), (9, "Live", 200))

        # the next update the same day: finished days' lineups come from the published file
        espn2 = FakeEspn()
        data2 = self.run_update(espn2, PublishedLeague.parse(payload, LeagueJson.SCHEMA_VERSION))
        self.assertEqual([a for a in espn2.asked if a[0] in ("live", "day")],
                         [("live", 59), ("day", 60), ("day", 61), ("day", 62)])
        self.assertIn(3, [a for a in espn2.asked if a[0] == "cards"][0][1])  # still counts the dropped player
        self.assertEqual([(r.team, r.cat_wins, r.cat_losses, r.cat_ties, r.stats) for r in data2.weeks[-1].rows],
                         [(r.team, r.cat_wins, r.cat_losses, r.cat_ties, r.stats) for r in live.rows])

    def test_a_current_live_score_from_espn_is_kept(self):
        ej, ef = self.expected()
        cats = lambda t: {"FG%": 0.5, "FT%": 0.8, "3PM": t["3PM"], "REB": t["REB"], "AST": t["AST"], "STL": t["STL"],
                          "BLK": t["BLK"], "TO": t["TO"], "PTS": t["PTS"]}
        espn = FakeEspn(live={1: FakeEspn.score(6, 2, 1, cats(ej)), 2: FakeEspn.score(2, 6, 1, cats(ef))})
        rows = self.run_update(espn).weeks[-1].rows
        j = next(r for r in rows if r.team == "J")
        self.assertEqual((j.cat_wins, j.cat_losses, j.cat_ties, j.stats["FG%"]), (6, 2, 1, 0.5))  # ESPN's own numbers

    def test_espn_ahead_of_the_cards_is_kept(self):
        """e.g. a stat correction ESPN has made: its score is never replaced by a smaller one."""
        big = {"FG%": 0.5, "FT%": 0.8, "3PM": 99, "REB": 999, "AST": 999, "STL": 99, "BLK": 99, "TO": 1, "PTS": 9999}
        espn = FakeEspn(matchup={1: FakeEspn.score(5, 4, 0, big), 2: FakeEspn.score(4, 5, 0, big)})
        rows = self.run_update(espn).weeks[-1].rows
        self.assertEqual([(r.cat_wins, r.stats["PTS"]) for r in rows], [(5, 9999), (4, 9999)])


if __name__ == "__main__":
    unittest.main()
