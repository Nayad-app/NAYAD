/* NAYAD 1.1 payment center — due-date ledger UI backed only by Supabase. */
(function(){
  if(window.__nayadPaymentCenterV11)return;
  window.__nayadPaymentCenterV11=true;

  let pendingPayment=null;
  let paymentDraft=null;
  const cents=value=>Math.round((Number(value)||0)*100);
  const copyIcon='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="7" width="12" height="14" rx="2"/><path d="M8 3h10a2 2 0 0 1 2 2v12"/></svg>';
  function payableInvoices(company){return (company?.invoices||[]).filter(i=>isConfirmed(i)&&balanceOf(i)>0).sort((a,b)=>String(a.date||a.created_at||'9999').localeCompare(String(b.date||b.created_at||'9999'))||String(a.id).localeCompare(String(b.id)));}
  function paymentPlan(company,value,date,selectedIds=null){
    let left=cents(value),debt=0,limit=0,allLimit=0,discount=0;const allocations=[],rows=[];
    for(const invoice of payableInvoices(company)){
      const balance=cents(balanceOf(invoice)),info=discountInfo(invoice,date),cash=cents(info.cash);
      debt+=balance;allLimit+=cash;
      if(selectedIds&&!selectedIds.has(String(invoice.id)))continue;
      limit+=cash;
      const paid=Math.min(Math.max(left,0),cash),saving=paid===cash&&paid>0?cents(info.saving):0;
      if(paid>0){allocations.push({invoice_id:invoice.id,amount:paid/100});left-=paid;discount+=saving;}
      rows.push({invoice,paid:paid/100,saving:saving/100,remaining:(balance-paid-saving)/100,payableRemaining:Math.max(cash-paid,0)/100});
    }
    return {allocations,rows,debt:debt/100,limit:limit/100,allLimit:allLimit/100,discount:discount/100,excess:Math.max(cents(value)-limit,0)/100};
  }
  const copyButton=key=>`<button type="button" class="pcCopy" aria-label="Хуулах" onclick="copyPaymentField('${key}',this)">${copyIcon}</button>`;
  window.copyPaymentField=async function(key,button){
    if(!paymentDraft||paymentDraft.store!==activeStoreId())return;
    const value=key==='amount'?pendingPayment?.total:key==='reference'?pendingPayment?.reference:(key==='iban'?pendingPayment?.bankIban:pendingPayment?.bankAccount);
    const text=String(value||'').trim();if(!text)return;
    let ok=false;
    try{await navigator.clipboard.writeText(text);ok=true;}catch(_){const input=document.createElement('textarea');input.value=text;input.style.cssText='position:fixed;opacity:0';button.parentElement.appendChild(input);input.select();input.setSelectionRange(0,text.length);try{ok=document.execCommand('copy');}catch(_){}input.remove();button.focus();}
    clearTimeout(button.copyTimer);button.textContent=ok?'Амжилттай хуулагдлаа':'Дахин хуулах';
    button.copyTimer=setTimeout(()=>button.innerHTML=copyIcon,2200);
  };
  let unreadNotifications=[];
  let invoiceEditFiles=[];
  let invoiceDeleteCountdownTimer=null;
  let invoiceDeleteCountdownToken=0;

  function sb(){return window.nayadSupabase||window.sb||null;}
  function state(){return window.__nayadState?.read?.()||{companies:[],payments:[]};}
  function esc(value){return String(value??'').replace(/[&<>'"]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[char]));}
  function amount(value){return new Intl.NumberFormat('mn-MN',{maximumFractionDigits:2}).format(Number(value)||0)+' ₮';}
  function moneyInputValue(value){
    if(typeof window.__nayadParseMoneyInput==='function')return window.__nayadParseMoneyInput(value);
    const parsed=Number(String(value??'').replace(/,/g,''));return Number.isFinite(parsed)?parsed:0;
  }
  // Keep legacy RPCs compatible; the database retains the full ratio precision.
  function onTimeAmount(invoice){
    if(!invoice||!Number(invoice.discount_percent))return 0;
    return Math.round((Number(invoice.amount)-Number(invoice.amount)*Number(invoice.discount_percent)/100)*100)/100;
  }
  function amountDiscount(total,raw){
    if(!String(raw).trim())return 0;
    const cash=Number(String(raw).replace(/,/g,''));
    if(!Number.isFinite(cash)||cash<=0||cash>total||Math.abs(cash*100-Math.round(cash*100))>0.0001)return NaN;
    return (total-cash)/total*100;
  }
  function bindAmountPreview(prefix){
    const update=()=>{
      const total=moneyInputValue(document.getElementById(prefix+'Amount')?.value);
      const raw=document.getElementById(prefix+'Discount')?.value||'';
      const percent=amountDiscount(total,raw),deadline=document.getElementById(prefix+'DiscountDeadline')?.value;
      const hint=document.getElementById(prefix+'DiscountHint');
      if(hint)hint.textContent=raw&&Number.isFinite(percent)&&deadline?`${deadline} хүртэл ${moneyInputText(moneyInputValue(raw))} ₮ · Хэтэрвэл ${moneyInputText(total)} ₮`:'';
    };
    for(const suffix of ['Amount','Discount','DiscountDeadline'])document.getElementById(prefix+suffix)?.addEventListener?.('input',update);
    update();
  }
  function moneyInputText(value){
    if(typeof window.__nayadFormatMoneyInput==='function')return window.__nayadFormatMoneyInput(value);
    return String(value??'');
  }
  function today(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ulaanbaatar'}).format(new Date());}
  function dateLabel(value){if(!value)return 'Хугацаа оруулаагүй';const [y,m,d]=String(value).split('-');return `${y}.${m}.${d}`;}
  function daysBetween(from,to){
    if(!to)return Number.POSITIVE_INFINITY;
    const start=new Date(from+'T00:00:00Z'),end=new Date(to+'T00:00:00Z');
    return Math.round((end-start)/86400000);
  }
  function dueOf(invoice){return invoice.effective_due_date||invoice.due_date||null;}
  function balanceOf(invoice){return Math.max((Number(invoice.amount)||0)-(Number(invoice.paid)||0),0);}
  function isConfirmed(invoice){return (invoice.status||'confirmed')==='confirmed';}
  function notify(message){if(typeof window.toast==='function')window.toast(message);}
  function open(html){if(typeof window.sheet==='function')window.sheet(html);}
  function openPayment(html){open(html);document.getElementById('modal')?.classList?.add?.('paymentFormModal');}
  function close(){if(typeof window.closeSheet==='function')window.closeSheet();}
  function activeStoreId(){return window.__nayadActiveStoreId||window.__nayadActiveStore?.id||null;}
  function companyById(id){return state().companies.find(company=>String(company.id)===String(id))||null;}
  function companyForInvoice(invoiceId){return state().companies.find(company=>(company.invoices||[]).some(invoice=>String(invoice.id)===String(invoiceId)))||null;}
  function invoiceById(invoiceId){const company=companyForInvoice(invoiceId);return company?(company.invoices||[]).find(invoice=>String(invoice.id)===String(invoiceId))||null:null;}
  function setInvoiceDeleteMode(active){
    document.getElementById('modal')?.classList?.toggle?.('invoiceDeleteModal',Boolean(active));
    document.getElementById('sheet')?.classList?.toggle?.('invoiceDeleteSheet',Boolean(active));
  }
  function resetInvoiceDeleteUi(){
    invoiceDeleteCountdownToken++;
    if(invoiceDeleteCountdownTimer!==null){clearInterval(invoiceDeleteCountdownTimer);invoiceDeleteCountdownTimer=null;}
    setInvoiceDeleteMode(false);
  }
  function activeInvoices(){
    return state().companies.flatMap(company=>(company.invoices||[])
      .filter(invoice=>isConfirmed(invoice)&&balanceOf(invoice)>0)
      .map(invoice=>({company,invoice,due:dueOf(invoice),balance:balanceOf(invoice)})));
  }
  function orderedInvoices(){
    const current=today();
    return activeInvoices().sort((a,b)=>{
      const aDays=daysBetween(current,a.due),bDays=daysBetween(current,b.due);
      const aGroup=aDays<0?0:Number.isFinite(aDays)?1:2;
      const bGroup=bDays<0?0:Number.isFinite(bDays)?1:2;
      return aGroup-bGroup||aDays-bDays||String(a.invoice.created_at||a.invoice.date||'').localeCompare(String(b.invoice.created_at||b.invoice.date||''));
    });
  }
  function discountInfo(invoice,onDate=today()){
    const balance=balanceOf(invoice),percent=Number(invoice.discount_percent)||0;
    const eligible=percent>0&&invoice.discount_deadline&&onDate<=invoice.discount_deadline;
    /* The discount belongs to the original invoice, not to every remaining
       balance. Example: 1,500,000 with 3% = 45,000 discount. If 455,000 was
       paid first, the final timely payment is 1,000,000, never 1,013,650. */
    const fullDiscount=Math.round((Number(invoice.amount)||0)*percent)/100;
    const alreadyTaken=Math.max(Number(invoice.discount_taken)||0,0);
    const remainingDiscount=Math.max(fullDiscount-alreadyTaken,0);
    const cash=eligible?Math.max(Math.round((balance-remainingDiscount)*100)/100,0):balance;
    return {eligible,percent,cash,saving:Math.max(balance-cash,0),remainingDiscount};
  }
  // One payable calculation shared by payment entry and home display.
  window.__nayadInvoicePayable=(invoice,onDate)=>discountInfo(invoice,onDate).cash;
  function dueMeta(invoice){
    const due=dueOf(invoice),days=daysBetween(today(),due),negotiated=Array.isArray(invoice.agreements)&&invoice.agreements.length>0;
    if(!due)return {kind:'unknown',label:'Хугацаа оруулаагүй',days,negotiated};
    if(days<0)return {kind:'overdue',label:`${Math.abs(days)} хоног хэтэрсэн`,days,negotiated};
    if(days===0)return {kind:'today',label:'Өнөөдөр',days,negotiated};
    if(days===1)return {kind:'soon',label:'Маргааш',days,negotiated};
    return {kind:days<=7?'soon':'future',label:`${days} хоногийн дараа`,days,negotiated};
  }

  function financeSync(){
    try{
      const next=typeof data!=='undefined'?data:state();
      for(const company of next.companies||[]){
        company.debt=(company.invoices||[]).reduce((sum,invoice)=>sum+(isConfirmed(invoice)?balanceOf(invoice):0),0);
      }
      return next;
    }catch(_){return state();}
  }

  function summaryCard(label,value,count,kind,icon){return `<div class="paySummary ${kind||''}"><span class="paySummaryIcon">${icon}</span><small>${esc(label)}</small><b>${amount(value)}</b><em>${count} баримт</em></div>`;}
  function invoiceRow(item,index){
    const meta=dueMeta(item.invoice),discount=discountInfo(item.invoice);
    const classes=meta.kind==='overdue'?'overdue':meta.kind==='soon'||meta.kind==='today'?'soon':'';
    return `<article class="dueRow ${classes}" role="button" tabindex="0" onclick="window.showInvoiceDetails('${esc(item.invoice.id)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();window.showInvoiceDetails('${esc(item.invoice.id)}')}">
      <div class="dueRank">${index+1}</div>
      <div class="dueCompany"><span class="circle ${esc(item.company.color||'green')}">${esc((item.company.name||'N').slice(0,1).toUpperCase())}</span></div>
      <div class="dueDetails"><b>${esc(item.company.name)}</b><span>${esc(item.invoice.no||'Дугааргүй')}</span><span class="dueExact">Төлөх өдөр ${dateLabel(item.due)}</span><span class="dueState ${meta.kind}">${meta.negotiated?'Тохиролцсон · ':''}${esc(meta.label)}</span></div>
      <div class="dueMoney"><b>${amount(discount.cash)}</b>${discount.eligible?`<span>${amount(discount.saving)} хэмнэнэ</span>`:''}<button class="primary" onclick="event.stopPropagation();window.payment('${esc(item.company.id)}','${esc(item.invoice.id)}')">Төлөх</button>${meta.kind==='overdue'?`<button class="linkButton" onclick="event.stopPropagation();window.showInvoiceAgreement('${esc(item.invoice.id)}')">Тохиролцох</button>`:''}</div>
    </article>`;
  }

  function paymentCenter(){
    return `<div class="paymentHead"><div><div class="hello">Өглөгийн удирдлага</div><div class="name">Гүйлгээний хуулга</div></div></div>${window.NayadStatement?.html()||'<div class="sub">Хуулга ачаалж байна…</div>'}`;
  }

  function reportsV11(){
    if(window.NayadReports)return window.NayadReports.html();
    const rows=orderedInvoices(),current=today();
    const groups=[
      {title:'Хугацаа хэтэрсэн — тохиролцоогүй',items:rows.filter(item=>daysBetween(current,item.due)<0&&!(item.invoice.agreements||[]).length),kind:'overdue'},
      {title:'Төлөх хугацаа ойртсон',items:rows.filter(item=>{const d=daysBetween(current,item.due);return d>=0&&d<=7;}),kind:'soon'},
      {title:'Тохиролцсон төлбөр',items:rows.filter(item=>(item.invoice.agreements||[]).length),kind:'agreement'}
    ];
    return `<div class="hello">Хугацааны тайлан</div><div class="name">Тайлан</div>${groups.map(group=>`<section class="reportGroup"><div class="paymentSectionTitle"><span>${group.title}</span><b>${group.items.length}</b></div>${group.items.length?group.items.map((item,index)=>invoiceRow(item,index)).join(''):`<div class="card sub">Мэдээлэл алга.</div>`}</section>`).join('')}`;
  }

  function companyV11(id){
    const company=companyById(id);if(!company)return;
    financeSync();
    try{selected=company;}catch(_){ }
    const invoices=(company.invoices||[]).filter(invoice=>(invoice.status||'confirmed')!=='draft').sort((a,b)=>{const rank=i=>i.status==='cancelled'?2:Math.max((Number(i.amount)||0)-(Number(i.paid)||0),0)>0?0:1;return rank(a)-rank(b)||String(b.date||b.invoice_date||'').localeCompare(String(a.date||a.invoice_date||''));});
    const content=document.getElementById('content');if(!content)return;
    content.innerHTML=`<button class="back" onclick="page='companies';render()">← Буцах</button><div class="center"><div class="circle ${esc(company.color||'green')}" style="margin:auto;width:48px;height:48px">${esc((company.name||'N').slice(0,1).toUpperCase())}</div><h2 style="margin:8px 0 2px">${esc(company.name)}</h2><div class="bigAmount">${amount(paymentPlan(company,0,today()).limit)}</div><div class="sub">Баталгаажсан нийт өр</div></div>
      <details class="contactDetails"><summary class="sectionTitle"><span>Харилцагчийн мэдээлэл</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 9 7 7 7-7"/></svg></summary><div class="card"><div class="invoice"><div><small>Регистр</small><b>${esc(company.reg||'—')}</b></div></div><div class="invoice"><div><small>Хаяг</small><b>${esc(company.address||'—')}</b></div></div><div class="invoice"><div><small>Худалдааны төлөөлөгч</small><b>${esc(company.sales||'—')}</b></div><div>${typeof tel==='function'?tel(company.salesPhone):''}</div></div><div class="invoice"><div><small>Банк</small><b>${esc(company.bank||'—')}</b></div></div><div class="invoice"><div><small>Дансны дугаар</small><b>${esc(company.bankAccount||'—')}</b></div></div></div>
      </details><div class="sectionTitle">Падаанууд</div><div class="card">${invoices.length?invoices.map(invoice=>{const status=invoice.status||'confirmed',balance=balanceOf(invoice);return `<div class="invoice invoiceClickable" data-cart-invoice="${esc(invoice.id)}" role="button" tabindex="0" onclick="window.showInvoiceDetails('${esc(invoice.id)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();window.showInvoiceDetails('${esc(invoice.id)}')}"><div><small>${esc(invoice.date||'')} · ${esc(invoice.no||'Дугааргүй')}</small><b>${amount(invoice.amount)}</b><span class="invoiceStatus ${status}">${status==='cancelled'?'Цуцалсан':balance?'Төлөх өдөр '+dateLabel(dueOf(invoice)):'Төлөгдсөн'}</span></div><div><span class="${balance?'redText':'greenText'}">${balance?amount(discountInfo(invoice).cash):'Төлөгдсөн'}</span><small class="detailHint">Дэлгэрэнгүй →</small></div></div>`;}).join(''):'<div class="sub">Падаан алга.</div>'}</div>
      <button class="primary full" onclick="invoice('${esc(company.id)}')">＋ Падаан нэмэх</button><button class="secondary full" style="margin-top:8px" onclick="payment('${esc(company.id)}')">Төлбөр бүртгэх</button><button class="secondary full" style="margin-top:8px" onclick="window.editCompany(Number('${esc(company.id)}'))">✎ Мэдээлэл засах</button>`;
  }

  function directPaymentForm(){
    const companies=state().companies.filter(company=>company.status!=='inactive'&&(company.invoices||[]).some(invoice=>isConfirmed(invoice)&&balanceOf(invoice)>0)).sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'mn',{sensitivity:'base'}));
    if(!companies.length){notify('Төлөгдөөгүй падаантай нийлүүлэгч алга.');return;}
    const options=companies.map(company=>`<option value="${esc(company.id)}">${esc(company.name)} — ${amount(paymentPlan(company,0,today()).limit)}</option>`).join('');
    openPayment(`<div class="pcFormHeader"><h2>Төлбөр бүртгэх</h2><button type="button" class="pcFormClose" aria-label="Хаах" onclick="closeSheet()"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div><p class="sub">Төлбөр бүртгэх нийлүүлэгчээ сонгоно уу.</p><div class="field"><label>Нийлүүлэгч</label><select id="directPaymentCompany"><option value="">Нийлүүлэгч сонгох</option>${options}</select></div><div class="actions pcFormActions"><button class="primary" onclick="openSelectedPayment()">Үргэлжлүүлэх</button></div>`);
  }

  function paymentForm(companyId,focusInvoiceId,restore=false){
    if(companyId==null||companyId===''){directPaymentForm();return;}
    const company=companyById(companyId);if(!company){notify('Нийлүүлэгч олдсонгүй.');return;}
    const invoices=payableInvoices(company);
    if(!invoices.length){notify('Төлөгдөөгүй падаан алга.');return;}
    const previous=restore&&paymentDraft?.companyId===company.id&&paymentDraft.store===activeStoreId()?paymentDraft:null;
    const requested=Array.isArray(focusInvoiceId)?focusInvoiceId.map(String):[String(focusInvoiceId)];
    const focused=invoices.filter(i=>requested.includes(String(i.id))),focus=focused[0];
    paymentDraft=previous||{companyId:company.id,store:activeStoreId(),mode:focus?'selected':'fifo',selectedIds:new Set(focused.map(i=>String(i.id))),cartScope:Array.isArray(focusInvoiceId)?window.NayadInvoiceCart?.scope():null};pendingPayment=null;
    const date=paymentDraft.form?.date||today(),plan=paymentPlan(company,0,date,selectionIds());

    openPayment(`<div class="pcFormHeader"><h2>Төлбөр бүртгэх</h2><button type="button" class="pcFormClose" aria-label="Хаах" onclick="closeSheet()"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div><div class="paySupplierCard"><b>${esc(company.name)}</b><span>${esc(company.bank||'Банк сонгоогүй')}</span></div>
      <div class="payTotal"><span>Нийт үлдэгдэл</span><b id="paymentCurrentBalance">${amount(plan.allLimit)}</b></div>
      <div class="pcModes" role="group" aria-label="Төлбөр хуваарилах горим"><button type="button" id="pcModeFifo" onclick="setPaymentMode('fifo')">Эхнээс нь</button><button type="button" id="pcModeSelected" onclick="setPaymentMode('selected')">Падаан сонгох</button></div>
      <div id="pcInvoicePicker" hidden></div>
      <div class="field"><label for="pcAmount">Төлөх дүн</label><div class="pcCopyRow"><input id="pcAmount" data-money-input inputmode="decimal" autocomplete="off" value="${moneyInputText(paymentDraft.form?.amount??plan.limit)}" oninput="recalculatePaymentTotal()"></div></div>
      <p class="sub" id="pcModeHint"></p>
      <div id="pcWarning" class="agreementWarning" role="status" hidden></div>
      <button type="button" id="pcAdjust" class="secondary full" hidden onclick="adjustPaymentAmount()">Нийт төлөх дүнгээр тааруулах</button>
      <details open id="pcBreakdown"><summary>Төлбөрийн задаргаа</summary><div id="allocationList"></div></details>
      <div class="payTotal"><span>Төлсний дараах үлдэгдэл</span><b id="paymentCenterTotal">${amount(plan.debt)}</b></div>
      <div class="field"><label>Төлбөрийн арга</label><select id="pcMethod"><option value="Банк">Дансаар</option><option>Бэлэн мөнгө</option><option>QPay</option><option>Карт</option><option>Бусад</option></select></div>
      <div class="field"><label>Огноо</label><input id="pcDate" type="date" value="${date}" onchange="recalculatePaymentTotal()"></div>
      <div class="field"><label>Тайлбар — заавал биш</label><textarea id="pcNote" maxlength="300"></textarea></div>
      <div class="actions pcFormActions"><button id="pcContinue" class="primary" onclick="reviewPaymentCenter('${esc(company.id)}')">Үргэлжлүүлэх</button></div>`);
    if(paymentDraft.form){document.getElementById('pcMethod').value=paymentDraft.form.method;document.getElementById('pcNote').value=paymentDraft.form.note;}
    const draft=paymentDraft;setTimeout(()=>{if(paymentDraft===draft)window.recalculatePaymentTotal();},0);
  }

  function selectionIds(){return paymentDraft?.mode==='selected'?paymentDraft.selectedIds:null;}
  function draftPlan(value=0){return paymentPlan(companyById(paymentDraft.companyId),value,document.getElementById('pcDate')?.value||today(),selectionIds());}
  function renderPaymentChoices(){
    const picker=document.getElementById('pcInvoicePicker');if(!picker||!paymentDraft)return;
    const selected=paymentDraft.mode==='selected',date=document.getElementById('pcDate')?.value||today();
    for(const [id,active] of [['pcModeFifo',!selected],['pcModeSelected',selected]]){const b=document.getElementById(id);b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));}
    document.getElementById('pcModeHint').textContent=selected?'Зөвхөн сонгосон падаанд, хуучнаас нь эхэлж хасна.':'Падааны огноогоор хуучнаас нь эхэлж хасна.';
    picker.hidden=!selected;if(!selected)return;
    const invoices=payableInvoices(companyById(paymentDraft.companyId));
    picker.innerHTML=`<b>Төлөх падаанаа сонгоно уу</b><p class="sub">Нэг эсвэл хэд хэдийг сонгож болно.</p><div class="pcPickRows">${invoices.map((i,index)=>`<label class="pcPickRow ${paymentDraft.selectedIds.has(String(i.id))?'selected':''}"><input type="checkbox" class="pcInvoiceCheck" data-index="${index}" ${paymentDraft.selectedIds.has(String(i.id))?'checked':''}><span><b>${esc(i.no||'Дугааргүй')}</b><small>${dateLabel(i.date)}</small></span><strong>${amount(discountInfo(i,date).cash)}</strong></label>`).join('')}</div>`;
    picker.querySelectorAll('.pcInvoiceCheck').forEach(check=>check.addEventListener('change',()=>window.selectPaymentInvoice(String(invoices[Number(check.dataset.index)].id),check.checked)));
  }
  window.setPaymentMode=function(mode){
    if(!paymentDraft||paymentDraft.store!==activeStoreId()||!['fifo','selected'].includes(mode))return;
    paymentDraft.mode=mode;pendingPayment=null;window.adjustPaymentAmount();
  };
  window.selectPaymentInvoice=function(id,checked){
    if(!paymentDraft||paymentDraft.store!==activeStoreId()||paymentDraft.mode!=='selected')return;
    if(!payableInvoices(companyById(paymentDraft.companyId)).some(i=>String(i.id)===String(id)))return;
    if(checked)paymentDraft.selectedIds.add(String(id));else paymentDraft.selectedIds.delete(String(id));
    pendingPayment=null;window.adjustPaymentAmount();
  };
  window.backPaymentCenter=function(){if(paymentDraft&&paymentDraft.store===activeStoreId())paymentForm(paymentDraft.companyId,null,true);};

  window.openSelectedPayment=function(){
    const companyId=document.getElementById('directPaymentCompany')?.value||'';
    if(!companyId){notify('Нийлүүлэгч сонгоно уу.');return;}
    window.payment(companyId);
  };
  window.openDirectPayment=function(){window.payment();};

  window.recalculatePaymentTotal=function(){
    const field=document.getElementById('pcAmount');
    if(field&&paymentDraft){
      if(paymentDraft.store!==activeStoreId())return 0;
      renderPaymentChoices();
      const total=moneyInputValue(field.value),plan=draftPlan(total);
      const currentBalance=document.getElementById('paymentCurrentBalance');if(currentBalance)currentBalance.textContent=amount(plan.allLimit);
      const empty=paymentDraft.mode==='selected'&&!plan.rows.length,invalid=total<=0||plan.excess>0||empty;
      document.getElementById('pcContinue').disabled=invalid;
      const warning=document.getElementById('pcWarning');warning.hidden=!plan.excess&&!empty;warning.textContent=empty?'Төлөх падаанаа сонгоно уу.':plan.excess?`${amount(plan.excess)}-өөр илүү байна. ${paymentDraft.mode==='selected'?'Сонгосон падааны':'Хөнгөлөлт тооцсон'} төлөх дүн: ${amount(plan.limit)}.`:'';
      document.getElementById('pcAdjust').hidden=!plan.excess;
      document.getElementById('pcBreakdown').hidden=invalid;
      document.getElementById('allocationList').innerHTML=plan.rows.filter(r=>r.paid>0).map(r=>`<div class="pcAllocation"><b>${esc(r.invoice.no||'Дугааргүй')} · ${dateLabel(r.invoice.date)}</b><strong>${amount(r.paid)}</strong><small>Төлсний дараах үлдэгдэл: ${amount(r.payableRemaining)}</small>${r.saving?`<small>Хөнгөлөлт: ${amount(r.saving)}</small>`:''}</div>`).join('');
      document.getElementById('paymentCenterTotal').textContent=plan.excess?'—':amount(Math.max(plan.allLimit-Math.max(total,0),0));
      return total;
    }
    let total=0;
    document.querySelectorAll('.allocationCheck').forEach(check=>{
      const input=document.querySelector(`.allocationAmount[data-invoice="${check.dataset.invoice}"]`);
      if(input){input.disabled=!check.checked;if(check.checked)total+=Math.max(moneyInputValue(input.value),0);}
    });
    const target=document.getElementById('paymentCenterTotal');if(target)target.textContent=amount(total);
    return total;
  };
  window.adjustPaymentAmount=function(){const input=document.getElementById('pcAmount');if(!input||!paymentDraft)return;input.value=moneyInputText(draftPlan().limit);window.recalculatePaymentTotal();};

  /* Checking an invoice means “pay this invoice in full” by default. The
     amount remains editable, so a partial/manual payment is still possible. */
  window.togglePaymentAllocation=function(check){
    const input=document.querySelector(`.allocationAmount[data-invoice="${check.dataset.invoice}"]`);
    if(check.checked&&input&&Math.max(moneyInputValue(input.value),0)===0){
      input.value=moneyInputText(input.dataset.defaultAmount||0);
    }
    return window.recalculatePaymentTotal();
  };

  window.reviewPaymentCenter=function(companyId){
    const company=companyById(companyId);if(!company)return;
    if(!paymentDraft||paymentDraft.companyId!==company.id||paymentDraft.store!==activeStoreId())return notify('Дэлгүүр өөрчлөгдсөн байна. Дахин нээнэ үү.');
    const entered=moneyInputValue(document.getElementById('pcAmount')?.value),plan=draftPlan(entered);
    if(entered<=0||plan.excess>0){window.recalculatePaymentTotal();return;}
    const allocations=plan.allocations;
    const total=allocations.reduce((sum,item)=>sum+cents(item.amount),0)/100;if(!total){notify('Төлөх дүн оруулна уу.');return;}
    const selectedInvoices=allocations.map(item=>invoiceById(item.invoice_id)).filter(Boolean);
    const discount=allocations.reduce((sum,item,index)=>{const inv=selectedInvoices[index],info=inv?discountInfo(inv,document.getElementById('pcDate')?.value||today()):{saving:0,cash:0};return sum+(Math.abs(item.amount-info.cash)<0.01?info.saving:0);},0);
    pendingPayment={cartScope:paymentDraft.cartScope,settledIds:plan.rows.filter(r=>r.paid>0&&r.payableRemaining<0.005).map(r=>String(r.invoice.id)),store:activeStoreId(),companyId,companyName:company.name,supplierId:company.supabase_supplier_id,allocations,total,discount,date:document.getElementById('pcDate')?.value||today(),method:document.getElementById('pcMethod')?.value||'Бусад',reference:String(company.paymentReference||'').trim()||null,note:document.getElementById('pcNote')?.value.trim()||null,previousDebt:plan.debt,payableBefore:plan.allLimit,bankAccount:company.bankAccount||'',bankIban:company.bankIban||''};
    paymentDraft.form={amount:entered,date:pendingPayment.date,method:pendingPayment.method,note:pendingPayment.note||''};
    const allocationSummary=`<div class="card"><b>${paymentDraft.mode==='selected'?'Сонгосон падааны төлөлт':'Эхнээс нь төлөх'}</b>${plan.rows.filter(r=>r.paid>0).map(r=>`<div class="pcAllocation"><b>${esc(r.invoice.no||'Дугааргүй')} · ${dateLabel(r.invoice.date)}</b><strong>${amount(r.paid)}</strong><small>Үлдэх: ${amount(r.payableRemaining)}</small></div>`).join('')}</div>`;
    const transferRow=(label,value,key)=>`<div class="pcCopyRow"><span>${label}<br><b>${esc(value||'Оруулаагүй')}</b></span>${value?copyButton(key):''}</div>`;
    const transferDetails=`<div class="card pcTransferDetails">${pendingPayment.bankIban?transferRow('IBAN',pendingPayment.bankIban,'iban'):''}${transferRow('Дансны дугаар',pendingPayment.bankAccount,'account')}${transferRow('Гүйлгээний утга',pendingPayment.reference,'reference')}${transferRow('Төлөх дүн',amount(total),'amount')}</div>`;
    openPayment(`<h2>Төлбөр баталгаажуулах</h2><div class="confirmPay"><span>Нийлүүлэгч<b>${esc(company.name)}</b></span><span>Өмнөх өр<b>${amount(pendingPayment.payableBefore)}</b></span><span>Банкнаас төлөх<b>${amount(total)}</b></span>${discount?`<span class="discountLine">Хөнгөлөлтөөр хаагдах<b>${amount(discount)}</b></span>`:''}<span class="newBalance">Төлсний дараах өр<b>${amount(Math.max(pendingPayment.payableBefore-total,0))}</b></span></div>${allocationSummary}${transferDetails}<p class="sub">Төлбөр баталгаажсаны дараа устгахгүй. Алдаа гарвал шалтгаантай буцаалт хийнэ.</p><div class="actions"><button class="secondary" onclick="backPaymentCenter()">Буцах</button><button id="commitPaymentBtn" class="primary" onclick="commitPaymentCenter()">Баталгаажуулах</button></div>`);
  };

  window.commitPaymentCenter=async function(){
    const payment=pendingPayment;if(!payment)return;
    if(payment.cartScope&&payment.cartScope!==window.NayadInvoiceCart?.scope())return notify('Хэрэглэгч эсвэл дэлгүүр өөрчлөгдсөн байна. Дахин нээнэ үү.');
    if(window.__nayadCriticalOperation==='payment-v11')return;
    if(payment.store!==activeStoreId())return notify('Дэлгүүр өөрчлөгдсөн байна. Дахин нээнэ үү.');
    const button=document.getElementById('commitPaymentBtn');if(button){button.disabled=true;button.textContent='Бүртгэж байна...';}
    window.__nayadCriticalOperation='payment-v11';
    try{
      if(!payment.supplierId)throw new Error('Нийлүүлэгчийн cloud дугаар олдсонгүй.');
      const paymentId=crypto.randomUUID();
      const {data:result,error}=await sb().rpc('post_supplier_payment_v11',{
        p_payment_id:paymentId,p_supplier_id:payment.supplierId,p_amount:payment.total,
        p_payment_date:payment.date,p_method:payment.method,p_note:payment.note,
        p_reference:payment.reference,p_allocations:payment.allocations
      });
      if(error)throw error;
      const row=Array.isArray(result)?result[0]:result;
      pendingPayment=null;close();
      window.NayadInvoiceCart?.settled(payment.cartScope,payment.settledIds);
      notify(`Төлбөр бүртгэгдлээ. Үлдэгдэл: ${amount(row?.remaining_balance)}`);
      await window.__nayadStartCloudSync?.({reason:'payment-v11-posted',force:true});
      try{page='payments';render();}catch(_){ }
      if(payment.cartScope&&window.NayadInvoiceCart?.scope()===payment.cartScope)window.NayadInvoiceCart.open();
    }catch(error){console.error('Payment center commit:',error);notify(error?.message||'Төлбөр бүртгэхэд алдаа гарлаа.');if(button){button.disabled=false;button.textContent='Баталгаажуулах';}}
    finally{if(window.__nayadCriticalOperation==='payment-v11')delete window.__nayadCriticalOperation;}
  };

  async function postedPaymentsForInvoice(invoiceId){
    const client=sb();if(!client)return [];
    const {data,error}=await client.from('payment_allocations')
      .select('payment_id,cash_amount,discount_amount,payments!inner(id,payment_date,amount,method,note,reference,status)')
      .eq('invoice_id',invoiceId)
      .eq('payments.status','posted');
    if(error)throw error;
    return (data||[]).filter(row=>row?.payments?.status==='posted');
  }

  function paymentReversalRows(rows,invoiceId){
    if(!rows.length)return `<div class="agreementInfo" style="margin-top:10px">Энэ бол хуучин төлбөр тул автоматаар буцаах боломжгүй байна.</div>`;
    return `<div class="paymentSectionTitle" style="margin-top:16px"><span>ОРСОН ТӨЛБӨР</span><small>Төлбөрийн түүх</small></div>${rows.map(row=>{const payment=row.payments||{},cash=Number(row.cash_amount)||0,discount=Number(row.discount_amount)||0;return `<div class="card" style="margin-bottom:8px"><div class="row"><div><b>${amount(cash)}${discount?` + ${amount(discount)} хөнгөлөлт`:''}</b><span class="sub">${dateLabel(payment.payment_date)} · ${esc(payment.method||'Бусад')}</span></div><button class="secondary" onclick="window.showPaymentReversal('${esc(payment.id||row.payment_id)}','${esc(invoiceId)}')">Буцаах</button></div></div>`;}).join('')}`;
  }

  window.showInvoiceDetails=async function(invoiceId){
    resetInvoiceDeleteUi();
    const invoice=invoiceById(invoiceId),company=companyForInvoice(invoiceId);if(!invoice||!company)return;
    const status=invoice.status||'confirmed',balance=balanceOf(invoice),discount=Number(invoice.discount_percent)||0;
    const paid=Number(invoice.paid)||0;
    let postedPayments=[];
    if(paid){try{postedPayments=await postedPaymentsForInvoice(invoiceId);}catch(error){console.warn('Invoice payment history:',error);}}
    open(`<div class="row"><h2>Падааны дэлгэрэнгүй</h2><button class="secondary" aria-label="Хаах" onclick="closeSheet()">×</button></div>
      <div class="invoiceDetailCard"><b>${esc(company.name)}</b><span>${esc(invoice.no||'Дугааргүй')}</span><div class="detailGrid"><small>Падааны огноо<b>${dateLabel(invoice.date)}</b></small><small>Төлөх хугацаа<b>${dateLabel(dueOf(invoice))}</b></small><small>Нийт дүн<b>${amount(invoice.amount)}</b></small><small>Үлдэгдэл<b class="${balance?'redText':'greenText'}">${amount(discountInfo(invoice).cash)}</b></small></div>${paid?`<div class="paidSummary"><span>Төлсөн дүн</span><b>${amount(paid)}</b></div>`:''}${discount?`<div class="agreementInfo">Хугацаандаа төлбөл ${amount(onTimeAmount(invoice))}${invoice.discount_deadline?' · '+dateLabel(invoice.discount_deadline)+' хүртэл':''}.</div>`:''}${invoice.note?`<div class="invoiceNote"><small>Нэмэлт тэмдэглэл</small><p>${esc(invoice.note)}</p></div>`:''}${Number(invoice.image_count)||invoice.image_url?`<button class="secondary full invoiceImageButton" onclick="window.viewInvoiceImages('${esc(invoice.id)}')">▧ Падааны зураг үзэх</button>`:''}</div>
      ${status==='confirmed'?`<p class="sub">Падааны мэдээллийг хүссэн үедээ засна. Өмнө бүртгэсэн төлбөр өөрчлөгдөхгүй.</p><div class="invoiceDetailActions"><button class="primary" onclick="window.editConfirmedInvoice('${esc(invoice.id)}')">✎ Падаан засах</button><button class="invoiceDeleteButton" data-delete-invoice="${esc(invoice.id)}" onclick="window.showInvoiceDeleteConfirm('${esc(invoice.id)}')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg><span>Устгах</span></button></div>`:`<div class="agreementWarning"><b>Засах боломжгүй</b><span>Цуцалсан падааныг засах боломжгүй.</span></div><button class="invoiceDeleteButton full invoiceDeleteStandalone" data-delete-invoice="${esc(invoice.id)}" onclick="window.showInvoiceDeleteConfirm('${esc(invoice.id)}')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg><span>Падаан устгах</span></button>`}
      ${paid?paymentReversalRows(postedPayments,invoiceId):''}
      `);
    document.getElementById('modal')?.classList.add('invoiceDetailModal');
    window.__nayadRouter?.openInvoice?.(invoiceId);
  };

  // The server rechecks ownership, membership and payment history under a row lock.
  window.__nayadCanDeleteInvoice=function(invoiceId){
    if(window.__nayadCan?.('invoices','owner'))return true;
    const invoice=invoiceById(invoiceId),uid=window.__nayadUser?.id;
    return Boolean(uid&&invoice&&(invoice.status||'confirmed')==='confirmed'&&window.__nayadActiveStore?.role==='manager'
      &&window.__nayadCan?.('invoices','edit')&&invoice.created_by===uid
      &&Number(invoice.paid)===0&&!Number(invoice.discount_taken));
  };

  window.showInvoiceDeleteConfirm=function(invoiceId){
    const invoice=invoiceById(invoiceId),company=companyForInvoice(invoiceId);if(!invoice||!company)return;
    resetInvoiceDeleteUi();
    open(`<div class="invoiceDeleteIcon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg></div><h2>Падаан устгах уу?</h2><div class="invoiceDeleteSummary"><span>${esc(invoice.no||'Дугааргүй')}</span><b>${amount(invoice.amount)}</b></div>${window.__nayadActiveStore?.role==='manager'?`<p>Падаан өглөгөөс хасагдана. Дэлгүүрийн эзэн сэргээх эсвэл бүрмөсөн устгах боломжтой.</p><textarea id="invoiceRemovalReason" class="full" maxlength="300" placeholder="Устгах шалтгаан *" aria-label="Устгах шалтгаан" required></textarea>`:`<p class="invoiceDeleteWarning">Энэ падаан болон түүнтэй холбоотой зураг, төлбөр, засварын түүх бүрмөсөн устна.</p><b class="invoiceDeleteIrreversible">Буцаах боломжгүй.</b>`}<div class="actions"><button class="secondary" onclick="window.cancelInvoiceDelete('${esc(invoice.id)}')">Болих</button><button id="confirmInvoiceDeleteBtn" data-delete-invoice="${esc(invoice.id)}" class="invoiceDeleteConfirmButton" disabled onclick="window.deleteInvoiceWithHistory('${esc(invoice.id)}')">УСТГАХ (2)</button></div>`);
    setInvoiceDeleteMode(true);
    const token=++invoiceDeleteCountdownToken;
    let remaining=2;
    invoiceDeleteCountdownTimer=setInterval(()=>{
      if(token!==invoiceDeleteCountdownToken){clearInterval(invoiceDeleteCountdownTimer);invoiceDeleteCountdownTimer=null;return;}
      remaining--;
      const button=document.getElementById('confirmInvoiceDeleteBtn');
      if(remaining>0){if(button)button.textContent=`УСТГАХ (${remaining})`;return;}
      clearInterval(invoiceDeleteCountdownTimer);invoiceDeleteCountdownTimer=null;
      if(button){button.disabled=false;button.textContent='УСТГАХ';}
    },1000);
  };

  window.cancelInvoiceDelete=function(invoiceId){resetInvoiceDeleteUi();window.showInvoiceDetails(invoiceId);};

  function removeInvoiceFromLocalState(invoiceId){
    try{
      const next=typeof data!=='undefined'?data:state();
      for(const company of next.companies||[]){
        company.invoices=(company.invoices||[]).filter(invoice=>String(invoice.id)!==String(invoiceId));
      }
      financeSync();
    }catch(error){console.warn('Invoice local cleanup:',error);}
  }

  window.deleteInvoiceWithHistory=async function(invoiceId){
    const invoice=invoiceById(invoiceId),company=companyForInvoice(invoiceId);if(!invoice||!company)return;
    if(window.__nayadCriticalOperation){notify('Өмнөх үйлдэл дууссаны дараа дахин оролдоно уу.');return;}
    const review=window.__nayadActiveStore?.role==='manager';
    const reason=document.getElementById('invoiceRemovalReason')?.value?.trim();
    if(review&&!reason)return notify('Устгах шалтгаанаа бичнэ үү.');
    const button=document.getElementById('confirmInvoiceDeleteBtn');if(button){button.disabled=true;button.textContent='Устгаж байна...';}
    const operationToken='invoice-delete:'+crypto.randomUUID(),storeId=activeStoreId(),companyId=company.id;
    window.__nayadCriticalOperation=operationToken;
    let remoteComplete=false,storageCleanupFailed=false;
    try{
      const {data:result,error}=review
        ?await sb().rpc('review_invoice',{p_store:storeId,p_invoice:invoiceId,p_action:'remove',p_reason:reason})
        :await sb().rpc('delete_invoice_with_history',{p_invoice_id:invoiceId});
      if(error)throw error;
      remoteComplete=true;
      const row=Array.isArray(result)?result[0]:result;
      const paths=review?[]:[...(Array.isArray(row?.storage_paths)?row.storage_paths:[]),...(Array.isArray(invoice.image_paths)?invoice.image_paths:[]),invoice.image_path].filter(Boolean);
      try{await removeInvoiceStoragePaths(paths);}catch(error){storageCleanupFailed=true;console.warn('Deleted invoice image cleanup:',error);}
      window.NayadStatement?.invalidate?.();
      if(activeStoreId()!==storeId)return;
      removeInvoiceFromLocalState(invoiceId);
      resetInvoiceDeleteUi();close();
      try{await window.__nayadStartCloudSync?.({reason:'invoice-deleted',force:true});}catch(error){console.warn('Invoice delete refresh:',error);}
      if(String(activeStoreId()||'')===String(storeId||'')&&companyById(companyId))window.company(companyId);
      else try{render();}catch(_){ }
      notify(review?'Падааныг өглөгөөс хаслаа. Эзэн хянах боломжтой.':storageCleanupFailed?'Падаан устлаа. Зарим зургийг цэвэрлэхэд алдаа гарлаа.':'Падаан болон холбогдох түүх устгагдлаа.');
    }catch(error){
      console.error('Invoice delete:',error);
      notify(error?.message||'Падаан устгахад алдаа гарлаа.');
      if(button&&!remoteComplete){button.disabled=false;button.textContent='УСТГАХ';}
    }finally{if(window.__nayadCriticalOperation===operationToken)delete window.__nayadCriticalOperation;}
  };

  window.showPaymentReversal=function(paymentId,invoiceId){
    if(!paymentId)return notify('Төлбөрийн дугаар олдсонгүй.');
    open(`<h2>Төлбөр буцаах</h2><div class="agreementWarning"><b>Анхаар</b><span>Энэ гүйлгээг бүхэлд нь буцаана. Нэг төлбөр олон падаанд хуваарилагдсан бол тэдгээрийн дүн мөн сэргэнэ. Буцаалтын түүх устахгүй.</span></div><div class="field"><label>Буцаалтын шалтгаан</label><textarea id="paymentReversalReason" maxlength="300" placeholder="Жишээ: Буруу падаанд төлбөр хуваарилсан"></textarea></div><div class="actions"><button class="secondary" onclick="window.showInvoiceDetails('${esc(invoiceId)}')">Болих</button><button id="reversePaymentBtn" class="primary" style="background:#D64545;color:#fff" onclick="window.reversePayment('${esc(paymentId)}','${esc(invoiceId)}')">ТӨЛБӨР БУЦААХ</button></div>`);
  };

  window.reversePayment=async function(paymentId,invoiceId){
    const reason=(document.getElementById('paymentReversalReason')?.value||'').trim();
    if(!reason){notify('Буцаалтын шалтгаан оруулна уу.');return;}
    const button=document.getElementById('reversePaymentBtn');if(button){button.disabled=true;button.textContent='Буцааж байна...';}
    window.__nayadCriticalOperation='payment-reversal';
    try{
      const {data,error}=await sb().rpc('reverse_supplier_payment',{p_payment_id:paymentId,p_reason:reason});
      if(error)throw error;
      await window.__nayadStartCloudSync?.({reason:'payment-reversed',force:true});
      try{page='payments';render();}catch(_){ }
      notify(`Төлбөр буцаагдлаа. Үлдэгдэл: ${amount((Array.isArray(data)?data[0]:data)?.remaining_balance)}`);
      await window.showInvoiceDetails(invoiceId);
    }catch(error){console.error('Payment reversal:',error);notify(error?.message||'Төлбөр буцаахад алдаа гарлаа.');if(button){button.disabled=false;button.textContent='ТӨЛБӨР БУЦААХ';}}
    finally{if(window.__nayadCriticalOperation==='payment-reversal')delete window.__nayadCriticalOperation;}
  };

  window.editConfirmedInvoice=function(invoiceId){
    const invoice=invoiceById(invoiceId),company=companyForInvoice(invoiceId);if(!invoice||!company)return;
    if((invoice.status||'confirmed')!=='confirmed'){notify('Цуцалсан падааныг засах боломжгүй.');return;}
    clearInvoiceEditFiles();
    const paid=Number(invoice.paid)||0,balance=balanceOf(invoice),imageCount=Number(invoice.image_count)||(invoice.image_urls||[]).length||(invoice.image_url?1:0);
    open(`<div class="row"><h2 style="margin:0">Падаан засах</h2><button type="button" class="secondary" aria-label="Хаах" onclick="window.cancelInvoiceEdit('${esc(invoice.id)}')">✕</button></div><p class="sub">Падааны мэдээллийг хүссэн үедээ засна.</p><div class="agreementInfo invoiceEditNotice"><b>ⓘ</b><span>Төлсөн мөнгө өөрчлөгдөхгүй. Нийт дүнг төлсөн дүнгээс бага болгох боломжгүй.</span></div><div class="card invoiceEditSupplier"><small>Харилцагч</small><b>${esc(company.name)}</b><span>${esc(invoice.no||'Дугааргүй')}</span></div>
      <div class="field"><label>Падааны нийт дүн</label><input id="reviseInvoiceAmount" data-money-input type="text" inputmode="decimal" autocomplete="off" value="${moneyInputText(Number(invoice.amount)||'')}"></div>
      <div class="invoicePaidGrid"><span>Өмнө төлсөн<b>${amount(paid)}</b></span><span>Одоогийн үлдэгдэл<b>${amount(balance)}</b></span></div>
      <div class="field"><label>Падааны огноо</label><input id="reviseInvoiceDate" type="date" value="${esc(invoice.date||today())}"></div>
      <div class="field"><label>Төлөх хугацаа</label><input id="reviseInvoiceDueDate" type="date" value="${esc(invoice.due_date||'')}"></div>
      <div class="field"><label>Падааны дугаар</label><input id="reviseInvoiceNo" maxlength="120" value="${esc(invoice.no||'')}"></div>
      <div class="field"><label>Хугацаандаа төлбөл (₮) — заавал биш</label><input id="reviseInvoiceDiscount" data-money-input type="text" inputmode="decimal" autocomplete="off" value="${moneyInputText(onTimeAmount(invoice)||'')}"></div>
      <div class="field"><label>Хөнгөлөлтийн эцсийн өдөр — заавал биш</label><input id="reviseInvoiceDiscountDeadline" type="date" value="${esc(invoice.discount_deadline||'')}"></div><div id="reviseInvoiceDiscountHint" class="sub"></div>
      <div class="field"><label>Нэмэлт тэмдэглэл — заавал биш</label><textarea id="reviseInvoiceNote" maxlength="1000" placeholder="Падаантай холбоотой тэмдэглэл">${esc(invoice.note||'')}</textarea></div>
      <div class="field"><label>Падааны зураг</label><div class="invoiceEditImageRow"><span><b id="invoiceEditImageCount" data-count="${imageCount}">${imageCount?`${imageCount} зураг хавсаргасан`:'Зураг хавсаргаагүй'}</b><small>Нэг эсвэл хэд хэдэн зураг сонгоод хадгална уу.</small></span><label class="secondary invoiceEditPicker"><span id="invoiceEditPickerText">Солих</span><input type="file" accept="image/*" multiple onchange="window.selectInvoiceEditFiles(this.files);this.value=''"></label></div><div id="invoiceEditPreviews" class="invoiceEditPreviews"></div></div>
      <div class="actions"><button class="secondary" onclick="window.cancelInvoiceEdit('${esc(invoice.id)}')">Болих</button><button id="saveInvoiceRevisionBtn" class="primary" onclick="window.saveConfirmedInvoiceRevision('${esc(invoice.id)}')">ӨӨРЧЛӨЛТИЙГ ХАДГАЛАХ</button></div>`);
    bindAmountPreview('reviseInvoice');
    document.getElementById('modal')?.classList.add('invoiceFormModal');
    document.getElementById('sheet')?.classList.add('invoiceFormSheet');
  };

  function clearInvoiceEditFiles(){
    for(const item of invoiceEditFiles){if(item.preview)URL.revokeObjectURL(item.preview);}
    invoiceEditFiles=[];
  }

  function renderInvoiceEditPreviews(){
    const target=document.getElementById('invoiceEditPreviews');if(!target)return;
    const count=document.getElementById('invoiceEditImageCount');
    const picker=document.getElementById('invoiceEditPickerText');
    if(count){
      const existing=Number(count.dataset.count)||0;
      count.textContent=invoiceEditFiles.length ? `${invoiceEditFiles.length} шинэ зураг сонгосон` : existing ? `${existing} зураг хавсаргасан` : 'Зураг хавсаргаагүй';
    }
    if(picker)picker.textContent=invoiceEditFiles.length?'Зураг нэмэх':'Солих';
    target.innerHTML=invoiceEditFiles.map((item,index)=>`<div class="invoiceEditPreview"><img src="${esc(item.preview)}" alt="Сонгосон зураг ${index+1}"><button type="button" onclick="window.removeInvoiceEditFile(${index})" aria-label="Зураг хасах">×</button><small>${index+1}</small></div>`).join('');
  }

  window.selectInvoiceEditFiles=function(files){
    if(window.__nayadCriticalOperation)return;
    const images=Array.from(files||[]).filter(file=>String(file.type||'').startsWith('image/'));
    const remaining=20-invoiceEditFiles.length;
    for(const file of images.slice(0,remaining)){
      invoiceEditFiles.push({file,preview:URL.createObjectURL(file)});
    }
    renderInvoiceEditPreviews();
    if(images.length>remaining)notify('Нэг падаанд хамгийн ихдээ 20 зураг оруулна.');
  };

  window.removeInvoiceEditFile=function(index){
    if(window.__nayadCriticalOperation)return;
    const [removed]=invoiceEditFiles.splice(index,1);if(removed?.preview)URL.revokeObjectURL(removed.preview);renderInvoiceEditPreviews();
  };

  window.cancelInvoiceEdit=function(invoiceId){clearInvoiceEditFiles();window.showInvoiceDetails(invoiceId);};

  async function removeInvoiceStoragePaths(paths){
    const clean=Array.from(new Set((paths||[]).filter(Boolean)));if(!clean.length)return;
    const {error}=await sb().storage.from('invoice-images').remove(clean);if(error)throw error;
  }

  window.saveConfirmedInvoiceRevision=async function(invoiceId){
    const invoice=invoiceById(invoiceId),company=companyForInvoice(invoiceId);if(!invoice||!company)return;
    const input=id=>document.getElementById(id)?.value||'';
    const invoiceDate=input('reviseInvoiceDate'),dueDate=input('reviseInvoiceDueDate'),invoiceNo=input('reviseInvoiceNo').trim();
    const invoiceAmount=moneyInputValue(input('reviseInvoiceAmount')),discountPercent=amountDiscount(invoiceAmount,input('reviseInvoiceDiscount'));
    const discountDeadline=input('reviseInvoiceDiscountDeadline')||null,note=input('reviseInvoiceNote').trim()||null,paid=Number(invoice.paid)||0;
    if(!invoiceDate||!dueDate||!Number.isFinite(invoiceAmount)||invoiceAmount<=0){notify('Огноо, төлөх хугацаа болон зөв дүн оруулна уу.');return;}
    if(invoiceAmount<paid){notify(`Нийт дүнг төлсөн ${amount(paid)}-өөс бага болгох боломжгүй.`);return;}
    if(dueDate<invoiceDate){notify('Төлөх хугацаа падааны өдрөөс өмнө байж болохгүй.');return;}
    if(!Number.isFinite(discountPercent)){notify('Хугацаандаа төлөх дүн 0-ээс их, нийт дүнгээс ихгүй байна.');return;}
    if(discountPercent>0&&discountDeadline&&(discountDeadline<invoiceDate||discountDeadline>dueDate)){notify('Хөнгөлөлтийн өдөр падааны огноо болон төлөх хугацааны хооронд байна.');return;}
    if(discountPercent>0&&!discountDeadline){notify('Хөнгөлөлтийн эцсийн өдрийг оруулна уу.');return;}
    if(window.__nayadCriticalOperation){notify('Өмнөх хадгалалт дууссаны дараа дахин оролдоно уу.');return;}
    const button=document.getElementById('saveInvoiceRevisionBtn');if(button){button.disabled=true;button.textContent='Хадгалж байна...';}
    const operationToken='invoice-edit:'+crypto.randomUUID();
    window.__nayadCriticalOperation=operationToken;
    const uploadedPaths=[],newImages=[];let remoteComplete=false;
    try{
      const storeId=activeStoreId(),supplierId=company.supabase_supplier_id||company.id;
      if(!storeId)throw new Error('Идэвхтэй дэлгүүр олдсонгүй.');
      // Snapshot every selected image before uploading or changing the invoice.
      // iOS camera Files can have a preview while their upload body is unavailable.
      const preparedImages=[];
      for(let index=0;index<invoiceEditFiles.length;index++){
        const original=invoiceEditFiles[index].file;
        try{
          const file=typeof window.compressInvoiceImage==='function'?await window.compressInvoiceImage(original):original;
          if(!file||typeof file.arrayBuffer!=='function')throw new Error('Unreadable image');
          const content=await file.arrayBuffer();
          if(!content||!Number.isFinite(content.byteLength)||content.byteLength===0)throw new Error('Empty image');
          preparedImages.push({name:file.name||original.name||'image.jpg',type:file.type||original.type||'image/jpeg',content});
        }catch(error){
          console.warn('Invoice edit image preparation:',error);
          throw new Error(`${index+1}-р зургийг уншиж чадсангүй. Дахин сонгох эсвэл зургийг хасаад хадгална уу.`);
        }
      }
      for(let index=0;index<preparedImages.length;index++){
        const file=preparedImages[index];
        const sourceExtension=(file.name.split('.').pop()||'jpg').toLowerCase();
        const extension=['jpg','jpeg','png','webp','gif','heic','heif'].includes(sourceExtension)?sourceExtension:'jpg';
        const path=`${storeId}/${supplierId}/${invoiceId}/edit-${index+1}-${Date.now()}-${crypto.randomUUID()}.${extension}`;
        /* Track before awaiting: Storage may commit even when its response is lost. */
        uploadedPaths.push(path);
        const {error:uploadError}=await sb().storage.from('invoice-images').upload(path,file.content,{cacheControl:'3600',upsert:false,contentType:file.type});
        if(uploadError)throw uploadError;
        const {data:urlData}=sb().storage.from('invoice-images').getPublicUrl(path);
        const imageUrl=urlData?.publicUrl||'';if(!imageUrl)throw new Error('Зургийн холбоос үүссэнгүй.');
        newImages.push({image_url:imageUrl,image_path:path,page_number:index+1});
      }
      const {error}=await sb().rpc('edit_confirmed_invoice',{p_invoice_id:invoiceId,p_invoice_no:invoiceNo||null,p_invoice_date:invoiceDate,p_due_date:dueDate,p_amount:invoiceAmount,p_discount_percent:discountPercent,p_discount_deadline:discountDeadline,p_note:note,p_images:newImages.length?newImages:null});
      if(error)throw error;
      remoteComplete=true;
      window.NayadStatement?.invalidate?.();
      const oldPaths=Array.isArray(invoice.image_paths)?invoice.image_paths:(invoice.image_path?[invoice.image_path]:[]);
      if(newImages.length&&oldPaths.length){try{await removeInvoiceStoragePaths(oldPaths);}catch(error){console.warn('Old invoice images cleanup:',error);}}
      clearInvoiceEditFiles();
      close();
      try{await window.__nayadStartCloudSync?.({reason:'confirmed-invoice-edited',force:true});}catch(error){console.warn('Invoice edit refresh:',error);}
      try{render();}catch(_){}
      notify('Падааны өөрчлөлт хадгалагдлаа.');
    }catch(error){
      console.error('Invoice edit:',error);
      if(!remoteComplete&&uploadedPaths.length){try{await removeInvoiceStoragePaths(uploadedPaths);}catch(cleanupError){console.warn('Invoice edit compensation:',cleanupError);}}
      notify(remoteComplete?'Падаан хадгалагдсан. Мэдээллээ дахин ачаална уу.':(error?.message||'Падаан засахад алдаа гарлаа.'));if(button&&!remoteComplete){button.disabled=false;button.textContent='ӨӨРЧЛӨЛТИЙГ ХАДГАЛАХ';}
    }
    finally{if(window.__nayadCriticalOperation===operationToken)delete window.__nayadCriticalOperation;}
  };

  window.showInvoiceAgreement=function(invoiceId){
    const invoice=invoiceById(invoiceId),company=companyForInvoice(invoiceId);if(!invoice||!company)return;
    open(`<h2>Төлбөрийн тохиролцоо</h2><div class="agreementWarning"><b>${esc(company.name)}</b><span>${esc(invoice.no||'Дугааргүй')} · Үлдэгдэл ${amount(balanceOf(invoice))}</span><span>Анхны хугацаа: ${dateLabel(invoice.due_date)}</span></div><div class="field"><label>Шинэ төлөх огноо</label><input id="agreementDue" type="date" min="${today()}"></div><div class="field"><label>Тохиролцсон дүн</label><input id="agreementAmount" data-money-input type="text" inputmode="decimal" autocomplete="off" value="${moneyInputText(balanceOf(invoice))}"></div><div class="field"><label>Холбогдох хүн — заавал биш</label><input id="agreementContact"></div><div class="field"><label>Утас — заавал биш</label><input id="agreementPhone" type="tel"></div><div class="field"><label>Тайлбар</label><textarea id="agreementNote" maxlength="200" placeholder="Жишээ: Бараа нийлүүлэлт хойшилсон тул хугацааг сунгав."></textarea></div><div class="agreementInfo">Шинэ огноогоор сануулна. Анхны хугацаа түүхэнд хадгалагдана.</div><div class="actions"><button class="secondary" onclick="closeSheet()">Болих</button><button id="agreementSaveBtn" class="primary" onclick="saveInvoiceAgreement('${esc(invoiceId)}')">Тохиролцоо хадгалах</button></div>`);
  };

  window.saveInvoiceAgreement=async function(invoiceId){
    const due=document.getElementById('agreementDue')?.value,agreedAmount=moneyInputValue(document.getElementById('agreementAmount')?.value);
    if(!due||agreedAmount<=0){notify('Шинэ огноо, тохиролцсон дүнг оруулна уу.');return;}
    const button=document.getElementById('agreementSaveBtn');if(button)button.disabled=true;
    try{
      const {error}=await sb().rpc('set_invoice_agreement',{p_invoice_id:invoiceId,p_installments:[{due_date:due,amount:agreedAmount}],p_note:document.getElementById('agreementNote')?.value||null,p_contact_name:document.getElementById('agreementContact')?.value||null,p_contact_phone:document.getElementById('agreementPhone')?.value||null});
      if(error)throw error;close();notify('Төлбөрийн тохиролцоо хадгалагдлаа.');await window.__nayadStartCloudSync?.({reason:'agreement-saved',force:true});render();
    }catch(error){notify(error?.message||'Тохиролцоо хадгалахад алдаа гарлаа.');if(button)button.disabled=false;}
  };

  async function refreshNotifications(showBrowser=false){
    const storeId=activeStoreId(),client=sb();if(!storeId||!client)return;
    try{
      await client.rpc('refresh_my_due_notifications',{p_store_id:storeId});
      const {data:rows,error}=await client.from('due_notifications').select('id,invoice_id,kind,title,body,payload,created_at,read_at,snoozed_until').eq('store_id',storeId).is('read_at',null).order('created_at',{ascending:false}).limit(30);
      if(error)throw error;
      unreadNotifications=(rows||[]).filter(row=>!row.snoozed_until||new Date(row.snoozed_until)<=new Date());
      if(showBrowser&&unreadNotifications[0]&&'Notification' in window&&Notification.permission==='granted'){
        const registration=await navigator.serviceWorker?.ready;
        await registration?.showNotification(unreadNotifications[0].title,{body:unreadNotifications[0].body,icon:'./icon-192.png',tag:'nayad-'+unreadNotifications[0].id,data:unreadNotifications[0].payload});
      }
      if(typeof page!=='undefined'&&page==='payments')render();
    }catch(error){console.warn('Due notifications:',error);}
  }

  window.showNotificationCenter=function(){
    open(`<h2>Сануулга</h2><div class="noticeActions"><button class="secondary" onclick="enableNayadNotifications()">🔔 Төхөөрөмжийн мэдэгдэл</button><button class="secondary" onclick="refreshDueNotifications()">↻ Шинэчлэх</button></div>${unreadNotifications.length?unreadNotifications.map(row=>`<div class="notificationRow ${esc(row.kind)}"><div><b>${esc(row.title)}</b><span>${esc(row.body)}</span></div><div><button class="secondary" onclick="snoozeDueNotification('${esc(row.id)}')">1 цаг</button><button class="primary" onclick="readDueNotification('${esc(row.id)}')">Уншсан</button></div></div>`).join(''):'<div class="emptyPay"><b>Шинэ сануулга алга</b></div>'}<button class="secondary full" onclick="closeSheet()">Хаах</button>`);
  };
  window.enableNayadNotifications=async function(){
    if(!('Notification'in window)){notify('Энэ төхөөрөмж мэдэгдэл дэмжихгүй байна.');return;}
    const permission=await Notification.requestPermission();
    if(permission==='granted'){
      const storeId=activeStoreId(),userId=window.__nayadUser?.id||null;
      if(storeId&&userId){
        const {error}=await sb().from('notification_preferences').upsert({store_id:storeId,user_id:userId,browser_enabled:true,updated_at:new Date().toISOString()},{onConflict:'store_id,user_id'});
        if(error)console.warn('Notification preference:',error);
      }
      notify('Төхөөрөмжийн мэдэгдэл зөвшөөрөгдлөө.');
      await refreshNotifications(true);
    }else notify('Мэдэгдлийн зөвшөөрөл олгогдоогүй.');
  };
  window.refreshDueNotifications=async function(){await refreshNotifications(false);window.showNotificationCenter();};
  window.readDueNotification=async function(id){await sb().rpc('mark_due_notification_read',{p_notification_id:id,p_snooze_minutes:null});await refreshNotifications(false);window.showNotificationCenter();};
  window.snoozeDueNotification=async function(id){await sb().rpc('mark_due_notification_read',{p_notification_id:id,p_snooze_minutes:60});await refreshNotifications(false);window.showNotificationCenter();};

  window.payments=paymentCenter;
  window.reports=reportsV11;
  window.company=companyV11;
  window.payment=paymentForm;
  try{payments=paymentCenter;reports=reportsV11;company=companyV11;payment=paymentForm;sync=financeSync;}catch(_){ }

  const style=document.createElement('style');
  style.textContent=`
    .paymentHead{display:flex;align-items:center;justify-content:space-between;gap:12px}.noticeButton{position:relative;width:44px;height:44px;padding:0;background:#fff;border:1px solid var(--line);font-size:23px}.noticeButton i{position:absolute;right:-4px;top:-5px;min-width:18px;height:18px;padding:0 4px;border-radius:9px;background:var(--yellow);font:800 10px/18px sans-serif;color:#111}.paySummaryGrid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:20px 0 24px}.paySummary{min-width:0;min-height:126px;padding:12px 10px;border:1px solid var(--line);border-radius:18px;background:#fff;box-shadow:var(--shadow-sm)}.paySummary.today{background:#fffaf0;border-color:#f3d56a}.paySummary.overdue{background:var(--red-soft);border-color:#f6caca}.paySummaryIcon{display:block;font-size:19px;margin-bottom:10px}.paySummary small{display:block;min-height:28px;color:#555;font-size:9px;font-weight:750;line-height:1.3}.paySummary b{display:block;margin-top:7px;font-size:15px;letter-spacing:-.4px;white-space:nowrap}.paySummary.overdue b{color:var(--red)}.paySummary em{display:block;margin-top:8px;color:var(--muted);font-size:9px;font-style:normal}.paymentSectionTitle{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:22px 4px 10px;font-size:11px;font-weight:850}.paymentSectionTitle small{color:var(--muted);font-size:9px;font-weight:650}.paymentSectionTitle b{min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:var(--yellow-soft);font-size:10px;line-height:20px;text-align:center}.dueList{display:flex;flex-direction:column;gap:10px}.dueRow{position:relative;display:grid;grid-template-columns:22px 42px 1fr auto;gap:8px;align-items:center;padding:12px 10px;background:#fff;border:1px solid var(--line);border-radius:17px;box-shadow:var(--shadow-sm);cursor:pointer}.dueRow:focus-visible,.invoiceClickable:focus-visible{outline:3px solid var(--yellow);outline-offset:2px}.dueRow.overdue{border-color:#f1c3c3}.dueRank{align-self:start;width:21px;height:21px;border-radius:50%;background:var(--yellow);font-size:10px;font-weight:900;display:grid;place-items:center}.dueCompany .circle{width:40px;height:40px}.dueDetails{min-width:0}.dueDetails b,.dueDetails span{display:block}.dueDetails b{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.dueDetails span{margin-top:3px;color:var(--muted);font-size:9px}.dueDetails .dueExact{color:#444;font-weight:700}.dueDetails .dueState{display:inline-block;width:max-content;padding:3px 6px;border-radius:7px;background:#f3f3ef}.dueDetails .dueState.overdue{background:#fff0f0;color:#d33}.dueDetails .dueState.today,.dueDetails .dueState.soon{background:#fff4cc;color:#6a5200}.dueMoney{text-align:right}.dueMoney>b,.dueMoney>span{display:block}.dueMoney>b{font-size:12px;color:#111}.dueRow.overdue .dueMoney>b{color:var(--red)}.dueMoney>span{margin:4px 0;color:#27733f;font-size:8px}.dueMoney button{padding:6px 10px;font-size:10px;margin-top:6px}.dueMoney .linkButton{display:block;margin-left:auto;padding:2px 0;background:transparent;color:#555;text-decoration:underline}.emptyPay{padding:34px 18px;text-align:center;background:#fff;border:1px solid var(--line);border-radius:18px}.emptyPay b,.emptyPay span{display:block}.emptyPay span{margin-top:7px;color:var(--muted);font-size:11px}.invoiceStatus{display:inline-block!important;width:max-content;margin-top:5px;padding:3px 7px;border-radius:7px;background:#f2f2ee;color:#555;font-size:9px!important}.invoiceStatus.cancelled{background:#fff0f0;color:#c33}.invoiceClickable{cursor:pointer}.detailHint{display:block;margin-top:6px;color:var(--muted);font-size:9px}.paySupplierCard,.invoiceDetailCard{padding:14px;background:#fff;border:1px solid var(--line);border-radius:15px}.paySupplierCard b,.paySupplierCard span,.invoiceDetailCard>b,.invoiceDetailCard>span{display:block}.paySupplierCard span,.invoiceDetailCard>span{margin-top:5px;color:var(--muted);font-size:10px}.detailGrid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}.detailGrid small{display:block;color:var(--muted);font-size:10px}.detailGrid small b{display:block;margin-top:4px;color:#111;font-size:13px}.paidSummary{display:flex!important;align-items:center;justify-content:space-between;margin-top:12px;padding:10px 0;border-top:1px solid var(--line)}.paidSummary span{margin:0!important}.paidSummary b{font-size:13px}.invoiceNote{margin-top:12px;padding:11px;border-radius:12px;background:#f5f5f1}.invoiceNote small{color:var(--muted);font-size:9px}.invoiceNote p{margin:5px 0 0;font-size:11px;white-space:pre-wrap}.invoiceImageButton{margin-top:10px}.invoiceDetailActions{display:grid;grid-template-columns:minmax(0,1.8fr) minmax(100px,1fr);gap:9px}.invoiceDetailActions button{width:100%}.invoiceDeleteButton{display:flex;align-items:center;justify-content:center;gap:6px;background:#fff;color:#c73737;border:1px solid #e6a8a8}.invoiceDeleteStandalone{margin-top:9px}.invoiceDeleteButton svg,.invoiceDeleteIcon svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.invoiceDeleteModal{align-items:center;padding:20px}.invoiceDeleteSheet{width:min(370px,100%);max-height:none;border-radius:22px;padding:24px 20px;text-align:center}.invoiceDeleteSheet h2{margin:10px 0 15px}.invoiceDeleteIcon{width:48px;height:48px;margin:auto;display:grid;place-items:center;border-radius:50%;background:#fff0f0;color:#c73737}.invoiceDeleteIcon svg{width:24px;height:24px}.invoiceDeleteSummary{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px;border-radius:13px;background:#f5f5f1;text-align:left}.invoiceDeleteSummary span{color:var(--muted);font-size:11px}.invoiceDeleteSummary b{font-size:13px}.invoiceDeleteWarning{margin:15px 3px 7px;color:#a33;font-size:11px;line-height:1.5}.invoiceDeleteIrreversible{display:block;color:#c73737;font-size:12px}.invoiceDeleteConfirmButton{background:#d64545;color:#fff}.invoiceDeleteConfirmButton:disabled{background:#e7a8a8;color:#fff;cursor:not-allowed}.invoiceEditNotice{display:grid;grid-template-columns:22px 1fr;gap:8px;align-items:start}.invoiceEditNotice b{font-size:18px}.invoiceEditNotice span{display:block}.invoiceEditSupplier{margin-top:10px}.invoiceEditSupplier small,.invoiceEditSupplier b,.invoiceEditSupplier span{display:block}.invoiceEditSupplier small,.invoiceEditSupplier span{color:var(--muted);font-size:10px}.invoiceEditSupplier b{margin-top:5px}.invoiceEditSupplier span{margin-top:4px}.invoicePaidGrid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 0 10px;padding:12px;border-radius:14px;background:#f5f5f1}.invoicePaidGrid span{color:var(--muted);font-size:10px}.invoicePaidGrid b{display:block;margin-top:4px;color:#111;font-size:13px}.invoiceEditImageRow{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px;border:1px solid var(--line);border-radius:14px}.invoiceEditImageRow span b,.invoiceEditImageRow span small{display:block}.invoiceEditImageRow span b{font-size:11px}.invoiceEditImageRow span small{margin-top:4px;color:var(--muted);font-size:9px}.invoiceEditPicker{flex:0 0 auto;cursor:pointer}.invoiceEditPicker input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}.invoiceEditPreviews{display:grid;grid-template-columns:repeat(4,1fr);gap:7px;margin-top:8px}.invoiceEditPreview{position:relative;aspect-ratio:1;border-radius:10px;overflow:hidden;background:#eee}.invoiceEditPreview img{width:100%;height:100%;object-fit:cover}.invoiceEditPreview button{position:absolute;right:3px;top:3px;width:22px;height:22px;padding:0;border:0;border-radius:50%;background:rgba(0,0,0,.7);color:#fff}.invoiceEditPreview small{position:absolute;left:4px;bottom:3px;padding:2px 5px;border-radius:8px;background:rgba(0,0,0,.65);color:#fff}.allocationRow{display:grid;grid-template-columns:24px 1fr 105px;gap:9px;align-items:center;padding:12px 8px;border-bottom:1px solid var(--line)}.allocationRow>input[type=checkbox]{width:19px;height:19px;accent-color:var(--yellow)}.allocationRow span b,.allocationRow span small,.allocationRow span em{display:block}.allocationRow span b{font-size:12px}.allocationRow span small{margin-top:4px;color:var(--muted);font-size:9px;line-height:1.35}.allocationRow span em{margin-top:5px;color:#2d7a42;font-size:9px;font-style:normal}.allocationAmount{width:100%;padding:10px 8px;border:1px solid var(--line);border-radius:10px;text-align:right;font-size:12px}.payTotal,.confirmPay span{display:flex;align-items:center;justify-content:space-between;gap:10px}.payTotal{padding:18px 4px 8px;font-weight:850}.payTotal b{font-size:22px}.confirmPay{border:1px solid var(--line);border-radius:16px;padding:13px}.confirmPay span{padding:10px 0;border-bottom:1px solid var(--line);color:var(--muted);font-size:11px}.confirmPay span:last-child{border-bottom:0}.confirmPay b{color:#111;font-size:13px}.confirmPay .discountLine b{color:#267a42}.confirmPay .newBalance{font-weight:850}.confirmPay .newBalance b{font-size:18px}.agreementWarning,.agreementInfo{padding:13px;border:1px solid #f4caca;border-radius:14px;background:#fff5f5}.agreementWarning b,.agreementWarning span{display:block}.agreementWarning span{margin-top:5px;color:#a33;font-size:10px}.agreementInfo{border-color:#eed69b;background:#fffaf0;color:#654f16;font-size:10px;line-height:1.5}.noticeActions{display:flex;gap:8px;margin-bottom:12px}.noticeActions button{flex:1;padding:10px 8px;font-size:10px}.notificationRow{margin-bottom:9px;padding:12px;border:1px solid var(--line);border-radius:15px}.notificationRow.overdue{border-color:#f4caca;background:#fff8f8}.notificationRow b,.notificationRow span{display:block}.notificationRow span{margin-top:5px;color:var(--muted);font-size:10px}.notificationRow>div:last-child{display:flex;justify-content:flex-end;gap:7px;margin-top:10px}.notificationRow button{padding:7px 9px;font-size:9px}.reportGroup{margin-top:20px}@media(max-width:370px){.paySummaryGrid{gap:6px}.paySummary{padding:10px 7px}.paySummary b{font-size:13px}.dueRow{grid-template-columns:20px 36px 1fr auto;padding:10px 8px;gap:6px}.dueCompany .circle{width:34px;height:34px}.allocationRow{grid-template-columns:20px 1fr 88px}.invoiceEditPreviews{grid-template-columns:repeat(3,1fr)}.invoiceDetailActions{grid-template-columns:minmax(0,1.65fr) minmax(92px,1fr)}.invoiceDeleteButton{padding-left:8px;padding-right:8px}}
  `;
  // Compact payment overview and flat invoice rows, matching the approved layout.
  style.textContent+=`
    #app .paySummaryGrid{gap:8px;margin:14px 0 16px}
    #app .paySummary{min-height:0;padding:10px 8px;border-radius:13px;box-shadow:none}
    #app .paySummaryIcon{display:none}
    #app .paySummary small{min-height:0;font-size:9px;line-height:1.35}
    #app .paySummary b{margin-top:6px;font-size:clamp(12px,3.5vw,15px);letter-spacing:-.4px;white-space:normal;overflow-wrap:anywhere}
    #app .paySummary em{margin-top:4px}
    #app .paymentDueList{gap:0}
    #app .paymentDueList .dueRow{grid-template-columns:36px minmax(0,1fr) auto;gap:8px;min-height:0;padding:10px 2px;border:0;border-radius:0;background:transparent;box-shadow:none}
    #app .paymentDueList .dueRow+.dueRow{border-top:1px solid var(--line)}
    #app .paymentDueList .dueRank{display:none}
    #app .paymentDueList .dueCompany .circle{width:34px;height:34px}
    #app .paymentDueList .dueDetails .dueState{max-width:100%;width:fit-content}
    #app .paymentDueList .dueMoney button.primary{min-height:32px}
    html.nightMode #app .paymentDueList .dueRow{background:transparent;box-shadow:none;border-color:#3C3C38}
    @media(max-width:370px){#app .paymentDueList .dueRow{grid-template-columns:30px minmax(0,1fr) auto;gap:6px}#app .paymentDueList .dueCompany .circle{width:28px;height:28px}}
  `;
  document.head.appendChild(style);

  const nightStyle=document.createElement('style');
  nightStyle.textContent=`
    .pcFormHeader{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px}.pcFormHeader h2{min-width:0;margin:0}.pcFormClose{display:grid;place-items:center;flex-shrink:0;width:44px;height:44px;padding:10px;background:transparent;border:0;color:var(--muted);border-radius:0}.pcFormClose svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round}.paymentFormModal .pcFormActions{grid-template-columns:1fr}.pcFormActions>button{width:100%}
    .pcModes{display:flex;gap:4px;background:var(--surface-2,#f1f1ee);border-radius:12px;padding:4px;margin:14px 0}.pcModes button{flex:1;min-width:0;padding:13px 8px;border:0;border-radius:9px;background:transparent;color:var(--text,#171717);font:inherit;font-size:14px;font-weight:650}.pcModes button.active{background:#ffc400;color:#171717}.pcPickRows{border:1px solid var(--line,#ddd);border-radius:12px;overflow:hidden;margin:10px 0}.pcPickRow{display:flex!important;align-items:center;gap:10px;padding:12px;margin:0!important;border-bottom:1px solid var(--line,#ddd);cursor:pointer;font-size:13px}.pcPickRow:last-child{border-bottom:0}.pcPickRow.selected{background:#fff4c5;color:#171717}.pcPickRow input{width:22px!important;height:22px!important;min-height:0!important;flex:0 0 22px;accent-color:#ffc400}.pcPickRow span{flex:1;min-width:0}.pcPickRow b,.pcPickRow small{display:block;overflow-wrap:anywhere}.pcPickRow small{color:var(--muted,#777);margin-top:4px}.pcPickRow strong{white-space:nowrap;font-size:13px}
    .pcCopyRow{display:flex;align-items:center;gap:10px;min-width:0;margin:8px 0}.pcCopyRow>span,.pcCopyRow>input{flex:1;min-width:0;overflow-wrap:anywhere}.pcCopy{flex-shrink:0;max-width:120px;white-space:normal;min-width:44px;min-height:44px;padding:8px;border:1px solid var(--line);border-radius:10px;background:var(--surface,#fff);color:inherit;font-size:12px;display:grid;place-items:center}.pcCopyRow #pcAmount{font-size:24px;font-weight:800;border:2px solid #ffc107}.pcAllocation{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;padding:14px 0;border-bottom:1px solid var(--line);font-size:13px}.pcAllocation small{grid-column:1/-1;color:var(--muted);font-size:12px}.paymentFormModal .payTotal{flex-wrap:wrap}.paymentFormModal input[type=date]{display:block;appearance:none;-webkit-appearance:none;box-sizing:border-box;min-width:0;width:100%;max-width:100%}.paymentFormModal input[type=date]::-webkit-date-and-time-value{text-align:left;min-width:0}.paymentFormModal [hidden]{display:none!important}#pcContinue:disabled{opacity:.45}#pcBreakdown{border:1px solid var(--line);border-radius:14px;padding:14px;margin:16px 0}#pcBreakdown summary{font-weight:700;cursor:pointer}
    .noticeButton{display:grid;place-items:center;border-radius:14px;box-shadow:var(--shadow-sm);transition:transform .14s ease,background .18s ease}.noticeButton svg{width:23px;height:23px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}.noticeButton i{border:2px solid var(--surface);box-shadow:0 2px 5px rgba(0,0,0,.16)}
    html.nightMode .noticeButton{background:#272725;color:var(--yellow);border-color:#464640;box-shadow:0 5px 16px rgba(0,0,0,.28)}html.nightMode .noticeButton i{border-color:#272725}
    html.nightMode .paySummary{background:#1D1D1B;border-color:#3C3C38;box-shadow:0 7px 20px rgba(0,0,0,.22)}html.nightMode .paySummary.today{background:#31280D;border-color:#715D18}html.nightMode .paySummary.overdue{background:#3A2022;border-color:#743F43}html.nightMode .paySummary small{color:#D2D2CA}html.nightMode .paySummaryIcon{color:var(--yellow)}
    html.nightMode .dueRow{background:#1D1D1B;border-color:#3C3C38;box-shadow:0 7px 20px rgba(0,0,0,.22)}html.nightMode .dueRow.overdue{border-color:#743F43}html.nightMode .dueDetails b{color:#F4F4EF;font-size:13px;font-weight:900}html.nightMode .dueDetails .dueExact{color:#D1D1C8}html.nightMode .dueDetails .dueState{background:#30302D;color:#D8D8D0}html.nightMode .dueDetails .dueState.overdue{background:#472426;color:#FFD0D0}html.nightMode .dueDetails .dueState.today,html.nightMode .dueDetails .dueState.soon{background:#3B2E08;color:#FFE39A}html.nightMode .dueMoney>b{color:#F4F4EF}html.nightMode .dueMoney .linkButton{color:#D1D1C8}
    html.nightMode .emptyPay,html.nightMode .paySupplierCard,html.nightMode .invoiceDetailCard{background:#1D1D1B;border-color:#3C3C38}html.nightMode .invoiceStatus{background:#30302D;color:#D8D8D0}html.nightMode .invoiceStatus.cancelled{background:#472426;color:#FFD0D0}
    html.nightMode .detailGrid small b,html.nightMode .confirmPay b,html.nightMode .invoicePaidGrid b{color:#F4F4EF}html.nightMode .paidSummary{border-color:#3C3C38}html.nightMode .invoiceNote,html.nightMode .invoicePaidGrid{background:#252523}html.nightMode .invoiceDeleteButton{background:#252523;border-color:#8C4848;color:#FF9A9A}html.nightMode .invoiceDeleteSummary{background:#252523}html.nightMode .invoiceDeleteSummary b{color:#F4F4EF}html.nightMode .invoiceDeleteIcon{background:#472426;color:#FFD0D0}html.nightMode .invoiceEditImageRow{border-color:#4A4A45;background:#252523}html.nightMode .allocationAmount{background:#252523;color:#F4F4EF;border-color:#4A4A45}html.nightMode .agreementWarning{background:#3A2022;border-color:#743F43}html.nightMode .agreementWarning span{color:#FFD0D0}html.nightMode .agreementInfo{background:#31280D;border-color:#715D18;color:#FFE39A}html.nightMode .notificationRow{background:#1D1D1B;border-color:#3C3C38}html.nightMode .notificationRow.overdue{background:#3A2022;border-color:#743F43}
  `;
  document.head.appendChild(nightStyle);

  // Scheduled pushes are delivered by the server after explicit opt-in.

  document.addEventListener('click',event=>{if(event.target?.id==='modal')resetInvoiceDeleteUi();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')resetInvoiceDeleteUi();});
})();
