// Deploy with JWT verification enabled. Never log the request body or secrets.
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store' };
Deno.serve(async (req: Request) => {
  const respond = (status: number, message: string) => new Response(JSON.stringify({ message }), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return respond(405, 'Method not allowed');
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const auth = req.headers.get('Authorization');
  if (!url || !anon || !service || !auth?.startsWith('Bearer ')) return respond(401, 'Not authorized');
  try {
    const body = await req.json();
    const { profileId, version, password } = body;
    if (typeof profileId !== 'string' || !/^[0-9a-f-]{36}$/i.test(profileId) || !Number.isSafeInteger(version) || version < 1 || typeof password !== 'string' || password.length < 12 || new TextEncoder().encode(password).length > 72) return respond(400, 'Invalid request');
    // The resolver authenticates the caller as a superadmin and checks the
    // profile version, unique verified matching identity and ownership mapping.
    const resolver = await fetch(`${url}/rest/v1/rpc/admin_resolve_customer_auth`, {method:'POST',headers:{'Content-Type':'application/json',apikey:anon,Authorization:auth},body:JSON.stringify({p_profile_id:profileId,p_expected_version:version})});
    if (!resolver.ok) return respond(403, 'Customer login could not be verified. Reload and check account access.');
    const rows = await resolver.json();
    if (!Array.isArray(rows) || rows.length !== 1 || typeof rows[0].user_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(rows[0].user_id) || typeof rows[0].email !== 'string') return respond(403, 'Customer login could not be verified.');
    const userId = rows[0].user_id;
    const headers = {apikey: service, Authorization:`Bearer ${service}`, 'Content-Type':'application/json'};
    // Verify the Auth record once more immediately before the update.
    const lookup = await fetch(`${url}/auth/v1/admin/users/${userId}`, {headers});
    if (!lookup.ok) return respond(502, 'Customer login could not be verified.');
    const user = await lookup.json();
    if (typeof user.email !== 'string' || user.email.trim().toLowerCase() !== rows[0].email.trim().toLowerCase() || !user.email_confirmed_at) return respond(409, 'Customer login changed; reload and try again.');
    const update = await fetch(`${url}/auth/v1/admin/users/${userId}`, {method:'PUT', headers, body:JSON.stringify({password})});
    if (!update.ok) return respond(502, 'Password update was not confirmed by Auth.');
    return respond(200, 'Password updated.');
  } catch {
    return respond(502, 'Password update was not confirmed.');
  }
});
