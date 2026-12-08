import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

type Change = { id: number | string; occurred_at: string; actor_id: string | null; profile_id: string; operation: "INSERT" | "UPDATE" | "DELETE" };

/** Server-side records of profile mutations only; not a complete activity log. */
export default function AdminProfileChangeLog({ revision }: { revision: unknown }) {
  const [changes, setChanges] = useState<Change[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setStatus("loading");
    void supabase.rpc("admin_profile_change_audit").then(({ data, error }) => {
      if (!active) return;
      if (error || !Array.isArray(data)) { setChanges([]); setStatus("error"); return; }
      setChanges(data as Change[]); setStatus("ready");
    }, () => { if (active) { setChanges([]); setStatus("error"); } });
    return () => { active = false; };
  }, [revision, refresh]);
  return <section className="mx-auto max-w-6xl px-4 py-3 text-sm" aria-label="Shared profile change history">
    <details>
      <summary className="cursor-pointer font-semibold">Shared profile change history</summary>
      <p className="my-2">The most recent 500 profile changes, recorded by the database from when this feature was enabled. This does not include sign-ins, profile reads, approvals or configuration changes.</p>
      <button className="underline" type="button" onClick={() => setRefresh(n => n + 1)}>Refresh history</button>
      {status === "loading" && <p role="status">Loading history…</p>}
      {status === "error" && <p role="alert">Could not load shared profile history. Try refreshing.</p>}
      {status === "ready" && <ul className="mt-2 max-h-64 overflow-auto divide-y">
        {changes.map(c => <li key={String(c.id)} className="py-2 break-all">{c.occurred_at} · {c.operation} · Profile {c.profile_id} · Actor {c.actor_id ?? "system"}</li>)}
        {!changes.length && <li>No profile changes recorded yet.</li>}
      </ul>}
    </details>
  </section>;
}
