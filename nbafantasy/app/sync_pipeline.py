import os

from .run_options import RunOptions
from ..common.logger import Logger
from ..common.retry_policy import RetryPolicy
from ..common.sync_error import SyncError
from ..config.config import Config
from ..config.paths import Paths
from ..espn.espn_client import EspnClient
from ..espn.league_validator import LeagueValidator
from ..models.league_data import LeagueData
from ..website.league_json import LeagueJson
from ..website.site_builder import SiteBuilder
from ..website.site_publisher import SitePublisher


class SyncPipeline:
    """One run: ESPN -> validate -> build the website in data/site -> publish it."""

    def __init__(self, paths: Paths, options: RunOptions):
        self.paths = paths
        self.options = options
        self.log = Logger()
        self.retry = RetryPolicy()

    def run(self):
        config = Config.load(self.paths.config)
        data = self.fetch(config)
        report = [f"ESPN data OK: {len(data.weeks)} weeks, {len(data.rosters)} rosters."]

        site = self.build_site(config, data)
        report.append(f"Site built in {os.path.relpath(site, self.paths.root)}/.")
        if self.options.publish_site(config):
            try:
                report.append(self.publish_site(site))
            except SyncError:
                raise
            except Exception as e:
                raise SyncError(f"Unexpected error while publishing the website: {e}")
        self.log.info(" ".join(report))

    # ---------------------------------------------------------------- steps
    def fetch(self, config: Config) -> LeagueData:
        data = EspnClient(config, self.retry).fetch()
        LeagueValidator().validate(data)
        return data

    def build_site(self, config: Config, data: LeagueData):
        league = LeagueJson(data, config.title, data.season_year)
        return SiteBuilder(self.paths.web, self.paths.site).build(league)

    def publish_site(self, site_dir):
        res = SitePublisher(self.paths.root, self.paths.site_deploy).publish(site_dir)
        return f"Website {'updated' if res.changed else 'unchanged'}: {res.url or 'pushed to main'}"
