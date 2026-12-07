const {JSDOM}=require('jsdom'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
const dom=new JSDOM('<div id="modal"><div id="sheet"></div></div>',{url:'https://test.invalid',runScripts:'outside-only'}),w=dom.window;
w.setTimeout=fn=>{fn();return 1};w.setInterval=()=>1;w.clearInterval=()=>{};
w.__nayadUser={id:'manager'};w.__nayadActiveStore={id:'store',role:'manager'};w.__nayadActiveStoreId='store';
let edit=true;w.__nayadCan=(module,action)=>w.__nayadActiveStore.role==='owner'||(module==='invoices'&&edit&&action==='edit');
const own={id:'own',created_by:'manager',amount:100,paid:0,status:'confirmed'},other={...own,id:'other',created_by:'another'},paid={...own,id:'paid',paid:1},legacy={...own,id:'legacy',created_by:null};
const state={companies:[{id:'company',name:'Synthetic supplier',invoices:[own,other,paid,legacy]}],payments:[]};
w.__nayadState={read:()=>state};w.sheet=html=>{w.document.getElementById('sheet').innerHTML=html};w.closeSheet=()=>{};const notices=[];w.toast=s=>notices.push(s);w.render=()=>{};
w.eval(fs.readFileSync('payment-center.js','utf8'));
let calls=0;const original=w.deleteInvoiceWithHistory;w.deleteInvoiceWithHistory=()=>calls++;
w.eval(fs.readFileSync('member-permissions.js','utf8'));
await w.showInvoiceDetails('own');w.__nayadApplyMemberPermissions();
const button=w.document.querySelector('[data-delete-invoice="own"]');assert.ok(button);assert.equal(button.classList.contains('nayadPermissionHidden'),false);
w.eval(button.getAttribute("onclick"));assert.match(w.document.getElementById('sheet').textContent,/Падаан устгах уу/);assert.equal(w.document.getElementById('confirmInvoiceDeleteBtn').disabled,true);
w.deleteInvoiceWithHistory('own');assert.equal(calls,1);
for(const inv of [other,paid,legacy]){
 assert.equal(w.__nayadCanDeleteInvoice(inv.id),false);w.deleteInvoiceWithHistory(inv.id);assert.equal(calls,1);
}
await w.showInvoiceDetails('other');w.__nayadApplyMemberPermissions();assert.equal(w.document.querySelector('[data-delete-invoice]').classList.contains('nayadPermissionHidden'),true);
edit=false;assert.equal(w.__nayadCanDeleteInvoice('own'),false);w.deleteInvoiceWithHistory('own');assert.equal(calls,1);
edit=true;w.__nayadActiveStore.role='staff';assert.equal(w.__nayadCanDeleteInvoice('own'),false);
w.__nayadActiveStore.role='owner';for(const inv of [own,other,paid,legacy])assert.equal(w.__nayadCanDeleteInvoice(inv.id),true);
w.deleteInvoiceWithHistory('paid');assert.equal(calls,2);
// Error from the authoritative server must keep the invoice and allow retry.
w.deleteInvoiceWithHistory=original;w.nayadSupabase={rpc:async()=>({error:{message:'Төлбөр бүртгэгдсэн байна'}})};
w.showInvoiceDeleteConfirm('own');await w.deleteInvoiceWithHistory('own');assert.ok(state.companies[0].invoices.includes(own));assert.equal(w.document.getElementById('confirmInvoiceDeleteBtn').disabled,false);
assert.equal(notices.at(-1),'Төлбөр бүртгэгдсэн байна');
console.log('Manager invoice UI: own/other/paid/legacy/viewer roles, confirmation countdown, owner access and server-error retention passed');
w.eval(fs.readFileSync('payment-statement.js','utf8'));
const row={id:'audit:1',kind:'invoice',entity_id:'own',supplier_name:'Example',amount:100,removed:true,removed_at:'2026-12-07T00:00:00Z',reason:'Duplicate',created_at:'2026-12-06T00:00:00Z'};
let decision;
w.nayadSupabase.rpc=async(name,args)=>{
 if(name==='statement_page')return {data:{rows:[row],totals:{}}};
 if(name==='statement_detail')return {data:row};
 decision=args.p_action;return {data:{storage_paths:[]}};
};
await w.NayadStatement.reload();assert.match(w.NayadStatement.html(),/removedBadge.*Устгасан/);
await w.NayadStatement.details(row.id);assert.match(w.document.body.textContent,/Duplicate/);
await w.NayadStatement.review('own','ask');assert.equal(decision,undefined);assert.match(w.document.body.textContent,/Сэргээх боломжгүй/);
await w.NayadStatement.review('own','back');await w.NayadStatement.review('own','restore');assert.equal(decision,'restore');
w.close();
})().catch(e=>{console.error(e);process.exit(1)});
