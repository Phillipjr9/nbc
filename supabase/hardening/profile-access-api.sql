-- Applied to the connected Supabase project as secure_profile_access_api.
-- Direct table grants remain revoked. Frontend integration and customer
-- operations need end-to-end testing before live rollout. Email verification
-- must remain enabled, and customer activation requires working email delivery.
-- Whole-document updates use a version check; callers must handle conflicts.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- A monotonic version is safer than timestamps, which can repeat within a
-- transaction or be affected by clock changes. Every write, including legacy
-- support updates, advances it.
alter table public.profiles add column if not exists access_version bigint not null default 1;
create or replace function private.bump_profile_access_version()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  new.access_version := old.access_version + 1;
  return new;
end;
$$;
drop trigger if exists profiles_bump_access_version on public.profiles;
create trigger profiles_bump_access_version before update on public.profiles
for each row execute function private.bump_profile_access_version();

-- A profile is linked to an Auth identity explicitly; matching an email alone
-- does not prove ownership. Only a privileged operator may provision this map.
create table if not exists private.profile_owners (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade
);
revoke all on private.profile_owners from public, anon, authenticated;

create or replace function public.admin_profiles_read()
returns setof public.profiles
language plpgsql security definer set search_path = pg_catalog
as $$
begin
  if not public.is_superadmin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  return query select (jsonb_populate_record(null::public.profiles,
    to_jsonb(p) || jsonb_build_object('profile_data', coalesce(p.profile_data, '{}'::jsonb) - 'password' - 'pin'))).*
    from public.profiles p order by p.updated_at desc;
end;
$$;

create or replace function public.admin_profile_create(p_profile jsonb)
returns public.profiles
language plpgsql security definer set search_path = pg_catalog
as $$
declare v_row public.profiles;
begin
  if not public.is_superadmin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if jsonb_typeof(p_profile) <> 'object' or nullif(trim(p_profile->>'email'), '') is null
     or nullif(trim(p_profile->>'full_name'), '') is null
     or jsonb_typeof(p_profile->'profile_data') is distinct from 'object' then
    raise exception 'Invalid profile' using errcode = '22023';
  end if;
  insert into public.profiles (email, full_name, role_label, account_kind, status,
    member_since, branch_name, advisor_name, profile_data)
  values (trim(p_profile->>'email'), p_profile->>'full_name', p_profile->>'role_label',
    p_profile->>'account_kind', coalesce(p_profile->>'status', 'active'),
    p_profile->>'member_since', p_profile->>'branch_name', p_profile->>'advisor_name',
    (p_profile->'profile_data') - 'password' - 'pin') returning * into v_row;
  v_row.profile_data := coalesce(v_row.profile_data, '{}'::jsonb) - 'password' - 'pin';
  return v_row;
end;
$$;

create or replace function public.admin_profile_update(p_id uuid, p_expected_version bigint, p_profile jsonb)
returns public.profiles
language plpgsql security definer set search_path = pg_catalog
as $$
declare v_row public.profiles;
begin
  if not public.is_superadmin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_id is null or p_expected_version is null or jsonb_typeof(p_profile) is distinct from 'object'
     or (p_profile ? 'email' and nullif(trim(p_profile->>'email'), '') is null)
     or (p_profile ? 'full_name' and nullif(trim(p_profile->>'full_name'), '') is null)
     or jsonb_typeof(p_profile->'profile_data') is distinct from 'object' then
    raise exception 'Invalid profile or version' using errcode = '22023';
  end if;
  update public.profiles set
    email = case when p_profile ? 'email' then trim(p_profile->>'email') else email end,
    full_name = case when p_profile ? 'full_name' then p_profile->>'full_name' else full_name end,
    role_label = case when p_profile ? 'role_label' then p_profile->>'role_label' else role_label end,
    account_kind = case when p_profile ? 'account_kind' then p_profile->>'account_kind' else account_kind end,
    status = case when p_profile ? 'status' then p_profile->>'status' else status end,
    member_since = case when p_profile ? 'member_since' then p_profile->>'member_since' else member_since end,
    branch_name = case when p_profile ? 'branch_name' then p_profile->>'branch_name' else branch_name end,
    advisor_name = case when p_profile ? 'advisor_name' then p_profile->>'advisor_name' else advisor_name end,
    -- The browser sends only deliberately changed top-level fields. Retain
    -- untouched raw JSON (including legacy credentials) exactly as stored.
    profile_data = coalesce(profile_data, '{}'::jsonb) ||
      ((p_profile->'profile_data') - 'password' - 'pin')
    where id = p_id and access_version = p_expected_version returning * into v_row;
  if not found then
    raise exception 'Profile changed or no longer exists; reload before saving' using errcode = '40001';
  end if;
  v_row.profile_data := coalesce(v_row.profile_data, '{}'::jsonb) - 'password' - 'pin';
  return v_row;
end;
$$;

create or replace function public.admin_profile_delete(p_id uuid, p_expected_version bigint)
returns void
language plpgsql security definer set search_path = pg_catalog
as $$
begin
  if not public.is_superadmin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_id is null or p_expected_version is null then
    raise exception 'Profile ID and version required' using errcode = '22023';
  end if;
  delete from public.profiles where id = p_id and access_version = p_expected_version;
  if not found then
    raise exception 'Profile changed or no longer exists; reload before deleting' using errcode = '40001';
  end if;
end;
$$;

-- Link an existing profile only after Supabase Auth has verified the email.
-- There must be exactly one matching profile; an existing link is never
-- replaced, even when the current user has the same email. No client-supplied
-- email or user ID is trusted.
create or replace function public.customer_claim_profile()
returns boolean
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_profile uuid;
  v_count bigint;
begin
  if v_user is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select u.email into v_email from auth.users u
    where u.id = v_user and u.email_confirmed_at is not null;
  if nullif(trim(v_email), '') is null then
    return false;
  end if;
  select count(*) into v_count from public.profiles p
    where lower(trim(p.email)) = lower(trim(v_email));
  if v_count <> 1 then
    return false;
  end if;
  select p.id into v_profile from public.profiles p
    where lower(trim(p.email)) = lower(trim(v_email)) for update;
  -- Existing mappings are authoritative. A verified email does not transfer
  -- a profile previously linked to another account.
  if exists (select 1 from private.profile_owners o where o.profile_id = v_profile and o.user_id = v_user) then
    return true;
  end if;
  if exists (select 1 from private.profile_owners o where o.profile_id = v_profile or o.user_id = v_user) then
    return false;
  end if;
  insert into private.profile_owners(profile_id, user_id) values (v_profile, v_user)
    on conflict do nothing;
  return exists (select 1 from private.profile_owners o where o.profile_id = v_profile and o.user_id = v_user);
end;
$$;

-- Customer reads are limited to the explicitly linked identity. Credentials
-- stored in old documents must not be delivered to the browser.
create or replace function public.customer_profile_read()
returns table (id uuid, email text, full_name text, role_label text, account_kind text,
  status text, member_since text, branch_name text, advisor_name text,
  profile_data jsonb, updated_at timestamptz, access_version bigint)
language sql stable security definer set search_path = pg_catalog
as $$
  select p.id, p.email, p.full_name, p.role_label, p.account_kind, p.status,
    p.member_since, p.branch_name, p.advisor_name,
    coalesce(p.profile_data, '{}'::jsonb) - 'password' - 'pin', p.updated_at, p.access_version
  from public.profiles p join private.profile_owners o on o.profile_id = p.id
  where auth.uid() is not null and o.user_id = auth.uid();
$$;

-- Only non-financial contact fields can be changed by a customer. In particular,
-- a customer cannot submit an entire document containing balances or ledger
-- entries. Financial actions require dedicated validated server operations.
create or replace function public.customer_update_contact(p_expected_version bigint, p_patch jsonb)
returns table (id uuid, email text, full_name text, role_label text, account_kind text,
  status text, member_since text, branch_name text, advisor_name text,
  profile_data jsonb, updated_at timestamptz, access_version bigint)
language plpgsql security definer set search_path = pg_catalog
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_expected_version is null or jsonb_typeof(p_patch) is distinct from 'object' then
    raise exception 'Invalid update' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each(p_patch) e
    where e.key not in ('phone', 'address', 'city', 'province', 'postalCode')
      or jsonb_typeof(e.value) is distinct from 'string'
      or length(e.value #>> '{}') > 250) then
    raise exception 'Invalid contact field' using errcode = '22023';
  end if;
  select o.profile_id into v_id from private.profile_owners o where o.user_id = auth.uid();
  if v_id is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  update public.profiles p set profile_data = coalesce(p.profile_data, '{}'::jsonb) || p_patch
    where p.id = v_id and p.access_version = p_expected_version;
  if not found then raise exception 'Profile changed or no longer exists; reload before saving' using errcode = '40001'; end if;
  return query select * from public.customer_profile_read();
end;
$$;

revoke all on function public.admin_profiles_read() from public, anon, authenticated;
revoke all on function public.admin_profile_create(jsonb) from public, anon, authenticated;
revoke all on function public.admin_profile_update(uuid, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.admin_profile_delete(uuid, bigint) from public, anon, authenticated;
revoke all on function public.customer_profile_read() from public, anon, authenticated;
revoke all on function public.customer_claim_profile() from public, anon, authenticated;
revoke all on function public.customer_update_contact(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.admin_profiles_read() to authenticated;
grant execute on function public.admin_profile_create(jsonb) to authenticated;
grant execute on function public.admin_profile_update(uuid, bigint, jsonb) to authenticated;
grant execute on function public.admin_profile_delete(uuid, bigint) to authenticated;
grant execute on function public.customer_profile_read() to authenticated;
grant execute on function public.customer_claim_profile() to authenticated;
grant execute on function public.customer_update_contact(bigint, jsonb) to authenticated;
