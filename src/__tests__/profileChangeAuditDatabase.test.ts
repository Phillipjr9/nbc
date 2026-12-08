import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

describe("profile change audit", () => {
  it("records committed mutations without profile contents and restricts access", async () => {
    const db = new PGlite();
    try {
      await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
        create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
        create function public.is_superadmin() returns boolean language sql as $$ select auth.uid() = '00000000-0000-0000-0000-000000000001'::uuid $$;
        create table public.profiles(id uuid primary key, profile_data jsonb);
        revoke all on public.profiles from public, anon, authenticated;`);
      await db.exec(readFileSync("supabase/hardening/profile-change-audit.sql", "utf8"));
      await db.exec(`select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
        insert into public.profiles values ('00000000-0000-0000-0000-000000000002','{"password":"secret"}');`);
      await db.exec(`begin; update public.profiles set profile_data='{"password":"other"}'; rollback;
        update public.profiles set profile_data='{"password":"new"}';
        delete from public.profiles; set role authenticated;`);
      const rows = (await db.query<Record<string, unknown>>("select * from public.admin_profile_change_audit()")).rows;
      expect(rows.map(r => r.operation)).toEqual(["DELETE", "UPDATE", "INSERT"]);
      expect(JSON.stringify(rows)).not.toContain("password");
      expect(rows.every(r => r.actor_id === "00000000-0000-0000-0000-000000000001")).toBe(true);
      await expect(db.query("select * from private.profile_change_audit")).rejects.toBeTruthy();
      await db.exec("select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false)");
      await expect(db.query("select * from public.admin_profile_change_audit()")).rejects.toMatchObject({ code: "42501" });
      await db.exec("reset role; set role anon");
      await expect(db.query("select * from public.admin_profile_change_audit()")).rejects.toBeTruthy();
    } finally { await db.close(); }
  });
});
