// ATASO BOOK INDUSTRIES - Settings (Company Info, Salespeople, Banks/Accounts, Backup & Restore)
import { appState, hasPerm, invokeEdgeFunction, supabase } from './supabase-client.js';
import { escapeHtml, formatDateTimeColombo } from './format.js';
import { renderBadge, showToast } from './ui.js';

export async function renderSettings(container) {
  container.innerHTML = `<div class="card">Loading settings...</div>`;
  const [{ data: cs }, { data: banks }, { data: accounts }, { data: backups }] = await Promise.all([
    supabase.from('company_settings').select('*').limit(1).single(),
    supabase.from('banks').select('*').order('name'),
    supabase.from('company_bank_accounts').select('*').order('bank_name'),
    supabase.from('backup_history').select('*').order('created_at', { ascending: false }).limit(15),
  ]);

  container.innerHTML = `
    <div class="card">
      <h3 class="card-title" style="margin-bottom:10px;">Company Information & Salesperson Names</h3>
      <div class="form-grid">
        <div class="form-group"><label class="form-label">Company Name</label><input class="input" id="st-name" value="${escapeHtml(cs?.company_name || '')}" /></div>
        <div class="form-group"><label class="form-label">Email</label><input class="input" id="st-email" value="${escapeHtml(cs?.email || '')}" /></div>
        <div class="form-group" style="grid-column:1/-1;"><label class="form-label">Address</label><input class="input" id="st-addr" value="${escapeHtml(cs?.address || '')}" /></div>
        <div class="form-group" style="grid-column:1/-1;"><label class="form-label">Telephones (comma-separated)</label><input class="input" id="st-tel" value="${escapeHtml((cs?.telephones || []).join(', '))}" /></div>
        <div class="form-group"><label class="form-label">Salesperson 1 Display Name</label><input class="input" id="st-sp1" value="${escapeHtml(cs?.salesperson_1_label || 'Salesperson 1')}" /></div>
        <div class="form-group"><label class="form-label">Salesperson 2 Display Name</label><input class="input" id="st-sp2" value="${escapeHtml(cs?.salesperson_2_label || 'Salesperson 2')}" /></div>
      </div>
      ${hasPerm('system_settings') ? `<button class="btn btn-primary" id="st-save-company">Save Company Settings</button>` : ''}
    </div>

    <div class="card">
      <h3 class="card-title" style="margin-bottom:10px;">Company Bank Accounts</h3>
      ${hasPerm('system_settings') || hasPerm('bank_deposits') ? `
        <div class="form-grid" style="margin-bottom:10px;">
          <select id="ba-bank">${(banks || []).map((b) => `<option value="${b.id}" data-name="${escapeHtml(b.name)}">${escapeHtml(b.name)}</option>`).join('')}</select>
          <input class="input" id="ba-branch" placeholder="Branch Name" />
          <input class="input" id="ba-accname" placeholder="Account Name" value="ATASO BOOK INDUSTRIES" />
          <input class="input" id="ba-accnum" placeholder="Account Number" />
          <button class="btn btn-primary" id="ba-add">+ Add Account</button>
        </div>
      ` : ''}
      <div class="table-wrap">
        <table>
          <thead><tr><th>Bank</th><th>Branch</th><th>Account Name</th><th>Account Number</th><th>Status</th></tr></thead>
          <tbody>
            ${(accounts || []).map((a) => `<tr><td>${escapeHtml(a.bank_name)}</td><td>${escapeHtml(a.branch_name)}</td><td>${escapeHtml(a.account_name)}</td><td class="font-mono">${escapeHtml(a.account_number)}</td><td>${renderBadge(a.is_active ? 'active' : 'inactive')}</td></tr>`).join('') || '<tr><td colspan="5" class="text-muted">No company bank accounts added yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    ${hasPerm('backup_restore') || appState.isOwner ? `
      <div class="card">
        <h3 class="card-title" style="margin-bottom:8px;">Backup & Recovery (Owner Only)</h3>
        <p class="text-muted" style="font-size:13px;">Export a complete JSON snapshot of all database tables and document metadata. See <code>docs/BACKUP_AND_RESTORE.md</code> for Supabase PITR & Storage bucket backup instructions.</p>
        <button class="btn btn-primary" id="btn-run-backup">Download Full Database Backup (JSON)</button>
        <div class="table-wrap" style="margin-top:12px;">
          <table>
            <thead><tr><th>Type</th><th>File</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>
              ${(backups || []).map((b) => `<tr><td>${escapeHtml(b.backup_type)}</td><td class="font-mono">${escapeHtml(b.file_name || '-')}</td><td>${renderBadge(b.status)}</td><td>${escapeHtml(formatDateTimeColombo(b.created_at))}</td></tr>`).join('') || '<tr><td colspan="4" class="text-muted">No backups recorded yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    ` : ''}
  `;

  const saveBtn = container.querySelector('#st-save-company');
  if (saveBtn) {
    saveBtn.onclick = async () => {
      const sp1 = container.querySelector('#st-sp1').value.trim();
      const sp2 = container.querySelector('#st-sp2').value.trim();
      const { error } = await supabase.from('company_settings').update({
        company_name: container.querySelector('#st-name').value.trim(),
        email: container.querySelector('#st-email').value.trim(),
        address: container.querySelector('#st-addr').value.trim(),
        telephones: container.querySelector('#st-tel').value.split(',').map((s) => s.trim()).filter(Boolean),
        salesperson_1_label: sp1,
        salesperson_2_label: sp2,
        updated_at: new Date().toISOString(),
        updated_by: appState.user.id,
      }).eq('id', cs.id);
      if (error) return showToast(error.message, 'error');
      await supabase.from('salespeople').update({ name: sp1 }).eq('slot_key', 'salesperson_1');
      await supabase.from('salespeople').update({ name: sp2 }).eq('slot_key', 'salesperson_2');
      appState.companySettings.salesperson_1_label = sp1;
      appState.companySettings.salesperson_2_label = sp2;
      showToast('Company settings saved.', 'success');
    };
  }

  const addAccBtn = container.querySelector('#ba-add');
  if (addAccBtn) {
    addAccBtn.onclick = async () => {
      const sel = container.querySelector('#ba-bank');
      const bankName = sel.options[sel.selectedIndex].dataset.name;
      const { error } = await supabase.from('company_bank_accounts').insert({
        bank_id: sel.value,
        bank_name: bankName,
        branch_name: container.querySelector('#ba-branch').value.trim(),
        account_name: container.querySelector('#ba-accname').value.trim(),
        account_number: container.querySelector('#ba-accnum').value.trim(),
      });
      if (error) return showToast(error.message, 'error');
      showToast('Bank account added.', 'success');
      renderSettings(container);
    };
  }

  const backupBtn = container.querySelector('#btn-run-backup');
  if (backupBtn) {
    backupBtn.onclick = async () => {
      try {
        backupBtn.disabled = true;
        backupBtn.textContent = 'Generating backup...';
        const data = await invokeEdgeFunction('edge-backup-export', {});
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = data.file_name || 'ataso-backup.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast('Backup downloaded and logged.', 'success');
        renderSettings(container);
      } catch (err) {
        showToast(err.message, 'error');
        backupBtn.disabled = false;
        backupBtn.textContent = 'Download Full Database Backup (JSON)';
      }
    };
  }
}
