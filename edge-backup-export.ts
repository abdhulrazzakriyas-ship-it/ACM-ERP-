// ATASO BOOK INDUSTRIES - Edge Function: backup-export
// Owner-only database & storage manifest export with audit logging.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const BACKUP_TABLES = [
  'company_settings', 'roles', 'permissions', 'role_permissions', 'user_profiles',
  'user_permission_overrides', 'salespeople', 'areas', 'routes', 'route_areas',
  'route_assignment_history', 'customers', 'orders', 'banks', 'company_bank_accounts',
  'cheques', 'cheque_date_history', 'cheque_status_history', 'collection_records',
  'handover_records', 'deposit_batches', 'deposit_transactions', 'bank_reconciliations',
  'returned_cheques', 'replacement_cheques', 'documents', 'audit_logs',
];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization');

    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: callerProfile } = await admin
      .from('user_profiles')
      .select('id, is_active, role_id, roles(is_owner)')
      .eq('id', user.id)
      .maybeSingle();
    const roleObj = callerProfile ? (Array.isArray(callerProfile.roles) ? callerProfile.roles[0] : callerProfile.roles) : null;
    let canBackup = Boolean(callerProfile?.is_active && roleObj?.is_owner);
    if (!canBackup && callerProfile?.is_active) {
      const { data: rp } = await admin
        .from('role_permissions')
        .select('permission_key')
        .eq('role_id', callerProfile.role_id)
        .eq('permission_key', 'backup_restore')
        .maybeSingle();
      canBackup = Boolean(rp);
    }
    if (!canBackup) {
      return new Response(JSON.stringify({ error: 'Forbidden: Owner / backup_restore required' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const exportData: Record<string, unknown[]> = {};
    const counts: Record<string, number> = {};

    for (const table of BACKUP_TABLES) {
      const { data, error } = await admin.from(table).select('*');
      if (error) throw error;
      exportData[table] = data || [];
      counts[table] = (data || []).length;
    }

    const fileName = `ataso-cheque-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    await admin.from('backup_history').insert({
      backup_type: 'full_backup',
      status: 'completed',
      file_name: fileName,
      record_counts: counts,
      initiated_by: user.id,
      completed_at: new Date().toISOString(),
    });

    return new Response(
      JSON.stringify({
        exported_at: new Date().toISOString(),
        company: 'ATASO BOOK INDUSTRIES',
        file_name: fileName,
        record_counts: counts,
        tables: exportData,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (error) {
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
