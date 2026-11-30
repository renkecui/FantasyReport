from collections import Counter
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo


class NbaSeason:
    """The whole NBA season's games and the league's fantasy weeks, for the website's Schedule page.

    ESPN counts the season in scoring periods, one per day: period 1 is opening day (New York time).
    Its calendar weeks run Monday to Sunday (the first one from opening day), and the league's
    settings map each matchup period (fantasy week) to one or more of those calendar weeks, e.g. a
    longer week over the All-Star break."""

    ZONE = ZoneInfo("America/New_York")

    @classmethod
    def games(cls, pro_schedule, team_abbr):
        """[{"start", "away", "home", "period"}] for every game, by start time, plus "tbd": True when
        only the day is set.

        pro_schedule: espn_api League.pro_schedule, {proTeamId: {"<scoring period>": [game, ...]}},
        where a game has "id", "date" (ms since 1970), "homeProTeamId", "awayProTeamId" and
        "startTimeTBD". Each game is listed under both teams; it's kept once.
        team_abbr: {proTeamId: "ORL", ...}."""
        seen = {}
        for periods in (pro_schedule or {}).values():
            for period, entries in (periods or {}).items():
                if not str(period).isdigit():
                    continue
                for g in entries or []:
                    away, home = team_abbr.get(g.get("awayProTeamId")), team_abbr.get(g.get("homeProTeamId"))
                    key = g.get("id") or (g.get("date"), away, home)
                    if key in seen or not g.get("date") or not away or not home or "FA" in (away, home):
                        continue
                    start = datetime.fromtimestamp(g["date"] / 1000, timezone.utc)
                    game = {"start": start.isoformat(timespec="minutes").replace("+00:00", "Z"),
                            "away": away, "home": home, "period": int(period)}
                    if g.get("startTimeTBD"):
                        game["tbd"] = True
                    seen[key] = game
        return sorted(seen.values(), key=lambda x: (x["start"], x["home"]))

    @classmethod
    def opening_day(cls, games):
        """The date of scoring period 1, from the games' dates and periods (None without games)."""
        days = Counter(cls.ny_date(g["start"]) - timedelta(days=g["period"] - 1) for g in games)
        return days.most_common(1)[0][0] if days else None

    @classmethod
    def ny_date(cls, start):
        return datetime.fromisoformat(start.replace("Z", "+00:00")).astimezone(cls.ZONE).date()

    @classmethod
    def calendar_weeks(cls, first: date, last: date):
        """[(start, end)]: Monday-to-Sunday weeks from `first` (week 1 may be short) through `last`."""
        weeks = []
        start = first
        while start <= last:
            end = start + timedelta(days=6 - start.weekday())
            weeks.append((start, end))
            start = end + timedelta(days=1)
        return weeks

    @classmethod
    def fantasy_weeks(cls, games, matchup_periods=None):
        """[{"number", "start", "end"}] (dates as "2026-11-30"): each matchup period's first and last
        day. matchup_periods: the league's {"1": [1], "2": [2], ...} (matchup period -> calendar
        weeks); without it, or if it doesn't fit the calendar, every calendar week is a fantasy week."""
        first = cls.opening_day(games)
        if not first:
            return []
        weeks = cls.calendar_weeks(first, max(cls.ny_date(g["start"]) for g in games))
        groups = cls._groups(matchup_periods, len(weeks)) or [(i + 1, [i + 1]) for i in range(len(weeks))]
        return [{"number": n, "start": weeks[ids[0] - 1][0].isoformat(), "end": weeks[ids[-1] - 1][1].isoformat()}
                for n, ids in groups]

    @staticmethod
    def _groups(matchup_periods, week_count):
        """[(matchup period, [calendar weeks])] in order, or None if the settings don't fit."""
        try:
            groups = sorted((int(mp), sorted(int(w) for w in ids)) for mp, ids in (matchup_periods or {}).items())
        except (TypeError, ValueError):
            return None
        if not groups or any(not ids or ids[0] < 1 or ids[-1] > week_count for _, ids in groups):
            return None
        return groups
