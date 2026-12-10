#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
umask 077

echo ""
echo "Nextdraft Setup"
echo "===================="

# 1. Check Node.js
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "[x] Node.js 24 LTS and its bundled npm are recommended. Install them from https://nodejs.org."
  exit 1
fi
echo "[ok] Node.js $(node -v)"

# 2. Install npm packages
echo ""
echo "Installing dependencies..."
npm ci --ignore-scripts --no-audit --no-fund

# 3. Seed local Brand Brain templates if empty
mkdir -p data/brain
if [ -d data/brain-templates ] && [ -z "$(ls -A data/brain/*.md 2>/dev/null || true)" ]; then
  cp -n data/brain-templates/*.md data/brain/
  echo "[ok] Seeded starter Brand Brain files in data/brain/"
fi

# 4. Check optional local tools
echo ""
echo "Checking optional local tools:"
check_bin() {
  local bin="$1"
  local label="$2"
  local hint="$3"
  if command -v "$bin" >/dev/null 2>&1; then
    echo "  [ok] $label"
  else
    echo "  [--] $label (optional: $hint)"
  fi
}

check_bin "claude" "Claude CLI (eligible Claude plan)" "npm i -g @anthropic-ai/claude-code && claude login"
check_bin "codex" "Codex CLI (eligible ChatGPT plan)" "npm i -g @openai/codex && codex login"
check_bin "agy" "Antigravity CLI (eligible Google account)" "see Google Antigravity's CLI installation instructions"
check_bin "ffmpeg" "FFmpeg (video editing & frame extraction)" "brew install ffmpeg or use your Linux package manager"
check_bin "ffprobe" "FFprobe (video validation)" "included with FFmpeg"
check_bin "yt-dlp" "yt-dlp (reference video & research)" "brew install yt-dlp"
check_bin "whisper-cli" "whisper-cpp (local transcription)" "brew install whisper-cpp"
check_bin "hyperframes" "HyperFrames (motion graphics)" "install a local HyperFrames runtime before using it in Cutter"
check_bin "python3" "Python 3 (Gmail watcher & video inspector)" "brew install python"
check_bin "cloudflared" "cloudflared (1-click local MP4 -> Instagram Reels)" "brew install cloudflared"
if [[ "$(uname)" == "Linux" ]]; then
  check_bin "bwrap" "Bubblewrap (Cutter sandbox)" "install bubblewrap using your package manager"
  check_bin "socat" "socat (Claude Code sandbox)" "install socat using your package manager"
fi

# 5. On macOS, automatically build the native desktop app (Nextdraft.app) if Swift is available
if [[ "$(uname)" == "Darwin" ]] && command -v swiftc >/dev/null 2>&1 && [[ -f "scripts/build-mac-app.sh" ]]; then
  echo ""
  echo "Building native macOS desktop app (Nextdraft.app)..."
  if ./scripts/build-mac-app.sh; then
    echo "[ok] Installed Nextdraft.app (launch from Applications or Spotlight)"
  else
    echo "[--] Skipped Nextdraft.app build (you can still run 'npm run dev' in your browser)"
  fi
fi

echo ""
echo "Setup complete."
echo "Start the studio with:  npm run dev"
echo "Open the private sign-in link printed in Terminal (npm run signin prints it again)."
if [[ "$(uname)" == "Darwin" ]]; then
  echo "Or launch the Mac app:  open -a Nextdraft"
fi
echo ""
echo "First-time steps:"
echo "  1. The 3-step Studio Setup Guide opens automatically on first launch."
echo "  2. Pick your AI engine (Claude/Codex/Antigravity CLI or API keys) and describe your brand in plain English."
echo "  3. Link YouTube, Instagram, TikTok, X, or Gmail in Plugins (see docs/CONNECT_SOCIALS.md)."
echo ""
