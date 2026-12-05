// Bound to Mes expressions françaises. Keep the existing deployment URL and WRITE_TOKEN.
const DOCUMENT_ID = 'YOUR_DOCUMENT_ID';
const HEADERS = ['Expression française', 'الترجمة العربية', 'English translation', 'Explication en français'];
const LAYOUT_VERSION = '5';
const LAYOUT_PROPERTY = 'TABLE_LAYOUT_VERSION_' + DOCUMENT_ID;

function setup() {
  const properties = PropertiesService.getScriptProperties();
  if (!properties.getProperty('WRITE_TOKEN')) {
    properties.setProperty('WRITE_TOKEN', Utilities.getUuid() + Utilities.getUuid());
  }
  console.log('Copy WRITE_TOKEN from Project Settings > Script properties to config.json.');
}

function doGet() {
  // Read-only version check; never open or modify the document for this request.
  return reply_({ok: true, service: 'french-text-capture', schema_version: 2,
    layout_version: Number(LAYOUT_VERSION), message: 'Use POST to save. No document content is exposed.'});
}

function doPost(e) {
  let payload;
  try { payload = JSON.parse(e.postData.contents); }
  catch (_) { return reply_({ok: false, error: 'Invalid JSON'}); }
  const properties = PropertiesService.getScriptProperties();
  const expected = properties.getProperty('WRITE_TOKEN');
  if (!expected || payload.token !== expected) return reply_({ok: false, error: 'Unauthorized'});
  const keys = ['expression', 'arabic', 'english', 'explanation'];
  if (!keys.every(k => typeof payload[k] === 'string' && payload[k].trim() && payload[k].length <= 6000)) {
    return reply_({ok: false, error: 'Four nonempty text fields are required'});
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return reply_({ok: false, error: 'Busy; retry later'});
  try {
    const doc = DocumentApp.openById(DOCUMENT_ID);
    const body = doc.getBody();
    let table = findTable_(body);
    let needsLayout = properties.getProperty(LAYOUT_PROPERTY) !== LAYOUT_VERSION;
    if (!table) {
      table = body.appendTable([[HEADERS[0], '']]);
      createDetails_(table.getCell(0, 1), HEADERS.slice(1), null);
      needsLayout = true;
    }
    if (migrateTable_(table)) needsLayout = true;
    if (needsLayout) formatTable_(body, table);
    const source = source_(payload.source);
    const normalized = normalize_(payload.expression);
    for (let index = 1; index < table.getNumRows(); index++) {
      if (normalize_(table.getCell(index, 0).getText()) !== normalized) continue;
      const sourceCell = details_(table.getRow(index), false).getCell(1, 0);
      const oldKey = sourceKey_(sourceCell);
      if (oldKey && oldKey !== source.key && source.has_data) continue;
      if (source.has_data) writeSource_(sourceCell, source);
      doc.saveAndClose();
      if (needsLayout) properties.setProperty(LAYOUT_PROPERTY, LAYOUT_VERSION);
      return reply_({ok: true, duplicate: true, schema_version: 2, layout_version: Number(LAYOUT_VERSION)});
    }
    const row = table.appendTableRow();
    row.appendTableCell(payload.expression.trim());
    createDetails_(row.appendTableCell(''), keys.slice(1).map(k => payload[k].trim()), source);
    formatGroup_(row, table.getNumRows() - 1, usableWidth_(body));
    doc.saveAndClose();
    if (needsLayout) properties.setProperty(LAYOUT_PROPERTY, LAYOUT_VERSION);
    return reply_({ok: true, duplicate: false, schema_version: 2, layout_version: Number(LAYOUT_VERSION)});
  } catch (error) {
    return reply_({ok: false, error: String(error)});
  } finally {
    lock.releaseLock();
  }
}

function normalize_(text) {
  return text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
}

function sourceHost_(link) {
  const match = link.match(/^https?:\/\/([^/?#]+)/i);
  return match ? match[1].replace(/^www\./i, '').replace(/:\d+$/, '').toLowerCase().slice(0, 32) : '';
}

function shortTitle_(title) {
  let text = title.replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^https?:\/\//i.test(text)) return '';
  // Clean recognizable release filenames; retain the movie/episode words already supplied.
  if (/\.(?:mkv|mp4|webm|avi|m4v|mov)$/i.test(text) || /[._].*[._]/.test(text) || /S\d{1,2}E\d{1,3}.*\d{3,4}p/i.test(text)) {
    text = text.replace(/\.(?:mkv|mp4|webm|avi|m4v|mov)$/i, '').replace(/[._]+/g, ' ');
    text = text.replace(/\b(?:\d{3,4}p|4k|8k|WEB[- ]?(?:DL|Rip)|BluRay|HDTV|[xh][ .-]?26[45]|HEVC)\b.*$/i, '')
      .replace(/\b(?:NF|AMZN|DSNP)\s*$/i, '').trim();
  }
  text = text.replace(/\s+/g, ' ').trim();
  const characters = Array.from(text);
  return characters.length > 48 ? characters.slice(0, 47).join('').trimEnd() + '…' : text;
}

function sourceCaption_(title, link, time) {
  const host = sourceHost_(link);
  const name = title.trim().replace(/^www\./i, '').toLowerCase() === host ? '' : shortTitle_(title);
  const parts = [link ? 'Open video' : 'No link', time || 'Time unknown'];
  if (name && name.toLowerCase() !== host) parts.push(name);
  if (host) parts.push(host);
  return parts.join(' · ');
}

function source_(input) {
  const value = input && typeof input === 'object' ? input : {};
  const rawUrl = typeof value.page_url === 'string' ? value.page_url : '';
  const url = /^https?:\/\/[^\s/@?#]+(?:[/?#]|$)/i.test(rawUrl) && rawUrl.length <= 8192 ? rawUrl : '';
  const title = typeof value.title === 'string' ? value.title.slice(0, 1000) : '';
  const seconds = value.playback_seconds;
  let time = '';
  if (typeof seconds === 'number' && isFinite(seconds) && seconds >= 0) {
    const n = Math.floor(seconds);
    time = [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map(v => String(v).padStart(2, '0')).join(':');
  }
  let link = url;
  if (url && time && /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(url)) {
    const supplied = typeof value.link === 'string' ? value.link : '';
    if (supplied.split(/[?#]/)[0] === url.split(/[?#]/)[0]) link = supplied;
  }
  const hasData = Boolean(title || url || time);
  return {text: hasData ? sourceCaption_(title, link, time) : 'Unavailable',
    link: link, has_data: hasData, key: link + '\n' + time};
}

function sourceKey_(cell) {
  const text = cell.getText();
  const caption = text.match(/^(?:Open video|No link) · (\d{2,}:[0-5]\d:[0-5]\d|Time unknown)(?: ·|$)/);
  const legacyTime = caption ? null : text.match(/^(\d{2,}:[0-5]\d:[0-5]\d)\s*$/m) || text.match(/\b(\d{2,}:[0-5]\d:[0-5]\d)\b/);
  const time = caption ? (caption[1] === 'Time unknown' ? '' : caption[1]) : legacyTime ? legacyTime[1] : '';
  const url = text.match(/https?:\/\/\S+/);
  const link = text ? cell.editAsText().getLinkUrl(0) || (url ? url[0] : '') : '';
  return link || time ? link + '\n' + time : '';
}

function savedSource_(cell) {
  if (!cell) return {text: 'Unavailable', link: '', has_data: false, key: ''};
  const text = cell.getText();
  const key = sourceKey_(cell);
  const parts = key.split('\n');
  const link = parts[0] || '', time = parts[1] || '';
  let title;
  const inline = text.match(/^(?:Open video|No link) · (?:\d{2,}:[0-5]\d:[0-5]\d|Time unknown)(?: · ([\s\S]*))?$/);
  if (inline) {
    const extras = (inline[1] || '').split(' · ');
    if (extras[extras.length - 1] === sourceHost_(link)) extras.pop();
    title = extras.join(' · ');
  } else {
    title = text.split(/\r?\n/).filter(line => !/^\s*(?:\d{2,}:[0-5]\d:[0-5]\d|https?:\/\/\S+|Open video|No link|Time unknown|Time unavailable|Source unavailable|Unavailable)?\s*$/i.test(line)).join(' ');
  }
  const hasData = Boolean(key || title);
  return {text: hasData ? sourceCaption_(title, link, time) : text || 'Unavailable',
    link: link, has_data: hasData, key: key};
}

function writeSource_(cell, source) {
  // setText removes spare paragraphs introduced by merging the three empty footer cells.
  cell.setText(source.text);
  const text = cell.editAsText();
  text.setLinkUrl(null);
  if (source.link) text.setLinkUrl(0, 'Open video'.length - 1, source.link);
  formatCell_(cell, false, false, '#F7F9FB', 3);
  // Metadata stays small; only the actual playback timestamp uses normal text size.
  text.setFontSize(8);
  const time = source.text.match(/^(?:Open video|No link) · (\d{2,}:[0-5]\d:[0-5]\d)/);
  if (time) {
    const start = time[0].length - time[1].length;
    text.setFontSize(start, start + time[1].length - 1, 10);
  }
  if (source.link) {
    text.setFontSize(0, 'Open video'.length - 1, 8);
    text.setForegroundColor(0, 'Open video'.length - 1, '#1767A6');
  }
}

function findTable_(body) {
  return body.getTables().find(t => t.getNumRows() && t.getRow(0).getNumCells() >= 2 &&
    t.getCell(0, 0).getText() === HEADERS[0]);
}

function nestedTable_(cell) {
  for (let i = 0; i < cell.getNumChildren(); i++) {
    if (cell.getChild(i).getType() === DocumentApp.ElementType.TABLE) return cell.getChild(i).asTable();
  }
  return null;
}

function details_(row, header) {
  const table = row.getNumCells() === 2 ? nestedTable_(row.getCell(1)) : null;
  if (!table || table.getNumRows() !== (header ? 1 : 2) || table.getRow(0).getNumCells() !== 3 ||
      (!header && (table.getRow(1).getNumCells() !== 1 || table.getCell(1, 0).getColSpan() !== 3))) {
    throw new Error('Unexpected expression block structure; existing content was preserved.');
  }
  return table;
}

function createDetails_(container, values, source) {
  container.clear();
  const table = container.appendTable();
  const top = table.appendTableRow();
  values.forEach(value => top.appendTableCell(value));
  if (source) {
    const footer = table.appendTableRow();
    for (let i = 0; i < 3; i++) footer.appendTableCell('');
    footer.getCell(2).merge();
    footer.getCell(1).merge();
    writeSource_(footer.getCell(0), source);
  }
  return table;
}

function migrateTable_(table) {
  let changed = false;
  for (let index = 0; index < table.getNumRows(); index++) {
    const row = table.getRow(index);
    const header = index === 0;
    if (row.getNumCells() === 2) {
      details_(row, header);
      continue;
    }
    // A completed staging cell can survive an interrupted removal. Verify it before resuming.
    const last = row.getCell(row.getNumCells() - 1);
    const staged = nestedTable_(last);
    if (staged) {
      if (staged.getNumRows() !== (header ? 1 : 2) || staged.getRow(0).getNumCells() !== 3 ||
          (!header && (staged.getRow(1).getNumCells() !== 1 || staged.getCell(1, 0).getColSpan() !== 3))) {
        throw new Error('An incomplete layout conversion needs review; no existing cells were removed.');
      }
      for (let column = 1; column < Math.min(4, row.getNumCells() - 1); column++) {
        if (row.getCell(column).getText() !== staged.getCell(0, column - 1).getText()) {
          throw new Error('Staged translations differ; no existing cells were removed.');
        }
      }
      if (!header && row.getNumCells() === 6 && sourceKey_(row.getCell(4)) !== sourceKey_(staged.getCell(1, 0))) {
        throw new Error('Staged source differs; no existing cells were removed.');
      }
    } else {
      if (row.getNumCells() !== 4 && row.getNumCells() !== 5) {
        throw new Error('Expected a four- or five-column legacy row; existing content was preserved.');
      }
      const originalCount = row.getNumCells();
      const originals = [1, 2, 3].map(column => row.getCell(column));
      const oldSource = !header && originalCount === 5 ? savedSource_(row.getCell(4)) : null;
      const container = row.appendTableCell('');
      try {
        const converted = createDetails_(container, originals.map(cell => cell.copy()), header ? null : oldSource || savedSource_(null));
        originals.forEach((cell, column) => {
          if (cell.getText() !== converted.getCell(0, column).getText()) throw new Error('Translation copy verification failed.');
        });
        if (!header && sourceKey_(converted.getCell(1, 0)) !== (oldSource ? oldSource.key : '')) {
          throw new Error('Source copy verification failed.');
        }
      } catch (error) {
        row.removeCell(originalCount);
        throw error;
      }
    }
    // Contract only after the replacement contains verified copies of the old cells/source.
    for (let column = row.getNumCells() - 2; column >= 1; column--) row.removeCell(column);
    details_(row, header);
    changed = true;
  }
  return changed;
}

function formatCell_(cell, header, rtl, background, padding) {
  cell.setPaddingTop(padding).setPaddingBottom(padding).setPaddingLeft(5).setPaddingRight(5);
  cell.setVerticalAlignment(DocumentApp.VerticalAlignment.TOP).setBackgroundColor(background);
  cell.editAsText().setFontFamily('Arial').setFontSize(header ? 9 : 10).setBold(header).setForegroundColor('#243447');
  for (let i = 0; i < cell.getNumChildren(); i++) {
    const element = cell.getChild(i);
    let paragraph;
    if (element.getType() === DocumentApp.ElementType.PARAGRAPH) paragraph = element.asParagraph();
    else if (element.getType() === DocumentApp.ElementType.LIST_ITEM) paragraph = element.asListItem();
    else continue;
    paragraph.setSpacingBefore(0).setSpacingAfter(0).setLineSpacing(1.12);
    paragraph.setLeftToRight(!rtl).setAlignment(rtl ? DocumentApp.HorizontalAlignment.RIGHT : DocumentApp.HorizontalAlignment.LEFT);
  }
}

function formatGroup_(row, index, width) {
  const header = index === 0;
  const background = header ? '#E8EEF1' : index % 2 === 0 ? '#F7F9FB' : '#FFFFFF';
  formatCell_(row.getCell(0), header, false, background, 4);
  const container = row.getCell(1);
  container.setPaddingTop(0).setPaddingBottom(0).setPaddingLeft(0).setPaddingRight(0);
  container.setVerticalAlignment(DocumentApp.VerticalAlignment.TOP).setBackgroundColor(background);
  // Google may retain required empty paragraphs around a nested table. Keep only those spacers tiny.
  for (let i = 0; i < container.getNumChildren(); i++) {
    const child = container.getChild(i);
    if (child.getType() === DocumentApp.ElementType.PARAGRAPH && !child.asParagraph().getText().trim()) {
      const paragraph = child.asParagraph();
      paragraph.editAsText().setFontSize(1);
      paragraph.setSpacingBefore(0).setSpacingAfter(0).setLineSpacing(1);
    }
  }
  const table = details_(row, header);
  table.setBorderColor('#CBD5E1').setBorderWidth(0.5);
  [0.275, 0.275, 0.45].forEach((weight, column) => table.setColumnWidth(column, (width * 0.8 - 2) * weight));
  for (let column = 0; column < 3; column++) formatCell_(table.getCell(0, column), header, column === 0, background, 4);
  if (!header) writeSource_(table.getCell(1, 0), savedSource_(table.getCell(1, 0)));
}

function usableWidth_(body) {
  return (body.getPageWidth() || 612) - (body.getMarginLeft() ?? 36) - (body.getMarginRight() ?? 36) - 2;
}

function formatTable_(body, table) {
  body.setMarginTop(36).setMarginBottom(36).setMarginLeft(36).setMarginRight(36);
  const width = usableWidth_(body);
  table.setBorderColor('#CBD5E1').setBorderWidth(0.5);
  table.setColumnWidth(0, width * 0.2).setColumnWidth(1, width * 0.8);
  for (let index = 0; index < table.getNumRows(); index++) formatGroup_(table.getRow(index), index, width);
}

// Run once to migrate existing expressions, remove the separate URL column, and repair line spacing.
function formatDocument() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const doc = DocumentApp.openById(DOCUMENT_ID);
    const body = doc.getBody();
    const table = findTable_(body);
    if (!table) throw new Error('The expressions table was not found.');
    migrateTable_(table);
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
