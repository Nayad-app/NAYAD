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
