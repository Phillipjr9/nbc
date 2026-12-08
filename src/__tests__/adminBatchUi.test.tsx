// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AdminOperations from "../components/admin/AdminOperations";
import { INITIAL_PROFILES } from "../banking/bankingTypes";
import type { AdminOps } from "../banking/adminOps";

afterEach(cleanup);

describe("batch save confirmation", () => {
  it("reports partial completion instead of claiming every profile was posted", async () => {
    const profile = structuredClone(INITIAL_PROFILES.personal);
    profile.accounts = [{ ...profile.accounts[0], id: "account", category: "savings", balance: 1200 }];
    const notify = vi.fn();
    const update = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("offline"));
    const ops: AdminOps = { users: [{ key: "one", builtIn: false, profile }, { key: "two", builtIn: false, profile }], identity: { name: "Admin", email: "admin@example.test", role: "superadmin" }, approvals: [], onUpdateUser: update, onCreateUser: vi.fn(), onDeleteCustomUser: vi.fn(), onImpersonateUser: vi.fn(), onRequestApproval: vi.fn(), onDecideApproval: vi.fn(), onRestoreBackup: vi.fn(), onSetIdentity: vi.fn(), notify };
    render(<AdminOperations ops={ops} selectedKey="one" onSelectKey={vi.fn()} onOpenTab={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Post interest to all accounts" }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining("Batch incomplete")));
    expect(screen.getByText(/1 client files confirmed, 1 not confirmed/)).toBeTruthy();
    expect(notify).not.toHaveBeenCalledWith(expect.stringMatching(/entries posted\.$/));
  });
});
