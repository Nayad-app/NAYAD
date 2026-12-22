create table private.store_creation_info (
 store_id uuid primary key references public.stores on delete cascade,
 creator_id uuid not null, device text not null
);
create table private.store_access_events (
 id bigint generated always as identity primary key,
 store_id uuid not null references public.stores on delete cascade,
 user_id uuid not null, session_id uuid not null, device text not null,
 at timestamptz not null default clock_timestamp()
);
create index on private.store_access_events(store_id,id desc);
create index on private.store_access_events(session_id,id desc);
create index on private.store_access_events(at);
create table private.store_member_last_access (
 store_id uuid not null references public.stores on delete cascade,
 user_id uuid not null, at timestamptz not null, primary key(store_id,user_id)
);
revoke all on private.store_creation_info, private.store_access_events, private.store_member_last_access from public,anon,authenticated;
create function private.store_access_device() returns text language sql stable set search_path='' as $$
 with header as (select lower(coalesce(nullif(current_setting('request.headers',true),'')::jsonb->>'user-agent','')) ua)
 select case when ua like '%iphone%' then 'iPhone' when ua like '%ipad%' then 'iPad' when ua like '%android%' then 'Android' when ua like '%windows%' then 'Windows' when ua like '%macintosh%' then 'Mac' when ua like '%linux%' then 'Linux' else 'Тодорхойгүй' end ||
 case when ua ~ 'edg(e|a|ios)?/' then ' · Edge' when ua ~ 'firefox|fxios' then ' · Firefox' when ua ~ 'chrome|crios' then ' · Chrome' when ua like '%safari%' then ' · Safari' else '' end from header
$$;
create function private.note_store_creation() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is not null then
 insert into private.store_creation_info values(new.id,auth.uid(),private.store_access_device());
 end if;
 return new;
end $$;
create trigger record_store_creator after insert on public.stores for each row execute function private.note_store_creation();
revoke all on function private.note_store_creation(),private.store_access_device() from public,authenticated,anon;
create function public.record_store_access(p_store uuid) returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid uuid:=(auth.jwt()->>'session_id')::uuid; seen timestamptz;
begin
 if uid is null or sid is null or not exists(select 1 from public.store_members where store_id=p_store and user_id=uid) then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(sid::text,1));
 if (select store_id from private.store_access_events where session_id=sid and user_id=uid order by id desc limit 1) is not distinct from p_store then return; end if;
 insert into private.store_access_events(store_id,user_id,session_id,device) values(p_store,uid,sid,private.store_access_device()) returning at into seen;
 insert into private.store_member_last_access values(p_store,uid,seen) on conflict(store_id,user_id) do update set at=greatest(excluded.at,private.store_member_last_access.at);
end $$;
create function public.admin_store_access_page(p_store uuid,p_before bigint default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.system_admins where user_id=auth.uid()) then raise insufficient_privilege; end if;
 return (select coalesce(jsonb_agg(to_jsonb(e) order by e.id desc),'[]') from
 (select a.id,a.at,a.user_id,a.device,p.full_name as name from private.store_access_events a left join public.profiles p on p.id=a.user_id where a.store_id=p_store and a.at>=now()-interval '90 days' and (p_before is null or a.id<p_before) order by a.id desc limit 21) e);
end $$;
create or replace function public.admin_store_detail(p_store uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.system_admins where user_id=auth.uid()) then raise insufficient_privilege; end if;
 return jsonb_build_object(
 'registration',(select jsonb_build_object('created',s.created_at,'complete',s.registration_completed_at,'creator',c.creator_id,'name',p.full_name,'device',c.device) from public.stores s left join private.store_creation_info c on c.store_id=s.id left join public.profiles p on p.id=c.creator_id where s.id=p_store),
 'members',(select coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'name',coalesce(nullif(p.full_name,''),p.phone,'Гишүүн'),'role',m.role,'last',l.at) order by (m.role='owner') desc,m.created_at),'[]') from public.store_members m left join public.profiles p on p.id=m.user_id left join private.store_member_last_access l on l.store_id=m.store_id and l.user_id=m.user_id where m.store_id=p_store),
 'payments',(select coalesce(jsonb_agg(jsonb_build_object('at',o.paid_at,'months',o.duration_months,'amount',coalesce(o.paid_amount,o.amount)) order by o.paid_at desc nulls last),'[]') from public.qpay_orders o where o.store_id=p_store and o.status='paid')
 );
end $$;
revoke all on function public.record_store_access(uuid),public.admin_store_access_page(uuid,bigint),public.admin_store_detail(uuid) from public,anon;
grant execute on function public.record_store_access(uuid),public.admin_store_access_page(uuid,bigint),public.admin_store_detail(uuid) to authenticated;
select cron.schedule('nayad-purge-store-access','15 18 * * *',$job$delete from private.store_access_events where at<now()-interval '90 days'$job$);
