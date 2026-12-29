import json
import os
import subprocess
import tempfile
import unittest

from nbafantasy.app.run_options import RunOptions
from nbafantasy.app.sync_pipeline import SyncPipeline
from nbafantasy.common.sync_error import SyncError
from nbafantasy.config.paths import Paths
from nbafantasy.website.league_json import LeagueJson


class PublishBuiltTest(unittest.TestCase):
    """--publish-file: the update workflow's publish job, which has push access and no ESPN cookies,
    publishes the league.json the build job made. Real git, with a local bare repository as GitHub."""

    @staticmethod
    def git(cwd, *args):
        return subprocess.run(["git", "-C", cwd, *args], check=True, capture_output=True, text=True).stdout

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = self.tmp.name
        self.remote = os.path.join(d, "remote.git")
        self.repo = os.path.join(d, "repo")
        self.git(d, "init", "--quiet", "--bare", "-b", "main", self.remote)
        self.git(d, "init", "--quiet", "-b", "main", self.repo)
        for k, v in (("user.name", "Test"), ("user.email", "test@example.com"), ("core.hooksPath", "/dev/null")):
            self.git(self.repo, "config", k, v)
        self.git(self.repo, "remote", "add", "origin", self.remote)
        self.file = os.path.join(d, "league.json")

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, payload):
        with open(self.file, "w") as f:
            f.write(payload if isinstance(payload, str) else json.dumps(payload))

    def run_publish(self):
        options = RunOptions.from_args(["--publish-file", self.file])
        return SyncPipeline(Paths(self.repo), options).run()

    def league(self, **extra):
        return {"schema_version": LeagueJson.SCHEMA_VERSION, "generated_at": "08:00",
                "teams": [{"name": "A"}], **extra}

    def test_publishes_a_built_league_without_espn_or_config(self):
        self.write(self.league(points=1))
        self.assertTrue(self.run_publish().changed)
        self.assertEqual(json.loads(self.git(self.remote, "show", "data:league.json"))["points"], 1)
        self.write(self.league(points=1, generated_at="09:00"))
        self.assertFalse(self.run_publish().changed)  # only the timestamp changed

    def test_refuses_a_file_that_is_not_a_league(self):
        for bad in ("not json", {"teams": []}, {"schema_version": -1, "teams": [{"name": "A"}]}, [1]):
            self.write(bad)
            with self.assertRaises(SyncError):
                self.run_publish()
        os.unlink(self.file)
        with self.assertRaises(SyncError):
            self.run_publish()
        self.assertEqual(self.git(self.remote, "branch", "--list", "data").strip(), "")


if __name__ == "__main__":
    unittest.main()
