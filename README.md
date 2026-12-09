# AskLibz Studio

A local-first, multi-agent creator studio for **YouTube, Instagram, TikTok, and X (Twitter)**.

Run your own research, scripting, autonomous video editing, and brand-deal outreach team locally on your machine using **Claude Pro** (`claude` CLI), **ChatGPT Plus** (`codex` CLI), or **Google Antigravity** (`agy` CLI) at **$0 extra API cost**, or plug in API keys (**OpenRouter**, **Grok / xAI**, **Gemini**, **Anthropic**, **OpenAI**, or local **Ollama**).

![AskLibz Studio Dashboard](docs/dashboard-light.png)

## Features

- **Live Creator Dashboard**: Track Instagram followers, TikTok followers, YouTube subscribers, recent posts, and daily actions from one screen (Light and Dark mode built on Meta Astryx).
- **6-Agent Crew**:
  - **Director**: Head orchestrator that routes tasks and keeps full project continuity.
  - **Scout**: Researches outlier videos and visually inspects reference videos with `yt-dlp`, `ffmpeg`, and `whisper-cli`.
  - **Script**: Drafts hooks and talking-point scripts in your voice, with explicit **Confirm as Script** control.
  - **Cutter**: Autonomous video editor (Claude Opus + HyperFrames + FFmpeg + Whisper) with rough-cut preview and revision loop.
  - **Outreach**: Watches Gmail for incoming brand partnerships, drafts tailored replies from your rate card, and pings you via macOS notifications or Telegram.
  - **Publisher**: Stages titles, captions, hashtags, and local/Postiz schedules.
- **Editable Brand Brain & Customizable Agents (`data/brain/`, `data/personas/`)**: Plain Markdown files and in-app agent renaming + prompt editing so every agent fits your workflow.
- **1-Click Upstream Updates**: Pull new features directly from **Models -> Software Updates** (or `./update.sh`) without touching your local database, tokens, or Brand Brain files.
- **100% Local & Private**: Your database (`data/db.json`), tokens, brand brain files, and videos stay on your machine and are git-ignored.

## Quick Start

```bash
git clone https://github.com/Ownvero/asklibz-studio.git
cd asklibz-studio
./setup.sh
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

1. Go to **Models** to set your **Name**, **Studio Name**, and verify your local CLIs (or add optional API keys).
2. Go to **Brain & Skills** to customize your voice, niche, and rate card.
3. Go to **Plugins** to link YouTube, Instagram, TikTok, Gmail, or Telegram. See [docs/CONNECT_SOCIALS.md](docs/CONNECT_SOCIALS.md).

## Requirements

- **Required**: Node.js 20+
- **AI Engine** (pick one):
  - `claude` CLI (Claude Pro) and/or `codex` CLI (ChatGPT Plus) for $0 extra API usage
  - Or API keys for Gemini, Anthropic, OpenAI, OpenRouter, or local Ollama (configurable in **Models**)
- **Optional Local Tools** (for video editing, visual video inspection, and Gmail watching):
  - `ffmpeg`, `yt-dlp`, `whisper-cpp` (`whisper-cli`), `python3`
  - On macOS: `brew install ffmpeg yt-dlp whisper-cpp python`

## Optional: Native macOS Desktop App

On macOS, you can compile a lightweight native window wrapper (`/Applications/AskLibz.app`):

```bash
chmod +x scripts/build-mac-app.sh
./scripts/build-mac-app.sh
```

> **Platform Note**: The core web studio runs anywhere Node.js runs. Native Finder pickers (`osascript`), macOS desktop notifications, and the Swift `.app` wrapper are macOS-specific.

## Privacy & Security

- `data/db.json`, `data/brain/*.md`, `data/media/`, and `data/video-jobs/` are all excluded in `.gitignore`.
- Never commit API keys, OAuth tokens, or personal `data/brain/` files.
- Fresh clones automatically initialize `data/brain/` from the clean starter templates in `data/brain-templates/`.

## License

MIT License. See [LICENSE](LICENSE).

---

Built by **Liban** ([@asklibz](https://www.youtube.com/@AskLibz)) & **[Ownvero](https://github.com/Ownvero)**.
Want a custom local-first AI system or internal workflow built for your team or company? Reach out via [Ownvero](https://github.com/Ownvero).
