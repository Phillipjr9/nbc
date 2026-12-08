-- Restrict a customer independently from account holds.
-- Installation must be coordinated with the admin UI and Auth administration.
create table if not exists private.customer_access_restrictions (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
revoke all on private.customer_access_restrictions from public, anon, authenticated;
create table if not exists private.customer_security_events (
  event_id bigint generated always as identity primary key,
  actor_id uuid not null, profile_id uuid not null,
  action text not null, created_at timestamptz not null default now()
);
revoke all on private.customer_security_events from public, anon, authenticated;

create or replace function public.admin_set_customer_access(p_profile_id uuid, p_expected_version bigint, p_restricted boolean)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare p public.profiles; changed integer;
begin
  if auth.uid() is null or public.is_superadmin() is distinct from true then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_profile_id is null or p_expected_version is null or p_restricted is null then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  -- Serialize with customer financial mutations locking the same profile row.
  select * into p from public.profiles where id = p_profile_id for update;
  if not found or p.access_version <> p_expected_version then
    raise exception 'Profile changed; reload before changing access' using errcode = '40001';
  end if;
  -- Never use customer controls to restrict a superadministrator's identity.
  if exists (select 1 from private.profile_owners o join private.superadmins a on a.user_id=o.user_id where o.profile_id=p_profile_id)
    or exists (select 1 from auth.users u join private.superadmins a on a.user_id=u.id where lower(trim(u.email))=lower(trim(p.email))) then
    raise exception 'Cannot restrict an administrator' using errcode = '42501';
  end if;
  if p_restricted then
    insert into private.customer_access_restrictions(profile_id,actor_id) values(p_profile_id,auth.uid()) on conflict (profile_id) do nothing;
  else
    delete from private.customer_access_restrictions where profile_id=p_profile_id;
  end if;
  get diagnostics changed = row_count;
  if changed > 0 then
    insert into private.customer_security_events(actor_id,profile_id,action) values(auth.uid(),p_profile_id,case when p_restricted then 'restricted' else 'restored' end);
    -- Advance the existing profile version so concurrent admin actions cannot
    -- silently override an access decision made since their last reload.
    update public.profiles set updated_at=now() where id=p_profile_id;
  end if;
end $$;
revoke all on function public.admin_set_customer_access(uuid,bigint,boolean) from public, anon, authenticated;
grant execute on function public.admin_set_customer_access(uuid,bigint,boolean) to authenticated;

-- Even an already-issued JWT cannot read a restricted customer's profile.
create or replace function public.customer_profile_read()
returns table (id uuid, email text, full_name text, role_label text, account_kind text,
  status text, member_since text, branch_name text, advisor_name text,
  profile_data jsonb, updated_at timestamptz, access_version bigint)
language sql stable security definer set search_path = pg_catalog as $$
  select p.id, p.email, p.full_name, p.role_label, p.account_kind, p.status,
    p.member_since, p.branch_name, p.advisor_name,
    coalesce(p.profile_data, '{}'::jsonb) - 'password' - 'pin', p.updated_at, p.access_version
  from public.profiles p join private.profile_owners o on o.profile_id = p.id
  where auth.uid() is not null and o.user_id = auth.uid()
    and not exists (select 1 from private.customer_access_restrictions r where r.profile_id=p.id);
$$;

-- Covers the existing customer contact and internal-transfer RPCs, including
-- sessions issued before restriction. Admin operations continue to work.
create or replace function private.deny_restricted_customer_write()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if auth.uid() is not null and public.is_superadmin() is distinct from true
    and exists (select 1 from private.profile_owners o join private.customer_access_restrictions r on r.profile_id=o.profile_id
      where o.profile_id=old.id and o.user_id=auth.uid()) then
    raise exception 'Customer access is restricted' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists deny_restricted_customer_write on public.profiles;
create trigger deny_restricted_customer_write before update on public.profiles for each row execute function private.deny_restricted_customer_write();

-- A restricted identity must not claim a profile while access is disabled.
create or replace function private.deny_restricted_customer_claim()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if exists (select 1 from private.customer_access_restrictions where profile_id=new.profile_id) then
    raise exception 'Customer access is restricted' using errcode='42501';
  end if;
  return new;
end $$;
drop trigger if exists deny_restricted_customer_claim on private.profile_owners;
create trigger deny_restricted_customer_claim before insert on private.profile_owners for each row execute function private.deny_restricted_customer_claim();

-- Read only non-secret security status; resolve using the server-side profile ID,
-- never an email or user ID supplied by the client.
create or replace function public.admin_customer_security(p_profile_id uuid)
returns table (restricted boolean, access_version bigint, has_auth boolean, has_email_identity boolean)
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if auth.uid() is null or public.is_superadmin() is distinct from true then raise exception 'Not authorized' using errcode='42501'; end if;
  return query select exists(select 1 from private.customer_access_restrictions r where r.profile_id=p.id), p.access_version,
    (select count(*) = 1 from auth.users u where lower(trim(u.email)) = lower(trim(p.email)) and u.email_confirmed_at is not null),
    exists(select 1 from auth.users u join auth.identities i on i.user_id=u.id and i.provider='email' where lower(trim(u.email))=lower(trim(p.email)))
    from public.profiles p where p.id=p_profile_id;
end $$;
revoke all on function public.admin_customer_security(uuid) from public, anon, authenticated;
grant execute on function public.admin_customer_security(uuid) to authenticated;

-- This resolver never accepts an arbitrary Auth ID. It rejects duplicate email
-- matches, conflicting ownership, unconfirmed users, and all superadmins.
create or replace function public.admin_resolve_customer_auth(p_profile_id uuid, p_expected_version bigint)
returns table (user_id uuid, email text) language plpgsql security definer set search_path=pg_catalog as $$
declare p public.profiles; uid uuid;
begin
  if auth.uid() is null or public.is_superadmin() is distinct from true then raise exception 'Not authorized' using errcode='42501'; end if;
  select * into p from public.profiles where id=p_profile_id;
  if not found or p.access_version <> p_expected_version then raise exception 'Profile changed; reload' using errcode='40001'; end if;
  if (select count(*) from public.profiles where lower(trim(profiles.email))=lower(trim(p.email))) <> 1
    or (select count(*) from auth.users where lower(trim(users.email))=lower(trim(p.email))) <> 1 then
    raise exception 'Matching login not uniquely identified' using errcode='22023';
  end if;
  select u.id into uid from auth.users u where lower(trim(u.email))=lower(trim(p.email)) and u.email_confirmed_at is not null;
  if uid is null or exists(select 1 from private.superadmins a where a.user_id=uid)
    or exists(select 1 from private.profile_owners o where (o.profile_id=p.id and o.user_id<>uid) or (o.user_id=uid and o.profile_id<>p.id)) then
    raise exception 'Customer login is unavailable or conflicts with another owner' using errcode='42501';
  end if;
  insert into private.customer_security_events(actor_id,profile_id,action) values(auth.uid(),p_profile_id,'password_change_requested');
  return query select uid, p.email;
end $$;
revoke all on function public.admin_resolve_customer_auth(uuid,bigint) from public, anon, authenticated;
grant execute on function public.admin_resolve_customer_auth(uuid,bigint) to authenticated;
