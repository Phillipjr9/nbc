import { describe, expect, it, vi } from "vitest";
import { INITIAL_PROFILES } from "../banking/bankingTypes";
import { AdminProfileStore, type AdminProfileBackend } from "../lib/adminProfileStore";
import type { VersionedProfile } from "../lib/authorizedProfileApi";

const initial: VersionedProfile = { id: "p", version: 1, profile: { ...INITIAL_PROFILES.personal } };
function setup() {
  const read = vi.fn().mockResolvedValue([initial]);
  const update = vi.fn(async (current: VersionedProfile, profile: VersionedProfile["profile"]) => ({ ...current, version: current.version + 1, profile }));
  const create = vi.fn();
  const remove = vi.fn();
  const changed = vi.fn();
  const backend: AdminProfileBackend = { read, update, create, remove };
  return { store: new AdminProfileStore(backend, changed), read, update, create, remove, changed };
}

describe("admin profile store", () => {
  it("serializes edits to one profile and uses the confirmed version", async () => {
    const { store, update, changed } = setup();
    await store.load();
    await Promise.all([
      store.update("p", (p) => ({ ...p, fullName: "First" })),
      store.update("p", (p) => ({ ...p, notes: p.fullName })),
    ]);
    expect(update.mock.calls[1][0].version).toBe(2);
    expect(update.mock.calls[1][1].notes).toBe("First");
    expect(changed.mock.lastCall?.[0][0].version).toBe(3);
  });
  it("does not publish a failed change and blocks later edits until reload", async () => {
    const { store, update, changed } = setup();
    await store.load();
    update.mockRejectedValueOnce(new Error("conflict"));
    await expect(store.update("p", (p) => ({ ...p, fullName: "Unsaved" }))).rejects.toThrow("conflict");
    expect(changed.mock.lastCall?.[0][0].profile.fullName).not.toBe("Unsaved");
    await expect(store.update("p", (p) => p)).rejects.toThrow("Reload");
    expect(update).toHaveBeenCalledOnce();
    await store.load();
    await expect(store.update("p", (p) => p)).resolves.toBeUndefined();
  });
  it("isolates confirmed data from accidental mutations by the UI or an updater", async () => {
    const { store, update, changed } = setup();
    await store.load();
    changed.mock.lastCall![0][0].profile.fullName = "UI mutation";
    update.mockRejectedValueOnce(new Error("offline"));
    await expect(store.update("p", (profile) => { profile.fullName = "Updater mutation"; return profile; })).rejects.toThrow("offline");
    await store.load();
    expect(changed.mock.lastCall![0][0].profile.fullName).toBe(initial.profile.fullName);
  });
  it("does not apply responses after sign-out", async () => {
    const { store, update, changed } = setup();
    await store.load();
    let resolve!: (value: VersionedProfile) => void;
    update.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    const pending = store.update("p", (p) => p);
    await Promise.resolve();
    store.close();
    resolve({ ...initial, version: 2 });
    await expect(pending).rejects.toThrow("session has ended");
    expect(changed.mock.lastCall?.[0]).toEqual([]);
  });
  it("rejects an outdated read that races with a write", async () => {
    const { store, read } = setup();
    await store.load();
    let resolve!: (value: VersionedProfile[]) => void;
    read.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    const loading = store.load();
    await store.update("p", (p) => ({ ...p, fullName: "Saved" }));
    resolve([initial]);
    await expect(loading).rejects.toThrow("started during reload");
  });
});
