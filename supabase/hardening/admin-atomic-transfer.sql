-- Atomic administrative transfer. Install only with the matching client: an
-- uncertain response must be retried with the same request ID and parameters.
create table if not exists private.admin_transfer_requests (
  request_id uuid primary key,
  actor_id uuid not null,
  source_profile uuid not null,
  destination_profile uuid not null,
  source_account text not null,
  destination_account text not null,
  amount numeric not null,
  memo text not null,
  transfer_date date not null,
  created_at timestamptz not null default now()
);
revoke all on private.admin_transfer_requests from public, anon, authenticated;

create or replace function public.admin_atomic_transfer(
  p_request_id uuid, p_source_profile uuid, p_destination_profile uuid,
  p_source_version bigint, p_destination_version bigint,
  p_source_account text, p_destination_account text,
  p_amount numeric, p_memo text, p_date date
) returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
  s public.profiles; d public.profiles; a jsonb; b jsonb; r private.admin_transfer_requests;
  accounts jsonb; transactions jsonb; pending numeric; memo text := coalesce(p_memo, '');
begin
  if auth.uid() is null or public.is_superadmin() is distinct from true then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_request_id is null or p_source_profile is null or p_destination_profile is null
    or p_source_version is null or p_destination_version is null
    or nullif(p_source_account,'') is null or nullif(p_destination_account,'') is null
    or (p_source_profile = p_destination_profile and p_source_account = p_destination_account)
    or (p_source_profile = p_destination_profile and p_source_version <> p_destination_version)
    or p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity')
    or p_amount <= 0 or p_amount > 1000000000 or p_amount <> round(p_amount,2)
    or length(memo) > 200 or p_date is null then
    raise exception 'Invalid transfer' using errcode = '22023';
  end if;
  -- Serialize duplicate request IDs even when they refer to different profiles.
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select * into r from private.admin_transfer_requests where request_id = p_request_id;
  if found then
    if r.actor_id <> auth.uid() or r.source_profile <> p_source_profile or r.destination_profile <> p_destination_profile
      or r.source_account <> p_source_account or r.destination_account <> p_destination_account
      or r.amount <> p_amount or r.memo <> memo or r.transfer_date <> p_date then
      raise exception 'Request ID already used' using errcode = '22023';
    end if;
    return;
  end if;
  -- Deterministic order prevents opposing transfers deadlocking.
  perform 1 from public.profiles where id in (p_source_profile,p_destination_profile) order by id for update;
  select * into s from public.profiles where id = p_source_profile;
  if not found then raise exception 'Source profile not found' using errcode = '22023'; end if;
  select * into d from public.profiles where id = p_destination_profile;
  if not found then raise exception 'Destination profile not found' using errcode = '22023'; end if;
  if s.access_version <> p_source_version or d.access_version <> p_destination_version then
    raise exception 'Profile changed; reload before transferring' using errcode = '40001';
  end if;
  if s.status is distinct from 'active' or d.status is distinct from 'active'
    or jsonb_typeof(s.profile_data->'accounts') is distinct from 'array'
    or jsonb_typeof(d.profile_data->'accounts') is distinct from 'array'
    or jsonb_typeof(s.profile_data->'transactions') is distinct from 'array'
    or jsonb_typeof(d.profile_data->'transactions') is distinct from 'array' then
    raise exception 'Invalid or inactive profile' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(s.profile_data->'accounts') x where x->>'id' = p_source_account) <> 1
    or (select count(*) from jsonb_array_elements(d.profile_data->'accounts') x where x->>'id' = p_destination_account) <> 1 then
    raise exception 'Invalid account' using errcode = '22023';
  end if;
  select x into a from jsonb_array_elements(s.profile_data->'accounts') x where x->>'id' = p_source_account;
  select x into b from jsonb_array_elements(d.profile_data->'accounts') x where x->>'id' = p_destination_account;
  if coalesce(a->>'category','') not in ('chequing','savings') or coalesce(b->>'category','') not in ('chequing','savings')
    or coalesce(a->>'currency','') not in ('CAD','USD') or a->>'currency' is distinct from b->>'currency'
    or jsonb_typeof(a->'balance') is distinct from 'number' or jsonb_typeof(b->'balance') is distinct from 'number' then
    raise exception 'Unsupported account or currency' using errcode = '22023';
  end if;
  if (a->>'balance')::numeric < 0 or (b->>'balance')::numeric < 0
    or (a->>'balance')::numeric <> round((a->>'balance')::numeric,2)
    or (b->>'balance')::numeric <> round((b->>'balance')::numeric,2) then
    raise exception 'Invalid balance' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(s.profile_data->'transactions') t where t->>'accountId' = p_source_account
    and t->>'status' = 'Pending' and jsonb_typeof(t->'amount') is distinct from 'number') then
    raise exception 'Invalid pending transaction' using errcode = '22023';
  end if;
  select coalesce(sum(least((t->>'amount')::numeric,0)),0) into pending
    from jsonb_array_elements(s.profile_data->'transactions') t where t->>'accountId' = p_source_account and t->>'status' = 'Pending';
  if (a->>'balance')::numeric + pending < p_amount then raise exception 'Insufficient available funds' using errcode = '22023'; end if;
  -- For the same profile update both accounts and both entries in one write.
  select jsonb_agg(case when x->>'id' = p_source_account then jsonb_set(x,'{balance}',to_jsonb((x->>'balance')::numeric-p_amount))
    when p_source_profile = p_destination_profile and x->>'id' = p_destination_account then jsonb_set(x,'{balance}',to_jsonb((x->>'balance')::numeric+p_amount))
    else x end order by ord) into accounts from jsonb_array_elements(s.profile_data->'accounts') with ordinality as e(x,ord);
  transactions := jsonb_build_array(jsonb_build_object('id',p_request_id::text || '-out','accountId',p_source_account,'date',p_date::text,
    'description','Transfer to ' || d.full_name || ' — ' || coalesce(b->>'name','account') || case when memo = '' then '' else ' (' || memo || ')' end,
    'category','Transfer','amount',-p_amount,'status','Posted','reference',p_request_id::text,'createdBy','Administration')) || (s.profile_data->'transactions');
  if p_source_profile = p_destination_profile then
    transactions := jsonb_build_array(jsonb_build_object('id',p_request_id::text || '-in','accountId',p_destination_account,'date',p_date::text,
      'description','Transfer from ' || s.full_name || ' — ' || coalesce(a->>'name','account') || case when memo = '' then '' else ' (' || memo || ')' end,
      'category','Transfer','amount',p_amount,'status','Posted','reference',p_request_id::text,'createdBy','Administration')) || transactions;
  end if;
  update public.profiles set profile_data = jsonb_set(jsonb_set(s.profile_data,'{accounts}',accounts),'{transactions}',transactions) where id = s.id;
  if p_source_profile <> p_destination_profile then
    select jsonb_agg(case when x->>'id' = p_destination_account then jsonb_set(x,'{balance}',to_jsonb((x->>'balance')::numeric+p_amount)) else x end order by ord)
      into accounts from jsonb_array_elements(d.profile_data->'accounts') with ordinality as e(x,ord);
    transactions := jsonb_build_array(jsonb_build_object('id',p_request_id::text || '-in','accountId',p_destination_account,'date',p_date::text,
      'description','Transfer from ' || s.full_name || ' — ' || coalesce(a->>'name','account') || case when memo = '' then '' else ' (' || memo || ')' end,
      'category','Transfer','amount',p_amount,'status','Posted','reference',p_request_id::text,'createdBy','Administration')) || (d.profile_data->'transactions');
    update public.profiles set profile_data = jsonb_set(jsonb_set(d.profile_data,'{accounts}',accounts),'{transactions}',transactions) where id = d.id;
  end if;
  insert into private.admin_transfer_requests(request_id,actor_id,source_profile,destination_profile,source_account,destination_account,amount,memo,transfer_date)
    values(p_request_id,auth.uid(),p_source_profile,p_destination_profile,p_source_account,p_destination_account,p_amount,memo,p_date);
end $$;
revoke all on function public.admin_atomic_transfer(uuid,uuid,uuid,bigint,bigint,text,text,numeric,text,date) from public, anon, authenticated;
grant execute on function public.admin_atomic_transfer(uuid,uuid,uuid,bigint,bigint,text,text,numeric,text,date) to authenticated;
