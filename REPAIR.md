# Layout activation — completed 2026-10-25

The two-row expression layout is live. Each expression has one left-hand cell. Arabic, English, and the French explanation sit in three cells on the right, with one source footer merged across all three. There is no fifth URL column. The footer shows an 8pt "Open video" hyperlink, the 10pt playback time, the captured title when known, and the site hostname, all on one line. Page margins are half an inch and cell line spacing is 1.12.

Current cloud state:

- Bound project: https://script.google.com/home/projects/YOUR_SCRIPT_PROJECT_ID/edit. It is owned by [Google account], which is `/u/1` in the user's browser. `/u/0` ([Google account]) is only a Viewer and gets "You do not have permission" on Manage deployments.
- The configured deployment ending `YOUR_DEPLOYMENT_ID/exec` was updated in place to Apps Script version 12. The URL, Execute-as-me, Anyone access, Script properties, and WRITE_TOKEN are unchanged.
- The Advanced Docs service (identifier `Docs`, v1) is enabled. The receiver needs it.
- GET returns `ok=true`, `service=french-text-capture`, `schema_version=2`, `layout_version=6`.

Why layout 6 and not 5: layout 5 used `TableCell.merge()`. In live Apps Script, that call only deletes the cell and creates no span. The first live POSTs therefore failed with "Unexpected expression block structure" after converting one row. Layout 6 leaves three footer cells, saves, then merges them with Docs API `mergeTableCells`. It also sets the empty spacer paragraphs that Docs keeps beside each nested table to 1pt (DocumentApp cannot style empty text). The client now requires layout 6 or newer.

There was also a one-time manual fix. The original table carried a left indent of -0.792 in (-57pt). With the old 72pt margins this was hidden, but with 36pt margins it pushed the expression column off the page. Neither DocumentApp nor the Docs API exposes table indent, so it was set to 0 in Docs (Format → Table → Table options → Left indent). New tables created by the receiver do not have this indent.

Running functions from the editor did not work in the agent's embedded browser: the function list stays "Loading…" because the Monaco worker is blocked by CSP. The migration ran through the verified receiver on the first queued upload instead. `formatDocument()` remains available for a manual run from a normal browser.

Rollback: restore the document's pre-migration version from Docs version history (before 2026-10-25 00:09) first, then redeploy an older version. Legacy writers cannot read the nested-table structure. Earlier sources are preserved in Git. List them with `git ls-tree -r --name-only e0092d2 backups upgrade` and inspect a file with `git show e0092d2:backups/GoogleDocs.before-layout.gs`. Avoid the broken layout-5 build.
