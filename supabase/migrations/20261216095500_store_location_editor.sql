-- Store map pins are deliberately separate from staff attendance coordinates.
create function private.can_place_store_pin(p_store uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.system_admins where user_id=auth.uid())
 or exists(select 1 from public.store_members where store_id=p_store and user_id=auth.uid()
           and role in ('owner','manager'))
$$;
revoke all on function private.can_place_store_pin(uuid) from public,anon,authenticated;

create or replace function public.admin_set_store_pin(p_store uuid,p_lat double precision,p_lng double precision)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.can_place_store_pin(p_store) then raise exception 'Access denied' using errcode='42501'; end if;
 insert into public.admin_store_pins(store_id,latitude,longitude) values(p_store,p_lat,p_lng)
 on conflict(store_id) do update set latitude=excluded.latitude,longitude=excluded.longitude;
end $$;

create function public.store_map_pin(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.can_place_store_pin(p_store) then raise exception 'Access denied' using errcode='42501'; end if;
 return (select jsonb_build_object('lat',coalesce(p.latitude,a.latitude),'lng',coalesce(p.longitude,a.longitude))
 from public.stores s left join public.admin_store_pins p on p.store_id=s.id
 left join public.staff_store_settings a on a.store_id=s.id where s.id=p_store);
end $$;
revoke all on function public.store_map_pin(uuid) from public,anon;
grant execute on function public.store_map_pin(uuid) to authenticated;

create function public.admin_store_detail(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.system_admins where user_id=auth.uid()) then raise exception 'Access denied' using errcode='42501'; end if;
 return jsonb_build_object(
  'members',(select coalesce(jsonb_agg(jsonb_build_object('name',coalesce(nullif(p.full_name,''),p.phone,'Гишүүн'),'role',m.role) order by m.created_at),'[]') from public.store_members m left join public.profiles p on p.id=m.user_id where m.store_id=p_store),
  'payments',(select coalesce(jsonb_agg(jsonb_build_object('at',o.paid_at,'months',o.duration_months,'amount',coalesce(o.paid_amount,o.amount)) order by o.paid_at desc),'[]') from public.qpay_orders o where o.store_id=p_store and o.status='paid')
 );
end $$;
revoke all on function public.admin_store_detail(uuid) from public,anon;
grant execute on function public.admin_store_detail(uuid) to authenticated;
