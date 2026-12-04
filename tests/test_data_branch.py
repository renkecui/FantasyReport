import json
import os
import subprocess
import tempfile
import unittest

from nbafantasy.website.data_branch import DataBranch


class DataBranchTest(unittest.TestCase):
    """Uses real git with a local bare repository standing in for GitHub."""

    @staticmethod
    def git(cwd, *args):
        return subprocess.run(["git", "-C", cwd, *args], check=True, capture_output=True, text=True).stdout

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = self.tmp.name
        self.remote = os.path.join(d, "remote.git")
        self.repo = os.path.join(d, "repo")
        self.file = os.path.join(d, "league.json")
        self.git(d, "init", "--quiet", "--bare", "-b", "main", self.remote)
        self.git(d, "init", "--quiet", "-b", "main", self.repo)
        for k, v in (("user.name", "Test"), ("user.email", "test@example.com"), ("core.hooksPath", "/dev/null")):
            self.git(self.repo, "config", k, v)
        with open(os.path.join(self.repo, "README"), "w") as f:
            f.write("hi")
        self.git(self.repo, "add", ".")
        self.git(self.repo, "commit", "--quiet", "-m", "init")
        self.git(self.repo, "remote", "add", "origin", self.remote)
        self.git(self.repo, "push", "--quiet", "origin", "main")
        self.branch = DataBranch(self.repo)

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, points, stamp="08:00"):
        with open(self.file, "w") as f:
            json.dump({"generated_at": stamp, "points": points}, f)

    def published(self):
        return json.loads(self.git(self.remote, "show", "data:league.json"))

    def test_no_branch_yet_reads_none_and_the_first_publish_creates_it(self):
        self.assertIsNone(self.branch.read())
        self.write(100)
        self.assertTrue(self.branch.publish(self.file).changed)
        self.assertEqual(self.published()["points"], 100)
        self.assertEqual(self.branch.read()["points"], 100)

    def test_each_update_replaces_the_single_commit(self):
        for points in (100, 120, 130):
            self.write(points)
            self.branch.publish(self.file)
        self.assertEqual(self.published()["points"], 130)
        self.assertEqual(self.git(self.remote, "rev-list", "--count", "data").strip(), "1")
        self.assertEqual(self.git(self.remote, "ls-tree", "--name-only", "data").split(), ["league.json"])

    def test_only_a_new_timestamp_is_not_published(self):
        self.write(100, "08:00")
        self.branch.publish(self.file)
        before = self.git(self.remote, "rev-parse", "data")
        self.write(100, "08:10")
        self.assertFalse(self.branch.publish(self.file).changed)
        self.assertEqual(self.git(self.remote, "rev-parse", "data"), before)

    def test_main_and_the_working_files_are_untouched(self):
        main = self.git(self.remote, "rev-parse", "main")
        self.write(100)
        self.branch.publish(self.file)
        self.assertEqual(self.git(self.remote, "rev-parse", "main"), main)
        self.assertEqual(self.git(self.repo, "status", "--porcelain"), "")

    def test_pages_url_from_a_github_remote(self):
        self.git(self.repo, "remote", "set-url", "origin", "git@github.com:Someone/FantasyReport.git")
        self.assertEqual(self.branch.pages_url(), "https://someone.github.io/FantasyReport/")


if __name__ == "__main__":
    unittest.main()
