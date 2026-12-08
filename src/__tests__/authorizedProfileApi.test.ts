import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_PROFILES } from "../banking/bankingTypes";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../lib/supabase", () => ({ isSupabaseConfigured: true, supabase: { rpc } }));
import { createAdminProfile, deleteAdminProfile, readAdminProfiles, readOwnProfile, updateAdminProfile } from "../lib/authorizedProfileApi";

const profile = INITIAL_PROFILES.personal;
const row = { id: "profile-id", access_version: 7, email: profile.email, full_name: profile.fullName, profile_data: profile };

describe("authorized profile API", () => {
  beforeEach(() => vi.resetAllMocks());
  it("requires an ID and safe server version for every result", async () => {
    rpc.mockResolvedValue({ data: [row], error: null });
    expect((await readAdminProfiles())[0].version).toBe(7);
    rpc.mockResolvedValue({ data: [{ ...row, access_version: null }], error: null });
    await expect(readAdminProfiles()).rejects.toMatchObject({ kind: "response" });
  });
  it("classifies load failures without exposing server messages", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "private details" } });
    await expect(readAdminProfiles()).rejects.toMatchObject({ kind: "access", message: "Client files could not be loaded." });
    rpc.mockResolvedValueOnce({ data: null, status: 404, error: { code: "PGRST202", message: "private details" } });
    await expect(readAdminProfiles()).rejects.toMatchObject({ kind: "service", diagnostic: "HTTP 404 / PGRST202" });
  });
  it("never chooses between multiple customer rows", async () => {
    rpc.mockResolvedValue({ data: [row, row], error: null });
    await expect(readOwnProfile()).rejects.toThrow("Invalid profile response");
    rpc.mockResolvedValue({ data: [], error: null });
    expect(await readOwnProfile()).toBeNull();
  });
  it("sends the read version with update and surfaces conflicts without retry", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "40001" } });
    await expect(updateAdminProfile({ id: "profile-id", version: 7, profile }, profile)).rejects.toThrow("changed elsewhere");
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith("admin_profile_update", expect.objectContaining({ p_id: "profile-id", p_expected_version: 7 }));
  });
  it("sends only explicitly changed profile fields and metadata", async () => {
    rpc.mockResolvedValue({ data: row, error: null });
    await updateAdminProfile({ id: "profile-id", version: 7, profile }, { ...profile, notes: "New note", password: "not sent" });
    expect(rpc).toHaveBeenCalledWith("admin_profile_update", { p_id: "profile-id", p_expected_version: 7, p_profile: { profile_data: { notes: "New note" } } });
  });
  it("sends the read version with delete", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await deleteAdminProfile({ id: "profile-id", version: 7, profile });
    expect(rpc).toHaveBeenCalledWith("admin_profile_delete", { p_id: "profile-id", p_expected_version: 7 });
  });
  it("creates with a dedicated insert RPC and propagates database errors", async () => {
    rpc.mockResolvedValue({ data: null, error: new Error("duplicate") });
    await expect(createAdminProfile(profile)).rejects.toThrow("duplicate");
    expect(rpc).toHaveBeenCalledWith("admin_profile_create", expect.any(Object));
  });
});
