> STATUS 2026-10-25: completed. Layout 6 is deployed and the live document is migrated; see the top of CONTEXT.md and REPAIR.md. The request below is kept for history.

Continue my existing French movie-text capture project and finish the REAL Google Docs deployment and document repair. The previous agent prepared and tested local code and HTML previews, but never deployed the new layout. I want the actual Google document fixed, with the same existing shortcut. Work autonomously within the permissions available; do not ask me to repeat context or approve routine actions already covered by this request.

The installed project is ~/work/french-subtitles. Read its AGENTS.md, README.md, the TOP/latest sections of CONTEXT.md, and REPAIR.md before editing. Older historical sections contradict the latest state and are superseded. Use the existing implementation rather than starting over.

The command is ~/work/french-subtitles/capture. KDE's net.local.capture.desktop launcher already points there. It captures the current monitor immediately, reads French subtitles OR scene text on phones/paper/signs using my existing ChatGPT/Codex subscription, and saves the expression, Arabic translation, English translation, and French explanation. No separate AI API key. Browser URL/title/playback position come from the installed KDE Plasma Integration extension through MPRIS and are recorded before screenshot/translation. Keep these features and four-second auto-dismiss notifications. Do not remap the shortcut, add mobile support, reinstall the extension, or redesign the AI pipeline.

The approved Google document layout is:
- One expression cell on the left, beside a two-row details block.
- The upper details row has THREE cells: Arabic translation | English translation | explanation in French.
- The lower details row is ONE cell spanning all three right-hand columns. It contains the clickable video link, playback timestamp, captured movie/episode title when available, and website hostname.
- There must be NO separate fifth URL column. Existing expressions/translations/links/times must survive migration.
- Example footer, illustrative only: Open video · 00:41:08 · Lupin S01E05 Chapter 5 · example.com.
- Content and the real playback timestamp are 10pt. Footer link/title/site are 8pt. Page margins are 36pt (half an inch). Long titles are cleaned/shortened; never invent a movie name or episode metadata.

Current local GoogleDocs.gs implements this as a two-column outer table with a nested three-column details table; its second row is merged across all three detail columns. This gives the requested appearance while keeping the left expression a single cell. The migration deep-copies and verifies old cells/source before removing superseded columns, supports four-/five-column legacy tables, and is resumable/idempotent. Keep the original four content fields unchanged. A previous serious bug used setLineSpacing(112), meaning 112 LINES rather than 112 percent, and expanded the document to about 150 pages. The corrected value is setLineSpacing(1.12). Existing cloud pagination has NOT been repaired or visually verified. Never restore the bad value or restyle the entire document on every capture.

Important files:
- ~/work/french-subtitles/GoogleDocs.gs — LATEST prepared cloud receiver; includes the new read-only doGet version check.
- ~/work/french-subtitles/capture.py — installed client, including the upload compatibility guard.
- ~/work/french-subtitles/config.json — private endpoint/token, mode 0600. Read programmatically only as needed; never print, share, or commit it or any credentials/pending rows/screenshots.
- ~/work/french-subtitles/tests/test_receiver_upgrade.js and tests/test_source_pipeline.py — focused migration/client checks.
- ~/Documents/Codex/2026-10-24/new-chat/outputs/source-details-layout-preview.png — approved illustrative preview, NOT a screenshot of the real Google document.
- ~/Documents/Codex/2026-10-24/new-chat/outputs/french-subtitles — synchronized non-secret deliverables.

Google document: Mes expressions françaises
https://docs.google.com/document/d/YOUR_DOCUMENT_ID/edit

Existing bound Apps Script editor:
https://script.google.com/u/0/home/projects/YOUR_SCRIPT_PROJECT_ID/edit

CURRENT configured deployment URL — update this existing deployment to a new version, preferably keeping its URL:
https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec

The other historical deployment ending MxGASmLj8/exec contained the harmful layout-v1 formatter. Do not reactivate it without independently upgrading/verifying its source. Preserve the existing WRITE_TOKEN and Google authorization. The receiver executes as the owner with Anyone endpoint access and token-authenticated writes to this fixed private document; that existing arrangement was explicitly authorized. Do not expand access or expose the document.

The client now refuses to POST to an unverified/old receiver. Before an upload batch, a token-free GET must return ok=true, service="french-text-capture", schema_version=2, and integer layout_version>=5. A POST must also confirm schema/layout before the queued file is removed. DO NOT remove this guard. The LATEST prepared receiver reports layout 5. Earlier prepared layout-5 files lacked the new doGet status, so deploy the latest full file, not an older copy. Last live GET from the configured URL returned only {ok:false,error:"POST only. No document content is exposed."}; this provides no proof of the deployed source version. The guard was verified against that endpoint without sending any POST. New successful translations now stay queued locally until the correct deployment is active. At the last check the real pending queue was empty; recheck rather than assuming.

Six client pipeline tests and the receiver preservation/merge/font/title/idempotence/interrupted-migration/failure tests passed locally. JavaScript syntax passed. Those mocks and the HTML preview do NOT prove Google Docs rendering or successful deployment.

There is a real access blocker to handle honestly: the previous agent's browser tool repeatedly denied script.google.com and docs.google.com with “A saved user permission setting blocks this action” / saved user or managed origin denial. The UI showed Always allow; prior settings inspections and a restart did not resolve the discrepancy. Do not repeatedly ask me to redo the same settings. Check normal authorized access in your environment. Respect any active denial; do not bypass it using another browser, native automation, cookies/raw HTTP editing, CDP, or another surface. Public receiver GET/normal token uploads are the existing integration and do not give editor/deployment access. If access is still denied, state the exact blocker and do not claim cloud completion.

Finish in this order:
1. Check the current state and ensure captures cannot write through an old/incompatible receiver during migration. Preserve pending entries and the guard.
2. Through normally authorized editor access, replace the bound cloud source with the latest local GoogleDocs.gs. Preserve Script properties/token. Review and fix actual runtime issues if encountered.
3. UPDATE THE CURRENT CONFIGURED DEPLOYMENT TO THIS NEW CODE FIRST. Do not run migration while the legacy writer is still active against the table. If a new URL is unavoidable, update the private config atomically with mode 0600 and token unchanged.
4. Verify the read-only deployed GET status matches the service/schema/layout above BEFORE any POST. It must not read or modify document contents.
5. Run formatDocument() once, or trigger the prepared one-time migration through the verified current receiver. Inspect the ACTUAL Google document: first cell beside the three detail cells plus their merged source footer; no fifth URL column; original records/links/times intact; sensible margins/fonts; excessive line spacing gone. Fix problems based on real rendering rather than claiming that a successful save proves layout quality.
6. Once the deployment and migration are verified, retry pending entries with ~/work/french-subtitles/capture --retry. Perform a controlled end-to-end check using a genuine pending entry or confirmed existing record; do not add fabricated movie metadata as real content. Confirm retry/deduplication and queue behavior. Never POST to the unverified old receiver for testing.
7. Update CONTEXT.md and README.md with what actually happened, keeping non-secret deliverables synchronized. Provide a screenshot of the real repaired Google document and clearly distinguish live verification from local tests. Report any unresolved limitations honestly.

Rollback after migration requires restoring the document's pre-migration version before restoring a legacy writer. Merely redeploying old five-column code against the new nested-table structure is incompatible. Existing local source/test backups are in backups/. Do not delete existing expressions to reduce the page count.
