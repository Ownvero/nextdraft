<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/nextdraft-logo-dark.svg">
    <img src="public/nextdraft-logo-light.svg" alt="Nextdraft" width="360">
  </picture>
</p>

# Nextdraft

A local-first, multi-agent creator studio for **YouTube, Instagram, TikTok, and X (Twitter)**.

Run your own research, scripting, autonomous video editing, brand-deal outreach, and publishing team locally on your machine using **Claude Pro** (`claude` CLI), **ChatGPT Plus** (`codex` CLI), or **Google Antigravity** (`agy` CLI) at **$0 extra API cost**, or plug in API keys (**OpenRouter**, **Grok / xAI**, **Gemini**, **Anthropic**, **OpenAI**, or local **Ollama**).

![Nextdraft Dashboard](docs/dashboard-light.png)

## What's Inside

- **Live Multi-Platform Dashboard**: Track Instagram followers, TikTok followers, YouTube subscribers, X (Twitter) followers, recent posts, and daily actions from one screen (Light and Dark mode built on Meta Astryx).
- **3-Step First-Run Setup Guide**: Launches automatically for new users to set up their studio profile, AI engine, plain-English Brand Brain (no Markdown required), and social handles in under 2 minutes.
- **6 Customizable Agents**: Rename any agent and edit its system prompt (`data/personas/*.md`) right inside the app:
  - **Director**: Head orchestrator that routes work and keeps full project continuity.
  - **Scout**: Researches outlier videos and visually inspects reference videos with `yt-dlp`, `ffmpeg`, and `whisper-cli`.
  - **Script**: Drafts hooks and talking-point scripts in your voice. Confirmed scripts save into organized **project folders** (move between folders or projects without overwriting older takes).
  - **Cutter**: Autonomous video editor (Claude Opus + HyperFrames + FFmpeg + Whisper) with rough-cut playback, revision loop, and 1-click project file export to **Premiere Pro** (`.xml`), **DaVinci Resolve** (`.fcpxml`), and **Bang On Pro** (`project.json`).
  - **Outreach**: Watches Gmail for brand deals and replies from active contacts, drafts 3 tailored replies from your rate card, pings you via macOS notifications or Telegram, and keeps every incoming email in a persistent **Outreach Inbox**.
  - **Publisher**: Dedicated full-screen **Publish** hub with video preview, 1-click copy, content plan, direct **MP4 -> TikTok Drafts**, 1-click **Local MP4 -> Instagram Reels** (via temporary `cloudflared` tunnel), and **Postiz** multi-platform auto-scheduling.
- **1-Click Upstream Updates**: Pull new features directly from **Models -> Software Updates** (or `./update.sh`) without touching your local database, tokens, or Brand Brain files.
- **100% Local & Private**: Your database (`data/db.json`), API tokens, Brand Brain files (`data/brain/*.md`), and videos stay on your machine and are git-ignored.

## Quick Start

```bash
git clone https://github.com/Ownvero/nextdraft.git
cd nextdraft
./setup.sh
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The **Studio Setup Guide** will walk you through personalizing your studio, picking your AI engine, building your Brand Brain, and linking channels.

For detailed API setup (Instagram, TikTok, X, Gmail, Telegram, and Postiz), see [docs/CONNECT_SOCIALS.md](docs/CONNECT_SOCIALS.md).

## Supported AI Engines

Configure globally with 1-click presets or assign a different model per agent in **Models**:

- **$0 Local Subscription CLIs**:
  - **Claude Pro** (`claude` CLI): `npm install -g @anthropic-ai/claude-code && claude login`
  - **ChatGPT Plus** (`codex` CLI): `npm install -g @openai/codex && codex login`
  - **Google Antigravity** (`agy` CLI): `curl -fsSL https://antigravity.google/cli/install.sh | bash && agy`
- **API Keys & Local Models**:
  - **OpenRouter** (1 key for Claude, Grok, Gemini, GPT, DeepSeek)
  - **Grok (xAI)**, **Google Gemini**, **Anthropic**, **OpenAI**, and local **Ollama**

## Video Project Export

Open any project's **Video** tab (or any Cutter edit in chat) to export editable timeline project files with linked video/audio tracks, source footage bins, and automatic transcript-based project naming:

- **Adobe Premiere Pro** (`.xml`, FCP7 XML v5)
- **DaVinci Resolve** (`.fcpxml`, Final Cut Pro XML v1.10)
- **Bang On Pro** (`project.json`, with 1-click **Open directly in Bang On Pro** on macOS when installed)

## Keeping Up to Date

Whenever new updates ship to `Ownvero/nextdraft`, the app displays an **Update available** badge in the top bar:

- **In-app**: Open **Models -> Software Updates -> Install Update**.
- **Terminal**: Run `./update.sh`.

Your local `data/db.json`, `data/brain/*.md`, API keys, and rendered videos are git-ignored and untouched during updates.

## Requirements

- **Required**: Node.js 20+
- **Optional Local Tools** (for video editing, visual video inspection, Gmail watching, and 1-click Instagram Reels upload):
  - `ffmpeg`, `yt-dlp`, `whisper-cpp` (`whisper-cli`), `python3`, `cloudflared`
  - On macOS: `brew install ffmpeg yt-dlp whisper-cpp python cloudflared`

## Native macOS Desktop App

On macOS (with Xcode Command Line Tools installed), `./setup.sh` automatically compiles and installs **Nextdraft.app** into `/Applications/` (or `~/Applications/`), so you can launch it straight from Spotlight or your Dock without keeping a browser tab open.

You can also rebuild it anytime with:

```bash
chmod +x scripts/build-mac-app.sh
./scripts/build-mac-app.sh
```

> **Platform Note**: The web studio runs anywhere Node.js runs. Native Finder pickers (`osascript`), macOS desktop notifications, and the Swift `.app` wrapper are macOS-specific.

## Privacy & Security

- Binds strictly to `127.0.0.1` (localhost only, not exposed to your Wi-Fi/LAN) and enforces same-origin / localhost host checks on `/api/*` routes via [src/middleware.ts](src/middleware.ts).
- `data/db.json`, `data/brain/*.md`, `data/media/`, and `data/video-jobs/` are excluded in `.gitignore`.
- A local recovery copy of `db.json` (mode `0600`) is saved at `~/Library/Application Support/Nextdraft/db.backup.json` (macOS) or `~/.nextdraft/db.backup.json` (Linux/Windows) so re-cloning doesn't wipe your data; delete that folder too if you ever want a full uninstall.
- Fresh clones automatically initialize `data/brain/` from the clean starter templates in `data/brain-templates/`.

## License

MIT License. See [LICENSE](LICENSE).

---

Built by **Liban** ([@asklibz](https://www.youtube.com/@AskLibz)) & **[Ownvero](https://github.com/Ownvero)**.
Want a custom local-first AI system or internal workflow built for your team or company? Reach out via [Ownvero](https://github.com/Ownvero).
