-- Map pins are independent of the attendance geofence.
create table public.admin_store_pins (
  store_id uuid primary key references public.stores(id) on delete cascade,
  latitude double precision not null check(latitude between -90 and 90),
  longitude double precision not null check(longitude between -180 and 180)
);
alter table public.admin_store_pins enable row level security;
revoke all on public.admin_store_pins from public, anon, authenticated;

create function public.admin_store_map() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.system_admins where user_id=auth.uid()) then
    raise exception 'Admin required' using errcode='42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'name',s.name,'address',s.address,
    'lat',coalesce(p.latitude,a.latitude),'lng',coalesce(p.longitude,a.longitude),
    'kind',case when sub.store_id is null then 'free'
      when sub.plan_code='trial' then 'trial'
      when extract(year from sub.current_period_end)=9999 then 'gift'
      when o.status='paid' and o.paid_amount>0 then 'paid' else 'gift' end,
    'until',sub.current_period_end) order by s.name,s.id),'[]'::jsonb)
    from public.stores s
    left join public.admin_store_pins p on p.store_id=s.id
    left join public.staff_store_settings a on a.store_id=s.id
    left join public.store_subscriptions sub on sub.store_id=s.id and sub.status='active'
      and sub.current_period_end>now()
    left join public.qpay_orders o on o.id=sub.last_order_id and o.store_id=s.id);
end $$;

create function public.admin_set_store_pin(p_store uuid,p_lat double precision,p_lng double precision)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.system_admins where user_id=auth.uid()) then
    raise exception 'Admin required' using errcode='42501';
  end if;
  insert into public.admin_store_pins(store_id,latitude,longitude) values(p_store,p_lat,p_lng)
  on conflict(store_id) do update set latitude=excluded.latitude,longitude=excluded.longitude;
end $$;
revoke all on function public.admin_store_map(), public.admin_set_store_pin(uuid,double precision,double precision) from public,anon;
grant execute on function public.admin_store_map(), public.admin_set_store_pin(uuid,double precision,double precision) to authenticated;
