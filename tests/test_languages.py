"""Tests for multi-language generalization (X -> Y, X -> Y + Explanation, X -> Y + Z + Explanation)."""
import io
import json
import sys
import tempfile
from types import SimpleNamespace
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import capture
import desktop
import languages


class _FakeResponse:
    def __init__(self, body):
        self._body = json.dumps(body).encode('utf-8')

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class LanguageGeneralizationTests(unittest.TestCase):
    def test_language_specs_cover_1_2_and_3_detail_columns(self):
        legacy = languages.language_spec()
        self.assertTrue(legacy['is_legacy_french'])
        self.assertEqual(legacy['min_layout_version'], 6)
        self.assertEqual(legacy['ocr_lang'], 'fra')
        self.assertEqual(len(legacy['details']), 3)
        self.assertEqual(legacy['column_rtl'], [False, True, False, False])

        # English -> Arabic + English explanation (2 detail columns)
        en_ar_en = languages.language_spec({'source': 'en', 'target1': 'ar', 'target2': '', 'explanation': 'en'})
        self.assertFalse(en_ar_en['is_legacy_french'])
        self.assertEqual(en_ar_en['min_layout_version'], 7)
        self.assertEqual(en_ar_en['ocr_lang'], 'eng')
        self.assertEqual(en_ar_en['headers'], ['English expression', 'الترجمة العربية', 'Explanation in English'])
        self.assertEqual(en_ar_en['column_rtl'], [False, True, False])
        self.assertEqual(en_ar_en['doc_title'], 'English expressions (Arabic · English)')

        # Spanish -> English only (1 detail column, vision directly)
        es_en = languages.language_spec({'source': 'es', 'target1': 'en', 'target2': '', 'explanation': ''})
        self.assertEqual(es_en['ocr_lang'], '')
        self.assertEqual(es_en['headers'], ['Spanish expression', 'English translation'])
        self.assertEqual(es_en['column_rtl'], [False, False])
        self.assertEqual(es_en['doc_title'], 'Spanish expressions (English)')

        # Custom language + auto-detect + duplicate target2 deduplicated
        custom = languages.language_spec({'source': 'auto', 'target1': 'Swedish', 'target2': 'swedish', 'explanation': 'source'})
        self.assertEqual(custom['config']['target2'], '')
        self.assertEqual(custom['ocr_lang'], '')
        self.assertEqual(custom['headers'], ['Expression', 'Swedish translation', 'Explanation'])

    def test_desktop_set_languages_and_upload_layout_7(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with mock.patch.object(capture, 'ROOT', root), mock.patch.object(capture, 'notify'):
                reply = desktop.command({'operation': 'set_languages', 'languages': {
                    'source': 'en', 'target1': 'ar', 'target2': '', 'explanation': 'en',
                }})
                self.assertEqual(reply['languages'], {
                    'source': 'en', 'target1': 'ar', 'target2': '', 'explanation': 'en',
                })
                state = desktop.status()
                self.assertEqual(state['languages']['source'], 'en')
                self.assertEqual(state['languages']['target2'], '')

                # Enqueue and translate with Gemini mock
                desktop.save_settings({'provider': 'gemini', 'gemini_key': 'test-key',
                    'web_app_url': 'https://script.google.com/macros/s/test-deploy/exec',
                    'write_token': 'x' * 40})
                job_id = capture.enqueue(mock.MagicMock(image=None, crop_top=0),
                    {'text': 'Break a leg!'}, {'page_url': 'https://example.com/v', 'playback_seconds': 12})
                job = root / 'jobs' / job_id
                metadata = json.loads((job / 'job.json').read_text(encoding='utf-8'))

                gemini_reply = {'candidates': [{'content': {'parts': [{'text': json.dumps({
                    'found': True,
                    'expression': 'Break a leg!',
                    'target1': 'حظاً موفقاً!',
                    'explanation': 'An idiom meaning good luck before a performance.',
                })}]}}]}
                captured_requests = []

                def fake_urlopen(req, timeout=0):
                    captured_requests.append((req.get_method(), req.full_url,
                        json.loads(req.data.decode('utf-8')) if req.data else None))
                    if 'generativelanguage.googleapis.com' in req.full_url:
                        return _FakeResponse(gemini_reply)
                    if req.get_method() == 'GET':
                        return _FakeResponse({'ok': True, 'service': 'french-text-capture',
                            'schema_version': 2, 'layout_version': 7})
                    return _FakeResponse({'ok': True, 'duplicate': False, 'schema_version': 2, 'layout_version': 7})

                with mock.patch('urllib.request.urlopen', side_effect=fake_urlopen):
                    capture.process_one(job, metadata)
                    self.assertEqual(capture.upload_pending(capture.load_config()), 1)

                post = [body for method, url, body in captured_requests
                        if method == 'POST' and 'script.google.com' in url][0]
                self.assertEqual(post['expression'], 'Break a leg!')
                self.assertEqual(post['details'], ['حظاً موفقاً!', 'An idiom meaning good luck before a performance.'])
                self.assertEqual(post['headers'], ['English expression', 'الترجمة العربية', 'Explanation in English'])
                self.assertEqual(post['column_rtl'], [False, True, False])
                self.assertEqual(post['source_locale'], 'en')

    def test_custom_language_rejects_layout_6_receiver(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            pending = root / 'pending'
            pending.mkdir()
            (pending / ('a' * 32 + '.json')).write_text(json.dumps({
                'expression': 'Hola',
                'details': ['Hello'],
                'languages': {'source': 'es', 'target1': 'en', 'target2': '', 'explanation': ''},
                'source': {},
            }), encoding='utf-8')
            config = {'web_app_url': 'https://script.google.com/macros/s/test-deploy/exec', 'write_token': 'x' * 40}
            with mock.patch.object(capture, 'ROOT', root), mock.patch.object(capture, 'notify'):
                with mock.patch('urllib.request.urlopen', return_value=_FakeResponse({
                    'ok': True, 'service': 'french-text-capture', 'schema_version': 2, 'layout_version': 6
                })):
                    with self.assertRaisesRegex(RuntimeError, r'layout 7\+'):
                        capture.upload_pending(config)
                self.assertTrue((pending / ('a' * 32 + '.json')).exists())

    def test_multiple_connected_docs_and_switching(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            en_langs = {'source': 'en', 'target1': 'ar', 'target2': '', 'explanation': 'en'}
            es_langs = {'source': 'es', 'target1': 'en', 'target2': '', 'explanation': ''}

            def fake_urlopen(req, timeout=0):
                if req.get_method() == 'GET':
                    return _FakeResponse({'ok': True, 'service': 'french-text-capture',
                        'schema_version': 2, 'layout_version': 7, 'connection_check': True})
                return _FakeResponse({'ok': True, 'schema_version': 2, 'layout_version': 7})

            with mock.patch.object(capture, 'ROOT', root), mock.patch.object(capture, 'notify'), \
                    mock.patch('urllib.request.urlopen', side_effect=fake_urlopen):
                r1 = desktop.command({'operation': 'connect_google',
                    'endpoint': 'https://script.google.com/macros/s/doc-en/exec',
                    'key': 'a' * 40, 'name': 'My English Doc', 'languages': en_langs})
                r2 = desktop.command({'operation': 'connect_google',
                    'endpoint': 'https://script.google.com/macros/s/doc-es/exec',
                    'key': 'b' * 40, 'languages': es_langs})
                state = desktop.status()
                self.assertEqual(len(state['docs']), 2)
                self.assertEqual(state['activeDocId'], r2['docId'])
                self.assertEqual({d['name'] for d in state['docs']}, {'My English Doc', 'Spanish expressions (English)'})

                # Switch back to English Doc and sync languages
                switched = desktop.command({'operation': 'select_doc', 'docId': r1['docId'], 'syncLanguages': True})
                self.assertEqual(switched['activeDocId'], r1['docId'])
                self.assertEqual(switched['languages'], en_langs)
                self.assertEqual(capture.saved_settings()['web_app_url'], 'https://script.google.com/macros/s/doc-en/exec')

    def test_auto_document_selection_and_needs_doc_queue(self):
        self.assertEqual(languages.normalize_detected_language('de-DE'), 'de')
        self.assertEqual(languages.normalize_detected_language('German'), 'de')
        self.assertEqual(languages.normalize_detected_language('spa'), 'es')
        self.assertEqual(languages.normalize_detected_language('unknown'), '')

        en_langs = {'source': 'en', 'target1': 'ar', 'target2': '', 'explanation': 'en'}
        es_langs = {'source': 'es', 'target1': 'en', 'target2': '', 'explanation': ''}
        de_langs = {'source': 'de', 'target1': 'en', 'target2': '', 'explanation': ''}
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            posted = []

            def fake_urlopen(req, timeout=0):
                if req.get_method() == 'GET':
                    return _FakeResponse({'ok': True, 'service': 'french-text-capture',
                        'schema_version': 2, 'layout_version': 7, 'connection_check': True})
                body = json.loads(req.data.decode('utf-8'))
                if not body.get('check_connection'):
                    posted.append((req.full_url, body))
                return _FakeResponse({'ok': True, 'duplicate': False, 'schema_version': 2, 'layout_version': 7})

            def fake_gemini(config, prompt, image, schema=None):
                if 'Guten Tag' in prompt:
                    if 'explanation' in schema['properties']:
                        return {'found': True, 'detected_language': 'de', 'expression': 'Guten Tag',
                                'target1': 'صباح الخير', 'explanation': 'German greeting.'}
                    return {'found': True, 'detected_language': 'de', 'expression': 'Guten Tag',
                            'target1': 'Good day'}
                if 'Hola' in prompt:
                    if 'explanation' in schema['properties']:
                        return {'found': True, 'detected_language': 'es', 'expression': 'Hola',
                                'target1': 'مرحباً', 'explanation': 'Spanish greeting.'}
                    return {'found': True, 'detected_language': 'es', 'expression': 'Hola', 'target1': 'Hello'}
                return {'found': True, 'detected_language': 'it', 'expression': 'Ciao',
                        'target1': 'مرحباً', 'explanation': 'Italian greeting.'}

            with mock.patch.object(capture, 'ROOT', root), mock.patch.object(capture, 'notify'), \
                    mock.patch.object(capture, 'kick'), \
                    mock.patch.object(capture, 'gemini_translate', side_effect=fake_gemini), \
                    mock.patch('urllib.request.urlopen', side_effect=fake_urlopen):
                desktop.save_settings({'provider': 'gemini', 'gemini_key': 'k' * 20})
                r_en = desktop.command({'operation': 'connect_google',
                    'endpoint': 'https://script.google.com/macros/s/doc-en/exec',
                    'key': 'a' * 40, 'name': 'English Doc', 'languages': en_langs})
                desktop.command({'operation': 'connect_google',
                    'endpoint': 'https://script.google.com/macros/s/doc-es/exec',
                    'key': 'b' * 40, 'name': 'Spanish Doc', 'languages': es_langs})
                # Active workspace is English.
                desktop.command({'operation': 'select_doc', 'docId': r_en['docId'], 'syncLanguages': True})

                # 1. Spanish subtitle auto-routes to Spanish Doc (re-translating to 1-col schema).
                es_id = capture.enqueue(SimpleNamespace(image=None, crop_top=0), {'text': 'Hola'}, {})
                es_meta = json.loads((root / 'jobs' / es_id / 'job.json').read_text(encoding='utf-8'))
                capture.process_one(root / 'jobs' / es_id, es_meta)
                self.assertEqual(capture.upload_pending(capture.load_config()), 1)
                self.assertEqual(posted[-1][0], 'https://script.google.com/macros/s/doc-es/exec')
                self.assertEqual(posted[-1][1]['details'], ['Hello'])

                # 2. German subtitle has no workspace -> held in waiting/ (needs_doc).
                de_id = capture.enqueue(SimpleNamespace(image=None, crop_top=0), {'text': 'Guten Tag'}, {})
                de_meta = json.loads((root / 'jobs' / de_id / 'job.json').read_text(encoding='utf-8'))
                capture.process_one(root / 'jobs' / de_id, de_meta)
                st = desktop.status()
                self.assertEqual(st['queue']['needs_doc'], 1)
                self.assertEqual(st['waitingByLanguage'][0]['language'], 'de')
                self.assertEqual(st['waitingByLanguage'][0]['samples'], ['Guten Tag'])

                # 3. Connecting a German Doc auto-promotes the waiting German capture!
                desktop.command({'operation': 'connect_google',
                    'endpoint': 'https://script.google.com/macros/s/doc-de/exec',
                    'key': 'c' * 40, 'name': 'German Doc', 'languages': de_langs})
                self.assertEqual(desktop.status()['queue']['needs_doc'], 0)
                # It needed re-translation (from 2-col English target to 1-col German target), so process the re-queued job:
                re_meta = json.loads((root / 'jobs' / de_id / 'job.json').read_text(encoding='utf-8'))
                capture.process_one(root / 'jobs' / de_id, re_meta)
                self.assertEqual(capture.upload_pending(capture.load_config()), 1)
                self.assertEqual(posted[-1][0], 'https://script.google.com/macros/s/doc-de/exec')
                self.assertEqual(posted[-1][1]['details'], ['Good day'])

                # 4. Italian subtitle held -> assign_waiting sends to English Doc; another discarded.
                it_id = capture.enqueue(SimpleNamespace(image=None, crop_top=0), {'text': 'Ciao'}, {})
                it_meta = json.loads((root / 'jobs' / it_id / 'job.json').read_text(encoding='utf-8'))
                capture.process_one(root / 'jobs' / it_id, it_meta)
                self.assertEqual(desktop.status()['queue']['needs_doc'], 1)
                assigned = desktop.command({'operation': 'assign_waiting', 'language': 'it', 'docId': r_en['docId']})
                self.assertEqual(assigned['assigned'], 1)
                self.assertEqual(desktop.status()['queue']['needs_doc'], 0)

                it_id2 = capture.enqueue(SimpleNamespace(image=None, crop_top=0), {'text': 'Ciao'}, {})
                it_meta2 = json.loads((root / 'jobs' / it_id2 / 'job.json').read_text(encoding='utf-8'))
                capture.process_one(root / 'jobs' / it_id2, it_meta2)
                discarded = desktop.command({'operation': 'discard_waiting', 'language': 'it'})
                self.assertEqual(discarded['discarded'], 1)
                self.assertEqual(desktop.status()['queue']['needs_doc'], 0)


if __name__ == '__main__':
    unittest.main()
