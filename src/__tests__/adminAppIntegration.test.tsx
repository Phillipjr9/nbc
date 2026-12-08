// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { INITIAL_PROFILES } from "../banking/bankingTypes";

const backend = vi.hoisted(() => ({ read: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() }));
vi.mock("../lib/supabase", () => ({
  isSupabaseConfigured: true,
  supabase: { rpc: vi.fn().mockResolvedValue({ data: [], error: null }), auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: vi.fn() } },
}));
vi.mock("../lib/authorizedProfileApi", () => ({ readAdminProfiles: backend.read, createAdminProfile: backend.create, updateAdminProfile: backend.update, deleteAdminProfile: backend.remove }));
vi.mock("../lib/profileSync", () => ({ fetchProfiles: vi.fn().mockResolvedValue([]), fetchProfileByEmail: vi.fn().mockResolvedValue(null), profileFromRow: vi.fn(), upsertProfile: vi.fn() }));
vi.mock("../lib/profileRealtime", () => ({ subscribeToProfileChanges: () => () => {} }));
vi.mock("../components/AdminProfileDirectory", () => ({ default: () => null }));
vi.mock("../components/AuthPages", () => ({
  AdminLoginPage: ({ onAuthenticated }: { onAuthenticated: (identity: unknown) => void }) => <button onClick={() => onAuthenticated({ name: "Admin", email: "admin@example.test", role: "superadmin" })}>Test admin sign in</button>,
  LoginPage: () => null, SignupPage: () => null,
}));
vi.mock("../components/AdminDashboard", () => ({ default: ({ users, onUpdateUser, onSignOut }: { users: { key: string; profile: { fullName: string } }[]; onUpdateUser: (key: string, fn: (p: any) => any, action: string, detail: string) => Promise<void>; onSignOut: () => void }) => <div>
  {users.map((user) => <div key={user.key}>{user.profile.fullName}<button onClick={() => { void onUpdateUser(user.key, (p) => ({ ...p, fullName: "Updated" }), "EDIT", "Edit"); }}>Update</button></div>)}
  <button onClick={onSignOut}>Exit admin</button>
</div> }));
import App from "../App";

beforeEach(() => {
  window.history.replaceState(null, "", "/#/admin-login");
  window.localStorage.clear();
  window.scrollTo = vi.fn();
  backend.read.mockResolvedValue([{ id: "db-id", version: 1, profile: { ...INITIAL_PROFILES.personal, fullName: "Database Client" } }]);
  backend.update.mockImplementation(async (current, profile) => ({ ...current, version: current.version + 1, profile }));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("admin profile wiring", () => {
  it("loads server records after sign-in, saves edits, and clears them on sign-out", async () => {
    render(<App />);
    fireEvent.click(screen.getByText("Test admin sign in"));
    expect(await screen.findByText("Database Client")).toBeTruthy();
    fireEvent.click(screen.getByText("Update"));
    await waitFor(() => expect(backend.update).toHaveBeenCalledOnce());
    expect(await screen.findByText("Updated")).toBeTruthy();
    expect(window.localStorage.getItem("nbc_custom_profiles_v1")).not.toContain("Database Client");
    fireEvent.click(screen.getByText("Exit admin"));
    expect(screen.queryByText("Updated")).toBeNull();
  });
});
