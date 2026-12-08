import { supabase, isSupabaseConfigured } from "./supabase";

export type AdminTransferInput = { sourceProfile: string; destinationProfile: string; sourceAccount: string; destinationAccount: string; amount: number; memo: string; date: string };
export type AdminTransferRequest = AdminTransferInput & { requestId: string; sourceVersion: number; destinationVersion: number };
const key = "nbc_pending_admin_transfer_v1";

export function readPendingAdminTransfer(storage: Storage): AdminTransferRequest | null {
  const raw = storage.getItem(key);
  if (!raw) return null;
  let r: AdminTransferRequest;
  try { r = JSON.parse(raw); } catch { throw new Error("Pending transfer record is unreadable. Reconcile it before making another transfer."); }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!r || !uuid.test(r.requestId) || !uuid.test(r.sourceProfile) || !uuid.test(r.destinationProfile) ||
      !Number.isSafeInteger(r.sourceVersion) || r.sourceVersion < 1 || !Number.isSafeInteger(r.destinationVersion) || r.destinationVersion < 1 ||
      typeof r.sourceAccount !== 'string' || !r.sourceAccount || typeof r.destinationAccount !== 'string' || !r.destinationAccount ||
      typeof r.amount !== 'number' || !Number.isFinite(r.amount) || r.amount <= 0 || typeof r.memo !== 'string' || r.memo.length > 200 ||
      typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) throw new Error("Pending transfer record is invalid. Reconcile it before making another transfer.");
  return r;
}
export function savePendingAdminTransfer(storage: Storage, request: AdminTransferRequest) {
  if (readPendingAdminTransfer(storage)) throw new Error("Resolve the previous transfer before submitting another.");
  storage.setItem(key, JSON.stringify(request));
  if (readPendingAdminTransfer(storage)?.requestId !== request.requestId) throw new Error("Could not safely save the transfer request.");
}
export function clearPendingAdminTransfer(storage: Storage, requestId: string) {
  if (readPendingAdminTransfer(storage)?.requestId === requestId) storage.removeItem(key);
}
export async function postAdminTransfer(r: AdminTransferRequest): Promise<void> {
  if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("admin_atomic_transfer", {
    p_request_id: r.requestId, p_source_profile: r.sourceProfile, p_destination_profile: r.destinationProfile,
    p_source_version: r.sourceVersion, p_destination_version: r.destinationVersion,
    p_source_account: r.sourceAccount, p_destination_account: r.destinationAccount,
    p_amount: r.amount, p_memo: r.memo, p_date: r.date,
  });
  if (error) throw error;
}
