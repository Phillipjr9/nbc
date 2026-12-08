import { beforeEach, describe, expect, it, vi } from "vitest";

const { signIn, signOut, rpc } = vi.hoisted(() => ({
  signIn: vi.fn(), signOut: vi.fn(), rpc: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({
  isSupabaseConfigured: true,
  supabase: { auth: { signInWithPassword: signIn, signOut }, rpc },
}));
import { signInSuperAdmin } from "../lib/secureAdminAuth";

describe("super-admin authentication", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    signOut.mockResolvedValue({ error: null });
  });
  it("requires both Supabase authentication and server authorization", async () => {
    signIn.mockResolvedValue({ data: { user: { email: "staff@example.test" } }, error: null });
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(signInSuperAdmin(" STAFF@example.test ", "pass")).resolves.toEqual({ email: "staff@example.test" });
    expect(signIn).toHaveBeenCalledWith({ email: "staff@example.test", password: "pass" });
    expect(rpc).toHaveBeenCalledWith("is_superadmin");
  });
  it("signs out an authenticated user who is not authorized", async () => {
    signIn.mockResolvedValue({ data: { user: { email: "person@example.test" } }, error: null });
    rpc.mockResolvedValue({ data: null, error: { message: "denied" } });
    await expect(signInSuperAdmin("person@example.test", "pass")).rejects.toThrow("not authorized");
    expect(signOut).toHaveBeenCalledOnce();
  });
  it("rejects an authenticated user when the role check returns false", async () => {
    signIn.mockResolvedValue({ data: { user: { email: "person@example.test" } }, error: null });
    rpc.mockResolvedValue({ data: false, error: null });
    await expect(signInSuperAdmin("person@example.test", "pass")).rejects.toThrow("not authorized");
    expect(signOut).toHaveBeenCalledOnce();
  });
  it("does not perform authorization when authentication fails", async () => {
    signIn.mockResolvedValue({ data: { user: null }, error: { message: "invalid" } });
    await expect(signInSuperAdmin("person@example.test", "wrong")).rejects.toThrow("Unable to sign in");
    expect(rpc).not.toHaveBeenCalled();
  });
});
