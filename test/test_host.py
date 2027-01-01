import importlib.util
import os
import stat
import sys
import tempfile
import unittest
from unittest import mock

sys.dont_write_bytecode = True
HOST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'native-host', 'host.py')
spec = importlib.util.spec_from_file_location('host', HOST)
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)


class UrlTest(unittest.TestCase):
    def test_accepts_youtube_videos(self):
        for url in ('https://www.youtube.com/watch?v=abc-_1', 'https://www.youtube.com/watch?app=desktop&v=abc-_1&list=x',
                    'https://m.youtube.com/shorts/abc-_1', 'https://www.youtube.com/live/abc-_1', 'https://youtu.be/abc-_1?t=2'):
            self.assertEqual(host.URL_RE.match(url).group(1), 'abc-_1', url)

    def test_rejects_everything_else(self):
        for url in ('https://evil.com/watch?v=abc', 'https://www.youtube.com.evil.com/watch?v=abc', 'http://youtube.com/watch?v=abc',
                    'https://www.youtube.com/watch?list=x', 'file:///etc/passwd', '--exec=ls', ''):
            self.assertIsNone(host.URL_RE.match(url), url)


class DownloadTest(unittest.TestCase):
    """Runs download() against a fake yt-dlp."""

    def run_download(self, script, lang='en', outdated=False):
        with tempfile.TemporaryDirectory() as tmp:
            if script is not None:
                fake = os.path.join(tmp, 'yt-dlp')
                with open(fake, 'w') as f:
                    f.write('#!/bin/sh\n' + script)
                os.chmod(fake, os.stat(fake).st_mode | stat.S_IXUSR)
            events = []
            reporter = mock.Mock(side_effect=lambda **ev: events.append(ev))
            log = os.path.join(tmp, 'logs', 'host.log')
            # Popen stays real for the fake yt-dlp; run() would notify and open Finder.
            with mock.patch.multiple(host, PATH=tmp, OUT_DIR=os.path.join(tmp, 'out'), LOG=log, Reporter=lambda: reporter,
                                     is_outdated=lambda: outdated), \
                    mock.patch.object(host.subprocess, 'run'), mock.patch.object(host.tempfile, 'gettempdir', return_value=tmp):
                try:
                    host.download('https://youtu.be/abc', lang)
                finally:
                    logger = host.logging.getLogger('video-downloader')
                    for handler in list(logger.handlers):
                        handler.close()
                        logger.removeHandler(handler)
            with open(log, encoding='utf-8') as f:
                return events, f.read()

    def test_reports_progress_and_success(self):
        events, log = self.run_download(
            'echo "@PROGRESS 134  50.0%"; echo "@PROGRESS 134  50.4%"; echo "@PROGRESS 140 100.0%"\n'
            'echo "@POSTPROCESS Merger"; echo "@PATH /tmp/My title.mp4"\n')
        self.assertEqual(events, [{'stage': 1, 'pct': 50}, {'stage': 2, 'pct': 100}, {'stage': 'merge'}, {'done': True}])
        self.assertIn('INFO abc ok', log)
        self.assertNotIn('My title', log)

    def test_reports_a_clean_error(self):
        events, log = self.run_download('echo "ERROR: [youtube] abc: Private video" >&2; exit 1\n')
        self.assertEqual(events, [{'error': 'Private video'}])
        self.assertIn('ERROR abc Private video', log)

    def test_a_failure_with_an_old_ytdlp_says_how_to_update(self):
        events, _ = self.run_download('echo "ERROR: [youtube] abc: HTTP Error 403"; exit 1\n', outdated=True)
        self.assertEqual(events, [{'error': host.MESSAGES['en']['outdated'] + ' (HTTP Error 403)'}])

    def test_a_skipped_video_is_live(self):
        events, _ = self.run_download('exit 0\n', 'es')
        self.assertEqual(events, [{'error': host.MESSAGES['es']['live']}])

    def test_missing_ytdlp(self):
        events, _ = self.run_download(None)
        self.assertEqual(events, [{'error': host.MESSAGES['en']['missing']}])


class OutdatedTest(unittest.TestCase):
    def check(self, installed, latest):
        results = [mock.Mock(stdout=installed), mock.Mock(stdout=latest)]
        with mock.patch.object(host.subprocess, 'run', side_effect=results), \
                mock.patch.object(host.shutil, 'which', return_value='yt-dlp'):
            return host.is_outdated()

    def test_compares_versions(self):
        latest = '{"versions": {"stable": "2026.12.12"}}'
        self.assertTrue(self.check('2026.08.19\n', latest))
        self.assertFalse(self.check('2026.12.12\n', latest))
        self.assertFalse(self.check('2026.12.30.232930\n', latest))

    def test_no_connection_is_not_outdated(self):
        self.assertFalse(self.check('2026.08.19\n', ''))
        self.assertFalse(self.check('', '{"versions": {"stable": "2026.12.12"}}'))


class LockTest(unittest.TestCase):
    def test_a_second_download_of_the_same_video_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp, open(os.path.join(tmp, 'video-downloader-abc.lock'), 'w') as lock:
            host.fcntl.flock(lock, host.fcntl.LOCK_EX)
            report = mock.Mock()
            with mock.patch.multiple(host, OUT_DIR=tmp, Reporter=lambda: report, get_logger=mock.Mock()), \
                    mock.patch.object(host.shutil, 'which', return_value='yt-dlp'), \
                    mock.patch.object(host.tempfile, 'gettempdir', return_value=tmp):
                host.download('https://youtu.be/abc', 'en')
            report.assert_called_once_with(error=host.MESSAGES['en']['running'])


class MessagesTest(unittest.TestCase):
    def test_languages_match(self):
        self.assertEqual(host.MESSAGES['en'].keys(), host.MESSAGES['es'].keys())


if __name__ == '__main__':
    unittest.main()
