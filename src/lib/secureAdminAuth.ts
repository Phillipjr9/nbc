import { isSupabaseConfigured, supabase } from "./supabase";

/**
 * Authenticate an administrator through Supabase and ask the database whether
 * this identity is authorized. A successful password alone is not a staff role.
 * This helper is groundwork: the legacy admin UI does not yet use it.
 */
export async function signInSuperAdmin(email: string, password: string): Promise<{ email: string }> {
  if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error || !data.user) throw new Error("Unable to sign in as administrator.");

  try {
    // The RPC checks auth.uid() against the server-controlled super-admin list.
    const result = await supabase.rpc("is_superadmin");
    if (result.error || result.data !== true) throw new Error("Not authorized");
  } catch {
    await supabase.auth.signOut();
    throw new Error("This account is not authorized as a super administrator.");
  }

  return { email: data.user.email ?? "" };
}
