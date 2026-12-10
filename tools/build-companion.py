#!/usr/bin/env python3
"""Build the desktop companion for the current operating system."""
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
data = ['--add-data', f'GoogleDocs.gs{os.pathsep}.',
        '--add-data', f'extension/manifest.json{os.pathsep}extension']
if (ROOT / 'google-oauth.json').is_file():
    data += ['--add-data', f'google-oauth.json{os.pathsep}.']
subprocess.run([sys.executable, '-m', 'PyInstaller', '--noconfirm', '--onedir',
                *data, 'desktop.py'], cwd=ROOT, check=True)
