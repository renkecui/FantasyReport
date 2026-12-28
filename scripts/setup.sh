#!/bin/bash
# Local setup, for running or developing the update by hand: installs packages in .venv/, turns on
# the "no secrets" commit check and runs once without publishing. The schedule itself lives in
# .github/workflows/update.yml.
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"   # project folder (this script lives in scripts/)
cd "$DIR"
mkdir -p data

# espn-api needs Python 3.10 or newer; a Mac's own python3 can be older, so look at every one.
SYS_PY=""
for candidate in $(which -a python3 python3.14 python3.13 python3.12 python3.11 python3.10 2>/dev/null || true); do
  if "$candidate" -c 'import sys; sys.exit(sys.version_info < (3, 10))' 2>/dev/null; then SYS_PY="$candidate"; break; fi
done
if [ -z "$SYS_PY" ]; then echo "Python 3.10 or newer not found. Install it first (https://www.python.org/downloads/)."; exit 1; fi
if [ ! -f config.json ]; then echo "Missing config.json. Create it from the template in docs/SETUP.md step 2."; exit 1; fi
if grep -q "PASTE_espn_s2_HERE" config.json; then echo "Add your ESPN cookies to config.json first (docs/SETUP.md step 2)."; exit 1; fi
chmod 600 config.json

# Turn on the "no secrets" commit check if this folder is a git checkout.
if git -C "$DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  git -C "$DIR" config core.hooksPath .githooks
fi

# Packages go in a private .venv/ folder. This works on Homebrew / newer Pythons
# that refuse "pip install --user" (externally-managed-environment).
echo "Setting up packages in .venv/ (using $SYS_PY)..."
"$SYS_PY" -m venv --clear "$DIR/.venv"  # --clear: replace one made with an older Python
PY="$DIR/.venv/bin/python3"
# requirements.txt pins every package with its hashes, so pip installs exactly those files.
"$PY" -m pip install --quiet --require-hashes -r "$DIR/requirements.txt"

echo "Running once (builds the website in data/site, publishes nothing)..."
"$PY" fantasy_update.py --no-site

echo ""
echo "Done. Add your settings as GitHub secrets (docs/SETUP.md step 4) so the scheduled run can use them."
