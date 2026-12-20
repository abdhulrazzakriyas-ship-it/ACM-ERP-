// ATASO BOOK INDUSTRIES - Bank Reconciliation & Clearance Confirmation
import { appState, hasPerm, supabase } from './supabase-client.js';
import { colomboToday, escapeHtml, formatLKR } from './format.js';
import { closeModal, openModal, renderBadge, renderEmpty, showToast } from './ui.js';

export async function renderReconciliation(container) {
  container.innerHTML = `<div class="card">Loading bank reconciliation...</div>`;
  const { data: rows, error } = await supabase
    .from('bank_reconciliations')
    .select('*, cheques(id, internal_ref, cheque_number, issuer_name, amount, status)')
    .order('created_at', { ascending: false });

  if (error) {
    container.innerHTML = `<div class="card">Error: ${escapeHtml(error.message)}</div>`;
    return;
  }

  let statusFilter = '';
  const draw = () => {
    const filtered = (rows || []).filter((r) => !statusFilter || r.reconciliation_status === statusFilter);
    container.innerHTML = `
      <div class="toolbar">
        <select id="rec-filter" style="max-width:220px;">
          <option value="">All Reconciliation Statuses</option>
          <option value="pending_clearance" ${statusFilter === 'pending_clearance' ? 'selected' : ''}>Pending Clearance</option>
          <option value="matched" ${statusFilter === 'matched' ? 'selected' : ''}>Matched & Cleared</option>
          <option value="unmatched" ${statusFilter === 'unmatched' ? 'selected' : ''}>Unmatched</option>
          <option value="amount_mismatch" ${statusFilter === 'amount_mismatch' ? 'selected' : ''}>Amount Mismatch</option>
          <option value="returned" ${statusFilter === 'returned' ? 'selected' : ''}>Returned</option>
        </select>
      </div>
      ${filtered.length === 0 ? renderEmpty('No reconciliation records.') : `
        <div class="card">
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Cheque Ref</th><th>Cheque #</th><th>Bank</th><th>Deposit Ref</th><th>Deposit Date</th>
                  <th class="text-right">Recorded</th><th class="text-right">Bank Statement</th><th class="text-right">Diff</th>
                  <th>Status</th><th>Action</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map((r) => `
                  <tr>
                    <td class="font-mono">${escapeHtml(r.cheques?.internal_ref || '-')}</td>
                    <td><strong>${escapeHtml(r.cheques?.cheque_number || '-')}</strong></td>
                    <td>${escapeHtml(r.bank_name)}</td>
                    <td>${escapeHtml(r.deposit_reference || '-')}</td>
                    <td>${escapeHtml(r.deposit_date || '-')}</td>
                    <td class="text-right">${formatLKR(r.recorded_amount)}</td>
                    <td class="text-right">${r.bank_statement_amount !== null ? formatLKR(r.bank_statement_amount) : '-'}</td>
                    <td class="text-right">${r.bank_statement_amount !== null ? formatLKR(r.difference_amount) : '-'}</td>
                    <td>${renderBadge(r.reconciliation_status)}</td>
                    <td>${(hasPerm('bank_reconciliation') || hasPerm('cheque_clearance')) ? `<button class="btn btn-sm btn-primary" data-rec="${r.id}">Verify / Match</button>` : '-'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `}
    `;

    container.querySelector('#rec-filter').onchange = (e) => { statusFilter = e.target.value; draw(); };
    container.querySelectorAll('[data-rec]').forEach((b) => {
      b.onclick = () => openReconcileModal(rows.find((x) => x.id === b.dataset.rec), () => renderReconciliation(container));
    });
  };
  draw();
}

function openReconcileModal(rec, onSaved) {
  openModal({
    title: `Verify Bank Clearance — ${rec.cheques?.internal_ref}`,
    bodyHtml: `
      <div class="form-grid">
        <div class="form-group"><label class="form-label">Recorded Deposit Amount</label><input class="input" disabled value="${formatLKR(rec.recorded_amount)}" /></div>
        <div class="form-group"><label class="form-label">Bank Statement Amount (LKR) *</label><input type="number" step="0.01" class="input" id="rec-stmt-amt" value="${rec.bank_statement_amount ?? rec.recorded_amount}" /></div>
        <div class="form-group"><label class="form-label">Statement Reference</label><input class="input" id="rec-stmt-ref" value="${escapeHtml(rec.statement_reference || '')}" /></div>
        <div class="form-group"><label class="form-label">Clearance Date</label><input type="date" class="input" id="rec-clr-date" value="${rec.clearance_date || colomboToday()}" /></div>
        <div class="form-group">
          <label class="form-label">Verification Outcome *</label>
          <select id="rec-outcome">
            <option value="matched">Confirmed Cleared (Matched)</option>
            <option value="amount_mismatch">Amount Mismatch</option>
            <option value="unmatched">Unmatched / Missing Reference</option>
            <option value="returned">Returned by Bank</option>
          </select>
        </div>
        <div class="form-group" style="grid-column:1/-1;"><label class="form-label">Audit Notes</label><textarea id="rec-notes">${escapeHtml(rec.notes || '')}</textarea></div>
      </div>
    `,
    footerHtml: `<button class="btn" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-primary" id="rec-save">Save Verification</button>`,
    onMount: () => {
      document.getElementById('rec-save').onclick = async () => {
        try {
          const stmtAmt = Number(document.getElementById('rec-stmt-amt').value);
          const outcome = document.getElementById('rec-outcome').value;
          const clrDate = document.getElementById('rec-clr-date').value;
          const isCleared = outcome === 'matched';

          const { error: recErr } = await supabase
            .from('bank_reconciliations')
            .update({
              bank_statement_amount: stmtAmt,
              statement_reference: document.getElementById('rec-stmt-ref').value.trim() || null,
              reconciliation_status: outcome,
              clearance_confirmed: isCleared,
              clearance_date: isCleared ? clrDate : null,
              notes: document.getElementById('rec-notes').value.trim() || null,
              reconciled_by: appState.user.id,
              reconciled_at: new Date().toISOString(),
            })
            .eq('id', rec.id);
          if (recErr) throw recErr;

          // Business Rule 6: Only confirmed bank verification can produce Cleared status
          if (isCleared) {
            await supabase.from('cheques').update({ status: 'cleared', cleared_date: clrDate }).eq('id', rec.cheque_id);
          } else if (outcome === 'returned') {
            await supabase.from('cheques').update({ status: 'returned' }).eq('id', rec.cheque_id);
          }

          closeModal();
          showToast('Reconciliation updated.', 'success');
          onSaved();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    },
  });
}
