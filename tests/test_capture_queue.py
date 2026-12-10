"""Local CAP-001 proof; never contacts AI or Google."""
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
spec = importlib.util.spec_from_file_location('installed_capture', ROOT / 'capture.py')
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)

class QueueTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.root_patch = patch.object(c, 'ROOT', self.root)
        self.root_patch.start()
        self.notify = patch.object(c, 'notify').start()
        from PIL import Image
        self.image = self.root / 'input.png'
        Image.new('RGB', (40, 40)).save(self.image)
        self.args = SimpleNamespace(image=str(self.image), crop_top=0, retry=False)

    def tearDown(self):
        patch.stopall()
        self.tmp.cleanup()

    def enqueue(self):
        job_id = c.enqueue(self.args)
        job = self.root / 'jobs' / job_id
        return job, json.loads((job / 'job.json').read_text())

    def test_five_snapshots_before_slow_ai_finishes(self):
        release = threading.Event()
        active = threading.Event()
        def slow(*_):
            active.set()
            release.wait(8)
            return dict(found=False, **{k:'' for k in c.FIELDS})
        first = self.enqueue()
        with patch.object(c, 'translate', side_effect=slow):
            thread = threading.Thread(target=c.process_one, args=first)
            thread.start()
            self.assertTrue(active.wait(1))
            jobs = [self.enqueue() for _ in range(4)]
            self.image.unlink()
            self.assertEqual(len(list((self.root / 'jobs').glob('*/screen.png'))), 5)
            self.assertTrue(thread.is_alive())
            self.assertEqual(len({m['id'] for _,m in [first]+jobs}), 5)
            for job,_ in jobs:
                if os.name != 'nt':
                    self.assertEqual(job.stat().st_mode & 0o777, 0o700)
                    self.assertEqual((job/'screen.png').stat().st_mode & 0o777, 0o600)
            release.set()
            thread.join()

    def test_failed_translation_and_retry_preserve_snapshot(self):
        job, metadata = self.enqueue()
        with patch.object(c, 'translate', side_effect=TimeoutError):
            c.process_one(job, metadata)
        self.assertEqual(json.loads((job/'job.json').read_text())['state'], 'failed')
        with patch.object(c, 'kick'):
            c.run(SimpleNamespace(retry=True))
        restored = json.loads((job/'job.json').read_text())
        self.assertEqual(restored['state'], 'queued')
        self.assertEqual(restored['captured_at'], metadata['captured_at'])
        self.assertTrue((job/'screen.png').exists())

    def test_committed_translation_recovers_without_ai(self):
        job, metadata = self.enqueue()
        row = dict(found=True, **{k:'Écrit\npassage' for k in c.FIELDS}, source=metadata['source'], captured_at=metadata['captured_at'])
        c.atomic_write(job/'translated.json', json.dumps(row))
        with patch.object(c, 'translate') as ai:
            c.process_one(job, metadata)
        ai.assert_not_called()
        self.assertFalse(job.exists())
        self.assertEqual(json.loads((self.root/'pending'/(metadata['id']+'.json')).read_text(encoding='utf-8')), row)

    def test_translation_schema_and_full_scene_prompt(self):
        for payload in ({'found': True}, {'found': True, **{k:'' for k in c.FIELDS}},
                        'invalid JSON', {'found': False, **{k:'' for k in c.FIELDS}},
                        {'found': True, **{k:'Été.\nDeuxième passage.' for k in c.FIELDS}}):
            job, metadata = self.enqueue()
            def execute(command, **kwargs):
                result = job/'result.json'
                result.write_text(payload if isinstance(payload,str) else json.dumps(payload), encoding='utf-8')
                self.assertIn('anywhere', kwargs['input'].decode())
                return SimpleNamespace(returncode=0)
            with patch.object(c, 'codex_program', return_value='codex'), patch.object(c.subprocess, 'run', side_effect=execute):
                if isinstance(payload,str) or 'arabic' not in payload or (payload['found'] and not payload['arabic']):
                    with self.assertRaises((RuntimeError, json.JSONDecodeError)):
                        c.translate(job, metadata)
                else:
                    self.assertEqual(c.translate(job, metadata), payload)

    def test_upload_ownership_exclusive(self):
        active = 0
        maximum = 0
        def upload(_):
            nonlocal active, maximum
            active += 1
            maximum = max(maximum, active)
            time.sleep(.03)
            active -= 1
        with patch.object(c, '_upload_pending', side_effect=upload):
            threads = [threading.Thread(target=c.upload_pending,args=({},)) for _ in range(3)]
            for t in threads: t.start()
            for t in threads: t.join()
        self.assertEqual(maximum, 1)

    def test_queued_capture_uploads_timestamped_video_link(self):
        from test_source_pipeline import CONFIG, HEALTH, SAVED, Response, queued_row

        path = queued_row(self.root)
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

    def test_installed_receiver_guards(self):
        # Reuse existing receiver fixtures against installed code, not upgrade copy.
        import test_source_pipeline as old
        with patch.object(old, 'c', c):
            for name in ('test_old_receiver_cannot_mutate_document',
                         'test_network_failure_keeps_pending_and_sends_no_post',
                         'test_post_must_confirm_layout_before_dequeue',
                         'test_compatible_receiver_uploads_and_clears_queue',
                         'test_empty_queue_needs_no_network'):
                old.Pipeline(name).debug()

if __name__ == '__main__':
    unittest.main()
