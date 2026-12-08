// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { INITIAL_PROFILES } from "../banking/bankingTypes";

const backend = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("../lib/supabase", () => ({ isSupabaseConfigured: true, supabase: { rpc: vi.fn().mockResolvedValue({ data: [], error: null }), auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: vi.fn() } } }));
vi.mock("../lib/authorizedProfileApi", () => ({ readAdminProfiles: backend.read, createAdminProfile: vi.fn(), updateAdminProfile: vi.fn(), deleteAdminProfile: vi.fn() }));
vi.mock("../lib/profileSync", () => ({ fetchProfiles: vi.fn().mockResolvedValue([]), fetchProfileByEmail: vi.fn().mockResolvedValue(null), profileFromRow: vi.fn(), upsertProfile: vi.fn() }));
vi.mock("../lib/profileRealtime", () => ({ subscribeToProfileChanges: () => () => {} }));
vi.mock("../components/AuthPages", () => ({ AdminLoginPage: ({ onAuthenticated }: { onAuthenticated: (x: unknown) => void }) => <button onClick={() => onAuthenticated({ name: "Admin", email: "admin@example.test", role: "superadmin" })}>Test admin sign in</button>, LoginPage: () => null, SignupPage: () => null }));
import App from "../App";

beforeEach(() => { window.history.replaceState(null, "", "/#/admin-login"); window.localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("restored administration dashboard", () => {
  it("displays the original console and opens a loaded client's full file", async () => {
    const profile = { ...structuredClone(INITIAL_PROFILES.personal), fullName: "Catherine White" };
    backend.read.mockResolvedValue([{ id: "client-id", version: 1, profile }]);
    render(<App />);
    fireEvent.click(screen.getByText("Test admin sign in"));
    expect(await screen.findByText("Operations overview")).toBeTruthy();
    expect(screen.getByText("Back-office console")).toBeTruthy();
    expect(screen.queryByText("Clients in Supabase")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Clients\s*One file per client/i }));
    expect(await screen.findByText("Recent transactions")).toBeTruthy();
    expect(screen.getAllByText("Catherine White").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Accounts" }));
    expect(screen.getAllByText(profile.accounts[0].name).length).toBeGreaterThan(0);
  });
  it("keeps the console visible and offers retry without showing false zero balances when loading fails", async () => {
    backend.read.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
    render(<App />); fireEvent.click(screen.getByText("Test admin sign in"));
    expect(await screen.findByText(/Could not load client files/)).toBeTruthy();
    expect(screen.getByText("Back-office console")).toBeTruthy();
    expect(screen.queryByText("Operations overview")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByText("Operations overview")).toBeTruthy());
  });
});
