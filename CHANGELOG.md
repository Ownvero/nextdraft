# Changelog

## 1.0.0

- Fixed native startup when testing alongside another local studio and verified server shutdown and restart.
- Restored Homebrew FFmpeg compatibility in sandboxed Cutter workers.
- Improved the native Bang On Pro handoff when a copy is installed in the user Applications folder.

## 1.0.0-rc.1

- Added local session sign-in, same-origin API checks, credential redaction and a separate, scoped share tunnel for Instagram Reels.
- Added verified Cutter render completion, revision output isolation and project-aware Director-to-Cutter routing.
- Added Codex model discovery and Cutter support alongside Claude Code. The video workers use a scoped workspace and execution limits.
- Improved database write coordination and preserved recovery from existing Nextdraft and AskLibz backups.
- Added editable timeline interchange with Bang On Pro, including linked media, separate tracks and transcript cache.
- Hardened the source installer, updater and macOS wrapper. The updater applies a reviewed fast-forward and attempts recovery if dependency installation fails.
- Removed Postiz. If you previously connected it, revoke any Nextdraft-specific Postiz key in your Postiz account.
