import { AdminProfileLoadError } from "./adminLoadError";
import type { BankUserProfile } from "../banking/bankingTypes";
import { profileFromRow } from "./profileSync";
import { stableStringify } from "./stableStringify";
import { isSupabaseConfigured, supabase } from "./supabase";

/** Client for the staged profile-access-api.sql migration.
 * A profile and its server version must travel together. Never retry a conflict
 * with a fresh version automatically: doing so could overwrite another edit. */
export type VersionedProfile = { id: string; version: number; profile: BankUserProfile };

type Row = { id?: unknown; access_version?: unknown; email?: unknown } & Record<string, unknown>;

function unpack(value: unknown): VersionedProfile {
  // PostgREST can represent a composite result as a single-row array.
  if (Array.isArray(value)) {
    if (value.length !== 1) throw new Error("Invalid profile response.");
    value = value[0];
  }
  if (!value || typeof value !== "object") throw new Error("Invalid profile response.");
  const row = value as Row;
  const version = typeof row.access_version === "string" ? Number(row.access_version) : row.access_version;
  const profile = profileFromRow(row);
  if (typeof row.id !== "string" || !row.id || typeof version !== "number" ||
      !Number.isSafeInteger(version) || version < 1 || !profile) {
    throw new Error("Invalid profile response.");
  }
  return { id: row.id, version, profile };
}

function payload(profile: BankUserProfile) {
  return {
    email: profile.email,
    full_name: profile.fullName,
    role_label: profile.roleLabel,
    account_kind: profile.accountKind ?? profile.id,
    status: profile.status ?? "active",
    member_since: profile.memberSince,
    branch_name: profile.branchName,
    advisor_name: profile.advisorName,
    profile_data: profile,
  };
}

async function call(name: string, args?: Record<string, unknown>): Promise<unknown> {
  if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.rpc(name, args);
  if (error) {
    if (error.code === "40001") throw new Error("The profile changed elsewhere. Reload before saving.");
    throw error;
  }
  return data;
}

export async function readAdminProfiles(): Promise<VersionedProfile[]> {
  let rows: unknown;
  try {
    if (!isSupabaseConfigured) throw new AdminProfileLoadError("service");
    const result = await supabase.rpc("admin_profiles_read");
    if (result.error) {
      const code = typeof result.error.code === "string" && /^(?:PGRST[0-9]{3}|[0-9]{2}[A-Z0-9]{3})$/.test(result.error.code) ? result.error.code : "";
      const status = Number.isInteger(result.status) && result.status >= 100 && result.status <= 599 ? `HTTP ${result.status}` : "network";
      const reference = code ? `${status} / ${code}` : status;
      if (code === "42501" || code === "PGRST301" || code === "PGRST302" || result.status === 401 || result.status === 403) throw new AdminProfileLoadError("access");
      throw new AdminProfileLoadError("service", reference);
    }
    rows = result.data;
  } catch (error) {
    if (error instanceof AdminProfileLoadError) throw error;
    throw new AdminProfileLoadError("service", "network");
  }
  try {
    if (!Array.isArray(rows)) throw new Error("Invalid profile response.");
    return rows.map(unpack);
  } catch {
    throw new AdminProfileLoadError("response");
  }
}

export async function readOwnProfile(): Promise<VersionedProfile | null> {
  const rows = await call("customer_profile_read");
  if (!Array.isArray(rows) || rows.length > 1) throw new Error("Invalid profile response.");
  return rows.length ? unpack(rows[0]) : null;
}

export type CustomerContactPatch = Partial<Pick<BankUserProfile, "phone" | "address" | "city" | "province" | "postalCode">>;

export async function updateOwnContact(current: VersionedProfile, patch: CustomerContactPatch): Promise<VersionedProfile> {
  const rows = await call("customer_update_contact", { p_expected_version: current.version, p_patch: patch });
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error("Invalid profile response.");
  const updated = unpack(rows[0]);
  if (updated.id !== current.id) throw new Error("The server returned the wrong profile.");
  return updated;
}

export type InternalTransferRequest = {
  requestId: string;
  expectedVersion: number;
  sourceId: string;
  destinationId: string;
  amount: number;
  memo: string;
};

/** Reuse requestId and every other parameter after an uncertain response. */
export async function transferOwnFunds(current: VersionedProfile, request: InternalTransferRequest): Promise<VersionedProfile> {
  const rows = await call("customer_internal_transfer", {
    p_request_id: request.requestId, p_expected_version: request.expectedVersion,
    p_source_id: request.sourceId, p_destination_id: request.destinationId,
    p_amount: request.amount, p_memo: request.memo,
  });
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error("Invalid profile response.");
  const updated = unpack(rows[0]);
  if (updated.id !== current.id) throw new Error("The server returned the wrong profile.");
  return updated;
}

export async function createAdminProfile(profile: BankUserProfile): Promise<VersionedProfile> {
  return unpack(await call("admin_profile_create", { p_profile: payload(profile) }));
}

export async function updateAdminProfile(current: VersionedProfile, next: BankUserProfile): Promise<VersionedProfile> {
  // The UI normalizes old documents for display. Only send fields explicitly
  // changed by the operator; writing normalized defaults for untouched fields
  // could otherwise erase or alter legacy data.
  const oldValues = current.profile as unknown as Record<string, unknown>;
  const newValues = next as unknown as Record<string, unknown>;
  const changes: Record<string, unknown> = {};
  for (const key of Object.keys(newValues)) {
    if (key === "password" || key === "pin") continue;
    if (stableStringify(oldValues[key]) !== stableStringify(newValues[key])) changes[key] = newValues[key] ?? null;
  }
  const oldMetadata = payload(current.profile);
  const newMetadata = payload(next);
  const metadataChanges: Record<string, unknown> = {};
  for (const key of ["email", "full_name", "role_label", "account_kind", "status", "member_since", "branch_name", "advisor_name"] as const) {
    if (oldMetadata[key] !== newMetadata[key]) metadataChanges[key] = newMetadata[key] ?? null;
  }
  return unpack(await call("admin_profile_update", {
    p_id: current.id, p_expected_version: current.version,
    p_profile: { ...metadataChanges, profile_data: changes },
  }));
}

export async function deleteAdminProfile(current: VersionedProfile): Promise<void> {
  await call("admin_profile_delete", { p_id: current.id, p_expected_version: current.version });
}
