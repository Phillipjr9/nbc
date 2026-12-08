import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

describe("atomic admin transfers", () => {
  it("checks authorization, holds and versions; commits both sides once and rolls back failures", async () => {
    const db = new PGlite();
    try {
      await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
        create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
        create function public.is_superadmin() returns boolean language sql as $$select current_setting('test.admin',true) = 'yes'$$;
        create table public.profiles(id uuid primary key, full_name text, status text, profile_data jsonb, access_version bigint default 1);
        create function private.bump() returns trigger language plpgsql as $$begin new.access_version := old.access_version+1; return new; end$$;
        create trigger bump before update on public.profiles for each row execute function private.bump();`);
      await db.exec(readFileSync("supabase/hardening/admin-atomic-transfer.sql", "utf8"));
      const s = "00000000-0000-0000-0000-000000000001", d = "00000000-0000-0000-0000-000000000002";
      const req = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", req2 = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
      const profile = (id: string, balance: number, hold = false) => ({ accounts: [{ id, name: id, category: "chequing", currency: "CAD", balance }], transactions: hold ? [{ accountId: id, status: "Pending", amount: -30 }] : [] });
      await db.query("insert into public.profiles values ($1,'Source','active',$3,1),($2,'Destination','active',$4,1)", [s,d,JSON.stringify(profile("a",100,true)),JSON.stringify(profile("b",20))]);
      const run = (request: string, amount: number, sv = 1, dv = 1) => db.query("select public.admin_atomic_transfer($1,$2,$3,$4,$5,'a','b',$6,'memo','2026-01-01')", [request,s,d,sv,dv,amount]);
      await db.exec("set role authenticated; select set_config('test.uid','00000000-0000-0000-0000-000000000003',false); select set_config('test.admin','no',false)");
      await expect(run(req,10)).rejects.toMatchObject({code:"42501"});
      await db.exec("select set_config('test.admin','yes',false)");
      await expect(run(req,71)).rejects.toMatchObject({code:"22023"});
      await expect(run(req,10,2)).rejects.toMatchObject({code:"40001"});
      await db.exec(`reset role; create function private.fail_destination() returns trigger language plpgsql as $$begin if new.full_name = 'Destination' then raise exception 'test failure'; end if; return new; end$$;
        create trigger fail_destination before update on public.profiles for each row execute function private.fail_destination(); set role authenticated;`);
      await expect(run(req,50)).rejects.toThrow();
      await db.exec("reset role; drop trigger fail_destination on public.profiles; set role authenticated");
      await run(req,50);
      await run(req,50); // retry with old versions must not transfer twice
      await expect(run(req,49)).rejects.toMatchObject({code:"22023"});
      await expect(run(req2,10)).rejects.toMatchObject({code:"40001"});
      await db.exec("reset role");
      const rows = (await db.query<{profile_data: ReturnType<typeof profile>; access_version: number}>("select profile_data,access_version from public.profiles order by id")).rows;
      expect(rows.map(r => r.profile_data.accounts[0].balance)).toEqual([50,70]);
      expect(rows.map(r => r.profile_data.transactions.length)).toEqual([2,1]);
      expect(rows.map(r => Number(r.access_version))).toEqual([2,2]);
      const same = "00000000-0000-0000-0000-000000000004";
      const sameData = { accounts: [...profile("x",80).accounts, ...profile("y",10).accounts], transactions: [] };
      await db.query("insert into public.profiles values ($1,'Same','active',$2,1)", [same, JSON.stringify(sameData)]);
      await db.exec("set role authenticated");
      await db.query("select public.admin_atomic_transfer($1,$2,$2,1,1,'x','y',15,'','2026-01-01')", [req2,same]);
      await db.exec("reset role");
      const sameRow = (await db.query<{profile_data: typeof sameData; access_version:number}>("select profile_data,access_version from public.profiles where id=$1", [same])).rows[0];
      expect(sameRow.profile_data.accounts.map(x => x.balance)).toEqual([65,25]);
      expect(sameRow.profile_data.transactions).toHaveLength(2);
      expect(Number(sameRow.access_version)).toBe(2);
      expect((await db.query<{allowed:boolean}>("select has_function_privilege('anon','public.admin_atomic_transfer(uuid,uuid,uuid,bigint,bigint,text,text,numeric,text,date)','execute') allowed")).rows[0].allowed).toBe(false);
    } finally { await db.close(); }
  }, 30000);
});
