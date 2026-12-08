import { describe, expect, it } from "vitest";
import { readPendingTransfer, savePendingTransfer, clearConfirmedTransfer } from "../lib/pendingTransfer";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; }, clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
    key: (index) => [...values.keys()][index] ?? null,
  };
}
const request = { requestId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", expectedVersion: 2, sourceId: "a", destinationId: "b", amount: 42, memo: "" };

describe("transfer retry safety", () => {
  it("preserves the same request across reloads until confirmed", () => {
    const storage = memoryStorage();
    savePendingTransfer(storage, "client", request);
    expect(readPendingTransfer(storage, "client")).toEqual(request);
    expect(() => savePendingTransfer(storage, "client", { ...request, requestId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" })).toThrow("previous transfer");
    clearConfirmedTransfer(storage, "client", "wrong-id");
    expect(readPendingTransfer(storage, "client")).toEqual(request);
    clearConfirmedTransfer(storage, "client", request.requestId);
    expect(readPendingTransfer(storage, "client")).toBeNull();
  });
  it("fails closed on a corrupt pending request", () => {
    const storage = memoryStorage();
    storage.setItem("nbc_pending_transfer_v1:client", "not-json");
    expect(() => readPendingTransfer(storage, "client")).toThrow("unreadable");
    expect(() => savePendingTransfer(storage, "client", request)).toThrow("unreadable");
  });
});
