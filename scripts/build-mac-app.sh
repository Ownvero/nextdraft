#!/usr/bin/env bash
set -euo pipefail

# Builds a native macOS desktop app (/Applications/AskLibz.app) pointed at this repo.
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_BUNDLE="${1:-/Applications/AskLibz.app}"
BIN_PATH="$APP_BUNDLE/Contents/MacOS/AskLibz"
PLIST_PATH="$APP_BUNDLE/Contents/Info.plist"

if [[ "$(uname)" != "Darwin" ]]; then
  echo "macOS desktop app build is only supported on macOS."
  exit 1
fi

mkdir -p "$APP_BUNDLE/Contents/MacOS" "$APP_BUNDLE/Contents/Resources"

echo "Compiling native Swift macOS app..."
swiftc -O -framework Cocoa -framework WebKit "$REPO_DIR/scripts/AskLibzApp.swift" -o "$BIN_PATH"

if [[ ! -f "$PLIST_PATH" ]]; then
  cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>AskLibz</string>
  <key>CFBundleIdentifier</key>
  <string>com.asklibz.studio</string>
  <key>CFBundleName</key>
  <string>AskLibz</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
  </dict>
  <key>StudioRepoPath</key>
  <string>$REPO_DIR</string>
</dict>
</plist>
EOF
else
  /usr/libexec/PlistBuddy -c "Set :StudioRepoPath $REPO_DIR" "$PLIST_PATH" 2>/dev/null \
    || /usr/libexec/PlistBuddy -c "Add :StudioRepoPath string $REPO_DIR" "$PLIST_PATH"
fi

echo "Built $APP_BUNDLE -> $REPO_DIR"
