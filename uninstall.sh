#!/bin/sh
# Removes the native host and its logs. Downloaded videos are kept.
set -e
rm -f "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.gonic0.video_downloader.json"
rm -f "$HOME/Library/Application Support/video-downloader/host.py"
rmdir "$HOME/Library/Application Support/video-downloader" 2>/dev/null || true
rm -f "$HOME/Library/Logs/video-downloader.log" "$HOME/Library/Logs/video-downloader.log.1"
echo "Uninstalled. Now remove the extension in chrome://extensions."
