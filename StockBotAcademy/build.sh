#!/bin/zsh
# Builds "Stock Bot + RAG + LLM.app".
#   zsh build.sh            builds it and puts it on the Desktop
#   zsh build.sh --local    builds it in ../build only
set -euo pipefail
HERE="${0:A:h}"
NAME="Stock Bot + RAG + LLM"
BUILD="${HERE:h}/build/StockBotRAGLLM"
APP="$BUILD/$NAME.app"
cd "$HERE"
rm -rf "$BUILD"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$BUILD/AppIcon.iconset"

# web/app.js is part of the sources: it is rebuilt only where Node and the libraries are installed.
if [[ -d node_modules ]] && command -v node >/dev/null; then node build.mjs; fi

cp app/Info.plist "$APP/Contents/Info.plist"
cp -R web "$APP/Contents/Resources/web"
cp THIRD_PARTY_LICENSES.md GUST-FONT-LICENSE.txt LPPL-1.3c.txt "$APP/Contents/Resources/"
xcrun swiftc -O app/main.swift -o "$APP/Contents/MacOS/StockBotRAGLLM"

xcrun swiftc app/icon.swift -o "$BUILD/icon"
"$BUILD/icon" "$BUILD/AppIcon.png"
for spec in '16 16x16' '32 16x16@2x' '32 32x32' '64 32x32@2x' '128 128x128' '256 128x128@2x' '256 256x256' '512 256x256@2x' '512 512x512' '1024 512x512@2x'; do
  /usr/bin/sips -z "${spec%% *}" "${spec%% *}" "$BUILD/AppIcon.png" --out "$BUILD/AppIcon.iconset/icon_${spec#* }.png" >/dev/null
done
/usr/bin/iconutil -c icns "$BUILD/AppIcon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"
/usr/bin/codesign --force --sign - "$APP" 2>/dev/null

if [[ "${1:-}" == "--local" ]]; then echo "$APP"; exit 0; fi

# Whatever was on the Desktop, under the new name or the old one, is moved aside and never deleted.
for old in "$HOME/Desktop/$NAME.app" "$HOME/Desktop/Stock Bot Academy.app"; do
  if [[ -e "$old" ]]; then
    KEEP="$HOME/Library/Application Support/Stock Bot Academy/sostituite/$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$KEEP" && mv "$old" "$KEEP/"
  fi
done
ditto "$APP" "$HOME/Desktop/$NAME.app"
echo "$HOME/Desktop/$NAME.app"
