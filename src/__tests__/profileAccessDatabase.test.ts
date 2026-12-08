import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

// Real PostgreSQL in memory; the production database is never touched. Mock
// just the Supabase Auth schema/claims and existing profiles schema.
describe("profile access database API", () => {
  it("enforces roles, ownership and version conflicts", async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        create role anon; create role authenticated;
        create schema auth; create schema private;
        create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
        create function auth.uid() returns uuid language sql as $$
          select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
        create table private.superadmins(user_id uuid primary key references auth.users(id));
        create function public.is_superadmin() returns boolean language sql security definer set search_path=pg_catalog as $$
          select auth.uid() is not null and exists (select 1 from private.superadmins where user_id=auth.uid()) $$;
        create table public.profiles(id uuid primary key default gen_random_uuid(), email text not null unique,
          full_name text not null, role_label text, account_kind text, status text default 'active',
          member_since text, branch_name text, advisor_name text, profile_data jsonb default '{}',
          created_at timestamptz not null default now(), updated_at timestamptz not null default now());
        insert into auth.users values ('00000000-0000-0000-0000-000000000001','admin@example.test',now()),
          ('00000000-0000-0000-0000-000000000002','test@example.test',now()),
          ('00000000-0000-0000-0000-000000000003','test@example.test',null);
        insert into private.superadmins values ('00000000-0000-0000-0000-000000000001');
      `);
      await db.exec(readFileSync("supabase/hardening/profile-access-api.sql", "utf8"));
      await db.exec(readFileSync("supabase/hardening/optimize-admin-profile-read.sql", "utf8"));
      const jwt = (id: string) => db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      const admin = "00000000-0000-0000-0000-000000000001";
      const owner = "00000000-0000-0000-0000-000000000002";
      const other = "00000000-0000-0000-0000-000000000003";
      const doc = JSON.stringify({ email: "test@example.test", full_name: "Test", profile_data: { password: "secret", pin: "1234", accounts: [] } });
      await jwt(admin);
      await db.exec("set role authenticated");
      const created = (await db.query<{ id: string; access_version: number; profile_data: Record<string, unknown> }>("select * from public.admin_profile_create($1::jsonb)", [doc])).rows[0];
      expect(created.profile_data).not.toHaveProperty("password");
      expect(created.profile_data).not.toHaveProperty("pin");
      // Simulate an older record containing credentials, inserted by a trusted
      // migration operator. New RPCs must never return or overwrite them.
      await db.exec("reset role");
      const seeded = (await db.query<{ access_version: number }>("update public.profiles set profile_data = profile_data || $2::jsonb where id = $1 returning access_version", [created.id, JSON.stringify({ password: "old", pin: "4321" })])).rows[0];
      created.access_version = seeded.access_version;
      await db.exec("set role authenticated");
      await jwt("");
      await expect(db.query("select public.customer_claim_profile()")).rejects.toMatchObject({ code: "42501" });
      await jwt(other);
      expect((await db.query<{ customer_claim_profile: boolean }>("select public.customer_claim_profile()")).rows[0].customer_claim_profile).toBe(false);
      await jwt(owner);
      expect((await db.query<{ customer_claim_profile: boolean }>("select public.customer_claim_profile()")).rows[0].customer_claim_profile).toBe(true);
      // Claiming twice is idempotent.
      expect((await db.query<{ customer_claim_profile: boolean }>("select public.customer_claim_profile()")).rows[0].customer_claim_profile).toBe(true);
      // A different verified Auth identity must not take over an existing link.
      await db.exec("reset role");
      await db.query("update auth.users set email_confirmed_at = now() where id = $1", [other]);
      await db.exec("set role authenticated");
      await jwt(other);
      expect((await db.query<{ customer_claim_profile: boolean }>("select public.customer_claim_profile()")).rows[0].customer_claim_profile).toBe(false);
      await jwt(owner);
      const own = (await db.query<{ profile_data: Record<string, unknown> }>("select * from public.customer_profile_read()")).rows;
      expect(own).toHaveLength(1);
      expect(own[0].profile_data).not.toHaveProperty("password");
      expect(own[0].profile_data).not.toHaveProperty("pin");
      await expect(db.query("select * from public.customer_update_contact($1,$2::jsonb)", [created.access_version, JSON.stringify({ accounts: [{ balance: 999999 }] })])).rejects.toMatchObject({ code: "22023" });
      const contact = (await db.query<{ access_version: number; profile_data: Record<string, unknown> }>("select * from public.customer_update_contact($1,$2::jsonb)", [created.access_version, JSON.stringify({ city: "Montreal" })])).rows[0];
      expect(contact.profile_data.city).toBe("Montreal");
      expect(contact.profile_data).not.toHaveProperty("password");
      await expect(db.query("select * from public.customer_update_contact($1,$2::jsonb)", [created.access_version, JSON.stringify({ city: "Ottawa" })])).rejects.toMatchObject({ code: "40001" });
      await expect(db.query("select * from public.admin_profiles_read()")).rejects.toMatchObject({ code: "42501" });
      await expect(db.query("select public.admin_profile_delete($1,$2)", [created.id, created.access_version])).rejects.toMatchObject({ code: "42501" });
      await jwt(other);
      expect((await db.query("select * from public.customer_profile_read()")).rows).toHaveLength(0);
      await jwt(admin);
      const adminList = (await db.query<{ profile_data: Record<string, unknown> }>("select * from public.admin_profiles_read()")).rows;
      expect(adminList[0].profile_data).not.toHaveProperty("password");
      expect(adminList[0].profile_data).not.toHaveProperty("pin");
      expect(adminList[0].profile_data).toHaveProperty("city", "Montreal");
      const updated = (await db.query<{ access_version: number; profile_data: Record<string, unknown> }>("select * from public.admin_profile_update($1,$2,$3::jsonb)", [created.id, contact.access_version, JSON.stringify({ profile_data: { notes: "saved" } })])).rows[0];
      expect(updated.profile_data.city).toBe("Montreal");
      expect(updated.profile_data.notes).toBe("saved");
      expect(updated.profile_data).not.toHaveProperty("password");
      await db.exec("reset role");
      const actual = (await db.query<{ profile_data: Record<string, unknown> }>("select profile_data from public.profiles where id=$1", [created.id])).rows[0];
      expect(actual.profile_data.password).toBe("old");
      expect(actual.profile_data.pin).toBe("4321");
      await db.exec("set role authenticated");
      expect(Number(updated.access_version)).toBe(Number(created.access_version) + 2);
      await expect(db.query("select public.admin_profile_update($1,$2,$3::jsonb)", [created.id, created.access_version, doc])).rejects.toMatchObject({ code: "40001" });
      await expect(db.query("select public.admin_profile_delete($1,$2)", [created.id, created.access_version])).rejects.toMatchObject({ code: "40001" });
      await db.query("select public.admin_profile_delete($1,$2)", [created.id, updated.access_version]);
      await db.exec("reset role");
      const privileges = (await db.query<{ anon_read: boolean; auth_read: boolean }>("select has_function_privilege('anon','public.admin_profiles_read()','execute') as anon_read, has_function_privilege('authenticated','public.admin_profiles_read()','execute') as auth_read")).rows[0];
      expect(privileges).toEqual({ anon_read: false, auth_read: true });
    } finally {
      await db.close();
    }
  }, 30000);
});
