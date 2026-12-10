#!/usr/bin/env bash
set -euo pipefail

UPSTREAM="https://github.com/Ownvero/nextdraft.git"
echo "Checking Nextdraft updates from Ownvero/nextdraft..."
echo "(Your data/db.json, data/brain/*.md and videos are git-ignored and untouched.)"

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "You have local edits to tracked files. Commit or stash them first." >&2
  exit 1
fi

git fetch --no-tags --quiet "$UPSTREAM" main
if git merge-base --is-ancestor FETCH_HEAD HEAD; then
  echo "Already up to date."
  exit 0
fi
if ! git merge-base --is-ancestor HEAD FETCH_HEAD; then
  echo "Upstream is not a fast-forward of your copy; refusing to update." >&2
  exit 1
fi

echo ""
echo "Incoming changes ($(git rev-parse --short HEAD) -> $(git rev-parse --short FETCH_HEAD)):"
git log --oneline HEAD..FETCH_HEAD
echo ""
git diff --stat HEAD FETCH_HEAD | tail -n 25
echo ""
read -r -p "Apply this update? [y/N] " answer
case "$answer" in
  [yY]*) ;;
  *) echo "Cancelled."; exit 0 ;;
esac

PREV="$(git rev-parse HEAD)"
git merge --ff-only --quiet FETCH_HEAD
if ! npm ci --ignore-scripts --no-audit --no-fund; then
  echo "Dependency install failed; rolling back to ${PREV:0:7}." >&2
  git reset --keep "$PREV"
  npm ci --ignore-scripts --no-audit --no-fund || true
  exit 1
fi

echo ""
echo "Update complete. Restart 'npm run dev' (or relaunch Nextdraft.app) to use the latest version."
