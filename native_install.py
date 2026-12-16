#!/usr/bin/env python3
"""Register the French Scene Capture native messaging companion."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import sys

ROOT = Path(__file__).resolve().parent
NAME = 'net.local.french_subtitles'
BROWSERS = {
    'linux': ('google-chrome', 'chromium', 'BraveSoftware/Brave-Browser', 'microsoft-edge'),
    'darwin': ('Google/Chrome', 'Chromium', 'BraveSoftware/Brave-Browser', 'Microsoft Edge'),
    'win32': ('Google\\Chrome', 'Chromium', 'BraveSoftware\\Brave-Browser', 'Microsoft\\Edge'),
}


def extension_id():
    key = json.loads((ROOT / 'extension/manifest.json').read_text(encoding='utf-8'))['key']
    digest = hashlib.sha256(base64.b64decode(key)).hexdigest()[:32]
    return digest.translate(str.maketrans('0123456789abcdef', 'abcdefghijklmnop'))


def install(binary, origin, codex_origin=None):
    platform = 'linux' if sys.platform.startswith('linux') else sys.platform
    if platform not in BROWSERS:
        raise ValueError('Use Linux, macOS, or Windows.')
    home = Path.home()
    home_config = Path(os.environ.get('XDG_CONFIG_HOME', home / '.config'))
    if platform == 'darwin':
        home_config = home / 'Library/Application Support'
    elif platform == 'win32':
        home_config = Path(os.environ.get('LOCALAPPDATA', home / 'AppData/Local'))
    if binary:
        executable = binary.resolve(strict=True)
        if not executable.is_file() or not os.access(executable, os.X_OK):
            raise ValueError('Select the packaged desktop executable.')
    else:
        if platform == 'win32':
            raise ValueError('Use --binary with the packaged desktop.exe on Windows.')
        executable = home_config / 'french-scene-capture/native-host'
        executable.parent.mkdir(parents=True, exist_ok=True)
        main = shlex.quote(str(ROOT / 'desktop.py'))
        executable.write_text(f'#!/bin/sh\nexec {shlex.quote(sys.executable)} {main} "$@"\n', encoding='utf-8')
        executable.chmod(0o700)
    origins = [origin]
    if codex_origin and codex_origin != origin:
        origins.append(codex_origin)
    manifest = {'name': NAME, 'description': 'French Scene Capture desktop companion',
                'path': str(executable), 'type': 'stdio',
                'allowed_origins': [f'chrome-extension://{item}/' for item in origins]}
    for browser in BROWSERS[platform]:
        if platform == 'win32':
            import winreg
            path = home_config / 'french-scene-capture' / (NAME + '.json')
            key = f'Software\\{browser}\\NativeMessagingHosts\\{NAME}'
        else:
            path = home_config / browser / 'NativeMessagingHosts' / (NAME + '.json')
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
        if platform == 'win32':
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key) as entry:
                winreg.SetValueEx(entry, '', 0, winreg.REG_SZ, str(path))
    print('Registered the French Scene Capture desktop companion.')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--binary', type=Path)
    parser.add_argument('--extension-id', default=extension_id())
    parser.add_argument('--codex-extension-id', help='Also allow this Browser Edition to use the local Codex CLI.')
    args = parser.parse_args(argv)
    if not re.fullmatch('[a-p]{32}', args.extension_id) or (
            args.codex_extension_id is not None and not re.fullmatch('[a-p]{32}', args.codex_extension_id)):
        parser.error('Choose a valid Chrome extension ID.')
    try:
        binary = args.binary or (Path(sys.executable) if getattr(sys, 'frozen', False) else None)
        install(binary, args.extension_id, args.codex_extension_id)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    main()
