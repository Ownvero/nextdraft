#!/usr/bin/env bash
set -euo pipefail

echo "Updating AskLibz Studio from Ownvero/asklibz-studio..."
echo "(Your local data/db.json, data/brain/*.md, and videos are untouched.)"

git pull --ff-only https://github.com/Ownvero/asklibz-studio.git main
npm install

echo ""
echo "Update complete. Restart 'npm run dev' (or relaunch AskLibz.app) to use the latest version."
