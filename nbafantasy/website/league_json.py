import json
from datetime import datetime, timezone

from ..models.categories import Categories
from ..models.league_data import LeagueData
from ..stats.league_stats import LeagueStats
from ..stats.playoff_chance import PlayoffChance
from ..stats.season_row import SeasonRow
from ..stats.weekly_row import WeeklyRow
from ..stats.win_chance import WinChance


class LeagueJson:
    """The contents of league.json, built from an explicit allow-list of fields."""

    # 5: individual NBA game performances include turnovers.
    # 4: credited team-player weeks include their individual NBA game performances.
    # 3: each week includes the players whose stats counted for every fantasy team.
    # 2: no "my_team" (the website gets it from whoever is logged in), no team colors (themes
    #    are on the website), teams in ESPN order.
    SCHEMA_VERSION = 5

    def __init__(self, data: LeagueData, title: str, season_year: int, now=None):
        self.data = data
        self.stats = LeagueStats(data)
        self.title = title
        self.season_year = season_year
        self.now = now or datetime.now(timezone.utc)

    def payload(self):
        data = self.data
        teams = list(data.teams)  # ESPN order: no team is singled out on the public site
        weeks = self.stats.weeks()
        win_chance = WinChance(data, self.now).payload()
        return {
            "schema_version": self.SCHEMA_VERSION,
            "generated_at": self.now.astimezone(timezone.utc).isoformat(timespec="seconds"),
            "title": self.title,
            "season_year": self.season_year,
            "categories": list(Categories.ALL),
            "lower_is_better": sorted(Categories.LOWER_IS_BETTER),
            "player_stats": list(Categories.PLAYER_STATS),
            "teams": [{"name": t} for t in teams],  # colors come from the website's themes
            "draft_order": list(data.draft_order),  # first-round pick order; [] before the draft
            # ESPN's order includes the league's configured tiebreakers, such as head-to-head record.
            "standings": list(data.standings),
            # the New York date of the last full read from ESPN; until the next day, updates reuse
            # this file's finished weeks (website.PublishedLeague)
            "refreshed_on": data.refreshed_on,
            # games the starters played on each finished day of the week in progress (only games
            # played in a starting slot, dropped players included), for the Teams page; plus who
            # started each of those days (ESPN player ids), so later updates needn't ask again;
            # today's active lineup and games with stats (for backward compatibility); and the
            # games in daily lineups saved for the entire week. The site counts an active starter
            # when his NBA game begins, even if he finishes OUT/DNP.
            "starter_games": self._starter_games(data.starter_games, teams),
            "season": self._in_order(self.stats.season, teams),
            "season_completed": self._in_order(self.stats.season_completed, teams),
            "weeks": [{"number": wk.number, "final": wk.final,
                       "rows": [self._weekly_row(w) for w in weeks.get(wk.number, [])],
                       "players": {t: [self._team_player_week(p) for p in wk.players.get(t, [])]
                                   for t in teams}}
                      for wk in data.weeks],
            "rosters": {t: self._roster(t) for t in teams},
            # ESPN's available-player pool, best-first, for matchup-focused waiver suggestions.
            "free_agents": [self._player(p, include_weeks=False) for p in data.free_agents],
            # each NBA team's games from today on, for "today's game" next to its players
            "nba_schedule": {t: list(g) for t, g in sorted(data.nba_schedule.items())},
            # the whole season's games and the fantasy weeks' dates, for the Schedule page
            "nba_games": [{k: g[k] for k in ("start", "away", "home", "tbd") if k in g} for g in data.nba_games],
            "fantasy_weeks": list(data.fantasy_weeks),
            # live weekly projections and matchup/category win chances
            "win_chance": win_chance,
            # rest-of-season simulations using the ESPN playoff places and regular-season schedule
            "playoff_chance": PlayoffChance(data, win_chance).payload(),
        }

    def to_text(self):
        return json.dumps(self.payload(), ensure_ascii=False, separators=(",", ":"))

    # ---------------------------------------------------------------- rows
    @staticmethod
    def _starter_games(sg, teams):
        if not sg:
            return {}
        out = {"week": int(sg["week"]),
               "days": {day: {t: int(n) for t, n in counts.items() if t in teams}
                        for day, counts in sorted(sg["days"].items())}}
        if sg.get("today"):
            today = sg["today"]
            out["today"] = {"day": today["day"]}
            if today.get("played"):  # backward compatibility for older website versions
                out["today"]["played"] = {
                    t: [{"slot": str(p["slot"]), "name": str(p.get("name") or "")} for p in played]
                    for t, played in today["played"].items() if t in teams}
            if today.get("starters"):
                out["today"]["starters"] = {
                    t: [{"slot": str(p["slot"]), "name": str(p.get("name") or ""),
                         "nba_team": str(p.get("nba_team") or "")} for p in starters]
                    for t, starters in today["starters"].items() if t in teams}
        if sg.get("lineups"):  # read back by the next update (website.PublishedLeague)
            out["lineups"] = {day: {t: [int(pid) for pid in ids] for t, ids in lineup.items() if t in teams}
                              for day, lineup in sorted(sg["lineups"].items())}
        if sg.get("scheduled"):
            out["scheduled"] = {day: {t: int(n) for t, n in counts.items() if t in teams}
                                for day, counts in sorted(sg["scheduled"].items())}
        return out

    @staticmethod
    def compact(v, digits=4):
        """Round floats so the JSON stays small; keep whole numbers as ints."""
        if isinstance(v, float):
            return int(v) if v.is_integer() else round(v, digits)
        return v

    @classmethod
    def _season_row(cls, r: SeasonRow):
        return {"team": r.team, "wins": r.wins, "losses": r.losses, "ties": r.ties,
                "record": r.record, "cat_wins": r.cat_wins, "cat_losses": r.cat_losses,
                "cat_ties": r.cat_ties, "avg_rank": cls.compact(r.avg_rank, 2),
                "stats": {c: cls.compact(v) for c, v in r.stats.items()}, "ranks": r.ranks,
                "weeks": r.weeks,
                "per_week": {"stats": {c: cls.compact(v, 2 if not Categories.is_percent(c) else 4)
                                       for c, v in r.per_week_stats.items()},
                             "ranks": r.per_week_ranks, "avg_rank": cls.compact(r.per_week_avg_rank, 2)}}

    @classmethod
    def _weekly_row(cls, w: WeeklyRow):
        r = w.row
        return {"team": r.team, "opponent": r.opponent, "cat_wins": r.cat_wins,
                "cat_losses": r.cat_losses, "cat_ties": r.cat_ties, "result": r.result,
                "tiebreak": r.decided_by_tiebreak, "avg_rank": cls.compact(w.avg_rank, 2),
                "overall_rank": w.overall_rank,
                "stats": {c: cls.compact(r.stats[c]) for c in Categories.ALL}, "ranks": w.ranks}

    @classmethod
    def _in_order(cls, rows, teams):
        by_team = {r.team: r for r in rows}
        return [cls._season_row(by_team[t]) for t in teams if t in by_team]

    def _roster(self, team):
        roster = self.data.rosters.get(team)
        players = roster.in_lineup_order() if roster else []
        return [self._player(p) for p in players]

    @classmethod
    def _player(cls, p, include_weeks=True):
        out = {"id": p.player_id, "slot": p.slot_label, "name": p.name, "nba_team": p.nba_team,
               "positions": p.positions, "status": p.status, "stats": cls._player_stats(p.stats, 2),
               "percent_rostered": cls.compact(p.percent_rostered, 1), "acquired_at": p.acquired_at,
               "acquisition_type": p.acquisition_type}
        if include_weeks:
            # each week's summed stats; the website divides by games for per-game averages
            out["weeks"] = {str(w): {"games": pw.games, "totals": cls._player_stats(pw.totals, 1)}
                            for w, pw in sorted(p.weeks.items())}
        return out

    @classmethod
    def _team_player_week(cls, player):
        return {"id": int(player.player_id), "name": str(player.name), "games": int(player.games),
                "totals": cls._player_stats(player.totals, 1),
                "performances": [
                    {"period": int(game["period"]),
                     "stats": {stat: cls.compact(float((game.get("stats") or {}).get(stat) or 0), 1)
                               for stat in Categories.HIGHLIGHTS}}
                    for game in player.performances]}

    @classmethod
    def _player_stats(cls, stats, digits):
        s = {k: cls.compact(float(stats.get(k, 0)), digits) for k in Categories.PLAYER_STATS}
        fga, fta = stats.get("FGA", 0), stats.get("FTA", 0)
        s["FG%"] = cls.compact(stats.get("FGM", 0) / fga if fga else 0.0)  # made ÷ attempted, like the sheet
        s["FT%"] = cls.compact(stats.get("FTM", 0) / fta if fta else 0.0)
        return s
