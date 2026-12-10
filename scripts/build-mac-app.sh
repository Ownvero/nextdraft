#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname)" != "Darwin" ]]; then
  echo "macOS desktop app build is only supported on macOS." >&2
  exit 1
fi

if ! command -v swiftc >/dev/null 2>&1; then
  echo "Xcode Command Line Tools (swiftc) are required to build Nextdraft.app. Run: xcode-select --install" >&2
  exit 1
fi

# Builds a native macOS desktop app (/Applications/Nextdraft.app) pointed at this repo.
REPO_DIR="$(cd "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
VERSION="$(cd "$REPO_DIR" && node -p 'require("./package.json").version')"
if [[ ! "$VERSION" =~ ^([0-9]+\.[0-9]+\.[0-9]+)(-(alpha|beta|rc)\.([0-9]+))?$ ]]; then
  echo "Invalid Nextdraft version in package.json: $VERSION" >&2
  exit 1
fi
SHORT_VERSION="${BASH_REMATCH[1]}"
BUILD_VERSION="$SHORT_VERSION"
case ${BASH_REMATCH[3]-} in
  alpha) BUILD_VERSION+=a${BASH_REMATCH[4]} ;;
  beta) BUILD_VERSION+=b${BASH_REMATCH[4]} ;;
  rc) BUILD_VERSION+=fc${BASH_REMATCH[4]} ;;
esac

if [[ -n "${1:-}" ]]; then
  APP_BUNDLE="$1"
elif [[ -w "/Applications" ]]; then
  APP_BUNDLE="/Applications/Nextdraft.app"
else
  APP_BUNDLE="$HOME/Applications/Nextdraft.app"
fi

if [[ "$APP_BUNDLE" != *.app || -L "$APP_BUNDLE" ]]; then
  echo "Choose a .app destination that is not a symbolic link." >&2
  exit 1
fi
APP_PARENT="$(dirname -- "$APP_BUNDLE")"
mkdir -p -- "$APP_PARENT"
APP_BUNDLE="$(cd "$APP_PARENT" && pwd -P)/$(basename -- "$APP_BUNDLE")"

if [[ -e "$APP_BUNDLE" ]] && [[ "$(plutil -extract CFBundleIdentifier raw "$APP_BUNDLE/Contents/Info.plist" 2>/dev/null || true)" != "com.nextdraft.app" ]]; then
  echo "Refusing to replace an unrelated app at $APP_BUNDLE." >&2
  exit 1
fi

BUILD_DIR="$(mktemp -d "$(dirname -- "$APP_BUNDLE")/.nextdraft-build.XXXXXXXX")"
STAGED_APP="$BUILD_DIR/Nextdraft.app"
OLD_APP="$BUILD_DIR/Previous.app"
cleanup() {
  if [[ -d "$OLD_APP" && ! -e "$APP_BUNDLE" ]] && ! mv -- "$OLD_APP" "$APP_BUNDLE"; then
    echo "The previous app is preserved at $OLD_APP." >&2
    return
  fi
  rm -rf -- "$BUILD_DIR"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

BIN_PATH="$STAGED_APP/Contents/MacOS/Nextdraft"
PLIST_PATH="$STAGED_APP/Contents/Info.plist"
MIN_MACOS="13.0"
mkdir -p "$STAGED_APP/Contents/MacOS" "$STAGED_APP/Contents/Resources"

echo "Compiling native Swift macOS app..."
swiftc -O -target "$(uname -m)-apple-macosx$MIN_MACOS" -framework Cocoa -framework WebKit \
  "$REPO_DIR/scripts/NextdraftApp.swift" -o "$BIN_PATH"

cp "$REPO_DIR/scripts/AppIcon.icns" "$STAGED_APP/Contents/Resources/AppIcon.icns"

cat > "$PLIST_PATH" <<'EOF'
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
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
  </dict>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
EOF

plutil -insert CFBundleShortVersionString -string "$SHORT_VERSION" "$PLIST_PATH"
plutil -insert CFBundleVersion -string "$BUILD_VERSION" "$PLIST_PATH"
plutil -insert LSMinimumSystemVersion -string "$MIN_MACOS" "$PLIST_PATH"
plutil -insert StudioRepoPath -string "$REPO_DIR" "$PLIST_PATH"
plutil -insert StudioSourceVersion -string "$VERSION" "$PLIST_PATH"
plutil -lint "$PLIST_PATH"

if [[ -e "$APP_BUNDLE" ]]; then
  mv -- "$APP_BUNDLE" "$OLD_APP"
fi
mv -- "$STAGED_APP" "$APP_BUNDLE"

/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP_BUNDLE" 2>/dev/null || true

echo "Built $APP_BUNDLE -> $REPO_DIR"
