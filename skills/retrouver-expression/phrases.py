#!/usr/bin/env python3
"""Cache and print the expressions from the user's "Mes expressions françaises" Google Doc.

Commands:
  phrases.py status              show the saved link and cache age
  phrases.py set-link URL        save the document link (and fetch it)
  phrases.py list [--refresh]    print every cached expression as JSON lines

The document must be readable with its link ("Anyone with the link can view"):
it is downloaded through the public HTML export, no Google login is used.
"""
import html
import json
import re
import sys
import time
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

STATE_DIR = Path.home() / ".config" / "retrouver-expression"
CONFIG = STATE_DIR / "config.json"
CACHE = STATE_DIR / "expressions.json"
MAX_AGE = 6 * 3600  # refresh automatically when the cache is older than 6 hours


class Tables(HTMLParser):
    """Collect nested tables as lists of rows of cells; each cell keeps text, links and sub-tables."""

    def __init__(self):
        super().__init__()
        self.stack, self.tables = [], []

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            self.stack.append([])
        elif tag == "tr" and self.stack:
            self.stack[-1].append([])
        elif tag == "td" and self.stack and self.stack[-1]:
            self.stack[-1][-1].append({"text": [], "links": [], "tables": []})
        elif tag == "a" and self._cell():
            href = dict(attrs).get("href") or ""
            match = re.search(r"[?&]q=([^&]+)", href) if "google.com/url" in href else None
            self._cell()["links"].append(urllib.request.unquote(match.group(1)) if match else href)
        elif tag in ("p", "br", "li") and self._cell():
            self._cell()["text"].append("\n")

    def handle_endtag(self, tag):
        if tag == "table" and self.stack:
            table = self.stack.pop()
            if self._cell():
                self._cell()["tables"].append(table)
            else:
                self.tables.append(table)

    def handle_data(self, data):
        if self._cell():
            self._cell()["text"].append(data)

    def _cell(self):
        if self.stack and self.stack[-1] and self.stack[-1][-1]:
            return self.stack[-1][-1][-1]
        return None


def text(cell):
    lines = "".join(cell["text"]).replace("\xa0", " ").split("\n")
    return "\n".join(line.strip() for line in lines if line.strip())


def parse(page):
    parser = Tables()
    parser.feed(page)
    entries = []
    for table in parser.tables:
        if not table or not table[0] or text(table[0][0]) != "Expression française":
            continue
        for row in table[1:]:
            if len(row) < 2 or not text(row[0]):
                continue
            entry = {"expression": text(row[0])}
            nested = row[1]["tables"][0] if row[1]["tables"] else None
            if nested and nested[0] and len(nested[0]) >= 3:
                entry["arabe"], entry["anglais"], entry["explication"] = (text(c) for c in nested[0][:3])
                if len(nested) > 1 and nested[1]:
                    footer = nested[1][0]
                    source = text(footer).replace("\n", " ")
                    if source and source != "Unavailable":
                        entry["source"] = source
                    if footer["links"]:
                        entry["lien"] = footer["links"][0]
            else:
                entry["details"] = text(row[1])
            entries.append(entry)
    return entries


def doc_id(url):
    match = re.search(r"/document/d/([A-Za-z0-9_-]{20,})", url) or re.fullmatch(r"([A-Za-z0-9_-]{20,})", url.strip())
    if not match:
        sys.exit("Lien invalide : attendu https://docs.google.com/document/d/<ID>/...")
    return match.group(1)


def load_config():
    return json.loads(CONFIG.read_text()) if CONFIG.exists() else {}


def refresh(config):
    url = f"https://docs.google.com/document/d/{config['doc_id']}/export?format=html"
    try:
        with urllib.request.urlopen(url, timeout=30) as response:
            if "text/html" not in response.headers.get("Content-Type", ""):
                raise RuntimeError("réponse inattendue")
            page = response.read().decode("utf-8")
    except Exception as error:
        sys.exit(f"Impossible de lire le document ({error}). "
                 "Vérifier le lien et le partage « Tous les utilisateurs disposant du lien ».")
    if "accounts.google.com" in page[:5000] and "Expression française" not in page:
        sys.exit("Le document n'est pas public : activer le partage par lien (lecture).")
    entries = parse(page)
    if not entries:
        sys.exit("Aucune table « Expression française » trouvée dans ce document.")
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps({"fetched": time.time(), "doc_id": config["doc_id"],
                                 "entries": entries}, ensure_ascii=False, indent=1))
    return entries


def cached(config, force):
    if not force and CACHE.exists():
        data = json.loads(CACHE.read_text())
        if data.get("doc_id") == config["doc_id"] and time.time() - data["fetched"] < MAX_AGE:
            return data["entries"]
    return refresh(config)


def main(argv):
    command = argv[0] if argv else "list"
    config = load_config()
    if command == "set-link":
        if len(argv) < 2:
            sys.exit("Usage : phrases.py set-link URL")
        config = {"doc_id": doc_id(argv[1]), "url": argv[1].strip()}
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        CONFIG.write_text(json.dumps(config, indent=1))
        print(f"Lien enregistré. {len(refresh(config))} expressions en cache.")
    elif command == "status":
        if not config:
            print("NO_LINK")
            return
        age = ""
        if CACHE.exists():
            data = json.loads(CACHE.read_text())
            age = f", cache : {len(data['entries'])} expressions, il y a {int((time.time() - data['fetched']) / 60)} min"
        print(f"Lien : {config['url']}{age}")
    elif command == "list":
        if not config:
            print("NO_LINK")
            return
        for entry in cached(config, "--refresh" in argv):
            print(json.dumps(entry, ensure_ascii=False))
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
