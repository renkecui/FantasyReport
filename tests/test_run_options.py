import unittest

from nbafantasy.app.run_options import RunOptions
from nbafantasy.common.sync_error import SyncError
from nbafantasy.config.config import Config


class RunOptionsTest(unittest.TestCase):
    def opts(self, *args):
        return RunOptions.from_args(list(args))

    def test_publish_site(self):
        on = Config(league_id=1, publish_site=True)
        off = Config(league_id=1)
        self.assertTrue(self.opts().publish_site(on))
        self.assertFalse(self.opts().publish_site(off))
        self.assertTrue(self.opts("--publish").publish_site(off))
        self.assertFalse(self.opts("--no-site").publish_site(on))
        self.assertFalse(self.opts("--publish", "--no-site").publish_site(on))

    def test_removed_google_flags_say_what_to_use(self):
        for flag in ("--login", "--excel", "--site-only"):
            with self.assertRaises(SyncError) as ctx:
                self.opts(flag)
            self.assertIn("removed", str(ctx.exception))

    def test_publish_file_takes_a_path(self):
        o = self.opts("--publish-file", "data/site/league.json")
        self.assertEqual(o.publish_file, "data/site/league.json")
        self.assertIsNone(self.opts().publish_file)

    def test_publish_file_needs_a_path_and_stands_alone(self):
        for args in (["--publish-file"], ["--publish-file", "--no-site"], ["--publish-file", "x", "--publish"]):
            with self.assertRaises(SyncError):
                self.opts(*args)

    def test_unknown_flag_is_an_error(self):
        with self.assertRaises(SyncError):
            self.opts("--publsh")


if __name__ == "__main__":
    unittest.main()
