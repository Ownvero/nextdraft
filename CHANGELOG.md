# Changelog

## 1.0.0-rc.1

- Added local session sign-in, same-origin API checks, credential redaction and a separate, scoped share tunnel for Instagram Reels.
- Added verified Cutter render completion, revision output isolation and project-aware Director-to-Cutter routing.
- Added Codex model discovery and Cutter support alongside Claude Code. The video workers use a scoped workspace and execution limits.
- Improved database write coordination and preserved recovery from existing Nextdraft and AskLibz backups.
- Added editable timeline interchange with Bang On Pro, including linked media, separate tracks and transcript cache.
- Hardened the source installer, updater and macOS wrapper. The updater applies a reviewed fast-forward and attempts recovery if dependency installation fails.
- Removed Postiz. If you previously connected it, revoke any Nextdraft-specific Postiz key in your Postiz account.
