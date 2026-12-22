const test=require('node:test');
const assert=require('node:assert/strict');
const Excel=require('../vendor/exceljs.min.js');
test('reads an xlsx workbook, preserving dates, amount, and numbered validation errors',async()=>{
  const {readRows}=await import('../invoice-import.mjs');
  const book=new Excel.Workbook(), sheet=book.addWorksheet('Падаан');
  sheet.addRow(['Падааны огноо','Төлөх огноо','Падааны дугаар','Нийт дүн','Тэмдэглэл']);
  sheet.addRow([new Date('2026-12-22Z'),'2026.12.31','0001',150000,'']);
  sheet.addRow(['2026.12.22','2027.01.10','0002','250,000','']);
  const result=new Excel.Workbook();await result.xlsx.load(await book.xlsx.writeBuffer());
  const rows=readRows(result);
  assert.equal(rows.length,2);assert.equal(rows[0].no,'0001');assert.equal(rows[0].date,'2026-12-22');
  assert.equal(rows.reduce((a,r)=>a+r.amount,0),400000);
  assert.throws(()=>readRows(result,[{no:'0002'}]),/3-р мөр/);
  sheet.addRow(['2026.02.31','2026.02.28','0001',0,'']);
  assert.throws(()=>readRows(book),/4-р мөр.*Падааны огноо.*Нийт дүн.*давхардсан/);
});
test('store template round-trips its dropdown and imports invoices by contact',async()=>{
  const {fillTemplate,readRows}=await import('../invoice-import.mjs');
  const choices=['Алтаа талх','Хараа торт'].map((name,localId)=>({target:{storeId:'store1',localId,name},invoices:[]}));
  const template=new Excel.Workbook();
  fillTemplate(template,choices,choices[0]);
  const book=new Excel.Workbook();await book.xlsx.load(await template.xlsx.writeBuffer());
  const sheet=book.worksheets[0];
  assert.deepEqual(sheet.getRow(1).values.slice(1),['Харилцагч','Падааны огноо','Төлөх огноо','Нийт дүн']);
  assert.equal(sheet.getCell('A2').value,'Алтаа талх');
  assert.deepEqual(sheet.getCell('A501').dataValidation.formulae,['StoreContacts']);
  assert.equal(book.getWorksheet('Харилцагчид').state,'hidden');
  for(const [i,name] of ['Алтаа талх','Хараа торт','Алтаа талх'].entries()){
    sheet.getRow(i+2).values=[name,'2026.12.20','2026.12.31',[95000,63000,40000][i]];
  }
  const rows=readRows(book,[],choices);
  assert.deepEqual(rows.map(r=>r.choice),[choices[0],choices[1],choices[0]]);
  assert.equal(rows.reduce((sum,r)=>sum+r.amount,0),198000);
  assert.ok(rows.every(r=>r.no==='' && r.note===''));
  // Older store templates can still supply both optional values.
  sheet.getCell('E1').value='Падааны дугаар';sheet.getCell('F1').value='Тэмдэглэл';
  sheet.getCell('E2').value='0001';sheet.getCell('F2').value='Жишээ';
  const [old]=readRows(book,[],choices);
  assert.equal(old.no,'0001');assert.equal(old.note,'Жишээ');
  assert.throws(()=>readRows(book,[],choices.slice(1)),/3-р мөр|2-р мөр/);
  sheet.getCell('A4').value='Танихгүй';
  assert.throws(()=>readRows(book,[],choices),/4-р мөр: Харилцагч/);
  book.getWorksheet('Харилцагчид').getCell('C1').value='other';
  assert.throws(()=>readRows(book,[],choices),/өөр дэлгүүр/);
});
