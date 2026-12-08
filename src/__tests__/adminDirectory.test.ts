import { describe, expect, it, vi } from "vitest";
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../lib/supabase", () => ({ supabase: { rpc } }));
import { fetchAdminDirectory } from "../lib/adminDirectory";

describe("protected admin directory", () => {
  it("loads database directory entries through the authorized RPC", async () => {
    const entries = [{ full_name: "Sample Client", email: "client@example.test", status: "active", account_kind: "personal" }];
    rpc.mockResolvedValueOnce({ data: entries, error: null });
    await expect(fetchAdminDirectory()).resolves.toEqual(entries);
    expect(rpc).toHaveBeenCalledWith("admin_profile_directory");
  });
  it("does not present a denied request as an empty directory", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "not authorized" } });
    await expect(fetchAdminDirectory()).rejects.toThrow("Unable to load");
  });
});
