import { supabase } from "./supabase";

export type DirectoryEntry = {
  email: string;
  full_name: string | null;
  account_kind: string | null;
  status: string | null;
};

export async function fetchAdminDirectory(): Promise<DirectoryEntry[]> {
  const { data, error } = await supabase.rpc("admin_profile_directory");
  if (error || !Array.isArray(data)) throw new Error("Unable to load the admin directory.");
  return data as DirectoryEntry[];
}
