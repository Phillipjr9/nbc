import { useEffect, useState } from "react";
import { fetchAdminDirectory, type DirectoryEntry } from "../lib/adminDirectory";

/** Metadata only: the full profile remains inaccessible until secure reads and
 * writes are ready. Never fabricate account data from a directory entry. */
export default function AdminProfileDirectory() {
  const [entries, setEntries] = useState<DirectoryEntry[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const result = await fetchAdminDirectory();
        if (active) setEntries(result);
      } catch {
        if (active) setError(true);
      }
    })();
    return () => { active = false; };
  }, []);

  return (
    <section aria-labelledby="database-clients-heading" className="border-b border-amber-200 bg-white px-4 py-5 sm:px-8">
      <div className="mx-auto max-w-7xl">
        <h2 id="database-clients-heading" className="text-lg font-bold text-nbc-navy">Clients in Supabase</h2>
        <p className="mt-1 text-sm text-gray-600">Names and status only. Full client files and database edits are not connected yet.</p>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-red-700">Could not load the database client directory. Please sign in again or check the connection.</p>
        ) : entries === null ? (
          <p className="mt-3 text-sm text-gray-600">Loading database clients…</p>
        ) : entries.length === 0 ? (
          <p className="mt-3 text-sm text-gray-600">No database clients found.</p>
        ) : (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {entries.map((entry) => (
              <li key={entry.email} className="rounded border border-gray-200 px-3 py-2 text-sm">
                <span className="block font-semibold text-gray-900">{entry.full_name || "Unnamed client"}</span>
                <span className="block break-all text-gray-600">{entry.email}</span>
                <span className="text-gray-500">{entry.account_kind || "Client"} · {entry.status || "Unknown status"}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
