import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

if sys.platform == 'win32':
    import capture as c
else:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'upgrade'))
    spec = importlib.util.spec_from_file_location('capture_v2', Path(__file__).resolve().parents[1] / 'upgrade/capture.py')
    c = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(c)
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
    pending.mkdir()
    path = pending / 'row.json'
    path.write_text(json.dumps({**{key: 'Text' for key in c.FIELDS}, 'source': {'playback_seconds': 125}}))
    return path


class Pipeline(unittest.TestCase):
    @unittest.skipIf(sys.platform == 'win32', 'The historical KDE client uses POSIX flock.')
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
            self.assertEqual(json.loads(request.data)['source'], source)
            return Response(SAVED)

        with tempfile.TemporaryDirectory() as directory, patch.object(c, 'ROOT', Path(directory)), \
                patch.object(c, 'load_config', return_value=CONFIG), patch.object(c, 'capture_source', snapshot), \
                patch.object(c, 'notify'), patch.object(c.shutil, 'which', return_value=sys.executable), \
                patch.object(c.subprocess, 'run', side_effect=execute), \
                patch.object(c.urllib.request, 'urlopen', side_effect=upload):
            c.run(SimpleNamespace(retry=False, image=None, crop_top=0))
            self.assertEqual(events, ['source', 'screenshot', 'translation', 'check receiver', 'upload'])
            self.assertEqual(list((Path(directory) / 'pending').glob('*.json')), [])

    def test_old_receiver_cannot_mutate_document(self):
        for status in ({'ok': False, 'error': 'POST only'}, {'ok': True, 'schema_version': 2},
                       {**HEALTH, 'layout_version': 1}, {**HEALTH, 'layout_version': 4}, {**HEALTH, 'layout_version': 5},
                       {**HEALTH, 'layout_version': True}, {**HEALTH, 'service': 'different-app'}):
            with self.subTest(status=status), tempfile.TemporaryDirectory() as directory, patch.object(c, 'ROOT', Path(directory)):
                path = queued_row(directory)
                original = path.read_bytes()
                with patch.object(c.urllib.request, 'urlopen', return_value=Response(status)) as network:
                    with self.assertRaisesRegex(RuntimeError, 'layout update is not deployed'):
                        c.upload_pending(CONFIG)
                self.assertEqual([call.args[0].get_method() for call in network.call_args_list], ['GET'],
                                 'An incompatible receiver must never receive a POST')
                self.assertEqual(path.read_bytes(), original)

    def test_network_failure_keeps_pending_and_sends_no_post(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(c, 'ROOT', Path(directory)):
            path = queued_row(directory)
            with patch.object(c.urllib.request, 'urlopen', side_effect=OSError('offline')) as network:
                with self.assertRaises(OSError):
                    c.upload_pending(CONFIG)
            self.assertEqual(network.call_args.args[0].get_method(), 'GET')
            self.assertTrue(path.exists())

    def test_post_must_confirm_layout_before_dequeue(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(c, 'ROOT', Path(directory)):
            path = queued_row(directory)
            with patch.object(c.urllib.request, 'urlopen', side_effect=[Response(HEALTH), Response({'ok': True, 'schema_version': 2})]):
                with self.assertRaisesRegex(RuntimeError, 'did not confirm the requested layout'):
                    c.upload_pending(CONFIG)
            self.assertTrue(path.exists())

    def test_compatible_receiver_uploads_and_clears_queue(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(c, 'ROOT', Path(directory)):
            path = queued_row(directory)
            with patch.object(c.urllib.request, 'urlopen', side_effect=[Response(HEALTH), Response(SAVED)]) as network:
                self.assertEqual(c.upload_pending(CONFIG), 1)
            self.assertEqual([call.args[0].get_method() for call in network.call_args_list], ['GET', 'POST'])
            self.assertFalse(path.exists())

    def test_empty_queue_needs_no_network(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(c, 'ROOT', Path(directory)), \
                patch.object(c.urllib.request, 'urlopen') as network:
            self.assertEqual(c.upload_pending(CONFIG), 0)
            network.assert_not_called()


if __name__ == '__main__':
    unittest.main()
