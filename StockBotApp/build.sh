#!/bin/zsh
set -euo pipefail

SCRIPT_DIR="${0:A:h}"
PROJECT_DIR="${SCRIPT_DIR:h}"
BUILD_DIR="$PROJECT_DIR/build/StockBot"
APP_DIR="$BUILD_DIR/Stock Bot.app"
DESKTOP_APP="$HOME/Desktop/Stock Bot.app"
ICON_SOURCE="$SCRIPT_DIR/Assets/StockBotIcon.png"
ICONSET="$BUILD_DIR/StockBot.iconset"
SUPPORT_DIR="$HOME/Library/Application Support/Stock Bot"

rm -rf "$BUILD_DIR"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources" "$ICONSET" "$SUPPORT_DIR"

cp "$SCRIPT_DIR/Info.plist" "$APP_DIR/Contents/Info.plist"

typeset -a icon_specs
icon_specs=(
  "16 icon_16x16.png"
  "32 icon_16x16@2x.png"
  "32 icon_32x32.png"
  "64 icon_32x32@2x.png"
  "128 icon_128x128.png"
  "256 icon_128x128@2x.png"
  "256 icon_256x256.png"
  "512 icon_256x256@2x.png"
  "512 icon_512x512.png"
  "1024 icon_512x512@2x.png"
)

for spec in $icon_specs; do
  size="${spec%% *}"
  name="${spec#* }"
  /usr/bin/sips -z "$size" "$size" "$ICON_SOURCE" --out "$ICONSET/$name" >/dev/null
done

/usr/bin/iconutil -c icns "$ICONSET" -o "$APP_DIR/Contents/Resources/StockBotMarket.icns"

xcrun swiftc \
  -parse-as-library \
  -O \
  -framework SwiftUI \
  -framework Charts \
  -framework AppKit \
  -framework Foundation \
  "$SCRIPT_DIR/StockBot.swift" \
  -o "$APP_DIR/Contents/MacOS/StockBot"

/usr/bin/codesign --force --deep --sign - "$APP_DIR" >/dev/null
if [[ -e "$DESKTOP_APP" ]]; then
  BACKUP_DIR="$(mktemp -d "$SUPPORT_DIR/previous-build.XXXXXX")"
  mv "$DESKTOP_APP" "$BACKUP_DIR/Stock Bot.app"
fi
cp -R "$APP_DIR" "$DESKTOP_APP"
/usr/bin/touch "$DESKTOP_APP"

echo "$DESKTOP_APP"
