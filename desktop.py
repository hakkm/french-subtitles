"""Chrome native messaging entry point for French Scene Capture."""
import json
import os
import re
import struct
import subprocess
import sys
from types import SimpleNamespace

import capture
import google_setup
import languages
import native_install


def read_message(stream):
    header = stream.read(4)
    if not header:
        return None
    if len(header) != 4:
        raise ValueError('Invalid message header.')
    size = struct.unpack('=I', header)[0]
    if not 0 < size <= 6_000_000:
        raise ValueError('Invalid message size.')
    data = stream.read(size)
    if len(data) != size:
        raise ValueError('Incomplete message.')
    request = json.loads(data)
    if not isinstance(request, dict):
        raise ValueError('Invalid message.')
    return request


def send_message(stream, payload):
    data = json.dumps(payload).encode('utf-8')
    stream.write(struct.pack('=I', len(data)))
    stream.write(data)
    stream.flush()


def save_settings(values):
    with capture.locked('.settings.lock'):
        capture.atomic_write(capture.ROOT / 'config.json',
            json.dumps({**capture.saved_settings(), **values}))


def status():
    config = capture.saved_settings()
    counts = {'queued': 0, 'processing': 0, 'failed': 0, 'pending': 0}
    for file in (capture.ROOT / 'jobs').glob('*/job.json'):
        try:
            state = json.loads(file.read_text(encoding='utf-8'))['state']
            if state in counts:
                counts[state] += 1
        except FileNotFoundError:
            pass
    counts['pending'] = sum(1 for _ in (capture.ROOT / 'pending').glob('*.json'))
    latest = None
    path = capture.ROOT / 'capture-timings.jsonl'
    if path.exists():
        with capture.locked('.log.lock'), path.open('rb') as stream:
            stream.seek(max(path.stat().st_size - 16384, 0))
            for line in stream:
                try:
                    event = json.loads(line)
                except ValueError:
                    continue
                if event.get('outcome') in ('saved', 'no_text', 'retained_for_retry'):
                    latest = {key: event[key] for key in ('job', 'outcome')}
    draft = capture.ROOT / 'google-setup.json'
    problem = capture.ROOT / 'upload-status.json'
    try:
        setup = json.loads(draft.read_text(encoding='utf-8'))
    except FileNotFoundError:
        setup = {}
    try:
        upload = json.loads(problem.read_text(encoding='utf-8'))
    except FileNotFoundError:
        upload = None
    script = setup.get('script_id', '')
    doc = config.get('document_id') or setup.get('document_id', '')
    try:
        google_setup_available = google_setup.oauth_client() is not None
        google_setup_error = ''
    except (RuntimeError, OSError) as exc:
        google_setup_available = False
        google_setup_error = str(exc) if isinstance(exc, RuntimeError) else 'The Google OAuth client file could not be read.'
    return {'provider': config.get('provider', 'codex'), 'geminiConnected': bool(config.get('gemini_key')),
            'googleConnected': bool(config.get('web_app_url')), 'googleSetupAvailable': google_setup_available,
            'googleSetupError': google_setup_error,
            'languages': languages.normalize_languages(config.get('languages')),
            'document': f'https://docs.google.com/document/d/{doc}/edit' if re.fullmatch(r'[\w-]+', doc) else '',
            'script': f'https://script.google.com/home/projects/{script}/edit' if re.fullmatch(r'[\w-]+', script) else '',
            'queue': counts, 'latest': latest, 'upload': upload}


def command(request):
    operation = request.get('operation')
    if operation == 'status':
        state = status()
        if state['queue']['pending'] or state['queue']['queued'] or state['queue']['processing']:
            capture.kick()
        return state
    if operation == 'set_languages':
        next_languages = languages.normalize_languages(request.get('languages'))
        save_settings({'languages': next_languages})
        return {'languages': next_languages}
    if operation == 'capture':
        browser_input = request.get('input')
        if not isinstance(browser_input, dict):
            raise ValueError('Capture is missing its subtitle or frame.')
        job = capture.enqueue(SimpleNamespace(image=None, crop_top=0), browser_input, request.get('source'))
        capture.kick()
        return {'id': job}
    if operation == 'set_provider':
        provider = request.get('provider')
        if provider == 'codex':
            check = subprocess.run([capture.codex_program(), 'login', 'status'],
                capture_output=True, timeout=10)
            if check.returncode:
                raise RuntimeError('Run codex login on this computer first.')
            save_settings({'provider': 'codex'})
            return {}
        if provider == 'gemini':
            saved = capture.saved_settings()
            key = request.get('key') or saved.get('gemini_key')
            if not isinstance(key, str) or not re.fullmatch(r'[!-~]+', key):
                raise ValueError('Paste the Gemini API key from Google AI Studio as a single line without spaces.')
            # Test the key without sending a user capture.
            tspec = languages.build_translation_spec(saved.get('languages'))
            row = capture.gemini_translate({'gemini_key': key}, tspec['text_prompt'](tspec['spec']['sample_text']), None, schema=tspec['schema'])
            if row.get('found') is not True or any(not row.get(field) for field in tspec['fields']):
                raise RuntimeError('Gemini did not return the expected translation fields.')
            save_settings({'provider': 'gemini', 'gemini_key': key})
            return {}
        raise ValueError('Choose Codex or Gemini.')
    if operation == 'provision_google':
        doc = google_setup.provision()
        capture.atomic_write(capture.ROOT / '.retry-upload', '')
        return {'documentId': doc}
    if operation == 'connect_google':
        endpoint, key = request.get('endpoint', ''), request.get('key', '')
        google_setup.validate_endpoint(endpoint, key)
        config = {'web_app_url': endpoint, 'write_token': key}
        spec = languages.language_spec(capture.saved_settings().get('languages'))
        tested = google_setup.receiver_check(config, min_layout=spec['min_layout_version'])
        save_settings({**config, 'document_id': ''})
        capture.atomic_write(capture.ROOT / '.retry-upload', '')
        return {'checked': tested}
    if operation == 'retry':
        capture.run(SimpleNamespace(retry=True))
        return {}
    raise ValueError('Unknown native messaging operation.')


def main():
    if '--install' in sys.argv[1:]:
        native_install.main(sys.argv[2:])
        return
    if '--process-queue' in sys.argv[1:]:
        capture.main()
        return
    os.umask(0o077)
    capture.ROOT.mkdir(parents=True, mode=0o700, exist_ok=True)
    if os.name == 'nt':
        import msvcrt
        msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
        msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)
    with os.fdopen(os.dup(sys.stdout.fileno()), 'wb') as output:
        # Opening the OAuth browser can launch a process that writes to stdout.
        os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
        sys.stdout = sys.stderr
        try:
            request = read_message(sys.stdin.buffer)
            if request is not None:
                send_message(output, {'ok': True, **command(request)})
        except (ValueError, RuntimeError) as exc:
            send_message(output, {'ok': False, 'error': str(exc)})
        except BlockingIOError:
            send_message(output, {'ok': False, 'error': 'Google setup is already running.'})
        except (OSError, subprocess.SubprocessError):
            send_message(output, {'ok': False, 'error': 'The desktop app could not finish the request. Try again.'})


if __name__ == '__main__':
    main()
