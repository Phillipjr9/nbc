import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_PROFILES } from "../banking/bankingTypes";

const { from, insert, del, eq, select } = vi.hoisted(() => ({
  from: vi.fn(), insert: vi.fn(), del: vi.fn(), eq: vi.fn(), select: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({
  isSupabaseConfigured: true,
  supabase: { from },
}));
import { deleteProfile, insertProfile } from "../lib/profileSync";

describe("admin profile persistence", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    from.mockReturnValue({ insert, delete: del });
    del.mockReturnValue({ eq });
    eq.mockReturnValue({ select });
  });
  it("creates using insert, not an upsert that could overwrite an existing client", async () => {
    insert.mockResolvedValue({ error: null });
    await insertProfile(INITIAL_PROFILES.personal);
    expect(from).toHaveBeenCalledWith("profiles");
    expect(insert).toHaveBeenCalledOnce();
  });
  it("surfaces database errors on create", async () => {
    insert.mockResolvedValue({ error: new Error("duplicate") });
    await expect(insertProfile(INITIAL_PROFILES.personal)).rejects.toThrow("duplicate");
  });
  it("requires confirmation that exactly one row was deleted", async () => {
    select.mockResolvedValue({ data: [], error: null });
    await expect(deleteProfile("client@example.test")).rejects.toThrow("not deleted");
    expect(eq).toHaveBeenCalledWith("email", "client@example.test");
    select.mockResolvedValue({ data: [{ email: "client@example.test" }], error: null });
    await expect(deleteProfile("client@example.test")).resolves.toBeUndefined();
  });
});
