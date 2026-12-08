-- Applied as customer_internal_transfer. Depends on profile-access-api.sql.
-- This operation transfers
-- between a customer's own same-currency deposit accounts only. Other payment
-- types need their own server-side operations and must not fall back to client
-- document writes. A caller must reuse the same request ID after an uncertain
-- response; changing it can create a second transfer.
create table if not exists private.internal_transfer_requests (
  request_id uuid primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  source_id text not null,
  destination_id text not null,
  amount numeric not null,
  memo text not null,
  created_at timestamptz not null default now()
);
revoke all on private.internal_transfer_requests from public, anon, authenticated;

create or replace function public.customer_internal_transfer(
  p_request_id uuid, p_expected_version bigint, p_source_id text,
  p_destination_id text, p_amount numeric, p_memo text default ''
)
returns table (id uuid, email text, full_name text, role_label text, account_kind text,
  status text, member_since text, branch_name text, advisor_name text,
  profile_data jsonb, updated_at timestamptz, access_version bigint)
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  v_profile public.profiles;
  v_source jsonb;
  v_dest jsonb;
  v_accounts jsonb;
  v_transactions jsonb;
  v_existing private.internal_transfer_requests;
  v_pending numeric;
  v_memo text := coalesce(p_memo, '');
  v_count integer;
begin
  if auth.uid() is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_request_id is null or p_expected_version is null or nullif(p_source_id,'') is null
    or nullif(p_destination_id,'') is null or p_source_id = p_destination_id
    or p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity')
    or p_amount <= 0 or p_amount > 1000000000 or p_amount <> round(p_amount, 2)
    or length(v_memo) > 200 then
    raise exception 'Invalid transfer' using errcode = '22023';
  end if;

  select p.* into v_profile from public.profiles p
    join private.profile_owners o on o.profile_id = p.id
    where o.user_id = auth.uid() for update of p;
  if not found then raise exception 'Not authorized' using errcode = '42501'; end if;

  select r.* into v_existing from private.internal_transfer_requests r where r.request_id = p_request_id;
  if found then
    if v_existing.profile_id <> v_profile.id or v_existing.source_id <> p_source_id
      or v_existing.destination_id <> p_destination_id or v_existing.amount <> p_amount or v_existing.memo <> v_memo then
      raise exception 'Request ID already used' using errcode = '22023';
    end if;
    return query select * from public.customer_profile_read();
    return;
  end if;
  if v_profile.access_version <> p_expected_version then
    raise exception 'Profile changed; reload before transferring' using errcode = '40001';
  end if;
  if v_profile.status is distinct from 'active' or
    (v_profile.profile_data ? 'transfersPaused' and v_profile.profile_data->'transfersPaused' is distinct from 'false'::jsonb) then
    raise exception 'Transfers are unavailable for this profile' using errcode = '42501';
  end if;
  if jsonb_typeof(v_profile.profile_data->'accounts') is distinct from 'array'
    or jsonb_typeof(v_profile.profile_data->'transactions') is distinct from 'array' then
    raise exception 'Invalid account data' using errcode = '22023';
  end if;
  select count(*) into v_count from jsonb_array_elements(v_profile.profile_data->'accounts') a where a->>'id' = p_source_id;
  if v_count <> 1 then raise exception 'Invalid source account' using errcode = '22023'; end if;
  select a into v_source from jsonb_array_elements(v_profile.profile_data->'accounts') a where a->>'id' = p_source_id;
  select count(*) into v_count from jsonb_array_elements(v_profile.profile_data->'accounts') a where a->>'id' = p_destination_id;
  if v_count <> 1 then raise exception 'Invalid destination account' using errcode = '22023'; end if;
  select a into v_dest from jsonb_array_elements(v_profile.profile_data->'accounts') a where a->>'id' = p_destination_id;
  if coalesce(v_source->>'category','') not in ('chequing','savings')
    or coalesce(v_dest->>'category','') not in ('chequing','savings')
    or coalesce(v_source->>'currency','') not in ('CAD','USD')
    or v_source->>'currency' is distinct from v_dest->>'currency'
    or jsonb_typeof(v_source->'balance') is distinct from 'number'
    or jsonb_typeof(v_dest->'balance') is distinct from 'number' then
    raise exception 'Unsupported accounts or currency' using errcode = '22023';
  end if;
  if (v_source->>'balance')::numeric < 0 or (v_dest->>'balance')::numeric < 0
    or (v_source->>'balance')::numeric <> round((v_source->>'balance')::numeric, 2)
    or (v_dest->>'balance')::numeric <> round((v_dest->>'balance')::numeric, 2) then
    raise exception 'Invalid account balance' using errcode = '22023';
  end if;
  -- Pending debits reduce availability; pending credits cannot be spent yet.
  -- Reject malformed pending entries rather than silently ignoring a hold.
  if exists (select 1 from jsonb_array_elements(v_profile.profile_data->'transactions') t
    where t->>'accountId' = p_source_id and t->>'status' = 'Pending'
      and jsonb_typeof(t->'amount') is distinct from 'number') then
    raise exception 'Invalid pending transaction' using errcode = '22023';
  end if;
  select coalesce(sum(least((t->>'amount')::numeric, 0)),0) into v_pending
    from jsonb_array_elements(v_profile.profile_data->'transactions') t
    where t->>'accountId' = p_source_id and t->>'status' = 'Pending'
      and jsonb_typeof(t->'amount') = 'number';
  if (v_source->>'balance')::numeric + v_pending < p_amount then
    raise exception 'Insufficient available funds' using errcode = '22023';
  end if;
  select jsonb_agg(case when a->>'id' = p_source_id then jsonb_set(a,'{balance}',to_jsonb(round((a->>'balance')::numeric - p_amount,2)))
    when a->>'id' = p_destination_id then jsonb_set(a,'{balance}',to_jsonb(round((a->>'balance')::numeric + p_amount,2)))
    else a end order by ord) into v_accounts
    from jsonb_array_elements(v_profile.profile_data->'accounts') with ordinality as x(a,ord);
  v_transactions := jsonb_build_array(
    jsonb_build_object('id',p_request_id::text || '-in','accountId',p_destination_id,'date',current_date::text,
      'description','Transfer from ' || coalesce(v_source->>'name','account') || case when v_memo = '' then '' else ' — ' || v_memo end,
      'category','Transfer','amount',p_amount,'status','Posted','reference',p_request_id::text),
    jsonb_build_object('id',p_request_id::text || '-out','accountId',p_source_id,'date',current_date::text,
      'description','Transfer to ' || coalesce(v_dest->>'name','account') || case when v_memo = '' then '' else ' — ' || v_memo end,
      'category','Transfer','amount',-p_amount,'status','Posted','reference',p_request_id::text)
  ) || (v_profile.profile_data->'transactions');
  update public.profiles p set profile_data = jsonb_set(jsonb_set(v_profile.profile_data,'{accounts}',v_accounts),'{transactions}',v_transactions)
    where p.id = v_profile.id;
  insert into private.internal_transfer_requests(request_id,profile_id,source_id,destination_id,amount,memo)
    values (p_request_id,v_profile.id,p_source_id,p_destination_id,p_amount,v_memo);
  return query select * from public.customer_profile_read();
end;
$$;
revoke all on function public.customer_internal_transfer(uuid,bigint,text,text,numeric,text) from public, anon, authenticated;
grant execute on function public.customer_internal_transfer(uuid,bigint,text,text,numeric,text) to authenticated;
