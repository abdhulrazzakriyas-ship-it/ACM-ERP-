// ATASO BOOK INDUSTRIES - Bulk Cheque Registration (1 to 40 Cheques per Batch)
import { appState, hasPerm, supabase, uploadPrivateDocument } from './supabase-client.js';
import { addDays, colomboToday, escapeHtml, formatCommaAmount, formatIsoToDMY, formatLKR, parseCommaNumber } from './format.js';
import { showToast, wireCommaAmountInput, wireQuickDateInput } from './ui.js';
import { generateClientTxId } from './sync-engine.js';

export const MAX_BULK_CHEQUES = 40;

export function createEmptyChequeEntry(defaultBankName = '', defaultReceiver = '') {
  const today = colomboToday();
  return {
    localId: generateClientTxId(),
    expanded: true,
    customer_id: '',
    issuer_name: '',
    contact_number: '',
    order_id: '',
    bank_id: '',
    bank_name: defaultBankName,
    bank_branch: '',
    cheque_number: '',
    amount: '',
    original_cheque_date: today,
    date_received: today,
    planned_deposit_date: today,
    collection_source: 'salesperson_1',
    salesperson_id: '',
    received_by_name: defaultReceiver,
    collection_area_id: '',
    collection_area_name: '',
    town: '',
    customer_shop: '',
    route_id: '',
    route_name: '',
    notes: '',
    duplicate_override: false,
    duplicate_override_reason: '',
    frontFile: null,
    backFile: null,
    supFile: null,
    errors: [],
    dupMatches: [],
  };
}

/**
 * Pure validation function for a batch of cheque entries (used by UI and automated tests).
 * Checks required fields, positive LKR amount, max batch size (40), and in-batch duplicates.
 */
export function validateBulkChequeEntries(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { valid: false, perEntryErrors: new Map([[0, ['At least one cheque entry is required.']]]) };
  }
  if (entries.length > MAX_BULK_CHEQUES) {
    return { valid: false, perEntryErrors: new Map([[0, [`Maximum ${MAX_BULK_CHEQUES} cheques allowed per batch.`]]]) };
  }

  const perEntryErrors = new Map();
  const seenKeys = new Map();

  entries.forEach((entry, idx) => {
    const errs = [];
    if (!String(entry.bank_name || '').trim()) errs.push('Bank name is required.');
    if (!String(entry.cheque_number || '').trim()) errs.push('Cheque number is required.');
    const amt = parseCommaNumber(entry.amount);
    if (!entry.amount || Number.isNaN(amt) || amt <= 0) errs.push('Valid cheque amount (> 0 LKR) is required.');
    if (!entry.original_cheque_date) errs.push('Original cheque date is required.');
    if (!entry.date_received) errs.push('Date received is required.');
    if (!String(entry.received_by_name || '').trim()) errs.push('Physical recipient (Received By) is required.');

    if (entry.dupMatches?.length > 0 && !String(entry.duplicate_override_reason || '').trim()) {
      errs.push('Duplicate cheque detected in database: provide an authorized override reason.');
    }

    const bankKey = `${String(entry.bank_name || '').trim().toLowerCase()}::${String(entry.cheque_number || '').trim()}`;
    if (entry.bank_name && entry.cheque_number) {
      if (seenKeys.has(bankKey)) {
        const firstIdx = seenKeys.get(bankKey);
        errs.push(`Duplicate within this batch (matches Cheque #${firstIdx + 1}).`);
      } else {
        seenKeys.set(bankKey, idx);
      }
    }

    if (errs.length > 0) perEntryErrors.set(idx, errs);
  });

  return { valid: perEntryErrors.size === 0, perEntryErrors };
}

export function renderBulkChequeEntry(container, refs, onSavedSuccess) {
  const defaultBank = refs.banks[0]?.name || '';
  const defaultReceiver = appState.profile?.full_name || '';
  let entries = [createEmptyChequeEntry(defaultBank, defaultReceiver)];
  let isSaving = false;
  let lastReport = null;

  const syncDomToEntry = (idx) => {
    const card = container.querySelector(`[data-bulk-idx="${idx}"]`);
    if (!card || !entries[idx]) return;
    const e = entries[idx];
    e.order_id = card.querySelector('.bk-order').value;
    const bankSel = card.querySelector('.bk-bank');
    e.bank_name = bankSel.value;
    e.bank_id = bankSel.options[bankSel.selectedIndex]?.dataset?.id || '';
    e.bank_branch = card.querySelector('.bk-branch').value;
    e.cheque_number = card.querySelector('.bk-num').value;
    e.amount = card.querySelector('.bk-amt').value;
    e.original_cheque_date = card.querySelector('.bk-orig-date').value;
    e.date_received = card.querySelector('.bk-recv-date').value;
    e.planned_deposit_date = card.querySelector('.bk-plan-date').value;
    e.collection_source = card.querySelector('.bk-source').value;
    e.salesperson_id = card.querySelector('.bk-sp').value;
    e.received_by_name = card.querySelector('.bk-rec-by').value;
    const areaSel = card.querySelector('.bk-area');
    e.collection_area_id = areaSel.value;
    e.collection_area_name = areaSel.options[areaSel.selectedIndex]?.dataset?.name || '';
    e.town = card.querySelector('.bk-town').value;
    const routeSel = card.querySelector('.bk-route');
    e.route_id = routeSel.value;
    e.route_name = routeSel.options[routeSel.selectedIndex]?.dataset?.name || '';
    e.notes = card.querySelector('.bk-notes').value;
    const ovInput = card.querySelector('.bk-dup-override');
    if (ovInput) e.duplicate_override_reason = ovInput.value;
    const frontEl = card.querySelector('.bk-front');
    const backEl = card.querySelector('.bk-back');
    const supEl = card.querySelector('.bk-sup');
    if (frontEl?.files?.[0]) e.frontFile = frontEl.files[0];
    if (backEl?.files?.[0]) e.backFile = backEl.files[0];
    if (supEl?.files?.[0]) e.supFile = supEl.files[0];
  };

  const syncAllDom = () => entries.forEach((_, idx) => syncDomToEntry(idx));

  const draw = () => {
    const today = colomboToday();
    const topBanks = refs.banks.slice(0, 6);
    const totalAmt = entries.reduce((s, e) => {
      const n = parseCommaNumber(e.amount);
      return s + (n > 0 ? n : 0);
    }, 0);

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Bulk Cheque Entry (${entries.length} / ${MAX_BULK_CHEQUES} Cheques)</h3>
            <div class="text-muted" style="font-size:12px;">Prepared Batch Total: <strong>${formatLKR(totalAmt)}</strong></div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn" id="bk-add-btn" ${entries.length >= MAX_BULK_CHEQUES || isSaving ? 'disabled' : ''}>
              + Add Another Cheque
            </button>
            <button type="button" class="btn" id="bk-copy-last-btn" ${entries.length >= MAX_BULK_CHEQUES || isSaving ? 'disabled' : ''}>
              + Same Bank & Date
            </button>
            <button type="button" class="btn btn-primary" id="bk-save-all" ${isSaving ? 'disabled' : ''}>
              ${isSaving ? 'Saving Cheques…' : `Save All Cheques (${entries.length})`}
            </button>
          </div>
        </div>
      </div>

      ${lastReport ? `
        <div class="card" style="border-left:4px solid ${lastReport.failedCount ? 'var(--warning)' : 'var(--success)'};">
          <h4 class="card-title" style="margin-bottom:6px;">Batch Save Result</h4>
          <div><strong>${lastReport.savedCount}</strong> cheque(s) registered successfully. <strong>${lastReport.failedCount}</strong> failed and kept below for correction.</div>
          ${lastReport.savedRefs.length ? `<div class="text-muted font-mono" style="font-size:12px;margin-top:6px;">Saved Refs: ${lastReport.savedRefs.map(escapeHtml).join(', ')}</div>` : ''}
        </div>
      ` : ''}

      <div id="bk-entries-list">
        ${entries.map((e, idx) => `
          <div class="card" data-bulk-idx="${idx}" style="${e.errors.length ? 'border-left:4px solid var(--danger);' : ''}">
            <div class="card-header" style="margin-bottom:${e.expanded ? '12px' : '0'};">
              <div style="cursor:pointer;" data-toggle-idx="${idx}">
                <strong>Cheque #${idx + 1}</strong>
                <span class="text-muted" style="font-size:12px;">
                  ${e.issuer_name ? ` — ${escapeHtml(e.issuer_name)}` : ''}
                  ${e.cheque_number ? ` | #${escapeHtml(e.cheque_number)}` : ''}
                  ${Number.isFinite(parseCommaNumber(e.amount)) && parseCommaNumber(e.amount) > 0 ? ` | ${formatLKR(parseCommaNumber(e.amount))}` : ''}
                </span>
              </div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="btn btn-sm" data-toggle-idx="${idx}">${e.expanded ? 'Collapse' : 'Expand'}</button>
                ${entries.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-remove-idx="${idx}" ${isSaving ? 'disabled' : ''}>Remove</button>` : ''}
              </div>
            </div>

            ${e.errors.length ? `
              <div style="background:var(--danger-soft);color:var(--danger);padding:8px 10px;border-radius:var(--radius-sm);margin-bottom:10px;font-size:12px;">
                ${e.errors.map((err) => `<div>• ${escapeHtml(err)}</div>`).join('')}
              </div>
            ` : ''}

            ${e.dupMatches?.length ? `
              <div style="background:var(--warning-soft);padding:8px 10px;border-radius:var(--radius-sm);margin-bottom:10px;font-size:12px;">
                <strong>Database Duplicate Warning:</strong> Existing cheque(s) found:
                ${e.dupMatches.map((d) => `<code>${escapeHtml(d.internal_ref)}</code> (${escapeHtml(d.issuer_name)}, ${formatLKR(d.amount)})`).join(', ')}
                <div class="form-group" style="margin-top:6px;margin-bottom:0;">
                  <input class="input bk-dup-override" placeholder="Enter authorized override reason..." value="${escapeHtml(e.duplicate_override_reason)}" />
                </div>
              </div>
            ` : ''}

            <div class="${e.expanded ? '' : 'hidden'}">
              <div class="form-group">
                <label class="form-label">Bank Name *</label>
                <div class="chip-row">
                  ${topBanks.map((b) => `<button type="button" class="chip-btn ${e.bank_name === b.name ? 'active' : ''}" data-bk-bank="${idx}" data-val="${escapeHtml(b.name)}">${escapeHtml(b.short_code || b.name)}</button>`).join('')}
                </div>
                <select class="bk-bank" data-dup-idx="${idx}" style="margin-top:6px;">
                  ${refs.banks.map((b) => `<option value="${escapeHtml(b.name)}" data-id="${b.id}" ${e.bank_name === b.name ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
                </select>
              </div>
              <div class="form-grid">
                <div class="form-group"><label class="form-label">Bank Branch</label><input class="input bk-branch" placeholder="e.g. Kandy" value="${escapeHtml(e.bank_branch)}" /></div>
                <div class="form-group"><label class="form-label">Cheque Number *</label><input class="input bk-num" inputmode="numeric" data-dup-idx="${idx}" placeholder="e.g. 123456" value="${escapeHtml(e.cheque_number)}" /></div>
                <div class="form-group"><label class="form-label">Amount (LKR) *</label><input type="text" inputmode="decimal" class="input bk-amt" placeholder="0.00" value="${escapeHtml(formatCommaAmount(e.amount))}" /></div>
                <div class="form-group">
                  <label class="form-label">Cheque Date * (Type e.g. 2512)</label>
                  <div style="display:flex;gap:6px;">
                    <input type="text" class="input bk-orig-text" inputmode="numeric" placeholder="DD/MM/YYYY" value="${escapeHtml(formatIsoToDMY(e.original_cheque_date))}" />
                    <input type="date" class="input bk-orig-date" value="${escapeHtml(e.original_cheque_date)}" style="max-width:44px;padding:4px;" title="Open Calendar" />
                  </div>
                  <div class="chip-row">
                    <button type="button" class="chip-btn" data-bk-date="${idx}" data-days="0">Today</button>
                    <button type="button" class="chip-btn" data-bk-date="${idx}" data-days="1">Tomorrow</button>
                    <button type="button" class="chip-btn" data-bk-date="${idx}" data-days="7">+7d</button>
                    <button type="button" class="chip-btn" data-bk-date="${idx}" data-days="30">+30d</button>
                  </div>
                </div>
                <div class="form-group">
                  <label class="form-label">Planned Deposit Date (Auto-matches)</label>
                  <div style="display:flex;gap:6px;">
                    <input type="text" class="input bk-plan-text" inputmode="numeric" placeholder="DD/MM/YYYY" value="${escapeHtml(formatIsoToDMY(e.planned_deposit_date))}" />
                    <input type="date" class="input bk-plan-date" value="${escapeHtml(e.planned_deposit_date)}" style="max-width:44px;padding:4px;" title="Open Calendar" />
                  </div>
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">Collection Source *</label>
                <div class="chip-row">
                  <button type="button" class="chip-btn ${e.collection_source === 'salesperson_1' ? 'active' : ''}" data-bk-src="${idx}" data-val="salesperson_1">${escapeHtml(appState.companySettings.salesperson_1_label)}</button>
                  <button type="button" class="chip-btn ${e.collection_source === 'salesperson_2' ? 'active' : ''}" data-bk-src="${idx}" data-val="salesperson_2">${escapeHtml(appState.companySettings.salesperson_2_label)}</button>
                  <button type="button" class="chip-btn ${e.collection_source === 'direct_company' ? 'active' : ''}" data-bk-src="${idx}" data-val="direct_company">Direct Company</button>
                </div>
                <select class="bk-source hidden">
                  <option value="salesperson_1" ${e.collection_source === 'salesperson_1' ? 'selected' : ''}>Salesperson 1</option>
                  <option value="salesperson_2" ${e.collection_source === 'salesperson_2' ? 'selected' : ''}>Salesperson 2</option>
                  <option value="direct_company" ${e.collection_source === 'direct_company' ? 'selected' : ''}>Direct Company</option>
                </select>
              </div>
              <div class="form-group"><label class="form-label">Physically Received By *</label><input class="input bk-rec-by" value="${escapeHtml(e.received_by_name)}" /></div>

              <div style="margin:8px 0;">
                <button type="button" class="btn btn-sm" data-bk-opt-toggle="${idx}">+ Optional Details (Branch, Area, Images, Notes)</button>
              </div>

              <div class="form-grid hidden" data-bk-opt-box="${idx}">
                <div class="form-group"><label class="form-label">Date Received</label><input type="date" class="input bk-recv-date" value="${escapeHtml(e.date_received)}" /></div>
                <div class="form-group">
                  <label class="form-label">Salesperson</label>
                  <select class="bk-sp">
                    <option value="">-- Optional --</option>
                    ${refs.salespeople.map((s) => `<option value="${s.id}" ${e.salesperson_id === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">Collection Area</label>
                  <select class="bk-area">
                    <option value="">-- Select Area --</option>
                    ${refs.areas.map((a) => `<option value="${a.id}" data-name="${escapeHtml(a.name)}" ${e.collection_area_id === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group"><label class="form-label">Town</label><input class="input bk-town" value="${escapeHtml(e.town)}" /></div>
                <div class="form-group">
                  <label class="form-label">Route</label>
                  <select class="bk-route">
                    <option value="">-- Select Route --</option>
                    ${refs.routes.map((r) => `<option value="${r.id}" data-name="${escapeHtml(r.name)}" ${e.route_id === r.id ? 'selected' : ''}>${escapeHtml(r.route_code)} - ${escapeHtml(r.name)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">Linked Order</label>
                  <select class="bk-order">
                    <option value="">-- None --</option>
                    ${refs.orders.map((o) => `<option value="${o.id}" ${e.order_id === o.id ? 'selected' : ''}>${escapeHtml(o.order_reference)} (${formatLKR(o.order_amount)})</option>`).join('')}
                  </select>
                </div>
                <div class="form-group"><label class="form-label">Cheque Front Image</label><input type="file" class="bk-front" accept="image/*,application/pdf" /></div>
                <div class="form-group"><label class="form-label">Cheque Back Image</label><input type="file" class="bk-back" accept="image/*,application/pdf" /></div>
                <div class="form-group"><label class="form-label">Supporting Document</label><input type="file" class="bk-sup" accept="image/*,application/pdf" /></div>
                <div class="form-group" style="grid-column:1/-1;"><label class="form-label">Notes</label><textarea class="bk-notes">${escapeHtml(e.notes)}</textarea></div>
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    `;

    // Wire events
    container.querySelector('#bk-add-btn').onclick = () => {
      syncAllDom();
      if (entries.length >= MAX_BULK_CHEQUES) {
        showToast(`Maximum ${MAX_BULK_CHEQUES} cheques allowed per batch.`, 'warning');
        return;
      }
      // Collapse earlier cards on mobile for clean usability
      if (window.innerWidth <= 900) entries.forEach((x) => (x.expanded = false));
      entries.push(createEmptyChequeEntry(defaultBank, defaultReceiver));
      draw();
    };

    container.querySelector('#bk-copy-last-btn').onclick = () => {
      syncAllDom();
      if (entries.length >= MAX_BULK_CHEQUES) return;
      const last = entries[entries.length - 1];
      if (window.innerWidth <= 900) entries.forEach((x) => (x.expanded = false));
      const next = createEmptyChequeEntry(last?.bank_name || defaultBank, last?.received_by_name || defaultReceiver);
      if (last) {
        next.original_cheque_date = last.original_cheque_date;
        next.planned_deposit_date = last.planned_deposit_date;
        next.collection_source = last.collection_source;
        next.salesperson_id = last.salesperson_id;
      }
      entries.push(next);
      draw();
    };

    container.querySelectorAll('[data-bk-bank]').forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.bkBank);
        syncDomToEntry(i);
        entries[i].bank_name = btn.dataset.val;
        draw();
      };
    });

    container.querySelectorAll('[data-bulk-idx]').forEach((card) => {
      const i = Number(card.dataset.bulkIdx);
      wireCommaAmountInput(card.querySelector('.bk-amt'));
      const origText = card.querySelector('.bk-orig-text');
      const origDate = card.querySelector('.bk-orig-date');
      const planText = card.querySelector('.bk-plan-text');
      const planDate = card.querySelector('.bk-plan-date');
      wireQuickDateInput({
        textEl: origText,
        dateEl: origDate,
        onIsoChange: (iso) => {
          entries[i].original_cheque_date = iso;
          if (!entries[i].planManuallyEdited) {
            entries[i].planned_deposit_date = iso;
            planDate.value = iso;
            planText.value = formatIsoToDMY(iso);
          }
        },
      });
      wireQuickDateInput({
        textEl: planText,
        dateEl: planDate,
        onIsoChange: (iso) => {
          entries[i].planManuallyEdited = true;
          entries[i].planned_deposit_date = iso;
        },
      });
    });

    container.querySelectorAll('[data-bk-date]').forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.bkDate);
        syncDomToEntry(i);
        const val = addDays(today, Number(btn.dataset.days));
        entries[i].original_cheque_date = val;
        entries[i].planned_deposit_date = val;
        draw();
      };
    });

    container.querySelectorAll('[data-bk-src]').forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.bkSrc);
        syncDomToEntry(i);
        entries[i].collection_source = btn.dataset.val;
        draw();
      };
    });

    container.querySelectorAll('[data-bk-opt-toggle]').forEach((btn) => {
      btn.onclick = () => {
        const box = container.querySelector(`[data-bk-opt-box="${btn.dataset.bkOptToggle}"]`);
        const hidden = box.classList.toggle('hidden');
        btn.textContent = hidden ? '+ Optional Details (Branch, Area, Images, Notes)' : '− Hide Optional Details';
      };
    });

    container.querySelectorAll('[data-toggle-idx]').forEach((el) => {
      el.onclick = () => {
        syncAllDom();
        const i = Number(el.dataset.toggleIdx);
        entries[i].expanded = !entries[i].expanded;
        draw();
      };
    });

    container.querySelectorAll('[data-remove-idx]').forEach((el) => {
      el.onclick = () => {
        syncAllDom();
        const i = Number(el.dataset.removeIdx);
        entries.splice(i, 1);
        draw();
      };
    });

    container.querySelectorAll('[data-dup-idx]').forEach((el) => {
      el.addEventListener('blur', async () => {
        const i = Number(el.dataset.dupIdx);
        syncDomToEntry(i);
        const e = entries[i];
        if (!e.bank_name || !e.cheque_number.trim()) return;
        const { data: dups } = await supabase.rpc('check_duplicate_cheque', {
          p_bank_name: e.bank_name,
          p_cheque_number: e.cheque_number.trim(),
        });
        e.dupMatches = dups || [];
        if (e.dupMatches.length > 0) draw();
      });
    });

    container.querySelector('#bk-save-all').onclick = async () => {
      if (isSaving) return;
      syncAllDom();

      // Check database duplicates for all entries before saving
      for (const e of entries) {
        if (e.bank_name && e.cheque_number.trim()) {
          const { data: dups } = await supabase.rpc('check_duplicate_cheque', {
            p_bank_name: e.bank_name,
            p_cheque_number: e.cheque_number.trim(),
          });
          e.dupMatches = dups || [];
        }
      }

      const { valid, perEntryErrors } = validateBulkChequeEntries(entries);
      entries.forEach((e, i) => {
        e.errors = perEntryErrors.get(i) || [];
        if (e.errors.length) e.expanded = true;
      });

      if (!valid) {
        showToast('Please fix the highlighted errors before saving.', 'error');
        draw();
        return;
      }

      isSaving = true;
      draw();

      const savedRefs = [];
      const failedEntries = [];

      for (const e of entries) {
        try {
          const isDirect = e.collection_source === 'direct_company';

          const { data: created, error } = await supabase
            .from('cheques')
            .insert({
              customer_id: null,
              issuer_name: `${e.bank_name} #${e.cheque_number.trim()}`,
              contact_number: null,
              order_id: e.order_id || null,
              bank_id: e.bank_id || null,
              bank_name: e.bank_name,
              bank_branch: e.bank_branch.trim() || null,
              cheque_number: e.cheque_number.trim(),
              amount: parseCommaNumber(e.amount),
              original_cheque_date: e.original_cheque_date,
              current_cheque_date: e.original_cheque_date,
              date_received: e.date_received,
              planned_deposit_date: e.planned_deposit_date || null,
              collection_source: e.collection_source,
              salesperson_id: e.salesperson_id || null,
              received_by_name: e.received_by_name.trim(),
              received_by_user_id: appState.user.id,
              collection_area_id: e.collection_area_id || null,
              collection_area_name: e.collection_area_name || null,
              town: e.town.trim() || null,
              customer_shop: null,
              route_id: e.route_id || null,
              route_name: e.route_name || null,
              status: isDirect ? 'received_by_company' : 'with_salesperson',
              physical_holder_type: isDirect ? 'company_office' : 'salesperson',
              physical_holder_name: e.received_by_name.trim(),
              physical_holder_user_id: appState.user.id,
              duplicate_override: Boolean(e.dupMatches?.length),
              duplicate_override_reason: e.duplicate_override_reason.trim() || null,
              notes: e.notes.trim() || null,
              client_tx_id: e.localId,
              created_by: appState.user.id,
            })
            .select()
            .single();

          if (error) throw error;

          await supabase.from('collection_records').insert({
            cheque_id: created.id,
            collection_source: e.collection_source,
            salesperson_id: created.salesperson_id,
            collected_by_name: e.received_by_name.trim(),
            area_name: created.collection_area_name,
            town: created.town,
            route_name: created.route_name,
            created_by: appState.user.id,
          });

          if (e.frontFile && hasPerm('document_upload')) await uploadPrivateDocument({ file: e.frontFile, chequeId: created.id, documentType: 'cheque_front' });
          if (e.backFile && hasPerm('document_upload')) await uploadPrivateDocument({ file: e.backFile, chequeId: created.id, documentType: 'cheque_back' });
          if (e.supFile && hasPerm('document_upload')) await uploadPrivateDocument({ file: e.supFile, chequeId: created.id, documentType: 'supporting_doc' });

          savedRefs.push(created.internal_ref);
        } catch (err) {
          e.errors = [err.message || 'Failed to save cheque'];
          e.expanded = true;
          failedEntries.push(e);
        }
      }

      isSaving = false;
      lastReport = {
        savedCount: savedRefs.length,
        failedCount: failedEntries.length,
        savedRefs,
      };

      if (failedEntries.length === 0) {
        showToast(`All ${savedRefs.length} cheque(s) registered successfully.`, 'success');
        entries = [createEmptyChequeEntry(defaultBank, defaultReceiver)];
        if (onSavedSuccess) onSavedSuccess(lastReport);
      } else {
        showToast(`${savedRefs.length} saved, ${failedEntries.length} failed. Please review.`, 'warning');
        entries = failedEntries;
      }
      draw();
    };
  };

  draw();
}
