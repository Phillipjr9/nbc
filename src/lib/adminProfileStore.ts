import type { BankUserProfile } from "../banking/bankingTypes";
import type { VersionedProfile } from "./authorizedProfileApi";

export interface AdminProfileBackend {
  read(): Promise<VersionedProfile[]>;
  create(profile: BankUserProfile): Promise<VersionedProfile>;
  update(current: VersionedProfile, next: BankUserProfile): Promise<VersionedProfile>;
  remove(current: VersionedProfile): Promise<void>;
}

/** Server-confirmed in-memory profiles. The dashboard must not cache these in
 * localStorage. Edits to the same profile run in order, against the version
 * returned by the previous save. A failed edit blocks later queued edits until
 * the operator explicitly reloads, so we never silently replay stale changes. */
export class AdminProfileStore {
  private rows = new Map<string, VersionedProfile>();
  private pending = new Map<string, Promise<unknown>>();
  private blocked = new Set<string>();
  private closed = false;
  private revision = 0;
  private loadGeneration = 0;

  constructor(private backend: AdminProfileBackend, private changed: (rows: VersionedProfile[]) => void) {}

  private assertOpen() {
    if (this.closed) throw new Error("The admin session has ended.");
  }

  private publish() { this.changed(structuredClone([...this.rows.values()])); }

  async load(): Promise<void> {
    this.assertOpen();
    if (this.pending.size) throw new Error("Wait for profile changes to finish before reloading.");
    const revision = this.revision;
    const generation = ++this.loadGeneration;
    const rows = await this.backend.read();
    this.assertOpen();
    if (generation !== this.loadGeneration || this.pending.size || revision !== this.revision) throw new Error("Profile changes started during reload; try again.");
    if (new Set(rows.map((row) => row.id)).size !== rows.length) throw new Error("Duplicate profile IDs returned.");
    this.rows = new Map(rows.map((row) => [row.id, structuredClone(row)]));
    this.blocked.clear();
    this.publish();
  }

  async create(profile: BankUserProfile): Promise<void> {
    this.assertOpen();
    this.revision++;
    const row = await this.backend.create(profile);
    this.assertOpen();
    if (this.rows.has(row.id)) throw new Error("A duplicate profile ID was returned. Reload the directory.");
    this.revision++;
    this.rows.set(row.id, structuredClone(row));
    this.publish();
  }

  private enqueue(id: string, run: (current: VersionedProfile) => Promise<VersionedProfile | null>): Promise<void> {
    this.assertOpen();
    this.revision++;
    const previous = this.pending.get(id) ?? Promise.resolve();
    const job = previous.then(async () => {
      this.assertOpen();
      if (this.blocked.has(id)) throw new Error("Reload this profile before making more changes.");
      const current = this.rows.get(id);
      if (!current) throw new Error("Profile not found. Reload before making changes.");
      try {
        const next = await run(current);
        this.assertOpen();
        if (next) {
          if (next.id !== id) throw new Error("The server returned the wrong profile. Reload before continuing.");
          this.rows.set(id, structuredClone(next));
        } else this.rows.delete(id);
        this.publish();
      } catch (error) {
        this.blocked.add(id);
        throw error;
      }
    });
    this.pending.set(id, job);
    void job.finally(() => { if (this.pending.get(id) === job) this.pending.delete(id); }).catch(() => {});
    return job;
  }

  update(id: string, updater: (profile: BankUserProfile) => BankUserProfile): Promise<void> {
    return this.enqueue(id, (current) => this.backend.update(structuredClone(current), updater(structuredClone(current.profile))));
  }

  delete(id: string): Promise<void> {
    return this.enqueue(id, async (current) => { await this.backend.remove(current); return null; });
  }

  close(): void {
    this.closed = true;
    this.rows.clear();
    this.blocked.clear();
    this.changed([]);
  }
}
