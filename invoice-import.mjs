async function workbook(){
  await import('./vendor/exceljs.min.js');
  return new ExcelJS.Workbook();
}

const requiredHeaders=['Падааны огноо','Төлөх огноо','Нийт дүн'];
const optionalHeaders=['Падааны дугаар','Тэмдэглэл'];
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

function key(choice){
  return String(choice.target.supplierId || choice.target.localId);
}

function contactOptions(choices){
  const counts=new Map();
  for(const {target} of choices){
    const name=target.name.trim().toLowerCase();
    counts.set(name,(counts.get(name)||0)+1);
  }
  return choices.map(choice=>{
    const name=choice.target.name.trim();
    return {choice,label:counts.get(name.toLowerCase())>1 ? name+' · '+key(choice) : name};
  }).sort((a,b)=>a.label.localeCompare(b.label,'mn'));
}

export function fillTemplate(book,choices,initial){
  if(!choices.length)throw Error('Эхлээд харилцагч бүртгэнэ үү.');
  const sheet=book.addWorksheet('Падаан'),list=book.addWorksheet('Харилцагчид');
  sheet.addRow(['Харилцагч',...requiredHeaders]).font={bold:true};
  sheet.columns.forEach((col,i)=>{col.width=i===0?38:20;});
  for(const column of [2,3])sheet.getColumn(column).numFmt='yyyy"."mm"."dd';
  sheet.getColumn(4).numFmt='#,##0" ₮"';
  sheet.addConditionalFormatting({
    ref:`D2:D${limit+1}`,
    rules:[{type:'expression',formulae:['MOD(D2,1)<>0'],style:{numFmt:'#,##0.00" ₮"'}}]
  });
  const options=contactOptions(choices);
  list.addRow(['Харилцагч','ID',choices[0].target.storeId]);
  for(const {choice,label} of options)list.addRow([label,key(choice)]);
  list.state='hidden';
  book.definedNames.add("'Харилцагчид'!$A$2:$A$"+list.rowCount,'StoreContacts');
  for(let i=2;i<=limit+1;i++)sheet.getCell(i,1).dataValidation={
    type:'list',allowBlank:true,formulae:['StoreContacts'],showErrorMessage:true,
    errorStyle:'stop',error:'Жагсаалтаас харилцагч сонгоно уу.'
  };
  if(initial)sheet.getCell('A2').value=options.find(o=>o.choice===initial)?.label;
}

export function readRows(book,existing=[],choices=[],fallback=null){
  const sheet=book.worksheets[0];
  if(!sheet)throw Error('Excel файл хоосон байна.');
  const findColumn=h=>sheet.getRow(1).values.findIndex(v=>String(v??'').trim()===h);
  const columns=requiredHeaders.map(findColumn);
  if(columns.some(n=>n<1))throw Error('Баганын нэр зөрсөн байна. Excel загвар татаж ашиглана уу.');
  columns.push(...optionalHeaders.map(findColumn));
  const numbers=new Set(existing.map(inv=>String(inv.no||'').trim().toLowerCase()).filter(Boolean));
  const contactColumn=findColumn('Харилцагч');
  const directory=book.getWorksheet('Харилцагчид');
  if(directory && contactColumn<1)throw Error('Харилцагч багана дутуу байна.');
  if(directory && directory.getCell('C1').value!==choices[0]?.target.storeId)throw Error('Энэ загвар өөр дэлгүүрийнх байна.');
  if(contactColumn<1 && choices.length && !fallback)throw Error('Хуучин загвар ашиглах бол падааны цонхонд харилцагчаа сонгоно уу.');
  const normalize=s=>String(s??'').trim().toLowerCase();
  const byLabel=new Map(contactOptions(choices).map(o=>[normalize(o.label),o.choice]));
  if(directory){
    const byId=new Map(choices.map(c=>[key(c),c]));
    byLabel.clear();
    directory.eachRow((r,n)=>{if(n>1)byLabel.set(normalize(r.getCell(1).value),byId.get(String(r.getCell(2).value)));});
  }
  const seen=new Map();
  const rows=[],errors=[];
  sheet.eachRow((row,line)=>{
    if(line===1)return;
    const values=columns.map(col=>col>0?row.getCell(col).value:null);
    const label=contactColumn>0 ? row.getCell(contactColumn).value : null;
    if(values.every(v=>v==null||v==='') && !label)return;
    const choice=contactColumn>0 ? byLabel.get(normalize(label)) : fallback;
    if(choice && !seen.has(choice))seen.set(choice,new Set(choice.invoices.map(inv=>normalize(inv.no)).filter(Boolean)));
    const used=choice?seen.get(choice):numbers;
    if(rows.length+errors.length>=limit)throw Error('Нэг удаад 500 хүртэл падаан оруулна уу.');
    const [rawDate,rawDue,rawAmount,rawNo,rawNote]=values;
    const date=dateText(rawDate,book.properties.date1904),due=dateText(rawDue,book.properties.date1904);
    const no=String(rawNo??'').trim(),note=String(rawNote??'').trim();
    const amountText=String(rawAmount??'').trim();
    const amount=/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amountText)?Number(amountText.replaceAll(',','')):NaN;
    const issues=[];
    if(contactColumn>0 && !choice)issues.push('Харилцагчийг дэлгүүрийн жагсаалтаас сонгоно уу.');
    if(values.some(v=>v&&typeof v==='object'&&!(v instanceof Date)))issues.push('Энгийн утга оруулна уу.');
    if(!date)issues.push('Падааны огноо буруу.');
    if(!due||due<date)issues.push('Төлөх огноог шалгана уу.');
    if(!Number.isSafeInteger(Math.round(amount*100))||amount<=0)issues.push('Нийт дүн буруу.');
    if(no&&used.has(no.toLowerCase()))issues.push('Падааны дугаар давхардсан.');
    if(note.length>500)issues.push('Тэмдэглэл 500 тэмдэгтээс урт.');
    if(no)used.add(no.toLowerCase());
    if(issues.length)errors.push(line+'-р мөр: '+issues.join(' '));
    else rows.push({id:crypto.randomUUID(),line,date,due,no,amount,note,choice});
  });
  if(errors.length)throw Error(errors.join('\n'));
  if(!rows.length)throw Error('Бүртгэх падаан алга.');
  return rows;
}

export async function downloadTemplate(choices,initial){
  const book=await workbook();
  fillTemplate(book,choices,initial);
  const url=URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  const a=document.createElement('a');a.href=url;a.download='NAYAD-padaan-4-bagana.xlsx';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

export async function previewImport(file,choices,initial,save){
  if(!/\.xlsx$/i.test(file.name)||file.size>5*1024*1024)throw Error('5 МБ хүртэлх .xlsx файл сонгоно уу.');
  const book=await workbook();
  try{await book.xlsx.load(await file.arrayBuffer());}catch{throw Error('Файлыг уншиж чадсангүй. .xlsx загвар ашиглана уу.');}
  const rows=readRows(book,[],choices,initial);
  const dialog=document.createElement('dialog');
  dialog.setAttribute('aria-labelledby','invoiceImportTotal');
  dialog.style.cssText='width:min(92vw,490px);max-height:85dvh;box-sizing:border-box;border:1px solid var(--line,#ddd);border-radius:20px;padding:20px;background:var(--card,#fff);color:var(--text,#181818)';
  dialog.innerHTML='<small data-name></small><h3 id="invoiceImportTotal" data-total></h3><div data-list style="max-height:38dvh;overflow:auto"></div><p role="alert" style="white-space:pre-line;color:var(--danger,#bd3636)"></p><div class="actions"><button class="secondary" data-back>Болих</button><button class="primary" data-save></button></div>';
  const el=s=>dialog.querySelector(s),error=el('[role=alert]');
  let busy=false;
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  dialog.onclose=()=>dialog.remove();
  el('[data-name]').textContent=file.name;
  el('[data-total]').textContent=new Set(rows.map(r=>r.choice)).size+' харилцагч · '+rows.length+' падаан · Нийт '+numberFormat.format(rows.reduce((s,r)=>s+Math.round(r.amount*100),0)/100)+' ₮';
  const list=el('[data-list]');list.replaceChildren();
  for(const r of rows){
    const item=document.createElement('div'),detail=document.createElement('small');
    item.style.cssText='padding:8px 0;border-bottom:1px solid var(--line,#ddd)';
    item.textContent=r.choice.target.name+' · '+(r.no||r.line+'-р мөр')+' · '+numberFormat.format(r.amount)+' ₮';
    detail.style.display='block';detail.textContent=r.date+' → '+r.due;item.append(detail);list.append(item);
  }
  el('[data-save]').textContent=rows.length+' падаан бүртгэх';
  el('[data-back]').onclick=()=>dialog.close();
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
