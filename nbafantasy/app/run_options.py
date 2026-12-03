from dataclasses import dataclass
from typing import List

from ..common.sync_error import SyncError
from ..config.config import Config


@dataclass(frozen=True)
class RunOptions:
    """The command-line flags for one run.

      --publish    publish the website even if config.json doesn't have "publish_site": true
      --no-site    don't publish the website (it is still built in data/site)
    """
    publish: bool = False
    no_site: bool = False

    FLAGS = ("--publish", "--no-site")
    # Flags of the Google Sheets version, with what to use now.
    REMOVED = {"--login": "the Google Sheet is gone; nothing to sign in to",
               "--excel": "use --no-site to build without publishing",
               "--site-only": "a normal run now builds only the website; use --publish"}

    @classmethod
    def from_args(cls, args: List[str]):
        for a in args:
            if a in cls.REMOVED:
                raise SyncError(f"{a} was removed: {cls.REMOVED[a]}.")
            if a not in cls.FLAGS:
                raise SyncError(f"Unknown option {a}. Options: {', '.join(cls.FLAGS)}.")
        return cls(publish="--publish" in args, no_site="--no-site" in args)

    def publish_site(self, config: Config):
        """Published when config.json has "publish_site": true (the GitHub run sets it), or with --publish."""
        return not self.no_site and (config.publish_site or self.publish)
