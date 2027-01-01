# Video Downloader for X (Twitter) & YouTube

Chrome extension (MV3, plain JavaScript, no build or dependencies) plus a Python native host for macOS. Setup and usage: see `README.md`.

## Architecture

- X: `x-interceptor.js` (MAIN world) reads the GraphQL responses and sends the MP4 URLs to `x-button.js`, which asks `background.js` to download them (`chrome.downloads`).
- YouTube: `youtube-button.js` -> `background.js` -> `native-host/host.py` -> `yt-dlp`. The host starts a separate process so the download finishes even if the tab is closed.
- `shared.js`: code common to both buttons, loaded before them. Do not load it in the MAIN world: it would leak globals into X's page.

## Commands

- Tests: `node --test` and `/usr/bin/python3 -m unittest discover test`
- Install the host: `./install.sh`

## Rules

- After changing `host.py`, run `./install.sh`: Chrome uses the copy in `~/Library/Application Support/video-downloader/`, not the one in the repository.
- After changing the extension, ask the user to reload it in `chrome://extensions` and to reload open tabs. Old tabs are detached from it.
- Do not change `key` in `manifest.json`: it fixes the extension ID that `install.sh` authorizes.
- Code, comments and docs are in English. Interface text goes in `_locales/en` and `_locales/es`; the host's text, in `MESSAGES`.
- The YouTube button must remain a `popover`: a plain `position: fixed` button ended up off screen.
- Prefer H.264 or AV1: QuickTime cannot open VP9.
- The host runs on `/usr/bin/python3` (3.9): standard library and compatible syntax only.
- Tests use simulated data. State explicitly what still needs to be checked in real Chrome.
