const {PGlite}=require('@electric-sql/pglite');
const fs=require('fs'),assert=require('node:assert/strict'),{randomUUID}=require('crypto');
(async()=>{
const db=new PGlite();
await db.exec(`create role anon; create role authenticated; create schema auth; create schema private; create schema storage;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table store_members(store_id uuid,user_id uuid,role text,permissions jsonb,primary key(store_id,user_id));
create table loans(id uuid,store_id uuid);
create table invoices(id uuid primary key,store_id uuid,supplier_id uuid,created_by uuid,amount numeric,paid numeric default 0,status text default 'confirmed');
create table invoice_images(invoice_id text,image_path text);
create table invoice_agreements(invoice_id uuid references invoices(id) on delete cascade,store_id uuid);
create table payments(id uuid primary key,store_id uuid,invoice_id uuid references invoices(id),amount numeric);
create table payment_allocations(payment_id uuid references payments(id),invoice_id uuid references invoices(id),cash_amount numeric,discount_amount numeric);
create table finance_audit_events(store_id uuid,entity_type text,entity_id uuid,action text,actor_id uuid,details jsonb);
create table storage.objects(bucket_id text,name text);
create function storage.foldername(text) returns text[] language sql as $$select (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1]$$;
alter table storage.objects enable row level security;
grant usage on schema auth,private,storage to authenticated;
grant select,insert,update,delete on all tables in schema public,storage to authenticated;`);
const granular=fs.readFileSync('supabase/migrations/20260909113406_granular_store_member_permissions.sql','utf8');
for(const name of ['normalize_store_permissions','has_store_permission']){
 const start=granular.indexOf('create or replace function private.'+name+'(');
 await db.exec(granular.slice(start,granular.indexOf('$$;',start)+3));
}
await db.exec(fs.readFileSync('supabase/migrations/20260930042000_fix_store_permission_coalesce.sql','utf8'));
await db.exec(fs.readFileSync('supabase/migrations/20261013140801_fix_loan_schedule_edit_permission.sql','utf8'));
for(const [table,module] of [['invoices','invoices'],['invoice_images','invoices'],['invoice_agreements','invoices'],['payments','payments']]){
 await db.exec(`create trigger enforce_permissions before insert or update or delete on ${table} for each row execute function private.enforce_store_module_permission('${module}')`);
}

const sql=name=>fs.readFileSync('supabase/migrations/'+name+'.sql','utf8');
await db.exec(`create table stores(id uuid primary key);create table profiles(id uuid,full_name text);
create table suppliers(id uuid,store_id uuid,name text);
alter table invoices add invoice_no text,add invoice_date date,add due_date date,add note text,add discount_percent numeric,add discount_deadline date,add image_url text,add created_at timestamptz default now(),add updated_at timestamptz,add cancelled_by uuid,add cancelled_at timestamptz;
alter table payments add supplier_id uuid,add payment_date date,add created_at timestamptz,add created_by uuid,add note text,add reference text,add method text,add status text;
alter table finance_audit_events add id bigint generated always as identity,add created_at timestamptz default now();`);
await db.exec(sql('20260826074332_support_legacy_invoice_image_cleanup').split('drop policy')[0]);
await db.exec(sql('20261011042840_statement_activity_history').split('-- Private privileged')[0]);
await db.exec(sql('20261018125158_statement_paged_read'));
await db.exec(sql('20261024152251_statement_current_invoice_amount'));
await db.exec(sql('20261207085630_invoice_owner_review'));
const owner=randomUUID(),mgr=randomUUID(),store=randomUUID(),inv=randomUUID(),supplier=randomUUID(),other=randomUUID();
await db.exec(`insert into stores values('${store}'); insert into suppliers values('${supplier}','${store}','Sample');
insert into profiles values('${mgr}','Manager');
insert into store_members values('${store}','${mgr}','manager','{"invoices":"edit"}'),('${store}','${owner}','owner','{}');
select set_config('request.jwt.claim.sub','${mgr}',false);
insert into invoices(id,store_id,supplier_id,amount) values('${inv}','${store}','${supplier}',350000);
insert into invoice_images values('${inv}','photo.jpg');set role authenticated;`);
const login=id=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
const act=(action,id=inv,reason='Duplicate')=>db.query('select public.review_invoice($1,$2,$3,$4) result',[store,id,action,reason]);
const page=async()=>(await db.query('select public.statement_page($1) result',[store])).rows[0].result;
assert.equal((await page()).totals.invoice.amount,350000);
await assert.rejects(act('remove',inv,' '));await assert.rejects(db.query('select * from delete_invoice_with_history($1)',[inv]));
await login(other);await assert.rejects(act('remove'));await login(mgr);
await act('remove');assert.equal((await page()).rows.length,0);
await assert.rejects(act('restore'));await assert.rejects(act('purge'));await assert.rejects(act('remove'));
await assert.rejects(db.query("update invoices set status='confirmed' where id=$1",[inv]));
await login(owner);const pending=await page();assert.equal(pending.rows[0].removed,true);assert.equal(pending.totals.invoice.amount,0);assert.equal(pending.totals.invoice.count,0);
const detail=(await db.query('select statement_detail($1,$2) d',[store,pending.rows[0].id])).rows[0].d;
assert.equal(detail.reason,'Duplicate');assert.equal(detail.removed_by,'Manager');assert.equal(detail.actor_name,'Manager');
await act('restore');await assert.rejects(act('restore'));assert.equal((await page()).totals.invoice.amount,350000);
assert.equal((await db.query('select * from invoice_images')).rows.length,1);
await login(mgr);await db.query('update invoices set paid=1 where id=$1',[inv]);await assert.rejects(act('remove'));
await db.query('update invoices set paid=0 where id=$1',[inv]);await act('remove');await login(owner);
assert.deepEqual((await act('purge')).rows[0].result.storage_paths,['photo.jpg']);await assert.rejects(act('restore'));assert.equal((await page()).rows.length,0);
console.log('Owner review lifecycle passed');await db.close();
})().catch(e=>{console.error(e.message,e.where);process.exit(1)});
