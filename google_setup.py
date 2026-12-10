"""Provision a user-owned Google Doc and Apps Script receiver."""
import base64
import hashlib
import http.server
import json
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser

import capture
import languages

SCOPES = (
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/script.projects',
    'https://www.googleapis.com/auth/script.deployments',
)
DOCS = 'https://docs.googleapis.com/v1/documents'
SCRIPT = 'https://script.googleapis.com/v1/projects'


def oauth_client():
    for directory in (capture.data_directory(), capture.PROJECT):
        path = directory / 'google-oauth.json'
        try:
            settings = json.loads(path.read_text(encoding='utf-8'))
        except FileNotFoundError:
            continue
        except ValueError as exc:
            raise RuntimeError('Use the original Google Cloud Desktop app client JSON download.') from exc
        client = settings.get('installed') if isinstance(settings, dict) else None
        if isinstance(client, dict):
            client_id = client.get('client_id')
            client_secret = client.get('client_secret')
            if (isinstance(client_id, str) and client_id.endswith('.apps.googleusercontent.com')
                    and isinstance(client_secret, str) and client_secret):
                return client
        raise RuntimeError('Google OAuth setup requires a Google Cloud Desktop app client.')
    return None


def authorize(client):
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
    response = {}

    class Callback(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            url = urllib.parse.urlsplit(self.path)
            params = urllib.parse.parse_qs(url.query)
            if url.path != '/callback' or params.get('state') != [state]:
                self.send_error(400, 'Invalid sign-in response')
                return
            response.update(params)
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
            self.end_headers()
            self.wfile.write(b'Return to the French Scene Capture extension to finish setup.')

        def log_message(self, *_):
            pass

    with http.server.HTTPServer(('127.0.0.1', 0), Callback) as server:
        server.timeout = 0.5
        redirect = f'http://127.0.0.1:{server.server_port}/callback'
        params = {'client_id': client['client_id'], 'redirect_uri': redirect, 'response_type': 'code',
                  'scope': ' '.join(SCOPES), 'state': state, 'code_challenge': challenge,
                  'code_challenge_method': 'S256', 'prompt': 'select_account'}
        url = 'https://accounts.google.com/o/oauth2/v2/auth?' + urllib.parse.urlencode(params)
        if not webbrowser.open(url):
            raise RuntimeError('Could not open a browser for Google sign-in.')
        deadline = time.monotonic() + 180
        while not response and time.monotonic() < deadline:
            server.handle_request()
    if not response.get('code'):
        raise RuntimeError('Google sign-in was cancelled, denied, or timed out.')
    request = urllib.request.Request('https://oauth2.googleapis.com/token', method='POST',
        data=urllib.parse.urlencode({'code': response['code'][0], 'client_id': client['client_id'],
            'client_secret': client['client_secret'], 'code_verifier': verifier, 'redirect_uri': redirect,
            'grant_type': 'authorization_code'}).encode(),
        headers={'Content-Type': 'application/x-www-form-urlencoded'})
    with urllib.request.urlopen(request, timeout=30) as result:
        token = json.load(result)
    if not set(SCOPES).issubset(token.get('scope', '').split()):
        raise RuntimeError('Approve all Google setup permissions to create the Doc and script.')
    return token['access_token']


def google_request(token, method, url, payload=None):
    request = urllib.request.Request(url, method=method,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(request, timeout=45) as result:
            return json.load(result)
    except urllib.error.HTTPError as exc:
        if exc.code == 403 and url.startswith(SCRIPT):
            raise RuntimeError('Google denied Apps Script API access. Enable it at script.google.com/home/usersettings, '
                               'check your account permissions, and try again.') from exc
        raise RuntimeError(f'Google rejected the setup request (HTTP {exc.code}).') from exc


def receiver_check(config, min_layout=None):
    required_layout = capture.MIN_LAYOUT_VERSION if min_layout is None else min_layout
    status = capture.require_current_receiver(config, min_layout=required_layout)
    if status.get('connection_check') is not True:
        return False
    request = urllib.request.Request(config['web_app_url'],
        data=json.dumps({'token': config['write_token'], 'check_connection': True}).encode(),
        headers={'Content-Type': 'application/json'}, method='POST')
    with urllib.request.urlopen(request, timeout=30) as result:
        checked = json.load(result)
    if not (checked.get('ok') is True and checked.get('schema_version') == 2
            and type(checked.get('layout_version')) is int
            and checked['layout_version'] >= required_layout):
        raise RuntimeError('Google could not verify the Doc. Open the Apps Script editor and run setup() to authorize it.')
    return True


def provision(custom_name='', doc_languages=None):
    client = oauth_client()
    if not client:
        raise RuntimeError('This build has no Google OAuth client configured.')
    with capture.locked('.google-setup.lock', blocking=False):
        draft_path = capture.ROOT / 'google-setup.json'
        draft = json.loads(draft_path.read_text(encoding='utf-8')) if draft_path.exists() else {}
        active_languages = languages.normalize_languages(
            draft.get('languages') or doc_languages or capture.saved_settings().get('languages')
        )
        spec = languages.language_spec(active_languages)
        title = (custom_name.strip()[:120] if isinstance(custom_name, str) and custom_name.strip() else '') or \
            (draft.get('name', '').strip() if isinstance(draft.get('name'), str) else '') or spec['doc_title']
        if not draft.get('web_app_url'):
            token = authorize(client)

            def save():
                capture.atomic_write(draft_path, json.dumps(draft))

            if 'document_id' not in draft:
                document = google_request(token, 'POST', DOCS, {'title': title})
                draft.update(document_id=document['documentId'], write_token=secrets.token_urlsafe(48),
                             name=title, languages=active_languages)
                save()
            if 'script_id' not in draft:
                project = google_request(token, 'POST', SCRIPT,
                    {'title': 'Scene Capture', 'parentId': draft['document_id']})
                draft['script_id'] = project['scriptId']
                save()

            url = f"{SCRIPT}/{urllib.parse.quote(draft['script_id'], safe='')}"
            if 'script_version' not in draft:
                if not re.fullmatch(r'[\w-]+', draft['document_id'], re.ASCII):
                    raise RuntimeError('Invalid Google document ID.')
                source = (capture.PROJECT / 'GoogleDocs.gs').read_text(encoding='utf-8')
                source = source.replace("'YOUR_DOCUMENT_ID'", json.dumps(draft['document_id']), 1)
                source = source.replace("const PROVISIONED_WRITE_TOKEN = '';",
                    f"const PROVISIONED_WRITE_TOKEN = {json.dumps(draft['write_token'])};", 1)
                source = re.sub(r'const HEADERS = \[[^\n]*\];',
                    f"const HEADERS = {json.dumps(spec['headers'], ensure_ascii=False)};", source, count=1)
                source = re.sub(r'const COLUMN_RTL = \[[^\n]*\];',
                    f"const COLUMN_RTL = {json.dumps(spec['column_rtl'])};", source, count=1)
                source = re.sub(r"const SOURCE_LOCALE = '[^']*';",
                    f"const SOURCE_LOCALE = {json.dumps(spec['source_locale'])};", source, count=1)
                manifest = {'timeZone': 'Etc/UTC', 'runtimeVersion': 'V8',
                    'dependencies': {'enabledAdvancedServices': [
                        {'userSymbol': 'Docs', 'serviceId': 'docs', 'version': 'v1'}]},
                    'oauthScopes': ['https://www.googleapis.com/auth/documents'],
                    'webapp': {'access': 'ANYONE_ANONYMOUS', 'executeAs': 'USER_DEPLOYING'}}
                google_request(token, 'PUT', url + '/content', {'files': [
                    {'name': 'appsscript', 'type': 'JSON', 'source': json.dumps(manifest)},
                    {'name': 'Code', 'type': 'SERVER_JS', 'source': source}]})
                version = google_request(token, 'POST', url + '/versions', {'description': 'French Scene Capture'})
                draft['script_version'] = version['versionNumber']
                save()
            deployment = google_request(token, 'POST', url + '/deployments',
                {'versionNumber': draft['script_version'], 'manifestFileName': 'appsscript',
                 'description': 'French Scene Capture'})
            for entry in deployment.get('entryPoints', []):
                if entry.get('entryPointType') == 'WEB_APP':
                    draft['web_app_url'] = entry['webApp']['url']
                    save()
                    break
            else:
                raise RuntimeError('Google did not return a web app URL for this deployment.')

        settings = {key: draft[key] for key in ('document_id', 'web_app_url', 'write_token')}
        try:
            validate_endpoint(settings['web_app_url'], settings['write_token'])
        except ValueError as exc:
            raise RuntimeError('Google returned an unexpected deployment URL.') from exc
        try:
            if not receiver_check(settings, min_layout=spec['min_layout_version']):
                raise RuntimeError('The receiver did not support the connection test.')
        except (RuntimeError, OSError, ValueError) as exc:
            raise RuntimeError('Authorize the new script in the setup links, then resume Google setup.') from exc
        with capture.locked('.settings.lock'):
            saved = capture.saved_settings()
            docs = saved.get('docs') if isinstance(saved.get('docs'), list) else []
            if not docs and saved.get('web_app_url') and saved.get('write_token'):
                prev_langs = languages.normalize_languages(saved.get('languages'))
                docs = [{
                    'id': 'default',
                    'name': languages.language_spec(prev_langs)['doc_title'],
                    'web_app_url': saved['web_app_url'],
                    'write_token': saved['write_token'],
                    'document_id': saved.get('document_id', ''),
                    'languages': prev_langs,
                }]
            entry = {
                'id': secrets.token_hex(8),
                'name': draft.get('name') or title,
                'web_app_url': settings['web_app_url'],
                'write_token': settings['write_token'],
                'document_id': settings['document_id'],
                'languages': draft.get('languages') or active_languages,
            }
            docs = [item for item in docs if item.get('web_app_url') != entry['web_app_url']] + [entry]
            capture.atomic_write(capture.ROOT / 'config.json',
                json.dumps({**saved, **settings, 'docs': docs, 'active_doc_id': entry['id']}))
        draft_path.unlink()
        return settings['document_id']


def validate_endpoint(url, key):
    parts = urllib.parse.urlsplit(url)
    if (parts.scheme != 'https' or parts.netloc != 'script.google.com' or parts.query or parts.fragment
            or not re.fullmatch(r'/(?:macros/s|a/macros/[\w.-]+/s)/[\w-]+/exec', parts.path)):
        raise ValueError('Enter the Google Apps Script deployment URL ending in /exec.')
    if not isinstance(key, str) or not 32 <= len(key) <= 256:
        raise ValueError('Enter the write token from your Apps Script deployment.')
