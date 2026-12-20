// ATASO BOOK INDUSTRIES - Collection & Handover Management
import { appState, hasPerm, supabase, uploadPrivateDocument } from './supabase-client.js';
import { colomboToday, escapeHtml, formatLKR, getMonthRange, getWeekRangeMondayToSunday } from './format.js';
import { closeModal, openModal, renderBadge, showToast } from './ui.js';

export async function renderCollections(container) {
  container.innerHTML = `<div class="card">Loading collections & handovers...</div>`;
  const today = colomboToday();
  const week = getWeekRangeMondayToSunday(today, 0);
  const month = getMonthRange(today, 0);

  const [{ data: cheques }, { data: handovers }] = await Promise.all([
    supabase.from('cheques').select('id, internal_ref, cheque_number, issuer_name, amount, date_received, status, physical_holder_type, physical_holder_name').neq('status', 'cancelled').order('date_received', { ascending: false }),
    supabase.from('handover_records').select('*, cheques(internal_ref, cheque_number, amount, issuer_name)').order('created_at', { ascending: false }),
  ]);

  const list = cheques || [];
  const activeVal = list.filter((c) => c.status !== 'replaced');
  const sum = (arr) => arr.reduce((s, c) => s + Number(c.amount || 0), 0);

  const daily = activeVal.filter((c) => c.date_received === today);
  const weekly = activeVal.filter((c) => c.date_received >= week.start && c.date_received <= week.end);
  const monthly = activeVal.filter((c) => c.date_received >= month.start && c.date_received <= month.end);

  const heldMap = new Map();
  for (const c of list) {
    if (['cleared', 'cancelled', 'replaced'].includes(c.status)) continue;
    const key = `${c.physical_holder_type}: ${c.physical_holder_name || 'Unassigned'}`;
    const cur = heldMap.get(key) || { count: 0, value: 0 };
    cur.count += 1;
    cur.value += Number(c.amount || 0);
    heldMap.set(key, cur);
  }

  container.innerHTML = `
    <div class="toolbar">
      ${hasPerm('handover_management') ? `<button class="btn btn-primary" id="btn-new-handover">+ Record Handover</button>` : ''}
    </div>

    <div class="grid-3">
      <div class="card"><div class="kpi-label">Daily Collection (${today})</div><div class="kpi-value">${daily.length} chq</div><div class="kpi-sub">${formatLKR(sum(daily))}</div></div>
      <div class="card"><div class="kpi-label">Weekly Collection</div><div class="kpi-value">${weekly.length} chq</div><div class="kpi-sub">${formatLKR(sum(weekly))}</div></div>
      <div class="card"><div class="kpi-label">Monthly Collection</div><div class="kpi-value">${monthly.length} chq</div><div class="kpi-sub">${formatLKR(sum(monthly))}</div></div>
    </div>

    <div class="card">
      <h3 class="card-title" style="margin-bottom:10px;">Cheques Currently Held by Each Person / Location</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Current Holder</th><th class="text-right">Cheques</th><th class="text-right">Total Value</th></tr></thead>
          <tbody>
            ${Array.from(heldMap.entries()).map(([k, v]) => `<tr><td><strong>${escapeHtml(k)}</strong></td><td class="text-right">${v.count}</td><td class="text-right">${formatLKR(v.value)}</td></tr>`).join('') || '<tr><td colspan="3" class="text-muted">None</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h3 class="card-title" style="margin-bottom:10px;">Handover History</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Cheque Ref</th><th>Cheque #</th><th>From</th><th>To</th><th>Date & Time</th><th>Location</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${(handovers || []).map((h) => `
              <tr>
                <td class="font-mono">${escapeHtml(h.cheques?.internal_ref || '-')}</td>
                <td>${escapeHtml(h.cheques?.cheque_number || '-')}</td>
                <td>${escapeHtml(h.from_holder_name)}</td>
                <td>${escapeHtml(h.to_holder_name)}</td>
                <td>${escapeHtml(h.handover_date)} ${escapeHtml(h.handover_time)}</td>
                <td>${escapeHtml(h.location || '-')}</td>
                <td>${renderBadge(h.handover_status)}</td>
                <td>${h.handover_status === 'pending' && hasPerm('handover_management') ? `<button class="btn btn-sm btn-success" data-complete="${h.id}" data-chq="${h.cheque_id}" data-to="${escapeHtml(h.to_holder_type)}" data-toname="${escapeHtml(h.to_holder_name)}">Complete</button>` : '-'}</td>
              </tr>
            `).join('') || '<tr><td colspan="8" class="text-muted">No handover records yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;

  if (hasPerm('handover_management')) {
    container.querySelector('#btn-new-handover').onclick = () => openHandoverModal(list, () => renderCollections(container));
    container.querySelectorAll('[data-complete]').forEach((b) => {
      b.onclick = async () => {
        await supabase.from('handover_records').update({ handover_status: 'completed' }).eq('id', b.dataset.complete);
        await supabase.from('cheques').update({
          physical_holder_type: b.dataset.to,
          physical_holder_name: b.dataset.toname,
          status: b.dataset.to === 'company_office' ? 'received_by_company' : undefined,
        }).eq('id', b.dataset.chq);
        showToast('Handover completed.', 'success');
        renderCollections(container);
      };
    });
  }
}

function openHandoverModal(cheques, onSaved) {
  const eligible = cheques.filter((c) => !['cleared', 'cancelled'].includes(c.status));
  openModal({
    title: 'Record Cheque Handover',
    bodyHtml: `
      <div class="form-grid">
        <div class="form-group" style="grid-column:1/-1;">
          <label class="form-label">Select Cheque *</label>
          <select id="ho-chq">
            ${eligible.map((c) => `<option value="${c.id}" data-holder="${escapeHtml(c.physical_holder_name || c.physical_holder_type)}" data-type="${escapeHtml(c.physical_holder_type)}">${escapeHtml(c.internal_ref)} — #${escapeHtml(c.cheque_number)} (${escapeHtml(c.issuer_name)}, ${formatLKR(c.amount)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">From *</label><input class="input" id="ho-from" value="${escapeHtml(eligible[0]?.physical_holder_name || 'Salesperson')}" /></div>
        <div class="form-group">
          <label class="form-label">To Holder Type *</label>
          <select id="ho-to-type">
            <option value="company_office">Company Office</option>
            <option value="salesperson">Salesperson</option>
            <option value="bank">Bank</option>
            <option value="customer">Customer</option>
          </select>
        </div>
        <div class="form-group"><label class="form-label">To Person / Location Name *</label><input class="input" id="ho-to-name" value="Company Office" /></div>
        <div class="form-group"><label class="form-label">Handover Date *</label><input type="date" class="input" id="ho-date" value="${colomboToday()}" /></div>
        <div class="form-group"><label class="form-label">Location</label><input class="input" id="ho-loc" placeholder="Muruthalawa Office" /></div>
        <div class="form-group">
          <label class="form-label">Handover Status</label>
          <select id="ho-status">
            <option value="completed">Completed (Physical handover done)</option>
            <option value="pending">Pending Confirmation</option>
          </select>
        </div>
        <div class="form-group"><label class="form-label">Supporting Document</label><input type="file" id="ho-file" accept="image/*,application/pdf" /></div>
        <div class="form-group" style="grid-column:1/-1;"><label class="form-label">Notes</label><textarea id="ho-notes"></textarea></div>
      </div>
    `,
    footerHtml: `<button class="btn" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-primary" id="ho-save">Save Handover</button>`,
    onMount: () => {
      document.getElementById('ho-chq').onchange = (e) => {
        const opt = e.target.options[e.target.selectedIndex];
        document.getElementById('ho-from').value = opt?.dataset?.holder || '';
      };
      document.getElementById('ho-save').onclick = async () => {
        try {
          const chqSel = document.getElementById('ho-chq');
          const chqId = chqSel.value;
          const fromType = chqSel.options[chqSel.selectedIndex]?.dataset?.type || 'salesperson';
          const toType = document.getElementById('ho-to-type').value;
          const toName = document.getElementById('ho-to-name').value.trim();
          const status = document.getElementById('ho-status').value;
          if (!chqId || !toName) throw new Error('Cheque and recipient are required.');

          let docId = null;
          const file = document.getElementById('ho-file').files[0];
          if (file && hasPerm('document_upload')) {
            const doc = await uploadPrivateDocument({ file, chequeId: chqId, documentType: 'handover_doc' });
            docId = doc?.id || null;
          }

          const { error } = await supabase.from('handover_records').insert({
            cheque_id: chqId,
            from_holder_type: fromType === 'company_office' ? 'company_office' : 'salesperson',
            from_holder_name: document.getElementById('ho-from').value.trim() || 'Previous Holder',
            to_holder_type: toType,
            to_holder_name: toName,
            handover_date: document.getElementById('ho-date').value,
            location: document.getElementById('ho-loc').value.trim() || null,
            responsible_user_id: appState.user.id,
            handover_status: status,
            supporting_doc_id: docId,
            notes: document.getElementById('ho-notes').value.trim() || null,
            created_by: appState.user.id,
          });
          if (error) throw error;

          if (status === 'completed') {
            const chqPatch = {
              physical_holder_type: toType,
              physical_holder_name: toName,
            };
            if (toType === 'company_office') chqPatch.status = 'received_by_company';
            await supabase.from('cheques').update(chqPatch).eq('id', chqId);
          }

          closeModal();
          showToast('Handover recorded.', 'success');
          onSaved();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    },
  });
}
