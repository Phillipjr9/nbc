// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { INITIAL_PROFILES } from "../banking/bankingTypes";

const backend = vi.hoisted(() => ({ transfer: vi.fn() }));
vi.mock("../lib/supabase", () => ({ isSupabaseConfigured: true, supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: vi.fn() } } }));
vi.mock("../lib/authorizedProfileApi", () => ({ readAdminProfiles: vi.fn(), createAdminProfile: vi.fn(), updateAdminProfile: vi.fn(), deleteAdminProfile: vi.fn(), updateOwnContact: vi.fn(), transferOwnFunds: backend.transfer }));
vi.mock("../lib/profileSync", () => ({ fetchProfiles: vi.fn().mockResolvedValue([]), fetchProfileByEmail: vi.fn().mockResolvedValue(null), profileFromRow: vi.fn(), upsertProfile: vi.fn() }));
vi.mock("../lib/profileRealtime", () => ({ subscribeToProfileChanges: () => () => {} }));
vi.mock("../lib/supportRemote", () => ({ applySupportThreadRemote: vi.fn(), diffSupportDigest: vi.fn(), fetchSupportDigest: vi.fn().mockResolvedValue(null), fetchSupportThreads: vi.fn().mockResolvedValue([]) }));
vi.mock("../components/AuthPages", () => ({
  AdminLoginPage: () => null, SignupPage: () => null,
  LoginPage: ({ onSignInSecureCustomer }: { onSignInSecureCustomer: (row: unknown) => void }) => <><button onClick={() => onSignInSecureCustomer({ id: "customer-id", version: 5, profile: INITIAL_PROFILES.personal })}>Test customer sign in</button><button onClick={() => onSignInSecureCustomer({ id: "business-id", version: 5, profile: INITIAL_PROFILES.business })}>Test business sign in</button></>,
}));
vi.mock("../components/Dashboard", () => ({ default: ({ onSecureInternalTransfer }: { onSecureInternalTransfer: (source: string, dest: string, amount: number, memo: string) => Promise<void> }) => <button onClick={() => { void onSecureInternalTransfer("a", "b", 10, "").catch(() => {}); }}>Test transfer</button> }));
vi.mock("../components/BusinessDashboard", () => ({ default: ({ onSecureInternalTransfer }: { onSecureInternalTransfer: (source: string, dest: string, amount: number, memo: string) => Promise<void> }) => <button onClick={() => { void onSecureInternalTransfer("biz-chk", "biz-inv", 10, "").catch(() => {}); }}>Test business transfer</button> }));
import App from "../App";

beforeEach(() => { window.history.replaceState(null, "", "/#/login"); window.localStorage.clear(); window.scrollTo = vi.fn(); window.alert = vi.fn(); });
afterEach(() => { cleanup(); vi.clearAllMocks(); backend.transfer.mockReset(); });

describe("customer transfer integration", () => {
  it("retains an uncertain request and retries with exactly the same id after signing in again", async () => {
    backend.transfer.mockRejectedValueOnce(new Error("network lost")).mockImplementationOnce(async (current) => ({ ...current, version: current.version + 1 }));
    const view = render(<App />);
    fireEvent.click(screen.getByText("Test customer sign in"));
    fireEvent.click(await screen.findByText("Test transfer"));
    await waitFor(() => expect(backend.transfer).toHaveBeenCalledTimes(1));
    const first = backend.transfer.mock.calls[0][1];
    expect(window.localStorage.getItem("nbc_pending_transfer_v1:customer-id")).toContain(first.requestId);
    view.unmount();
    window.history.replaceState(null, "", "/#/login");
    render(<App />);
    fireEvent.click(screen.getByText("Test customer sign in"));
    fireEvent.click(await screen.findByText("Retry pending transfer"));
    await waitFor(() => expect(backend.transfer).toHaveBeenCalledTimes(2));
    expect(backend.transfer.mock.calls[1][1]).toEqual(first);
    await waitFor(() => expect(window.localStorage.getItem("nbc_pending_transfer_v1:customer-id")).toBeNull());
  });
  it("uses the same durable retry flow for business transfers", async () => {
    backend.transfer.mockRejectedValueOnce(new Error("offline")).mockImplementationOnce(async (current) => ({ ...current, version: current.version + 1 }));
    const view = render(<App />);
    fireEvent.click(screen.getByText("Test business sign in"));
    fireEvent.click(await screen.findByText("Test business transfer"));
    await waitFor(() => expect(backend.transfer).toHaveBeenCalledTimes(1));
    const first = backend.transfer.mock.calls[0][1];
    expect(window.localStorage.getItem("nbc_pending_transfer_v1:business-id")).toContain(first.requestId);
    view.unmount(); window.history.replaceState(null, "", "/#/login"); render(<App />);
    fireEvent.click(screen.getByText("Test business sign in"));
    fireEvent.click(await screen.findByText("Retry pending transfer"));
    await waitFor(() => expect(backend.transfer).toHaveBeenCalledTimes(2));
    expect(backend.transfer.mock.calls[1][1]).toEqual(first);
    await waitFor(() => expect(window.localStorage.getItem("nbc_pending_transfer_v1:business-id")).toBeNull());
  });

});
