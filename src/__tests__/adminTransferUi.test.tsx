// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AdminAccounts from '../components/admin/AdminAccounts';
import { INITIAL_PROFILES } from '../banking/bankingTypes';
import type { AdminOps } from '../banking/adminOps';

afterEach(() => { cleanup(); localStorage.clear(); });
describe('admin transfer form', () => {
  it('submits one secure operation and never performs separate profile saves', async () => {
    const profile = structuredClone(INITIAL_PROFILES.personal);
    profile.accounts = [{...profile.accounts[0], id:'a', category:'chequing',currency:'CAD',balance:1000}];
    const other = structuredClone(profile); other.accounts[0].id = 'b';
    const transfer = vi.fn().mockResolvedValue(undefined), update = vi.fn();
    const ops: AdminOps = {users:[{key:'one',builtIn:false,profile},{key:'two',builtIn:false,profile:other}],identity:{name:'Admin',email:'test@example.test',role:'superadmin'},approvals:[],onTransfer:transfer,onUpdateUser:update,onCreateUser:vi.fn(),onDeleteCustomUser:vi.fn(),onImpersonateUser:vi.fn(),onRequestApproval:vi.fn(),onDecideApproval:vi.fn(),onRestoreBackup:vi.fn(),onSetIdentity:vi.fn(),notify:vi.fn()};
    render(<AdminAccounts ops={ops} selectedKey="one" onSelectKey={vi.fn()} onOpenTab={vi.fn()} />);
    fireEvent.click(screen.getByRole('button',{name:/post transfer/i}));
    await waitFor(() => expect(transfer).toHaveBeenCalledWith(expect.objectContaining({sourceProfile:'one',destinationProfile:'two',sourceAccount:'a',destinationAccount:'b',amount:500})));
    expect(update).not.toHaveBeenCalled();
    expect(await screen.findByText('Transfer posted and balances refreshed.')).toBeTruthy();
  });
});
