/* Read-only store report; integer cents, paged reads, no financial writes. */
(function(){
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cents=v=>Math.round((Number(v)||0)*100),money=v=>new Intl.NumberFormat('mn-MN',{maximumFractionDigits:2}).format((v||0)/100)+' ₮';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ulaanbaatar'}).format(new Date());
const shift=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};
const store=()=>window.__nayadActiveStoreId||window.__nayadActiveStore?.id||'';
let scope='',source=null,busy=false,error='',generation=0,from='',to='',preset='month',showAll=false,loadedAt=0;
const can=()=>!window.__nayadCan||(window.__nayadCan('invoices','view')&&window.__nayadCan('payments','view'));
function guard(){const accessKey=[store(),window.__nayadUser?.id,window.__nayadActiveStore?.role,can(),window.__nayadCan?.('loans','view')].join('|');if(scope!==accessKey){scope=accessKey;source=null;busy=false;error='';generation++;preset='month';planPeriod='month';from=monthStart(today());to=shift(monthStart(today(),1),-1);showAll=false;}}
function paint(){if(typeof page!=='undefined'&&page==='reports')window.render?.();}
async function all(client,table,columns,key,scopeId,foreign=false){const rows=[];for(let offset=0;;offset+=500){const {data,error}=await client.from(table).select(columns).eq(foreign?'payments.store_id':'store_id',scopeId).order(key).range(offset,offset+499);if(error)throw error;if(!Array.isArray(data))throw Error('Мэдээлэл бүрэн ирсэнгүй.');rows.push(...data);if(data.length<500)return rows;}}
async function load(){guard();if(busy||!can())return;const id=store(),token=++generation;busy=true;error='';paint();try{
const client=window.nayadSupabase||window.sb;if(!id||!client)throw Error('Дэлгүүр сонгоно уу.');
const [invoices,payments,allocations,suppliers,agreements]=await Promise.all([
all(client,'invoices','id,supplier_id,invoice_no,invoice_date,due_date,amount,paid,status','id',id),
all(client,'payments','id,supplier_id,payment_date,amount,status,method','id',id),
all(client,'payment_allocations','id,invoice_id,payment_id,cash_amount,discount_amount,payments!inner(store_id)','id',id,true),
all(client,'suppliers','id,name','id',id),
all(client,'invoice_agreements','id,invoice_id,agreed_due_date,agreed_amount,status','id',id)]);
let loanRows=null,salaryRows=null;const extraPlan=[];
if(window.__nayadActiveStore && window.__nayadCan?.('loans','view')){
 const [loans,inst]=await Promise.all([all(client,'loans','id,lender_name,status,manually_closed','id',id),all(client,'loan_installments','id,loan_id,due_date,total_amount,paid_amount','id',id)]);
 const names=new Map(loans.filter(l=>!l.manually_closed&&l.status!=='closed').map(l=>[l.id,l.lender_name]));
 loanRows=inst.filter(i=>names.has(i.loan_id)&&cents(i.total_amount)>cents(i.paid_amount)).map(i=>({name:names.get(i.loan_id),due:i.due_date,balance:cents(i.total_amount)-cents(i.paid_amount)}));
 extraPlan.push(...loanRows);
}
if(window.__nayadActiveStore?.role==='owner'){
 const employees=await all(client,'staff_employees','id,name','id',id);
 const salaries=await client.rpc('staff_salary',{p_store_id:id,p_action:'list'});if(salaries.error)throw salaries.error;
 const names=new Map(employees.map(e=>[e.id,e.name]));
 for(const e of salaries.data?.employees||[]){const q=e.quote;if(q?.pay_date&&q.amount>0&&e.last?.period_end!==q.end)extraPlan.push({name:'Цалин · '+names.get(e.id),due:q.pay_date,balance:cents(q.amount)});}
 salaryRows=[];
 for(const e of employees){const h=await client.rpc('staff_salary',{p_store_id:id,p_action:'history',p_employee_id:e.id});if(h.error)throw h.error;for(const p of h.data||[])salaryRows.push({date:new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ulaanbaatar'}).format(new Date(p.paid_at)),name:e.name,amount:cents(p.amount)});}
}
if(token!==generation||id!==store())return;source={loanRows,salaryRows,extraPlan,invoices,payments,allocations,suppliers,agreements};loadedAt=Date.now();
}catch(e){if(token===generation)error=e.message||'Тайлан ачаалж чадсангүй.';}finally{if(token===generation&&id===store()){busy=false;paint();}}}
function calculate(s,start,end,now){
 const inv=s.invoices.filter(i=>i.status==='confirmed'),ids=new Set(inv.map(i=>i.id)),pay=s.payments.filter(p=>p.status==='posted'),pm=new Map(pay.map(p=>[p.id,p]));
 const a=s.allocations.filter(a=>ids.has(a.invoice_id)&&pm.has(a.payment_id));
 const within=d=>(!start||d>=start)&&(!end||d<=end),sum=(rows,fn)=>rows.reduce((v,r)=>v+fn(r),0);
 const allocated=new Map();a.forEach(x=>allocated.set(x.invoice_id,(allocated.get(x.invoice_id)||0)+cents(x.cash_amount)+cents(x.discount_amount)));
 const uncertain=inv.some(i=>Math.abs(cents(i.paid)-(allocated.get(i.id)||0))>1);
 const added=sum(inv.filter(i=>within(i.invoice_date)),i=>cents(i.amount));
 const cash=sum(a.filter(x=>within(pm.get(x.payment_id).payment_date)),x=>cents(x.cash_amount));
 const discount=sum(a.filter(x=>within(pm.get(x.payment_id).payment_date)),x=>cents(x.discount_amount));
 const payments=sum(pay.filter(p=>within(p.payment_date)),p=>cents(p.amount));
 const opening=sum(inv.filter(i=>start&&i.invoice_date<start),i=>cents(i.amount))-sum(a.filter(x=>start&&pm.get(x.payment_id).payment_date<start),x=>cents(x.cash_amount)+cents(x.discount_amount));
 const balance=i=>Math.max(cents(i.amount)-cents(i.paid),0);
 const current=sum(inv,balance),change=added-cash-discount;
 const endMonth=shift(new Date(Date.UTC(Number(now.slice(0,4)),Number(now.slice(5,7)),1)).toISOString().slice(0,10),-1);
 const dueRows=inv.filter(i=>balance(i)>0).flatMap(i=>{const agreements=(s.agreements||[]).filter(a=>a.invoice_id===i.id&&a.status==='active').sort((a,b)=>a.agreed_due_date.localeCompare(b.agreed_due_date));if(!agreements.length)return [{...i,due:i.due_date,balance:balance(i)}];let left=balance(i);const rows=agreements.map(a=>{const value=Math.min(left,cents(a.agreed_amount));left-=value;return {...i,due:a.agreed_due_date,balance:value};});if(left>0)rows.push({...i,due:i.due_date,balance:left});return rows;});
 const due=(lo,hi)=>dueRows.filter(i=>i.due&&(!lo||i.due>=lo)&&(!hi||i.due<=hi));
 const suppliers=s.suppliers.map(c=>{const ii=inv.filter(i=>i.supplier_id===c.id),aa=a.filter(x=>ii.some(i=>i.id===x.invoice_id));return {...c,current:sum(ii,balance),added:sum(ii.filter(i=>within(i.invoice_date)),i=>cents(i.amount)),paid:sum(aa.filter(x=>within(pm.get(x.payment_id).payment_date)),x=>cents(x.cash_amount)),discount:sum(aa.filter(x=>within(pm.get(x.payment_id).payment_date)),x=>cents(x.discount_amount))};}).filter(c=>c.current||c.added||c.paid).sort((a,b)=>b.current-a.current||a.name.localeCompare(b.name,'mn'));
 return {current,opening,added,cash,discount,payments,change,closing:opening+change,uncertain,suppliers,dueRows,overdue:due('',shift(now,-1)),soon:due(now,shift(now,6)),month:due(shift(now,7),endMonth)};
}
function row(label,value,color=''){return `<div class="nrRow"><span>${label}</span><b class="${color}">${value===null?'—':money(value)}</b></div>`;}
function model(){return calculate(source,from,to,today());}
let planPeriod='month';
const planLabels={today:'Өнөөдөр',week:'7 хоног',month:'Энэ сард',next:'Дараа сар'};
function monthStart(day,offset=0){
 const d=new Date(day.slice(0,7)+'-01T12:00:00Z');
 d.setUTCMonth(d.getUTCMonth()+offset);return d.toISOString().slice(0,10);
}
function planRows(m){
 const now=today(),month=monthStart(now),next=monthStart(now,1);
 const ranges={today:[now,now],week:[now,shift(now,6)],month:[month,shift(next,-1)],next:[next,shift(monthStart(now,2),-1)]};
 const [lo,hi]=ranges[planPeriod];
 const names=new Map(source.suppliers.map(s=>[s.id,s.name]));
 return m.dueRows.filter(i=>i.balance>0&&i.due>=lo&&i.due<=hi).map(i=>({due:i.due,name:names.get(i.supplier_id)||'Нийлүүлэгч',balance:i.balance,id:i.id}))
 .concat((source.extraPlan||[]).filter(i=>i.balance>0&&i.due>=lo&&i.due<=hi)).sort((a,b)=>a.due.localeCompare(b.due));
}
function chart(){
 const months=Array.from({length:6},(_,i)=>monthStart(to||today(),i-5).slice(0,7));
 const values=months.map(()=>[0,0]);
 const ids=new Set(),dates=new Map();
 for(const i of source.invoices)if(i.status==='confirmed'){
   ids.add(i.id);const idx=months.indexOf(i.invoice_date?.slice(0,7));if(idx>=0)values[idx][0]+=cents(i.amount);
 }
 for(const p of source.payments)if(p.status==='posted')dates.set(p.id,p.payment_date);
 for(const a of source.allocations)if(ids.has(a.invoice_id)){
   const idx=months.indexOf(dates.get(a.payment_id)?.slice(0,7));if(idx>=0)values[idx][1]+=cents(a.cash_amount);
 }
 const max=Math.max(1,...values.flat());
 return '<section class="nrBox"><b>Сүүлийн 6 сар</b><p class="nrNote">🟨 Бараа авсан　▪ Төлсөн</p><div class="nrChart">'+values.map(([a,b],i)=>`<div title="${months[i]} · ${money(a)} / ${money(b)}"><div><i style="height:${a/max*72}px"></i><i style="height:${b/max*72}px"></i></div><small>${Number(months[i].slice(-2))}</small></div>`).join('')+'</div></section>';
}
function content(){
 const m=model(),rows=planRows(m),now=today(),total=rows.reduce((n,r)=>n+r.balance,0);
 return `<section class="nrHero"><b>${from&&from===monthStart(from)&&to===shift(monthStart(from,1),-1)?'Сарын эцсийн өглөг':'Хугацааны эцсийн өглөг'}</b><strong>${m.uncertain?'—':money(m.closing)}</strong></section>
 <section class="nrBox">${row('Авсан бараа',m.added,'nrAmber')}${row('Төлсөн дүн',m.cash,'nrGreen')}${m.discount?row('Хөнгөлөлт',m.discount,'nrGreen'):''}${row(m.change<0?'Өглөг буурсан':'Өглөг нэмэгдсэн',m.uncertain?null:Math.abs(m.change),m.change>0?'nrRed':'nrGreen')}</section>
 ${m.uncertain?'<p>Огноотой төлөлтийн түүх дутуу байна.</p>':m.opening>0?`<p class="nrTrend">Хугацааны эхнээс өглөг ${Math.abs(m.change/m.opening*100).toFixed(1)}% ${m.change<0?'буурсан':m.change>0?'өссөн':'өөрчлөгдсөн'}.</p>`:''}
 ${chart()}
 <details><summary>Нийлүүлэгчийн тайлан</summary>${m.suppliers.map(s=>`<button class="nrLine" onclick="NayadReports.supplier('${esc(s.id)}')"><span>${esc(s.name)}</span><b>${money(s.current)}</b></button>`).join('')||'Мэдээлэл алга.'}</details>
 <details><summary>Өрийн насжилт</summary>${[[1,30],[31,60],[61,90],[91,Infinity]].map(([lo,hi])=>row(hi===Infinity?'91+ хоног':lo+'–'+hi+' хоног',m.overdue.reduce((n,i)=>{const days=Math.round((Date.parse(now)-Date.parse(i.due))/86400000);return n+(days>=lo&&days<=hi?i.balance:0);},0))).join('')}${row('Огноогүй',m.dueRows.filter(i=>!i.due).reduce((n,i)=>n+i.balance,0))}</details>
 <details open><summary>Төлбөрийн төлөвлөгөө</summary><small>${now} байдлаар</small><div class="nrTabs">${Object.entries(planLabels).map(([k,l])=>`<button aria-pressed="${k===planPeriod}" onclick="NayadReports.plan('${k}')">${l}</button>`).join('')}</div><b class="nrAmber">${money(total)}</b>${rows.map(i=>i.id?`<button class="nrLine" onclick="showInvoiceDetails('${esc(i.id)}')"><span>${esc(i.due)} · ${esc(i.name)}</span><b>${money(i.balance)}</b></button>`:row(esc(i.due)+' · '+esc(i.name),i.balance)).join('')||'<p>Энэ хугацаанд төлөх өглөг алга.</p>'}</details>
 <details><summary>Төлбөрийн хэлбэр</summary>${Object.entries(source.payments.filter(p=>p.status==='posted'&&(!from||p.payment_date>=from)&&(!to||p.payment_date<=to)).reduce((out,p)=>{const k=p.method||'Бусад';out[k]=(out[k]||0)+cents(p.amount);return out;},Object.create(null))).map(([k,v])=>row(esc(k),v)).join('')}${row('Нийт төлбөр',m.payments)}</details>
 ${source.loanRows?`<details><summary>Зээлийн төлбөр</summary>${source.loanRows.filter(r=>(!from||r.due>=from)&&(!to||r.due<=to)).map(r=>row(esc(r.due)+' · '+esc(r.name),r.balance)).join('')||'Энэ хугацаанд төлөх үлдэгдэл алга.'}</details>`:''}
 ${source.salaryRows?`<details><summary>Цалингийн тайлан</summary>${source.salaryRows.filter(r=>(!from||r.date>=from)&&(!to||r.date<=to)).map(r=>row(esc(r.date)+' · '+esc(r.name),r.amount)).join('')||'Энэ хугацаанд цалин олгоогүй.'}</details>`:''}
 <div class="nrExports"><button onclick="NayadReports.excel()">Excel</button><button onclick="NayadReports.pdf()">PDF</button></div>`;
}
function exportRows(){
 const m=model(),out=[['Тайлан',from,to],['Эхний үлдэгдэл',m.uncertain?'—':m.opening/100],['Авсан бараа',m.added/100],['Төлсөн дүн',m.cash/100],['Хөнгөлөлт',m.discount/100],['Эцсийн үлдэгдэл',m.uncertain?'—':m.closing/100],['Нийлүүлэгч','Одоогийн үлдэгдэл']];
 for(const s of m.suppliers)out.push([s.name,s.current/100]);
 out.push(['Төлбөрийн төлөвлөгөө',planLabels[planPeriod]]);
 for(const r of planRows(m))out.push([r.due,r.name,r.balance/100]);
 const within=d=>(!from||d>=from)&&(!to||d<=to);
 out.push(['Төлбөрийн хэлбэр','Төлсөн дүн']);
 const methods=new Map();
 for(const p of source.payments.filter(p=>p.status==='posted'&&within(p.payment_date)))methods.set(p.method||'Бусад',(methods.get(p.method||'Бусад')||0)+cents(p.amount));
 for(const [method,value] of methods)out.push([method,value/100]);
 out.push(['Өрийн насжилт','Огноо','Үлдэгдэл']);
 const suppliers=new Map(source.suppliers.map(s=>[s.id,s.name]));
 for(const r of m.overdue)out.push([suppliers.get(r.supplier_id)||'',r.due,r.balance/100]);
 if(source.loanRows){out.push(['Зээлийн төлбөр']);for(const r of source.loanRows.filter(r=>within(r.due)))out.push([r.due,r.name,r.balance/100]);}
 if(source.salaryRows){out.push(['Цалингийн тайлан']);for(const r of source.salaryRows.filter(r=>within(r.date)))out.push([r.date,r.name,r.amount/100]);}
 return out;
}
function excel(){
 guard();if(!source||!can())return;
 const xml='<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Тайлан"><Table>'+exportRows().map(r=>'<Row>'+r.map(v=>'<Cell><Data ss:Type="'+(typeof v==='number'?'Number':'String')+'">'+esc(v)+'</Data></Cell>').join('')+'</Row>').join('')+'</Table></Worksheet></Workbook>';
 const url=URL.createObjectURL(new Blob([xml],{type:'application/vnd.ms-excel'}));const a=document.createElement('a');a.href=url;a.download='NAYAD-'+(to||today())+'.xml';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function html(){guard();if(!can())return '<h1>Тайлан</h1><p>Нэгдсэн тайлан харахад падаан болон төлбөр харах эрх шаардлагатай.</p>';if((!source||Date.now()-loadedAt>60000)&&!busy&&!error)setTimeout(load,0);return `<div class="nr nrDashboard"><div class="nrHead"><h1>Тайлан</h1><button class="secondary" onclick="NayadReports.reload()" aria-label="Тайлан шинэчлэх">↻</button></div><div class="nrMonth"><button aria-label="Өмнөх сар" onclick="NayadReports.move(-1)">‹</button><b>${from&&to&&from.slice(0,7)===to.slice(0,7)?from.slice(0,4)+' оны '+Number(from.slice(5,7))+'-р сар':'Сонгосон хугацаа'}</b><button aria-label="Дараа сар" onclick="NayadReports.move(1)">›</button></div><details><summary>Хугацаа сонгох</summary><div class="nrDates"><select aria-label="Тайлангийн хугацаа" onchange="NayadReports.period(this.value)">${[['month','Энэ сар'],['last','Өмнөх сар'],['all','Бүх хугацаа'],['custom','Огноо сонгох']].map(([v,l])=>`<option value="${v}" ${preset===v?'selected':''}>${l}</option>`).join('')}</select>${preset==='custom'?`<label class="nrDateField"><span>Эхлэх</span><input type="date" aria-label="Эхлэх огноо" value="${from}" onchange="NayadReports.date('from',this.value)"></label><label class="nrDateField"><span>Дуусах</span><input type="date" aria-label="Дуусах огноо" value="${to}" onchange="NayadReports.date('to',this.value)"></label>`:`<button class="nrRange" onclick="NayadReports.period('custom')">${from?esc(from.replaceAll('-','/'))+' — '+esc(to.replaceAll('-','/')):'Бүх хугацаа'} <span>⌄</span></button>`}</div></details>${busy?'<p role="status">Тайлан ачаалж байна…</p>':error?`<p role="alert">${esc(error)}</p><button class="secondary" onclick="NayadReports.reload()">Дахин оролдох</button>`:source?content():''}</div>`;}
function modal(title,body){window.sheet?.(`<div class="nr"><div class="nrHead"><h2>${esc(title)}</h2><button class="secondary" onclick="closeSheet()" aria-label="Хаах">×</button></div>${body}</div>`);document.getElementById('modal')?.classList.add('statementModal');document.getElementById('sheet')?.classList.add('statementDialog');}
window.NayadReports={html,calculate,excel,pdf(){guard();if(!source||!can())return;const list=[...document.querySelectorAll('.nrDashboard details:not([open])')];list.forEach(d=>d.open=true);window.addEventListener('afterprint',()=>list.forEach(d=>d.open=false),{once:true});window.print();},move(n){from=monthStart(from||today(),n);to=shift(monthStart(from,1),-1);preset='custom';paint();},plan(k){if(Object.hasOwn(planLabels,k)){planPeriod=k;paint();}},reload(){source=null;load();},more(){showAll=!showAll;paint();},period(v){preset=v;const now=today();if(v==='month'){from=now.slice(0,7)+'-01';to=shift(monthStart(now,1),-1);}if(v==='last'){to=shift(now.slice(0,7)+'-01',-1);from=to.slice(0,7)+'-01';}if(v==='all'){from='';to='';}paint();},date(key,value){if((key==='from'&&to&&value>to)||(key==='to'&&from&&value&&value<from)){window.toast?.('Эхлэх огноо дуусах огнооноос хойш байна.');paint();return;}if(key==='from')from=value;else to=value;preset='custom';paint();},supplier(id){guard();if(!source)return;const c=model().suppliers.find(c=>c.id===id);if(!c)return;modal(c.name,`<p class="nrNote">${esc(from||'Эхнээс')} — ${esc(to||today())}</p>${row('Нэмэгдсэн падаан',c.added)}${row('Төлсөн дүн',c.paid,'nrGreen')}${row('Хөнгөлөлт',c.discount,'nrGreen')}${row('Одоогийн үлдэгдэл',c.current,'nrAmber')}<button class="secondary full" onclick="NayadReports.openSupplier('${esc(id)}')">Падаанууд харах →</button>`);},openSupplier(id){const c=(window.__nayadState?.read?.().companies||[]).find(c=>c.supabase_supplier_id===id);if(c){window.closeSheet?.();window.company?.(c.id);}else window.toast?.('Харилцагчийн жагсаалтыг шинэчилнэ үү.');},due(key){guard();if(!source)return;modal('Төлөх хугацаа',model()[key].map(i=>`<button class="nrLine" onclick="showInvoiceDetails('${esc(i.id)}')"><span>${esc(source.suppliers.find(c=>c.id===i.supplier_id)?.name||'Нийлүүлэгч')}<small>${esc(i.due)}</small></span><b>${money(i.balance)}</b></button>`).join('')||'<p>Төлөх үлдэгдэл алга.</p>');},loans(){window.closeSheet?.();if(typeof page!=='undefined')page='loans';window.render?.();}};
const style=document.createElement('style');style.textContent=`.nr{color:var(--text,#171717)}.nrHead{display:flex;align-items:center;justify-content:space-between;gap:8px}.nr h1{font-size:26px;margin:0 0 12px}.nr h2{font-size:17px;margin:22px 0 8px}.nr h2 small{display:block;font-size:10px;font-weight:400;color:var(--muted);margin-top:4px}.nrDates{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-bottom:12px}.nrDates select{grid-column:1/-1}.nrDates input,.nrDates select{width:100%;min-width:0;padding:9px 7px;border:1px solid var(--line);border-radius:10px;background:var(--surface,#fff);color:inherit;font-size:12px}.nrStats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.nrStats>div{border:1px solid var(--line);border-radius:12px;padding:10px 7px;background:var(--surface,#fff);min-width:0}.nrStats small{display:block;font-size:9px;color:var(--muted);line-height:1.4}.nrStats b{display:block;font-size:clamp(10px,3.1vw,15px);margin:7px 0;overflow-wrap:anywhere}.nrRow{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 0;border-bottom:1px solid var(--line);font-size:12px}.nrRow b{white-space:nowrap;font-size:13px}.nrGreen{color:#248c48}.nrAmber{color:#aa7c00}.nrRed{color:#cb4141}.nrNote{color:var(--muted);font-size:10px;line-height:1.6;margin:8px 0}.nrWarning{font-size:11px;line-height:1.6;background:var(--yellow-soft,#fff7dd);padding:10px;border-radius:10px}.nrLine{display:flex;align-items:center;gap:8px;width:100%;padding:12px 0;border-radius:0;border-bottom:1px solid var(--line);background:transparent;color:inherit;text-align:left;font-size:12px}.nrLine>span:first-child{flex:1;min-width:0}.nrLine b{font-size:12px;white-space:nowrap}.nrLine small{display:block;color:var(--muted);font-weight:400;font-size:10px;margin-top:4px}.nrLine .nrRow{flex:1;border:0;padding:0;font-weight:400}.nrMore,.nr summary{display:flex;justify-content:space-between;width:100%;padding:15px 0;border-radius:0;border-bottom:1px solid var(--line);background:transparent;color:inherit;text-align:left;font-size:13px;font-weight:700;cursor:pointer}.nr details{margin-top:16px}@media(min-width:600px){.nr{max-width:850px;margin:auto}.nrDates{grid-template-columns:1fr 1fr 1fr}.nrDates select{grid-column:auto}.nrStats b{font-size:20px}}.nrHead{margin-bottom:6px}.nr h1{font-size:23px;margin:0}.nrHead>button{padding:6px;width:34px;height:34px}.nrDates{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-bottom:8px}.nrDates select{height:34px;padding:5px 8px;font-size:12px}.nrDateField{display:block;min-width:0;overflow:hidden;font-size:10px;color:var(--muted)}.nrDateField>span{display:block;margin:0 0 3px}.nrDates .nrDateField input{display:block;box-sizing:border-box;min-width:0;width:100%;max-width:100%;height:34px;min-height:34px;padding:5px;font-size:12px;-webkit-appearance:none;appearance:none}.nrDateField input::-webkit-date-and-time-value{min-width:0;text-align:left}.nrRange{grid-column:1/-1;display:flex;justify-content:space-between;align-items:center;min-width:0;background:transparent;color:var(--muted);padding:3px 0;font-size:11px;text-align:left;font-weight:400}.nrStats{display:block;border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding:4px 0}.nrStats>div{display:flex;align-items:center;justify-content:space-between;gap:8px;border:0;border-radius:0;padding:5px 0;background:transparent}.nrStats small{font-size:11px;line-height:1.3}.nrStats small:empty{display:none}.nrStats>div>small:last-child:not(:first-child){font-size:9px}.nrStats b{margin:0 0 0 auto;font-size:14px;white-space:nowrap;overflow-wrap:normal}.nr h2{font-size:15px;margin:13px 0 4px}.nr h2 small{margin-top:2px}.nrRow{padding:7px 0;gap:8px;font-size:11px}.nrRow b{font-size:12px}.nrLine{padding:8px 0;min-height:36px;font-size:11px}.nrLine b{font-size:12px}.nrNote{font-size:10px;line-height:1.4;margin:4px 0}.nrMore,.nr summary{padding:10px 0;font-size:12px}.nr details{margin-top:8px}.nr .nrExplanation{margin:3px 0}.nr .nrExplanation summary{justify-content:flex-start;border:0;padding:3px 0;font-size:10px;font-weight:400;color:var(--muted)}@media(min-width:600px){.nrDates{grid-template-columns:repeat(2,minmax(0,1fr))}.nrDates select{grid-column:1/-1}.nrStats b{font-size:16px}}.nr .nrSectionHead{margin:14px 0 4px;padding:8px 10px;border-left:3px solid var(--yellow,#ffc400);border-radius:0 8px 8px 0;background:var(--surface,#fff)}.nr .nrSectionHead h2{margin:0;font-size:14px}.nr .nrSectionHead .nrNote{margin:3px 0 0;font-size:9px}.nr .nrSectionHead small{font-size:9px}.nr .nrExpand{margin:6px 0;padding:9px 10px;background:var(--surface,#fff);border:0;border-radius:8px;color:var(--muted,#777);font-size:11px;font-weight:500;align-items:center}.nr .nrChevron{display:inline-block;flex:0 0 7px;width:7px;height:7px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg);margin:0 3px 3px 10px;color:#91958f}.nr .nrChevron.isOpen,.nr details[open]>summary .nrChevron{transform:rotate(225deg);margin-bottom:-3px}.nr .nrNext{flex:0 0 auto;color:inherit;font-weight:400;font-size:16px}.nr .nrPaymentMethods>summary{padding:10px;border-left:3px solid var(--yellow,#ffc400);border-bottom:0;border-radius:0 8px 8px 0;background:var(--surface,#fff);align-items:center}.nr .nrPaymentMethods>summary::-webkit-details-marker{display:none}`;style.textContent+=`.nrDashboard .nrHero{background:#252629;color:#fff;padding:16px;border-radius:14px}.nrHero strong{display:block;color:#ffce55;font-size:28px}.nrMonth,.nrTabs,.nrExports{display:flex;align-items:center;justify-content:space-between;gap:5px;margin:10px 0}.nrMonth button,.nrTabs button,.nrExports button{background:var(--surface,#fff);color:inherit;padding:8px}.nrTabs button[aria-pressed=true]{background:#ffc342;color:#201b13}.nrBox,.nrDashboard details,.nrMonth{border:1px solid var(--line);border-radius:12px;background:var(--surface,#fff);padding:8px 12px;margin:8px 0}.nrTrend{background:var(--yellow-soft,#fff2cf);padding:9px}.nrChart{display:flex;justify-content:space-around;text-align:center}.nrChart div div{display:flex;height:75px;align-items:end;gap:2px}.nrChart i{width:12px;background:#efb322;border-radius:3px}.nrChart i+i{background:#84858b}.nrExports button{flex:1}.nrDashboard details summary{border:0}.nrDashboard summary:after{content:'⌄'}@media print{body,#app,.nrDashboard,#content{height:auto!important;max-height:none!important;overflow:visible!important}#app>header,.bottom,.nrExports,.nrHead button,.nrDates,.nrMonth button{display:none!important}.nrDashboard details{break-inside:auto}}`;document.head.appendChild(style);
})();
