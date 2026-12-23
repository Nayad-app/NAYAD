create table private.admin_inbox (
 id uuid primary key default gen_random_uuid(),
 recipient uuid not null references public.system_admins(user_id) on delete cascade,
 store_id uuid not null references public.stores(id) on delete cascade,
 kind text not null check(kind in ('registration','payment')), source_id uuid not null,
 store_name text not null, actor_name text, amount numeric, months integer, ends_at timestamptz,
 occurred_at timestamptz not null, read_at timestamptz,
 unique(recipient,kind,source_id)
);
create index admin_inbox_recent on private.admin_inbox(recipient,occurred_at desc,id);
create table private.admin_push_jobs (
 id uuid primary key default gen_random_uuid(),
 notice uuid not null references private.admin_inbox(id) on delete cascade,
 device uuid not null references public.web_push_subscriptions(id) on delete cascade,
 attempts integer not null default 0, retry_at timestamptz not null default now(), token uuid,
 unique(notice,device)
);
revoke all on private.admin_inbox,private.admin_push_jobs from public,anon,authenticated;
create function private.queue_admin_notice() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.admin_push_jobs(notice,device)
 select new.id,s.id from public.web_push_subscriptions s where s.user_id=new.recipient
 and exists(select 1 from public.push_reminder_settings p where p.user_id=s.user_id and p.enabled);
 return null;
end $$;
create trigger admin_notice_devices after insert on private.admin_inbox for each row execute function private.queue_admin_notice();

create function private.notify_registration() returns trigger language plpgsql security definer set search_path='' as $$
declare owner_id uuid;
begin
 select m.user_id into owner_id from public.store_members m where m.store_id=new.id and m.role='owner' order by m.created_at limit 1;
 if owner_id is null or exists(select 1 from public.store_members m join public.stores s on s.id=m.store_id
 where m.user_id=owner_id and m.role='owner' and s.id<>new.id and s.registration_completed_at<=new.registration_completed_at) then return null; end if;
 insert into private.admin_inbox(recipient,store_id,kind,source_id,store_name,actor_name,occurred_at)
 select a.user_id,new.id,'registration',owner_id,new.name,p.full_name,new.registration_completed_at
 from public.system_admins a left join public.profiles p on p.id=owner_id on conflict do nothing;
 return null;
end $$;
create constraint trigger admin_registration_insert after insert on public.stores deferrable initially deferred for each row
 when(new.registration_completed_at is not null) execute function private.notify_registration();
create constraint trigger admin_registration_update after update on public.stores deferrable initially deferred for each row
 when(old.registration_completed_at is null and new.registration_completed_at is not null) execute function private.notify_registration();

create function private.notify_plus_payment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.admin_inbox(recipient,store_id,kind,source_id,store_name,amount,months,ends_at,occurred_at)
 select a.user_id,s.id,'payment',o.id,s.name,o.paid_amount,o.duration_months,new.current_period_end,o.paid_at
 from public.qpay_orders o join public.stores s on s.id=o.store_id cross join public.system_admins a
 where o.id=new.last_order_id and o.store_id=new.store_id and o.status='paid' and o.paid_at is not null on conflict do nothing;
 return null;
end $$;
create trigger admin_paid_subscription after insert or update of last_order_id on public.store_subscriptions for each row
 when(new.last_order_id is not null) execute function private.notify_plus_payment();
revoke all on function private.notify_plus_payment(),private.notify_registration(),private.queue_admin_notice() from public,anon,authenticated;

create function public.admin_notifications(p_read uuid default null,p_limit integer default 30) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if not exists(select 1 from public.system_admins where user_id=uid) then raise exception 'Админы эрх шаардлагатай' using errcode='42501'; end if;
 if p_read is not null then update private.admin_inbox set read_at=coalesce(read_at,now()) where recipient=uid and id=p_read; end if;
 return jsonb_build_object('unread',(select count(*) from private.admin_inbox where recipient=uid and read_at is null),
 'items',coalesce((select jsonb_agg(to_jsonb(t) order by occurred_at desc,id) from
 (select id,store_id,kind,store_name,actor_name,amount,months,ends_at,occurred_at,read_at from private.admin_inbox where recipient=uid
 order by occurred_at desc,id limit greatest(1,least(p_limit,500))) t),'[]'::jsonb));
end $$;
revoke all on function public.admin_notifications(uuid,integer) from public,anon;
grant execute on function public.admin_notifications(uuid,integer) to authenticated;

-- Share the existing authenticated scheduler and sender, preserving ordinary reminders.
alter function public.claim_push_reminders() rename to claim_store_push_reminders;
alter function public.finish_push_reminder(uuid,uuid,integer) rename to finish_store_push_reminder;
create function public.claim_push_reminders() returns table(delivery_id uuid,claim_token uuid,subscription_id uuid,endpoint text,p256dh text,auth text,payload jsonb)
language sql security definer set search_path='' as $$
 with candidates as (
 select j.id from private.admin_push_jobs j join private.admin_inbox n on n.id=j.notice
 join public.web_push_subscriptions s on s.id=j.device and s.user_id=n.recipient
 where j.attempts<5 and j.retry_at<=now() and n.occurred_at>now()-interval '1 day'
 and exists(select 1 from public.push_reminder_settings p where p.user_id=n.recipient and p.enabled)
 order by j.retry_at limit 25 for update of j skip locked
 ),claimed as (update private.admin_push_jobs j set attempts=j.attempts+1,retry_at=now()+interval '5 minutes',token=gen_random_uuid()
 from candidates c where c.id=j.id returning j.*)
 select j.id,j.token,s.id,s.endpoint,s.p256dh,s.auth,jsonb_build_object('title','NAYAD · Админ',
 'body',case n.kind when 'payment' then 'Plus төлбөр баталгаажлаа' else 'Шинэ хэрэглэгч бүртгүүллээ' end,
 'tag','admin-'||n.id::text,'admin_notice',n.id)
 from claimed j join private.admin_inbox n on n.id=j.notice join public.web_push_subscriptions s on s.id=j.device
 union all select * from public.claim_store_push_reminders();
$$;
create function public.finish_push_reminder(p_id uuid,p_token uuid,p_status integer) returns void language plpgsql security definer set search_path='' as $$
declare dev uuid;
begin
 select device into dev from private.admin_push_jobs where id=p_id and token=p_token for update;
 if not found then perform public.finish_store_push_reminder(p_id,p_token,p_status);return;end if;
 if p_status in (404,410) then delete from public.web_push_subscriptions where id=dev;
 elsif p_status between 200 and 299 then delete from private.admin_push_jobs where id=p_id;
 else update private.admin_push_jobs set token=null where id=p_id;end if;
end $$;
revoke all on function public.claim_push_reminders(),public.finish_push_reminder(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.claim_push_reminders(),public.finish_push_reminder(uuid,uuid,integer) to service_role;
select cron.schedule('nayad-admin-push-cleanup','25 3 * * *',
 'delete from private.admin_push_jobs j using private.admin_inbox n where j.notice=n.id and n.occurred_at<now()-interval ''1 day''');
