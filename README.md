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

- **$0 extra AI cost.** Route agents through the subscriptions you already pay for: **Claude Pro** (`claude` CLI), **ChatGPT Plus** (`codex` CLI) or **Google Antigravity** (`agy` CLI). Or plug in API keys for **OpenRouter**, **Grok (xAI)**, **Gemini**, **Anthropic**, **OpenAI**, or run local **Ollama**.
- **Local and private.** Your database, tokens, Brand Brain and videos stay on your machine and are git-ignored.
- **One dashboard.** Live followers, recent posts and today's actions across every platform, in light and dark mode.

## What's Inside

**Six agents you can rename and re-prompt** (`data/personas/*.md`, editable in the app):

| Agent | What it does |
| --- | --- |
| **Director** | Head orchestrator. Routes work between agents and keeps full project continuity. |
| **Scout** | Finds outlier videos and visually inspects references with `yt-dlp`, `ffmpeg` and `whisper-cli`. |
| **Script** | Drafts hooks and talking-point scripts in your voice. Confirmed scripts save into project folders without overwriting older takes. |
| **Cutter** | Autonomous video editor (Claude Opus + HyperFrames + FFmpeg + Whisper) with rough-cut playback, a revision loop and 1-click export to Premiere Pro, DaVinci Resolve and Bang On Pro. |
| **Outreach** | Watches Gmail for brand deals, drafts 3 tailored replies from your rate card, pings you on macOS or Telegram, and keeps a persistent **Outreach Inbox**. |
| **Publisher** | Full-screen **Publish** hub: video preview, content plan, **MP4 → TikTok Drafts**, **local MP4 → Instagram Reels** (via a temporary `cloudflared` tunnel) and **Postiz** multi-platform scheduling. |

**Also included**

- **First-run setup guide** that sets up your studio profile, AI engine, plain-English Brand Brain and social handles in about 2 minutes.
- **Viral Lab** for hook and angle research.
- **1-click updates** from **Models → Software Updates** (or `./update.sh`) that never touch your data.
- **Native macOS app** (`Nextdraft.app`) so you can launch from Spotlight or the Dock.

## Quick Start

Requires **Node.js 20+**.

```bash
git clone https://github.com/Ownvero/nextdraft.git
cd nextdraft
./setup.sh
npm run dev
```

`npm run dev` prints a private **sign-in link** (`http://localhost:3000/?nd_token=…`). Open it once; your browser keeps a session cookie and the token is removed from the address bar. Run `npm run signin` to print the link again. **Nextdraft.app signs in automatically.** The **Studio Setup Guide** walks you through your profile, AI engine, Brand Brain and channels.

For API setup (Instagram, TikTok, X, Gmail, Telegram and Postiz), see [docs/CONNECT_SOCIALS.md](docs/CONNECT_SOCIALS.md).

## Supported AI Engines

Pick a global preset or assign a different model per agent in **Models**.

**$0 subscription CLIs**

| Engine | Install |
| --- | --- |
| Claude Pro (`claude`) | `npm install -g @anthropic-ai/claude-code && claude login` |
| ChatGPT Plus (`codex`) | `npm install -g @openai/codex && codex login` |
| Google Antigravity (`agy`) | `curl -fsSL https://antigravity.google/cli/install.sh \| bash && agy` |

**API keys and local models:** OpenRouter (one key for Claude, Grok, Gemini, GPT, DeepSeek), Grok (xAI), Google Gemini, Anthropic, OpenAI and local Ollama.

## Video Project Export

From any project's **Video** tab (or any Cutter edit in chat), export editable timelines with linked video/audio tracks, source bins and transcript-based naming:

- **Adobe Premiere Pro**: `.xml` (FCP7 XML v5)
- **DaVinci Resolve**: `.fcpxml` (Final Cut Pro XML v1.10)
- **Bang On Pro**: `project.json`, with **Open directly in Bang On Pro** on macOS when installed

## Optional Local Tools

Needed for video editing, video inspection, Gmail watching and Instagram Reels upload. `./setup.sh` tells you which are missing.

```bash
brew install ffmpeg yt-dlp whisper-cpp python cloudflared
```

## macOS Desktop App

With Xcode Command Line Tools installed, `./setup.sh` builds **Nextdraft.app** into `/Applications/` (or `~/Applications/`). Rebuild it any time with:

```bash
./scripts/build-mac-app.sh
```

The web studio runs anywhere Node.js runs. Native Finder pickers, macOS notifications and the `.app` wrapper are macOS-only.

## Keeping Up to Date

When a new version ships to `Ownvero/nextdraft`, an **Update available** badge appears in the top bar.

- **In the app:** **Models → Software Updates → Install Update**. You see the incoming commits and changed files (with a link to the full diff) and confirm before anything changes. Only a fast-forward of the exact commit you reviewed is applied, packages are installed from the lockfile with `npm ci --ignore-scripts`, and a failed install rolls back.
- **In a terminal:** `./update.sh` shows the same summary and asks before applying.

Updates refuse to run if you have edited Nextdraft's tracked source files.

Your `data/db.json`, `data/brain/*.md`, API keys and rendered videos are git-ignored and untouched by updates.

### Coming from AskLibz Studio?

Nextdraft is the new name for AskLibz Studio. Your data carries over automatically: it reads your old backup and keeps your settings. After updating, run `./setup.sh` (or `./scripts/build-mac-app.sh`) once to install **Nextdraft.app**, then delete the old **AskLibz.app**. The old `github.com/Ownvero/asklibz-studio` URL redirects here.

## Privacy & Security

- Binds to `127.0.0.1` only (not exposed to your Wi-Fi/LAN). [src/middleware.ts](src/middleware.ts) requires a local session (token in `data/.session-token`, owner-only) for every page and API, and enforces localhost Host plus same-origin checks.
- API keys and tokens are never sent back to the browser: the settings and state APIs return masked values only. `data/` is created owner-only (`0700`/`0600`).
- Files are only read from paths that pass real-path, extension and file-signature checks; hidden and `Library` folders can't be used as footage folders.
- Instagram Reels publishing shares exactly one video file through a separate, temporary server (max 30 minutes); the studio itself is never exposed through the tunnel.
- AI CLI agents run with tool allowlists and a minimal environment, never with permission-bypass flags; the video agent has read-only access to your footage and a 45-minute limit.
- If `db.json` is damaged it is quarantined and restored from the backup; Nextdraft never silently replaces your data with a blank studio.
- Report security issues privately: see [SECURITY.md](SECURITY.md).
- `data/db.json`, `data/brain/*.md`, `data/media/` and `data/video-jobs/` are git-ignored.
- A recovery copy of your database (mode `0600`) is kept at `~/Library/Application Support/Nextdraft/db.backup.json`, so re-cloning doesn't wipe your data. Delete that folder too for a full uninstall.
- Fresh clones start `data/brain/` from the clean templates in `data/brain-templates/`.

## Known Limitations

- Credentials are stored in `data/db.json` with owner-only permissions, not yet in the macOS Keychain.
- TikTok follower counts are not available through Postiz; Instagram "followers" from Postiz are new followers gained in the period, not the total.
- Postiz's public API is rate limited (as low as 30 requests per hour); analytics are cached.
- Instagram Reels publishing from a local file requires `cloudflared`.

## License

MIT. See [LICENSE](LICENSE).

---

Built by **Liban** ([@asklibz](https://www.youtube.com/@AskLibz)) & **[Ownvero](https://github.com/Ownvero)**.
Want a custom local-first AI system built for your team or company? Reach out via [Ownvero](https://github.com/Ownvero).
