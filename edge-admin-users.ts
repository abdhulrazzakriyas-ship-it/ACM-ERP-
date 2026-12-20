// ATASO BOOK INDUSTRIES - Edge Function: edge-admin-users
// Owner / User-Management privileged operations (create user, reset password,
// deactivate/reactivate, revoke device push subscriptions).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization');

    if (!authHeader) {
      return jsonRes({ error: 'Missing Authorization header' }, 401);
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    const { data: { user }, error: authErr } = await admin.auth.getUser(jwt);
    if (authErr || !user) {
      return jsonRes({ error: 'Unauthorized: invalid or expired session' }, 401);
    }

    // Server-side permission check (Owner or user_management permission)
    const { data: callerProfile } = await admin
      .from('user_profiles')
      .select('id, is_active, role_id, roles(is_owner)')
      .eq('id', user.id)
      .maybeSingle();

    if (!callerProfile || !callerProfile.is_active) {
      return jsonRes({ error: 'Forbidden: inactive user account' }, 403);
    }

    const roleObj = Array.isArray(callerProfile.roles) ? callerProfile.roles[0] : callerProfile.roles;
    let canManage = Boolean(roleObj?.is_owner);

    if (!canManage) {
      const { data: ov } = await admin
        .from('user_permission_overrides')
        .select('granted')
        .eq('user_id', user.id)
        .eq('permission_key', 'user_management')
        .maybeSingle();

      if (ov) {
        canManage = Boolean(ov.granted);
      } else {
        const { data: rp } = await admin
          .from('role_permissions')
          .select('permission_key')
          .eq('role_id', callerProfile.role_id)
          .eq('permission_key', 'user_management')
          .maybeSingle();
        canManage = Boolean(rp);
      }
    }

    if (!canManage) {
      return jsonRes({ error: 'Forbidden: requires user_management permission' }, 403);
    }

    const payload = await req.json();
    const { action } = payload;

    if (action === 'create_user') {
      const { email, password, username, full_name, phone, role_id, salesperson_slot } = payload;
      if (!email || !password || !username || !full_name || !role_id) {
        return jsonRes({ error: 'Username, Full Name, Email, Password, and Role are required.' }, 400);
      }
      if (String(password).length < 6) {
        return jsonRes({ error: 'Password must be at least 6 characters.' }, 400);
      }

      const { data: createdAuth, error: createErr } = await admin.auth.admin.createUser({
        email: String(email).trim(),
        password: String(password),
        email_confirm: true,
      });
      if (createErr) return jsonRes({ error: createErr.message }, 400);

      const { error: profErr } = await admin.from('user_profiles').insert({
        id: createdAuth.user.id,
        username: String(username).trim(),
        full_name: String(full_name).trim(),
        email: String(email).trim(),
        phone: phone ? String(phone).trim() : null,
        role_id,
        salesperson_slot: salesperson_slot || null,
        is_active: true,
        created_by: user.id,
      });

      if (profErr) {
        // Roll back orphaned auth user if profile insert fails (e.g., duplicate username)
        await admin.auth.admin.deleteUser(createdAuth.user.id);
        return jsonRes({ error: profErr.message }, 400);
      }

      if (salesperson_slot) {
        await admin
          .from('salespeople')
          .update({ user_id: createdAuth.user.id, name: String(full_name).trim(), phone: phone || null })
          .eq('slot_key', salesperson_slot);
      }

      await admin.from('user_notification_preferences').upsert({ user_id: createdAuth.user.id });

      await admin.from('audit_logs').insert({
        user_id: user.id,
        action: 'user_created',
        entity_type: 'user_profiles',
        entity_id: createdAuth.user.id,
        record_reference: String(username).trim(),
        new_value: { username, full_name, role_id, salesperson_slot },
      });

      return jsonRes({ success: true, user_id: createdAuth.user.id });
    }

    if (action === 'reset_password') {
      const { target_user_id, new_password } = payload;
      if (!target_user_id || !new_password || String(new_password).length < 6) {
        return jsonRes({ error: 'Valid target_user_id and password (min 6 chars) required.' }, 400);
      }
      const { error } = await admin.auth.admin.updateUserById(target_user_id, { password: new_password });
      if (error) return jsonRes({ error: error.message }, 400);

      await admin.from('audit_logs').insert({
        user_id: user.id,
        action: 'user_password_reset',
        entity_type: 'user_profiles',
        entity_id: target_user_id,
      });

      return jsonRes({ success: true });
    }

    if (action === 'toggle_active') {
      const { target_user_id, is_active } = payload;
      const { error } = await admin
        .from('user_profiles')
        .update({ is_active: Boolean(is_active), updated_at: new Date().toISOString() })
        .eq('id', target_user_id);
      if (error) return jsonRes({ error: error.message }, 400);

      if (!is_active) {
        await admin.from('push_subscriptions').update({ is_active: false }).eq('user_id', target_user_id);
      }

      await admin.from('audit_logs').insert({
        user_id: user.id,
        action: is_active ? 'user_reactivated' : 'user_deactivated',
        entity_type: 'user_profiles',
        entity_id: target_user_id,
      });

      return jsonRes({ success: true });
    }

    if (action === 'revoke_device') {
      const { device_id } = payload;
      await admin.from('push_subscriptions').update({ is_active: false }).eq('device_id', device_id);
      await admin.from('device_registrations').update({ is_active: false }).eq('id', device_id);
      return jsonRes({ success: true });
    }

    return jsonRes({ error: `Unknown action: ${action}` }, 400);
  } catch (error) {
    return jsonRes({ error: (error as Error).message }, 500);
  }
});
