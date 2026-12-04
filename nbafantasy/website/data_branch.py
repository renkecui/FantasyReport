import json
import os
import re
import subprocess
import tempfile
from datetime import datetime
from typing import List, Optional

from .site_publish_result import SitePublishResult
from ..common.sync_error import SyncError


class DataBranch:
    """league.json on the repository's "data" branch, which holds just that file in a single commit:
    each update replaces the commit (force-push) instead of adding one, so the data never piles up
    in the repository's history or in main. The website's deploy (.github/workflows/pages.yml) puts
    this league.json next to web/.

    Works on the repository's git objects directly (no checkout), so it never touches the branch or
    files you are working on. Nothing is pushed when only the timestamp changed."""

    BRANCH = "data"
    REMOTE = "origin"
    FILE = "league.json"
    TIMEOUT = 120
    VOLATILE_KEYS = ("generated_at",)  # a change in only these isn't worth an update

    def __init__(self, repo_dir, runner=subprocess.run):
        self.repo_dir = repo_dir
        self._run = runner
        self._fetched = None  # the branch's commit on GitHub when last read ("" = no branch yet)

    # ---------------------------------------------------------------- public
    def read(self) -> Optional[dict]:
        """The published league.json, or None (no branch yet, or it can't be read)."""
        self._fetched = self._fetch()
        if not self._fetched:
            return None
        res = self._call(["show", f"{self._fetched}:{self.FILE}"])
        try:
            return json.loads(res.stdout) if res.returncode == 0 else None
        except ValueError:
            return None

    def publish(self, source, message=None) -> SitePublishResult:
        """Replace the branch's commit with one holding `source` (a league.json path), unless only
        the timestamp changed."""
        with open(source) as f:
            text = f.read()
        current = self.read()
        if current is not None and self._content(current) == self._content(json.loads(text)):
            return SitePublishResult(changed=False, url=self.pages_url())
        commit = self._commit(text, message or f"League data ({datetime.now():%Y-%m-%d %H:%M})")
        # --force-with-lease: replace only the commit read above, so two updates never overwrite
        # each other unnoticed (the update workflow also never runs two at once).
        lease = f"--force-with-lease=refs/heads/{self.BRANCH}:{self._fetched or ''}"
        self._git("push", "--quiet", lease, self.REMOTE, f"{commit}:refs/heads/{self.BRANCH}")
        return SitePublishResult(changed=True, url=self.pages_url())

    def pages_url(self) -> Optional[str]:
        """https://<owner>.github.io/<repo>/ for a GitHub remote, else None."""
        res = self._call(["remote", "get-url", self.REMOTE])
        m = re.search(r"github\.com[:/]([^/]+)/([^/]+?)(?:\.git)?/?$", res.stdout.strip()) if res.returncode == 0 else None
        return f"https://{m.group(1).lower()}.github.io/{m.group(2)}/" if m else None

    # ---------------------------------------------------------------- internals
    def _fetch(self) -> str:
        """The branch's commit on GitHub, fetched into refs/remotes/origin/data; "" if there is none."""
        ref = f"refs/remotes/{self.REMOTE}/{self.BRANCH}"
        if self._call(["ls-remote", "--exit-code", self.REMOTE, f"refs/heads/{self.BRANCH}"]).returncode != 0:
            return ""
        self._git("fetch", "--quiet", self.REMOTE, f"+refs/heads/{self.BRANCH}:{ref}")
        return self._git("rev-parse", ref).strip()

    def _commit(self, text, message) -> str:
        """A commit with no parent whose only file is league.json."""
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            f.write(text)
        try:
            blob = self._git("hash-object", "-w", f.name).strip()
        finally:
            os.unlink(f.name)
        tree = self._git_input(f"100644 blob {blob}\t{self.FILE}\n", "mktree").strip()
        return self._git("commit-tree", tree, "-m", message).strip()

    @classmethod
    def _content(cls, data):
        if isinstance(data, dict):
            data = {k: v for k, v in data.items() if k not in cls.VOLATILE_KEYS}
        return data

    def _call(self, args: List[str], stdin=None):
        try:
            return self._run(["git", "-C", self.repo_dir] + list(args), capture_output=True, text=True,
                             input=stdin, timeout=self.TIMEOUT)
        except (OSError, subprocess.SubprocessError) as e:
            raise SyncError(f"git {args[0]} failed: {e}")

    def _git_input(self, stdin, *args) -> str:
        return self._check(self._call(list(args), stdin), args)

    def _git(self, *args) -> str:
        return self._check(self._call(list(args)), args)

    @staticmethod
    def _check(res, args) -> str:
        if res.returncode != 0:
            detail = (res.stderr or res.stdout or "").strip().splitlines()
            raise SyncError(f"Website publish failed at 'git {' '.join(args[:2])}': "
                            f"{detail[-1] if detail else 'exit ' + str(res.returncode)}")
        return res.stdout or ""
