import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import capture as c

HEALTH = {'ok': True, 'service': 'french-text-capture', 'schema_version': 2, 'layout_version': 6}
SAVED = {'ok': True, 'schema_version': 2, 'layout_version': 6}
CONFIG = {'web_app_url': 'https://example.test', 'write_token': 'test'}


class Response:
    def __init__(self, payload):
        self.payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def read(self):
        return json.dumps(self.payload).encode()


def queued_row(directory):
    pending = Path(directory) / 'pending'
    pending.mkdir(exist_ok=True)
    path = pending / 'row.json'
    path.write_text(json.dumps({**{key: 'Text' for key in c.FIELDS}, 'source': {'playback_seconds': 125}}))
    return path


class Pipeline(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = patch.object(c, 'ROOT', Path(directory.name))
        root.start()
        self.addCleanup(root.stop)
        notify = patch.object(c, 'notify')
        notify.start()
        self.addCleanup(notify.stop)

    def test_records_source_before_screenshot_and_translation(self):
        from PIL import Image
        events = []
        source = {'title': 'Episode', 'page_url': 'https://example.com/episode', 'playback_seconds': 125}

        def snapshot():
            events.append('source')
            return source

        def execute(argv, **kwargs):
            if argv[0] == 'spectacle':
                events.append('screenshot')
                Image.new('RGB', (1280, 720)).save(argv[argv.index('--output') + 1])
            else:
                events.append('translation')
                result = Path(argv[argv.index('--output-last-message') + 1])
                result.write_text(json.dumps({'found': True, **{key: 'Text' for key in c.FIELDS}}))
            return subprocess.CompletedProcess(argv, 0, '', '')

        def upload(request, timeout):
            if request.get_method() == 'GET':
                events.append('check receiver')
                self.assertIsNone(request.data, 'The status check must send no captured content or token')
                return Response(HEALTH)
            events.append('upload')
            link = source['page_url'] + '?__vts_7c94e2b1_seek_seconds=125'
            self.assertEqual(json.loads(request.data)['source'], {**source, 'page_url': link, 'link': link})
            return Response(SAVED)

        with patch.object(c, 'capture_source', snapshot), \
                patch.object(c, 'codex_subscription', return_value=('codex', {})), \
                patch.object(c.subprocess, 'run', side_effect=execute), \
                patch.object(c.urllib.request, 'urlopen', side_effect=upload):
            job_id = c.enqueue(SimpleNamespace(image=None, crop_top=0))
            job = c.ROOT / 'jobs' / job_id
            c.process_one(job, json.loads((job / 'job.json').read_text()))
            self.assertEqual(c.upload_pending(CONFIG), 1)
            self.assertEqual(events, ['source', 'screenshot', 'translation', 'check receiver', 'upload'])
            self.assertEqual(list((c.ROOT / 'pending').glob('*.json')), [])

    def test_old_receiver_cannot_mutate_document(self):
        for status in ({'ok': False, 'error': 'POST only'}, {'ok': True, 'schema_version': 2},
                       {**HEALTH, 'layout_version': 1}, {**HEALTH, 'layout_version': 4}, {**HEALTH, 'layout_version': 5},
                       {**HEALTH, 'layout_version': True}, {**HEALTH, 'service': 'different-app'}):
            with self.subTest(status=status):
                path = queued_row(c.ROOT)
                original = path.read_bytes()
                with patch.object(c.urllib.request, 'urlopen', return_value=Response(status)) as network:
                    with self.assertRaisesRegex(RuntimeError, 'layout update is not deployed'):
                        c.upload_pending(CONFIG)
                self.assertEqual([call.args[0].get_method() for call in network.call_args_list], ['GET'],
                                 'An incompatible receiver must never receive a POST')
                self.assertEqual(path.read_bytes(), original)

    def test_network_failure_keeps_pending_and_sends_no_post(self):
        path = queued_row(c.ROOT)
        with patch.object(c.urllib.request, 'urlopen', side_effect=OSError('offline')) as network:
            with self.assertRaises(OSError):
                c.upload_pending(CONFIG)
        self.assertEqual(network.call_args.args[0].get_method(), 'GET')
        self.assertTrue(path.exists())

    def test_post_must_confirm_layout_before_dequeue(self):
        path = queued_row(c.ROOT)
        with patch.object(c.urllib.request, 'urlopen', side_effect=[Response(HEALTH), Response({'ok': True, 'schema_version': 2})]):
            with self.assertRaisesRegex(RuntimeError, 'did not confirm the requested layout'):
                c.upload_pending(CONFIG)
        self.assertTrue(path.exists())

    def test_compatible_receiver_uploads_and_clears_queue(self):
        path = queued_row(c.ROOT)
        with patch.object(c.urllib.request, 'urlopen', side_effect=[Response(HEALTH), Response(SAVED)]) as network:
            self.assertEqual(c.upload_pending(CONFIG), 1)
        self.assertEqual([call.args[0].get_method() for call in network.call_args_list], ['GET', 'POST'])
        self.assertFalse(path.exists())

    def test_shared_receiver_requires_strictest_layout_before_any_post(self):
        legacy = queued_row(c.ROOT)
        custom = legacy.with_name('second.json')
        custom.write_text(json.dumps({
            'languages': {'source': 'es', 'target1': 'en', 'target2': '', 'explanation': ''},
            'expression': 'Hola', 'details': ['Hello'],
        }))
        with patch.object(c.urllib.request, 'urlopen', return_value=Response(HEALTH)) as network:
            with self.assertRaisesRegex(RuntimeError, 'layout 7'):
                c.upload_pending(CONFIG)
        network.assert_called_once()
        self.assertEqual(network.call_args.args[0].get_method(), 'GET')
        self.assertTrue(legacy.exists() and custom.exists())

    def test_all_receivers_checked_before_first_post(self):
        other = {**CONFIG, 'id': 'second', 'web_app_url': 'https://other.test'}
        with patch.object(c, 'saved_settings', return_value={'docs': [other]}):
            first = queued_row(c.ROOT)
            second = first.with_name('second.json')
            second.write_text(json.dumps({**json.loads(first.read_text()), 'doc_id': other['id']}))
            replies = [Response(HEALTH), Response({**HEALTH, 'layout_version': 5})]
            with patch.object(c.urllib.request, 'urlopen', side_effect=replies) as network:
                with self.assertRaisesRegex(RuntimeError, 'layout update is not deployed'):
                    c.upload_pending(CONFIG)
            requests = [call.args[0] for call in network.call_args_list]
            self.assertEqual([req.full_url for req in requests], [CONFIG['web_app_url'], other['web_app_url']])
            self.assertTrue(all(req.get_method() == 'GET' and req.data is None for req in requests))
            self.assertTrue(first.exists() and second.exists())

    def test_queued_capture_uploads_timestamped_video_link(self):
        path = queued_row(c.ROOT)
        row = json.loads(path.read_text())
        row['source'] = {'page_url': 'https://example.com/episode?audio=fr%20CA&__vts_7c94e2b1_seek_seconds=9#player',
                         'playback_seconds': 125.25}
        path.write_text(json.dumps(row))

        with patch.object(c.urllib.request, 'urlopen', side_effect=[Response(HEALTH), Response(SAVED)]) as network:
            self.assertEqual(c.upload_pending(CONFIG), 1)

        request = network.call_args_list[1].args[0]
        source = json.loads(request.data)['source']
        link = 'https://example.com/episode?audio=fr%20CA&__vts_7c94e2b1_seek_seconds=125.25#player'
        self.assertEqual(source, {'page_url': link, 'link': link, 'playback_seconds': 125.25})
        self.assertFalse(path.exists())

    def test_empty_queue_needs_no_network(self):
        with patch.object(c.urllib.request, 'urlopen') as network:
            self.assertEqual(c.upload_pending(CONFIG), 0)
            network.assert_not_called()


if __name__ == '__main__':
    unittest.main()
