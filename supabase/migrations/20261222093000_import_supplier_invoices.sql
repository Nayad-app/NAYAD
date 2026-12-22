create or replace function public.import_supplier_invoices(p_supplier_id uuid,p_rows jsonb)
returns integer language plpgsql security invoker set search_path = pg_catalog,public as $$
declare r record; v_no text; v_store uuid; v_count integer := 0;
begin
  select store_id into v_store from public.suppliers where id=p_supplier_id;
  if auth.uid() is null or v_store is null or not coalesce(private.has_store_permission(v_store,'invoices','edit'),false) then
    raise exception 'Харилцагчид хандах эрхгүй.';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
    raise exception '1–500 падаан оруулна уу.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_supplier_id::text,0));
  for r in select * from jsonb_to_recordset(p_rows) as x(id uuid,line integer,date date,due date,no text,amount numeric,note text) loop
    if r.id is null or r.date is null or r.due is null or r.due<r.date or r.amount is null or
       r.amount<=0 or r.amount<>round(r.amount,2) or length(r.note)>500 then
      raise exception '%-р мөрийн мэдээлэл буруу.',r.line;
    end if;
    v_no:=coalesce(nullif(trim(r.no),''),'INV-'||r.id::text);
    -- An acknowledged invoice may be retried after a lost network response.
    if exists(select 1 from public.invoices where id=r.id and supplier_id=p_supplier_id and
       created_by=auth.uid() and status='confirmed' and invoice_no=v_no and amount=r.amount
       and invoice_date=r.date and due_date=r.due and coalesce(note,'')=coalesce(r.note,'')) then
      v_count:=v_count+1; continue;
    end if;
    if exists(select 1 from public.invoices where id=r.id or
      (supplier_id=p_supplier_id and lower(trim(invoice_no))=lower(v_no))) then
      raise exception '%-р мөр: падааны дугаар давхардсан.',r.line;
    end if;
    perform public.save_invoice_draft(r.id,p_supplier_id,v_no,r.date,r.due,r.amount,0,null,null);
    perform public.confirm_invoice_with_note(r.id,r.note);
    v_count:=v_count+1;
  end loop;
  return v_count;
end $$;
revoke all on function public.import_supplier_invoices(uuid,jsonb) from public,anon;
grant execute on function public.import_supplier_invoices(uuid,jsonb) to authenticated;
