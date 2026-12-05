// Bound to Mes expressions françaises. Deploy only after owner authorization.
const DOCUMENT_ID = 'YOUR_DOCUMENT_ID';
const HEADERS = ['Expression française', 'الترجمة العربية', 'English translation', 'Explication en français', 'Source / timestamp'];

function setup() {
  const properties = PropertiesService.getScriptProperties();
  if (!properties.getProperty('WRITE_TOKEN')) {
    properties.setProperty('WRITE_TOKEN', Utilities.getUuid() + Utilities.getUuid());
  }
  console.log('Copy WRITE_TOKEN from Project Settings > Script properties to config.json.');
}

function doGet() {
  return reply_({ok: false, error: 'POST only. No document content is exposed.'});
}

function doPost(e) {
  let payload;
  try { payload = JSON.parse(e.postData.contents); }
  catch (_) { return reply_({ok: false, error: 'Invalid JSON'}); }
  const expected = PropertiesService.getScriptProperties().getProperty('WRITE_TOKEN');
  if (!expected || payload.token !== expected) {
    return reply_({ok: false, error: 'Unauthorized'});
  }
  const keys = ['expression', 'arabic', 'english', 'explanation'];
  if (!keys.every(k => typeof payload[k] === 'string' && payload[k].trim() && payload[k].length <= 6000)) {
    return reply_({ok: false, error: 'Four nonempty text fields are required'});
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return reply_({ok: false, error: 'Busy; retry later'});
  try {
    const doc = DocumentApp.openById(DOCUMENT_ID);
    const body = doc.getBody();
    let table = body.getTables().find(t => t.getNumRows() > 0 &&
      t.getRow(0).getNumCells() >= 4 && t.getCell(0, 0).getText() === HEADERS[0]);
    if (!table) table = body.appendTable([HEADERS]);
    // Extend the existing table in place; preserve its four original columns and rows.
    for (let index = 0; index < table.getNumRows(); index++) {
      while (table.getRow(index).getNumCells() < 5) {
        table.getRow(index).appendTableCell(index === 0 ? HEADERS[4] : '');
      }
    }
    const source = source_(payload.source);
    // The document itself is the deduplication record, including after an interrupted request.
    const normalized = payload.expression.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
    for (let index = 1; index < table.getNumRows(); index++) {
      if (table.getCell(index, 0).getText().trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr') === normalized) {
        const oldSource = table.getCell(index, 4).getText();
        if (oldSource && oldSource !== 'Source unavailable' && oldSource !== source.text && source.has_data) continue;
        if (source.has_data) writeSource_(table.getCell(index, 4), source);
        doc.saveAndClose();
        return reply_({ok: true, duplicate: true, schema_version: 2});
      }
    }
    const row = table.appendTableRow();
    keys.forEach(key => row.appendTableCell(payload[key].trim()));
    writeSource_(row.appendTableCell(''), source);
    row.getCell(1).getChild(0).asParagraph().setLeftToRight(false);
    doc.saveAndClose();
    return reply_({ok: true, duplicate: false, schema_version: 2});
  } catch (error) {
    return reply_({ok: false, error: String(error)});
  } finally {
    lock.releaseLock();
  }
}

function source_(input) {
  const value = input && typeof input === 'object' ? input : {};
  const rawUrl = typeof value.page_url === 'string' ? value.page_url : '';
  // Only HTTP(S) page URLs, with no embedded credentials, can become links.
  const url = /^https?:\/\/[^\s/@?#]+(?:[/?#]|$)/i.test(rawUrl) && rawUrl.length <= 8192 ? rawUrl : '';
  const title = typeof value.title === 'string' ? value.title.slice(0, 1000) : '';
  const seconds = value.playback_seconds;
  let time = 'Time unavailable';
  if (typeof seconds === 'number' && isFinite(seconds) && seconds >= 0) {
    const n = Math.floor(seconds);
    time = [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map(v => String(v).padStart(2, '0')).join(':');
  }
  let link = url;
  // Do not invent timestamp parameters for sites with unknown seeking behavior.
  if (url && time !== 'Time unavailable' && /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(url)) {
    const supplied = typeof value.link === 'string' ? value.link : '';
    // The desktop client generates this from the same URL; reject a host/path change.
    if (supplied.split(/[?#]/)[0] === url.split(/[?#]/)[0]) link = supplied;
  }
  const text = [title, (title || url || time !== 'Time unavailable') ? time : '', url].filter(Boolean).join('\n');
  return {text: text || 'Source unavailable', link: link, has_data: Boolean(title || url || time !== 'Time unavailable')};
}

function writeSource_(cell, source) {
  const text = cell.editAsText();
  text.setText(source.text);
  if (source.link) text.setLinkUrl(source.link);
}

function reply_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
