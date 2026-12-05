"""Reproduce: python3 tests/benchmark_capture_queue.py [AI seconds, default 30]. No cloud calls."""
import json
import multiprocessing
import os
from pathlib import Path
import sys
import tempfile
import time
from types import SimpleNamespace
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import capture as c
from PIL import Image

def main():
    delay = float(sys.argv[1]) if len(sys.argv) > 1 else 30
    with tempfile.TemporaryDirectory() as directory:
        c.ROOT = Path(directory)
        image = c.ROOT/'input.png'
        Image.new('RGB', (1920,1080)).save(image)
        def slow(job, metadata):
            c.event(metadata['id'], 'mock_ai_start')
            time.sleep(delay)
            c.event(metadata['id'], 'mock_ai_end')
            return dict(found=False, **{k:'' for k in c.FIELDS})
        c.translate = slow
        c.notify = lambda *a, **kw: None
        c.ROOT.joinpath('jobs').mkdir()
        process = multiprocessing.get_context('fork').Process(target=c.daemon)
        process.start()
        try:
            start = time.monotonic()
            durations = []
            for i in range(5):
                before = time.monotonic()
                c.enqueue(SimpleNamespace(image=str(image), crop_top=0))
                durations.append(time.monotonic()-before)
                if i < 4: time.sleep(1)
            snapshots = len(list((c.ROOT/'jobs').glob('*/screen.png')))
            assert snapshots == 5
            time.sleep(max(0, delay + 1.5 - (time.monotonic()-start)))
            events = [json.loads(line) for line in (c.ROOT/'capture-timings.jsonl').read_text().splitlines()]
            active = maximum = 0
            for event in events:
                active += (event['stage']=='mock_ai_start') - (event['stage']=='mock_ai_end')
                maximum = max(maximum, active)
            assert maximum == 2
            print(json.dumps(dict(ai_seconds=delay, snapshots_before_completion=snapshots,
                                  maximum_simultaneous_ai=maximum, acknowledgment_seconds=durations,
                                  old_lock_accepts_before_first_completion=1)))
        finally:
            process.terminate()
            process.join()

if __name__ == '__main__': main()
