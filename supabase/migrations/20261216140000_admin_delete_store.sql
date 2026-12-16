create function public.admin_delete_store(p_store uuid, p_confirmation text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.system_admins where user_id = auth.uid()) then
    raise exception 'Admin required' using errcode = '42501';
  end if;
  if p_confirmation is distinct from 'устгах' then
    raise exception 'Confirmation required';
  end if;
  delete from public.stores where id = p_store;
  if not found then raise exception 'Store not found'; end if;
end;
$$;
revoke all on function public.admin_delete_store(uuid,text) from public, anon;
grant execute on function public.admin_delete_store(uuid,text) to authenticated;
