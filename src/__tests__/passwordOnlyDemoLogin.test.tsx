// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { INITIAL_PROFILES } from "../banking/bankingTypes";
import { PERSONA_CREDENTIALS } from "../banking/signInResolution";

vi.mock("../lib/supabase", () => ({ isSupabaseConfigured: false, supabase: {} }));
import { LoginPage } from "../components/AuthPages";
afterEach(cleanup);

describe("password-only local demo login", () => {
  it("opens a demo profile after the email and password without asking for a PIN", async () => {
    const onSelectPersona = vi.fn();
    render(<LoginPage customProfiles={[]} onNavigate={vi.fn()} onSelectPersona={onSelectPersona} onSignInCustom={vi.fn()} onSignInSecureCustomer={vi.fn()} onSignInAdmin={vi.fn()} onResetCustomPassword={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: INITIAL_PROFILES.personal.email } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: PERSONA_CREDENTIALS.personal.password } });
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
    await waitFor(() => expect(onSelectPersona).toHaveBeenCalledWith("personal"));
    expect(screen.queryByText(/security PIN/i)).toBeNull();
  });
});
