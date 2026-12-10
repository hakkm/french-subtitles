"""Chrome native messaging entry point for French Scene Capture."""
import json
import os
import re
import secrets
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


def saved_docs(config):
    raw = config.get('docs')
    docs = [item for item in raw if isinstance(item, dict) and item.get('id') and item.get('web_app_url') and item.get('write_token')] if isinstance(raw, list) else []
    if not docs and config.get('web_app_url') and config.get('write_token'):
        langs = languages.normalize_languages(config.get('languages'))
        docs = [{
            'id': 'default',
            'name': languages.language_spec(langs)['doc_title'],
            'web_app_url': config['web_app_url'],
            'write_token': config['write_token'],
            'document_id': config.get('document_id', ''),
            'languages': langs,
        }]
    active = next((item for item in docs if item['id'] == config.get('active_doc_id')), docs[0] if docs else None)
    return docs, active


def public_docs(docs):
    result = []
    for item in docs:
        doc_id = item.get('document_id', '')
        result.append({
            'id': item['id'],
            'name': item.get('name') or languages.language_spec(item.get('languages'))['doc_title'],
            'documentId': doc_id,
            'document': f'https://docs.google.com/document/d/{doc_id}/edit' if re.fullmatch(r'[\w-]+', doc_id) else '',
            'languages': languages.normalize_languages(item.get('languages')),
        })
    return result


def same_languages(a, b):
    return languages.normalize_languages(a) == languages.normalize_languages(b)


def saved_configs(config, docs, active_doc):
    doc_ids = {item['id'] for item in docs}
    raw = config.get('configs')
    configs = []
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, dict) and item.get('id'):
                doc_id = item.get('docId', '')
                configs.append({
                    'id': item['id'],
                    'languages': languages.normalize_languages(item.get('languages')),
                    'docId': doc_id if doc_id in doc_ids else '',
                })
    if not configs:
        initial_langs = languages.normalize_languages(config.get('languages'))
        configs = [{'id': 'default', 'languages': initial_langs, 'docId': active_doc['id'] if active_doc else ''}]
        for doc in docs:
            if (not active_doc or doc['id'] != active_doc['id']) and not any(same_languages(c['languages'], doc.get('languages')) for c in configs):
                configs.append({'id': f"cfg-{doc['id']}", 'languages': languages.normalize_languages(doc.get('languages')), 'docId': doc['id']})
    active_config = next((item for item in configs if item['id'] == config.get('active_config_id')), configs[0])
    return configs, active_config


def persist_active(docs, configs, active_config):
    active_doc = next((item for item in docs if item['id'] == active_config.get('docId')), None)
    updates = {
        'docs': docs,
        'configs': configs,
        'active_config_id': active_config['id'],
        'languages': languages.normalize_languages(active_config['languages']),
        'active_doc_id': active_doc['id'] if active_doc else '',
        'web_app_url': active_doc['web_app_url'] if active_doc else '',
        'write_token': active_doc['write_token'] if active_doc else '',
        'document_id': active_doc.get('document_id', '') if active_doc else '',
    }
    save_settings(updates)
    return active_doc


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
    docs, active_doc = saved_docs(config)
    configs, active_config = saved_configs(config, docs, active_doc)
    active_doc = next((item for item in docs if item['id'] == active_config.get('docId')), active_doc)
    script = setup.get('script_id', '')
    doc = setup.get('document_id') or (active_doc.get('document_id', '') if active_doc else config.get('document_id', ''))
    try:
        google_setup_available = google_setup.oauth_client() is not None
        google_setup_error = ''
    except (RuntimeError, OSError) as exc:
        google_setup_available = False
        google_setup_error = str(exc) if isinstance(exc, RuntimeError) else 'The Google OAuth client file could not be read.'
    return {'provider': config.get('provider', 'codex'), 'geminiConnected': bool(config.get('gemini_key')),
            'googleConnected': bool(active_doc), 'googleSetupAvailable': google_setup_available,
            'googleSetupError': google_setup_error, 'googleSetupStarted': bool(setup),
            'docs': public_docs(docs), 'activeDocId': active_doc['id'] if active_doc else '',
            'configs': configs, 'activeConfigId': active_config['id'],
            'languages': languages.normalize_languages(active_config['languages']),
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
    if operation == 'save_config':
        saved = capture.saved_settings()
        docs, active_doc = saved_docs(saved)
        configs, _ = saved_configs(saved, docs, active_doc)
        next_languages = languages.normalize_languages(request.get('languages'))
        doc_ids = {item['id'] for item in docs}
        valid_doc_id = request.get('docId') if isinstance(request.get('docId'), str) and request.get('docId') in doc_ids else ''
        target = next((item for item in configs if item['id'] == request.get('configId')), None) if request.get('configId') else None
        if target:
            target['languages'] = next_languages
            if 'docId' in request:
                target['docId'] = valid_doc_id
        else:
            target = {'id': secrets.token_hex(8), 'languages': next_languages, 'docId': valid_doc_id}
            configs.append(target)
        persist_active(docs, configs, target)
        return {'config': target, 'configs': configs, 'activeConfigId': target['id'],
                'languages': next_languages, 'activeDocId': target['docId']}
    if operation == 'select_config':
        saved = capture.saved_settings()
        docs, active_doc = saved_docs(saved)
        configs, _ = saved_configs(saved, docs, active_doc)
        target = next((item for item in configs if item['id'] == request.get('configId')), None)
        if not target:
            raise ValueError('Selected configuration was not found.')
        doc = persist_active(docs, configs, target)
        capture.atomic_write(capture.ROOT / '.retry-upload', '')
        return {'activeConfigId': target['id'], 'activeDocId': doc['id'] if doc else '', 'languages': target['languages']}
    if operation == 'set_config_doc':
        saved = capture.saved_settings()
        docs, active_doc = saved_docs(saved)
        configs, active_config = saved_configs(saved, docs, active_doc)
        target = next((item for item in configs if item['id'] == request.get('configId')), None)
        if not target:
            raise ValueError('Selected configuration was not found.')
        doc_ids = {item['id'] for item in docs}
        target['docId'] = request.get('docId') if isinstance(request.get('docId'), str) and request.get('docId') in doc_ids else ''
        active = target if target['id'] == active_config['id'] else active_config
        doc = persist_active(docs, configs, active)
        capture.atomic_write(capture.ROOT / '.retry-upload', '')
        return {'configs': configs, 'activeConfigId': active['id'], 'activeDocId': doc['id'] if doc else ''}
    if operation == 'delete_config':
        saved = capture.saved_settings()
        docs, active_doc = saved_docs(saved)
        configs, active_config = saved_configs(saved, docs, active_doc)
        if len(configs) <= 1:
            raise ValueError('Keep at least one language configuration.')
        configs = [item for item in configs if item['id'] != request.get('configId')]
        next_active = next((item for item in configs if item['id'] == active_config['id']), configs[0])
        doc = persist_active(docs, configs, next_active)
        return {'configs': configs, 'activeConfigId': next_active['id'],
                'activeDocId': doc['id'] if doc else '', 'languages': next_active['languages']}
    if operation == 'set_languages':
        saved = capture.saved_settings()
        docs, active_doc = saved_docs(saved)
        configs, active_config = saved_configs(saved, docs, active_doc)
        next_languages = languages.normalize_languages(request.get('languages'))
        doc_ids = {item['id'] for item in docs}
        chosen_doc_id = request.get('docId') if isinstance(request.get('docId'), str) and request.get('docId') in doc_ids else ''
        if not chosen_doc_id:
            matching = next((item for item in docs if same_languages(item.get('languages'), next_languages)), None)
            chosen_doc_id = matching['id'] if matching else active_config.get('docId', '')
        active_config['languages'] = next_languages
        if chosen_doc_id:
            active_config['docId'] = chosen_doc_id
        doc = persist_active(docs, configs, active_config)
        return {'languages': next_languages, 'activeDocId': doc['id'] if doc else '', 'activeConfigId': active_config['id']}
    if operation == 'select_doc':
        saved = capture.saved_settings()
        docs, active_doc = saved_docs(saved)
        configs, active_config = saved_configs(saved, docs, active_doc)
        chosen = next((item for item in docs if item['id'] == request.get('docId')), None)
        if not chosen:
            raise ValueError('Selected Google Doc was not found.')
        target = next((item for item in configs if item.get('docId') == chosen['id']), active_config)
        target['docId'] = chosen['id']
        if request.get('syncLanguages') and chosen.get('languages'):
            target['languages'] = languages.normalize_languages(chosen['languages'])
        persist_active(docs, configs, target)
        capture.atomic_write(capture.ROOT / '.retry-upload', '')
        return {'activeDocId': chosen['id'], 'activeConfigId': target['id'], 'languages': target['languages']}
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
        doc = google_setup.provision(request.get('name', ''), request.get('languages'))
        capture.atomic_write(capture.ROOT / '.retry-upload', '')
        return {'documentId': doc}
    if operation == 'connect_google':
        endpoint, key = request.get('endpoint', ''), request.get('key', '')
        google_setup.validate_endpoint(endpoint, key)
        saved = capture.saved_settings()
        doc_languages = languages.normalize_languages(request.get('languages') or saved.get('languages'))
        spec = languages.language_spec(doc_languages)
        config = {'web_app_url': endpoint, 'write_token': key}
        tested = google_setup.receiver_check(config, min_layout=spec['min_layout_version'])
        docs, active_doc = saved_docs(saved)
        configs, _ = saved_configs(saved, docs, active_doc)
        name = (request.get('name', '').strip()[:120] if isinstance(request.get('name'), str) and request.get('name').strip() else '') or spec['doc_title']
        existing = next((item for item in docs if item['web_app_url'] == endpoint), None)
        entry = {
            'id': existing['id'] if existing else secrets.token_hex(8),
            'name': name,
            'web_app_url': endpoint,
            'write_token': key,
            'document_id': existing.get('document_id', '') if existing else '',
            'languages': doc_languages,
        }
        docs = [item for item in docs if item['web_app_url'] != endpoint] + [entry]
        target_config = next((item for item in configs if item['id'] == request.get('configId')), None) if request.get('configId') else \
            next((item for item in configs if same_languages(item['languages'], doc_languages)), None)
        if target_config:
            target_config['languages'] = doc_languages
            target_config['docId'] = entry['id']
        elif len(configs) == 1 and not configs[0].get('docId'):
            configs[0]['languages'] = doc_languages
            configs[0]['docId'] = entry['id']
            target_config = configs[0]
        else:
            target_config = {'id': secrets.token_hex(8), 'languages': doc_languages, 'docId': entry['id']}
            configs.append(target_config)
        persist_active(docs, configs, target_config)
        capture.atomic_write(capture.ROOT / '.retry-upload', '')
        return {'checked': tested, 'docId': entry['id'], 'configId': target_config['id']}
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
