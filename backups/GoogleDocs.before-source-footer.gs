// Bound to Mes expressions françaises. Deploy only after owner authorization.
const DOCUMENT_ID = 'YOUR_DOCUMENT_ID';
const HEADERS = ['Expression française', 'الترجمة العربية', 'English translation', 'Explication en français', 'Source / time'];
const LAYOUT_VERSION = '3';
const LAYOUT_PROPERTY = 'TABLE_LAYOUT_VERSION_' + DOCUMENT_ID;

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
  const properties = PropertiesService.getScriptProperties();
  const expected = properties.getProperty('WRITE_TOKEN');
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
    let changedStructure = false;
    if (!table) {
      table = body.appendTable([HEADERS]);
      changedStructure = true;
    }
    // Extend the existing table in place; preserve its four original columns and rows.
    for (let index = 0; index < table.getNumRows(); index++) {
      while (table.getRow(index).getNumCells() < 5) {
        table.getRow(index).appendTableCell(index === 0 ? HEADERS[4] : '');
        changedStructure = true;
      }
    }
    // Repair layout once per version; normal captures must not restyle the entire document.
    const needsRepair = changedStructure || properties.getProperty(LAYOUT_PROPERTY) !== LAYOUT_VERSION;
    if (needsRepair) formatTable_(body, table);
    const source = source_(payload.source);
    // The document itself is the deduplication record, including after an interrupted request.
    const normalized = payload.expression.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
    for (let index = 1; index < table.getNumRows(); index++) {
      if (table.getCell(index, 0).getText().trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr') === normalized) {
        const oldSource = sourceKey_(table.getCell(index, 4));
        if (oldSource && oldSource !== source.key && source.has_data) continue;
        if (source.has_data) writeSource_(table.getCell(index, 4), source);
        doc.saveAndClose();
        if (needsRepair) properties.setProperty(LAYOUT_PROPERTY, LAYOUT_VERSION);
        return reply_({ok: true, duplicate: true, schema_version: 2, layout_version: Number(LAYOUT_VERSION)});
      }
    }
    const row = table.appendTableRow();
    keys.forEach(key => row.appendTableCell(payload[key].trim()));
    writeSource_(row.appendTableCell(''), source);
    row.getCell(1).getChild(0).asParagraph().setLeftToRight(false);
    formatRow_(row, table.getNumRows() - 1);
    doc.saveAndClose();
    if (needsRepair) properties.setProperty(LAYOUT_PROPERTY, LAYOUT_VERSION);
    return reply_({ok: true, duplicate: false, schema_version: 2, layout_version: Number(LAYOUT_VERSION)});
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
  const hasData = Boolean(title || url || time !== 'Time unavailable');
  const text = hasData ? [link ? 'Open video' : 'No link', time === 'Time unavailable' ? 'Time unknown' : time].join('\n') : 'Unavailable';
  return {text: text, link: link, has_data: hasData, key: link + '\n' + (time === 'Time unavailable' ? '' : time)};
}

function writeSource_(cell, source) {
  const text = cell.editAsText();
  text.setText(source.text);
  text.setLinkUrl(null);
  if (source.link) text.setLinkUrl(0, 'Open video'.length - 1, source.link);
  formatSourceText_(cell);
}

function formatSourceText_(cell) {
  const text = cell.editAsText();
  // Keep the timestamp at the same 10pt size as the translations.
  text.setFontFamily('Arial').setFontSize(10).setBold(false).setForegroundColor('#243447');
  if (cell.getText().startsWith('Open video') && text.getLinkUrl(0)) {
    text.setFontSize(0, 'Open video'.length - 1, 8);
    text.setForegroundColor(0, 'Open video'.length - 1, '#1767A6');
  }
}

function sourceKey_(cell) {
  const value = cell.getText();
  const time = value.match(/\b\d{2,}:[0-5]\d:[0-5]\d\b/);
  const url = value.match(/https?:\/\/\S+/);
  const link = value ? cell.editAsText().getLinkUrl(0) || (url ? url[0] : '') : '';
  return link || time ? link + '\n' + (time ? time[0] : '') : '';
}

function compactSource_(cell) {
  const value = cell.getText();
  if (!value.trim()) return;
  const key = sourceKey_(cell);
  if (!key) {
    cell.editAsText().setText('Unavailable');
    return;
  }
  const parts = key.split('\n');
  writeSource_(cell, {text: [parts[0] ? 'Open video' : 'No link', parts[1] || 'Time unknown'].join('\n'), link: parts[0]});
}

function formatRow_(row, index) {
  for (let column = 0; column < row.getNumCells(); column++) {
    const cell = row.getCell(column);
    cell.setPaddingTop(6).setPaddingBottom(6).setPaddingLeft(5).setPaddingRight(5);
    cell.setVerticalAlignment(DocumentApp.VerticalAlignment.TOP);
    cell.setBackgroundColor(index === 0 ? '#E8EEF1' : index % 2 === 0 ? '#F7F9FB' : '#FFFFFF');
    const text = cell.editAsText();
    text.setFontFamily('Arial').setFontSize(index === 0 ? 9 : 10);
    text.setBold(index === 0).setForegroundColor('#243447');
    if (index > 0 && column === 4) formatSourceText_(cell);
    for (let child = 0; child < cell.getNumChildren(); child++) {
      const element = cell.getChild(child);
      let paragraph;
      if (element.getType() === DocumentApp.ElementType.PARAGRAPH) paragraph = element.asParagraph();
      else if (element.getType() === DocumentApp.ElementType.LIST_ITEM) paragraph = element.asListItem();
      else continue;
      // Apps Script expects a line multiplier: 1.12 lines, never 112 percent.
      paragraph.setSpacingBefore(0).setSpacingAfter(0).setLineSpacing(1.12);
      paragraph.setLeftToRight(column !== 1);
      paragraph.setAlignment(column === 1 ? DocumentApp.HorizontalAlignment.RIGHT : DocumentApp.HorizontalAlignment.LEFT);
    }
  }
}

function formatTable_(body, table) {
  // Half-inch page margins give the five columns more room without shrinking their text.
  body.setMarginTop(36).setMarginBottom(36).setMarginLeft(36).setMarginRight(36);
  const width = (body.getPageWidth() || 612) - (body.getMarginLeft() ?? 72) - (body.getMarginRight() ?? 72) - 2;
  const weights = [0.20, 0.18, 0.19, 0.28, 0.15];
  table.setBorderColor('#CBD5E1').setBorderWidth(0.5);
  table.getCell(0, 4).editAsText().setText(HEADERS[4]);
  for (let index = 1; index < table.getNumRows(); index++) compactSource_(table.getCell(index, 4));
  for (let index = 0; index < table.getNumRows(); index++) formatRow_(table.getRow(index), index);
  weights.forEach((weight, index) => table.setColumnWidth(index, width * weight));
}

// Run once from the editor to repair existing rows immediately, before redeployment.
function formatDocument() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const doc = DocumentApp.openById(DOCUMENT_ID);
    const body = doc.getBody();
    const table = body.getTables().find(t => t.getNumRows() && t.getRow(0).getNumCells() >= 4 && t.getCell(0, 0).getText() === HEADERS[0]);
    if (!table) throw new Error('The expressions table was not found.');
    for (let index = 0; index < table.getNumRows(); index++) {
      while (table.getRow(index).getNumCells() < 5) table.getRow(index).appendTableCell('');
    }
    formatTable_(body, table);
    doc.saveAndClose();
    PropertiesService.getScriptProperties().setProperty(LAYOUT_PROPERTY, LAYOUT_VERSION);
  } finally {
    lock.releaseLock();
  }
}

function reply_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
