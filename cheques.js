// ATASO BOOK INDUSTRIES - Cheque Management (Registration, Duplicate Check, Date History, QR, Receipt, Cancellation)
import { appState, getSignedDocumentUrl, hasPerm, supabase, uploadPrivateDocument } from './supabase-client.js';
import { addDays, colomboToday, escapeHtml, formatDateTimeColombo, formatIsoToDMY, formatLKR, parseCommaNumber, sourceLabel } from './format.js';
import { generateQrSvg } from './qr.js';
import { printCustomerChequeReceipt } from './export-pdf.js';
import { attachSearchableSelect, closeModal, confirmAction, openModal, renderBadge, renderEmpty, showToast, wireCommaAmountInput, wireQuickDateInput, withSaveState } from './ui.js';
import { generateClientTxId } from './sync-engine.js';
import { renderBulkChequeEntry } from './bulk-cheques.js';

export async function renderCheques(container, preselectedChequeId = null) {
  container.innerHTML = `<div class="card">Loading cheques...</div>`;

  const [{ data: cheques, error }, { data: customers }, { data: orders }, { data: banks }, { data: areas }, { data: routes }, { data: salespeople }] =
    await Promise.all([
      supabase.from('cheques').select('*').order('internal_ref', { ascending: true }),
      supabase.from('customers').select('id, customer_code, shop_name, telephone, collection_area_id, collection_area_name, town, default_route_id').eq('is_active', true).order('shop_name'),
      supabase.from('orders').select('id, order_reference, customer_id, order_amount').order('order_date', { ascending: false }),
      supabase.from('banks').select('*').eq('is_active', true).order('name'),
      supabase.from('areas').select('*').eq('is_active', true).order('name'),
      supabase.from('routes').select('*').eq('is_active', true).order('name'),
      supabase.from('salespeople').select('*').eq('is_active', true),
    ]);

  if (error) {
    container.innerHTML = `<div class="card">Error: ${escapeHtml(error.message)}</div>`;
    return;
  }

  let search = '';
  let statusFilter = '';
  let sortAsc = true;
  let activeTab = 'list'; // 'list' | 'register'
  let regMode = 'single'; // 'single' | 'bulk'
  const refs = { customers: customers || [], orders: orders || [], banks: banks || [], areas: areas || [], routes: routes || [], salespeople: salespeople || [] };

  const draw = () => {
    const filtered = (cheques || []).filter((c) => {
      if (statusFilter && c.status !== statusFilter) return false;
      if (!search) return true;
      const q = search.toLowerCase();
      return `${c.internal_ref} ${c.cheque_number} ${c.issuer_name} ${c.bank_name} ${c.amount} ${c.collection_area_name || ''} ${c.route_name || ''}`.toLowerCase().includes(q);
    }).sort((a, b) => sortAsc ? a.internal_ref.localeCompare(b.internal_ref) : b.internal_ref.localeCompare(a.internal_ref));

    container.innerHTML = `
      <div class="tabs">
        <button class="tab-btn ${activeTab === 'list' ? 'active' : ''}" id="chq-tab-list">All Cheques (${(cheques || []).length})</button>
        ${hasPerm('cheque_register') ? `<button class="tab-btn ${activeTab === 'register' ? 'active' : ''}" id="chq-tab-register">+ REGISTER NEW CHEQUES</button>` : ''}
      </div>

      ${activeTab === 'register' && hasPerm('cheque_register') ? `
        <div class="card">
          <div class="card-header" style="margin-bottom:8px;">
            <h3 class="card-title">REGISTER NEW CHEQUES</h3>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn ${regMode === 'single' ? 'btn-primary' : ''}" id="reg-mode-single">Single Cheque Entry</button>
              <button class="btn ${regMode === 'bulk' ? 'btn-primary' : ''}" id="reg-mode-bulk">Bulk Cheque Entry (Up to 40)</button>
            </div>
          </div>
          <div class="text-muted" style="font-size:13px;">
            ${regMode === 'single'
              ? 'Register one cheque with all details, duplicate check, and optional cheque images.'
              : 'Prepare and register up to 40 cheques in one batch. Each cheque is saved as its own independent record.'}
          </div>
        </div>
        <div id="reg-mode-content"></div>
      ` : `
        <div class="toolbar">
          <input type="search" id="chq-search" class="input" style="max-width:280px;" placeholder="Search ref, cheque #, customer, bank..." value="${escapeHtml(search)}" />
          <select id="chq-status-filter" style="max-width:190px;">
            <option value="">All Statuses</option>
            ${['registered', 'with_salesperson', 'received_by_company', 'scheduled_deposit', 'deposited', 'pending_clearance', 'cleared', 'returned', 'replaced', 'cancelled'].map((s) => `<option value="${s}" ${statusFilter === s ? 'selected' : ''}>${s.replace(/_/g, ' ')}</option>`).join('')}
          </select>
          <button class="btn" id="chq-sort-btn" title="Toggle Internal Ref Order">${sortAsc ? 'Ref: 1 → 9 ↑' : 'Ref: 9 → 1 ↓'}</button>
          ${hasPerm('cheque_register') ? `<button class="btn btn-primary" id="btn-reg-cheque">+ Register New Cheques</button>` : ''}
        </div>
        ${filtered.length === 0 ? renderEmpty('No cheques match your filters.') : `
          <div class="card">
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Internal Ref</th><th>Cheque #</th><th>Customer / Issuer</th><th>Bank</th>
                    <th class="text-right">Amount</th><th>Orig Date</th><th>Curr Date</th>
                    <th>Planned Dep</th><th>Source</th><th>Status</th><th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered.map((c) => `
                    <tr>
                      <td class="font-mono">${escapeHtml(c.internal_ref)}</td>
                      <td><strong>${escapeHtml(c.cheque_number)}</strong></td>
                      <td>${escapeHtml(c.issuer_name)}</td>
                      <td>${escapeHtml(c.bank_name)}</td>
                      <td class="text-right">${formatLKR(c.amount)}</td>
                      <td>${escapeHtml(c.original_cheque_date)}</td>
                      <td>${escapeHtml(c.current_cheque_date)}</td>
                      <td>${escapeHtml(c.planned_deposit_date || '-')}</td>
                      <td>${escapeHtml(sourceLabel(c.collection_source, appState.companySettings))}</td>
                      <td>${renderBadge(c.status)}</td>
                      <td>
                        <button class="btn btn-sm" data-view="${c.id}">View</button>
                        ${hasPerm('cheque_edit') ? `<button class="btn btn-sm" data-edit="${c.id}">Edit</button>` : ''}
                        ${(appState.isOwner || hasPerm('cheque_cancel')) ? `<button class="btn btn-sm btn-danger" data-del="${c.id}">Delete</button>` : ''}
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `}
      `}
    `;

    container.querySelector('#chq-tab-list').onclick = () => { activeTab = 'list'; draw(); };
    const regTab = container.querySelector('#chq-tab-register');
    if (regTab) regTab.onclick = () => { activeTab = 'register'; draw(); };

    if (activeTab === 'register' && hasPerm('cheque_register')) {
      container.querySelector('#reg-mode-single').onclick = () => { regMode = 'single'; draw(); };
      container.querySelector('#reg-mode-bulk').onclick = () => { regMode = 'bulk'; draw(); };
      const regBox = container.querySelector('#reg-mode-content');
      if (regMode === 'single') {
        regBox.innerHTML = `<div class="card"><button class="btn btn-primary" id="btn-open-single-form">Open Single Cheque Registration Form</button></div>`;
        regBox.querySelector('#btn-open-single-form').onclick = () => openRegisterChequeModal(refs, () => renderCheques(container));
        openRegisterChequeModal(refs, () => renderCheques(container));
      } else {
        renderBulkChequeEntry(regBox, refs, () => {
          // Refresh cheque list count in background without losing the batch report
          supabase.from('cheques').select('*').order('created_at', { ascending: false }).then(({ data }) => {
            if (data) cheques.splice(0, cheques.length, ...data);
          });
        });
      }
      return;
    }

    container.querySelector('#chq-search').oninput = (e) => { search = e.target.value; draw(); };
    container.querySelector('#chq-status-filter').onchange = (e) => { statusFilter = e.target.value; draw(); };
    container.querySelector('#chq-sort-btn').onclick = () => { sortAsc = !sortAsc; draw(); };
    if (hasPerm('cheque_register')) {
      container.querySelector('#btn-reg-cheque').onclick = () => { activeTab = 'register'; draw(); };
    }
    container.querySelectorAll('[data-view]').forEach((b) => {
      b.onclick = () => openChequeDetailModal(b.dataset.view, () => renderCheques(container), refs);
    });
    container.querySelectorAll('[data-edit]').forEach((b) => {
      b.onclick = () => {
        const chq = cheques.find((x) => x.id === b.dataset.edit);
        if (chq) openEditChequeModal(chq, refs, () => renderCheques(container));
      };
    });
    container.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = () => {
        const chq = cheques.find((x) => x.id === b.dataset.del);
        if (chq) deleteChequeRecord(chq, () => renderCheques(container));
      };
    });
  };

  draw();
  if (preselectedChequeId) {
    openChequeDetailModal(preselectedChequeId, () => renderCheques(container), refs);
  }
}

function openRegisterChequeModal(refs, onSaved) {
  let duplicateOverrideReason = '';
  let duplicateConfirmed = false;
  const today = colomboToday();
  const topBanks = refs.banks.slice(0, 6);

  openModal({
    title: 'Register New Cheque (Quick Entry)',
    bodyHtml: `
      <div id="dup-warning-box" class="card hidden" style="border-left:4px solid var(--danger);background:var(--danger-soft);"></div>

      <div class="form-group">
        <label class="form-label">1. Bank Name * (Tap a bank or choose below)</label>
        <div class="chip-row" id="rc-bank-chips">
          ${topBanks.map((b, i) => `<button type="button" class="chip-btn ${i === 0 ? 'active' : ''}" data-bank-val="${escapeHtml(b.name)}">${escapeHtml(b.short_code || b.name)}</button>`).join('')}
        </div>
        <select id="rc-bank" style="margin-top:6px;">
          ${refs.banks.map((b) => `<option value="${escapeHtml(b.name)}" data-id="${b.id}">${escapeHtml(b.name)}</option>`).join('')}
        </select>
      </div>

      <div class="form-grid">
        <div class="form-group"><label class="form-label">2. Bank Branch</label><input class="input" id="rc-branch" placeholder="e.g. Kandy" /></div>
        <div class="form-group"><label class="form-label">3. Cheque Number *</label><input class="input" id="rc-num" inputmode="numeric" placeholder="e.g. 123456" required /></div>
        <div class="form-group"><label class="form-label">4. Amount (LKR) *</label><input type="text" inputmode="decimal" class="input" id="rc-amt" placeholder="0.00" required /></div>
        <div class="form-group">
          <label class="form-label">5. Cheque Date * (Type e.g. 2512 or 25122026)</label>
          <div style="display:flex;gap:6px;">
            <input type="text" class="input" id="rc-orig-text" inputmode="numeric" placeholder="DD/MM/YYYY" value="${formatIsoToDMY(today)}" />
            <input type="date" class="input" id="rc-orig-date" value="${today}" required style="max-width:44px;padding:4px;" title="Open Calendar" />
          </div>
          <div class="chip-row" data-date-target="rc-orig-date">
            <button type="button" class="chip-btn" data-days="0">Today</button>
            <button type="button" class="chip-btn" data-days="1">Tomorrow</button>
            <button type="button" class="chip-btn" data-days="7">+7d</button>
            <button type="button" class="chip-btn" data-days="14">+14d</button>
            <button type="button" class="chip-btn" data-days="30">+30d</button>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">6. Planned Deposit Date (Auto-matches Cheque Date)</label>
          <div style="display:flex;gap:6px;">
            <input type="text" class="input" id="rc-plan-text" inputmode="numeric" placeholder="DD/MM/YYYY" value="${formatIsoToDMY(today)}" />
            <input type="date" class="input" id="rc-plan-date" value="${today}" style="max-width:44px;padding:4px;" title="Open Calendar" />
          </div>
          <div class="chip-row" data-date-target="rc-plan-date">
            <button type="button" class="chip-btn" data-days="0">Today</button>
            <button type="button" class="chip-btn" data-days="1">Tomorrow</button>
            <button type="button" class="chip-btn" data-days="7">+7d</button>
            <button type="button" class="chip-btn" data-days="30">+30d</button>
          </div>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">6. Collection Source *</label>
        <div class="chip-row" id="rc-source-chips">
          <button type="button" class="chip-btn active" data-src="salesperson_1">${escapeHtml(appState.companySettings.salesperson_1_label)}</button>
          <button type="button" class="chip-btn" data-src="salesperson_2">${escapeHtml(appState.companySettings.salesperson_2_label)}</button>
          <button type="button" class="chip-btn" data-src="direct_company">Direct Company</button>
        </div>
        <input type="hidden" id="rc-source" value="salesperson_1" />
      </div>

      <div class="form-group"><label class="form-label">7. Physically Received By *</label><input class="input" id="rc-rec-by" value="${escapeHtml(appState.profile?.full_name || '')}" /></div>

      <div style="margin:10px 0;">
        <button type="button" class="btn btn-sm" id="rc-toggle-opt">+ Optional Details (Branch, Area, Images, Notes)</button>
      </div>

      <div id="rc-opt-box" class="form-grid hidden">
        <div class="form-group"><label class="form-label">Date Received</label><input type="date" class="input" id="rc-recv-date" value="${today}" /></div>
        <div class="form-group">
          <label class="form-label">Salesperson</label>
          <select id="rc-sp">
            <option value="">-- Optional --</option>
            ${refs.salespeople.map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Collection Area</label>
          <select id="rc-area">
            <option value="">-- Select Area --</option>
            ${refs.areas.map((a) => `<option value="${a.id}" data-name="${escapeHtml(a.name)}">${escapeHtml(a.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Town</label><input class="input" id="rc-town" /></div>
        <div class="form-group">
          <label class="form-label">Route</label>
          <select id="rc-route">
            <option value="">-- Select Route --</option>
            ${refs.routes.map((r) => `<option value="${r.id}" data-name="${escapeHtml(r.name)}">${escapeHtml(r.route_code)} - ${escapeHtml(r.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Linked Order</label>
          <select id="rc-order">
            <option value="">-- None --</option>
            ${refs.orders.map((o) => `<option value="${o.id}">${escapeHtml(o.order_reference)} (${formatLKR(o.order_amount)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Cheque Front Image</label><input type="file" id="rc-front" accept="image/*,application/pdf" /></div>
        <div class="form-group"><label class="form-label">Cheque Back Image</label><input type="file" id="rc-back" accept="image/*,application/pdf" /></div>
        <div class="form-group"><label class="form-label">Supporting Document</label><input type="file" id="rc-sup" accept="image/*,application/pdf" /></div>
        <div class="form-group" style="grid-column:1/-1;"><label class="form-label">Notes</label><textarea id="rc-notes"></textarea></div>
      </div>
    `,
    footerHtml: `<button class="btn" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-primary" id="rc-save">Register Cheque</button>`,
    onMount: () => {
      // Quick-tap Bank chips
      const bankSel = document.getElementById('rc-bank');
      const bankChips = document.querySelectorAll('#rc-bank-chips .chip-btn');
      bankChips.forEach((btn) => {
        btn.onclick = () => {
          bankSel.value = btn.dataset.bankVal;
          bankChips.forEach((b) => b.classList.toggle('active', b === btn));
          checkDup();
        };
      });
      bankSel.addEventListener('change', () => {
        bankChips.forEach((b) => b.classList.toggle('active', b.dataset.bankVal === bankSel.value));
      });

      wireCommaAmountInput(document.getElementById('rc-amt'));

      // Quick-type & auto-sync Cheque Date -> Planned Deposit Date
      let planManuallyEdited = false;
      const syncPlanDate = (iso) => {
        if (!planManuallyEdited) {
          document.getElementById('rc-plan-date').value = iso;
          document.getElementById('rc-plan-text').value = formatIsoToDMY(iso);
        }
      };

      wireQuickDateInput({
        textEl: document.getElementById('rc-orig-text'),
        dateEl: document.getElementById('rc-orig-date'),
        onIsoChange: syncPlanDate,
      });
      wireQuickDateInput({
        textEl: document.getElementById('rc-plan-text'),
        dateEl: document.getElementById('rc-plan-date'),
        onIsoChange: () => { planManuallyEdited = true; },
      });

      // Quick-tap Date chips
      document.querySelectorAll('[data-date-target]').forEach((row) => {
        const targetId = row.dataset.dateTarget;
        const targetEl = document.getElementById(targetId);
        const textEl = document.getElementById(targetId === 'rc-orig-date' ? 'rc-orig-text' : 'rc-plan-text');
        row.querySelectorAll('.chip-btn').forEach((btn) => {
          btn.onclick = () => {
            const val = addDays(today, Number(btn.dataset.days));
            targetEl.value = val;
            if (textEl) textEl.value = formatIsoToDMY(val);
            if (targetId === 'rc-orig-date') {
              syncPlanDate(val);
            } else {
              planManuallyEdited = true;
            }
          };
        });
      });

      // Quick-tap Collection Source pills
      const srcInput = document.getElementById('rc-source');
      const srcChips = document.querySelectorAll('#rc-source-chips .chip-btn');
      srcChips.forEach((btn) => {
        btn.onclick = () => {
          srcInput.value = btn.dataset.src;
          srcChips.forEach((b) => b.classList.toggle('active', b === btn));
        };
      });

      // Optional details toggle
      document.getElementById('rc-toggle-opt').onclick = (e) => {
        const box = document.getElementById('rc-opt-box');
        const hidden = box.classList.toggle('hidden');
        e.target.textContent = hidden ? '+ Optional Details (Branch, Area, Images, Notes)' : '− Hide Optional Details';
      };

      const checkDup = async () => {
        const bankName = document.getElementById('rc-bank').value;
        const chqNum = document.getElementById('rc-num').value.trim();
        const warnBox = document.getElementById('dup-warning-box');
        if (!bankName || !chqNum) {
          warnBox.classList.add('hidden');
          return;
        }
        const { data: dups } = await supabase.rpc('check_duplicate_cheque', {
          p_bank_name: bankName,
          p_cheque_number: chqNum,
        });
        if (dups && dups.length > 0) {
          warnBox.classList.remove('hidden');
          warnBox.innerHTML = `
            <strong>Duplicate Cheque Warning:</strong> Found ${dups.length} existing record(s) for ${escapeHtml(bankName)} #${escapeHtml(chqNum)}:
            ${dups.map((d) => `<div><code>${escapeHtml(d.internal_ref)}</code> — ${escapeHtml(d.issuer_name)} (${formatLKR(d.amount)}, ${escapeHtml(d.status)})</div>`).join('')}
            <div class="form-group" style="margin-top:8px;">
              <label class="form-label">Authorized Override Reason (required to proceed):</label>
              <input class="input" id="dup-override-input" placeholder="Explain why this duplicate is legitimate..." />
            </div>
          `;
          duplicateConfirmed = true;
        } else {
          warnBox.classList.add('hidden');
          duplicateConfirmed = false;
        }
      };

      document.getElementById('rc-num').addEventListener('blur', checkDup);
      document.getElementById('rc-bank').addEventListener('change', checkDup);

      document.getElementById('rc-save').onclick = () => withSaveState(document.getElementById('rc-save'), async () => {
        try {
          const bankSel = document.getElementById('rc-bank');
          const bankOpt = bankSel.options[bankSel.selectedIndex];
          const areaSel = document.getElementById('rc-area');
          const areaOpt = areaSel.options[areaSel.selectedIndex];
          const routeSel = document.getElementById('rc-route');
          const routeOpt = routeSel.options[routeSel.selectedIndex];

          const chqNum = document.getElementById('rc-num').value.trim();
          const amount = parseCommaNumber(document.getElementById('rc-amt').value);
          const origDate = document.getElementById('rc-orig-date').value;
          const recvDate = document.getElementById('rc-recv-date').value;
          const source = document.getElementById('rc-source').value;
          const recBy = document.getElementById('rc-rec-by').value.trim();

          if (!chqNum || !amount || amount <= 0 || !origDate || !recvDate || !recBy) {
            throw new Error('Please fill all required fields (*).');
          }

          await checkDup();
          if (duplicateConfirmed) {
            duplicateOverrideReason = document.getElementById('dup-override-input')?.value?.trim() || '';
            if (!duplicateOverrideReason) {
              throw new Error('Duplicate cheque detected. Enter an authorized override reason to proceed.');
            }
          }

          const isDirect = source === 'direct_company';

          const { data: created, error } = await supabase
            .from('cheques')
            .insert({
              customer_id: null,
              issuer_name: `${bankSel.value} #${chqNum}`,
              contact_number: null,
              order_id: document.getElementById('rc-order').value || null,
              bank_id: bankOpt?.dataset?.id || null,
              bank_name: bankSel.value,
              bank_branch: document.getElementById('rc-branch').value.trim() || null,
              cheque_number: chqNum,
              amount,
              original_cheque_date: origDate,
              current_cheque_date: origDate,
              date_received: recvDate,
              planned_deposit_date: document.getElementById('rc-plan-date').value || null,
              collection_source: source,
              salesperson_id: document.getElementById('rc-sp').value || null,
              received_by_name: recBy,
              received_by_user_id: appState.user.id,
              collection_area_id: areaSel.value || null,
              collection_area_name: areaOpt?.dataset?.name || null,
              town: document.getElementById('rc-town').value.trim() || null,
              customer_shop: null,
              route_id: routeSel.value || null,
              route_name: routeOpt?.dataset?.name || null,
              status: isDirect ? 'received_by_company' : 'with_salesperson',
              physical_holder_type: isDirect ? 'company_office' : 'salesperson',
              physical_holder_name: recBy,
              physical_holder_user_id: appState.user.id,
              duplicate_override: duplicateConfirmed,
              duplicate_override_reason: duplicateOverrideReason || null,
              notes: document.getElementById('rc-notes').value.trim() || null,
              client_tx_id: generateClientTxId(),
              created_by: appState.user.id,
            })
            .select()
            .single();

          if (error) throw error;

          // Record collection event
          await supabase.from('collection_records').insert({
            cheque_id: created.id,
            collection_source: source,
            salesperson_id: created.salesperson_id,
            collected_by_name: recBy,
            area_name: created.collection_area_name,
            town: created.town,
            route_name: created.route_name,
            created_by: appState.user.id,
          });

          // Upload private documents if provided
          const front = document.getElementById('rc-front').files[0];
          const back = document.getElementById('rc-back').files[0];
          const sup = document.getElementById('rc-sup').files[0];
          if (front && hasPerm('document_upload')) await uploadPrivateDocument({ file: front, chequeId: created.id, documentType: 'cheque_front' });
          if (back && hasPerm('document_upload')) await uploadPrivateDocument({ file: back, chequeId: created.id, documentType: 'cheque_back' });
          if (sup && hasPerm('document_upload')) await uploadPrivateDocument({ file: sup, chequeId: created.id, documentType: 'supporting_doc' });

          closeModal();
          showToast(`Cheque ${created.internal_ref} registered.`, 'success');
          onSaved();
        } catch (err) {
          showToast(err.message, 'error');
          throw err;
        }
      });
    },
  });
}

export async function openChequeDetailModal(chequeId, onChanged, refs = null) {
  const [{ data: chq, error }, { data: dateHist }, { data: statusHist }, { data: handovers }, { data: docs }] =
    await Promise.all([
      supabase.from('cheques').select('*, orders(order_reference), salespeople(name)').eq('id', chequeId).single(),
      supabase.from('cheque_date_history').select('*').eq('cheque_id', chequeId).order('changed_at', { ascending: false }),
      supabase.from('cheque_status_history').select('*').eq('cheque_id', chequeId).order('changed_at', { ascending: false }),
      supabase.from('handover_records').select('*').eq('cheque_id', chequeId).order('created_at', { ascending: false }),
      supabase.from('documents').select('*').eq('cheque_id', chequeId).order('uploaded_at', { ascending: false }),
    ]);

  if (error || !chq) {
    showToast(error?.message || 'Cheque not found or access denied.', 'error');
    return;
  }

  const qrSvg = generateQrSvg(chq.internal_ref, 110);

  openModal({
    title: `Cheque Full Details — ${chq.internal_ref}`,
    bodyHtml: `
      <div style="display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:14px;">
        <div style="flex:1;min-width:240px;">
          <div style="font-size:18px;font-weight:700;">${escapeHtml(chq.bank_name)} ${chq.bank_branch ? `(${escapeHtml(chq.bank_branch)})` : ''} — #${escapeHtml(chq.cheque_number)}</div>
          <div style="margin-top:4px;">Amount: <strong>${formatLKR(chq.amount)}</strong> • Status: ${renderBadge(chq.status)}</div>
          <div style="margin-top:4px;">Deposited Amount: <strong>${formatLKR(chq.deposited_amount || 0)}</strong></div>
        </div>
        <div style="text-align:center;">
          ${qrSvg}
          <div class="font-mono" style="font-size:10px;">${escapeHtml(chq.internal_ref)}</div>
        </div>
      </div>

      <div class="card">
        <h4 class="card-title" style="margin-bottom:8px;">Complete Cheque Information</h4>
        <div class="grid-2" style="font-size:13px;gap:8px;">
          <div><strong>Internal Ref:</strong> <span class="font-mono">${escapeHtml(chq.internal_ref)}</span></div>
          <div><strong>Cheque Number:</strong> ${escapeHtml(chq.cheque_number)}</div>
          <div><strong>Bank & Branch:</strong> ${escapeHtml(chq.bank_name)} ${chq.bank_branch ? `/ ${escapeHtml(chq.bank_branch)}` : ''}</div>
          <div><strong>Amount:</strong> ${formatLKR(chq.amount)}</div>
          <div><strong>Contact Number:</strong> ${escapeHtml(chq.contact_number || '-')}</div>
          <div><strong>Linked Order:</strong> ${escapeHtml(chq.orders?.order_reference || '-')}</div>
          <div><strong>Original Cheque Date:</strong> ${escapeHtml(chq.original_cheque_date)}</div>
          <div><strong>Current Cheque Date:</strong> ${escapeHtml(chq.current_cheque_date)}</div>
          <div><strong>Date Received:</strong> ${escapeHtml(chq.date_received)}</div>
          <div><strong>Planned Deposit Date:</strong> ${escapeHtml(chq.planned_deposit_date || '-')}</div>
          <div><strong>Actual Deposit Date:</strong> ${escapeHtml(chq.actual_deposit_date || '-')}</div>
          <div><strong>Cleared Date:</strong> ${escapeHtml(chq.cleared_date || '-')}</div>
          <div><strong>Collection Source:</strong> ${escapeHtml(sourceLabel(chq.collection_source, appState.companySettings))}</div>
          <div><strong>Salesperson:</strong> ${escapeHtml(chq.salespeople?.name || '-')}</div>
          <div><strong>Physically Received By:</strong> ${escapeHtml(chq.received_by_name || '-')}</div>
          <div><strong>Current Physical Holder:</strong> ${escapeHtml(chq.physical_holder_type.replace(/_/g, ' '))} (${escapeHtml(chq.physical_holder_name || '-')})</div>
          <div><strong>Collection Area:</strong> ${escapeHtml(chq.collection_area_name || '-')}</div>
          <div><strong>Town:</strong> ${escapeHtml(chq.town || '-')}</div>
          <div><strong>Route:</strong> ${escapeHtml(chq.route_name || '-')}</div>
          <div><strong>Registered At:</strong> ${escapeHtml(formatDateTimeColombo(chq.created_at))}</div>
          <div><strong>Last Updated:</strong> ${escapeHtml(formatDateTimeColombo(chq.updated_at))}</div>
          <div><strong>Reference / Label:</strong> ${escapeHtml(chq.issuer_name || '-')}</div>
          ${chq.duplicate_override ? `<div style="grid-column:1/-1;"><strong>Duplicate Override Reason:</strong> ${escapeHtml(chq.duplicate_override_reason || '-')}</div>` : ''}
          ${chq.cancellation_reason ? `<div style="grid-column:1/-1;color:var(--danger);"><strong>Cancellation Reason:</strong> ${escapeHtml(chq.cancellation_reason)}</div>` : ''}
          <div style="grid-column:1/-1;"><strong>Notes:</strong> ${escapeHtml(chq.notes || '-')}</div>
        </div>
      </div>

      <div class="toolbar">
        <button class="btn btn-sm" id="btn-print-receipt">Print Receipt</button>
        ${hasPerm('cheque_edit') ? `<button class="btn btn-sm btn-primary" id="btn-edit-chq">Edit Cheque</button>` : ''}
        ${hasPerm('cheque_date_change') && chq.status !== 'cancelled' ? `<button class="btn btn-sm" id="btn-change-date">Change Cheque / Deposit Date</button>` : ''}
        ${hasPerm('cheque_cancel') && chq.status !== 'cancelled' ? `<button class="btn btn-sm btn-danger" id="btn-cancel-chq">Cancel Cheque</button>` : ''}
        ${(appState.isOwner || hasPerm('cheque_cancel')) ? `<button class="btn btn-sm btn-danger" id="btn-delete-chq">Delete Cheque</button>` : ''}
      </div>

      <div class="card">
        <h4 class="card-title">Date Change History</h4>
        ${(dateHist || []).map((h) => `
          <div style="padding:6px 0;border-bottom:1px solid var(--border-color);font-size:12px;">
            <strong>${escapeHtml(h.change_type.replace(/_/g, ' '))}</strong>: ${escapeHtml(h.previous_date)} → ${escapeHtml(h.new_date)}
            (${escapeHtml(h.reason)}) • ${escapeHtml(formatDateTimeColombo(h.changed_at))}
          </div>
        `).join('') || '<div class="text-muted">No date changes recorded.</div>'}
      </div>

      <div class="card">
        <h4 class="card-title">Handover History</h4>
        ${(handovers || []).map((h) => `
          <div style="padding:6px 0;border-bottom:1px solid var(--border-color);font-size:12px;">
            ${escapeHtml(h.from_holder_name)} → ${escapeHtml(h.to_holder_name)} on ${escapeHtml(h.handover_date)} ${escapeHtml(h.handover_time)} (${escapeHtml(h.location || '-')})
          </div>
        `).join('') || '<div class="text-muted">No handovers recorded.</div>'}
      </div>

      <div class="card">
        <h4 class="card-title">Status Timeline</h4>
        ${(statusHist || []).map((s) => `
          <div style="padding:5px 0;border-bottom:1px solid var(--border-color);font-size:12px;">
            ${renderBadge(s.new_status)} ${escapeHtml(s.reason || '')} • ${escapeHtml(formatDateTimeColombo(s.changed_at))}
          </div>
        `).join('')}
      </div>

      <div class="card">
        <h4 class="card-title">Private Documents</h4>
        ${(docs || []).map((d) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border-color);font-size:12px;">
            <span>${escapeHtml(d.document_type.replace(/_/g, ' '))} — ${escapeHtml(d.file_name)}</span>
            ${hasPerm('document_download') ? `<button class="btn btn-sm" data-doc-path="${escapeHtml(d.storage_path)}">View</button>` : ''}
          </div>
        `).join('') || '<div class="text-muted">No documents uploaded.</div>'}
      </div>
    `,
    onMount: () => {
      document.getElementById('btn-print-receipt').onclick = async () => {
        const { data: rcpt } = await supabase.rpc('gen_receipt_number');
        printCustomerChequeReceipt(chq, rcpt);
      };

      document.querySelectorAll('[data-doc-path]').forEach((b) => {
        b.onclick = async () => {
          try {
            const url = await getSignedDocumentUrl(b.dataset.docPath);
            window.open(url, '_blank', 'noopener');
          } catch (err) {
            showToast(err.message, 'error');
          }
        };
      });

      const editBtn = document.getElementById('btn-edit-chq');
      if (editBtn) {
        editBtn.onclick = async () => {
          let loadedRefs = refs;
          if (!loadedRefs) {
            const [{ data: banks }, { data: areas }, { data: routes }, { data: salespeople }, { data: orders }] = await Promise.all([
              supabase.from('banks').select('*').eq('is_active', true).order('name'),
              supabase.from('areas').select('*').eq('is_active', true).order('name'),
              supabase.from('routes').select('*').eq('is_active', true).order('name'),
              supabase.from('salespeople').select('*').eq('is_active', true),
              supabase.from('orders').select('id, order_reference, order_amount').order('order_date', { ascending: false }),
            ]);
            loadedRefs = { banks: banks || [], areas: areas || [], routes: routes || [], salespeople: salespeople || [], orders: orders || [] };
          }
          openEditChequeModal(chq, loadedRefs, onChanged);
        };
      }

      const delBtn = document.getElementById('btn-delete-chq');
      if (delBtn) {
        delBtn.onclick = () => deleteChequeRecord(chq, () => { closeModal(); if (onChanged) onChanged(); });
      }

      const chgBtn = document.getElementById('btn-change-date');
      if (chgBtn) {
        chgBtn.onclick = () => openDateChangeModal(chq, () => openChequeDetailModal(chq.id, onChanged, refs));
      }

      const cancelBtn = document.getElementById('btn-cancel-chq');
      if (cancelBtn) {
        cancelBtn.onclick = async () => {
          const reason = prompt('Enter mandatory cancellation reason:');
          if (!reason || !reason.trim()) return;
          const ok = await confirmAction('Cancel Cheque', `Cancel ${chq.internal_ref}? Cancelled records are preserved in audit history.`);
          if (!ok) return;
          const { error: updErr } = await supabase
            .from('cheques')
            .update({
              status: 'cancelled',
              cancelled_at: new Date().toISOString(),
              cancelled_by: appState.user.id,
              cancellation_reason: reason.trim(),
            })
            .eq('id', chq.id);
          if (updErr) showToast(updErr.message, 'error');
          else {
            showToast('Cheque cancelled.', 'success');
            closeModal();
            if (onChanged) onChanged();
          }
        };
      }
    },
  });
}

function openDateChangeModal(chq, onDone) {
  openModal({
    title: `Change Date — ${chq.internal_ref}`,
    bodyHtml: `
      <div class="form-group">
        <label class="form-label">Change Type</label>
        <select id="dc-type">
          <option value="cheque_date">Cheque Date (Postponed)</option>
          <option value="planned_deposit_date">Planned Deposit Date</option>
        </select>
      </div>
      <div class="form-group"><label class="form-label">New Date *</label><input type="date" class="input" id="dc-date" value="${escapeHtml(chq.current_cheque_date)}" /></div>
      <div class="form-group"><label class="form-label">Reason *</label><textarea id="dc-reason" required placeholder="Customer requested postponement..."></textarea></div>
      <div class="form-group"><label class="form-label">Supporting Document (Optional)</label><input type="file" id="dc-file" accept="image/*,application/pdf" /></div>
    `,
    footerHtml: `<button class="btn" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-primary" id="dc-save">Save Date Change</button>`,
    onMount: () => {
      document.getElementById('dc-save').onclick = () => withSaveState(document.getElementById('dc-save'), async () => {
        try {
          const type = document.getElementById('dc-type').value;
          const newDate = document.getElementById('dc-date').value;
          const reason = document.getElementById('dc-reason').value.trim();
          if (!newDate || !reason) throw new Error('New date and reason are required.');

          const prevDate = type === 'cheque_date' ? chq.current_cheque_date : (chq.planned_deposit_date || chq.current_cheque_date);
          let docId = null;
          const file = document.getElementById('dc-file').files[0];
          if (file && hasPerm('document_upload')) {
            const doc = await uploadPrivateDocument({ file, chequeId: chq.id, documentType: 'date_change_doc', notes: reason });
            docId = doc?.id || null;
          }

          const { error: histErr } = await supabase.from('cheque_date_history').insert({
            cheque_id: chq.id,
            change_type: type,
            previous_date: prevDate,
            new_date: newDate,
            reason,
            approval_status: 'approved',
            approved_by: appState.user.id,
            approved_at: new Date().toISOString(),
            supporting_doc_id: docId,
            changed_by: appState.user.id,
          });
          if (histErr) throw histErr;

          const patch = type === 'cheque_date' ? { current_cheque_date: newDate } : { planned_deposit_date: newDate };
          const { error: chqErr } = await supabase.from('cheques').update(patch).eq('id', chq.id);
          if (chqErr) throw chqErr;

          showToast('Date change recorded.', 'success');
          onDone();
        } catch (err) {
          showToast(err.message, 'error');
          throw err;
        }
      });
    },
  });
}

function openEditChequeModal(chq, refs, onSaved) {
  openModal({
    title: `Edit Cheque — ${chq.internal_ref}`,
    bodyHtml: `
      <div class="form-grid">
        <div class="form-group"><label class="form-label">Internal Ref (Locked)</label><input class="input" disabled value="${escapeHtml(chq.internal_ref)}" /></div>
        <div class="form-group"><label class="form-label">Original Cheque Date (Locked)</label><input class="input" disabled value="${escapeHtml(chq.original_cheque_date)}" /></div>
        <div class="form-group">
          <label class="form-label">Bank Name *</label>
          <select id="ec-bank">
            ${(refs.banks || []).map((b) => `<option value="${escapeHtml(b.name)}" data-id="${b.id}" ${chq.bank_name === b.name ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Bank Branch</label><input class="input" id="ec-branch" value="${escapeHtml(chq.bank_branch || '')}" /></div>
        <div class="form-group"><label class="form-label">Cheque Number *</label><input class="input" id="ec-num" value="${escapeHtml(chq.cheque_number)}" /></div>
        <div class="form-group"><label class="form-label">Cheque Amount (LKR) *</label><input type="text" inputmode="decimal" class="input" id="ec-amt" value="${escapeHtml(chq.amount)}" /></div>
        <div class="form-group"><label class="form-label">Current Cheque Date *</label><input type="date" class="input" id="ec-curr-date" value="${escapeHtml(chq.current_cheque_date)}" /></div>
        <div class="form-group"><label class="form-label">Date Received *</label><input type="date" class="input" id="ec-recv-date" value="${escapeHtml(chq.date_received)}" /></div>
        <div class="form-group"><label class="form-label">Planned Deposit Date</label><input type="date" class="input" id="ec-plan-date" value="${escapeHtml(chq.planned_deposit_date || '')}" /></div>
        <div class="form-group"><label class="form-label">Contact Number</label><input class="input" id="ec-phone" value="${escapeHtml(chq.contact_number || '')}" /></div>
        <div class="form-group">
          <label class="form-label">Collection Source</label>
          <select id="ec-source">
            <option value="salesperson_1" ${chq.collection_source === 'salesperson_1' ? 'selected' : ''}>${escapeHtml(appState.companySettings.salesperson_1_label)}</option>
            <option value="salesperson_2" ${chq.collection_source === 'salesperson_2' ? 'selected' : ''}>${escapeHtml(appState.companySettings.salesperson_2_label)}</option>
            <option value="direct_company" ${chq.collection_source === 'direct_company' ? 'selected' : ''}>Direct Company Collection</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Salesperson</label>
          <select id="ec-sp">
            <option value="">-- None --</option>
            ${(refs.salespeople || []).map((s) => `<option value="${s.id}" ${chq.salesperson_id === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Physically Received By *</label><input class="input" id="ec-rec-by" value="${escapeHtml(chq.received_by_name)}" /></div>
        <div class="form-group">
          <label class="form-label">Collection Area</label>
          <select id="ec-area">
            <option value="">-- Select Area --</option>
            ${(refs.areas || []).map((a) => `<option value="${a.id}" data-name="${escapeHtml(a.name)}" ${chq.collection_area_id === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label class="form-label">Town</label><input class="input" id="ec-town" value="${escapeHtml(chq.town || '')}" /></div>
        <div class="form-group">
          <label class="form-label">Route</label>
          <select id="ec-route">
            <option value="">-- Select Route --</option>
            ${(refs.routes || []).map((r) => `<option value="${r.id}" data-name="${escapeHtml(r.name)}" ${chq.route_id === r.id ? 'selected' : ''}>${escapeHtml(r.route_code)} - ${escapeHtml(r.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="grid-column:1/-1;"><label class="form-label">Notes</label><textarea id="ec-notes">${escapeHtml(chq.notes || '')}</textarea></div>
      </div>
    `,
    footerHtml: `<button class="btn" onclick="document.getElementById('modal-close-btn').click()">Cancel</button><button class="btn btn-primary" id="ec-save">Save Changes</button>`,
    onMount: () => {
      wireCommaAmountInput(document.getElementById('ec-amt'));
      document.getElementById('ec-save').onclick = () => withSaveState(document.getElementById('ec-save'), async () => {
        try {
          const bankSel = document.getElementById('ec-bank');
          const bankOpt = bankSel.options[bankSel.selectedIndex];
          const areaSel = document.getElementById('ec-area');
          const areaOpt = areaSel.options[areaSel.selectedIndex];
          const routeSel = document.getElementById('ec-route');
          const routeOpt = routeSel.options[routeSel.selectedIndex];
          const chqNum = document.getElementById('ec-num').value.trim();
          const amt = parseCommaNumber(document.getElementById('ec-amt').value);
          const recBy = document.getElementById('ec-rec-by').value.trim();

          if (!chqNum || !amt || amt <= 0 || !recBy) {
            throw new Error('Bank, Cheque Number, valid Amount, and Received By are required.');
          }

          let query = supabase
            .from('cheques')
            .update({
              bank_id: bankOpt?.dataset?.id || null,
              bank_name: bankSel.value,
              bank_branch: document.getElementById('ec-branch').value.trim() || null,
              cheque_number: chqNum,
              amount: amt,
              current_cheque_date: document.getElementById('ec-curr-date').value,
              date_received: document.getElementById('ec-recv-date').value,
              planned_deposit_date: document.getElementById('ec-plan-date').value || null,
              contact_number: document.getElementById('ec-phone').value.trim() || null,
              collection_source: document.getElementById('ec-source').value,
              salesperson_id: document.getElementById('ec-sp').value || null,
              received_by_name: recBy,
              collection_area_id: areaSel.value || null,
              collection_area_name: areaOpt?.dataset?.name || null,
              town: document.getElementById('ec-town').value.trim() || null,
              route_id: routeSel.value || null,
              route_name: routeOpt?.dataset?.name || null,
              notes: document.getElementById('ec-notes').value.trim() || null,
            })
            .eq('id', chq.id);

          if (chq.row_version !== undefined && chq.row_version !== null) {
            query = query.eq('row_version', chq.row_version);
          }

          const { data: updated, error } = await query.select().maybeSingle();
          if (error) throw error;
          if (!updated) throw new Error('Conflict detected: This cheque was updated on another device. Please refresh and try again.');

          closeModal();
          showToast(`Cheque ${chq.internal_ref} updated.`, 'success');
          if (onSaved) onSaved();
        } catch (err) {
          showToast(err.message, 'error');
          throw err;
        }
      });
    },
  });
}

async function deleteChequeRecord(chq, onDeleted) {
  const ok = await confirmAction(
    'Delete Cheque',
    `Permanently delete ${chq.internal_ref} (${chq.bank_name} #${chq.cheque_number}, ${formatLKR(chq.amount)})?`
  );
  if (!ok) return;

  const { data, error } = await supabase.from('cheques').delete().eq('id', chq.id).select();
  if (error) {
    showToast(error.message, 'error');
    return;
  }
  if (!data || data.length === 0) {
    showToast('Delete blocked by database security policy. Run 007_cheque_delete_policy.sql in Supabase SQL Editor as Owner, or use Cancel Cheque.', 'warning', 6000);
    return;
  }
  showToast(`Cheque ${chq.internal_ref} deleted.`, 'success');
  if (onDeleted) onDeleted();
}
