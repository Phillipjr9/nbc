// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import BusinessDashboard from "../components/BusinessDashboard";
import { INITIAL_PROFILES } from "../banking/bankingTypes";

beforeEach(() => { window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function setup(transfer: (sourceId: string, destinationId: string, amount: number, memo: string) => Promise<void>) {
  const update = vi.fn();
  render(<BusinessDashboard profile={structuredClone(INITIAL_PROFILES.business)} initialTab="wires"
    restrictedCustomer onSecureInternalTransfer={transfer} onUpdateProfile={update}
    onGoPublicSite={() => {}} onGoHelp={() => {}} onSignOut={() => {}} />);
  fireEvent.click(screen.getByText("Inter-account treasury sweep"));
  return update;
}

describe("business secure treasury transfers", () => {
  it("submits once and reports success only after server confirmation", async () => {
    let resolve!: () => void;
    const transfer = vi.fn().mockReturnValue(new Promise<void>(r => { resolve = r; }));
    const update = setup(transfer);
    fireEvent.change(screen.getByLabelText("Transfer amount"), { target: { value: "10.25" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm transfer" }));
    const confirm = screen.getByRole("button", { name: "Confirm & send transfer" });
    fireEvent.click(confirm); fireEvent.click(confirm);
    expect(transfer).toHaveBeenCalledTimes(1);
    expect(transfer).toHaveBeenCalledWith("biz-chk", "biz-inv", 10.25, "");
    expect(screen.queryByText("Transfer confirmed.")).toBeNull();
    resolve();
    await screen.findByText("Transfer confirmed.");
    expect(update).not.toHaveBeenCalled();
  });
  it("rejects unsupported currency and does not submit", () => {
    const transfer = vi.fn().mockResolvedValue(undefined); setup(transfer);
    fireEvent.change(screen.getByLabelText("To account / credit line"), { target: { value: "biz-usd" } });
    fireEvent.change(screen.getByLabelText("Transfer amount"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm transfer" }));
    expect(screen.getByText("Only same-currency transfers between deposit accounts with amounts in cents are available.")).toBeTruthy();
    expect(transfer).not.toHaveBeenCalled();
  });
  it("reports an uncertain outcome without claiming success", async () => {
    const transfer = vi.fn().mockRejectedValue(new Error("offline")); setup(transfer);
    fireEvent.change(screen.getByLabelText("Transfer amount"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm transfer" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & send transfer" }));
    await waitFor(() => expect(screen.getByText(/Transfer not confirmed/)).toBeTruthy());
    expect(screen.queryByText("Transfer confirmed.")).toBeNull();
  });
});
