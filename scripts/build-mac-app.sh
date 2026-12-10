#!/usr/bin/env bash
set -euo pipefail

# Builds a native macOS desktop app (/Applications/Nextdraft.app) pointed at this repo.
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
if [[ -n "${1:-}" ]]; then
  APP_BUNDLE="$1"
elif [[ -w "/Applications" ]]; then
  APP_BUNDLE="/Applications/Nextdraft.app"
else
  mkdir -p "$HOME/Applications"
  APP_BUNDLE="$HOME/Applications/Nextdraft.app"
fi

BIN_PATH="$APP_BUNDLE/Contents/MacOS/Nextdraft"
PLIST_PATH="$APP_BUNDLE/Contents/Info.plist"
ICON_SRC="$REPO_DIR/scripts/AppIcon.icns"

if [[ "$(uname)" != "Darwin" ]]; then
  echo "macOS desktop app build is only supported on macOS."
  exit 1
fi

if ! command -v swiftc >/dev/null 2>&1; then
  echo "Xcode Command Line Tools (swiftc) are required to build Nextdraft.app. Run: xcode-select --install"
  exit 1
fi

mkdir -p "$APP_BUNDLE/Contents/MacOS" "$APP_BUNDLE/Contents/Resources"

echo "Compiling native Swift macOS app..."
swiftc -O -framework Cocoa -framework WebKit "$REPO_DIR/scripts/NextdraftApp.swift" -o "$BIN_PATH"

if [[ -f "$ICON_SRC" ]]; then
  cp "$ICON_SRC" "$APP_BUNDLE/Contents/Resources/AppIcon.icns"
fi

cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>Nextdraft</string>
  <key>CFBundleExecutable</key>
  <string>Nextdraft</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>com.nextdraft.app</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Nextdraft</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundleVersion</key>
  <string>2</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
  </dict>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>StudioRepoPath</key>
  <string>$REPO_DIR</string>
</dict>
</plist>
EOF

/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP_BUNDLE" 2>/dev/null || true

echo "Built $APP_BUNDLE -> $REPO_DIR"
