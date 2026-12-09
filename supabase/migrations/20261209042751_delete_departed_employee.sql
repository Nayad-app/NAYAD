-- Only an owner may explicitly erase a previously deactivated employee.
create function private.delete_departed_employee(p_store_id uuid,p_employee_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare actor_key text := 'e:' || p_employee_id;
begin
  perform 1 from public.store_members where store_id=p_store_id and user_id=auth.uid() and role='owner' for share;
  if not found then raise exception 'Зөвхөн эзэмшигч устгана.'; end if;
  perform 1 from public.staff_employees where id=p_employee_id and store_id=p_store_id and not active for update;
  if not found then raise exception 'Ажлаас гарсан ажилтан олдсонгүй.'; end if;
  delete from private.staff_reads where store_id=p_store_id and (actor=actor_key or thread=actor_key);
  delete from private.staff_messages where store_id=p_store_id and (sender=actor_key or recipient=actor_key);
  delete from private.staff_media where store_id=p_store_id and actor=actor_key;
  delete from private.staff_applications where store_id=p_store_id and employee_id=p_employee_id;
  delete from public.staff_employees where id=p_employee_id and store_id=p_store_id and not active;
end $$;
revoke all on function private.delete_departed_employee(uuid,uuid) from public,anon,authenticated;
grant execute on function private.delete_departed_employee(uuid,uuid) to authenticated;
create function public.delete_departed_employee(p_store_id uuid,p_employee_id uuid)
returns void language sql security invoker set search_path='' as $$
  select private.delete_departed_employee(p_store_id,p_employee_id);
$$;
revoke all on function public.delete_departed_employee(uuid,uuid) from public,anon,authenticated;
grant execute on function public.delete_departed_employee(uuid,uuid) to authenticated;
