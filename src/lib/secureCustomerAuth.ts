import { isSupabaseConfigured, supabase } from "./supabase";
import { readOwnProfile, type VersionedProfile } from "./authorizedProfileApi";

/** Authenticate before reading any customer data. The database claims a
 * profile only for the verified email associated with the current Auth ID.
 * No browser-stored password, PIN, role, or caller-supplied owner ID is trusted.
 */
export async function activateCustomer(email: string, password: string, redirectTo: string): Promise<void> {
  if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.auth.signUp({ email: email.trim().toLowerCase(), password, options: { emailRedirectTo: redirectTo } });
  if (error) throw new Error("Unable to send a confirmation email. Please try again later.");
  // A session here indicates that email verification is disabled. Never use
  // this account to claim an existing profile in that configuration.
  if (data.session) {
    await supabase.auth.signOut();
    throw new Error("Email verification is not configured. Please contact support.");
  }
}

export async function signInCustomer(email: string, password: string): Promise<VersionedProfile> {
  if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error || !data.user) throw new Error("Unable to sign in. Check your email and password.");
  try {
    const claim = await supabase.rpc("customer_claim_profile");
    if (claim.error || claim.data !== true) throw new Error("No verified profile is linked to this account.");
    const profile = await readOwnProfile();
    if (!profile) throw new Error("No verified profile is linked to this account.");
    return profile;
  } catch (err) {
    await supabase.auth.signOut();
    throw err;
  }
}

/** Route a password-authenticated session by a server-authorized role, never by
 * email or browser state. Admins do not need a customer profile. */
export async function signInPortal(email: string, password: string): Promise<
  { kind: "admin"; email: string } | { kind: "customer"; profile: VersionedProfile }
> {
  if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error || !data.user) throw new Error("Unable to sign in. Check your email and password.");
  try {
    const role = await supabase.rpc("is_superadmin");
    if (role.error || typeof role.data !== "boolean") throw new Error("Unable to verify account access. Please try again.");
    if (role.data) {
      if (!data.user.email) throw new Error("Unable to verify account access. Please try again.");
      return { kind: "admin", email: data.user.email };
    }
    const claim = await supabase.rpc("customer_claim_profile");
    if (claim.error || claim.data !== true) throw new Error("No verified profile is linked to this account.");
    const profile = await readOwnProfile();
    if (!profile) throw new Error("No verified profile is linked to this account.");
    return { kind: "customer", profile };
  } catch (err) {
    await supabase.auth.signOut();
    throw err;
  }
}
