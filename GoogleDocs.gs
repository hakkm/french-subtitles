// Set YOUR_DOCUMENT_ID to the ID of your Google Doc before deploying.
const DOCUMENT_ID = 'YOUR_DOCUMENT_ID';
const PROVISIONED_WRITE_TOKEN = '';
const HEADERS = ['Expression française', 'الترجمة العربية', 'English translation', 'Explication en français'];
const COLUMN_RTL = [false, true, false, false];
const SOURCE_LOCALE = 'fr';
const LAYOUT_VERSION = '7';
const LAYOUT_PROPERTY = 'TABLE_LAYOUT_VERSION_' + DOCUMENT_ID;

function setup() {
  const properties = PropertiesService.getScriptProperties();
  if (!properties.getProperty('WRITE_TOKEN')) {
    properties.setProperty('WRITE_TOKEN', PROVISIONED_WRITE_TOKEN || Utilities.getUuid() + Utilities.getUuid());
  }
  console.log('Copy WRITE_TOKEN from Project Settings > Script properties to config.json.');
}

function doGet() {
  // Read-only version check; never open or modify the document for this request.
  return reply_({ok: true, service: 'french-text-capture', schema_version: 2,
    layout_version: Number(LAYOUT_VERSION), connection_check: true, flexible_columns: true,
    multi_doc: true,
    message: 'Use POST to save. No document content is exposed.'});
}

function extractEntry_(payload) {
  if (typeof payload.expression !== 'string' || !payload.expression.trim() || payload.expression.length > 6000) {
    return null;
  }
  let details = null;
  if (Array.isArray(payload.details) && payload.details.length >= 1 && payload.details.length <= 3) {
    if (payload.details.every(v => typeof v === 'string' && v.trim() && v.length <= 6000)) {
      details = payload.details.map(v => v.trim());
    }
  } else {
    const keys = ['arabic', 'english', 'explanation'];
    if (keys.every(k => typeof payload[k] === 'string' && payload[k].trim() && payload[k].length <= 6000)) {
      details = keys.map(k => payload[k].trim());
    }
  }
  if (!details) return null;
  const expectedHeaders = details.length + 1;
  const headers = Array.isArray(payload.headers) && payload.headers.length === expectedHeaders &&
    payload.headers.every(h => typeof h === 'string' && h.trim() && h.length <= 120)
    ? payload.headers.map(h => h.trim())
    : (HEADERS.length === expectedHeaders ? HEADERS.slice() : ['Expression'].concat(details.map((_, i) => 'Column ' + (i + 1))));
  const columnRtl = Array.isArray(payload.column_rtl) && payload.column_rtl.length === expectedHeaders &&
    payload.column_rtl.every(v => typeof v === 'boolean')
    ? payload.column_rtl.slice()
    : (COLUMN_RTL.length === expectedHeaders ? COLUMN_RTL.slice() : null);
  const locale = typeof payload.source_locale === 'string' && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/i.test(payload.source_locale)
    ? payload.source_locale : SOURCE_LOCALE;
  return {expression: payload.expression.trim(), details: details, headers: headers, columnRtl: columnRtl, locale: locale};
}

function doPost(e) {
  let payload;
  try { payload = JSON.parse(e.postData.contents); }
  catch (_) { return reply_({ok: false, error: 'Invalid JSON'}); }
  const properties = PropertiesService.getScriptProperties();
  const expected = properties.getProperty('WRITE_TOKEN') || PROVISIONED_WRITE_TOKEN;
  if (!expected || payload.token !== expected) return reply_({ok: false, error: 'Unauthorized'});
  if (payload.check_connection === true) {
    try {
      const checkId = typeof payload.document_id === 'string' && /^[\w-]+$/.test(payload.document_id)
        ? payload.document_id : DOCUMENT_ID;
      Docs.Documents.get(checkId, {fields: 'documentId'});
      return reply_({ok: true, schema_version: 2, layout_version: Number(LAYOUT_VERSION), multi_doc: true});
    } catch (error) {
      return reply_({ok: false, error: String(error)});
    }
  }
  if (payload.create_doc === true) {
    const title = typeof payload.title === 'string' ? payload.title.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120) : '';
    if (!title) return reply_({ok: false, error: 'A document title is required'});
    const createLock = LockService.getScriptLock();
    if (!createLock.tryLock(20000)) return reply_({ok: false, error: 'Busy; retry later', retryable: true});
    try {
      const created = DocumentApp.create(title);
      const docId = created.getId();
      created.saveAndClose();
      return reply_({
        ok: true,
        schema_version: 2,
        layout_version: Number(LAYOUT_VERSION),
        document_id: docId,
        document_url: 'https://docs.google.com/document/d/' + docId + '/edit'
      });
    } catch (error) {
      const message = String(error);
      return reply_({ok: false, error: message,
        retryable: /rate limit|temporar|timed? ?out|service invoked too many times|internal error/i.test(message)});
    } finally {
      createLock.releaseLock();
    }
  }
  const entry = extractEntry_(payload);
  if (!entry) {
    return reply_({ok: false, error: 'An expression and 1 to 3 nonempty detail fields are required'});
  }
  const targetDocId = typeof payload.document_id === 'string' && /^[\w-]+$/.test(payload.document_id)
    ? payload.document_id : DOCUMENT_ID;
  const layoutProp = 'TABLE_LAYOUT_VERSION_' + targetDocId;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return reply_({ok: false, error: 'Busy; retry later'});
  try {
    const doc = DocumentApp.openById(targetDocId);
    const capture = typeof payload.capture_id === 'string' && /^[a-f0-9]{32}$/.test(payload.capture_id)
      ? 'FrenchCapture_' + payload.capture_id : '';
    if (capture && doc.getNamedRanges(capture).length) {
      doc.saveAndClose();
      finishFooters_(entry.headers[0], targetDocId);
      return reply_({ok: true, duplicate: true, schema_version: 2, layout_version: Number(LAYOUT_VERSION)});
    }
    const body = doc.getBody();
    let table = findTable_(body, entry.headers[0]);
    let needsLayout = properties.getProperty(layoutProp) !== LAYOUT_VERSION;
    if (!table) {
      table = body.appendTable([[entry.headers[0], '']]);
      createDetails_(table.getCell(0, 1), entry.headers.slice(1), null);
      needsLayout = true;
    }
    if (migrateTable_(table)) needsLayout = true;
    const detailCount = details_(table.getRow(0), true).getRow(0).getNumCells();
    if (entry.details.length !== detailCount) {
      doc.saveAndClose();
      return reply_({ok: false, error: 'Document table expects ' + detailCount + ' detail column(s), received ' + entry.details.length + '. Match the document language settings or create a new Doc.'});
    }
    const rtlMap = resolveRtl_(entry.columnRtl, detailCount);
    if (needsLayout) formatTable_(body, table, rtlMap);
    const source = source_(payload.source);
    const normalized = normalize_(entry.expression, entry.locale);
    for (let index = 1; index < table.getNumRows(); index++) {
      if (normalize_(table.getCell(index, 0).getText(), entry.locale) !== normalized) continue;
      const sourceCell = details_(table.getRow(index), false, detailCount).getCell(1, 0);
      const oldKey = sourceKey_(sourceCell);
      if (oldKey && oldKey !== source.key && source.has_data) continue;
      if (source.has_data) writeSource_(sourceCell, source);
      if (capture) rememberCapture_(doc, table.getCell(index, 0), capture);
      doc.saveAndClose();
      finishFooters_(entry.headers[0], targetDocId);
      if (needsLayout) properties.setProperty(layoutProp, LAYOUT_VERSION);
      return reply_({ok: true, duplicate: true, schema_version: 2, layout_version: Number(LAYOUT_VERSION)});
    }
    const row = table.appendTableRow();
    row.appendTableCell(entry.expression);
    createDetails_(row.appendTableCell(''), entry.details, source);
    formatGroup_(row, table.getNumRows() - 1, usableWidth_(body), rtlMap);
    if (capture) rememberCapture_(doc, row.getCell(0), capture);
    doc.saveAndClose();
    finishFooters_(entry.headers[0], targetDocId);
    if (needsLayout) properties.setProperty(layoutProp, LAYOUT_VERSION);
    return reply_({ok: true, duplicate: false, schema_version: 2, layout_version: Number(LAYOUT_VERSION)});
  } catch (error) {
    const message = String(error);
    return reply_({ok: false, error: message,
      retryable: /rate limit|temporar|timed? ?out|service invoked too many times|internal error/i.test(message)});
  } finally {
    lock.releaseLock();
  }
}

function rememberCapture_(doc, cell, name) {
  for (let i = 0; i < cell.getNumChildren(); i++) {
    const child = cell.getChild(i);
    if (child.getType() !== DocumentApp.ElementType.PARAGRAPH || !child.asParagraph().getText()) continue;
    doc.addNamedRange(name, doc.newRange().addElement(child.asParagraph()).build());
    return;
  }
}

function normalize_(text, locale) {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (locale) {
    try { return cleaned.toLocaleLowerCase(locale); }
    catch (_) {}
  }
  return cleaned.toLowerCase();
}

function isRtlText_(text) {
  return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(text || '');
}

function resolveRtl_(provided, detailCount) {
  if (Array.isArray(provided) && provided.length === detailCount + 1) return provided;
  if (COLUMN_RTL.length === detailCount + 1) return COLUMN_RTL;
  return null;
}

function weights_(detailCount) {
  if (detailCount === 1) return [1];
  if (detailCount === 2) return [0.42, 0.58];
  return [0.275, 0.275, 0.45];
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
  // A merge appends the empty paragraphs of the absorbed cells; ignore them.
  const text = cell.getText().trim();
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
  // setText removes spare paragraphs introduced by merging empty footer cells.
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

function findTable_(body, preferredHeader) {
  const tables = body.getTables();
  const targets = [preferredHeader, HEADERS[0]].filter(Boolean);
  for (let i = 0; i < targets.length; i++) {
    const match = tables.find(t => t.getNumRows() && t.getRow(0).getNumCells() >= 2 &&
      t.getCell(0, 0).getText() === targets[i]);
    if (match) return match;
  }
  return tables.find(t => {
    if (!t.getNumRows() || t.getRow(0).getNumCells() !== 2) return false;
    const nested = nestedTable_(t.getCell(0, 1));
    return shapeOk_(nested, true);
  }) || null;
}

function nestedTable_(cell) {
  for (let i = 0; i < cell.getNumChildren(); i++) {
    if (cell.getChild(i).getType() === DocumentApp.ElementType.TABLE) return cell.getChild(i).asTable();
  }
  return null;
}

function details_(row, header, expectedCount) {
  const table = row.getNumCells() === 2 ? nestedTable_(row.getCell(1)) : null;
  if (!shapeOk_(table, header, expectedCount)) {
    throw new Error('Unexpected expression block structure; existing content was preserved.');
  }
  return table;
}

// The footer row is merged through the Docs API after DocumentApp saves; before that it holds
// detailCount cells (or one, after an earlier DocumentApp merge() attempt, which only deleted cells).
function shapeOk_(table, header, expectedCount) {
  if (!table || table.getNumRows() !== (header ? 1 : 2)) return false;
  const cols = table.getRow(0).getNumCells();
  if (cols < 1 || cols > 3) return false;
  if (expectedCount && cols !== expectedCount) return false;
  return header || table.getRow(1).getNumCells() >= 1;
}

function padFooter_(table) {
  const cols = table.getRow(0).getNumCells();
  if (cols <= 1) return false;
  const footer = table.getRow(1);
  if (footer.getCell(0).getColSpan() === cols) return false;
  let added = false;
  while (footer.getNumCells() < cols) { footer.appendTableCell(''); added = true; }
  return added;
}

function createDetails_(container, values, source) {
  container.clear();
  const table = container.appendTable();
  const top = table.appendTableRow();
  values.forEach(value => top.appendTableCell(value));
  if (source) {
    const footer = table.appendTableRow();
    for (let i = 0; i < values.length; i++) footer.appendTableCell('');
    // finishFooters_() merges these cells once the document is saved when values.length > 1.
    writeSource_(footer.getCell(0), source);
  }
  return table;
}

function migrateTable_(table) {
  let changed = false;
  let expectedCount = null;
  for (let index = 0; index < table.getNumRows(); index++) {
    const row = table.getRow(index);
    const header = index === 0;
    if (row.getNumCells() === 2) {
      const nested = details_(row, header, expectedCount);
      if (header) expectedCount = nested.getRow(0).getNumCells();
      if (!header && padFooter_(nested)) changed = true;
      continue;
    }
    // A completed staging cell can survive an interrupted removal. Verify it before resuming.
    const last = row.getCell(row.getNumCells() - 1);
    const staged = nestedTable_(last);
    if (staged) {
      if (!shapeOk_(staged, header, 3)) {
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
    const done = details_(row, header, 3);
    if (header) expectedCount = done.getRow(0).getNumCells();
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

function formatGroup_(row, index, width, rtlMap) {
  const header = index === 0;
  const background = header ? '#E8EEF1' : index % 2 === 0 ? '#F7F9FB' : '#FFFFFF';
  const exprCell = row.getCell(0);
  const exprRtl = rtlMap ? Boolean(rtlMap[0]) : isRtlText_(exprCell.getText());
  formatCell_(exprCell, header, exprRtl, background, 4);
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
  const detailCount = table.getRow(0).getNumCells();
  table.setBorderColor('#CBD5E1').setBorderWidth(0.5);
  weights_(detailCount).forEach((weight, column) => table.setColumnWidth(column, (width * 0.8 - 2) * weight));
  for (let column = 0; column < detailCount; column++) {
    const cell = table.getCell(0, column);
    const rtl = rtlMap ? Boolean(rtlMap[column + 1]) : isRtlText_(cell.getText());
    formatCell_(cell, header, rtl, background, 4);
  }
  if (!header) writeSource_(table.getCell(1, 0), savedSource_(table.getCell(1, 0)));
}

function usableWidth_(body) {
  return (body.getPageWidth() || 612) - (body.getMarginLeft() ?? 36) - (body.getMarginRight() ?? 36) - 2;
}

function formatTable_(body, table, rtlMap) {
  body.setMarginTop(36).setMarginBottom(36).setMarginLeft(36).setMarginRight(36);
  const width = usableWidth_(body);
  table.setBorderColor('#CBD5E1').setBorderWidth(0.5);
  table.setColumnWidth(0, width * 0.2).setColumnWidth(1, width * 0.8);
  const detailCount = details_(table.getRow(0), true).getRow(0).getNumCells();
  const resolved = resolveRtl_(rtlMap, detailCount);
  for (let index = 0; index < table.getNumRows(); index++) formatGroup_(table.getRow(index), index, width, resolved);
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
    finishFooters_();
    PropertiesService.getScriptProperties().setProperty(LAYOUT_PROPERTY, LAYOUT_VERSION);
  } finally {
    lock.releaseLock();
  }
}

function cellText_(cell) {
  return (cell.content || []).map(element => element.paragraph ? element.paragraph.elements
    .map(part => part.textRun ? part.textRun.content : '').join('') : '').join('').trim();
}

function findDocsTable_(content, preferredHeader) {
  const targets = [preferredHeader, HEADERS[0]].filter(Boolean);
  for (let i = 0; i < targets.length; i++) {
    const match = content.find(element => element.table && element.table.tableRows.length &&
      cellText_(element.table.tableRows[0].tableCells[0]) === targets[i]);
    if (match) return match;
  }
  return content.find(element => {
    if (!element.table || !element.table.tableRows.length) return false;
    const first = element.table.tableRows[0];
    if (first.tableCells.length !== 2) return false;
    const nested = (first.tableCells[1].content || []).find(item => item.table);
    return Boolean(nested && nested.table.tableRows.length === 1 &&
      nested.table.tableRows[0].tableCells.length >= 1 && nested.table.tableRows[0].tableCells.length <= 3);
  }) || null;
}

// DocumentApp cannot create merged cells or style the empty paragraph Docs keeps beside a nested
// table, so both are done with the Docs API. Styling first: it never moves indexes.
function mergeFooters_(preferredHeader, docId) {
  const targetId = docId || DOCUMENT_ID;
  const content = Docs.Documents.get(targetId).body.content;
  const outer = findDocsTable_(content, preferredHeader);
  if (!outer) return [];
  const spacers = [], requests = [], rows = [];
  outer.table.tableRows.forEach((row, index) => {
    if (row.tableCells.length !== 2) return;
    (row.tableCells[1].content || []).forEach(element => {
      const runs = element.paragraph ? element.paragraph.elements : [];
      const size = runs.length === 1 && runs[0].textRun && runs[0].textRun.content === '\n' &&
        ((runs[0].textRun.textStyle || {}).fontSize || {}).magnitude;
      if (size === false || size === 1) return;
      const range = {startIndex: element.startIndex, endIndex: element.endIndex};
      spacers.push({updateTextStyle: {range: range, textStyle: {fontSize: {magnitude: 1, unit: 'PT'}}, fields: 'fontSize'}},
        {updateParagraphStyle: {range: range, fields: 'lineSpacing,spaceAbove,spaceBelow', paragraphStyle: {
          lineSpacing: 100, spaceAbove: {magnitude: 0, unit: 'PT'}, spaceBelow: {magnitude: 0, unit: 'PT'}}}});
    });
    if (index === 0) return;
    const nested = (row.tableCells[1].content || []).find(element => element.table);
    if (!nested || nested.table.tableRows.length !== 2) return;
    const cols = nested.table.tableRows[0].tableCells.length;
    if (cols <= 1) return;
    const footer = nested.table.tableRows[1].tableCells;
    const style = footer[0].tableCellStyle || {};
    if (footer.length !== cols || style.columnSpan === cols) return;
    requests.push({mergeTableCells: {tableRange: {rowSpan: 1, columnSpan: cols, tableCellLocation: {
      tableStartLocation: {index: nested.startIndex}, rowIndex: 1, columnIndex: 0}}}});
    rows.push({index: index, cols: cols});
  });
  // Later tables first, so earlier start indexes remain valid.
  requests.reverse();
  if (spacers.length || requests.length) Docs.Documents.batchUpdate({requests: spacers.concat(requests)}, targetId);
  return rows;
}

function finishFooters_(preferredHeader, docId) {
  const targetId = docId || DOCUMENT_ID;
  const merged = mergeFooters_(preferredHeader, targetId);
  if (!merged.length) return;
  const doc = DocumentApp.openById(targetId);
  const table = findTable_(doc.getBody(), preferredHeader);
  merged.forEach(item => {
    const cell = details_(table.getRow(item.index), false, item.cols).getCell(1, 0);
    if (cell.getColSpan() !== item.cols) throw new Error('Source footer merge was not applied; existing content was preserved.');
    writeSource_(cell, savedSource_(cell));
  });
  doc.saveAndClose();
}

function reply_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
