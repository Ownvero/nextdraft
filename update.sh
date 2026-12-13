#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

UPSTREAM="https://github.com/Ownvero/nextdraft.git"
if [[ "$(git rev-parse --show-toplevel 2>/dev/null)" != "$(pwd -P)" ]]; then
  echo "This installation came from a source archive. See README.md for archive upgrades." >&2
  exit 1
fi

LOCK="$(git rev-parse --absolute-git-dir)/nextdraft-update.lock"
if ! mkdir "$LOCK"; then
  echo "An update is already active or an interrupted update needs inspection. See README.md." >&2
  exit 1
fi
trap 'rmdir "$LOCK"' EXIT

echo "Checking Nextdraft updates from Ownvero/nextdraft..."
echo "(Your data/db.json, data/brain/*.md, data/custom/ and videos are git-ignored and untouched.)"

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "You have local edits to tracked files. Commit or stash them first." >&2
  exit 1
fi

RELEASE="$(node --input-type=module -e '
  import { latestRelease } from "./scripts/install.mjs";
  const { tag, sha } = await latestRelease();
  console.log(tag, sha);
')"
read -r TAG EXPECTED <<< "$RELEASE"
git fetch --no-tags --quiet "$UPSTREAM" "refs/tags/$TAG"
PREV="$(git rev-parse HEAD)"
INCOMING="$(git rev-parse 'FETCH_HEAD^{commit}')"
if [[ "$INCOMING" != "$EXPECTED" ]]; then
  echo "Release changed while fetching. Run the update again." >&2
  exit 1
fi
node --input-type=module -e '
  import { execFileSync } from "node:child_process";
  const files = execFileSync("git", ["ls-tree", "-r", "--name-only", "-z", process.argv[1], "--", "data", ".env", ".env.local"], {encoding:"utf8"}).split("\0");
  if (files.some(file => file && !/^data\/(brain-templates|personas|skills)\/[^/]+\.md$/.test(file))) {
    throw new Error("Release contains private workspace paths.");
  }
' "$INCOMING"
git cat-file -e "$INCOMING:package-lock.json"
if git merge-base --is-ancestor "$INCOMING" "$PREV"; then
  echo "Already up to date."
  exit 0
fi
if ! git merge-base --is-ancestor "$PREV" "$INCOMING"; then
  echo "Upstream is not a fast-forward of your copy; refusing to update." >&2
  exit 1
fi

echo ""
echo "Release notes at https://github.com/Ownvero/nextdraft/releases/tag/$TAG"
echo "Incoming changes (${PREV:0:7} -> $INCOMING):"
git log --oneline "$PREV..$INCOMING"
echo ""
git diff --stat "$PREV" "$INCOMING" | tail -n 25
echo "Review the full diff: https://github.com/Ownvero/nextdraft/compare/$PREV...$INCOMING"
echo ""
read -r -p "Apply this update? [y/N] " answer
case "$answer" in
  [yY]*) ;;
  *) echo "Cancelled."; exit 0 ;;
esac

if [[ "$(git rev-parse HEAD)" != "$PREV" || -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "Your checkout changed during review. Run the update again." >&2
  exit 1
fi

git merge --ff-only --no-overwrite-ignore --quiet "$INCOMING"
if ! npm ci --ignore-scripts --no-audit --no-fund; then
  echo "Dependency install failed; rolling back to ${PREV:0:7}." >&2
  if [[ "$(git rev-parse HEAD)" != "$INCOMING" ]] || ! git reset --keep "$PREV"; then
    echo "Could not restore the previous commit ($PREV). Keep your changes and inspect git status." >&2
    exit 1
  fi
  if ! npm ci --ignore-scripts --no-audit --no-fund; then
    echo "Code was restored to ${PREV:0:7}, but reinstalling its dependencies failed." >&2
  fi
  exit 1
fi

echo ""
echo "Update complete. Restart 'npm run dev' (or relaunch Nextdraft.app) to use the latest version."
