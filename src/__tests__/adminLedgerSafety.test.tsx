// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import AdminTransactions from "../components/admin/AdminTransactions";
import { INITIAL_PROFILES } from "../banking/bankingTypes";
import type { AdminOps } from "../banking/adminOps";

function setup(duplicate: boolean) {
  const profile = structuredClone(INITIAL_PROFILES.personal);
  const tx = { id: "reused", date: "2026-01-01", description: "Entry one", amount: 42, category: "Income" as const, accountId: profile.accounts[0].id };
  profile.transactions = duplicate ? [tx, { ...tx, description: "Different entry" }] : [tx];
  const ops: AdminOps = {
    users: [{ key: "client", builtIn: false, profile }], identity: { name: "Admin", email: "admin@example.test", role: "superadmin" }, approvals: [],
    onUpdateUser: vi.fn(), onCreateUser: vi.fn(), onDeleteCustomUser: vi.fn(), onImpersonateUser: vi.fn(), onRequestApproval: vi.fn(),
    onDecideApproval: vi.fn(), onRestoreBackup: vi.fn(), onSetIdentity: vi.fn(), notify: vi.fn(),
  };
  render(<AdminTransactions ops={ops} selectedKey="client" onSelectKey={vi.fn()} onOpenTab={vi.fn()} />);
  return ops;
}
afterEach(cleanup);

describe("master ledger actions", () => {
  it("opens editing in a visible dialog", () => {
    setup(false);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    expect(screen.getByRole("dialog", { name: "Edit ledger entry" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save entry" })).toBeTruthy();
  });
  it("does not perform an unsafe reversal for a unique ID", () => {
    const ops = setup(false);
    fireEvent.click(screen.getAllByRole("button", { name: "Reverse" })[0]);
    expect(ops.onUpdateUser).not.toHaveBeenCalled();
    expect(ops.notify).toHaveBeenCalledWith(expect.stringContaining("temporarily unavailable"));
  });
  it("prevents edits, deletions, reversals and status changes for duplicate IDs", () => {
    const ops = setup(true);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    for (const name of ["Edit", "Reverse", "Delete", "Posted"]) fireEvent.click(screen.getAllByRole("button", { name })[0]);
    expect(ops.onUpdateUser).not.toHaveBeenCalled();
    expect(ops.notify).toHaveBeenCalledTimes(4);
    expect(screen.queryByRole("dialog", { name: "Edit ledger entry" })).toBeNull();
    vi.restoreAllMocks();
  });
});
