-- Keep invoice rows and images until the owner decides. Existing payment
-- and balance queries only consider confirmed invoices.
create table private.invoice_reviews(
 invoice_id uuid primary key, store_id uuid not null references public.stores(id) on delete cascade,
 actor uuid not null, reason text not null, removed_at timestamptz not null default now(),
 finalized boolean not null default false
);
alter table private.invoice_reviews enable row level security;
revoke all on private.invoice_reviews from public,anon,authenticated;
alter table public.invoices add column review_pending boolean not null default false;

create function private.check_invoice_review() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then return new; end if;
 if tg_op='INSERT' then
   if new.review_pending then raise exception 'Invalid review'; end if;
   new.created_by:=auth.uid();
 elsif new.id is distinct from old.id or new.store_id is distinct from old.store_id
    or (new.created_by is distinct from old.created_by and (new.created_by is not null or pg_trigger_depth()=1)) then
   raise exception 'Invoice ownership cannot be changed';
 elsif old.review_pending or new.review_pending then
   if old.review_pending=new.review_pending or new.review_pending is distinct from
      exists(select 1 from private.invoice_reviews r where r.invoice_id=new.id and not r.finalized) then
     raise exception 'Энэ падаан эзний шийдвэрийг хүлээж байна.';
   end if;
 end if;
 return new;
end $$;
revoke all on function private.check_invoice_review() from public,anon,authenticated;
create trigger check_invoice_review before insert or update on public.invoices for each row execute function private.check_invoice_review();
create policy hide_pending_invoices on public.invoices as restrictive for select to authenticated
using (not review_pending or private.has_store_permission(store_id,'invoices','owner'));

create function private.review_invoice(p_store uuid,p_invoice uuid,p_action text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.invoices%rowtype; who uuid:=auth.uid(); member_role text; paths text[];
begin
 if who is null then raise exception 'Authentication required'; end if;
 select * into i from public.invoices where id=p_invoice and store_id=p_store for update;
 if not found then raise exception 'Падаан олдсонгүй.'; end if;
 select role into member_role from public.store_members where store_id=p_store and user_id=who for share;
 if not found then raise exception 'Эрхгүй.'; end if;
 if coalesce(i.paid,0)<>0 or exists(select 1 from public.payment_allocations where invoice_id=i.id)
   or exists(select 1 from public.payments where invoice_id=i.id) then raise exception 'Төлбөртэй падааныг өөрчлөх боломжгүй.'; end if;
 if p_action='remove' then
   if member_role is distinct from 'manager' or not private.has_store_permission(p_store,'invoices','edit')
     or i.created_by is distinct from who or i.status<>'confirmed' or i.review_pending then raise exception 'Зөвхөн өөрийн төлөгдөөгүй падааныг устгана.'; end if;
   if coalesce(length(trim(p_reason)),0) not between 1 and 300 then raise exception 'Устгах шалтгаанаа бичнэ үү.'; end if;
   insert into private.invoice_reviews(invoice_id,store_id,actor,reason) values(i.id,p_store,who,trim(p_reason));
   update public.invoices set status='cancelled',review_pending=true,cancelled_at=now(),cancelled_by=who,updated_at=now() where id=i.id;
 elsif member_role='owner' and i.review_pending and i.status='cancelled' and exists(
   select 1 from private.invoice_reviews where invoice_id=i.id and store_id=p_store and not finalized) then
   if p_action='restore' then
     delete from private.invoice_reviews where invoice_id=i.id;
     update public.invoices set review_pending=false,status='confirmed',cancelled_at=null,cancelled_by=null,updated_at=now() where id=i.id;
   elsif p_action='purge' then
     update private.invoice_reviews set finalized=true,reason='' where invoice_id=i.id;
     select d.storage_paths into paths from public.delete_invoice_with_history(i.id) d;
   else raise exception 'Invalid action'; end if;
 else raise exception 'Энэ үйлдлийг хийх эрхгүй эсвэл падааны төлөв өөрчлөгдсөн байна.'; end if;
 return jsonb_build_object('storage_paths',paths,'action',p_action);
end $$;
create function public.review_invoice(p_store uuid,p_invoice uuid,p_action text,p_reason text default null)
returns jsonb language sql security invoker set search_path='' as $$ select private.review_invoice(p_store,p_invoice,p_action,p_reason); $$;
revoke all on function private.review_invoice(uuid,uuid,text,text),public.review_invoice(uuid,uuid,text,text) from public,anon;
grant execute on function private.review_invoice(uuid,uuid,text,text),public.review_invoice(uuid,uuid,text,text) to authenticated;

-- Explicitly restrict permanent deletion, including direct calls from older clients.
do $body$
declare orig text; revised text;
begin
 orig:=pg_get_functiondef('public.delete_invoice_with_history(uuid)'::regprocedure);
 revised:=replace(orig,$find$not in ('owner','manager')$find$,$new$<> 'owner'$new$);
 if revised=orig then raise exception 'Unexpected permanent deletion function'; end if;
 execute replace(revised,'Only an owner or manager','Only an owner');
end $body$;

alter function private.statement_entries(uuid,text) rename to statement_entries_before_review;
revoke all on function private.statement_entries_before_review(uuid,text) from public,anon,authenticated;
create function private.statement_entries(p_store uuid,p_id text default null)
returns setof jsonb language sql stable security definer set search_path='' as $$
 select case when r.invoice_id is null then e else e||jsonb_build_object('removed',true,'removed_at',r.removed_at,
 'removed_by',(select full_name from public.profiles where id=r.actor),'reason',r.reason) end
 from private.statement_entries_before_review(p_store,p_id) e
 left join private.invoice_reviews r on r.store_id=p_store and e->>'kind'='invoice' and r.invoice_id=(e->>'entity_id')::uuid
 where r.invoice_id is null or (not r.finalized and (select private.has_store_permission(p_store,'invoices','owner')));
$$;
revoke all on function private.statement_entries(uuid,text) from public,anon,authenticated;
create or replace function private.statement_page(p_store uuid,p_filters jsonb default '{}',p_offset integer default 0,p_asof timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; q text:=private.statement_search_text(p_filters->>'query'); cutoff timestamptz:=coalesce(p_asof,now());
begin
 if p_offset<0 then raise exception 'Invalid offset'; end if;
 with filtered as materialized (
 select e from private.statement_entries(p_store) e
 where (e->>'created_at')::timestamptz<=cutoff
 and (nullif(p_filters->>'from','') is null or coalesce(e->>'payment_date',((e->>'created_at')::timestamptz at time zone 'Asia/Ulaanbaatar')::date::text)>=(p_filters->>'from'))
 and (nullif(p_filters->>'to','') is null or coalesce(e->>'payment_date',((e->>'created_at')::timestamptz at time zone 'Asia/Ulaanbaatar')::date::text)<=(p_filters->>'to'))
 and (nullif(p_filters->>'supplier','') is null or e->>'supplier_id'=p_filters->>'supplier')
 and (nullif(p_filters->>'min','') is null or (e->>'amount')::numeric>=(p_filters->>'min')::numeric)
 and (nullif(p_filters->>'max','') is null or (e->>'amount')::numeric<=(p_filters->>'max')::numeric)
 and (q='' or strpos(private.statement_search_text(concat_ws(' ',e->>'supplier_name',e->>'note',e->>'reference',e->>'invoice_no')),q)>0
 or (e->>'kind'='payment' and exists(select 1 from public.payment_allocations a join public.invoices i on i.id=a.invoice_id and i.store_id=p_store where a.payment_id=(e->>'id')::uuid and strpos(private.statement_search_text(i.invoice_no),q)>0)))
 ), selected as materialized (
 select e from filtered where coalesce(p_filters->>'kind','all')='all' or e->>'kind'=p_filters->>'kind'
 ), page as (
 select e from selected order by (e->>'created_at')::timestamptz desc,e->>'id' desc offset p_offset limit 50
 )
 select jsonb_build_object('rows',coalesce((select jsonb_agg(e-array['created_by','note','reference','method','invoice_id'] order by (e->>'created_at')::timestamptz desc,e->>'id' desc) from page),'[]'::jsonb),
 'totals',jsonb_build_object('payment',jsonb_build_object('count',(select count(*) from filtered where e->>'kind'='payment'),'amount',coalesce((select sum((e->>'amount')::numeric) from filtered where e->>'kind'='payment'),0)),
 'invoice',jsonb_build_object('count',(select count(*) from filtered where e->>'kind'='invoice' and not (e ? 'removed')),'amount',coalesce((select sum((e->>'amount')::numeric) from filtered where e->>'kind'='invoice' and not (e ? 'removed')),0))),
 'has_more',(select count(*)>p_offset+50 from selected),'asof',cutoff) into result;
 return result;
end $$;
