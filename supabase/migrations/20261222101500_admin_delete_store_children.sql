CREATE OR REPLACE FUNCTION private.delete_registration_checked(p_store_id uuid, p_confirmation text, p_admin boolean)
 RETURNS TABLE(deleted_store_id uuid, deleted_store_name text, invoice_image_paths text[], loan_document_paths text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_store_name text;
  v_role text;
  v_invoice_image_paths text[] := array[]::text[];
  v_loan_document_paths text[] := array[]::text[];
  v_deleted_count integer := 0;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_store_id is null then
    raise exception 'Registration is required';
  end if;
  if p_confirmation is distinct from 'УСТГАХ' then
    raise exception 'Confirmation required';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_store_id::text, 0)
  );

  if p_admin then
    if not exists (select 1 from public.system_admins where user_id=v_user_id) then
      raise exception 'Admin required' using errcode='42501';
    end if;
    select s.name into strict v_store_name from public.stores s where s.id=p_store_id for update;
    perform pg_catalog.set_config('nayad.admin_deleting_store',p_store_id::text,true);
  else
    select s.name, sm.role
      into v_store_name, v_role
    from public.stores s
    join public.store_members sm
      on sm.store_id = s.id
     and sm.user_id = v_user_id
    where s.id = p_store_id
    for update of s, sm;

    if not found or v_role <> 'owner' then
      raise exception 'Registration not found or owner access required';
    end if;
  end if;

  -- Lock every target-side FK parent and mutable relationship row before the
  -- integrity preflight. Concurrent tabs may still read, but cannot create or
  -- move a cross-registration reference between the check and the deletes.
  perform s.id
  from public.suppliers s
  where s.store_id = p_store_id
  order by s.id
  for update of s;

  perform i.id
  from public.invoices i
  where i.store_id = p_store_id
  order by i.id
  for update of i;

  perform p.id
  from public.payments p
  where p.store_id = p_store_id
  order by p.id
  for update of p;

  perform pa.payment_id
  from public.payment_allocations pa
  join public.payments p on p.id = pa.payment_id
  join public.invoices i on i.id = pa.invoice_id
  where p.store_id = p_store_id or i.store_id = p_store_id
  order by pa.payment_id, pa.invoice_id
  for update of pa;

  perform ia.invoice_id
  from public.invoice_agreements ia
  join public.invoices i on i.id = ia.invoice_id
  where ia.store_id = p_store_id or i.store_id = p_store_id
  order by ia.invoice_id
  for update of ia;

  perform dn.id
  from public.due_notifications dn
  join public.invoices i on i.id = dn.invoice_id
  where dn.store_id = p_store_id or i.store_id = p_store_id
  order by dn.id
  for update of dn;

  perform l.id
  from public.loans l
  where l.store_id = p_store_id
  order by l.id
  for update of l;

  perform qo.id
  from public.qpay_orders qo
  where qo.store_id = p_store_id
  order by qo.id
  for update of qo;

  perform ss.store_id
  from public.store_subscriptions ss
  left join public.qpay_orders qo on qo.id = ss.last_order_id
  where ss.store_id = p_store_id or qo.store_id = p_store_id
  order by ss.store_id
  for update of ss;

  -- A payment allocation must never bridge registrations. Refuse deletion
  -- instead of mutating another registration if legacy data violates this.
  if exists (
    select 1
    from public.payment_allocations pa
    join public.payments p on p.id = pa.payment_id
    join public.invoices i on i.id = pa.invoice_id
    where (p.store_id = p_store_id or i.store_id = p_store_id)
      and p.store_id <> i.store_id
  ) then
    raise exception 'Cross-registration payment allocation found';
  end if;

  -- Several legacy foreign keys carry both a business row and store_id but do
  -- not enforce that both sides belong to the same registration. Cascading a
  -- mismatched row could otherwise mutate another registration owned by the
  -- same account. Abort before deleting anything if such a link touches the
  -- selected registration.
  if exists (
    select 1
    from public.invoices i
    join public.suppliers s on s.id = i.supplier_id
    where i.store_id <> s.store_id
      and (i.store_id = p_store_id or s.store_id = p_store_id)
    union all
    select 1
    from public.payments p
    join public.suppliers s on s.id = p.supplier_id
    where p.store_id <> s.store_id
      and (p.store_id = p_store_id or s.store_id = p_store_id)
    union all
    select 1
    from public.payments p
    join public.invoices i on i.id = p.invoice_id
    where p.store_id <> i.store_id
      and (p.store_id = p_store_id or i.store_id = p_store_id)
    union all
    select 1
    from public.invoice_agreements ia
    join public.invoices i on i.id = ia.invoice_id
    where ia.store_id <> i.store_id
      and (ia.store_id = p_store_id or i.store_id = p_store_id)
    union all
    select 1
    from public.due_notifications dn
    join public.invoices i on i.id = dn.invoice_id
    where dn.store_id <> i.store_id
      and (dn.store_id = p_store_id or i.store_id = p_store_id)
    union all
    select 1
    from public.store_subscriptions ss
    join public.qpay_orders qo on qo.id = ss.last_order_id
    where ss.store_id <> qo.store_id
      and (ss.store_id = p_store_id or qo.store_id = p_store_id)
  ) then
    raise exception 'Cross-registration relationship found';
  end if;

  select coalesce(
    pg_catalog.array_agg(distinct ii.image_path order by ii.image_path)
      filter (where ii.image_path is not null and pg_catalog.btrim(ii.image_path) <> ''),
    array[]::text[]
  )
    into v_invoice_image_paths
  from public.invoice_images ii
  where exists (
    select 1
    from public.invoices i
    where i.store_id = p_store_id
      and i.id::text = ii.invoice_id
  );

  select coalesce(
    pg_catalog.array_agg(distinct ld.storage_path order by ld.storage_path)
      filter (where pg_catalog.btrim(ld.storage_path) <> ''),
    array[]::text[]
  )
    into v_loan_document_paths
  from public.loan_documents ld
  where ld.store_id = p_store_id;

  -- Keep the owner membership until every permission-guarded child row has
  -- been removed. payment_allocations must precede both payments and invoices
  -- because both foreign keys intentionally use ON DELETE RESTRICT.
  delete from public.payment_allocations pa
  where exists (
    select 1 from public.payments p
    where p.id = pa.payment_id and p.store_id = p_store_id
  ) or exists (
    select 1 from public.invoices i
    where i.id = pa.invoice_id and i.store_id = p_store_id
  );

  delete from public.invoice_images ii
  where exists (
    select 1 from public.invoices i
    where i.store_id = p_store_id and i.id::text = ii.invoice_id
  );
  delete from public.due_notifications where store_id = p_store_id;
  delete from public.invoice_agreements where store_id = p_store_id;
  delete from public.payments where store_id = p_store_id;
  delete from public.invoices where store_id = p_store_id;
  delete from public.suppliers where store_id = p_store_id;

  delete from public.loan_documents where store_id = p_store_id;
  delete from public.loan_installments where store_id = p_store_id;
  delete from public.loans where store_id = p_store_id;

  delete from public.notification_preferences where store_id = p_store_id;
  delete from public.finance_audit_events where store_id = p_store_id;
  delete from public.store_subscriptions where store_id = p_store_id;
  delete from public.qpay_orders where store_id = p_store_id;
  delete from public.store_invites where store_id = p_store_id;
  delete from public.store_members where store_id = p_store_id;

  delete from public.stores where id = p_store_id;
  get diagnostics v_deleted_count = row_count;
  if v_deleted_count <> 1 then
    raise exception 'Registration deletion failed';
  end if;

  if p_admin then perform pg_catalog.set_config('nayad.admin_deleting_store','',true); end if;
  return query
  select
    p_store_id,
    v_store_name,
    v_invoice_image_paths,
    v_loan_document_paths;
end;
$function$;

revoke all on function private.delete_registration_checked(uuid,text,boolean) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.delete_my_registration_impl(p_store_id uuid, p_confirmation text)
 RETURNS TABLE(deleted_store_id uuid, deleted_store_name text, invoice_image_paths text[], loan_document_paths text[])
 LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
 SELECT * FROM private.delete_registration_checked(p_store_id,p_confirmation,false);
$$;

CREATE OR REPLACE FUNCTION private.enforce_store_module_permission()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row jsonb := case when tg_op='DELETE' then pg_catalog.to_jsonb(old) else pg_catalog.to_jsonb(new) end;
  v_store_id uuid;
  v_module text := tg_argv[0];
  v_allowed boolean;
begin
  if auth.uid() is null then return case when tg_op='DELETE' then old else new end; end if;
  if tg_table_name='invoice_images' then
    select i.store_id into v_store_id from public.invoices i where i.id::text=v_row->>'invoice_id';
  else
    v_store_id := nullif(v_row->>'store_id','')::uuid;
  end if;
  if tg_op='DELETE' and v_store_id::text=pg_catalog.current_setting('nayad.admin_deleting_store',true)
     and exists (select 1 from public.system_admins where user_id=auth.uid()) then
    return old;
  end if;
  if tg_op='DELETE' and tg_table_schema='public' and tg_table_name='loan_installments'
    and v_row->>'status'='pending' and coalesce((v_row->>'paid_amount')::numeric,0)=0
    and exists(select 1 from public.loans l where l.id=(v_row->>'loan_id')::uuid and l.store_id=v_store_id)
  then
    v_allowed := private.has_store_permission(v_store_id,'loans','edit');
  elsif tg_op='DELETE' then
    v_allowed := private.has_store_permission(v_store_id,v_module,'owner');
  elsif tg_table_name='invoices' and tg_op='UPDATE' then
    v_allowed := private.has_store_permission(v_store_id,'invoices','edit')
      or (
        private.has_store_permission(v_store_id,'payments','edit')
        and (pg_catalog.to_jsonb(new)-'paid'-'updated_at')
          = (pg_catalog.to_jsonb(old)-'paid'-'updated_at')
      );
  else
    v_allowed := private.has_store_permission(v_store_id,v_module,'edit');
  end if;
  if not coalesce(v_allowed,false) then
    raise exception 'Permission denied for % %',v_module,pg_catalog.lower(tg_op);
  end if;
  return case when tg_op='DELETE' then old else new end;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_store(p_store uuid, p_confirmation text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from public.system_admins where user_id = auth.uid()) then
    raise exception 'Admin required' using errcode = '42501';
  end if;
  if p_confirmation is distinct from 'устгах' then
    raise exception 'Confirmation required';
  end if;
  perform 1 from private.delete_registration_checked(p_store,'УСТГАХ',true);
end;
$function$;