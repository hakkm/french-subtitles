import base64
from io import BytesIO
import json
import os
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
                patch.object(capture, 'api_translate', return_value=response) as model:
            capture.process_one(job, metadata)
        self.assertIsNone(model.call_args.args[2])
        saved = json.loads((self.root / 'pending' / (reply['id'] + '.json')).read_text(encoding='utf-8'))
        self.assertEqual(saved['expression'], 'Déjà vu.')
        self.assertEqual(saved['source']['title'], 'Film')

    def test_gemini_checks_dotted_keys_with_google_before_saving(self):
        key = 'test.gemini-api.key'
        request = {'operation': 'set_provider', 'provider': 'gemini', 'key': key}
        with patch.object(capture, 'api_translate') as translate:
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

    def test_api_provider_switch_keeps_separate_keys_and_handles_vision(self):
        desktop.save_settings({'provider': 'gemini', 'gemini_key': 'existing'})
        row = {'found': True, 'detected_language': 'fr', **dict.fromkeys(capture.FIELDS, 'Bonjour.')}
        text = json.dumps(row)
        image = self.root / 'frame.png'
        image.write_bytes(b'example')
        for provider in ('openai', 'anthropic'):
            openai = provider == 'openai'
            request = {'operation': 'set_provider', 'provider': provider}
            response = {'choices': [{'message': {'content': text}}]} if openai else {
                'content': [{'type': 'text', 'text': text}]}
            with patch.object(capture.urllib.request, 'urlopen', side_effect=lambda *a, **kw:
                              BytesIO(json.dumps(response).encode())) as send:
                desktop.command({**request, 'key': f'test.{provider}'})
                body = json.loads(send.call_args.args[0].data)
                self.assertEqual([p['type'] for p in body['messages'][0]['content']], ['text'])
                with patch.object(capture, 'prepare_image', return_value=image):
                    self.assertEqual(capture.translate(self.root, {'id': 'sample'}), row)
                sent = send.call_args.args[0]
                self.assertEqual(sent.host, f'api.{provider}.com')
                self.assertIsNone(sent.get_header('X-goog-api-key'))
                body = json.loads(sent.data)
                part = body['messages'][0]['content'][1]
                if openai:
                    self.assertEqual(sent.get_header('Authorization'), 'Bearer test.openai')
                    self.assertEqual(part['image_url']['url'], 'data:image/png;base64,ZXhhbXBsZQ==')
                    schema = body['response_format']['json_schema']['schema']
                else:
                    self.assertEqual(sent.get_header('X-api-key'), 'test.anthropic')
                    self.assertEqual(part['source']['data'], 'ZXhhbXBsZQ==')
                    schema = body['output_config']['format']['schema']
                self.assertIn('detected_language', schema['required'])
            with patch.object(capture.urllib.request, 'urlopen', return_value=BytesIO(b'{}')):
                with self.assertRaisesRegex(RuntimeError, 'no usable translation'):
                    desktop.command({**request, 'key': 'bad'})
            self.assertEqual(capture.saved_settings()[f'{provider}_key'], f'test.{provider}')
        with patch.object(capture, 'codex_program', return_value='codex'), \
                patch.object(desktop.subprocess, 'run', return_value=SimpleNamespace(
                    returncode=0, stdout=b'', stderr=b'Logged in using ChatGPT\n')):
            desktop.command({'operation': 'set_provider', 'provider': 'codex'})
        self.assertEqual(desktop.status()['provider'], 'codex')
        self.assertEqual(desktop.status()['savedKeys'], {'gemini': True, 'gemini_paid': False, 'openai': True, 'anthropic': True})
        with patch.object(capture, 'api_translate', return_value=row) as send:
            desktop.command({'operation': 'set_provider', 'provider': 'gemini'})
            self.assertEqual(send.call_args.args[0], {'provider': 'gemini', 'gemini_key': 'existing'})

    def test_codex_bridge_uses_chatgpt_and_does_not_change_desktop_provider(self):
        from PIL import Image

        desktop.save_settings({'provider': 'openai', 'openai_key': 'test-only'})
        reply = {'found': True, 'detected_language': 'es', 'expression': 'Hola', 'target1': 'Hello'}
        paths = []
        def execute(argv, **kwargs):
            self.assertFalse({'OPENAI_API_KEY', 'CODEX_API_KEY'} & kwargs['env'].keys())
            if argv[1:] == ['login', 'status']:
                return SimpleNamespace(returncode=0, stdout=b'', stderr=b'Logged in using ChatGPT')
            self.assertIn('--ephemeral', argv)
            self.assertEqual(argv[argv.index('--sandbox') + 1], 'read-only')
            job = Path(argv[argv.index('--cd') + 1])
            paths.append(job)
            self.assertIn('target1', json.loads((job / 'schema.json').read_text())['required'])
            if '--image' in argv:
                self.assertTrue(Path(argv[argv.index('--image') + 1]).is_file())
            else:
                self.assertIn(b'Hola', kwargs['input'])
            (job / 'result.json').write_text(json.dumps(reply))
            return SimpleNamespace(returncode=0)

        frame = BytesIO()
        Image.new('RGB', (12, 12)).save(frame, format='JPEG')
        image = 'data:image/jpeg;base64,' + base64.b64encode(frame.getvalue()).decode()
        with patch.dict(os.environ, {'OPENAI_API_KEY': 'example', 'CODEX_API_KEY': 'example'}), \
                patch.object(capture, 'codex_program', return_value='codex'), \
                patch.object(capture.subprocess, 'run', side_effect=execute):
            desktop.command({'operation': 'check_codex'})
            for data in ({'text': 'Hola'}, {'image': image}):
                result = desktop.command({'operation': 'translate_codex', 'input': data,
                    'languages': {'source': 'es', 'target1': 'en', 'target2': '', 'explanation': ''}})
                self.assertEqual(result['row'], reply)
                self.assertFalse(paths[-1].exists())
        self.assertEqual(capture.saved_settings()['provider'], 'openai')
        self.assertFalse((self.root / 'jobs').exists())

    def test_codex_api_login_is_not_a_subscription(self):
        with patch.object(capture, 'codex_program', return_value='codex'), \
                patch.object(capture.subprocess, 'run', return_value=SimpleNamespace(
                    returncode=0, stdout=b'', stderr=b'Logged in using an API key')) as execute:
            for request in ({'operation': 'set_provider', 'provider': 'codex'},
                            {'operation': 'translate_codex', 'input': {'text': 'Hello'}}):
                with self.assertRaisesRegex(RuntimeError, 'Sign in with ChatGPT'):
                    desktop.command(request)
            self.assertTrue(all(call.args[0][1:] == ['login', 'status'] for call in execute.call_args_list))

    def test_paid_gemini_model_and_key_are_isolated_from_free_gemini(self):
        desktop.save_settings({'provider': 'gemini', 'gemini_key': 'free.test'})
        request = {'operation': 'set_provider', 'provider': 'gemini_paid', 'key': 'paid.test'}
        row = {'found': True, **dict.fromkeys(capture.FIELDS, 'text')}
        reply = {'candidates': [{'content': {'parts': [{'text': json.dumps(row)}]}}]}
        with patch.object(capture.urllib.request, 'urlopen', side_effect=lambda *a, **kw:
                          BytesIO(json.dumps(reply).encode())) as send:
            for invalid in ('https://example.org', 'gemini-test:generateContent', 'models/../gemini-test', ''):
                with self.assertRaisesRegex(ValueError, 'model ID'):
                    desktop.command({**request, 'model': invalid})
            send.assert_not_called()
            desktop.command({**request, 'model': 'models/gemini-test-pro'})
            self.assertEqual(desktop.status()['geminiModel'], 'gemini-test-pro')
            self.assertTrue(send.call_args.args[0].full_url.endswith('/models/gemini-test-pro:generateContent'))
            self.assertEqual(send.call_args.args[0].get_header('X-goog-api-key'), 'paid.test')
            with patch.object(capture.urllib.request, 'urlopen', return_value=BytesIO(b'{}')):
                with self.assertRaisesRegex(RuntimeError, 'no usable translation'):
                    desktop.command({**request, 'key': 'wrong', 'model': 'gemini-test-flash'})
            self.assertEqual(desktop.status()['geminiModel'], 'gemini-test-pro')
            desktop.command({'operation': 'set_provider', 'provider': 'gemini', 'model': 'gemini-test-pro'})
            self.assertTrue(send.call_args.args[0].full_url.endswith('/models/gemini-3.5-flash-lite:generateContent'))
            self.assertEqual(send.call_args.args[0].get_header('X-goog-api-key'), 'free.test')
            desktop.command({'operation': 'set_provider', 'provider': 'gemini_paid'})
            self.assertEqual(send.call_args.args[0].get_header('X-goog-api-key'), 'paid.test')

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
        with self.assertRaisesRegex(ValueError, 'Invalid message size'):
            desktop.read_message(BytesIO(struct.pack('=I', 7_000_000)))
        stream = BytesIO()
        desktop.send_message(stream, {'operation': 'status'})
        stream.seek(0)
        self.assertEqual(desktop.read_message(stream), {'operation': 'status'})


if __name__ == '__main__':
    unittest.main()
