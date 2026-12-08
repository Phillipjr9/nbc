-- Append-only transactional record of profile mutations, without storing profile
-- values or credentials. This is not a comprehensive audit of sign-ins, reads,
-- approvals, or configuration. Earlier changes cannot be reconstructed.
create schema if not exists private;
create table if not exists private.profile_change_audit (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  actor_id uuid,
  profile_id uuid not null,
  operation text not null check (operation in ('INSERT', 'UPDATE', 'DELETE'))
);
revoke all on private.profile_change_audit from public, anon, authenticated;
revoke all on sequence private.profile_change_audit_id_seq from public, anon, authenticated;

create or replace function private.record_profile_change()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  insert into private.profile_change_audit(actor_id, profile_id, operation)
  values (auth.uid(), case when tg_op = 'DELETE' then old.id else new.id end, tg_op);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.record_profile_change() from public, anon, authenticated;
drop trigger if exists profiles_record_change on public.profiles;
create trigger profiles_record_change after insert or update or delete on public.profiles
for each row execute function private.record_profile_change();

create or replace function public.admin_profile_change_audit()
returns table(id bigint, occurred_at timestamptz, actor_id uuid, profile_id uuid, operation text)
language plpgsql stable security definer set search_path = pg_catalog as $$
begin
  if public.is_superadmin() is not true then raise exception 'Not authorized' using errcode = '42501'; end if;
  return query select a.id, a.occurred_at, a.actor_id, a.profile_id, a.operation
    from private.profile_change_audit a order by a.id desc limit 500;
end;
$$;
revoke all on function public.admin_profile_change_audit() from public, anon, authenticated;
grant execute on function public.admin_profile_change_audit() to authenticated;
