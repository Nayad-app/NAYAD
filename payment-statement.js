/* Supplier statement with owner review of removed invoices. */
(function(){
  'use strict';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=v=>new Intl.NumberFormat('mn-MN',{maximumFractionDigits:2}).format(Number(v)||0)+' ₮';
  const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ulaanbaatar'}).format(new Date());
  const shift=(day,n)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
  const store=()=>window.__nayadActiveStoreId||window.__nayadActiveStore?.id||'';
  const companies=()=>window.__nayadState?.read?.().companies||[];
  const defaults=()=>({from:'',to:'',supplier:'',min:'',max:'',note:'',invoice:'',query:'',kind:'all'});
  const match=(value,q)=>window.NayadSearch.matches(value,q);
  const stamp=v=>v?new Intl.DateTimeFormat('mn-MN',{timeZone:'Asia/Ulaanbaatar',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(v)):'Бүртгэгдээгүй';
  const action=p=>p.kind==='invoice'?'Падаан нэмсэн':p.kind==='change'?({payment_reversed:'Төлбөр буцаасан',delete:'Падаан устгасан',deleted:'Падаан устгасан',draft_deleted:'Ноорог устгасан',cancelled:'Падаан цуцалсан'}[p.action]||'Падаан өөрчилсөн'):'Төлбөр бүртгэсэн';
  let filters=defaults(),tab='statement',scope='',rows=[],busy=false,error='',generation=0,loaded=false,shown=50,totals=null,hasMore=false,asof=null,moreBusy=false,detailGeneration=0;
  function guard(){if(scope!==store()){scope=store();filters=defaults();rows=[];totals=null;hasMore=false;asof=null;moreBusy=false;detailGeneration++;loaded=false;busy=false;error='';generation++;shown=50;}}
  function invalidate(){guard();generation++;detailGeneration++;loaded=false;busy=false;moreBusy=false;rows=[];totals=null;asof=null;hasMore=false;}
  function repaint(){if(typeof page!=='undefined'&&page==='payments'&&typeof render==='function')render();}
  function supplierName(id){return companies().find(c=>String(c.supabase_supplier_id)===String(id))?.name||'Нийлүүлэгч';}
  function filterRows(source,f){
    const lower=v=>String(v||'').toLocaleLowerCase().trim();
    return source.filter(p=>(p.kind==='invoice'||((!p.kind||p.kind==='payment')&&p.status==='posted'))&&(!f.from||(p.payment_date||todayOf(p.created_at))>=f.from)&&(!f.to||(p.payment_date||todayOf(p.created_at))<=f.to)&&(!f.supplier||String(p.supplier_id)===f.supplier)&&
      (!f.kind||f.kind==='all'||(p.kind||'payment')===f.kind)&&
      (!f.query||match([p.supplier_name||supplierName(p.supplier_id),p.note,p.reference,p.invoice_no,...(p.allocations||[]).map(a=>a.invoices?.invoice_no)].join(' '),f.query))&&
      (f.min===''||Number(p.amount)>=Number(f.min))&&(f.max===''||Number(p.amount)<=Number(f.max))&&
      (!f.note||lower([p.note,p.reference].join(' ')).includes(lower(f.note)))&&
      (!f.invoice||(p.allocations||[]).some(a=>lower(a.invoices?.invoice_no).includes(lower(f.invoice)))));
  }
  function todayOf(v){return v?new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ulaanbaatar'}).format(new Date(v)):'';}
  async function load(append=false){
    guard();if(append&&(busy||moreBusy||!hasMore))return;
    const requested=scope,token=append?generation:++generation,f={...filters};
    if(append)moreBusy=true;else{rows=[];totals=null;asof=null;hasMore=false;busy=true;loaded=true;shown=50;detailGeneration++;}
    error='';repaint();
    try{
      const client=window.nayadSupabase||window.sb;if(!requested||!client)throw new Error('Дэлгүүрийн мэдээлэл ачаалагдаагүй байна.');
      const {data,error:failure}=await client.rpc('statement_page',{p_store:requested,p_filters:f,p_offset:append?rows.length:0,p_asof:append?asof:null});
      if(failure)throw failure;
      if(token!==generation||requested!==store())return;
      if(!data||!Array.isArray(data.rows)||!data.totals)throw new Error('Хуулгын хариу бүрэн ирсэнгүй.');
      rows=append?rows.concat(data.rows):data.rows;totals=data.totals;hasMore=!!data.has_more;asof=data.asof;shown=rows.length;
    }catch(e){if(token===generation&&requested===store()){if(append)window.toast?.('Дараагийн хуулгыг ачаалж чадсангүй. Дахин оролдоно уу.');else error='Хуулга ачаалж чадсангүй. '+(e.message||'Дахин оролдоно уу.');}}
    finally{if(token===generation&&requested===store()){busy=false;moreBusy=false;repaint();}}
  }
  async function openDetails(id){
    guard();if(!rows.some(p=>p.id===id))return;
    const requested=scope,token=++detailGeneration;
    modal('<div class="row"><h2>Гүйлгээний дэлгэрэнгүй</h2><button class="secondary" onclick="closeSheet()" aria-label="Хаах">×</button></div><p role="status">Мэдээлэл ачаалж байна…</p>');
    const dialog=document.querySelector?.('.statementDialog');
    try{
      const {data,error:failure}=await (window.nayadSupabase||window.sb).rpc('statement_detail',{p_store:requested,p_id:id});
      if(token!==detailGeneration||requested!==store()||(dialog&&(!dialog.isConnected||document.getElementById('modal')?.classList.contains('hide'))))return;
      if(failure)throw failure;if(!data)throw new Error('Бүртгэл олдсонгүй.');
      const index=rows.findIndex(p=>p.id===id);if(index<0)return;rows[index]={...rows[index],...data};activityDetails(id);
    }catch(e){if(token===detailGeneration&&requested===store())modal('<div class="row"><h2>Гүйлгээний дэлгэрэнгүй</h2><button class="secondary" onclick="closeSheet()" aria-label="Хаах">×</button></div><p role="alert">'+esc(e.message||'Мэдээлэл ачаалж чадсангүй.')+'</p>');}
  }
  function tabs(){guard();return ''; }
  function select(value){guard();tab='statement';return load();}
  function html(){
    guard();if(!loaded&&!busy)setTimeout(()=>{if(tab==='statement'&&!loaded)load();},0);
    const result=rows;
    const active=filters.min!==''||filters.max!==''||filters.from||filters.to||filters.query||filters.supplier;
    return `<section class="statement">
      <div class="statementFilterChips">${[['from','Эхлэх'],['to','Дуусах'],['min','Доод дүн'],['max','Дээд дүн'],['supplier','Нийлүүлэгч'],['query','Хайлт']].filter(([k])=>filters[k]&&!(k==='kind'&&filters[k]==='all')).map(([k,label])=>`<button type="button" class="secondary" aria-label="${label} шүүлтүүрийг арилгах" onclick="NayadStatement.resetFilter('${k}')">${label}: ${esc(k==='supplier'?supplierName(filters[k]):k==='kind'?({payment:'Төлбөр',invoice:'Падаан'}[filters[k]]):filters[k])} <span aria-hidden="true">×</span></button>`).join('')}</div>
      <div class="statementToolbar"><div class="statementPresets" role="group" aria-label="Үйлдлийн төрөл">${[['all','Бүгд'],['payment','Төлбөр'],['invoice','Падаан']].map(([k,l])=>`<button class="${filters.kind===k?'primary':'secondary'}" aria-pressed="${filters.kind===k}" onclick="NayadStatement.kind('${k}')">${l}</button>`).join('')}</div><button class="secondary" aria-label="Хайх, шүүх" onclick="NayadStatement.search()"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"/><circle cx="8" cy="6" r="2" fill="var(--surface,#fff)"/><circle cx="16" cy="12" r="2" fill="var(--surface,#fff)"/><circle cx="10" cy="18" r="2" fill="var(--surface,#fff)"/></svg>${active?' •':''}</button></div>

      ${filters.supplier?'<button class="secondary full" onclick="NayadStatement.invoices()">Нийлүүлэгчийн бүх падаан →</button>':''}
      <div id="statementResults">${results()}</div></section>`;
  }
  const recordDate=p=>p.payment_date||p.invoice_date||p.after?.invoice_date||todayOf(p.created_at);
  const shortDate=p=>{const d=recordDate(p);return /^\d{4}-\d{2}-\d{2}$/.test(d)?d.slice(5).replace('-','/'):'—';};
  function typeIcon(p){return `<span class="statementType ${p.kind==='invoice'?'statementTypeInvoice':'statementTypePayment'}" role="img" aria-label="${action(p)}"><svg viewBox="0 0 24 24" aria-hidden="true">${p.kind==='invoice'?'<path d="M6 2h8l5 5v15H6zM14 2v6h5M9 12h7M9 16h7"/>':'<path d="M3 7V5l13-3 2 5M3 7h17v14H3zM20 12h-6v5h6"/><path d="M16 14.5h1"/>'}</svg></span>`;}
  function actorDetails(p){return `<p>Бүртгэсэн ажилтан: ${esc(p.actor_name||'Бүртгэгдээгүй')}</p><p>Бүртгэсэн огноо, цаг: ${esc(stamp(p.created_at))}</p>`;}
  function results(){const result=rows;
    if(busy)return '<div class="card" role="status">Хуулга ачаалж байна…</div>';
    if(error)return `<div class="card" role="alert">${esc(error)}<button class="secondary full" onclick="NayadStatement.reload()">Дахин оролдох</button></div>`;
    const summaries=(filters.kind==='invoice'?['invoice']:filters.kind==='payment'?['payment']:['payment','invoice']).map(kind=>{
      const summary=totals?.[kind]||{count:0,amount:0},sum=summary.amount;
      return `<div class="statementTotal statementTotal-${kind} ${filters.kind==='all'?'statementTotalCompact':''}"><span class="statementCount">${summary.count} ${kind==='invoice'?'падаан':'гүйлгээ'}</span><span class="sub">${kind==='invoice'?'Нийт падааны дүн':'Нийт дүн'}</span><b>${money(sum)}</b></div>`;
    }).join('');
    return `${summaries}<div class="statementScroll" tabindex="0" role="region" aria-label="Гүйлгээний жагсаалт"><div class="statementRows">${result.slice(0,shown).map(p=>`<button class="statementRow" data-removed="${!!p.removed}" data-id="${esc(p.id)}" onclick="NayadStatement.details(this.dataset.id)">${typeIcon(p)}<time class="statementDate" datetime="${esc(recordDate(p))}" title="${esc(recordDate(p))}">${esc(shortDate(p))}</time><b class="statementSupplier" title="${esc(p.supplier_name||supplierName(p.supplier_id))}">${esc(p.supplier_name||supplierName(p.supplier_id))}</b>${p.removed?'<span class="removedBadge">Устгасан</span>':''}<strong class="statementAmount">${p.amount==null?'—':money(p.amount)}</strong></button>`).join('')||'<div class="card sub">Тохирох бүртгэл олдсонгүй.</div>'}</div>${hasMore?'<button class="secondary full" onclick="NayadStatement.more()" '+(moreBusy?'disabled':'')+'>'+(moreBusy?'Ачаалж байна…':'Цааш харуулах')+'</button>':''}</div>`;
  }
  function updateResults(){const el=document.getElementById('statementResults');if(el){const scroll=el.querySelector?.('.statementScroll')?.scrollTop||0;el.innerHTML=results();const list=el.querySelector?.('.statementScroll');if(list)list.scrollTop=scroll;}}
  function dropdown(open){const el=document.getElementById('statementOptions'),input=document.getElementById('statementQuery');if(!el||!input)return;el.hidden=!open;input.setAttribute('aria-expanded',String(open));if(open)el.innerHTML='<button role="option" onclick="NayadStatement.supplier(\'\')">Бүх нийлүүлэгч</button>'+companies().filter(c=>c.supabase_supplier_id&&match(c.name,filters.query)).sort((a,b)=>a.name.localeCompare(b.name,'mn')).map(c=>`<button role="option" data-id="${esc(c.supabase_supplier_id)}" onclick="NayadStatement.supplier(this.dataset.id)">${esc(c.name)}</button>`).join('');}
  function query(q){filters.query=q;filters.supplier='';shown=50;dropdown(true);return load();}
  function key(e){if(e.key==='Escape'){dropdown(false);return;}if(e.key==='ArrowDown'){e.preventDefault();dropdown(true);document.getElementById('statementOptions')?.querySelector('button')?.focus();}if(e.key==='Enter'){e.preventDefault();dropdown(false);updateResults();}}
  function options(query){const q=query.trim().toLocaleLowerCase();return '<option value="">Бүх нийлүүлэгч</option>'+companies().filter(c=>c.supabase_supplier_id&&(c.name||'').toLocaleLowerCase().includes(q)).sort((a,b)=>(a.name||'').localeCompare(b.name||'','mn')).map(c=>`<option value="${esc(c.supabase_supplier_id)}" ${String(c.supabase_supplier_id)===filters.supplier?'selected':''}>${esc(c.name)}</option>`).join('');}
  function suppliers(q){const el=document.getElementById('statementSupplier');if(el)el.innerHTML=options(q);}
  function supplier(id){guard();filters.supplier=id;filters.query='';shown=50;return load();}
  function dates(){const from=document.getElementById('statementFrom').value,to=document.getElementById('statementTo').value;if(from&&to&&from>to){window.toast?.('Эхлэх огноо дуусах огнооноос хойш байж болохгүй.');return;}filters.from=from;filters.to=to;return load();}
  function resetFilter(key){
    if(!['from','to','min','max','supplier','query','kind'].includes(key))return;
    filters[key]=key==='kind'?'all':'';shown=50;
    return load();
  }
  function preset(days){filters.from=shift(today(),1-days);filters.to=today();load();}
  function modal(content){window.sheet(`<div class="statementDialog" role="dialog" aria-modal="true" aria-label="Гүйлгээний мэдээлэл">${content}</div>`);document.getElementById('modal')?.classList.add('statementReadModal');document.getElementById('sheet')?.classList.add('invoiceFormSheet');}
  function search(){
    guard();
    modal(`<form class="statementFilterForm" onsubmit="event.preventDefault();NayadStatement.apply()"><div class="row"><h2>Шүүлтүүр</h2><button type="button" class="secondary" onclick="closeSheet()" aria-label="Хаах">×</button></div>
      <div class="field"><label for="stQuery">Нэр, гүйлгээний утгаар хайх</label><div class="statementClearField"><input id="stQuery" type="search" autocomplete="off" aria-controls="stSupplierOptions" aria-expanded="false" data-supplier="${esc(filters.supplier)}" oninput="NayadStatement.suggestSuppliers()" placeholder="Нэр, утга, падааны дугаар" value="${esc(filters.supplier?supplierName(filters.supplier):filters.query)}"><button type="button" aria-label="Хайлтыг арилгах" onclick="NayadStatement.clearSupplierQuery()">×</button></div><div id="stSupplierOptions" hidden aria-label="Тохирох нийлүүлэгчид"></div></div>
      <h3>Огноо</h3><div class="statementDates">${[['stFrom','Эхлэх огноо',filters.from],['stTo','Дуусах огноо',filters.to]].map(([id,label,value])=>`<div class="field"><label for="${id}">${label}</label><div class="statementClearField"><input id="${id}" type="date" value="${esc(value)}"><button type="button" aria-label="${label} арилгах" onclick="document.getElementById('${id}').value=''">×</button></div></div>`).join('')}</div>
      <h3>Мөнгөн дүн</h3><div class="statementDates">${[['stMin','Доод дүн',filters.min],['stMax','Дээд дүн',filters.max]].map(([id,label,value])=>`<div class="field"><label for="${id}">${label}</label><input id="${id}" inputmode="decimal" value="${esc(value)}" placeholder="₮"></div>`).join('')}</div>
      <div class="actions"><button type="button" class="secondary" onclick="NayadStatement.clear()">Арилгах</button><button type="submit" class="primary">Хайх</button></div></form>`);
  }
  function suggestSuppliers(){
    const input=document.getElementById('stQuery'),list=document.getElementById('stSupplierOptions');if(!input||!list)return;
    input.dataset.supplier='';const q=input.value.trim();list.hidden=!q;input.setAttribute('aria-expanded',String(!!q));
    if(!q){list.innerHTML='';return;}
    const matches=companies().filter(c=>c.supabase_supplier_id&&match(c.name,q)).sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'mn'));
    list.innerHTML=matches.map(c=>`<button type="button" data-id="${esc(c.supabase_supplier_id)}" onclick="NayadStatement.pickSupplier(this.dataset.id)">${esc(c.name)}</button>`).join('')||'<p class="sub">Тохирох нийлүүлэгч алга. Хайх дарж утгаар хайж болно.</p>';
  }
  function pickSupplier(id){
    const c=companies().find(c=>String(c.supabase_supplier_id)===String(id));const input=document.getElementById('stQuery');if(!c||!input)return;
    input.value=c.name;input.dataset.supplier=String(id);input.setAttribute('aria-expanded','false');document.getElementById('stSupplierOptions').hidden=true;
  }
  function clearSupplierQuery(){const input=document.getElementById('stQuery');if(input){input.value='';suggestSuppliers();}}
  function clear(){clearSupplierQuery();for(const id of ['stQuery','stFrom','stTo','stMin','stMax'])document.getElementById(id).value='';const all=document.querySelector?.('input[name="statementKind"][value="all"]');if(all)all.checked=true;}
  async function apply(){
    const value=id=>String(document.getElementById(id)?.value||'').trim();
    const from=value('stFrom'),to=value('stTo'),min=value('stMin').replace(/[,\s₮]/g,''),max=value('stMax').replace(/[,\s₮]/g,'');
    const kind=filters.kind,supplier=document.getElementById('stQuery')?.dataset?.supplier||'',query=supplier?'':value('stQuery');
    if(from&&to&&from>to){window.toast?.('Эхлэх огноо дуусах огнооноос хойш байж болохгүй.');return;}
    if([min,max].some(v=>v!==''&&(!/^\d+(\.\d{1,2})?$/.test(v)||!Number.isFinite(Number(v))))||(min!==''&&max!==''&&Number(min)>Number(max))){window.toast?.('Доод, дээд дүнг зөв оруулна уу.');return;}
    if(!['all','payment','invoice'].includes(kind))return;
    Object.assign(filters,{from,to,min,max,kind,query,supplier,note:'',invoice:''});shown=50;window.closeSheet();
    await load();
  }
  function details(id){guard();const p=rows.find(p=>p.id===id);if(!p)return;modal(`<div class="row"><h2>Гүйлгээний дэлгэрэнгүй</h2><button class="secondary" onclick="closeSheet()" aria-label="Хаах">×</button></div><div class="card"><b>${esc(supplierName(p.supplier_id))}</b><p>${esc(p.payment_date)} · ${esc(p.method||'Бусад')}</p><h2>${money(p.amount)}</h2><p>${esc(p.note||'')}</p><p class="sub">${esc(p.reference||'')}</p>${actorDetails(p)}</div><h3>Холбогдох падаанууд</h3>${p.allocations.map(a=>`<div class="card"><b>${esc(a.invoices?.invoice_no||'Дугааргүй падаан')}</b><p>Төлсөн: ${money(a.cash_amount)}</p>${Number(a.discount_amount)?`<p>Хөнгөлөлт: ${money(a.discount_amount)}</p>`:''}<button class="secondary" data-id="${esc(a.invoice_id)}" onclick="showInvoiceDetails(this.dataset.id)">Падаан харах →</button></div>`).join('')||'<p class="sub">Падаанд хуваарилсан мэдээлэл алга.</p>'}`);}
  function invoices(kind='all'){guard();const c=companies().find(c=>String(c.supabase_supplier_id)===filters.supplier);if(!c)return;const balance=i=>Math.max(Number(i.amount)-Number(i.paid||0),0);const list=(c.invoices||[]).filter(i=>(i.status||'confirmed')==='confirmed'&&(kind==='all'||(kind==='open'?balance(i)>0:balance(i)===0))).slice().sort((a,b)=>Number(balance(a)===0)-Number(balance(b)===0)||String(b.date||'').localeCompare(String(a.date||'')));modal(`<div class="row"><h2>${esc(c.name)}</h2><button class="secondary" onclick="closeSheet()" aria-label="Хаах">×</button></div><div class="statementPresets">${[['all','Бүгд'],['open','Үлдэгдэлтэй'],['paid','Төлөгдсөн']].map(([key,label])=>`<button class="${kind===key?'primary':'secondary'}" onclick="NayadStatement.invoices('${key}')">${label}</button>`).join('')}</div>${list.map(i=>`<button class="card statementRow" data-id="${esc(i.id)}" onclick="showInvoiceDetails(this.dataset.id)"><div><b>${esc(i.no||'Дугааргүй')}</b><small>${esc(i.date)}</small></div><strong>${balance(i)>0?money(balance(i)):'Төлөгдсөн'}</strong></button>`).join('')||'<p class="sub">Падаан алга.</p>'}`);}
  function reviewDetails(p,confirm=false){
    if(!window.__nayadCan?.('invoices','owner'))return;
    const id=esc(p.entity_id);
    modal(`<div class="row"><h2>Устгасан падаан</h2><button class="secondary" onclick="closeSheet()">×</button></div>
      <div class="row"><b>${esc(p.supplier_name)}</b><b>${money(p.amount)}</b></div>
      <div class="reviewInfo"><span>Бүртгэсэн</span><b>${esc(p.actor_name||'—')}</b><span>Устгасан</span><b>${esc(p.removed_by||'—')} · Менежер</b><span>Огноо</span><b>${esc(stamp(p.removed_at))}</b><span>Шалтгаан</span><b>${esc(p.reason)}</b></div>
      ${confirm?'<p class="redText">Падаан болон зургийг бүрмөсөн устгах уу? Сэргээх боломжгүй.</p>':`<button class="secondary full" onclick="viewInvoiceImages('${id}')">Падааны зураг үзэх</button>`}
      <button class="primary full" onclick="NayadStatement.review('${id}','${confirm?'back':'restore'}')">${confirm?'Болих':'Сэргээх'}</button>
      <button class="invoiceDeleteButton full" onclick="NayadStatement.review('${id}','${confirm?'purge':'ask'}')">Бүрмөсөн устгах</button>`);
  }
  let reviewing=false;
  async function review(id,action){
    guard();const p=rows.find(row=>row.removed&&row.entity_id===id);
    if(!p||reviewing||!window.__nayadCan?.('invoices','owner'))return;
    if(action==='ask'||action==='back')return reviewDetails(p,action==='ask');
    const sid=store(),client=window.nayadSupabase||window.sb;
    reviewing=true;
    try{
      const {data,error}=await client.rpc('review_invoice',{p_store:sid,p_invoice:id,p_action:action});
      if(error)throw error;
      let warning=false;
      if(action==='purge'&&data?.storage_paths?.length){
        try{const res=await client.storage.from('invoice-images').remove(data.storage_paths);warning=!!res.error||res.data?.length!==data.storage_paths.length;}catch{warning=true;}
      }
      if(sid!==store())return;
      window.closeSheet();invalidate();
      await Promise.allSettled([load(),window.__nayadStartCloudSync?.({reason:'invoice-review',force:true})]);
      if(sid===store())window.toast?.(warning?'Падаан устлаа. Зарим зургийг устгаж чадсангүй.':action==='restore'?'Падааныг сэргээж өглөгт нэмлээ.':'Падааныг бүрмөсөн устгалаа.');
    }catch(e){if(sid===store())window.toast?.(e.message||'Дахин оролдоно уу.');}
    finally{reviewing=false;}
  }
  const reviewStyle=document.createElement('style');
  reviewStyle.textContent=`.statement .statementRow[data-removed=true]{grid-template-columns:18px 34px minmax(0,1fr) auto auto;gap:4px}
    .statementRow[data-removed=true] .statementType{color:var(--red,#bd3434)!important}
    .statementRow[data-removed=true] .statementAmount{text-decoration:line-through;color:var(--muted,#777)}
    .removedBadge{background:#fce7e7;color:#922020;padding:3px 5px;border-radius:12px;font-size:10px}
    .nightMode .removedBadge{background:#482626;color:#ffb9b9}
    .reviewInfo{display:grid;grid-template-columns:auto 1fr;gap:12px 20px;margin:18px 0;overflow-wrap:anywhere}
    .reviewInfo span{color:var(--muted)}.statementDialog .full{margin-top:10px}`;
  document.head.appendChild(reviewStyle);
  function activityDetails(id){guard();const p=rows.find(p=>p.id===id);if(!p)return;if(p.kind==='payment')return details(id);
    if(p.removed)return reviewDetails(p);
    const fields={amount:'Дүн',invoice_no:'Падааны дугаар',invoice_date:'Падааны огноо',due_date:'Төлөх хугацаа',note:'Тэмдэглэл',status:'Төлөв',discount_percent:'Хөнгөлөлт (%)',discount_deadline:'Хөнгөлөлтийн хугацаа',image_url:'Зураг',supplier_id:'Нийлүүлэгч'};
    const value=(k,v)=>v==null||v===''?'Хоосон':k==='amount'?money(v):k==='image_url'?'Зурагтай':k==='supplier_id'?supplierName(v):({draft:'Ноорог',confirmed:'Баталгаажсан',cancelled:'Цуцалсан'}[v]||String(v));
    const changes=Object.keys(fields).filter(k=>p.before&&p.after&&JSON.stringify(p.before[k])!==JSON.stringify(p.after[k]));
    modal(`<div class="row"><h2>${action(p)}</h2><button class="secondary" onclick="closeSheet()">×</button></div><div class="card"><b>${esc(p.supplier_name||supplierName(p.supplier_id))}</b><h2>${p.amount==null?'Дүн бүртгэгдээгүй':money(p.amount)}</h2><p>Падаан: ${esc(p.invoice_no||'Дугааргүй')}</p><p>Падааны огноо: ${esc(recordDate(p)||'Бүртгэгдээгүй')}</p>${actorDetails(p)}${p.kind==='invoice'?`<button class="secondary full" data-id="${esc(p.entity_id||p.invoice_id||String(p.id).replace(/^invoice:/,''))}" onclick="viewInvoiceImages(this.dataset.id)">Падааны зураг үзэх</button>`:''}</div>${changes.map(k=>`<div class="card"><b>${fields[k]}</b><p>${esc(value(k,p.before[k]))} → ${esc(value(k,p.after[k]))}</p></div>`).join('')}${p.kind==='change'&&!p.before?'<p class="sub">Өмнөх утга хадгалагдаагүй.</p>':''}`);
  }
  window.NayadStatement={review,invalidate,tabs,html,select,isActive:()=>tab==='statement',search,clear,apply,suggestSuppliers,pickSupplier,clearSupplierQuery,suppliers,supplier,dates,preset,resetFilter,details:openDetails,invoices,reload:()=>load(),query,key,toggle(){const el=document.getElementById('statementOptions');dropdown(el?.hidden);},resetQuery(){filters.query='';filters.supplier='';return load();},kind(k){if(!['all','payment','invoice'].includes(k))return;filters.kind=k;return load();},more(){return load(true);},filterRows};
  document.addEventListener?.('click',e=>{if(!e.target.closest?.('.statementCombo'))dropdown(false);});
  const extra=document.createElement('style');extra.textContent='.statementComboRow{display:flex;gap:8px;margin:10px 0}.statementCombo{position:relative;flex:1;min-width:0}.statementInput{display:flex;align-items:center;border:1px solid var(--line);border-radius:12px;background:var(--surface,#fff);padding-left:10px}.statement .statementInput input{border:0;min-width:0;padding-left:6px}.statementInput button{padding:10px;background:transparent;color:var(--text,#222)}#statementOptions{position:absolute;top:100%;left:0;right:0;z-index:20;max-height:240px;overflow:auto;background:var(--surface,#fff);border:1px solid var(--line);border-radius:12px;box-shadow:0 8px 20px #0002}#statementOptions button{display:block;width:100%;text-align:left;background:transparent;color:var(--text,#222);padding:13px;border-bottom:1px solid var(--line)}#statementOptions button:focus,#statementOptions button:hover{background:var(--surface-2,#f4f4ef)}.statementRow small.activity-payment{color:#29934b}.statementRow small.activity-invoice{color:#a36f00}.statementRow small.activity-change{color:#416baf}.statementRow strong{display:block;margin-top:5px}.statement>p.sub{font-size:11px}';document.head.appendChild(extra);
  const scrollStyle=document.createElement('style');scrollStyle.textContent=`
#app:has(>main .statement){height:100dvh;min-height:0;overflow:hidden}
#app>main:has(.statement){position:fixed;top:68px;bottom:76px;left:0;right:0;width:100%;max-width:430px;margin:0 auto;display:flex;flex-direction:column;min-height:0;overflow:hidden;padding-bottom:0}
#app>main .paymentHead{flex-shrink:0}
#app>main .statement{display:flex;flex-direction:column;flex:1;min-height:0;width:100%;margin:0 auto;overflow:hidden}
#app .statement> :not(#statementResults){flex-shrink:0}
#app #statementResults{display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden}
#app #statementResults>.statementTotal{flex-shrink:0}
#app .statementScroll{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior-y:contain;-webkit-overflow-scrolling:touch;padding-bottom:12px}
@media(display-mode:standalone) and (max-width:599px){#app>main:has(.statement){bottom:calc(76px + env(safe-area-inset-bottom,0px))}#app:has(>main .statement)>.bottom{position:absolute;bottom:0;left:0;right:0}}
@media(min-width:600px){#app>main:has(.statement){top:72px;bottom:0;left:104px;right:0;width:auto;max-width:none;padding-bottom:16px}}
@media(min-width:1024px){#app>main:has(.statement){top:74px;left:174px}}
`;document.head.appendChild(scrollStyle);
  const style=document.createElement('style');style.textContent=`.statementFilterChips{display:flex;flex-wrap:wrap;gap:6px}.statementFilterChips button{font-size:11px;min-height:36px;overflow-wrap:anywhere;max-width:100%}.statementTabs{display:flex;gap:4px;background:var(--surface-2,#f2f2ef);border-radius:13px;padding:4px;margin:16px 0}.statementTabs button{flex:1;background:transparent;color:var(--text,#222);padding:12px 5px}.statementTabs button.active{background:var(--yellow);color:#111}.statement{max-width:900px;margin:auto}.statement input,.statement select,.statementSearch{box-sizing:border-box;width:100%;min-height:44px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:var(--surface,#fff);color:var(--text,#222);font-size:13px}.statement select{margin-top:7px}.statementSearch{text-align:left;margin-bottom:8px}.statementLabel{display:block;font-size:11px;color:var(--muted);margin:5px 0}.statementDates{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin:10px 0}.statementDates label{min-width:0;color:var(--muted);font-size:11px}.statementDates input{min-width:0;max-width:100%;margin-top:4px}.statement .statementDates>label{display:block;width:100%;max-width:100%}.statement .statementDates input[type="date"]{display:block;appearance:none;-webkit-appearance:none;width:100%;min-width:0;max-width:100%;min-inline-size:0;box-sizing:border-box;overflow:hidden}.statement .statementDates input[type="date"]::-webkit-date-and-time-value{min-width:0;text-align:center}.statement .statementDates input[type="date"]::-webkit-datetime-edit{padding:0;min-width:0}.statementPresets{display:flex;gap:6px;margin:10px 0;flex-wrap:wrap}.statementPresets button{flex:1;padding:10px 5px;font-size:11px}.statementTotal{display:flex;justify-content:space-between;align-items:center;margin:12px 0}.statementTotal b{display:block;font-size:24px;margin-top:5px}.statementTotal>span{font-size:11px;color:var(--muted)}.statementRows{display:grid;gap:9px}.statementRow{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left;background:var(--surface,#fff);color:var(--text,#222);margin-bottom:8px}.statementRow>div{min-width:0}.statementRow b,.statementRow small,.statementRow div>span{display:block;overflow-wrap:anywhere}.statementRow small,.statementRow div>span{font-size:11px;color:var(--muted);margin-top:5px}.statementRow strong{font-size:13px;flex-shrink:0}.statementDialog .statementDates{margin:8px 0}.statementDialog .card{margin:10px 0}.statementDialog h2{font-size:18px}.statementDialog .field{margin:10px 0}.statementDialog .field input{min-height:42px}.statementDialog .actions{position:static;margin:12px 0 0;padding:0;background:transparent}.statementDialog .row>button{flex:0 0 34px;padding:8px}.statementDialog .row h2{overflow-wrap:anywhere}@media(min-width:760px){.statementRows{grid-template-columns:1fr 1fr}}`;document.head.appendChild(style);
  const compact=document.createElement('style');compact.textContent='\n.statement .statementFilterChips:empty{display:none}\n.paymentHead .hello{display:none}\n.paymentHead .name{font-size:24px;margin:0}\n.statement .statementDates{margin:6px 0}\n.statement .statementComboRow,.statement .statementPresets{margin:6px 0}\n.statement>p.sub{margin:5px 0;font-size:10px}\n.statement .statementTotal{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px 8px;padding:10px 0;margin:6px 0;border-bottom:1px solid var(--line);container-type:inline-size}\n.statement .statementTotal b{grid-column:1/-1;font-size:clamp(16px,7cqi,26px);white-space:nowrap;font-variant-numeric:tabular-nums;letter-spacing:-.4px;line-height:1.2;margin:0}\n.statement .statementTotal .statementCount{font-size:11px;white-space:nowrap}\n#app .statement .statementRows,.statement .statementRows{display:block}\n.statement .statementRows .statementRow{border:0;border-bottom:1px solid var(--line,#e6e6e2);border-radius:0;box-shadow:none;background:transparent;padding:10px 0;margin:0;gap:8px;font-weight:400}\n.statement .statementRows .statementRow:last-child{border-bottom:0}\n.statement .statementRow>div{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px 10px;flex:1}\n.statement .statementRow small{grid-column:1/-1;font-size:11px;font-weight:400;margin:0;line-height:1.35}\n.statement .statementRow b{font-size:14px;line-height:1.3}\n.statement .statementRow strong{font-size:14px;line-height:1.3;white-space:nowrap;margin:0;align-self:start}\n.statement .statementRow small[class^="activity-"]{font-weight:500;font-size:10px}\n';compact.textContent+='\n#app main:has(.statement){padding-top:10px}\n#app .paymentHead .name{font-size:20px;line-height:1.2;margin:0}\n.statement .statementDates{margin:5px 0}\n.statement .statementDates input{min-height:32px;height:32px;padding:4px 8px;margin-top:2px}\n.statement .statementComboRow,.statement .statementPresets{margin:5px 0}\n.statement .statementInput input{min-height:34px;height:34px;padding-top:4px;padding-bottom:4px;font-size:12px}\n.statement .statementInput button{min-width:30px;min-height:34px;padding:5px}\n.statement .statementComboRow>button{padding:5px 10px}\n.statement .statementPresets button{min-height:32px;padding:6px 5px}\n.statement .statementTotal{gap:2px 8px;padding:6px 0;margin:4px 0}\n.statement .statementTotal b{font-size:clamp(16px,7cqi,22px)}\n.statement .statementRows .statementRow{display:grid;grid-template-columns:minmax(0,1fr) minmax(125px,44%);gap:8px;padding:7px 0;align-items:start}\n.statement .statementRow>div{display:flex;flex-direction:column;gap:2px;min-width:0}\n.statement .statementRow .statementMoney{text-align:right;align-items:flex-end}\n.statement .statementRow small{font-size:10px;line-height:1.25;overflow-wrap:anywhere}\n.statement .statementRow .statementMoney small{font-size:9px;font-weight:400}\n.statement .statementRow b{font-size:13px;line-height:1.25}\n.statement .statementRow strong{font-size:13px;line-height:1.25;align-self:auto;max-width:100%;white-space:normal;overflow-wrap:anywhere}\n@media(max-width:599px){\n#app:has(.statement)>header{height:46px;min-height:46px}\n#app:has(.statement) .headerMenuButton{height:34px;width:34px;flex-basis:34px}\n}\n';compact.textContent+='\n.statement .statementRows .statementRow{grid-template-columns:18px 34px minmax(0,1fr) auto;column-gap:5px;align-items:center;min-height:38px;padding:8px 0}\n.statement .statementRows .statementRow .statementType{display:block;width:18px;height:20px}\n.statementType svg{display:block;width:18px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}\n.statementType.statementTypePayment{color:#29934b}.statementType.statementTypeInvoice{color:#a36f00}\n.statement .statementRows .statementRow .statementDate{font-size:11px;font-weight:400;color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums}\n.statement .statementRows .statementRow .statementSupplier{font-size:12px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.3}\n.statement .statementRows .statementRow .statementAmount{font-size:12px;white-space:nowrap;overflow-wrap:normal;margin:0;line-height:1.3;text-align:right}\n';compact.textContent+='\n.statementFilterForm h3{font-size:13px;margin:16px 0 6px}\n.statementKinds{display:flex;gap:5px}\n.statementKinds label{position:relative;flex:1;min-width:0}\n.statementKinds input{position:absolute;opacity:0}\n.statementKinds span{display:block;text-align:center;padding:11px 4px;border-radius:12px;background:var(--surface-2,#f2f2ef);font-size:12px;font-weight:700}\n.statementKinds input:checked+span{background:var(--yellow,#ffc400);color:#111}\n.statementKinds input:focus-visible+span{outline:2px solid var(--text);outline-offset:2px}\n.statementClearField{display:flex;align-items:center;min-width:0;border:1px solid var(--line);border-radius:11px}\n.statementDialog .statementClearField input{border:0;min-width:0;width:100%;max-width:100%;appearance:none;-webkit-appearance:none}\n.statementClearField button{flex:0 0 28px;background:transparent;padding:5px;color:var(--muted)}\n.statementFilterForm .statementDates>div{min-width:0}\n.statementFilterForm input{width:100%;max-width:100%;box-sizing:border-box}\n.statementFilterForm .actions{display:grid;grid-template-columns:1fr 1fr;gap:8px}\n';compact.textContent+='.statementToolbar{display:flex;align-items:center;gap:6px;margin:5px 0}.statementToolbar .statementPresets{flex:1;margin:0}.statementToolbar>button{display:flex;align-items:center;justify-content:center;min-height:34px;padding:6px 9px}.statementFilterForm>.field{margin-top:12px}';compact.textContent+='.statement .statementTotal.statementTotalCompact b{font-size:16px;line-height:1.25}.statement .statementTotal.statementTotalCompact{padding:4px 0;margin:3px 0}';compact.textContent+=`.statement .statementTotal{grid-template-columns:auto minmax(0,1fr) auto;column-gap:6px;border-bottom:0;align-items:center}.statement .statementTotal>span,.statement .statementTotal .statementCount{font-size:clamp(8px,2.7cqi,11px);white-space:nowrap;margin:0}.statement .statementTotal .sub{text-align:right}.statement .statementTotal b,.statement .statementTotal.statementTotalCompact b{grid-column:auto;font-size:clamp(10px,3.4cqi,14px);text-align:right;letter-spacing:-.3px}.statement .statementTotal-payment b{color:#29934b}.statement .statementTotal-invoice b{color:#b88600}.statement .statementRows{border-top:1px solid var(--line)}.statement .statementRows .statementRow .statementType{padding:0;margin:0;border:0;align-self:center;line-height:0}`;compact.textContent+='#stSupplierOptions{max-height:180px;overflow:auto;border:1px solid var(--line,#e6e6e2);border-radius:10px;margin-top:4px;background:var(--surface,#fff)}#stSupplierOptions[hidden]{display:none}#stSupplierOptions button{display:block;width:100%;min-height:42px;text-align:left;padding:10px 12px;background:transparent;color:var(--text,#222);border:0;border-bottom:1px solid var(--line,#e6e6e2);border-radius:0;font-size:13px;font-weight:500;overflow-wrap:anywhere}#stSupplierOptions button:last-child{border-bottom:0}#stSupplierOptions button:focus-visible,#stSupplierOptions button:hover{background:var(--surface-2,#f2f2ef)}#stSupplierOptions p{padding:10px;margin:0}';document.head.appendChild(compact);
})();
