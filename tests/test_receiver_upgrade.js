const fs = require('fs'), vm = require('vm'), assert = require('assert');
const sourceCode = fs.readFileSync(__dirname + '/../GoogleDocs.gs', 'utf8');
function textApi(owner, getText, setText) {
  const api = {
    setText(text) { setText(text); return api; },
    setLinkUrl(...args) {
      const [start, end, value] = args.length === 1 ? [0, getText().length - 1, args[0]] : args;
      for (let i = start; i <= end; i++) owner.links[i] = value;
      return api;
    },
    getLinkUrl(offset = 0) { return owner.links[offset] || null; },
    setFontFamily() { return api; },
    setFontSize(...args) {
      owner.fontWrites++;
      const [start, end, size] = args.length === 1 ? [0, getText().length - 1, args[0]] : args;
      for (let i = start; i <= end; i++) owner.fontSizes[i] = size;
      return api;
    },
    setBold() { return api; }, setForegroundColor() { return api; }
  };
  return api;
}
class Paragraph {
  constructor(text = '') { this.text = text; this.lineSpacing = 112; this.spacingWrites = 0; this.fontSizes = []; this.links = []; this.fontWrites = 0; }
  getType() { return 'PARAGRAPH'; } asParagraph() { return this; } getText() { return this.text; }
  setSpacingBefore() { return this; } setSpacingAfter() { return this; }
  setLineSpacing(value) { this.lineSpacing = value; this.spacingWrites++; return this; }
  setLeftToRight(value) { this.ltr = value; return this; } setAlignment() { return this; }
  editAsText() { return textApi(this, () => this.text, text => { this.text = text; }); }
  copy() { const p = new Paragraph(this.text); Object.assign(p, this, {fontSizes: [...this.fontSizes], links: [...this.links]}); return p; }
}
class Cell {
  constructor(text = '') { this.colSpan = 1; this.fontSizes = []; this.links = []; this.fontWrites = 0; this.children = [new Paragraph(text)]; }
  getText() { return this.children.map(child => child.getText()).join('\n'); }
  getNumChildren() { return this.children.length; } getChild(i) { return this.children[i]; } getColSpan() { return this.colSpan; }
  setText(text) { this.children = [new Paragraph(text)]; this.fontSizes = []; this.links = []; return this; }
  clear() { this.children = []; return this; }
  editAsText() { return textApi(this, () => this.getText(), text => this.setText(text)); }
  appendTable() { const table = new Table([]); this.children.push(new Paragraph(''), table, new Paragraph('')); return table; }
  copy() {
    const c = new Cell();
    Object.assign(c, this, {children: this.children.map(child => child.copy()), fontSizes: [...this.fontSizes], links: [...this.links], row: null});
    return c;
  }
  merge() {
    // Live Apps Script behaviour: content moves to the previous cell and this cell is deleted; no span is created.
    const index = this.row.cells.indexOf(this), previous = this.row.getCell(index - 1);
    assert(index > 0); previous.children.push(...this.children); this.row.removeCell(index); return previous;
  }
  setPaddingTop() { return this; } setPaddingBottom() { return this; } setPaddingLeft() { return this; } setPaddingRight() { return this; }
  setVerticalAlignment() { return this; } setBackgroundColor() { return this; }
}
class Row {
  constructor(values) { this.cells = []; this.removals = 0; values.forEach(value => this.appendTableCell(value)); }
  getNumCells() { return this.cells.length; } getCell(i) { return this.cells[i]; }
  appendTableCell(value = '') { const cell = value instanceof Cell ? value : new Cell(value); cell.row = this; this.cells.push(cell); return cell; }
  removeCell(i) { this.removals++; if (this.failRemovalAt === this.removals) throw new Error('Simulated interrupted removal'); return this.cells.splice(i, 1)[0]; }
  copy() { return new Row(this.cells.map(cell => cell.copy())); }
}
class Table {
  constructor(values) { this.rows = values.map(values => new Row(values)); this.widths = []; }
  getType() { return 'TABLE'; } asTable() { return this; }
  getText() { return this.rows.map(row => row.cells.map(cell => cell.getText()).join('\t')).join('\n'); }
  getNumRows() { return this.rows.length; } getRow(i) { return this.rows[i]; } getCell(i, j) { return this.getRow(i).getCell(j); }
  appendTableRow() { const row = new Row([]); this.rows.push(row); return row; }
  setBorderColor() { return this; } setBorderWidth() { return this; } setColumnWidth(i, width) { this.widths[i] = width; return this; }
  copy() { const t = new Table([]); t.rows = this.rows.map(row => row.copy()); t.widths = [...this.widths]; return t; }
}
function environment(values) {
  const tables = values ? [new Table(values)] : [], properties = {WRITE_TOKEN: 'test-only'};
  const env = {tables, properties, saves: 0, failSave: false, named: new Map(), createdDocs: [], openedIds: []};
  const body = {
    margins: {top: 72, bottom: 72, left: 72, right: 72}, getTables: () => tables,
    appendTable(values) { const table = new Table(values); tables.push(table); return table; },
    getPageWidth: () => 612, getMarginLeft() { return this.margins.left; }, getMarginRight() { return this.margins.right; },
    setMarginTop(v) { this.margins.top = v; return this; }, setMarginBottom(v) { this.margins.bottom = v; return this; },
    setMarginLeft(v) { this.margins.left = v; return this; }, setMarginRight(v) { this.margins.right = v; return this; }
  };
  const ctx = {
    PropertiesService: {getScriptProperties: () => ({getProperty: key => properties[key] || null, setProperty: (key, value) => { properties[key] = value; }})},
    LockService: {getScriptLock: () => ({tryLock: () => true, waitLock() {}, releaseLock() {}})},
    DocumentApp: {ElementType: {TABLE: 'TABLE', PARAGRAPH: 'PARAGRAPH', LIST_ITEM: 'LIST_ITEM'}, VerticalAlignment: {TOP: 'TOP'}, HorizontalAlignment: {LEFT: 'LEFT', RIGHT: 'RIGHT'},
      create: title => {
        const id = 'created-doc-' + (env.createdDocs.length + 1);
        env.createdDocs.push({id, title});
        return {getId: () => id, saveAndClose() { env.saves++; }};
      },
      openById: id => {
        env.openedIds.push(id);
        return {getBody: () => body,
          getNamedRanges: name => env.named.has(name) ? [env.named.get(name)] : [],
          newRange: () => ({addElement: element => ({build: () => element})}),
          addNamedRange: (name, range) => env.named.set(name, range),
          saveAndClose() { if (env.failSave) throw new Error('Simulated save failure'); env.saves++; }};
      }},
    Docs: {Documents: {
      get() {
        let next = 1; env.docsTables = new Map(); env.docsParagraphs = new Map();
        const convert = table => ({tableRows: table.rows.map(row => ({tableCells: row.cells.map(cell => ({
          tableCellStyle: {columnSpan: cell.colSpan},
          content: cell.children.map(child => {
            const index = next++;
            if (!(child instanceof Table)) {
              env.docsParagraphs.set(index, child);
              return {startIndex: index, endIndex: index + 1, paragraph: {elements: [{textRun: {content: child.getText() + '\n', textStyle: child.apiSize ? {fontSize: {magnitude: child.apiSize, unit: 'PT'}} : {}}}]}};
            }
            env.docsTables.set(index, child); return {startIndex: index, table: convert(child)};
          })}))}))});
        return {body: {content: tables.map(table => ({startIndex: next++, table: convert(table)}))}};
      },
      batchUpdate(request) {
        request.requests.forEach(({mergeTableCells, updateTextStyle, updateParagraphStyle}) => {
          if (updateTextStyle) { env.docsParagraphs.get(updateTextStyle.range.startIndex).apiSize = updateTextStyle.textStyle.fontSize.magnitude; env.spacerStyles = (env.spacerStyles || 0) + 1; return; }
          if (updateParagraphStyle) { assert.equal(updateParagraphStyle.paragraphStyle.lineSpacing, 100); return; }
          const range = mergeTableCells.tableRange;
          const location = range.tableCellLocation, row = env.docsTables.get(location.tableStartLocation.index).getRow(location.rowIndex);
          assert.equal(row.getNumCells(), range.columnSpan, 'Docs API merges need a rectangular footer matching columnSpan');
          const head = row.getCell(location.columnIndex);
          for (let k = 1; k < range.columnSpan; k++) { const cell = row.getCell(location.columnIndex + k); head.children.push(...cell.children); cell.children = [new Paragraph('')]; cell.colSpan = 0; }
          head.colSpan = range.columnSpan;
        });
        env.merges = (env.merges || 0) + request.requests.filter(r => r.mergeTableCells).length;
      }
    }},
    ContentService: {createTextOutput: text => ({setMimeType: () => JSON.parse(text)}), MimeType: {JSON: 'application/json'}}
  };
  vm.createContext(ctx); vm.runInContext(sourceCode, ctx);
  Object.assign(env, {ctx, body, send: payload => ctx.doPost({postData: {contents: JSON.stringify(payload)}})});
  return env;
}
const headers = ['Expression française', 'Arabic', 'English', 'French explanation'];
const payload = {token: 'test-only', expression: 'New phrase', arabic: 'نص', english: 'Meaning', explanation: 'Explication',
  source: {title: 'Episode', page_url: 'https://example.com/episode', playback_seconds: 125, link: 'https://example.com/episode'}};
function nested(row) { return row.getCell(1).children.find(child => child instanceof Table); }
function footer(row) { return nested(row).getCell(1, 0); }
function content(row) { return [row.getCell(0).getText(), ...nested(row).getRow(0).cells.map(cell => cell.getText())]; }
function verifySizes(cell) {
  assert(cell.getText().startsWith('Open video · '));
  assert(!cell.getText().includes('\n'), 'Source footer must occupy one text line');
  assert.equal(cell.fontSizes.length, cell.getText().length);
  assert(cell.fontSizes.slice(0, 10).every(size => size === 8), 'Only the hyperlink label is small');
  const time = cell.getText().match(/\b\d{2,}:[0-5]\d:[0-5]\d\b/);
  assert(time);
  for (let i = 0; i < cell.fontSizes.length; i++) assert.equal(cell.fontSizes[i], i >= time.index && i < time.index + time[0].length ? 10 : 8, 'Only the timestamp is normal 10pt; metadata is small');
  assert(cell.links.slice(0, 10).every(link => link === 'https://example.com/episode'));
  assert(cell.links.slice(10).every(link => !link), 'Timestamp must not inherit the hyperlink');
}
function verifyLayout(env) {
  const table = env.tables[0];
  assert.deepEqual(env.body.margins, {top: 36, bottom: 36, left: 36, right: 36});
  assert.equal(table.widths.length, 2);
  assert(Math.abs(table.widths.reduce((a, b) => a + b, 0) - 538) < 0.01);
  table.rows.forEach((row, index) => {
    assert.equal(row.getNumCells(), 2, 'Expression cell plus nested detail block; no fifth column');
    const detail = nested(row);
    assert.equal(detail.getRow(0).getNumCells(), 3);
    assert.equal(detail.getNumRows(), index === 0 ? 1 : 2);
    assert(Math.abs(detail.widths.reduce((a, b) => a + b, 0) - (538 * 0.8 - 2)) < 0.01);
    const cells = [row.getCell(0), ...detail.getRow(0).cells];
    if (index > 0) {
      assert(detail.getRow(1).cells.slice(1).every(cell => cell.colSpan === 0), 'Absorbed footer cells are hidden by the merge');
      assert.equal(footer(row).getColSpan(), 3, 'The URL row must span all three detail columns');
      cells.push(footer(row));
    }
    for (const cell of cells) for (const paragraph of cell.children) assert.equal(paragraph.lineSpacing, 1.12);
    for (const spacer of row.getCell(1).children.filter(child => child instanceof Paragraph)) assert.equal(spacer.lineSpacing, 1);
  });
}
// Legacy five-column migration preserves multiline/rich text and the underlying source URL/time.
const env = environment([[...headers, 'Source / time'], ['Old phrase', 'عربي', 'English meaning', 'Explication existante', 'A.long.filename.' + 'WEB-DL.'.repeat(50) + '\n00:02:05\nhttps://example.com/episode']]);
const oldRow = env.tables[0].getRow(1);
oldRow.getCell(3).children.push(new Paragraph('Deuxième paragraphe.'));
oldRow.getCell(1).editAsText().setLinkUrl(0, 1, 'https://example.com/dictionary');
oldRow.getCell(4).editAsText().setLinkUrl('https://example.com/episode');
const original = oldRow.cells.slice(0, 4).map(cell => cell.getText());
const health = env.ctx.doGet();
assert.equal(health.service, 'french-text-capture');
assert.equal(health.schema_version, 2); assert.equal(health.layout_version, 7);
assert.equal(health.flexible_columns, true);
assert.equal(env.saves, 0, 'Version checks must not save or mutate the document');
assert.equal(oldRow.getNumCells(), 5);
assert.deepEqual(Object.keys(health).sort(), ['connection_check', 'flexible_columns', 'layout_version', 'message', 'multi_doc', 'ok', 'schema_version', 'service']);
assert.equal(env.send({...payload, token: 'invalid'}).ok, false);
assert.equal(oldRow.getNumCells(), 5);
assert.equal(env.send({...payload, english: ''}).ok, false);
let result = env.send(payload);
assert.equal(result.ok, true); assert.equal(result.layout_version, 7); assert.equal(result.schema_version, 2);
assert.deepEqual(content(oldRow), original);
assert.equal(nested(oldRow).getCell(0, 0).editAsText().getLinkUrl(0), 'https://example.com/dictionary');
assert.equal(footer(oldRow).getText(), 'Open video · 00:02:05 · A long filename · example.com'); verifySizes(footer(oldRow));
assert.equal(env.tables[0].getNumRows(), 3); verifySizes(footer(env.tables[0].getRow(2))); verifyLayout(env);
const writes = nested(oldRow).getCell(0, 2).fontWrites;
assert.equal(env.send(payload).duplicate, true); assert.equal(env.tables[0].getNumRows(), 3);
assert.equal(nested(oldRow).getCell(0, 2).fontWrites, writes, 'Duplicate upload must not reformat old translations');
verifySizes(footer(env.tables[0].getRow(2)));
assert.equal(env.send({...payload, expression: 'Old phrase'}).duplicate, true); assert.deepEqual(content(oldRow), original);
assert.equal(env.send({...payload, source: {...payload.source, playback_seconds: 240}}).duplicate, false);
assert.equal(env.tables[0].getNumRows(), 4); assert.equal(nested(oldRow).getCell(0, 2).fontWrites, writes);
assert.equal(env.send({...payload, expression: 'No source', source: {}}).ok, true);
const count = env.tables[0].getNumRows(); assert.equal(env.send({...payload, expression: 'No source', source: {}}).duplicate, true);
assert.equal(env.tables[0].getNumRows(), count);
env.ctx.formatDocument(); env.ctx.formatDocument(); assert.equal(env.tables[0].getNumRows(), count);
assert.deepEqual(content(oldRow), original); verifySizes(footer(oldRow)); verifyLayout(env);
assert.equal(env.ctx.source_({page_url: 'javascript:bad'}).link, '');
assert.equal(env.ctx.source_({page_url: 'https://user:secret@example.com'}).link, '');
assert.equal(env.ctx.source_({page_url: 'https://youtube.com/watch?v=x', playback_seconds: 125, link: 'https://youtube.com/watch?v=x&t=125s'}).link, 'https://youtube.com/watch?v=x&t=125s');
console.log('Five-column migration: all four fields/rich links/time preserved; URL footer spans three columns; no extra column; fonts/margins/spacing verified.');
// Four-column documents and entirely new documents remain supported.
const legacy = environment([headers, ['Legacy', 'عربي', 'English', 'Français']]);
legacy.ctx.formatDocument(); assert.equal(footer(legacy.tables[0].getRow(1)).getText(), 'Unavailable'); verifyLayout(legacy);
const fresh = environment(null); assert.equal(fresh.send(payload).ok, true); verifyLayout(fresh);
const timestampedUrl = 'https://example.com/episode?audio=fr%20CA&__vts_7c94e2b1_seek_seconds=125.25#player';
const timestamped = environment(null);
assert.equal(timestamped.send({...payload, source: {...payload.source, page_url: timestampedUrl,
  link: timestampedUrl, playback_seconds: 125.25}}).ok, true);
const timestampedFooter = footer(timestamped.tables[0].getRow(1));
assert.equal(timestampedFooter.editAsText().getLinkUrl(0), timestampedUrl);
assert.equal(timestampedFooter.getText(), 'Open video · 00:02:05 · Episode · example.com');
// A failed staged copy leaves original cells/source intact. A retry completes the remaining mixed table.
const failure = environment([[...headers, 'Source'], ['Keep me', 'Arabic', 'English', 'French', '00:02:05\nhttps://example.com/episode']]);
const failureRow = failure.tables[0].getRow(1), beforeFailure = failureRow.cells.map(cell => cell.getText());
const copyOriginal = failureRow.getCell(2).copy;
failureRow.getCell(2).copy = () => new Cell('CORRUPTED COPY');
assert.throws(() => failure.ctx.formatDocument(), /copy verification failed/);
assert.deepEqual(failureRow.cells.map(cell => cell.getText()), beforeFailure, 'Failure must remove staging cell and retain every original');
failureRow.getCell(2).copy = copyOriginal; failure.ctx.formatDocument(); assert.deepEqual(content(failureRow), beforeFailure.slice(0, 4)); verifySizes(footer(failureRow));
// Interruption after deleting one old cell is resumable from the verified nested staging copy.
const interrupted = environment([[...headers, 'Source'], ['Resume', 'Arabic', 'English', 'French', '00:02:05\nhttps://example.com/episode']]);
const interruptedRow = interrupted.tables[0].getRow(1); interruptedRow.failRemovalAt = 2;
assert.throws(() => interrupted.ctx.formatDocument(), /interrupted removal/);
assert.equal(interruptedRow.getNumCells(), 5); interruptedRow.failRemovalAt = null;
interrupted.ctx.formatDocument(); assert.deepEqual(content(interruptedRow), ['Resume', 'Arabic', 'English', 'French']); verifySizes(footer(interruptedRow));
// A save failure must not mark the migration complete; retry must not duplicate data.
const saveFailure = environment([headers, ['Saved', 'Arabic', 'English', 'French']]);
saveFailure.failSave = true; assert.throws(() => saveFailure.ctx.formatDocument(), /save failure/);
assert.equal(Object.keys(saveFailure.properties).length, 1);
saveFailure.failSave = false; saveFailure.ctx.formatDocument(); verifyLayout(saveFailure);
assert.equal(saveFailure.tables[0].getNumRows(), 2);
console.log('Four-column/fresh documents, duplicate/new captures, idempotent repair, failed-copy preservation, interrupted removal recovery, and failed-save retry verified.');

// Source context is compact, comes from existing metadata, and survives repeated formatting.
const context = environment(null);
const named = {...payload, source: {...payload.source, title: 'Lupin.S01E05.Chapter.5.1080p.NF.WEB-DL.x265.mkv'}};
assert.equal(context.send(named).ok, true);
const namedFooter = footer(context.tables[0].getRow(1));
assert.equal(namedFooter.getText(), 'Open video · 00:02:05 · Lupin S01E05 Chapter 5 · example.com');
verifySizes(namedFooter);
context.ctx.formatDocument(); context.ctx.formatDocument();
assert.equal(namedFooter.getText(), 'Open video · 00:02:05 · Lupin S01E05 Chapter 5 · example.com');
const renamed = {...named, source: {...named.source, title: 'Lupin — Chapitre 5'}};
assert.equal(context.send(renamed).duplicate, true);
assert.equal(context.tables[0].getNumRows(), 2, 'A title update must not create another occurrence');
assert(namedFooter.getText().includes('Lupin — Chapitre 5')); verifySizes(namedFooter);
assert.equal(context.ctx.source_({...payload.source, title: ''}).text, 'Open video · 00:02:05 · example.com');
assert.equal(context.ctx.source_({title: 'Une vidéo', playback_seconds: 10}).text, 'No link · 00:00:10 · Une vidéo');
assert.equal(context.ctx.source_({title: 'Une vidéo'}).text, 'No link · Time unknown · Une vidéo');
assert.equal(context.ctx.source_({}).text, 'Unavailable');
const titleOnly = new Cell('No link · Time unknown · Une vidéo');
assert.equal(context.ctx.savedSource_(titleOnly).text, titleOnly.getText());
assert.equal(context.ctx.source_({...payload.source, page_url: 'https://www.example.com/movie', title: 'example.com'}).text, 'Open video · 00:02:05 · example.com');
const longTitle = 'Une très longue description '.repeat(15);
assert(Array.from(context.ctx.shortTitle_(longTitle)).length <= 48);
assert(context.ctx.shortTitle_(longTitle).endsWith('…'));
assert(!context.ctx.shortTitle_('Titre\n\tdu film').includes('\n'));
console.log('Movie/episode title and website context, technical-filename cleanup, compact length, no invented title, duplicate updates, and stable reformatting verified.');
assert.equal(context.ctx.source_({...payload.source, page_url: 'https://www.example.com/movie', title: 'www.example.com'}).text, 'Open video · 00:02:05 · example.com');
const clockTitle = environment(null), clockPayload = {...payload, source: {title: 'Film 12:30:00'}};
assert.equal(clockTitle.send(clockPayload).ok, true);
assert.equal(clockTitle.ctx.sourceKey_(footer(clockTitle.tables[0].getRow(1))), '', 'A clock in the movie title is not a playback timestamp');
assert(footer(clockTitle.tables[0].getRow(1)).fontSizes.every(size => size === 8));
assert.equal(clockTitle.send(clockPayload).duplicate, true);
assert.equal(clockTitle.tables[0].getNumRows(), 2);

const broken = environment([headers, ['Ça ne vaut pas le coup.', 'ar1', 'en1', 'fr1'], ['J\'accuse !', 'ar2', 'en2', 'fr2']]);
const brokenTable = broken.tables[0];
// Reproduce the state left on the live document: row 1 converted with an unmerged one-cell footer.
for (let index = 0; index < 2; index++) {
  const row = brokenTable.getRow(index), container = row.appendTableCell('');
  const nestedTable = container.appendTable(); const top = nestedTable.appendTableRow();
  [1, 2, 3].forEach(column => top.appendTableCell(row.getCell(column).getText()));
  if (index) nestedTable.appendTableRow().appendTableCell('Unavailable');
  for (let column = 3; column >= 1; column--) row.removeCell(column);
}
broken.ctx.formatDocument();
verifyLayout(broken);
assert.deepEqual(content(brokenTable.getRow(1)), ['Ça ne vaut pas le coup.', 'ar1', 'en1', 'fr1']);
assert.deepEqual(content(brokenTable.getRow(2)), ['J\'accuse !', 'ar2', 'en2', 'fr2']);
assert.equal(footer(brokenTable.getRow(1)).getText(), 'Unavailable');
assert.equal(broken.merges, 2);
broken.ctx.formatDocument();
assert.equal(broken.merges, 2, 'Already merged footers are left alone');
assert.equal(broken.send(payload).ok, true);
assert.equal(broken.merges, 3, 'Each new capture merges only its own footer');
verifySizes(footer(brokenTable.getRow(3)));
console.log('Recovery from the live merge() failure: ragged footer padded, Docs API merge applied once per footer, content preserved.');

// Spacer paragraphs Docs keeps around nested tables are shrunk to 1pt once, then left alone.
assert(broken.spacerStyles > 0);
const spacerWrites = broken.spacerStyles;
for (let index = 0; index < brokenTable.getNumRows(); index++) {
  brokenTable.getRow(index).getCell(1).children.filter(child => !(child instanceof Table)).forEach(p => assert.equal(p.apiSize, 1));
}
broken.ctx.formatDocument();
assert.equal(broken.spacerStyles, spacerWrites, 'Already compact spacers are not restyled');
console.log('Nested-table spacer paragraphs shrunk to 1pt through the Docs API, idempotently.');

const retry = environment(null);
const captureId = '4'.repeat(32);
assert.equal(retry.send({check_connection: true, token: 'invalid'}).ok, false);
assert.equal(retry.send({check_connection: true, token: 'test-only'}).ok, true);
assert.equal(retry.saves, 0);
assert.equal(retry.send({...payload, capture_id: captureId}).duplicate, false);
assert.equal(retry.send({...payload, capture_id: captureId, expression: 'Changed after sending'}).duplicate, true);
assert.equal(retry.tables[0].getNumRows(), 2);
assert.equal(retry.named.size, 1);
console.log('Read-only connection test and capture-ID retry verified.');

// Multi-language generalized layouts: 2 detail columns (English -> Arabic + English explanation) and 1 detail column (Spanish -> English).
const twoCol = environment(null);
const enPayload = {
  token: 'test-only',
  expression: 'Break a leg!',
  details: ['حظاً موفقاً!', 'An idiom wishing good luck before a performance.'],
  headers: ['English expression', 'الترجمة العربية', 'Explanation in English'],
  column_rtl: [false, true, false],
  source_locale: 'en',
  source: {title: 'Theatre clip', page_url: 'https://example.com/clip', playback_seconds: 42}
};
assert.equal(twoCol.send(enPayload).ok, true);
assert.equal(twoCol.tables[0].getCell(0, 0).getText(), 'English expression');
assert.equal(nested(twoCol.tables[0].getRow(0)).getRow(0).getNumCells(), 2);
assert.equal(nested(twoCol.tables[0].getRow(1)).getCell(0, 0).children[0].ltr, false, 'Arabic detail column should be RTL');
assert.equal(nested(twoCol.tables[0].getRow(1)).getCell(0, 1).children[0].ltr, true, 'English explanation column should be LTR');
assert.equal(footer(twoCol.tables[0].getRow(1)).colSpan, 2, 'Two-column detail footer must span 2 columns');
assert.equal(twoCol.merges, 1);
assert.equal(twoCol.send({...enPayload, expression: 'break a leg!'}).duplicate, true);
// Mismatched detail column count is rejected without mutating the document.
assert.equal(twoCol.send({...enPayload, expression: 'Mismatch', details: ['Only one']}).ok, false);
assert.equal(twoCol.tables[0].getNumRows(), 2);

const oneCol = environment(null);
const esPayload = {
  token: 'test-only',
  expression: '¡Buena suerte!',
  details: ['Good luck!'],
  headers: ['Spanish expression', 'English translation'],
  column_rtl: [false, false],
  source_locale: 'es',
  source: {title: 'Película', page_url: 'https://example.com/es', playback_seconds: 15}
};
assert.equal(oneCol.send(esPayload).ok, true);
assert.equal(nested(oneCol.tables[0].getRow(0)).getRow(0).getNumCells(), 1);
assert.equal(oneCol.merges, 0, 'Single detail column needs no horizontal footer merge');
assert.equal(footer(oneCol.tables[0].getRow(1)).getText(), 'Open video · 00:00:15 · Película · example.com');
console.log('Multi-language 1-column and 2-column layouts, per-column RTL, footer spans, and mismatch guard verified.');

// Multi-doc creation and document_id routing
const multiEnv = environment(null);
const created = multiEnv.send({token: 'test-only', create_doc: true, title: 'German expressions (English)'});
assert.equal(created.ok, true);
assert.equal(created.document_id, 'created-doc-1');
assert.equal(created.document_url, 'https://docs.google.com/document/d/created-doc-1/edit');
assert.deepEqual(multiEnv.createdDocs, [{id: 'created-doc-1', title: 'German expressions (English)'}]);
const savedMulti = multiEnv.send({
  token: 'test-only',
  document_id: 'created-doc-1',
  expression: 'Guten Tag',
  details: ['Good day'],
  headers: ['German expression', 'English translation'],
  column_rtl: [false, false],
  source_locale: 'de'
});
assert.equal(savedMulti.ok, true);
assert(multiEnv.openedIds.includes('created-doc-1'));
assert.equal(multiEnv.properties['TABLE_LAYOUT_VERSION_created-doc-1'], '7');
console.log('Multi-doc create_doc and document_id routing verified.');
