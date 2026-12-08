import { supabase } from './supabase';
export type CustomerSecurity = { restricted: boolean; access_version: number; has_auth: boolean; has_email_identity: boolean };
export async function readCustomerSecurity(profileId: string): Promise<CustomerSecurity> {
  const {data,error} = await supabase.rpc('admin_customer_security',{p_profile_id:profileId});
  if (error || !Array.isArray(data) || data.length !== 1) throw new Error('Unable to load customer security settings.');
  const row = data[0]; const version = Number(row.access_version);
  if (typeof row.restricted !== 'boolean' || !Number.isSafeInteger(version) || typeof row.has_auth !== 'boolean' || typeof row.has_email_identity !== 'boolean') throw new Error('Invalid security response.');
  return {...row,access_version:version};
}
export async function setCustomerRestriction(profileId: string, version: number, restricted: boolean): Promise<void> {
  const {error} = await supabase.rpc('admin_set_customer_access',{p_profile_id:profileId,p_expected_version:version,p_restricted:restricted});
  if (error) throw new Error('Access change was not confirmed. Reload security settings before trying again.');
}
export async function setCustomerPassword(profileId: string, version: number, password: string): Promise<void> {
  const {error} = await supabase.functions.invoke('admin-customer-password',{body:{profileId,version,password}});
  if (error) throw new Error('Password change was not confirmed. Verify the customer login and reload before trying again.');
}
