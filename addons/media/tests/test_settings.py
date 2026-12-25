"""The settings: checked before anything listens, and an error never prints a value."""

import tempfile
import unittest
from pathlib import Path

from uwu_media.settings import SettingsError, load

KEY = 'k' * 40
SECRET = 'the-connections-webhook-secret'


class SettingsTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.key_file = self.file('key', KEY)

    def file(self, name: str, text: str) -> str:
        path = self.folder / name
        path.write_text(text + '\n', encoding='utf-8')
        return str(path)

    def env(self, **over: str) -> dict[str, str]:
        return {'UWU_MEDIA_KEY_FILE': self.key_file, 'UWU_ENGINE_URL': 'http://n8n:5678', **over}

    def refused(self, env: dict[str, str]) -> str:
        with self.assertRaises(SettingsError) as error:
            load(env)
        return str(error.exception)

    def test_the_least_it_needs_is_a_key_and_the_engines_address(self) -> None:
        settings = load(self.env())
        self.assertEqual((settings.key, settings.engine_url, settings.port), (KEY, 'http://n8n:5678', 8080))
        self.assertIsNone(settings.report_url)

    def test_reports_go_to_the_control_plane_when_its_address_and_secret_are_both_there(self) -> None:
        settings = load(self.env(UWU_REPORT_URL='https://dashboard.example/api/hooks/runs/c-1', UWU_REPORT_SECRET_FILE=self.file('secret', SECRET)))
        self.assertEqual((settings.report_url, settings.report_secret), ('https://dashboard.example/api/hooks/runs/c-1', SECRET))

    def test_what_is_wrong_is_named_and_no_value_is_printed(self) -> None:
        short = self.file('short', 'too-short-a-key')
        cases = {
            'UWU_MEDIA_KEY_FILE is not set': {'UWU_ENGINE_URL': 'http://n8n:5678'},
            'UWU_MEDIA_KEY_FILE holds a key shorter': self.env(UWU_MEDIA_KEY_FILE=short),
            'UWU_MEDIA_KEY_FILE names a file that cannot be read': self.env(UWU_MEDIA_KEY_FILE=str(self.folder / 'absent')),
            'UWU_ENGINE_URL is not set': {'UWU_MEDIA_KEY_FILE': self.key_file},
            'UWU_ENGINE_URL must be a plain http or https address with no path': self.env(UWU_ENGINE_URL='http://user:pw@n8n:5678'),
            'UWU_REPORT_URL must be a plain https address': self.env(UWU_REPORT_URL='http://dashboard.example/x', UWU_REPORT_SECRET_FILE=self.file('s', SECRET)),
            'are set together or not at all': self.env(UWU_REPORT_URL='https://dashboard.example/x'),
            'UWU_MEDIA_PORT must be a port number': self.env(UWU_MEDIA_PORT='eighty'),
        }
        for expected, env in cases.items():
            message = self.refused(env)
            self.assertIn(expected, message)
            for value in ('too-short-a-key', 'user:pw', SECRET, KEY):
                self.assertNotIn(value, message)

    def test_the_engines_address_carries_no_path_at_all(self) -> None:
        self.assertIn('with no path', self.refused(self.env(UWU_ENGINE_URL='http://n8n:5678/webhook-waiting/1')))
        self.assertEqual(load(self.env(UWU_ENGINE_URL='http://n8n:5678/')).engine_url, 'http://n8n:5678')

    def test_the_bought_address_begins_with_http_in_lowercase_or_is_refused(self) -> None:
        # ffmpeg sends a section through the proxy only when its address begins exactly so: any other spelling, and
        # it fetches the section from the server's own address
        self.assertEqual(load(self.env(UWU_EGRESS_PROXY=' http://203.0.113.7:12323/ ')).egress_proxy, 'http://203.0.113.7:12323')
        self.assertIsNone(load(self.env()).egress_proxy)
        for written in ('HTTP://203.0.113.7:12323', 'Http://203.0.113.7:12323', 'hTTp://203.0.113.7:12323',
                        'https://203.0.113.7:12323', 'socks5://203.0.113.7:12323', '203.0.113.7:12323',
                        'http://user:pw@203.0.113.7:12323', 'http://203.0.113.7:12323/path'):
            message = self.refused(self.env(UWU_EGRESS_PROXY=written))
            self.assertIn('UWU_EGRESS_PROXY', message, written)
            for part in ('203.0.113.7', 'user:pw', written):
                self.assertNotIn(part, message, written)

    def test_what_ended_runs_may_keep_is_half_the_disk_and_thirty_days_unless_said(self) -> None:
        keeping = load(self.env(UWU_KEPT_RUNS_MAX_GB='', UWU_KEPT_RUNS_MIN_DAYS=' ')).keeping
        self.assertEqual((keeping.max_bytes, keeping.min_seconds), (None, 30 * 86400))
        keeping = load(self.env(UWU_KEPT_RUNS_MAX_GB=' 20 ', UWU_KEPT_RUNS_MIN_DAYS='0')).keeping
        self.assertEqual((keeping.max_bytes, keeping.min_seconds), (20 * 1024**3, 0))

    def test_a_ceiling_or_an_age_that_is_not_a_whole_number_in_range_is_refused(self) -> None:
        for name, wrongs in (('UWU_KEPT_RUNS_MAX_GB', ('0', '-1', '1.5', '20GB', '1000001', '\u0662')),
                             ('UWU_KEPT_RUNS_MIN_DAYS', ('-1', '7d', '3651', 'thirty'))):
            for wrong in wrongs:
                with self.subTest(name=name, wrong=wrong):
                    self.assertIn(name, self.refused(self.env(**{name: wrong})))


if __name__ == '__main__':
    unittest.main()
