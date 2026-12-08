import { beforeEach, describe, expect, it, vi } from "vitest";
const { signIn, signUp, signOut, rpc, readOwn } = vi.hoisted(() => ({ signIn: vi.fn(), signUp: vi.fn(), signOut: vi.fn(), rpc: vi.fn(), readOwn: vi.fn() }));
vi.mock("../lib/supabase", () => ({ isSupabaseConfigured: true, supabase: { auth: { signInWithPassword: signIn, signUp, signOut }, rpc } }));
vi.mock("../lib/authorizedProfileApi", () => ({ readOwnProfile: readOwn }));
import { activateCustomer, signInCustomer, signInPortal } from "../lib/secureCustomerAuth";

describe("secure customer sign-in", () => {
  beforeEach(() => { vi.resetAllMocks(); signOut.mockResolvedValue({ error: null }); });
  it("requires email confirmation when activating", async () => {
    signUp.mockResolvedValueOnce({ data: { session: null }, error: null });
    await expect(activateCustomer(" User@example.test ", "password", "https://example.test/#/login")).resolves.toBeUndefined();
    expect(signUp).toHaveBeenCalledWith({ email: "user@example.test", password: "password", options: { emailRedirectTo: "https://example.test/#/login" } });
    signUp.mockResolvedValueOnce({ data: { session: { user: { id: "u" } } }, error: null });
    await expect(activateCustomer("user@example.test", "password", "https://example.test/#/login")).rejects.toThrow("verification is not configured");
    expect(signOut).toHaveBeenCalledOnce();
  });
  it("authenticates before claiming and reading the profile", async () => {
    signIn.mockResolvedValue({ data: { user: { id: "u" } }, error: null });
    rpc.mockResolvedValue({ data: true, error: null });
    readOwn.mockResolvedValue({ id: "p", version: 1, profile: {} });
    await expect(signInCustomer(" User@example.test ", "password")).resolves.toMatchObject({ id: "p" });
    expect(signIn).toHaveBeenCalledWith({ email: "user@example.test", password: "password" });
    expect(signIn.mock.invocationCallOrder[0]).toBeLessThan(rpc.mock.invocationCallOrder[0]);
    expect(rpc.mock.invocationCallOrder[0]).toBeLessThan(readOwn.mock.invocationCallOrder[0]);
  });
  it("does not read any profile after failed auth", async () => {
    signIn.mockResolvedValue({ data: { user: null }, error: { message: "bad" } });
    await expect(signInCustomer("a@example.test", "bad")).rejects.toThrow("Unable to sign in");
    expect(rpc).not.toHaveBeenCalled();
    expect(readOwn).not.toHaveBeenCalled();
  });
  it("signs out when a profile cannot be safely linked", async () => {
    signIn.mockResolvedValue({ data: { user: { id: "u" } }, error: null });
    rpc.mockResolvedValue({ data: false, error: null });
    await expect(signInCustomer("a@example.test", "password")).rejects.toThrow("No verified profile");
    expect(readOwn).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalledOnce();
  });
  it("routes verified superadmins before trying to claim a customer profile", async () => {
    signIn.mockResolvedValue({ data: { user: { id: "u", email: "admin@example.test" } }, error: null });
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(signInPortal("Admin@example.test", "password")).resolves.toEqual({ kind: "admin", email: "admin@example.test" });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("is_superadmin");
    expect(readOwn).not.toHaveBeenCalled();
  });
  it("requires verified customer profile when the identity is not admin", async () => {
    signIn.mockResolvedValue({ data: { user: { id: "u", email: "a@example.test" } }, error: null });
    rpc.mockResolvedValueOnce({ data: false, error: null }).mockResolvedValueOnce({ data: true, error: null });
    readOwn.mockResolvedValue({ id: "p", version: 1, profile: {} });
    await expect(signInPortal("a@example.test", "password")).resolves.toMatchObject({ kind: "customer", profile: { id: "p" } });
    expect(rpc.mock.calls.map(c => c[0])).toEqual(["is_superadmin", "customer_claim_profile"]);
  });
  it("fails closed and signs out when the role check fails", async () => {
    signIn.mockResolvedValue({ data: { user: { id: "u", email: "a@example.test" } }, error: null });
    rpc.mockResolvedValue({ data: null, error: { message: "offline" } });
    await expect(signInPortal("a@example.test", "password")).rejects.toThrow("Unable to verify account access");
    expect(signOut).toHaveBeenCalledOnce(); expect(readOwn).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

});
