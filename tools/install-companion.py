#!/usr/bin/env python3
"""Register the source or packaged desktop companion."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from native_install import main

if __name__ == '__main__':
    main()
