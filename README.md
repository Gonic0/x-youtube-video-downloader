# Video Downloader for X (Twitter) & YouTube

A local Chrome extension for macOS that adds a download button to X (Twitter) and YouTube videos.

![The download buttons on X and YouTube, shown on a simplified page](docs/demo.gif)

- **X (Twitter):** downloads the highest-quality MP4 directly to `~/Downloads/X`.
- **YouTube:** a local helper runs `yt-dlp`, shows progress on the button and saves to `~/Downloads/YouTube`.

## Requirements

A Mac (tested on Apple Silicon only), Google Chrome 114 or later, the Xcode Command Line Tools, and Homebrew.

## Installation

1. `brew install yt-dlp ffmpeg`
2. `./install.sh` (registers the local helper with Chrome)
3. In `chrome://extensions`, turn on "Developer mode", click "Load unpacked" and select the `extension` folder.

After updating the code, reload the extension and any open X and YouTube tabs.

## Troubleshooting

- YouTube downloads fail: run `brew upgrade yt-dlp` and check `~/Library/Logs/video-downloader.log`.
- The button shows ↻: reload the page.
- The X button shows ✕: hover over it to see the reason.

The interface is in English or Spanish, following Chrome's language.

## Privacy

Everything runs on your Mac; the extension sends no data to third-party servers. The log stores only the date, YouTube video ID and result of each YouTube download, and is capped at about 512 KB.

## Uninstall

Run `./uninstall.sh` and remove the extension in `chrome://extensions`. Downloaded videos are kept.

## Development

The code has no dependencies or build step. Run the tests with `node --test` and `/usr/bin/python3 -m unittest discover test`.

## Usage

For personal use. Only download content you own or have permission to download, and respect each site's terms of service.

## License

[MIT](LICENSE)
