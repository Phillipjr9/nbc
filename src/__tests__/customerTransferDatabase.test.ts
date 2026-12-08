import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

describe("customer internal transfer database operation", () => {
  it("authorizes ownership, locks and versions updates, honors holds, and is idempotent", async () => {
    const db = new PGlite();
    try {
      await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
        create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
        create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
        create function public.is_superadmin() returns boolean language sql as $$select false$$;
        create table public.profiles(id uuid primary key default gen_random_uuid(), email text not null unique, full_name text not null,
          role_label text, account_kind text, status text default 'active', member_since text, branch_name text, advisor_name text,
          profile_data jsonb default '{}', created_at timestamptz not null default now(), updated_at timestamptz not null default now());
        insert into auth.users values ('00000000-0000-0000-0000-000000000002','test@example.test',now()),
          ('00000000-0000-0000-0000-000000000003','other@example.test',now());`);
      await db.exec(readFileSync("supabase/hardening/profile-access-api.sql", "utf8"));
      await db.exec(readFileSync("supabase/hardening/customer-internal-transfer.sql", "utf8"));
      const data = { accounts: [{ id: "a", name: "Checking", category: "chequing", currency: "CAD", balance: 100 }, { id: "b", name: "Savings", category: "savings", currency: "CAD", balance: 20 }], transactions: [{ id: "hold", accountId: "a", amount: -30, status: "Pending" }], password: "secret" };
      const owner = "00000000-0000-0000-0000-000000000002";
      const other = "00000000-0000-0000-0000-000000000003";
      const id = (await db.query<{id:string}>("insert into public.profiles(email,full_name,profile_data) values ('test@example.test','Test',$1::jsonb) returning id", [JSON.stringify(data)])).rows[0].id;
      await db.query("insert into private.profile_owners(profile_id,user_id) values ($1,$2)", [id, owner]);
      const jwt = (uid: string) => db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid]);
      const run = (request: string, version: number, amount: number) => db.query<{ profile_data: typeof data; access_version: number }>("select * from public.customer_internal_transfer($1,$2,'a','b',$3,'')", [request, version, amount]);
      const req = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
      await db.exec("set role authenticated");
      await jwt(other);
      await expect(run(req,1,10)).rejects.toMatchObject({code:"42501"});
      await jwt(owner);
      await expect(run(req,1,71)).rejects.toMatchObject({code:"22023"});
      await expect(run(req,1,1.001)).rejects.toMatchObject({code:"22023"});
      const first = (await run(req,1,50)).rows[0];
      expect(first.profile_data.accounts.map(a => a.balance)).toEqual([50,70]);
      expect(first.profile_data.transactions).toHaveLength(3);
      expect(first.profile_data).not.toHaveProperty("password");
      expect(Number(first.access_version)).toBe(2);
      const retry = (await run(req,1,50)).rows[0];
      expect(retry.profile_data.accounts.map(a => a.balance)).toEqual([50,70]);
      expect(retry.profile_data.transactions).toHaveLength(3);
      await expect(run(req,1,49)).rejects.toMatchObject({code:"22023"});
      await expect(run("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",1,10)).rejects.toMatchObject({code:"40001"});
      await expect(run("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",2,21)).rejects.toMatchObject({code:"22023"});
      await db.exec("reset role");
      const grants = (await db.query<{ allowed:boolean }>("select has_function_privilege('anon','public.customer_internal_transfer(uuid,bigint,text,text,numeric,text)','execute') allowed")).rows[0];
      expect(grants.allowed).toBe(false);
    } finally { await db.close(); }
  }, 30000);
});
