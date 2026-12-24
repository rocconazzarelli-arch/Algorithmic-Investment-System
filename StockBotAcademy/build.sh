#!/bin/zsh
set -euo pipefail
SCRIPT_DIR="${0:A:h}"
PROJECT_DIR="${SCRIPT_DIR:h}"
BUILD_DIR="$PROJECT_DIR/build/StockBotAcademy"
APP_DIR="$BUILD_DIR/Stock Bot Academy.app"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"
cat > "$APP_DIR/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>StockBotAcademy</string>
<key>CFBundleIdentifier</key><string>local.rocco.stockbot.academy</string>
<key>CFBundleName</key><string>Stock Bot Academy</string>
<key>CFBundleDisplayName</key><string>Stock Bot Academy</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>NSHighResolutionCapable</key><true/>
<key>LSMinimumSystemVersion</key><string>14.0</string>
</dict></plist>
PLIST
xcrun swiftc -parse-as-library -O -framework SwiftUI -framework AppKit "$SCRIPT_DIR/StockBotAcademy.swift" -o "$APP_DIR/Contents/MacOS/StockBotAcademy"
ICONSET="$BUILD_DIR/Academy.iconset"
mkdir -p "$ICONSET"
xcrun swiftc -framework AppKit "$SCRIPT_DIR/Icon.swift" -o "$BUILD_DIR/create-icon"
"$BUILD_DIR/create-icon" "$BUILD_DIR/Academy.png"
for spec in '16 icon_16x16.png' '32 icon_16x16@2x.png' '32 icon_32x32.png' '64 icon_32x32@2x.png' '128 icon_128x128.png' '256 icon_128x128@2x.png' '256 icon_256x256.png' '512 icon_256x256@2x.png' '512 icon_512x512.png' '1024 icon_512x512@2x.png'; do
  size="${spec%% *}"; name="${spec#* }"
  /usr/bin/sips -z "$size" "$size" "$BUILD_DIR/Academy.png" --out "$ICONSET/$name" >/dev/null
done
/usr/bin/iconutil -c icns "$ICONSET" -o "$APP_DIR/Contents/Resources/Academy.icns"
if [[ -f "$APP_DIR/Contents/Resources/Academy.icns" ]]; then
  /usr/libexec/PlistBuddy -c 'Add :CFBundleIconFile string Academy.icns' "$APP_DIR/Contents/Info.plist"
fi
/usr/bin/codesign --force --deep --sign - "$APP_DIR" >/dev/null
DESKTOP_APP="$HOME/Desktop/Stock Bot Academy.app"
if [[ -e "$DESKTOP_APP" ]]; then
  BACKUP_DIR="$(mktemp -d "$HOME/Library/Application Support/Stock Bot/academy-backup.XXXXXX")"
  mv "$DESKTOP_APP" "$BACKUP_DIR/Stock Bot Academy.app"
fi
cp -R "$APP_DIR" "$DESKTOP_APP"
/usr/bin/touch "$DESKTOP_APP"
echo "$DESKTOP_APP"
