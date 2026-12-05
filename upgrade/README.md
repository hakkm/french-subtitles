# Historical upgrade snapshot

These are copies of the installed capture.py and the deployed layout-6 GoogleDocs.gs at the time of the layout-6 upgrade. Read ../CONTEXT.md before changing anything.

Layout: one expression cell on the left; Arabic, English and French explanation above a source footer spanning all three right-hand columns. No fifth URL column. Link, captured movie/page title, and site are 8pt; the actual timestamp is 10pt. These share one compact line. Long release titles are cleaned/shortened and unknown movie names are not guessed. Margins are half an inch, spacing 1.12 lines. Original text/rich hyperlinks/source URLs/times are copied and verified before legacy cells are removed. Four-/five-column legacy documents and already-converted blocks are supported. Wire schema stays 2, matching the existing capture client.

Deployed to the configured endpoint as layout 6 (Apps Script version 12, 2026-10-25) and the live document was migrated. Keep the Advanced Docs service (identifier `Docs`) enabled.

The client blocks uploads unless a read-only GET reports service french-text-capture, schema 2, layout >= 6, and dequeues only after the POST confirms layout >= 6.
