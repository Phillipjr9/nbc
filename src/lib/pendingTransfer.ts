import type { InternalTransferRequest } from "./authorizedProfileApi";

// Retain an idempotency key before issuing a request, including across reloads.
// Never store passwords, profile documents or session tokens here.
const key = (profileId: string) => `nbc_pending_transfer_v1:${profileId}`;

export function readPendingTransfer(storage: Storage, profileId: string): InternalTransferRequest | null {
  const raw = storage.getItem(key(profileId));
  if (!raw) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("The pending transfer record is unreadable. Contact support before submitting another transfer."); }
  if (!value || typeof value !== "object") throw new Error("The pending transfer record is invalid. Contact support.");
  const request = value as Record<string, unknown>;
  if (typeof request.requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(request.requestId) ||
      typeof request.expectedVersion !== "number" || !Number.isSafeInteger(request.expectedVersion) || request.expectedVersion < 1 ||
      typeof request.sourceId !== "string" || !request.sourceId || typeof request.destinationId !== "string" || !request.destinationId ||
      typeof request.amount !== "number" || !Number.isFinite(request.amount) || request.amount <= 0 ||
      typeof request.memo !== "string" || request.memo.length > 200) {
    throw new Error("The pending transfer record is invalid. Contact support.");
  }
  return request as InternalTransferRequest;
}

export function savePendingTransfer(storage: Storage, profileId: string, request: InternalTransferRequest): void {
  if (readPendingTransfer(storage, profileId)) throw new Error("Resolve the previous transfer before submitting another.");
  storage.setItem(key(profileId), JSON.stringify(request));
}

export function clearConfirmedTransfer(storage: Storage, profileId: string, requestId: string): void {
  const current = readPendingTransfer(storage, profileId);
  if (current?.requestId === requestId) storage.removeItem(key(profileId));
}
