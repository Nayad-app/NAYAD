const {JSDOM}=require('jsdom'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 const d=new JSDOM('<article class="loanCard" data-loan="l"><button class="loanToggle"><span>Loan</span></button><div class="loanTools" hidden><button data-loan-details>Details</button><button data-loan-edit>Edit</button></div></article>',{url:'https://nayad.store',runScripts:'outside-only'}),w=d.window;
 let writes=[],store='s';const loan={id:'l',lender_name:'Lender',schedule_revision:4,installments:[{id:'r',installment_number:1,status:'paid',paid_amount:10}]};
 w.__nayadUser={id:'u'};w.toast=()=>{};w.NayadLoanEditorBridge={find:()=>loan,storeId:()=>store,canManage:()=>true,sync:async()=>{},client:()=>({rpc:async(n,a)=>{writes.push(a);return {data:{}};}})};w.eval(fs.readFileSync('loan-actions.js','utf8'));
 const click=s=>w.document.querySelector(s).click(),tick=()=>new Promise(r=>setImmediate(r));
 w.NayadLoanActions.open('delete','l');assert.equal(w.document.querySelector('#loanActionOverlay'),null,'paid loan not deletable');
 w.NayadLoanActions.open('reverse','l','r');assert.match(w.document.querySelector('[role=dialog]').textContent,/банк/);click('[data-dismiss]');assert.equal(writes.length,0);
 w.NayadLoanActions.open('reverse','l','r');store='other';click('[data-submit]');await tick();assert.equal(writes.length,0);store='s';click('[data-submit]');click('[data-submit]');await tick();assert.equal(writes.length,1);assert.equal(writes[0].p_action,'reverse');
 loan.installments=[];w.NayadLoanActions.open('delete','l');const input=w.document.querySelector('input');assert.equal(w.document.querySelector('[data-submit]').disabled,true);input.value='yes';input.dispatchEvent(new w.Event('input',{bubbles:true}));assert.equal(w.document.querySelector('[data-submit]').disabled,true);input.value='устгах';input.dispatchEvent(new w.Event('input',{bubbles:true}));click('[data-submit]');await tick();assert.equal(writes[1].p_confirmation,'устгах');
 const el=w.document.querySelector('.loanCard'),other=el.cloneNode(true);
 other.dataset.loan='other';w.document.body.append(other);
 const panel=card=>card.querySelector('.loanTools'),tap=card=>card.querySelector('span').click();
 for(const type of ['pointerdown','pointerup']){
  const e=new w.Event(type,{bubbles:true});
  Object.assign(e,{pointerType:'touch',clientX:type==='pointerdown'?200:50,clientY:100});
  el.querySelector('span').dispatchEvent(e);
 }
 assert.ok(panel(el).hidden,'swipe leaves actions closed');
 tap(el);assert.ok(!panel(el).hidden);
 tap(other);assert.ok(panel(el).hidden&&!panel(other).hidden);
 assert.equal(el.querySelector('button').getAttribute('aria-expanded'),'false');
 tap(other);assert.ok(panel(other).hidden);
 let action;
 w.showLoanDetails=id=>action='details:'+id;w.showLoanEdit=id=>action='edit:'+id;
 tap(el);click('[data-loan-details]');assert.equal(action,'details:l');
 click('[data-loan-edit]');assert.equal(action,'edit:l');
 console.log('PASS: typed deletion, paid-history guard, reverse confirmation, context switch, duplicate clicks, single expansion and action routing');w.close();
})().catch(e=>{console.error(e);process.exitCode=1;});
