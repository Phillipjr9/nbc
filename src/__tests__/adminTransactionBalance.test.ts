import { describe, expect, it } from "vitest";
import { applyAdminTransaction } from "../banking/adminOps";
import { INITIAL_PROFILES } from "../banking/bankingTypes";

describe("administrator transaction posting", () => {
  for (const status of ["Failed", "Pending"] as const) {
    it(`records a ${status.toLowerCase()} transaction without changing its balance`, () => {
      const profile = structuredClone(INITIAL_PROFILES.personal);
      const account = profile.accounts[0];
      const next = applyAdminTransaction(profile, {
        accountId: account.id, description: "Test entry", amount: 10, type: "debit", category: "Transfer", status,
        date: "2026-01-01", applyBalance: true,
      });
      expect(next.accounts[0].balance).toBe(account.balance);
      expect(next.transactions.find((tx) => tx.description === "Test entry")?.status).toBe(status);
    });
  }
  it("still applies a posted credit to the selected deposit account", () => {
    const profile = structuredClone(INITIAL_PROFILES.personal);
    const account = profile.accounts[0];
    const next = applyAdminTransaction(profile, {
      accountId: account.id, description: "Test entry", amount: 10, type: "credit", category: "Income", status: "Posted",
      date: "2026-01-01", applyBalance: true,
    });
    expect(next.accounts[0].balance).toBe(account.balance + 10);
  });
});
