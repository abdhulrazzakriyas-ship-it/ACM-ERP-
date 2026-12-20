import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.window = globalThis.window || {};
const { MAX_BULK_CHEQUES, createEmptyChequeEntry, validateBulkChequeEntries } = await import('./bulk-cheques.js');

function makeValidEntry(i) {
  const e = createEmptyChequeEntry('Commercial Bank of Ceylon', 'ATASO Owner');
  e.issuer_name = `Shop ${i}`;
  e.cheque_number = String(100000 + i);
  e.amount = String(1000 * i);
  return e;
}

test('validateBulkChequeEntries passes for a single valid cheque', () => {
  const res = validateBulkChequeEntries([makeValidEntry(1)]);
  assert.equal(res.valid, true);
  assert.equal(res.perEntryErrors.size, 0);
});

test('validateBulkChequeEntries passes for a batch of 20 cheques', () => {
  const batch = Array.from({ length: 20 }, (_, i) => makeValidEntry(i + 1));
  const res = validateBulkChequeEntries(batch);
  assert.equal(res.valid, true);
});

test('validateBulkChequeEntries passes for a batch of 40 cheques', () => {
  assert.equal(MAX_BULK_CHEQUES, 40);
  const batch = Array.from({ length: 40 }, (_, i) => makeValidEntry(i + 1));
  const res = validateBulkChequeEntries(batch);
  assert.equal(res.valid, true);
});

test('validateBulkChequeEntries rejects batches exceeding 40 cheques', () => {
  const batch = Array.from({ length: 41 }, (_, i) => makeValidEntry(i + 1));
  const res = validateBulkChequeEntries(batch);
  assert.equal(res.valid, false);
});

test('validateBulkChequeEntries detects incomplete entries and reports per-entry errors', () => {
  const good = makeValidEntry(1);
  const bad = createEmptyChequeEntry('', '');
  const res = validateBulkChequeEntries([good, bad]);
  assert.equal(res.valid, false);
  assert.equal(res.perEntryErrors.has(0), false);
  assert.equal(res.perEntryErrors.has(1), true);
  assert.ok(res.perEntryErrors.get(1).length >= 3);
});

test('validateBulkChequeEntries detects in-batch duplicates', () => {
  const a = makeValidEntry(1);
  const b = makeValidEntry(2);
  b.bank_name = a.bank_name;
  b.cheque_number = a.cheque_number;
  const res = validateBulkChequeEntries([a, b]);
  assert.equal(res.valid, false);
  assert.ok(res.perEntryErrors.get(1).some((m) => m.includes('Duplicate within this batch')));
});

test('validateBulkChequeEntries enforces override reason when database duplicate matches exist', () => {
  const a = makeValidEntry(1);
  a.dupMatches = [{ internal_ref: 'ATASO-CHQ-20261217-0001' }];
  const res1 = validateBulkChequeEntries([a]);
  assert.equal(res1.valid, false);

  a.duplicate_override_reason = 'Re-issued cheque with bank confirmation';
  const res2 = validateBulkChequeEntries([a]);
  assert.equal(res2.valid, true);
});

test('app.js has the 10 main navigation items without Notifications and preserves Handovers shortcut', () => {
  const appJs = fs.readFileSync(new URL('./app.js', import.meta.url), 'utf8');
  for (const label of [
    '1. Dashboard', '2. Cheque Management', '3. Deposit Schedule', '4. Bank Deposits',
    '5. Bank Reconciliation', '6. Returned Cheques', '7. Document Archive', '8. Reports',
    '9. User Management', '10. Settings',
  ]) {
    assert.ok(appJs.includes(label), `Missing nav item ${label}`);
  }
  assert.ok(!appJs.includes("id: 'notifications'"), 'Notifications should be removed from NAV_ITEMS');
  assert.ok(!appJs.includes("id: 'orders'"), 'Orders should be removed from NAV_ITEMS');
  assert.ok(!appJs.includes("id: 'customers'"), 'Customers should be removed from NAV_ITEMS');
  assert.ok(!appJs.includes("id: 'areas-routes'"), 'Areas & Routes should be removed from NAV_ITEMS');
  assert.ok(appJs.includes("route === 'collections'"), 'Handovers shortcut should be preserved');
});
