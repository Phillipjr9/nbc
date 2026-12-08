// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ClientWorkspace from '../components/admin/ClientWorkspace';
import { INITIAL_PROFILES } from '../banking/bankingTypes';
import type { AdminOps } from '../banking/adminOps';
vi.mock('../components/admin/CustomerSecurity', () => ({ default: ({name}:{name:string}) => <div>Online access for {name}</div> }));
afterEach(cleanup);
describe('customer security access', () => {
  it('makes password and access controls visible directly in the selected client file', () => {
    const profile={...structuredClone(INITIAL_PROFILES.personal),fullName:'Catherine White'};
    const ops:AdminOps={users:[{key:'catherine',builtIn:false,profile}],identity:{name:'Admin',email:'admin@example.test',role:'superadmin'},approvals:[],onUpdateUser:vi.fn(),onCreateUser:vi.fn(),onDeleteCustomUser:vi.fn(),onImpersonateUser:vi.fn(),onRequestApproval:vi.fn(),onDecideApproval:vi.fn(),onRestoreBackup:vi.fn(),onSetIdentity:vi.fn(),notify:vi.fn()};
    render(<ClientWorkspace ops={ops} clientKey="catherine" clientTab="overview" onSelectClient={vi.fn()} onSelectTab={vi.fn()} directoryOpen={false} onDirectoryChange={vi.fn()} onOpenTab={vi.fn()} />);
    fireEvent.click(screen.getByRole('button',{name:'Password & online access'}));
    expect(screen.getByText('Online access for Catherine White')).toBeTruthy();
  });
});
