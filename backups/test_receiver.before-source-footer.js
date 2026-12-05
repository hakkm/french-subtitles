const fs=require('fs'),vm=require('vm'),assert=require('assert');
class Paragraph{
 constructor(){this.lineSpacing=112;this.spacingWrites=0;}
 getType(){return 'PARAGRAPH';} asParagraph(){return this;}
 setLeftToRight(){return this} setSpacingBefore(){return this} setSpacingAfter(){return this} setAlignment(){return this}
 setLineSpacing(multiplier){this.lineSpacing=multiplier;this.spacingWrites++;return this;}
}
class Cell{
 constructor(text=''){this.text=text;this.link=null;this.fontSizes=[];this.paragraphs=[new Paragraph()];}
 getText(){return this.text;}
 getNumChildren(){return this.paragraphs.length;}
 getChild(index){return this.paragraphs[index];}
 setPaddingTop(){return this} setPaddingBottom(){return this} setPaddingLeft(){return this} setPaddingRight(){return this} setVerticalAlignment(){return this} setBackgroundColor(){return this}
 editAsText(){const cell=this;const api={setText(t){cell.text=t;cell.fontSizes=[];return api;},setLinkUrl(...args){cell.link=args.length===1?args[0]:args[2];return api;},getLinkUrl(){return cell.link;},setFontFamily(){return api;},setFontSize(...args){const [start,end,size]=args.length===1?[0,cell.text.length-1,args[0]]:args;for(let i=start;i<=end;i++)cell.fontSizes[i]=size;return api;},getFontSize(offset=0){return cell.fontSizes[offset];},setBold(){return api;},setForegroundColor(){return api;}};return api;}
}
class Row{
 constructor(values){this.cells=values.map(v=>new Cell(v));}
 getNumCells(){return this.cells.length;}
 getCell(i){return this.cells[i];}
 appendTableCell(t){const c=new Cell(t);this.cells.push(c);return c;}
}
class Table{
 constructor(values){this.rows=values.map(v=>new Row(v));this.widths=[];}
 setBorderColor(){return this} setBorderWidth(){return this} setColumnWidth(i,w){this.widths[i]=w;return this;}
 getNumRows(){return this.rows.length;}
 getRow(i){return this.rows[i];}
 getCell(i,j){return this.rows[i].cells[j];}
 appendTableRow(){const r=new Row([]);this.rows.push(r);return r;}
}
const table=new Table([['Expression française','Arabic','English','French explanation'],['Old phrase','عربي','English meaning','Explication existante']]);
// Existing multiline cells must be repaired throughout, not only their first paragraph.
table.getCell(1,3).paragraphs.push(new Paragraph());
let saves=0;
const properties={WRITE_TOKEN:'test-only'};
const body={
 margins:{top:72,bottom:72,left:72,right:72},getTables:()=>[table],getPageWidth:()=>612,
 getMarginLeft(){return this.margins.left},getMarginRight(){return this.margins.right},
 setMarginTop(value){this.margins.top=value;return this},setMarginBottom(value){this.margins.bottom=value;return this},
 setMarginLeft(value){this.margins.left=value;return this},setMarginRight(value){this.margins.right=value;return this}
};
const ctx={PropertiesService:{getScriptProperties:()=>({getProperty:key=>properties[key]||null,setProperty:(key,value)=>{properties[key]=value;}})},
 LockService:{getScriptLock:()=>({tryLock:()=>true,waitLock:()=>{},releaseLock:()=>{}})},
 DocumentApp:{ElementType:{PARAGRAPH:'PARAGRAPH',LIST_ITEM:'LIST_ITEM'},VerticalAlignment:{TOP:'TOP'},HorizontalAlignment:{LEFT:'LEFT',RIGHT:'RIGHT'},openById:()=>({getBody:()=>body,saveAndClose:()=>{saves++;}})},
 ContentService:{createTextOutput:t=>({setMimeType:()=>JSON.parse(t)}),MimeType:{JSON:'application/json'}}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(__dirname+'/../GoogleDocs.gs','utf8'),ctx);
function send(payload){return ctx.doPost({postData:{contents:JSON.stringify(payload)}})}
const before=table.rows.map(r=>r.cells.map(c=>c.text));
const p={token:'test-only',expression:'New phrase',arabic:'نص',english:'Meaning',explanation:'Explication',source:{title:'Episode',page_url:'https://example.com/episode',playback_seconds:125,link:'https://example.com/episode'}};
assert.equal(send({...p,token:'invalid'}).ok,false);assert.equal(table.getRow(0).getNumCells(),4);
let result=send(p);assert.equal(result.ok,true);assert.equal(result.schema_version,2);assert.equal(saves,1);
for(const row of table.rows)for(const cell of row.cells)for(const paragraph of cell.paragraphs)assert.equal(paragraph.lineSpacing,1.12,'Apps Script uses a line multiplier, not a percentage');
assert.equal(result.layout_version,3);
assert.deepEqual(body.margins,{top:36,bottom:36,left:36,right:36});
assert.equal(table.getNumRows(),3);
for(let i=0;i<2;i++)assert.deepEqual(table.rows[i].cells.slice(0,4).map(c=>c.text),before[i]);
assert.equal(table.getRow(0).getNumCells(),5);assert.equal(table.getCell(0,4).text,'Source / time');
assert.equal(table.getCell(2,4).text,'Open video\n00:02:05');assert.equal(table.getCell(2,4).link,'https://example.com/episode');
function assertSourceSizes(cell){
 const newline=cell.text.indexOf('\n');
 assert(cell.fontSizes.slice(0,newline).every(size=>size===8),'Hyperlink label must be small');
 assert(cell.fontSizes.slice(newline+1).every(size=>size===10),'Timestamp must retain normal text size');
 assert.equal(cell.fontSizes.length,cell.text.length,'Every character must receive an explicit font size');
}
assertSourceSizes(table.getCell(2,4));
const priorSpacingWrites=table.getCell(1,3).paragraphs.map(p=>p.spacingWrites);
assert.equal(send(p).duplicate,true);assert.equal(table.getNumRows(),3);
assertSourceSizes(table.getCell(2,4));
assert.deepEqual(table.getCell(1,3).paragraphs.map(p=>p.spacingWrites),priorSpacingWrites,'Duplicate uploads must not reformat existing rows');
send({...p,source:{...p.source,playback_seconds:240}});assert.equal(table.getNumRows(),4);
assert.deepEqual(table.getCell(1,3).paragraphs.map(p=>p.spacingWrites),priorSpacingWrites,'New uploads must format only their new row');
for(const cell of table.getRow(3).cells)for(const paragraph of cell.paragraphs)assert.equal(paragraph.lineSpacing,1.12);
send({...p,expression:'Old phrase'});assert.equal(table.getNumRows(),4);assert(table.getCell(1,4).text.includes('00:02:05'));
const noSource={...p,expression:'No source',source:{}};send(noSource);const rows=table.getNumRows();send(noSource);assert.equal(table.getNumRows(),rows);
assert.equal(ctx.source_({page_url:'javascript:bad',playback_seconds:null}).link,'');
assert.equal(ctx.source_({page_url:'https://user:secret@example.com'}).link,'');
console.log('Receiver migration, preserved content, linked source, deduplication, unavailable source, and auth rejection verified.');

// Reformat an existing tall source cell without touching translations or its link.
const originalCells=table.rows.map(r=>r.cells.slice(0,4).map(c=>c.text));
const sourceCell=table.getCell(2,4);sourceCell.text='Lupin.S01E05.Chapter.5.'+'1080p.NF.WEB-DL.'.repeat(30)+'\n00:02:05\nhttps://example.com/episode';
sourceCell.link='https://example.com/episode';
table.getCell(1,3).paragraphs.forEach(p=>{p.lineSpacing=112;});
ctx.formatDocument();
for(const row of table.rows)for(const cell of row.cells)for(const paragraph of cell.paragraphs)assert.equal(paragraph.lineSpacing,1.12,'Manual repair must fix every existing paragraph');
assert.equal(sourceCell.text,'Open video\n00:02:05');assert.equal(sourceCell.link,'https://example.com/episode');
assertSourceSizes(sourceCell);
assert.equal(table.widths.length,5);assert(Math.abs(table.widths.reduce((a,b)=>a+b,0)-538)<0.01);assert(table.widths[4]>65);
for(let i=0;i<table.rows.length;i++)assert.deepEqual(table.rows[i].cells.slice(0,4).map(c=>c.text),originalCells[i]);
const count=table.getNumRows();assert.equal(send(p).duplicate,true);assert.equal(table.getNumRows(),count);
console.log('Compact source migration, retained hyperlink/time, fitting column widths, preserved translations, and duplicate detection after formatting verified.');
console.log('Small 8pt hyperlink, normal 10pt timestamp, and half-inch margins verified for repairs, appended rows, and duplicate updates.');
