import json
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
from ..website.data_branch import DataBranch
from ..website.league_json import LeagueJson
from ..website.published_league import PublishedLeague
from ..website.site_builder import SiteBuilder


class SyncPipeline:
    """One run: ESPN -> validate -> build the website in data/site -> publish league.json to the
    data branch (the update workflow then deploys the website)."""

    def __init__(self, paths: Paths, options: RunOptions):
        self.paths = paths
        self.options = options
        self.log = Logger()
        self.retry = RetryPolicy()
        self.branch = DataBranch(paths.root)

    def run(self):
        if self.options.publish_file:
            return self.publish_built(self.options.publish_file)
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
        data = EspnClient(config, self.retry, previous=self.previous()).fetch()
        LeagueValidator().validate(data)
        return data

    def build_site(self, config: Config, data: LeagueData):
        league = LeagueJson(data, config.title, data.season_year)
        return SiteBuilder(self.paths.web, self.paths.site).build(league)

    def previous(self):
        """The last published league, to reuse what can't have changed; None if it can't be read
        (then everything comes from ESPN)."""
        try:
            return PublishedLeague.parse(self.branch.read(), LeagueJson.SCHEMA_VERSION)
        except SyncError as e:
            self.log.warning(f"Couldn't read the published league.json ({e}); reading everything from ESPN.")
            return None

    def publish_built(self, path):
        """Publish a league.json built by an earlier run (--publish-file), without reading ESPN or
        config.json. Refuses a file that isn't a league with teams, so a broken build never
        replaces the published data."""
        try:
            with open(path) as f:
                league = json.load(f)
        except (OSError, ValueError) as e:
            raise SyncError(f"Can't read {path}: {e}")
        if not isinstance(league, dict) or not league.get("teams"):
            raise SyncError(f"{path} isn't a league.json with teams; nothing published.")
        if league.get("schema_version") != LeagueJson.SCHEMA_VERSION:
            raise SyncError(f"{path} has schema version {league.get('schema_version')!r}, "
                            f"expected {LeagueJson.SCHEMA_VERSION}; nothing published.")
        res = self.branch.publish(path)
        self.log.info(f"Website data {'updated' if res.changed else 'unchanged'} "
                      f"(branch {DataBranch.BRANCH}): {res.url or ''}".rstrip(": "))
        return res

    def publish_site(self, site_dir):
        res = self.branch.publish(os.path.join(site_dir, SiteBuilder.DATA_FILE))
        return (f"Website data {'updated' if res.changed else 'unchanged'} "
                f"(branch {DataBranch.BRANCH}): {res.url or ''}").rstrip(": ")
