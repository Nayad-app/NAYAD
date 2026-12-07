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
await db.exec(fs.readFileSync('supabase/migrations/20261207020735_manager_own_unpaid_invoice_delete.sql','utf8'));
const owner=randomUUID(),manager=randomUUID(),other=randomUUID(),viewer=randomUUID(),store=randomUUID(),foreign=randomUUID(),supplier=randomUUID();
for(const [uid,role,edit] of [[owner,'owner','edit'],[manager,'manager','edit'],[other,'manager','edit'],[viewer,'manager','view']]){
 await db.query('insert into store_members values($1,$2,$3,$4)',[store,uid,role,JSON.stringify({invoices:edit})]);
}
const login=async uid=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid||'']);await db.exec('set role authenticated');};
const seed=async(creator=manager,paid=0,sid=store)=>{
 await login(null);await db.exec('reset role');const id=randomUUID();
 await db.query('insert into invoices values($1,$2,$3,$4,1000,$5)',[id,sid,supplier,creator,paid]);return id;
};
const remove=id=>db.query('select * from delete_invoice_with_history($1)',[id]);
const count=async(table,id)=>(await db.query(`select count(*)::int n from ${table} where ${table==='invoices'?'id':'invoice_id'}=$1`,[id])).rows[0].n;
const own=await seed();
await db.query('insert into invoice_images values($1,$2)',[own,`${store}/${supplier}/${own}/photo.jpg`]);
await db.query('insert into invoice_agreements values($1,$2)',[own,store]);
await db.query('insert into storage.objects values($1,$2)',['invoice-images',`${store}/${supplier}/${own}/photo.jpg`]);
await db.query('insert into storage.objects values($1,$2)',['invoice-images',`${store}/${supplier}/${randomUUID()}/photo.jpg`]);
await login(manager);
const result=(await remove(own)).rows[0];assert.equal(result.deleted_payment_count,0);assert.equal(result.storage_paths.length,1);
assert.equal(await count('invoices',own),0);assert.equal(await count('invoice_images',own),0);assert.equal(await count('invoice_agreements',own),0);
// Storage SELECT is separately permitted by the application's normal policy.
await db.exec('reset role; create policy test_read on storage.objects for select to authenticated using(true); set role authenticated');
assert.equal((await db.query('delete from storage.objects returning name')).rows.length,1,'only deleted invoice folder can be cleaned');
for(const [creator,paid,sid,actor] of [[other,0,store,manager],[null,0,store,manager],[manager,100,store,manager],[manager,0,foreign,manager],[viewer,0,store,viewer],[manager,0,store,null]]){
 const id=await seed(creator,paid,sid);await login(actor);await assert.rejects(remove(id));assert.equal(await count('invoices',id),1);
}
for(const kind of ['direct','allocation','discount']){
 const id=await seed();const pay=randomUUID();await db.query('insert into payments values($1,$2,$3,100)',[pay,store,kind==='direct'?id:null]);
 if(kind!=='direct')await db.query('insert into payment_allocations values($1,$2,$3,$4)',[pay,id,kind==='discount'?0:100,kind==='discount'?100:0]);
 await login(manager);await assert.rejects(remove(id));assert.equal(await count('invoices',id),1);
}
const protectedId=await seed(other);await login(manager);
await assert.rejects(db.query('update invoices set created_by=$1 where id=$2',[manager,protectedId]),/ownership/);
await assert.rejects(db.query('update invoices set store_id=$1 where id=$2',[foreign,protectedId]),/ownership|Permission denied/);
// Creator cannot be spoofed on insert.
const newId=randomUUID();await db.query('insert into invoices values($1,$2,$3,$4,100,0)',[newId,store,supplier,other]);
assert.equal((await db.query('select created_by from invoices where id=$1',[newId])).rows[0].created_by,manager);
// Revoked membership and revoked invoice-edit access must fail on a fresh call.
for(const revoke of ['permission','membership']){
 const id=await seed();
 if(revoke==='permission')await db.query("update store_members set permissions='{}' where user_id=$1",[manager]);
 else await db.query('delete from store_members where user_id=$1',[manager]);
 await login(manager);await assert.rejects(remove(id));assert.equal(await count('invoices',id),1);
}
// Owner retains paid deletion and shared-payment adjustment.
const a=await seed(other,100),b=await seed(other,200),pay=randomUUID();
await db.query('insert into payments values($1,$2,null,300)',[pay,store]);
await db.query('insert into payment_allocations values($1,$2,100,0),($1,$3,200,0)',[pay,a,b]);
await login(owner);let r=(await remove(a)).rows[0];assert.equal(r.adjusted_payment_count,1);
assert.equal(Number((await db.query('select amount from payments where id=$1',[pay])).rows[0].amount),200);
r=(await remove(b)).rows[0];assert.equal(r.deleted_payment_count,1);
assert.equal((await db.query('select * from payments where id=$1',[pay])).rows.length,0);
await assert.rejects(db.query('select private.can_delete_own_unpaid_invoice($1)',[protectedId]),/permission denied/);
// Direct REST deletion stays owner-only even for an otherwise eligible manager.
await login(null);await db.exec('reset role');
await db.query('insert into store_members values($1,$2,$3,$4)',[store,manager,'manager',JSON.stringify({invoices:'edit'})]);
await db.exec(`alter table invoices enable row level security;
create policy invoice_read on invoices for select to authenticated using(private.has_store_permission(store_id,'invoices','view'));
create policy invoice_delete on invoices for delete to authenticated using(private.has_store_permission(store_id,'invoices','owner'));
alter table finance_audit_events enable row level security;
create policy audit_read on finance_audit_events for select to authenticated using(private.has_store_permission(store_id,'invoices','view'));`);
const directId=await seed();await login(manager);
assert.equal((await db.query('delete from invoices where id=$1 returning id',[directId])).rows.length,0);
await assert.rejects(db.query("insert into finance_audit_events(store_id,entity_type,entity_id,action,actor_id) values($1,'invoice_deletion',$2,'deleted',$3)",[store,directId,manager]),/row-level security/);
await remove(directId);assert.equal(await count('invoices',directId),0,'audited RPC works with real RLS enabled');
console.log('Manager invoice deletion: own unpaid, children, storage, foreign/paid/viewer/revoked denial, creator protection and owner shared payments passed');
await db.close();
})().catch(e=>{console.error(e);process.exit(1);});
