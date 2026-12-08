// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CustomerSecurity from '../components/admin/CustomerSecurity';
import { readCustomerSecurity, setCustomerPassword, setCustomerRestriction } from '../lib/adminCustomerSecurity';
vi.mock('../lib/adminCustomerSecurity', () => ({readCustomerSecurity:vi.fn(),setCustomerPassword:vi.fn(),setCustomerRestriction:vi.fn()}));
afterEach(() => {cleanup(); vi.resetAllMocks();});
describe('customer security controls', () => {
  it('waits for Auth confirmation and does not save the password in a profile', async () => {
    vi.mocked(readCustomerSecurity).mockResolvedValue({restricted:false,access_version:3,has_auth:true,has_email_identity:false});
    vi.mocked(setCustomerPassword).mockResolvedValue();
    vi.spyOn(window,'confirm').mockReturnValue(true);
    render(<CustomerSecurity profileId="client" name="Client" reload={vi.fn()}/>);
    expect(await screen.findByText(/no email identity record/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('New password'),{target:{value:'example-long-password'}});
    fireEvent.change(screen.getByLabelText('Confirm new password'),{target:{value:'example-long-password'}});
    fireEvent.click(screen.getByRole('button',{name:'Set login password'}));
    await waitFor(() => expect(setCustomerPassword).toHaveBeenCalledWith('client',3,'example-long-password'));
    expect(await screen.findByText('Password updated in Supabase Auth.')).toBeTruthy();
    expect((screen.getByLabelText('New password') as HTMLInputElement).value).toBe('');
  });
  it('applies restrictions using the version and refreshes confirmed state', async () => {
    vi.mocked(readCustomerSecurity).mockResolvedValueOnce({restricted:false,access_version:3,has_auth:true,has_email_identity:true}).mockResolvedValueOnce({restricted:true,access_version:4,has_auth:true,has_email_identity:true});
    vi.mocked(setCustomerRestriction).mockResolvedValue(); vi.spyOn(window,'confirm').mockReturnValue(true);
    const reload=vi.fn(); render(<CustomerSecurity profileId="client" name="Client" reload={reload}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Restrict online access'}));
    await waitFor(() => expect(setCustomerRestriction).toHaveBeenCalledWith('client',3,true));
    expect(await screen.findByRole('button',{name:'Restore online access'})).toBeTruthy();
    expect(reload).toHaveBeenCalled();
  });
});
