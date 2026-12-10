#!/usr/bin/env bash
set -euo pipefail

echo "Updating Nextdraft from Ownvero/nextdraft..."
echo "(Your local data/db.json, data/brain/*.md, and videos are untouched.)"

git pull --ff-only https://github.com/Ownvero/nextdraft.git main
npm install

echo ""
echo "Update complete. Restart 'npm run dev' (or relaunch Nextdraft.app) to use the latest version."
