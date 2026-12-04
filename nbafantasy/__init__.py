"""Fantasy Report: pull ESPN fantasy basketball league data and publish it as a website.

One class per file; each subpackage groups one part of a run:

  app/            Application (the process), SyncPipeline (the steps of a run), RunOptions (CLI flags)
  common/         Singleton, SyncError, Logger, Files, RetryPolicy, RunLock
  config/         Paths (where files live), Config (config.json)
  models/         Categories and the plain data passed between steps (LeagueData, Week, ...)
  espn/           EspnClient (ESPN -> LeagueData), LeagueValidator (refuses incomplete data)
  stats/          Ranking, LeagueStats, WeeklyRow, SeasonRow: ranks and totals in Python
  website/        LeagueJson, SiteBuilder, DataBranch, PublishedLeague -> league.json, data/site/, data branch

Each file is named after the class it holds, e.g. stats/league_stats.py -> LeagueStats.
"""
