import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = import.meta.dirname;

test('All required SQL migrations and seed files exist', () => {
  const required = [
    '001_schema.sql',
    '002_rls_and_auth.sql',
    '003_functions_triggers.sql',
    '004_storage.sql',
    '006_realtime_and_concurrency.sql',
    '007_cheque_delete_policy.sql',
    'seed.sql',
  ];
  for (const rel of required) {
    assert.ok(fs.existsSync(path.join(root, rel)), `Missing ${rel}`);
  }
});

test('RLS is enabled on all core tables and cheques has no DELETE policy', () => {
  const rlsSql = fs.readFileSync(path.join(root, '002_rls_and_auth.sql'), 'utf8');
  const coreTables = [
    'company_settings', 'roles', 'user_profiles', 'customers', 'orders',
    'cheques', 'cheque_date_history', 'handover_records', 'deposit_batches',
    'bank_reconciliations', 'returned_cheques', 'documents', 'audit_logs', 'backup_history',
  ];
  for (const tbl of coreTables) {
    assert.ok(rlsSql.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY;`), `RLS missing for ${tbl}`);
  }
  assert.ok(!/CREATE POLICY[^\n]*ON public\.cheques[^\n]*FOR DELETE/i.test(rlsSql), 'Cheques must not have a DELETE policy');
});

test('Frontend files contain zero private keys or service_role secrets', () => {
  const filesToCheck = ['index.html', 'config.js', 'config.example.js', 'sw.js', 'app.js', 'supabase-client.js'];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(!content.includes('SUPABASE_SERVICE_ROLE_KEY'), `Secret reference found in ${rel}`);
    assert.ok(!content.includes('VAPID_PRIVATE_KEY'), `VAPID private key reference found in ${rel}`);
  }
});

test('Core Edge Functions exist', () => {
  for (const fn of ['admin-users', 'backup-export']) {
    assert.ok(fs.existsSync(path.join(root, `edge-${fn}.ts`)), `Missing Edge Function ${fn}`);
  }
});
