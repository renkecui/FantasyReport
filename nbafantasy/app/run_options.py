from dataclasses import dataclass
from typing import List, Optional

from ..common.sync_error import SyncError
from ..config.config import Config


@dataclass(frozen=True)
class RunOptions:
    """The command-line flags for one run.

      --publish    publish the website even if config.json doesn't have "publish_site": true
      --no-site    don't publish the website (it is still built in data/site)
      --publish-file PATH
                   don't read ESPN: publish an already built league.json to the data branch. The
                   update workflow builds with --no-site in a job that has the ESPN cookies and no
                   push access, then publishes with this in a job that can push and has no cookies.
    """
    publish: bool = False
    no_site: bool = False
    publish_file: Optional[str] = None

    FLAGS = ("--publish", "--no-site")
    VALUE_FLAGS = ("--publish-file",)
    # Flags of the Google Sheets version, with what to use now.
    REMOVED = {"--login": "the Google Sheet is gone; nothing to sign in to",
               "--excel": "use --no-site to build without publishing",
               "--site-only": "a normal run now builds only the website; use --publish"}

    @classmethod
    def from_args(cls, args: List[str]):
        flags, values = [], {}
        rest = list(args)
        while rest:
            a = rest.pop(0)
            if a in cls.REMOVED:
                raise SyncError(f"{a} was removed: {cls.REMOVED[a]}.")
            if a in cls.VALUE_FLAGS:
                if not rest or rest[0].startswith("--"):
                    raise SyncError(f"{a} needs a value.")
                values[a] = rest.pop(0)
            elif a in cls.FLAGS:
                flags.append(a)
            else:
                raise SyncError(f"Unknown option {a}. Options: {', '.join(cls.FLAGS + cls.VALUE_FLAGS)}.")
        publish_file = values.get("--publish-file")
        if publish_file and flags:
            raise SyncError("--publish-file can't be combined with other options.")
        return cls(publish="--publish" in flags, no_site="--no-site" in flags, publish_file=publish_file)

    def publish_site(self, config: Config):
        """Published when config.json has "publish_site": true (the GitHub run sets it), or with --publish."""
        return not self.no_site and (config.publish_site or self.publish)
