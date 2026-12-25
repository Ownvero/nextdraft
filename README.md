<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/nextdraft-logo-dark.svg">
    <img src="public/nextdraft-logo-light.svg" alt="Nextdraft" width="360">
  </picture>
</p>

<p align="center">
  <strong>Your local-first AI creator team for YouTube, Instagram, TikTok and X.</strong><br>
  Research, scripting, video editing, brand-deal outreach and publishing, running on your own machine.
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> ·
  <a href="#whats-inside">Features</a> ·
  <a href="#supported-ai-engines">AI Engines</a> ·
  <a href="docs/CONNECT_SOCIALS.md">Connect Socials</a> ·
  <a href="#privacy--security">Privacy</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/dashboard-dark.png">
  <img src="docs/dashboard-light.png" alt="Nextdraft dashboard">
</picture>

## Why Nextdraft

- **Choose your AI provider.** Use a signed-in provider CLI, a hosted API key or a local Ollama model.
- **Local-first workspace.** Your database, Brand Brain and video files are stored on your machine. Selected AI and social integrations can send the content needed for your request to those providers.
- **One dashboard.** Live followers, recent posts and today's actions across every platform, in light and dark mode.

## What's Inside

**Six agents you can rename and re-prompt** (editable in the app; your versions are saved in `data/custom/`):

| Agent | What it does |
| --- | --- |
| **Director** | Your thinking partner, in one ongoing conversation about your channel and business. Inside a project, it also routes production work to the right agent. |
| **Scout** | Finds outlier videos and visually inspects references with `yt-dlp`, `ffmpeg` and `whisper-cli`. |
| **Script** | Drafts hooks and talking-point scripts in your voice. Confirmed scripts save into project folders without overwriting older takes. |
| **Cutter** | Autonomous video editor (Claude or ChatGPT via CLI, with HyperFrames, FFmpeg and Whisper) with rough-cut playback, a revision loop and 1-click export to Premiere Pro, DaVinci Resolve and Bang On Pro. |
| **Outreach** | Watches Gmail for brand deals, drafts 3 tailored replies from your rate card, pings you with a desktop notification or Telegram, and keeps a persistent **Outreach Inbox**. |
| **Publisher** | Preview videos, save a local plan and upload an MP4 to [YouTube](docs/youtube-publishing.md), [X](docs/X_PUBLISHING.md), TikTok Drafts or Instagram Reels. Instagram uses a temporary `cloudflared` tunnel. |

**Also included**

- **First-run setup guide** for your studio profile, AI engine, Brand Brain and social handles.
- **Files in chat.** Attach images, PDFs, Word and text files for your agents to read (**+ File**, drag and drop, or paste). They are stored in `data/attachments/`, sent to the AI provider you chose, and deleted with the project. Images need a signed-in CLI (Claude, ChatGPT or Antigravity).
- **Memory.** Save a preference, decision or lesson from any chat, for every project, one project or one agent. Import notes from another AI, export them, or forget them. [Strategy and memory guide](docs/STRATEGY.md).
- **Viral Lab** for hook and angle research.
- **Reviewable updates** from **Models → Software Updates** or `./update.sh` for Git installations.
- **Runs on macOS (Apple silicon and Intel), Windows 10/11 and Linux.** A native `Nextdraft.app` on Mac; a Desktop and Start-menu shortcut on Windows; an applications-menu entry on Linux.

## Quick Start

**For creators on Windows, Linux or macOS** follow the [stable installer guide](docs/UPDATES.md). Once v1.1.0 is released, download `install.mjs` and `SHA256SUMS` from [Releases](https://github.com/Ownvero/nextdraft/releases/latest), verify the installer and run `node install.mjs`. It sets up a Git installation with in-app updates.

**For developers** the commands below install the latest development branch. This may be ahead of the latest stable release. ZIP and source archives lack the Git history needed for in-app updates.

Use **Node.js 24 LTS** with its bundled npm. The locked dependencies support Node 22.12 or later within the 22 series, Node 24 and Node 26 or later. The Mac app targets macOS 13 or later on Apple silicon or Intel. On macOS 13.0–13.4, use Node 22 because official Node 24 binaries require macOS 13.5 or later.

**macOS and Linux**

```bash
git clone https://github.com/Ownvero/nextdraft.git
cd nextdraft
./setup.sh
npm run app
```

**Windows 10/11**

Install [Node.js 24 LTS](https://nodejs.org) and [Git for Windows](https://git-scm.com/download/win), then in PowerShell:

```powershell
git clone https://github.com/Ownvero/nextdraft.git
cd nextdraft
.\setup.cmd
npm run app
```

Setup adds a **Nextdraft** shortcut to your Desktop and Start menu.

`npm run app` starts the studio and opens it in your browser, already signed in. Keep its window open while you work; closing it stops the studio. For a pinned version without in-app updates, you can instead unpack a versioned source archive from [Releases](https://github.com/Ownvero/nextdraft/releases), check its SHA-256 against the published checksums, then run setup in its directory. For a local production build, run `npm run build` followed by `npm start`.

If you use `npm run dev` or `npm start` instead, open the private **sign-in link** they print. The browser receives a local session cookie and then removes the token from the address bar. Run `npm run signin` to print the link again. Nextdraft.app and `npm run app` sign in automatically. The Studio Setup Guide walks you through your profile, AI engine, Brand Brain and channels.

**New to this? Follow the plain-language [Getting Started guide](docs/GETTING_STARTED.md)** (Mac and Windows, step by step). For API setup details (Instagram, TikTok, X, Gmail and Telegram), see [docs/CONNECT_SOCIALS.md](docs/CONNECT_SOCIALS.md).

## Supported AI Engines

Pick a global preset or assign a different model per agent in **Models**.

**Provider CLIs** use an eligible account or subscription and are subject to the provider's usage limits and terms. Select the signed-in account when you want to use plan allowance. Usage billed through an API key or other provider billing option follows that provider's rates.

| Engine | Install |
| --- | --- |
| Claude Code (`claude`) | `npm install -g @anthropic-ai/claude-code && claude login` |
| OpenAI Codex (`codex`) | `npm install -g @openai/codex && codex login` |
| Google Antigravity (`agy`) | Follow [Google's CLI installation instructions](https://antigravity.google/cli). |

Hosted API options include OpenRouter, Grok (xAI), Google Gemini, Anthropic and OpenAI. These use the selected provider's API pricing, which can be separate from a chat subscription. Ollama runs models locally and uses your machine's resources. Social plugins are optional and may require developer accounts, paid access or platform approvals. Nextdraft requires no hosted infrastructure.

For Cutter, use Claude Code 2.1.314 or newer or Codex CLI 0.176.0 or newer. On macOS the worker uses the built-in sandbox. On Linux install `bubblewrap` and, for Claude Code, `socat`. **Cutter is turned off on native Windows**, because the CLIs' sandbox isn't available there and Cutter refuses to run unsandboxed; run Nextdraft inside WSL2 to use it. Everything else works on Windows. Rendering commands run with networking disabled inside the job workspace. Provider sign-in and model requests still require network access.

## Video Resolution

NextDraft defaults to 4K UHD. Landscape video exports at 3840 × 2160 and portrait video at 2160 × 3840. Square exports use 2160 × 2160. Choose a different resolution in the Video tab or explicitly request it in a Cutter edit brief, such as “Export in 1080p.” Cutter checks the finished file before publishing it to the project. To upgrade an existing cut to 4K, re-render from the source footage and saved project assets.

## Video Project Export

From any project's **Video** tab (or any Cutter edit in chat), export editable timelines with linked video/audio tracks, source bins and transcript-based naming:

- **Adobe Premiere Pro**: `.xml` (FCP7 XML v5)
- **DaVinci Resolve**: `.fcpxml` (Final Cut Pro XML v1.10)
- **Bang On Pro**: `project.json`, with **Open directly in Bang On Pro** on macOS when installed. **Hand off to Bang On Pro with a brief** adds an editing brief you approve first, and a timeline the FilmCraft-based version can import

## Optional Local Tools

Install FFmpeg and FFprobe for video editing, inspection and export. Add `yt-dlp` for reference downloads, `whisper-cli` and a local Whisper model for transcription, Python 3 for the Gmail watcher, and `cloudflared` for local Instagram Reels publishing. AI-generated motion graphics can use HyperFrames installed separately. Setup reports which tools it can find.

```bash
# macOS
brew install ffmpeg yt-dlp whisper-cpp python cloudflared
# Debian/Ubuntu (whisper-cli: build whisper.cpp; cloudflared: Cloudflare's packages)
sudo apt install ffmpeg yt-dlp python3 zenity bubblewrap socat
```

```powershell
# Windows (whisper-cli.exe: download from the whisper.cpp releases page; Python: python.org)
winget install Gyan.FFmpeg
winget install yt-dlp.yt-dlp
winget install Cloudflare.cloudflared
```

Burned-in captions use a built-in Swift renderer on macOS. On Windows and Linux (or a Mac without Xcode Command Line Tools) they're drawn by FFmpeg, which needs a build with libass; the winget and distro FFmpeg packages include it.

Install HyperFrames and its local Chrome runtime dependencies before requesting HyperFrames renders. Cutter can use a preinstalled runtime from the local npm cache. Cache the Whisper model before running local transcription in Cutter.

## macOS Desktop App

With Xcode Command Line Tools installed, `./setup.sh` builds **Nextdraft.app** into `/Applications/` (or `~/Applications/`). Rebuild it any time with:

```bash
./scripts/build-mac-app.sh
```

The wrapper points to the source directory used to build it. Rebuild it after moving that directory. If Node comes from a version manager, make it available to a login shell or launch the browser studio from the terminal where Node is selected. The source install builds the wrapper on your own machine.

## Windows and Linux

- **Opening the studio:** the shortcut setup creates (or `npm run app`) starts the studio and opens your default browser, signed in. Run setup again after moving the folder.
- **File pickers:** Windows uses the standard Open dialog. Linux uses `zenity` (GNOME) or `kdialog` (KDE); without either, paste file paths instead.
- **Notifications:** Windows shows a tray notification; Linux uses `notify-send`.
- **Recovery backup:** `%APPDATA%\Nextdraft` on Windows, `~/.local/share/Nextdraft` (or `$XDG_DATA_HOME`) on Linux.
- **Updates:** use **Models → Software Updates** in the app. `./update.sh` also works on Linux, and in Git Bash on Windows.
- **AI CLIs on Windows:** install Claude Code and Codex with npm or their Windows installers. Nextdraft runs them directly, never through `cmd.exe`, so prompts can't be interpreted as commands.

## Keeping Up to Date

From v1.1.0, Nextdraft checks for published stable releases on startup and every six hours while running. Review the release notes in **Models → Software Updates**. Finish uploads, edits and chats first and keep a private backup. On Windows, quit the studio server and reopen the shortcut or use `npm run app` to complete queued updates.

See the [installer, migration and recovery guide](docs/UPDATES.md) or [publish a verified update as a maintainer](docs/UPDATES.md#publish-an-update-as-the-maintainer).

- **In the app:** **Models → Software Updates → Install Update** shows the incoming changes with a link to the full diff. The updater applies the exact reviewed commit when it is a fast-forward and installs changed dependencies from the lockfile with lifecycle scripts disabled.
- **In a terminal:** `./update.sh` shows the same summary and asks before applying.
- **Installed from a ZIP, or blocked by "local edits" after editing an agent or skill?** [Run the one-time fix](docs/GETTING_STARTED.md#if-software-updates-wont-install) to get in-app updates and keep your data and edits.
- **From a newer archive:** Verify and unpack the new archive in a separate directory. Quit Nextdraft and copy your `data/db.json`, `data/brain/`, `data/custom/`, `data/attachments/`, `data/publishing/`, `data/media/`, `data/video-jobs/` and local `.env.local` if present. If you edited files in `data/personas/` or `data/skills/`, copy those into `data/custom/personas/` or `data/custom/skills/`. Keep referenced source footage at its existing path. Run setup, then launch the new copy and verify your projects before removing the old directory.

The updater checks for tracked edits and refuses to overwrite ignored files. A dependency installation failure attempts to restore the prior commit and reinstall its dependencies. Follow the error message if either recovery step fails. Restart the studio after an update.

### Coming from AskLibz Studio?

Update your existing checkout to keep its workspace. When a primary database is missing or damaged, Nextdraft can recover from a valid AskLibz backup at `~/Library/Application Support/AskLibz/db.backup.json` (on Windows `%APPDATA%\AskLibz`, on Linux `~/.local/share/AskLibz`). Rebuild **Nextdraft.app**, verify your projects and settings, and then remove the old **AskLibz.app** if you no longer use it. Keep the source directory and backups until migration is confirmed.

## Troubleshooting

- **Sign-in required:** Run `npm run signin` in the same directory as the running studio. Use its private link in the same browser where you will use the app. `localhost` and `127.0.0.1` have separate cookies.
- **Desktop app cannot start:** Confirm your source folder still exists, `npm ci` succeeds and Node is visible in a macOS login shell (or on your Windows/Linux PATH). If another app is using port `3000`, close it first, or run `PORT=3100 npm run app` (PowerShell: `$env:PORT=3100; npm run app`). The local `nextdraft-server.log` can help diagnose startup. Keep this log private and remove personal details from any excerpt you share.
- **Editing or export fails:** Confirm FFmpeg and FFprobe are installed on your PATH, original footage is readable at its saved location and the workstation has space for intermediate files. If the Cutter CLI fails, check the provider sign-in and follow its sandbox setup requirements.
- **Update interrupted:** Quit the studio and ensure no updater or npm install is still running. Check `git status` and `git log -1`, then run `npm ci --ignore-scripts` for the current commit. If a stale update lock still prevents retries, remove only the empty directory at the path printed by `git rev-parse --git-path nextdraft-update.lock`.

## Uninstall

Quit the studio and remove `Nextdraft.app` from `/Applications` or `~/Applications` if installed. To remove the local installation, move the checkout or archive directory to Trash after saving any projects, media, credentials and custom prompts you want to keep. To remove Nextdraft's recovery copies as well, separately remove the recovery folder (`~/Library/Application Support/Nextdraft` on macOS, `%APPDATA%\Nextdraft` on Windows, `~/.local/share/Nextdraft` on Linux) after verifying your backup. On Windows also delete the Nextdraft shortcuts; on Linux, `~/.local/share/applications/nextdraft.desktop`. If you connected provider accounts, revoke Nextdraft-specific keys, app passwords and OAuth access with those providers as appropriate.

## Privacy & Security

- The studio binds to `127.0.0.1`. A local session protects studio pages and APIs. The macOS wrapper verifies the local studio before passing its session token. TikTok OAuth callbacks require their own one-time state, and the wrapper's identity check returns a challenge signature.
- API keys and OAuth credentials saved in Settings are stored in `data/db.json` and its recovery backups with owner-only file permissions. State and settings APIs mask configured keys and omit OAuth secrets. The local session token is stored separately in `data/.session-token`. Provider CLIs manage their own sign-in files.
- The media API checks resolved paths and supported file signatures. Keep originals at their referenced paths when you open a project in another editor.
- YouTube and X use separate publishing credentials in `data/publishing/`. These files contain sensitive tokens in plain text with local file permissions. Keep your entire data folder and backups private. Each upload requires confirmation. Scheduled dates only affect the local plan.
- Local Instagram Reels publishing gives Instagram a scoped link to one chosen video through a separate tunnel for up to 30 minutes.
- CLI and API integrations send the prompts and selected project context needed for your request to the configured provider. Social and email integrations contact their platforms when you enable them.
- Nextdraft quarantines an unreadable database and restores a valid backup when one exists. With no valid backup, the app reports that recovery is needed.
- Report security issues privately: see [SECURITY.md](SECURITY.md).
- `data/db.json`, `data/brain/*.md`, `data/media/` and `data/video-jobs/` are git-ignored.
- The user home directory holds a recovery database at `~/Library/Application Support/Nextdraft/db.backup.json` (macOS), `%APPDATA%\Nextdraft\db.backup.json` (Windows) or `~/.local/share/Nextdraft/db.backup.json` (Linux). Backups made at the old macOS-style path on Linux are still found. A fresh install with no existing backup starts with an empty workspace and generic Brand Brain templates.

## Known Limitations

- The database and recovery files use filesystem permissions for credential protection. They contain readable credentials for users who can access those files. On Windows, owner-only file modes don't apply: keep the Nextdraft folder inside your user profile (for example `C:\Users\you\nextdraft`), whose permissions are private to you, not in a shared folder like `C:\nextdraft`.
- Cutter is unavailable on native Windows (use WSL2).
- Instagram Reels publishing from a local file requires `cloudflared`.
- Provider model availability, CLI entitlements, social APIs and publishing approvals depend on your provider account.
- Install the external editor separately for editable exports. Keep source media accessible so it can be relinked or read by that editor.
- Each Cutter revision starts in a fresh workspace with the saved project context and assets. If a revision fails, the previous verified output remains available.

## License

MIT. See [LICENSE](LICENSE), [third-party notices](THIRD_PARTY_NOTICES.md), [SBOM](sbom.cdx.json) and the [changelog](CHANGELOG.md).

---

Built by **Liban** ([@asklibz](https://www.youtube.com/@AskLibz)) & **[Ownvero](https://github.com/Ownvero)**.
Want a custom local-first AI system built for your team or company? Reach out via [Ownvero](https://github.com/Ownvero).
