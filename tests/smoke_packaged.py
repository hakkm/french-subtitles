"""Ping the actual frozen package with a native messaging request."""
import argparse
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--register', action='store_true', help='Register the host in a disposable Windows account.')
args = parser.parse_args()

with tempfile.TemporaryDirectory(prefix='scene-companion-smoke-') as home:
    env = {**os.environ, 'HOME': home, 'USERPROFILE': home, 'LOCALAPPDATA': home,
           'XDG_DATA_HOME': home, 'XDG_CONFIG_HOME': home}
    binary = Path('dist/desktop') / ('desktop.exe' if os.name == 'nt' else 'desktop')
    message = b'{"operation":"status"}'
    run = subprocess.run([str(binary)], input=struct.pack('=I', len(message)) + message,
                         capture_output=True, env=env, timeout=15, check=True)
    size = struct.unpack('=I', run.stdout[:4])[0]
    assert size == len(run.stdout) - 4
    status = json.loads(run.stdout[4:])
    assert status['ok'] and status['provider'] == 'codex'
    assert not status['googleConnected'] and status['queue']['pending'] == 0
    print('Packaged native messaging host answered a status request.')
    if os.name != 'nt' or args.register:
        subprocess.run([str(binary), '--install'], env=env, timeout=15, check=True)
        host = 'net.local.french_subtitles'
        if os.name == 'nt':
            import winreg

            path = Path(home) / 'french-scene-capture' / f'{host}.json'
            for browser in (r'Google\Chrome', r'Chromium', r'BraveSoftware\Brave-Browser'):
                key = rf'Software\{browser}\NativeMessagingHosts\{host}'
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key) as entry:
                    assert Path(winreg.QueryValueEx(entry, '')[0]) == path
        else:
            if sys.platform == 'darwin':
                base = Path(home) / 'Library/Application Support'
                browsers = ('Google/Chrome', 'Chromium', 'BraveSoftware/Brave-Browser')
            else:
                base = Path(home)
                browsers = ('google-chrome', 'chromium', 'BraveSoftware/Brave-Browser')
            path = base / browsers[0] / 'NativeMessagingHosts' / f'{host}.json'
            for browser in browsers[1:]:
                other = base / browser / 'NativeMessagingHosts' / f'{host}.json'
                assert other.read_bytes() == path.read_bytes()
        manifest = json.loads(path.read_text(encoding='utf-8'))
        assert Path(manifest['path']) == binary.resolve()
        assert manifest['allowed_origins'][0].startswith('chrome-extension://')
        print('Chrome, Chromium and Brave host registrations verified.')
