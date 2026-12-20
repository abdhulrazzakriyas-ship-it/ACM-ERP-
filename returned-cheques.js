// ATASO BOOK INDUSTRIES - Returned Cheques & Replacement Cheque Linking
import { appState, hasPerm, supabase, uploadPrivateDocument } from './supabase-client.js';
import { colomboToday, escapeHtml, formatLKR } from './format.js';
import { closeModal, openModal, renderBadge, renderEmpty, showToast } from './ui.js';

export async function renderReturnedCheques(container) {
  container.innerHTML = `<div class="card">Loading returned cheques...</div>`;
  const [{ data: returns }, { data: cheques }] = await Promise.all([
    supabase.from('returned_cheques').select('*, cheques(id, internal_ref, cheque_number, issuer_name, bank_name, amount, status, replaced_by_cheque_id)').order('return_date', { ascending: false }),
    supabase.from('cheques').select('id, internal_ref, cheque_number, issuer_name, bank_name, amount, status').order('created_at', { ascending: false }),
  ]);

  container.innerHTML = `
    <div class="toolbar">
      ${hasPerm('returned_cheques') ? `<button class="btn btn-primary" id="btn-rec-return">+ Record Returned Cheque</button>` : ''}
    </div>
    ${!(returns || []).length ? renderEmpty('No returned cheques recorded.') : `
      <div class="card">
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Cheque Ref</th><th>Cheque #</th><th>Customer</th><th>Bank</th><th class="text-right">Amount</th><th>Return Date</th><th>Reason</th><th>Follow-up</th><th>Actions</th></tr>
            </thead>
            <tbody>
              ${returns.map((r) => `
                <tr>
                  <td class="font-mono">${escapeHtml(r.cheques?.internal_ref || '-')}</td>
                  <td><strong>${escapeHtml(r.cheques?.cheque_number || '-')}</strong></td>
                  <td>${escapeHtml(r.cheques?.issuer_name || '-')}</td>
                  <td>${escapeHtml(r.cheques?.bank_name || '-')}</td>
                  <td class="text-right">${formatLKR(r.cheques?.amount || 0)}</td>
                  <td>${escapeHtml(r.return_date)}</td>
                  <td>${escapeHtml(r.return_reason)}</td>
                  <td>${renderBadge(r.followup_status)}</td>
                  <td>
                    ${hasPerm('returned_cheques') ? `<button class="btn btn-sm" data-fu="${r.id}">Update Status</button>` : ''}
                    ${hasPerm('replacement_cheques') && !r.cheques?.replaced_by_cheque_id ? `<button class="btn btn-sm btn-primary" data-rep="${r.id}">Link Replacement</button>` : ''}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `}
  `;

  if (hasPerm('returned_cheques')) {
    container.querySelector('#btn-rec-return').onclick = () =>
      openRecordReturnModal((cheques || []).filter((c) => !['returned', 'replaced', 'cancelled'].includes(c.status)), () => renderReturnedCheques(container));
    container.querySelectorAll('[data-fu]').forEach((b) => {
      b.onclick = () => openFollowupModal(returns.find((x) => x.id === b.dataset.fu), () => renderReturnedCheques(container));
    });
  }
  if (hasPerm('replacement_cheques')) {
    container.querySelectorAll('[data-rep]').forEach((b) => {
      b.onclick = () => openLinkReplacementModal(returns.find((x) => x.id === b.dataset.rep), cheques || [], () => renderReturnedCheques(container));
    });
  }
}

function openRecordReturnModal(eligible, onSaved) {
  openModal({
    title: 'Record Returned Cheque',
    bodyHtml: `
      <div class="form-grid">
        <div class="form-group" style="grid-column:1/-1;">
          <label class="form-label">Cheque *</label>
          <select id="ret-chq">${eligible.map((c) => `<option value="${c.id}">${escapeHtml(c.internal_ref)} — #${escapeHtml(c.cheque_number)} (${escapeHtml(c.issuer_name)}, ${formatLKR(c.amount)})</option>`).join('')}</select>
        </div>
        <div class="form-group"><label class="form-label">Return Date *</label><input type="date" class="input" id="ret-date" value="${colomboToday()}" /></div>
        <div class="form-group"><label class="form-label">Return Reason *</label><input class="input" id="ret-reason" placeholder="Refer to drawer / Insufficient funds" /></div>
        <div class="form-group"><label class="form-label">Bank Return Advice Image</label><input type="file" id="ret-file" accept="image/*,application/pdf" /></div>
        <div class="form-group" style="grid-column:1/-1;"><label class="form-label">Notes</label><textarea id="ret-notes"></textarea></div>
      </div>
    `,
    footerHtml: `<button class="btn" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-danger" id="ret-save">Record Return</button>`,
    onMount: () => {
      document.getElementById('ret-save').onclick = async () => {
        try {
          const chqId = document.getElementById('ret-chq').value;
          const reason = document.getElementById('ret-reason').value.trim();
          if (!chqId || !reason) throw new Error('Cheque and return reason are required.');

          const { data: retRow, error } = await supabase
            .from('returned_cheques')
            .insert({
              cheque_id: chqId,
              return_date: document.getElementById('ret-date').value,
              return_reason: reason,
              followup_status: 'returned',
              recorded_by: appState.user.id,
              notes: document.getElementById('ret-notes').value.trim() || null,
            })
            .select()
            .single();
          if (error) throw error;

          await supabase.from('cheques').update({ status: 'returned', physical_holder_type: 'returned_to_customer' }).eq('id', chqId);

          const file = document.getElementById('ret-file').files[0];
          if (file && hasPerm('document_upload')) {
            await uploadPrivateDocument({ file, chequeId: chqId, returnedChequeId: retRow.id, documentType: 'return_advice' });
          }

          closeModal();
          showToast('Returned cheque recorded.', 'success');
          onSaved();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    },
  });
}

function openFollowupModal(retRow, onSaved) {
  openModal({
    title: `Update Return Follow-up — ${retRow.cheques?.internal_ref}`,
    bodyHtml: `
      <div class="form-group">
        <label class="form-label">Follow-up Status</label>
        <select id="fu-status">
          ${['returned', 'customer_notified', 'awaiting_replacement', 'replacement_received', 'resolved', 'unresolved'].map((s) => `<option value="${s}" ${retRow.followup_status === s ? 'selected' : ''}>${s.replace(/_/g, ' ')}</option>`).join('')}
        </select>
      </div>
      <div class="form-group"><label class="form-label">Notes</label><textarea id="fu-notes">${escapeHtml(retRow.notes || '')}</textarea></div>
    `,
    footerHtml: `<button class="btn" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-primary" id="fu-save">Update</button>`,
    onMount: () => {
      document.getElementById('fu-save').onclick = async () => {
        const { error } = await supabase.from('returned_cheques').update({
          followup_status: document.getElementById('fu-status').value,
          notes: document.getElementById('fu-notes').value.trim() || null,
        }).eq('id', retRow.id);
        if (error) return showToast(error.message, 'error');
        closeModal();
        showToast('Follow-up updated.', 'success');
        onSaved();
      };
    },
  });
}

function openLinkReplacementModal(retRow, allCheques, onSaved) {
  const candidates = allCheques.filter((c) => c.id !== retRow.cheque_id && c.status !== 'cancelled');
  openModal({
    title: `Link Replacement Cheque to ${retRow.cheques?.internal_ref}`,
    bodyHtml: `
      <p class="text-muted">First register the new replacement cheque in Cheque Management, then select it below to link it to the returned cheque. Original cheque history is preserved and not double-counted.</p>
      <div class="form-group">
        <label class="form-label">Select Replacement Cheque *</label>
        <select id="rep-chq">${candidates.map((c) => `<option value="${c.id}">${escapeHtml(c.internal_ref)} — #${escapeHtml(c.cheque_number)} (${escapeHtml(c.issuer_name)}, ${formatLKR(c.amount)})</option>`).join('')}</select>
      </div>
      <div class="form-group"><label class="form-label">Notes</label><textarea id="rep-notes"></textarea></div>
    `,
    footerHtml: `<button class="btn" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-primary" id="rep-save">Link Replacement</button>`,
    onMount: () => {
      document.getElementById('rep-save').onclick = async () => {
        try {
          const repId = document.getElementById('rep-chq').value;
          const { error } = await supabase.from('replacement_cheques').insert({
            original_cheque_id: retRow.cheque_id,
            replacement_cheque_id: repId,
            returned_cheque_record_id: retRow.id,
            linked_by: appState.user.id,
            notes: document.getElementById('rep-notes').value.trim() || null,
          });
          if (error) throw error;

          await supabase.from('cheques').update({ status: 'replaced', replaced_by_cheque_id: repId }).eq('id', retRow.cheque_id);
          await supabase.from('cheques').update({ is_replacement: true, replaces_cheque_id: retRow.cheque_id }).eq('id', repId);
          await supabase.from('returned_cheques').update({ followup_status: 'replacement_received' }).eq('id', retRow.id);

          closeModal();
          showToast('Replacement cheque linked.', 'success');
          onSaved();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    },
  });
}
