// ATASO BOOK INDUSTRIES - Bank Deposit Management (Batches, Accounts, Deposit Slips, Printable Summary)
import { appState, hasPerm, supabase, uploadPrivateDocument } from './supabase-client.js';
import { colomboToday, escapeHtml, formatLKR } from './format.js';
import { closeModal, openModal, renderEmpty, showToast } from './ui.js';
import { exportReportToPdf } from './export-pdf.js';

export async function renderBankDeposits(container) {
  container.innerHTML = `<div class="card">Loading bank deposits...</div>`;
  const [{ data: batches }, { data: accounts }, { data: cheques }] = await Promise.all([
    supabase.from('deposit_batches').select('*, company_bank_accounts(bank_name, account_number), deposit_transactions(cheque_id, deposit_amount, cheques(internal_ref, cheque_number, issuer_name, amount))').order('actual_deposit_date', { ascending: false }),
    supabase.from('company_bank_accounts').select('*').eq('is_active', true),
    supabase.from('cheques').select('*').in('status', ['registered', 'with_salesperson', 'received_by_company', 'scheduled_deposit']).order('planned_deposit_date'),
  ]);

  container.innerHTML = `
    <div class="toolbar">
      ${hasPerm('bank_deposits') ? `<button class="btn btn-primary" id="btn-create-batch">+ Create Deposit Batch</button>` : ''}
    </div>
    ${!(batches || []).length ? renderEmpty('No deposit batches recorded yet.') : `
      <div class="card">
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Batch Ref</th><th>Actual Deposit Date</th><th>Company Bank Account</th><th>Cheques</th><th class="text-right">Total Amount</th><th>Deposit Ref / Receipt</th><th>Deposited By</th><th>Action</th></tr>
            </thead>
            <tbody>
              ${batches.map((b) => `
                <tr>
                  <td class="font-mono">${escapeHtml(b.batch_reference)}</td>
                  <td>${escapeHtml(b.actual_deposit_date)}</td>
                  <td>${escapeHtml(b.company_bank_accounts?.bank_name || b.bank_name)} (${escapeHtml(b.company_bank_accounts?.account_number || '-')})</td>
                  <td>${(b.deposit_transactions || []).length}</td>
                  <td class="text-right"><strong>${formatLKR(b.total_amount)}</strong></td>
                  <td>${escapeHtml(b.deposit_reference || '-')} / ${escapeHtml(b.receipt_number || '-')}</td>
                  <td>${escapeHtml(b.deposited_by_name)}</td>
                  <td><button class="btn btn-sm" data-print-batch="${b.id}">Print Summary</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `}
  `;

  if (hasPerm('bank_deposits')) {
    container.querySelector('#btn-create-batch').onclick = () =>
      openCreateBatchModal(accounts || [], cheques || [], () => renderBankDeposits(container));
  }

  container.querySelectorAll('[data-print-batch]').forEach((btn) => {
    btn.onclick = () => {
      const b = batches.find((x) => x.id === btn.dataset.printBatch);
      const rows = (b.deposit_transactions || []).map((t) => ({
        internal_ref: t.cheques?.internal_ref,
        cheque_number: t.cheques?.cheque_number,
        issuer_name: t.cheques?.issuer_name,
        deposit_amount: t.deposit_amount,
      }));
      exportReportToPdf({
        title: `Bank Deposit Summary — ${b.batch_reference}`,
        filtersText: `Date: ${b.actual_deposit_date} | Account: ${b.bank_name}`,
        columns: [
          { key: 'internal_ref', label: 'Cheque Ref' },
          { key: 'cheque_number', label: 'Cheque #' },
          { key: 'issuer_name', label: 'Customer' },
          { key: 'deposit_amount', label: 'Deposit Amount', align: 'right', format: (v) => formatLKR(v) },
        ],
        rows,
        totalsRow: { internal_ref: 'TOTAL', deposit_amount: formatLKR(b.total_amount) },
      });
    };
  });
}

function openCreateBatchModal(accounts, eligibleCheques, onSaved) {
  if (!accounts.length) {
    showToast('Please add a Company Bank Account in Settings first.', 'warning');
    return;
  }
  if (!eligibleCheques.length) {
    showToast('No cheques available for deposit.', 'warning');
    return;
  }

  openModal({
    title: 'Create Bank Deposit Batch',
    bodyHtml: `
      <div class="form-grid">
        <div class="form-group">
          <label class="form-label">Company Bank Account *</label>
          <select id="db-acc">
            ${accounts.map((a) => `<option value="${a.id}" data-bank="${escapeHtml(a.bank_name)}">${escapeHtml(a.bank_name)} — ${escapeHtml(a.account_number)} (${escapeHtml(a.branch_name)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Actual Deposit Date *</label><input type="date" class="input" id="db-date" value="${colomboToday()}" /></div>
        <div class="form-group"><label class="form-label">Deposit Reference</label><input class="input" id="db-ref" /></div>
        <div class="form-group"><label class="form-label">Receipt Number</label><input class="input" id="db-rcpt" /></div>
        <div class="form-group"><label class="form-label">Deposited By *</label><input class="input" id="db-by" value="${escapeHtml(appState.profile?.full_name || '')}" /></div>
        <div class="form-group"><label class="form-label">Deposit Slip Image</label><input type="file" id="db-slip" accept="image/*,application/pdf" /></div>
      </div>
      <div class="form-group">
        <label class="form-label">Select Cheques to Deposit *</label>
        <div class="table-wrap" style="max-height:240px;overflow-y:auto;">
          <table>
            <thead><tr><th></th><th>Ref</th><th>Cheque #</th><th>Customer</th><th class="text-right">Amount</th><th>Planned</th></tr></thead>
            <tbody>
              ${eligibleCheques.map((c) => `
                <tr>
                  <td><input type="checkbox" class="db-chk" value="${c.id}" data-amt="${c.amount}" /></td>
                  <td class="font-mono">${escapeHtml(c.internal_ref)}</td>
                  <td>${escapeHtml(c.cheque_number)}</td>
                  <td>${escapeHtml(c.issuer_name)}</td>
                  <td class="text-right">${formatLKR(c.amount)}</td>
                  <td>${escapeHtml(c.planned_deposit_date || '-')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
      <div id="db-total-preview" style="font-weight:700;margin-top:6px;">Selected Total: LKR 0.00</div>
    `,
    footerHtml: `<button class="btn" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-primary" id="db-save">Create Deposit Batch</button>`,
    onMount: () => {
      const updateTotal = () => {
        const chks = Array.from(document.querySelectorAll('.db-chk:checked'));
        const total = chks.reduce((s, c) => s + Number(c.dataset.amt || 0), 0);
        document.getElementById('db-total-preview').textContent = `Selected Total (${chks.length} cheques): ${formatLKR(total)}`;
      };
      document.querySelectorAll('.db-chk').forEach((c) => (c.onchange = updateTotal));

      document.getElementById('db-save').onclick = async () => {
        try {
          const selected = Array.from(document.querySelectorAll('.db-chk:checked'));
          if (!selected.length) throw new Error('Select at least one cheque.');
          const accSel = document.getElementById('db-acc');
          const bankName = accSel.options[accSel.selectedIndex].dataset.bank;
          const actualDate = document.getElementById('db-date').value;
          const total = selected.reduce((s, c) => s + Number(c.dataset.amt || 0), 0);

          const { data: batchRef } = await supabase.rpc('gen_deposit_batch_ref');
          const { data: batch, error: bErr } = await supabase
            .from('deposit_batches')
            .insert({
              batch_reference: batchRef,
              company_bank_account_id: accSel.value,
              bank_name: bankName,
              actual_deposit_date: actualDate,
              total_amount: total,
              deposit_reference: document.getElementById('db-ref').value.trim() || null,
              receipt_number: document.getElementById('db-rcpt').value.trim() || null,
              deposited_by_name: document.getElementById('db-by').value.trim(),
              deposited_by_user_id: appState.user.id,
              created_by: appState.user.id,
            })
            .select()
            .single();
          if (bErr) throw bErr;

          for (const chk of selected) {
            const amt = Number(chk.dataset.amt);
            await supabase.from('deposit_transactions').insert({
              batch_id: batch.id,
              cheque_id: chk.value,
              deposit_amount: amt,
              is_partial: false,
              remaining_balance: 0,
            });
            // Business Rule 5: Deposited does NOT mean Cleared
            await supabase.from('cheques').update({
              status: 'pending_clearance',
              actual_deposit_date: actualDate,
              deposited_amount: amt,
              physical_holder_type: 'bank',
              physical_holder_name: bankName,
            }).eq('id', chk.value);

            await supabase.from('bank_reconciliations').insert({
              cheque_id: chk.value,
              deposit_reference: batch.deposit_reference || batch.batch_reference,
              bank_name: bankName,
              deposit_date: actualDate,
              recorded_amount: amt,
              reconciliation_status: 'pending_clearance',
              clearance_confirmed: false,
            });
          }

          const slip = document.getElementById('db-slip').files[0];
          if (slip && hasPerm('document_upload')) {
            await uploadPrivateDocument({ file: slip, depositBatchId: batch.id, documentType: 'deposit_slip' });
          }

          closeModal();
          showToast(`Deposit batch ${batch.batch_reference} created.`, 'success');
          onSaved();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    },
  });
}
