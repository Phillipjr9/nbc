import { describe, expect, it } from "vitest";
import { applyBatchToProfile, batchPostInterest, batchPostFees } from "../banking/adminOps";
import { INITIAL_PROFILES } from "../banking/bankingTypes";

describe("batch account selection", () => {
  it("credits each previewed savings account once rather than repeatedly crediting the first", () => {
    const profile = structuredClone(INITIAL_PROFILES.personal);
    const base = profile.accounts[0];
    profile.accounts = [{ ...base, id: "a", category: "savings", balance: 1200 }, { ...base, id: "b", category: "savings", balance: 2400 }];
    const previews = batchPostInterest([{ key: "user", builtIn: false, profile }], 0.12);
    const updated = applyBatchToProfile(profile, previews.map((x) => ({ accountId: x.accountId, expectedBalance: x.balance, description: x.description, amount: x.amount, type: "credit" })), "Admin");
    expect(updated.accounts.map((a) => a.balance)).toEqual([1212, 2424]);
    expect(updated.transactions.slice(0, 2).map((t) => t.accountId)).toEqual(["a", "b"]);
  });
  it("rejects an insufficient balance or changed account without altering the original profile", () => {
    const profile = structuredClone(INITIAL_PROFILES.personal);
    profile.accounts = [{ ...profile.accounts[0], id: "a", category: "chequing", balance: 2 }];
    const [item] = batchPostFees([{ key: "user", builtIn: false, profile }], 5);
    const input = { accountId: item.accountId, expectedBalance: item.balance, description: item.description, amount: item.amount, type: "debit" as const };
    expect(() => applyBatchToProfile(profile, [input], "Admin")).toThrow(/invalid/);
    expect(profile.accounts[0].balance).toBe(2);
    expect(() => applyBatchToProfile(profile, [{ ...input, expectedBalance: 100 }], "Admin")).toThrow(/changed/);
  });
  it("rejects duplicate account IDs instead of changing multiple accounts", () => {
    const profile = structuredClone(INITIAL_PROFILES.personal);
    profile.accounts = [{ ...profile.accounts[0], id: "a", balance: 10 }, { ...profile.accounts[0], id: "a", balance: 10 }];
    expect(() => applyBatchToProfile(profile, [{ accountId: "a", expectedBalance: 10, description: "test", amount: 1, type: "credit" }], "Admin")).toThrow(/invalid/);
  });
});

describe("historical entry identifiers", () => {
  it("assigns new IDs each time the same preview is posted", async () => {
    const { applyGeneratedSeries, generateTransactionSeries } = await import("../banking/adminOps");
    const profile = structuredClone(INITIAL_PROFILES.personal);
    const input = { fromDate: "2026-01-01", toDate: "2026-01-01", frequency: "monthly" as const, minAmount: 1, maxAmount: 1, direction: "credit" as const, category: "Income" as const, description: "preview", status: "Posted" as const, accountId: profile.accounts[0].id, applyBalance: false };
    const entries = generateTransactionSeries(input);
    const first = applyGeneratedSeries(profile, entries, input);
    const second = applyGeneratedSeries(first, entries, input);
    const generated = second.transactions.filter((tx) => tx.description === "preview");
    expect(generated).toHaveLength(2);
    expect(generated[0].id).not.toEqual(generated[1].id);
  });
});
