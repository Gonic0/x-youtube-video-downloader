#!/bin/sh
# Registers the native host with Chrome. Run it again after changing native-host/host.py.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
HOST_NAME="com.gonic0.video_downloader"
EXT_ID="hmkpaonkemijaiajfhbdpcpmnejcjggp"
DEST="$HOME/Library/Application Support/video-downloader"
MANIFESTS="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"

PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
for tool in yt-dlp ffmpeg; do
  command -v "$tool" >/dev/null || { echo "Missing $tool. Run: brew install $tool"; exit 1; }
done
# /usr/bin/python3 is only a stub until the Command Line Tools (or Xcode) are installed.
xcode-select -p >/dev/null 2>&1 || { echo "Missing Command Line Tools. Run: xcode-select --install"; exit 1; }

mkdir -p "$DEST" "$MANIFESTS"
cp "$HERE/native-host/host.py" "$DEST/host.py"
chmod +x "$DEST/host.py"
cat > "$MANIFESTS/$HOST_NAME.json" <<JSON
{
  "name": "$HOST_NAME",
  "description": "Downloads YouTube videos with yt-dlp",
  "path": "$DEST/host.py",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXT_ID/"]
}
JSON
echo "Installed. Now load the 'extension' folder in chrome://extensions."
