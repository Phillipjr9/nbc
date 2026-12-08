import { describe, expect, it, vi } from 'vitest';
import { INITIAL_PROFILES } from '../banking/bankingTypes';
import { AdminProfileStore } from '../lib/adminProfileStore';
import { readPendingAdminTransfer } from '../lib/adminTransfer';
import type { AdminTransferRequest } from '../lib/adminTransfer';

const a = '00000000-0000-0000-0000-000000000001', b = '00000000-0000-0000-0000-000000000002';
function storage(): Storage {
  const map = new Map<string,string>();
  return {getItem: k => map.get(k) ?? null, setItem: (k,v) => {map.set(k,v);}, removeItem: k => {map.delete(k);}, clear: () => map.clear(), key: i => [...map.keys()][i] ?? null, get length() {return map.size;}};
}
const input = {sourceProfile:a,destinationProfile:b,sourceAccount:'a',destinationAccount:'b',amount:10,memo:'test',date:'2026-01-01'};
const rows = [a,b].map(id => ({id,version:1,profile:INITIAL_PROFILES.personal}));
function setup() {
  const read = vi.fn().mockResolvedValue(rows);
  const transfer = vi.fn<(r: AdminTransferRequest) => Promise<void>>().mockResolvedValue(undefined);
  const update = vi.fn();
  const changed = vi.fn();
  return { store: new AdminProfileStore({read, transfer, update, create: vi.fn(), remove: vi.fn()},changed), read,transfer,update,changed };
}
describe('admin transfer coordination', () => {
  it('keeps the exact request on an uncertain response, retries and refreshes before clearing', async () => {
    const {store,transfer,read} = setup(); const s = storage(); await store.load();
    transfer.mockRejectedValueOnce(new Error('network'));
    await expect(store.transfer(input,s)).rejects.toThrow('unconfirmed');
    const pending = readPendingAdminTransfer(s)!;
    expect(pending.sourceVersion).toBe(1);
    await expect(store.transfer(input,s)).rejects.toThrow('previous transfer');
    await store.transfer(null,s);
    expect(transfer.mock.calls[1][0]).toEqual(pending);
    expect(read).toHaveBeenCalledTimes(2);
    expect(readPendingAdminTransfer(s)).toBeNull();
  });
  it('retains a committed request when the subsequent refresh fails', async () => {
    const {store,read,transfer} = setup(); const s = storage(); await store.load();
    read.mockRejectedValueOnce(new Error('offline'));
    await expect(store.transfer(input,s)).rejects.toThrow('offline');
    const pending = readPendingAdminTransfer(s)!;
    await store.transfer(null,s);
    expect(transfer.mock.calls[1][0]).toEqual(pending);
    expect(readPendingAdminTransfer(s)).toBeNull();
  });
  it('blocks concurrent edits and clears a confirmed version conflict', async () => {
    const {store,transfer,update} = setup(); const s = storage(); await store.load();
    let reject!: (err: unknown) => void;
    transfer.mockImplementationOnce(() => new Promise((_,r) => {reject = r;}));
    const job = store.transfer(input,s);
    expect(() => store.update(a,p => p)).toThrow('Wait');
    expect(update).not.toHaveBeenCalled();
    reject({code:'40001',message:'Profile changed'});
    await expect(job).rejects.toThrow('Reload');
    expect(readPendingAdminTransfer(s)).toBeNull();
    await expect(store.transfer(input,s)).rejects.toThrow('Reload');
  });
});
