import './vendor/exceljs.min.js';

const headers=['Падааны огноо','Төлөх огноо','Падааны дугаар','Нийт дүн','Тэмдэглэл'];
const limit=500;
const numberFormat=new Intl.NumberFormat('mn-MN',{maximumFractionDigits:2});

function dateText(value,date1904){
  if(value instanceof Date)value=value.toISOString().slice(0,10);
  if(typeof value==='number' && Number.isInteger(value)){
    const day=(date1904?-24107:-25569)+value;
    if(day < -25508 || day > 2932896)return '';
    value=new Date(day*86400000).toISOString().slice(0,10);
  }
  const match=/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(String(value??'').trim());
  if(!match)return '';
  const iso=match[1]+'-'+match[2].padStart(2,'0')+'-'+match[3].padStart(2,'0');
  const date=new Date(iso+'T00:00:00Z');
  return Number.isFinite(+date)&&date.toISOString().startsWith(iso+'T')?iso:'';
}

export function readRows(book,existing=[]){
  const sheet=book.worksheets[0];
  if(!sheet)throw Error('Excel файл хоосон байна.');
  const columns=headers.map(h=>sheet.getRow(1).values.findIndex(v=>String(v??'').trim()===h));
  if(columns.some(n=>n<1))throw Error('Баганын нэр зөрсөн байна. Excel загвар татаж ашиглана уу.');
  const numbers=new Set(existing.map(inv=>String(inv.no||'').trim().toLowerCase()).filter(Boolean));
  const rows=[],errors=[];
  sheet.eachRow((row,line)=>{
    if(line===1)return;
    const values=columns.map(col=>row.getCell(col).value);
    if(values.every(v=>v==null||v===''))return;
    if(rows.length+errors.length>=limit)throw Error('Нэг удаад 500 хүртэл падаан оруулна уу.');
    const [rawDate,rawDue,rawNo,rawAmount,rawNote]=values;
    const date=dateText(rawDate,book.properties.date1904),due=dateText(rawDue,book.properties.date1904);
    const no=String(rawNo??'').trim(),note=String(rawNote??'').trim();
    const amountText=String(rawAmount??'').trim();
    const amount=/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amountText)?Number(amountText.replaceAll(',','')):NaN;
    const issues=[];
    if(values.some(v=>v&&typeof v==='object'&&!(v instanceof Date)))issues.push('Энгийн утга оруулна уу.');
    if(!date)issues.push('Падааны огноо буруу.');
    if(!due||due<date)issues.push('Төлөх огноог шалгана уу.');
    if(!Number.isSafeInteger(Math.round(amount*100))||amount<=0)issues.push('Нийт дүн буруу.');
    if(no&&numbers.has(no.toLowerCase()))issues.push('Падааны дугаар давхардсан.');
    if(note.length>500)issues.push('Тэмдэглэл 500 тэмдэгтээс урт.');
    if(no)numbers.add(no.toLowerCase());
    if(issues.length)errors.push(line+'-р мөр: '+issues.join(' '));
    else rows.push({id:crypto.randomUUID(),line,date,due,no,amount,note});
  });
  if(errors.length)throw Error(errors.join('\n'));
  if(!rows.length)throw Error('Бүртгэх падаан алга.');
  return rows;
}

export function openImport(name,existing,save){
  const dialog=document.createElement('dialog');
  dialog.setAttribute('aria-labelledby','excelTitle');
  dialog.style.cssText='width:min(92vw,490px);max-height:85dvh;box-sizing:border-box;border:1px solid var(--line,#ddd);border-radius:20px;padding:20px;background:var(--card,#fff);color:var(--text,#181818)';
  dialog.className='invoiceExcelDialog';
  dialog.innerHTML='<style>.invoiceExcelDialog [hidden]{display:none!important}.invoiceExcelDialog::backdrop{background:#0006}</style><div class="row"><h2 id="excelTitle">Excel-ээр орлогодох</h2><button class="secondary" data-close aria-label="Хаах">×</button></div><small>Харилцагч</small><h3></h3><div data-select><button class="secondary" data-template>Excel загвар татах</button> <button class="primary" data-pick>Excel файл сонгох</button><p class="sub">Нэг мөр = нэг падаан</p></div><input type="file" accept=".xlsx" hidden><div data-preview hidden><small data-name></small><h3 data-total></h3><div data-list style="max-height:38dvh;overflow:auto"></div></div><p role="alert" style="white-space:pre-line;color:var(--danger,#bd3636)"></p><div class="actions" data-actions hidden><button class="secondary" data-back>Болих</button><button class="primary" data-save></button></div>';
  const el=s=>dialog.querySelector(s),picker=el('input'),error=el('[role=alert]');
  el('h3').textContent=name;
  let rows=[],busy=false;
  el('[data-close]').onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  dialog.onclose=()=>dialog.remove();
  el('[data-template]').onclick=async()=>{
    try{
      const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('Падаан');
      sheet.addRow(headers).font={bold:true};
      sheet.columns.forEach((col,i)=>{col.width=i===4?38:20;});
      sheet.getColumn(3).numFmt='@';
      const url=URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      const a=document.createElement('a');a.href=url;a.download='NAYAD-padaan.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch{error.textContent='Загвар татаж чадсангүй.';}
  };
  el('[data-pick]').onclick=()=>picker.click();
  picker.onchange=async()=>{
    const file=picker.files[0];if(!file)return;
    error.textContent='';picker.value='';el('[data-pick]').disabled=true;
    try{
      if(!/\.xlsx$/i.test(file.name)||file.size>5*1024*1024)throw Error('5 МБ хүртэлх .xlsx файл сонгоно уу.');
      const book=new ExcelJS.Workbook();
      try{await book.xlsx.load(await file.arrayBuffer());}catch{throw Error('Excel файлыг уншиж чадсангүй. .xlsx загвар ашиглана уу.');}
      rows=readRows(book,existing);
      el('[data-name]').textContent=file.name;
      el('[data-total]').textContent=rows.length+' падаан · Нийт '+numberFormat.format(rows.reduce((s,r)=>s+Math.round(r.amount*100),0)/100)+' ₮';
      const list=el('[data-list]');list.replaceChildren();
      for(const r of rows){
        const item=document.createElement('div'),detail=document.createElement('small');
        item.style.cssText='padding:8px 0;border-bottom:1px solid var(--line,#ddd)';
        item.textContent=(r.no||r.line+'-р мөр')+' · '+numberFormat.format(r.amount)+' ₮';
        detail.style.display='block';detail.textContent=r.date+' → '+r.due;item.append(detail);list.append(item);
      }
      el('[data-select]').hidden=true;el('[data-preview]').hidden=false;el('[data-actions]').hidden=false;
      el('[data-save]').textContent=rows.length+' падаан бүртгэх';
    }catch(e){error.textContent=e.message;}finally{el('[data-pick]').disabled=false;}
  };
  el('[data-back]').onclick=()=>{rows=[];error.textContent='';el('[data-select]').hidden=false;el('[data-preview]').hidden=true;el('[data-actions]').hidden=true;};
  el('[data-save]').onclick=async()=>{
    if(busy)return;
    busy=true;error.textContent='';
    dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{await save(rows);dialog.close();}
    catch(e){error.textContent=e.message||'Бүртгэж чадсангүй.';}
    finally{busy=false;dialog.querySelectorAll('button').forEach(b=>b.disabled=false);}
  };
  document.body.append(dialog);dialog.showModal();
}
