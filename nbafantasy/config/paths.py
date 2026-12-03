import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Paths:
    """Every file the app reads or writes.

    The file you provide stays in the project folder (config.json).
    Everything the app writes goes in data/ (git-ignored).
    """
    root: str

    @property
    def data_dir(self):
        return os.path.join(self.root, "data")

    def _data(self, name):
        return os.path.join(self.data_dir, name)

    # ---- you provide these
    @property
    def config(self):
        return os.path.join(self.root, "config.json")

    # ---- the app writes these
    @property
    def lock(self):
        return self._data(".update.lock")

    @property
    def site(self):
        """The built website: web/ files plus league.json. Preview with
        python3 -m http.server -d data/site"""
        return self._data("site")

    @property
    def site_deploy(self):
        """A separate, detached checkout of main, used to commit and push web/league.json."""
        return self._data("site-deploy")

    # ---- part of the project
    @property
    def web(self):
        return os.path.join(self.root, "web")

    def prepare(self):
        """Create data/."""
        os.makedirs(self.data_dir, exist_ok=True)
