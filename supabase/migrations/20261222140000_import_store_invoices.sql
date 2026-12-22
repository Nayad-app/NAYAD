create or replace function public.import_store_invoices(p_store_id uuid,p_rows jsonb)
returns integer language plpgsql security invoker set search_path = pg_catalog,public as $$
declare batch record; imported integer := 0;
begin
  if auth.uid() is null or not coalesce(private.has_store_permission(p_store_id,'invoices','edit'),false) then
    raise exception 'Дэлгүүрт падаан бүртгэх эрхгүй.';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
    raise exception '1–500 падаан оруулна уу.';
  end if;
  for batch in
    select (item->>'supplier_id')::uuid as supplier_id,jsonb_agg(item order by ord) as items
    from jsonb_array_elements(p_rows) with ordinality as x(item,ord)
    group by 1 order by 1
  loop
    perform 1 from public.suppliers where id=batch.supplier_id and store_id=p_store_id for share;
    if not found then raise exception 'Харилцагч энэ дэлгүүрт бүртгэлгүй байна.'; end if;
    imported:=imported+public.import_supplier_invoices(batch.supplier_id,batch.items);
  end loop;
  return imported;
end $$;
revoke all on function public.import_store_invoices(uuid,jsonb) from public,anon;
grant execute on function public.import_store_invoices(uuid,jsonb) to authenticated;
