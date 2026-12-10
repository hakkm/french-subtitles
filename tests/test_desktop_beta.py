import json
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import capture
import desktop
import google_setup


class DesktopBeta(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        patched = patch.object(capture, 'ROOT', self.root)
        patched.start()
        self.addCleanup(patched.stop)

    def test_browser_text_queues_no_image_and_keeps_timestamp(self):
        with patch.object(capture, 'kick'):
            reply = desktop.command({'operation': 'capture', 'input': {'text': 'Déjà vu.'},
                'source': {'page_url': 'https://example.test/film', 'title': 'Film', 'playback_seconds': 12.5}})
        job = self.root / 'jobs' / reply['id']
        self.assertFalse((job / 'screen.png').exists())
        self.assertEqual((job / 'caption.txt').read_text(encoding='utf-8'), 'Déjà vu.')
        metadata = json.loads((job / 'job.json').read_text(encoding='utf-8'))
        self.assertEqual(metadata['source']['playback_seconds'], 12.5)
        response = {'found': True, 'expression': 'an inaccurate transcription', 'arabic': 'مثال',
                    'english': 'Example', 'explanation': 'Déjà vu.'}
        with patch.object(capture, 'saved_settings', return_value={'provider': 'gemini'}), \
                patch.object(capture, 'gemini_translate', return_value=response) as model:
            capture.process_one(job, metadata)
        self.assertIsNone(model.call_args.args[2])
        saved = json.loads((self.root / 'pending' / (reply['id'] + '.json')).read_text(encoding='utf-8'))
        self.assertEqual(saved['expression'], 'Déjà vu.')
        self.assertEqual(saved['source']['title'], 'Film')

    def test_gemini_checks_dotted_keys_with_google_before_saving(self):
        key = 'test.gemini-api.key'
        request = {'operation': 'set_provider', 'provider': 'gemini', 'key': key}
        with patch.object(capture, 'gemini_translate') as translate:
            with self.assertRaisesRegex(ValueError, 'single line'):
                desktop.command({**request, 'key': key + '\nheader'})
            translate.assert_not_called()
            translate.side_effect = RuntimeError('Gemini rejected the request.')
            with self.assertRaisesRegex(RuntimeError, 'Gemini rejected'):
                desktop.command(request)
            self.assertFalse((self.root / 'config.json').exists())
            translate.side_effect = None
            translate.return_value = {'found': True, **dict.fromkeys(capture.FIELDS, 'test')}
            desktop.command(request)
            self.assertEqual(translate.call_args.args[0]['gemini_key'], key)
            self.assertEqual(capture.saved_settings()['provider'], 'gemini')

    def test_installed_companion_detects_oauth_client_added_after_install(self):
        client_path = self.root / 'google-oauth.json'
        with patch.object(capture, 'data_directory', return_value=self.root), \
                patch.object(capture, 'PROJECT', self.root / 'package'):
            self.assertFalse(desktop.status()['googleSetupAvailable'])
            client_path.write_text('{', encoding='utf-8')
            state = desktop.status()
            self.assertFalse(state['googleSetupAvailable'])
            self.assertIn('Desktop app client', state['googleSetupError'])
            client_path.write_text(json.dumps({'installed': {
                'client_id': 'test.apps.googleusercontent.com', 'client_secret': 'test-only',
            }}), encoding='utf-8')
            state = desktop.status()
            self.assertTrue(state['googleSetupAvailable'])
            self.assertEqual(state['googleSetupError'], '')

    def test_provisioning_resumes_at_authorization_without_duplicate_creation(self):
        deployment = 'https://script.google.com/macros/s/fake-test/exec'
        settings = {'provider': 'gemini', 'gemini_key': 'test-only'}
        desktop.save_settings(settings)
        responses = [{'documentId': 'fake-document'}, {'scriptId': 'fake-script'}, {},
            {'versionNumber': 1}, {'entryPoints': [{'entryPointType': 'WEB_APP', 'webApp': {'url': deployment}}]}]
        with patch.object(google_setup, 'oauth_client', return_value={'test': True}), \
                patch.object(google_setup, 'authorize', return_value='test-oauth') as authorize, \
                patch.object(google_setup, 'google_request', side_effect=responses) as google, \
                patch.object(google_setup, 'receiver_check',
                    side_effect=[RuntimeError('Authorization needed'), True]) as check:
            with self.assertRaisesRegex(RuntimeError, 'Authorize the new script'):
                google_setup.provision()
            self.assertFalse(desktop.status()['googleConnected'])
            self.assertTrue(desktop.status()['script'].endswith('/fake-script/edit'))
            self.assertEqual(google_setup.provision(), 'fake-document')
        self.assertEqual(authorize.call_count, 1)
        self.assertEqual(len(google.call_args_list), 5)
        files = google.call_args_list[2].args[3]['files']
        content = json.loads(files[0]['source'])
        self.assertEqual(content['dependencies']['enabledAdvancedServices'][0]['userSymbol'], 'Docs')
        self.assertIn('const DOCUMENT_ID = "fake-document";', files[1]['source'])
        self.assertNotIn('test-oauth', files[1]['source'])
        self.assertEqual(check.call_count, 2)
        self.assertEqual(capture.saved_settings()['provider'], 'gemini')
        self.assertFalse((self.root / 'google-setup.json').exists())
        self.assertTrue(desktop.status()['googleConnected'])

    def test_oauth_loopback_exchanges_code_with_pkce(self):
        from io import BytesIO
        import threading
        from urllib.parse import parse_qs, urlencode, urlsplit

        client = {'client_id': 'client.apps.googleusercontent.com', 'client_secret': 'example'}
        browser_requests = []
        token_requests = []
        real_open = google_setup.urllib.request.urlopen

        def open_browser(url):
            query = parse_qs(urlsplit(url).query)
            browser_requests.append(query)
            callback = query['redirect_uri'][0] + '?' + urlencode({'code': 'test-code', 'state': query['state'][0]})
            threading.Thread(target=real_open, args=(callback,), daemon=True).start()
            return True

        def exchange(request, timeout):
            token_requests.append(parse_qs(request.data.decode()))
            return BytesIO(json.dumps({'access_token': 'short-lived-test-token',
                'scope': ' '.join(google_setup.SCOPES)}).encode())

        with patch.object(google_setup.webbrowser, 'open', side_effect=open_browser), \
                patch.object(google_setup.urllib.request, 'urlopen', side_effect=exchange):
            self.assertEqual(google_setup.authorize(client), 'short-lived-test-token')
        self.assertEqual(browser_requests[0]['code_challenge_method'], ['S256'])
        self.assertNotIn('client_secret', browser_requests[0])
        self.assertEqual(token_requests[0]['code'], ['test-code'])
        self.assertGreater(len(token_requests[0]['code_verifier'][0]), 40)

    def test_uploader_retries_network_loss_with_original_id(self):
        from test_source_pipeline import CONFIG, HEALTH, SAVED, Response, queued_row

        job = queued_row(self.root)
        renamed = job.with_name('c' * 32 + '.json')
        job.rename(renamed)
        calls = []
        answers = iter([Response(HEALTH), TimeoutError('lost response'), Response(HEALTH), Response(SAVED)])

        def network(request, timeout):
            calls.append(request)
            result = next(answers)
            if isinstance(result, BaseException):
                raise result
            return result

        def pause(_):
            if not renamed.exists():
                raise StopIteration

        # Increase the clock quickly to cross the backoff interval without sleeping.
        ticks = iter(range(0, 1000, 10))
        with patch.object(capture, 'load_config', return_value=CONFIG), \
                patch.object(capture.urllib.request, 'urlopen', side_effect=network), \
                patch.object(capture.time, 'monotonic', side_effect=lambda: next(ticks)), \
                patch.object(capture.time, 'sleep', side_effect=pause), patch.object(capture, 'notify'):
            with self.assertRaises(StopIteration):
                capture.uploader()
        self.assertEqual([call.get_method() for call in calls], ['GET', 'POST', 'GET', 'POST'])
        self.assertEqual([json.loads(call.data)['capture_id'] for call in calls if call.data], ['c' * 32] * 2)
        self.assertFalse((self.root / 'upload-status.json').exists())

    def test_native_message_frame_limits(self):
        from io import BytesIO

        with self.assertRaisesRegex(ValueError, 'Invalid message size'):
            desktop.read_message(BytesIO(struct.pack('=I', 7_000_000)))
        stream = BytesIO()
        desktop.send_message(stream, {'operation': 'status'})
        stream.seek(0)
        self.assertEqual(desktop.read_message(stream), {'operation': 'status'})


if __name__ == '__main__':
    unittest.main()
