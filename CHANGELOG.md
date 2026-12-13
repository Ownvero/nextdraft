# Changelog

## 1.1.0 (release candidate)

- Added direct MP4 uploads to YouTube and X with account review, progress and per-project upload history. Each creator authorises their own accounts.
- Added a discussion-only Strategy mode and creator-approved shared memories. Review suggestions in Brain & Skills or choose Remember in a project.
- Added a stable installer for Windows, macOS and Linux. Models shows release notes and offers updates when a new stable release passes verification.
- Expanded project history for longer conversations and kept large CLI requests within operating-system command limits.

- Attach images, PDF, Word (.docx), TXT, Markdown and CSV files in project chat for Director and the other agents to read: use **+ File**, drag and drop, or paste a screenshot. Images need a signed-in Claude, ChatGPT or Antigravity CLI.
- Fixed edited agents and skills blocking **Install Update**. Your versions are now saved in `data/custom/`, so updates leave them alone.
- Fixed YouTube (and other plugins) silently disconnecting: saving an older copy of the settings, for example from **Models**, no longer overwrites connections made since.
- Fixed YouTube stats disappearing at random when YouTube serves its alternate channel header.
- Director and the other agents can now see your connected YouTube channel and its latest uploads, and a reconnected account is picked up in the same chat.
- Added Windows 10/11 and Linux support alongside macOS (Apple silicon and Intel): cross-platform setup (`setup.cmd`, `./setup.sh`), `npm run app` to open the studio signed in, and Desktop/Start-menu or applications-menu shortcuts.
- AI CLIs, FFmpeg and other tools are found in each OS's usual install locations. On Windows, npm-installed CLIs run directly, never through `cmd.exe`.
- Native file pickers, "show in folder" and desktop notifications on Windows and Linux.
- Burned-in captions fall back to FFmpeg/libass where the macOS Swift renderer isn't available.
- Recovery backups use `%APPDATA%` on Windows and `$XDG_DATA_HOME` (`~/.local/share`) on Linux; existing Linux backups at the old location are still found.
- Cutter refuses to start on native Windows, where the CLIs' sandbox isn't available (use WSL2).
- CI now verifies typecheck, tests, build and a server smoke test on Ubuntu, Windows and macOS.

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
