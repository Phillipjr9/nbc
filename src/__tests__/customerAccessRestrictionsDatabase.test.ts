import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

describe('customer access restrictions', () => {
  it('rejects unauthorized changes and blocks reads and writes from existing sessions', async () => {
    const db = new PGlite();
    try {
      await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
        create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
        create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
        create table auth.identities(user_id uuid, provider text);
        create table private.superadmins(user_id uuid primary key);
        create function public.is_superadmin() returns boolean language sql security definer set search_path=pg_catalog as $$select exists(select 1 from private.superadmins where user_id=auth.uid())$$;
        create table public.profiles(id uuid primary key default gen_random_uuid(), email text not null, full_name text not null, role_label text,account_kind text,status text default 'active',member_since text,branch_name text,advisor_name text,profile_data jsonb default '{}',created_at timestamptz default now(),updated_at timestamptz default now());
        insert into auth.users values ('00000000-0000-0000-0000-000000000001','admin@example.test',now()),('00000000-0000-0000-0000-000000000002','customer@example.test',now());
        insert into private.superadmins values ('00000000-0000-0000-0000-000000000001');`);
      await db.exec(readFileSync('supabase/hardening/profile-access-api.sql','utf8'));
      await db.exec(readFileSync('supabase/hardening/customer-access-restrictions.sql','utf8'));
      const id = (await db.query<{id:string}>("insert into public.profiles(email,full_name) values ('customer@example.test','Test') returning id")).rows[0].id;
      const jwt = (id:string) => db.query("select set_config('test.uid',$1,false)",[id]);
      const admin='00000000-0000-0000-0000-000000000001', customer='00000000-0000-0000-0000-000000000002';
      await db.exec('set role authenticated'); await jwt(customer);
      expect((await db.query<{customer_claim_profile:boolean}>('select public.customer_claim_profile()')).rows[0].customer_claim_profile).toBe(true);
      await expect(db.query('select public.admin_set_customer_access($1,1,true)',[id])).rejects.toMatchObject({code:'42501'});
      await jwt(admin);
      await expect(db.query('select public.admin_set_customer_access($1,2,true)',[id])).rejects.toMatchObject({code:'40001'});
      expect((await db.query('select * from public.admin_resolve_customer_auth($1,1)',[id])).rows).toHaveLength(1);
      await db.query('select public.admin_set_customer_access($1,1,true)',[id]);
      await jwt(customer);
      await expect(db.query('select * from public.admin_resolve_customer_auth($1,2)',[id])).rejects.toMatchObject({code:'42501'});
      expect((await db.query('select * from public.customer_profile_read()')).rows).toHaveLength(0);
      await expect(db.query(`select * from public.customer_update_contact(2,'{"city":"Montreal"}')`)).rejects.toMatchObject({code:'42501'});
      await jwt(admin); await expect(db.query('select public.admin_set_customer_access($1,1,false)',[id])).rejects.toMatchObject({code:'40001'});
      await db.query('select public.admin_set_customer_access($1,2,false)',[id]);
      await jwt(customer); expect((await db.query('select * from public.customer_profile_read()')).rows).toHaveLength(1);
      expect((await db.query(`select * from public.customer_update_contact(3,'{"city":"Montreal"}')`)).rows).toHaveLength(1);
    } finally { await db.close(); }
  },30000);
});
