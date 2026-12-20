// ATASO BOOK INDUSTRIES - User Management, Roles, Permissions, Devices & Activity
import { appState, invokeEdgeFunction, supabase } from './supabase-client.js';
import { escapeHtml, formatDateTimeColombo } from './format.js';
import { closeModal, openModal, renderBadge, showToast } from './ui.js';

export async function renderUsers(container) {
  container.innerHTML = `<div class="card">Loading user management...</div>`;
  const [{ data: users }, { data: roles }, { data: perms }, { data: devices }, { data: logs }] = await Promise.all([
    supabase.from('user_profiles').select('*, roles(name)').order('created_at'),
    supabase.from('roles').select('*').order('name'),
    supabase.from('permissions').select('*').order('category, label'),
    supabase.from('device_registrations').select('*, user_profiles(username, full_name)').order('last_seen_at', { ascending: false }),
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(30),
  ]);

  container.innerHTML = `
    <div class="toolbar">
      <button class="btn btn-primary" id="btn-create-user">+ Create User Account</button>
      ${appState.isOwner ? `<button class="btn" id="btn-create-role">+ Create Custom Role</button>` : ''}
    </div>

    <div class="card">
      <h3 class="card-title" style="margin-bottom:10px;">User Accounts</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Username</th><th>Full Name</th><th>Email</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${(users || []).map((u) => `
              <tr>
                <td class="font-mono">${escapeHtml(u.username)}</td>
                <td><strong>${escapeHtml(u.full_name)}</strong></td>
                <td>${escapeHtml(u.email || '-')}</td>
                <td>${escapeHtml(u.roles?.name || '-')}</td>
                <td>${renderBadge(u.is_active ? 'active' : 'inactive')}</td>
                <td>
                  <button class="btn btn-sm" data-reset-pw="${u.id}">Reset Password</button>
                  <button class="btn btn-sm ${u.is_active ? 'btn-danger' : 'btn-success'}" data-toggle="${u.id}" data-next="${!u.is_active}">${u.is_active ? 'Deactivate' : 'Reactivate'}</button>
                  ${appState.isOwner ? `<button class="btn btn-sm" data-perms="${u.id}">Permissions</button>` : ''}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h3 class="card-title" style="margin-bottom:10px;">Registered Devices</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>User</th><th>Device</th><th>Platform</th><th>Standalone PWA</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${(devices || []).map((d) => `
              <tr>
                <td>${escapeHtml(d.user_profiles?.full_name || '-')}</td>
                <td>${escapeHtml(d.device_name)}</td>
                <td>${escapeHtml(d.platform || '-')}</td>
                <td>${d.is_standalone_pwa ? 'Yes' : 'No'}</td>
                <td>${renderBadge(d.is_active ? 'active' : 'inactive')}</td>
                <td>${d.is_active ? `<button class="btn btn-sm btn-danger" data-revoke-dev="${d.id}">Revoke</button>` : '-'}</td>
              </tr>
            `).join('') || '<tr><td colspan="6" class="text-muted">No devices</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h3 class="card-title" style="margin-bottom:10px;">Recent User Activity & Audit Log</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Reference</th><th>Notes</th></tr></thead>
          <tbody>
            ${(logs || []).map((l) => `<tr><td>${escapeHtml(formatDateTimeColombo(l.created_at))}</td><td>${escapeHtml(l.username || 'system')}</td><td>${renderBadge(l.action)}</td><td class="font-mono">${escapeHtml(l.record_reference || '-')}</td><td>${escapeHtml(l.notes || '-')}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelector('#btn-create-user').onclick = () => openCreateUserModal(roles || [], () => renderUsers(container));
  const roleBtn = container.querySelector('#btn-create-role');
  if (roleBtn) roleBtn.onclick = () => openCreateRoleModal(perms || [], () => renderUsers(container));

  container.querySelectorAll('[data-reset-pw]').forEach((b) => {
    b.onclick = async () => {
      const pw = prompt('Enter new temporary password (min 8 chars):');
      if (!pw || pw.length < 8) return showToast('Password must be at least 8 characters.', 'warning');
      try {
        await invokeEdgeFunction('edge-admin-users', { action: 'reset_password', target_user_id: b.dataset.resetPw, new_password: pw });
        showToast('Password updated.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });

  container.querySelectorAll('[data-toggle]').forEach((b) => {
    b.onclick = async () => {
      try {
        await invokeEdgeFunction('edge-admin-users', { action: 'toggle_active', target_user_id: b.dataset.toggle, is_active: b.dataset.next === 'true' });
        showToast('Account status updated.', 'success');
        renderUsers(container);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });

  container.querySelectorAll('[data-revoke-dev]').forEach((b) => {
    b.onclick = async () => {
      try {
        await invokeEdgeFunction('edge-admin-users', { action: 'revoke_device', device_id: b.dataset.revokeDev });
        showToast('Device notification subscription revoked.', 'success');
        renderUsers(container);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });

  container.querySelectorAll('[data-perms]').forEach((b) => {
    b.onclick = () => openUserPermOverridesModal(b.dataset.perms, perms || []);
  });
}

function openCreateUserModal(roles, onSaved) {
  openModal({
    title: 'Create User Account',
    bodyHtml: `
      <div class="form-grid">
        <div class="form-group"><label class="form-label">Username *</label><input class="input" id="cu-user" /></div>
        <div class="form-group"><label class="form-label">Full Name *</label><input class="input" id="cu-name" /></div>
        <div class="form-group"><label class="form-label">Email *</label><input type="email" class="input" id="cu-email" /></div>
        <div class="form-group"><label class="form-label">Phone</label><input class="input" id="cu-phone" /></div>
        <div class="form-group"><label class="form-label">Initial Password *</label><input type="password" class="input" id="cu-pw" /></div>
        <div class="form-group"><label class="form-label">Role *</label><select id="cu-role">${roles.map((r) => `<option value="${r.id}">${escapeHtml(r.name)}</option>`).join('')}</select></div>
        <div class="form-group">
          <label class="form-label">Salesperson Slot (Optional)</label>
          <select id="cu-slot"><option value="">None</option><option value="salesperson_1">Salesperson 1</option><option value="salesperson_2">Salesperson 2</option></select>
        </div>
      </div>
    `,
    footerHtml: `<button class="btn" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-primary" id="cu-save">Create User</button>`,
    onMount: () => {
      document.getElementById('cu-save').onclick = async () => {
        try {
          const username = document.getElementById('cu-user').value.trim();
          const full_name = document.getElementById('cu-name').value.trim();
          const email = document.getElementById('cu-email').value.trim();
          const password = document.getElementById('cu-pw').value;
          const role_id = document.getElementById('cu-role').value;
          if (!username || !full_name || !email || !password || !role_id) {
            throw new Error('Please fill in Username, Full Name, Email, Password, and Role.');
          }
          if (password.length < 6) {
            throw new Error('Password must be at least 6 characters.');
          }
          await invokeEdgeFunction('edge-admin-users', {
            action: 'create_user',
            username,
            full_name,
            email,
            phone: document.getElementById('cu-phone').value.trim(),
            password,
            role_id,
            salesperson_slot: document.getElementById('cu-slot').value || null,
          });
          closeModal();
          showToast('User account created.', 'success');
          onSaved();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    },
  });
}

function openCreateRoleModal(perms, onSaved) {
  openModal({
    title: 'Create Custom Role',
    bodyHtml: `
      <div class="form-group"><label class="form-label">Role Name *</label><input class="input" id="cr-name" /></div>
      <div class="form-group"><label class="form-label">Description</label><input class="input" id="cr-desc" /></div>
      <div class="form-group"><label><input type="checkbox" id="cr-sp-rest" /> Restrict to own salesperson records</label></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:6px;max-height:220px;overflow-y:auto;">
        ${perms.map((p) => `<label style="font-size:12px;"><input type="checkbox" class="cr-perm" value="${p.key}" /> ${escapeHtml(p.label)}</label>`).join('')}
      </div>
    `,
    footerHtml: `<button class="btn" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-primary" id="cr-save">Create Role</button>`,
    onMount: () => {
      document.getElementById('cr-save').onclick = async () => {
        try {
          const name = document.getElementById('cr-name').value.trim();
          if (!name) throw new Error('Role name is required.');
          const { data: role, error } = await supabase.from('roles').insert({
            name,
            description: document.getElementById('cr-desc').value.trim(),
            is_salesperson_restricted: document.getElementById('cr-sp-rest').checked,
          }).select().single();
          if (error) throw error;
          const selected = Array.from(document.querySelectorAll('.cr-perm:checked')).map((c) => ({ role_id: role.id, permission_key: c.value }));
          if (selected.length) await supabase.from('role_permissions').insert(selected);
          closeModal();
          showToast('Role created.', 'success');
          onSaved();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    },
  });
}

async function openUserPermOverridesModal(userId, perms) {
  const { data: overrides } = await supabase.from('user_permission_overrides').select('*').eq('user_id', userId);
  const ovMap = new Map((overrides || []).map((o) => [o.permission_key, o.granted]));
  openModal({
    title: 'Individual Permission Overrides',
    bodyHtml: `
      <p class="text-muted">Grant or revoke specific permissions for this user (overrides their role).</p>
      <div style="max-height:320px;overflow-y:auto;">
        ${perms.map((p) => {
          const val = ovMap.has(p.key) ? String(ovMap.get(p.key)) : 'default';
          return `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid var(--border-color);">
              <span style="font-size:13px;">${escapeHtml(p.label)}</span>
              <select class="up-ov" data-key="${p.key}" style="max-width:130px;">
                <option value="default" ${val === 'default' ? 'selected' : ''}>Role Default</option>
                <option value="true" ${val === 'true' ? 'selected' : ''}>Force Grant</option>
                <option value="false" ${val === 'false' ? 'selected' : ''}>Force Deny</option>
              </select>
            </div>
          `;
        }).join('')}
      </div>
    `,
    footerHtml: `<button class="btn" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-primary" id="up-save">Save Overrides</button>`,
    onMount: () => {
      document.getElementById('up-save').onclick = async () => {
        await supabase.from('user_permission_overrides').delete().eq('user_id', userId);
        const rows = [];
        document.querySelectorAll('.up-ov').forEach((sel) => {
          if (sel.value !== 'default') {
            rows.push({ user_id: userId, permission_key: sel.dataset.key, granted: sel.value === 'true', updated_by: appState.user.id });
          }
        });
        if (rows.length) await supabase.from('user_permission_overrides').insert(rows);
        closeModal();
        showToast('User permissions updated.', 'success');
      };
    },
  });
}
