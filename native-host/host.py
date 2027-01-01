#!/usr/bin/python3
"""Native messaging host: receives a YouTube URL from the extension, downloads it with yt-dlp
and streams progress back through the same port."""
import fcntl
import json
import logging
import logging.handlers
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile

OUT_DIR = os.path.expanduser('~/Downloads/YouTube')
LOG = os.path.expanduser('~/Library/Logs/video-downloader.log')
LATEST_URL = 'https://formulae.brew.sh/api/formula/yt-dlp.json'
# Chrome starts the host with a minimal PATH; yt-dlp needs Homebrew's ffmpeg and deno.
PATH = '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin'
ENV = {**os.environ, 'PATH': PATH}
URL_RE = re.compile(r'^https://(?:www\.|m\.)?(?:youtube\.com/(?:watch\?(?:[^#]*&)?v=|shorts/|live/)|youtu\.be/)([\w-]+)')

MESSAGES = {
    'en': {
        'done': 'Download complete',
        'failed': 'Download failed',
        'unsupported': 'Unsupported URL',
        'running': 'This video is already downloading',
        'live': 'This video is live: wait until it ends',
        'unknown': 'Unknown error',
        'outdated': 'yt-dlp is outdated: run "brew upgrade yt-dlp"',
        'missing': 'yt-dlp was not found: run "brew install yt-dlp"',
    },
    'es': {
        'done': 'Descarga lista',
        'failed': 'Error al descargar',
        'unsupported': 'URL no soportada',
        'running': 'Ese video ya se está descargando',
        'live': 'El video está en vivo: espera a que termine',
        'unknown': 'Error desconocido',
        'outdated': 'yt-dlp está desactualizado: ejecuta "brew upgrade yt-dlp"',
        'missing': 'No se encontró yt-dlp: ejecuta "brew install yt-dlp"',
    },
}


def get_logger():
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    handler = logging.handlers.RotatingFileHandler(LOG, maxBytes=256 * 1024, backupCount=1, encoding='utf-8')
    handler.setFormatter(logging.Formatter('%(asctime)s %(levelname)s %(message)s', '%Y-%m-%d %H:%M:%S'))
    logger = logging.getLogger('video-downloader')
    logger.setLevel(logging.INFO)
    logger.addHandler(handler)
    return logger


def read_msg():
    raw = sys.stdin.buffer.read(4)
    if len(raw) < 4:
        sys.exit(0)
    return json.loads(sys.stdin.buffer.read(struct.unpack('<I', raw)[0]))


def write_msg(obj):
    data = json.dumps(obj).encode()
    sys.stdout.buffer.write(struct.pack('<I', len(data)) + data)
    sys.stdout.buffer.flush()


def notify(title, text):
    subprocess.run(['/usr/bin/osascript',
                    '-e', 'on run argv',
                    '-e', 'display notification (item 2 of argv) with title (item 1 of argv)',
                    '-e', 'end run', title, text])


class Reporter:
    """Writes one JSON event per line to the host; if the host is gone, the download continues."""
    alive = True

    def __call__(self, **ev):
        if not self.alive:
            return
        try:
            print(json.dumps(ev), flush=True)
        except OSError:
            self.alive = False


def parse_version(text):
    return tuple(int(n) for n in re.findall(r'\d+', text)[:3])


def is_outdated():
    """Compares the installed yt-dlp with Homebrew's latest. Any problem counts as up to date."""
    try:
        installed = subprocess.run([shutil.which('yt-dlp', path=PATH), '--version'],
                                   capture_output=True, text=True, timeout=10, env=ENV).stdout
        latest = subprocess.run(['/usr/bin/curl', '-sf', '--max-time', '5', LATEST_URL],
                                capture_output=True, text=True, timeout=10).stdout
        latest = parse_version(json.loads(latest)['versions']['stable'])
        return () < parse_version(installed) < latest
    except (OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired):
        return False


def run_ytdlp(url, report):
    """Returns (exit code, file path, last error line)."""
    p = subprocess.Popen([shutil.which('yt-dlp', path=PATH),
                          # The user's own yt-dlp settings could change the format or the output parsed below.
                          '--ignore-config', '--no-playlist', '--quiet', '--progress', '--newline',
                          # A stream in progress would be recorded forever.
                          '--match-filters', '!is_live',
                          # QuickTime cannot open VP9 inside MP4: prefer H.264 or AV1.
                          '-f', "bv*[vcodec~='^(avc1|av01)']+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b",
                          '--merge-output-format', 'mp4',
                          '-o', os.path.join(OUT_DIR, '%(title)s [%(id)s].%(ext)s'),
                          '--progress-template', 'download:@PROGRESS %(info.format_id)s %(progress._percent_str)s',
                          '--progress-template', 'postprocess:@POSTPROCESS %(progress.postprocessor)s',
                          '--print', 'after_move:@PATH %(filepath)s', '--', url],
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=ENV)
    formats, last, path, error = [], None, None, None
    for line in p.stdout:
        line = line.strip()
        if line.startswith('@PROGRESS '):
            parts = line.split()
            if parts[1] not in formats:
                formats.append(parts[1])
            try:
                pct = int(float(parts[-1].rstrip('%')))
            except ValueError:
                continue
            if (len(formats), pct) != last:
                last = (len(formats), pct)
                report(stage=len(formats), pct=pct)
        elif line.startswith('@POSTPROCESS Merger'):
            report(stage='merge')
        elif line.startswith('@PATH '):
            path = line[len('@PATH '):]
        elif line.startswith('ERROR'):
            # "ERROR: [youtube] <id>: reason" -> "reason"
            error = re.sub(r'^ERROR: (\[[^\]]+\] )?([\w-]+: )?', '', line)
    return p.wait(), path, error


def download(url, lang):
    text = MESSAGES[lang]
    report = Reporter()
    logger = get_logger()
    video_id = URL_RE.match(url).group(1)

    def fail(message):
        logger.error('%s %s', video_id, message)
        report(error=message[:200])
        notify(text['failed'], message[:200])

    if not shutil.which('yt-dlp', path=PATH):
        fail(text['missing'])
        return
    os.makedirs(OUT_DIR, exist_ok=True)
    # Two yt-dlp runs on the same video (two tabs, for example) would clobber each other's .part file.
    with open(os.path.join(tempfile.gettempdir(), f'video-downloader-{video_id}.lock'), 'w') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            report(error=text['running'])
            return
        code, path, error = run_ytdlp(url, report)
    if code == 0 and path:
        logger.info('%s ok', video_id)
        report(done=True)
        notify(text['done'], os.path.basename(path))
        subprocess.run(['/usr/bin/open', '-R', path])
    else:
        reason = error or text['live' if code == 0 else 'unknown']
        # YouTube changes often: an old yt-dlp is the most likely cause of a failure.
        if code != 0 and is_outdated():
            reason = f"{text['outdated']} ({reason})"
        fail(reason)


def main():
    if len(sys.argv) == 4 and sys.argv[1] == '--run':
        download(sys.argv[2], sys.argv[3])
        return
    msg = read_msg()
    url = str(msg.get('url', ''))
    lang = 'es' if str(msg.get('lang', '')).startswith('es') else 'en'
    if not URL_RE.match(url):
        write_msg({'error': MESSAGES[lang]['unsupported']})
        return
    # The download runs in its own session so that it finishes (with notification and Finder)
    # even if Chrome closes the host, for example when the tab is closed.
    worker = subprocess.Popen([sys.executable, os.path.abspath(__file__), '--run', url, lang],
                              start_new_session=True, stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    for line in worker.stdout:
        try:
            write_msg(json.loads(line))
        except ValueError:
            pass


if __name__ == '__main__':
    main()
