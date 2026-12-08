import { describe, expect, it } from "vitest";
import { closeAccount, statementCsv } from "../banking/adminOps";
import { INITIAL_PROFILES } from "../banking/bankingTypes";

describe("closing an account", () => {
  it("archives linked objects and retains transaction history", () => {
    const profile = structuredClone(INITIAL_PROFILES.personal);
    const account = profile.accounts[0];
    account.balance = 0;
    profile.transactions = [{ id: "tx", accountId: account.id, date: "2026-01-01", description: "Archived ledger item", category: "Income", amount: 10, status: "Posted" }];
    profile.cards = profile.cards.map((c) => ({ ...c, linkedAccountId: account.id }));
    profile.goals = profile.goals.map((g) => ({ ...g, linkedAccountId: account.id }));
    const next = closeAccount(profile, account.id);
    expect(next.accounts.some((a) => a.id === account.id)).toBe(false);
    expect(next.transactions).toEqual(profile.transactions);
    expect(next.closedAccounts?.[0].account).toEqual(account);
    expect(next.closedAccounts?.[0].cards).toEqual(profile.cards);
    expect(next.closedAccounts?.[0].goals).toEqual(profile.goals);
    expect(statementCsv(next, account.id)).toContain("Archived ledger item");
    expect(statementCsv(next, account.id)).toContain(account.name);
  });
  it("rejects nonzero balances, pending items and ambiguous IDs", () => {
    const profile = structuredClone(INITIAL_PROFILES.personal);
    const account = profile.accounts[0];
    account.balance = 10;
    expect(() => closeAccount(profile, account.id)).toThrow(/balance/);
    account.balance = 0;
    profile.transactions = [{ id: "pending", accountId: account.id, date: "2026-01-01", description: "Pending", category: "Transfer", amount: -1, status: "Pending" }];
    expect(() => closeAccount(profile, account.id)).toThrow(/pending/);
    profile.transactions = [];
    profile.accounts.push({ ...account });
    expect(() => closeAccount(profile, account.id)).toThrow(/uniquely/);
  });
});
