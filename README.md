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

**Six agents you can rename and re-prompt** (`data/personas/*.md`, editable in the app):

| Agent | What it does |
| --- | --- |
| **Director** | Head orchestrator. Routes work between agents and keeps full project continuity. |
| **Scout** | Finds outlier videos and visually inspects references with `yt-dlp`, `ffmpeg` and `whisper-cli`. |
| **Script** | Drafts hooks and talking-point scripts in your voice. Confirmed scripts save into project folders without overwriting older takes. |
| **Cutter** | Autonomous video editor (Claude or ChatGPT via CLI, with HyperFrames, FFmpeg and Whisper) with rough-cut playback, a revision loop and 1-click export to Premiere Pro, DaVinci Resolve and Bang On Pro. |
| **Outreach** | Watches Gmail for brand deals, drafts 3 tailored replies from your rate card, pings you on macOS or Telegram, and keeps a persistent **Outreach Inbox**. |
| **Publisher** | Full-screen **Publish** hub: video preview, content plan, **MP4 → TikTok Drafts**, **local MP4 → Instagram Reels** (via a temporary `cloudflared` tunnel). |

**Also included**

- **First-run setup guide** for your studio profile, AI engine, Brand Brain and social handles.
- **Viral Lab** for hook and angle research.
- **Reviewable updates** from **Models → Software Updates** or `./update.sh` for Git installations.
- **Native macOS app** (`Nextdraft.app`) so you can launch from Spotlight or the Dock.

## Quick Start

Use the versioned source archive for a reproducible installation. The browser studio and native wrapper are built from the same checkout.

Use **Node.js 24 LTS** with its bundled npm. The locked dependencies support Node 22.12 or later within the 22 series, Node 24 and Node 26 or later. The desktop wrapper targets macOS 13 or later on Apple silicon or Intel. On macOS 13.0–13.4, use Node 22 because official Node 24 binaries require macOS 13.5 or later. The browser studio also runs on Linux with the local tools installed for the features you use.

```bash
git clone https://github.com/Ownvero/nextdraft.git
cd nextdraft
./setup.sh
npm run dev
```

You can also unpack a versioned source archive from [Releases](https://github.com/Ownvero/nextdraft/releases), check its SHA-256 against the published checksums, then run `./setup.sh` and `npm run dev` in its directory. For a local production build, run `npm run build` followed by `npm start`.

Open the private **sign-in link** printed by `npm run dev` or `npm start`. The browser receives a local session cookie and then removes the token from the address bar. Run `npm run signin` to print the link again. Nextdraft.app signs in automatically. The Studio Setup Guide walks you through your profile, AI engine, Brand Brain and channels.

For API setup (Instagram, TikTok, X, Gmail and Telegram), see [docs/CONNECT_SOCIALS.md](docs/CONNECT_SOCIALS.md).

## Supported AI Engines

Pick a global preset or assign a different model per agent in **Models**.

**Provider CLIs** use an eligible account or subscription and are subject to the provider's usage limits and terms. Select the signed-in account when you want to use plan allowance. Usage billed through an API key or other provider billing option follows that provider's rates.

| Engine | Install |
| --- | --- |
| Claude Code (`claude`) | `npm install -g @anthropic-ai/claude-code && claude login` |
| OpenAI Codex (`codex`) | `npm install -g @openai/codex && codex login` |
| Google Antigravity (`agy`) | Follow [Google's CLI installation instructions](https://antigravity.google/cli). |

Hosted API options include OpenRouter, Grok (xAI), Google Gemini, Anthropic and OpenAI. These use the selected provider's API pricing, which can be separate from a chat subscription. Ollama runs models locally and uses your machine's resources. Social plugins are optional and may require developer accounts, paid access or platform approvals. Nextdraft requires no hosted infrastructure.

For Cutter, use Claude Code 2.1.314 or newer or Codex CLI 0.176.0 or newer. On macOS the worker uses the built-in sandbox. On Linux install `bubblewrap` and, for Claude Code, `socat`. Rendering commands run with networking disabled inside the job workspace. Provider sign-in and model requests still require network access.

## Video Resolution

NextDraft defaults to 4K UHD. Landscape video exports at 3840 × 2160 and portrait video at 2160 × 3840. Square exports use 2160 × 2160. Choose a different resolution in the Video tab or explicitly request it in a Cutter edit brief, such as “Export in 1080p.” Cutter checks the finished file before publishing it to the project. To upgrade an existing cut to 4K, re-render from the source footage and saved project assets.

## Video Project Export

From any project's **Video** tab (or any Cutter edit in chat), export editable timelines with linked video/audio tracks, source bins and transcript-based naming:

- **Adobe Premiere Pro**: `.xml` (FCP7 XML v5)
- **DaVinci Resolve**: `.fcpxml` (Final Cut Pro XML v1.10)
- **Bang On Pro**: `project.json`, with **Open directly in Bang On Pro** on macOS when installed

## Optional Local Tools

Install FFmpeg and FFprobe for video editing, inspection and export. Add `yt-dlp` for reference downloads, `whisper-cli` and a local Whisper model for transcription, Python 3 for the Gmail watcher, and `cloudflared` for local Instagram Reels publishing. AI-generated motion graphics can use HyperFrames installed separately. `./setup.sh` reports which tools it can find.

```bash
brew install ffmpeg yt-dlp whisper-cpp python cloudflared
```

Install HyperFrames and its local Chrome runtime dependencies before requesting HyperFrames renders. Cutter can use a preinstalled runtime from the local npm cache. Cache the Whisper model before running local transcription in Cutter.

## macOS Desktop App

With Xcode Command Line Tools installed, `./setup.sh` builds **Nextdraft.app** into `/Applications/` (or `~/Applications/`). Rebuild it any time with:

```bash
./scripts/build-mac-app.sh
```

The wrapper points to the source directory used to build it. Rebuild it after moving that directory. If Node comes from a version manager, make it available to a login shell or launch the browser studio from the terminal where Node is selected. Finder pickers, macOS notifications and the app wrapper require macOS. The source install builds the wrapper on your own machine.

## Keeping Up to Date

Git installations check the Ownvero `main` branch for updates. Stop active edits and keep a private backup of your workspace before upgrading.

- **In the app:** **Models → Software Updates → Install Update** shows the incoming changes with a link to the full diff. The updater applies the exact reviewed commit when it is a fast-forward and installs changed dependencies from the lockfile with lifecycle scripts disabled.
- **In a terminal:** `./update.sh` shows the same summary and asks before applying.
- **From an archive:** Verify and unpack the new archive in a separate directory. Quit Nextdraft and copy your `data/db.json`, `data/brain/`, `data/media/`, `data/video-jobs/` and local `.env.local` if present. Merge any edited personas and skills into the new copy. Keep referenced source footage at its existing path. Run `./setup.sh`, then launch the new copy and verify your projects before removing the old directory.

The updater checks for tracked edits and refuses to overwrite ignored files. A dependency installation failure attempts to restore the prior commit and reinstall its dependencies. Follow the error message if either recovery step fails. Restart the studio after an update.

### Coming from AskLibz Studio?

Update your existing checkout to keep its workspace. When a primary database is missing or damaged, Nextdraft can recover from a valid AskLibz backup at `~/Library/Application Support/AskLibz/db.backup.json`. Rebuild **Nextdraft.app**, verify your projects and settings, and then remove the old **AskLibz.app** if you no longer use it. Keep the source directory and backups until migration is confirmed.

## Troubleshooting

- **Sign-in required:** Run `npm run signin` in the same directory as the running studio. Use its private link in the same browser where you will use the app. `localhost` and `127.0.0.1` have separate cookies.
- **Desktop app cannot start:** Confirm your source folder still exists, `npm ci` succeeds and Node is visible in a macOS login shell. If another app is using port `3000`, close it first. The local `nextdraft-server.log` can help diagnose startup. Keep this log private and remove personal details from any excerpt you share.
- **Editing or export fails:** Confirm FFmpeg and FFprobe are installed on your PATH, original footage is readable at its saved location and the workstation has space for intermediate files. If the Cutter CLI fails, check the provider sign-in and follow its sandbox setup requirements.
- **Update interrupted:** Quit the studio and ensure no updater or npm install is still running. Check `git status` and `git log -1`, then run `npm ci --ignore-scripts` for the current commit. If a stale update lock still prevents retries, remove only the empty directory at the path printed by `git rev-parse --git-path nextdraft-update.lock`.

## Uninstall

Quit the studio and remove `Nextdraft.app` from `/Applications` or `~/Applications` if installed. To remove the local installation, move the checkout or archive directory to Trash after saving any projects, media, credentials and custom prompts you want to keep. To remove Nextdraft's recovery copies as well, separately remove `~/Library/Application Support/Nextdraft` after verifying your backup. If you connected provider accounts, revoke Nextdraft-specific keys, app passwords and OAuth access with those providers as appropriate.

## Privacy & Security

- The studio binds to `127.0.0.1`. A local session protects studio pages and APIs. The macOS wrapper verifies the local studio before passing its session token. TikTok OAuth callbacks require their own one-time state, and the wrapper's identity check returns a challenge signature.
- API keys and OAuth credentials saved in Settings are stored in `data/db.json` and its recovery backups with owner-only file permissions. State and settings APIs mask configured keys and omit OAuth secrets. The local session token is stored separately in `data/.session-token`. Provider CLIs manage their own sign-in files.
- The media API checks resolved paths and supported file signatures. Keep originals at their referenced paths when you open a project in another editor.
- Local Instagram Reels publishing gives Instagram a scoped link to one chosen video through a separate tunnel for up to 30 minutes.
- CLI and API integrations send the prompts and selected project context needed for your request to the configured provider. Social and email integrations contact their platforms when you enable them.
- Nextdraft quarantines an unreadable database and restores a valid backup when one exists. With no valid backup, the app reports that recovery is needed.
- Report security issues privately: see [SECURITY.md](SECURITY.md).
- `data/db.json`, `data/brain/*.md`, `data/media/` and `data/video-jobs/` are git-ignored.
- The user home directory holds a recovery database at `~/Library/Application Support/Nextdraft/db.backup.json`, including on Linux. A fresh install with no existing backup starts with an empty workspace and generic Brand Brain templates.

## Known Limitations

- The database and recovery files use filesystem permissions for credential protection. They contain readable credentials for users who can access those files.
- Instagram Reels publishing from a local file requires `cloudflared`.
- Provider model availability, CLI entitlements, social APIs and publishing approvals depend on your provider account.
- Install the external editor separately for editable exports. Keep source media accessible so it can be relinked or read by that editor.
- Each Cutter revision starts in a fresh workspace with the saved project context and assets. If a revision fails, the previous verified output remains available.

## License

MIT. See [LICENSE](LICENSE), [third-party notices](THIRD_PARTY_NOTICES.md), [SBOM](sbom.cdx.json) and the [changelog](CHANGELOG.md).

---

Built by **Liban** ([@asklibz](https://www.youtube.com/@AskLibz)) & **[Ownvero](https://github.com/Ownvero)**.
Want a custom local-first AI system built for your team or company? Reach out via [Ownvero](https://github.com/Ownvero).
