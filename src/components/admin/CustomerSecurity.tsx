import { useEffect, useState } from 'react';
import { readCustomerSecurity, setCustomerPassword, setCustomerRestriction, type CustomerSecurity as Security } from '../../lib/adminCustomerSecurity';
import { inputCls } from './AdminClients';

export default function CustomerSecurity({profileId, name, reload}: {profileId:string; name:string; reload:()=>void}) {
  const [info,setInfo] = useState<Security | null>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [password,setPassword] = useState('');
  const [confirm,setConfirm] = useState('');
  async function refresh() { const state = await readCustomerSecurity(profileId); setInfo(state); return state; }
  useEffect(() => { let active=true; setInfo(null); setMessage(''); setPassword(''); setConfirm('');
    void readCustomerSecurity(profileId).then(r => {if(active) setInfo(r);}).catch(() => {if(active) setMessage('Unable to load security settings.');});
    return () => {active=false;};
  }, [profileId]);
  const changeAccess = async () => {
    if (!info || busy || !window.confirm(`${info.restricted ? 'Restore' : 'Restrict'} online access for ${name}?`)) return;
    setBusy(true); setMessage('Saving…');
    try { await setCustomerRestriction(profileId,info.access_version,!info.restricted); await refresh(); reload(); setMessage('Access setting saved.'); }
    catch { setMessage('Access change was not confirmed. Reload the directory and check the setting.'); }
    finally { setBusy(false); }
  };
  const changePassword = async (e:React.FormEvent) => {
    e.preventDefault(); if (!info || busy) return;
    if (password.length < 12 || new TextEncoder().encode(password).length > 72 || password !== confirm) {setMessage('Passwords must match and contain at least 12 characters (maximum 72 UTF-8 bytes).'); return;}
    if (!window.confirm(`Set a new login password for ${name}?`)) return;
    setBusy(true); setMessage('Saving…');
    try { await setCustomerPassword(profileId,info.access_version,password); setPassword(''); setConfirm(''); setMessage('Password updated in Supabase Auth.'); }
    catch { setPassword(''); setConfirm(''); setMessage('Password change was not confirmed. Verify the login and reload before trying again.'); }
    finally { setBusy(false); }
  };
  return <section className="rounded-[6px] border border-[#e5e2da] bg-white p-5 space-y-3" aria-label="Customer online access">
    <h3 className="font-bold text-nbc-navy">Online access — {name}</h3>
    {info && <><p className="text-sm">Access: {info.restricted ? 'Restricted' : 'Allowed'}. Restriction blocks profile access and customer transactions, including existing sessions; it does not erase the profile.</p>
      <button type="button" disabled={busy} onClick={() => void changeAccess()} className="nbc-btn nbc-btn-primary py-2 text-sm">{info.restricted ? 'Restore online access' : 'Restrict online access'}</button>
      <form onSubmit={changePassword} className="space-y-2"><p className="text-sm">Set the password for the existing verified login. Existing sessions are not automatically signed out.</p>
        {!info.has_auth && <p className="text-sm text-red-700">No unique verified login is available for this profile.</p>}
        {info.has_auth && !info.has_email_identity && <p className="text-sm text-amber-700">This login has no email identity record. A password change may not restore sign-in; identity repair may still be needed.</p>}
        <label className="block text-sm">New password<input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} className={inputCls}/></label>
        <label className="block text-sm">Confirm new password<input type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)} className={inputCls}/></label>
        <button type="submit" disabled={busy || !info.has_auth} className="nbc-btn nbc-btn-primary py-2 text-sm">Set login password</button>
      </form></>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
