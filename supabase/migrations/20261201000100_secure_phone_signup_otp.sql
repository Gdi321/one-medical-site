-- Private server-side OTP state; no browser role can read or mutate it.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.phone_signup_otps (
  phone text primary key check (phone ~ '^\+20[0-9]{10}$'),
  otp_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  failed_attempts integer not null default 0 check (failed_attempts between 0 and 4),
  locked_until timestamptz,
  verified_at timestamptz,
  consumed_at timestamptz,
  send_window_started_at timestamptz not null default now(),
  send_count integer not null default 1 check (send_count >= 0),
  ip_hash text
);
create table if not exists private.phone_signup_ip_limits (
  ip_hash text primary key,
  window_started_at timestamptz not null default now(),
  attempts integer not null default 1 check (attempts >= 0)
);
alter table private.phone_signup_otps enable row level security;
alter table private.phone_signup_ip_limits enable row level security;
revoke all on table private.phone_signup_otps, private.phone_signup_ip_limits from public, anon, authenticated;
grant all on table private.phone_signup_otps, private.phone_signup_ip_limits to service_role;

create or replace function public.reserve_phone_signup_otp(
  p_phone text, p_otp_hash text, p_expires_at timestamptz, p_ip_hash text default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_row private.phone_signup_otps%rowtype;
  v_ip_attempts integer;
  v_now timestamptz := now();
begin
  delete from private.phone_signup_otps where created_at < v_now - interval '30 days';
  delete from private.phone_signup_ip_limits where window_started_at < v_now - interval '24 hours';

  if p_phone !~ '^\+20[0-9]{10}$' or length(p_otp_hash) <> 64 or p_expires_at <= v_now then
    raise exception 'Invalid OTP reservation.' using errcode = '22023';
  end if;

  if p_ip_hash is not null then
    insert into private.phone_signup_ip_limits(ip_hash,window_started_at,attempts)
    values (p_ip_hash,v_now,1)
    on conflict (ip_hash) do update set
      window_started_at = case
        when private.phone_signup_ip_limits.window_started_at <= v_now - interval '1 hour' then v_now
        else private.phone_signup_ip_limits.window_started_at
      end,
      attempts = case
        when private.phone_signup_ip_limits.window_started_at <= v_now - interval '1 hour' then 1
        else private.phone_signup_ip_limits.attempts + 1
      end
    returning attempts into v_ip_attempts;
    if v_ip_attempts > 10 then
      return jsonb_build_object('status','ip_limit','retry_after_seconds',3600);
    end if;
  end if;

  select * into v_row from private.phone_signup_otps where phone = p_phone for update;
  if found then
    if v_row.locked_until is not null and v_row.locked_until > v_now then
      return jsonb_build_object('status','locked','retry_after_seconds',ceil(extract(epoch from (v_row.locked_until-v_now))));
    end if;
    if v_row.created_at > v_now - interval '60 seconds' then
      return jsonb_build_object('status','cooldown','retry_after_seconds',ceil(extract(epoch from (v_row.created_at + interval '60 seconds' - v_now))));
    end if;
    if v_row.send_window_started_at > v_now - interval '30 minutes' and v_row.send_count >= 3 then
      return jsonb_build_object('status','send_limit','retry_after_seconds',ceil(extract(epoch from (v_row.send_window_started_at + interval '30 minutes' - v_now))));
    end if;
    update private.phone_signup_otps
    set otp_hash=p_otp_hash, created_at=v_now, expires_at=p_expires_at,
        failed_attempts=case
          when (v_row.locked_until is not null and v_row.locked_until <= v_now)
            or v_row.send_window_started_at <= v_now - interval '30 minutes' then 0
          else v_row.failed_attempts
        end,
        locked_until=null, verified_at=null, consumed_at=null,
        ip_hash=p_ip_hash,
        send_window_started_at=case when send_window_started_at <= v_now - interval '30 minutes' then v_now else send_window_started_at end,
        send_count=case when send_window_started_at <= v_now - interval '30 minutes' then 1 else send_count+1 end
    where phone=p_phone;
  else
    insert into private.phone_signup_otps(phone,otp_hash,expires_at,ip_hash)
    values (p_phone,p_otp_hash,p_expires_at,p_ip_hash);
  end if;
  return jsonb_build_object('status','reserved');
end;
$function$;

create or replace function public.check_phone_signup_otp(p_phone text, p_candidate_hash text)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_row private.phone_signup_otps%rowtype;
  v_attempts integer;
  v_lock_until timestamptz;
begin
  select * into v_row from private.phone_signup_otps where phone=p_phone for update;
  if not found then return jsonb_build_object('status','missing'); end if;
  if v_row.locked_until is not null and v_row.locked_until > now() then
    return jsonb_build_object('status','locked','retry_after_seconds',ceil(extract(epoch from (v_row.locked_until-now()))));
  end if;
  if v_row.expires_at <= now() then return jsonb_build_object('status','expired'); end if;
  if v_row.consumed_at is not null then return jsonb_build_object('status','consumed'); end if;
  if v_row.verified_at is not null then return jsonb_build_object('status','verified'); end if;

  if v_row.otp_hash = p_candidate_hash then
    update private.phone_signup_otps set verified_at=now() where phone=p_phone;
    return jsonb_build_object('status','verified');
  end if;

  v_attempts := v_row.failed_attempts + 1;
  if v_attempts >= 4 then
    v_lock_until := now() + interval '10 minutes';
    update private.phone_signup_otps set failed_attempts=4, locked_until=v_lock_until where phone=p_phone;
    return jsonb_build_object('status','locked','attempts',4,'retry_after_seconds',600);
  end if;
  update private.phone_signup_otps set failed_attempts=v_attempts where phone=p_phone;
  return jsonb_build_object('status','invalid','attempts',v_attempts,'attempts_remaining',4-v_attempts);
end;
$function$;

revoke all on function public.reserve_phone_signup_otp(text,text,timestamptz,text) from public, anon, authenticated;
revoke all on function public.check_phone_signup_otp(text,text) from public, anon, authenticated;
grant execute on function public.reserve_phone_signup_otp(text,text,timestamptz,text) to service_role;
grant execute on function public.check_phone_signup_otp(text,text) to service_role;

-- Reject direct phone signups unless the server has verified the OTP first.
create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_verified boolean := false;
begin
  if new.phone is not null then
    update private.phone_signup_otps
    set consumed_at=now()
    where phone=new.phone
      and verified_at is not null
      and verified_at >= now() - interval '5 minutes'
      and consumed_at is null
      and (locked_until is null or locked_until <= now())
    returning true into v_verified;
    if not coalesce(v_verified,false) then
      raise exception 'Phone signup requires verified SMS OTP.' using errcode = '42501';
    end if;
  end if;

  insert into public.profiles (id,full_name,organization_name,organization_type,phone)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name',''),120),
    left(coalesce(new.raw_user_meta_data ->> 'organization_name',''),120),
    case when new.raw_user_meta_data ->> 'organization_type' in ('pharmacy','distributor')
      then new.raw_user_meta_data ->> 'organization_type' else '' end,
    left(coalesce(new.raw_user_meta_data ->> 'phone',''),30)
  )
  on conflict (id) do nothing;
  return new;
end;
$function$;
