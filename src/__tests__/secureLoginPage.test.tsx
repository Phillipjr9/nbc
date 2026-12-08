// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { INITIAL_PROFILES } from "../banking/bankingTypes";

const { secureSignIn } = vi.hoisted(() => ({ secureSignIn: vi.fn() }));
vi.mock("../lib/supabase", () => ({ isSupabaseConfigured: true, supabase: {} }));
vi.mock("../lib/secureCustomerAuth", () => ({ signInPortal: secureSignIn }));
import { LoginPage } from "../components/AuthPages";

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("connected customer login", () => {
  it("passes a server-confirmed profile to the app without using the legacy PIN flow", async () => {
    const record = { id: "real-id", version: 1, profile: INITIAL_PROFILES.personal };
    secureSignIn.mockResolvedValue({ kind: "customer", profile: record });
    const onSecure = vi.fn();
    const onLegacy = vi.fn();
    render(<LoginPage customProfiles={[INITIAL_PROFILES.personal]} onNavigate={vi.fn()} onSelectPersona={vi.fn()} onSignInCustom={onLegacy} onSignInSecureCustomer={onSecure} onSignInAdmin={vi.fn()} onResetCustomPassword={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "Client@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password" } });
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
    await waitFor(() => expect(onSecure).toHaveBeenCalledWith(record));
    expect(secureSignIn).toHaveBeenCalledWith("client@example.test", "password");
    expect(onLegacy).not.toHaveBeenCalled();
    expect(screen.queryByText(/security PIN/i)).toBeNull();
  });
  it("does not fall back to cached credentials on failed server authentication", async () => {
    secureSignIn.mockRejectedValue(new Error("Unable to sign in."));
    const onSecure = vi.fn();
    const onLegacy = vi.fn();
    render(<LoginPage customProfiles={[INITIAL_PROFILES.personal]} onNavigate={vi.fn()} onSelectPersona={vi.fn()} onSignInCustom={onLegacy} onSignInSecureCustomer={onSecure} onSignInAdmin={vi.fn()} onResetCustomPassword={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: INITIAL_PROFILES.personal.email } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "bad-password" } });
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
    await screen.findByText("Unable to sign in.");
    expect(onSecure).not.toHaveBeenCalled();
    expect(onLegacy).not.toHaveBeenCalled();
  });
  it("opens the admin dashboard when the server confirms superadmin status", async () => {
    secureSignIn.mockResolvedValue({ kind: "admin", email: "admin@example.test" });
    const admin = vi.fn(); const customer = vi.fn();
    render(<LoginPage customProfiles={[]} onNavigate={vi.fn()} onSelectPersona={vi.fn()} onSignInCustom={vi.fn()} onSignInSecureCustomer={customer} onSignInAdmin={admin} onResetCustomPassword={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "admin@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password" } });
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
    await waitFor(() => expect(admin).toHaveBeenCalledWith({ name: "admin@example.test", email: "admin@example.test", role: "superadmin" }));
    expect(customer).not.toHaveBeenCalled();
  });

});
