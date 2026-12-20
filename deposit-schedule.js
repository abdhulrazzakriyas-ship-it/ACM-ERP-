// ATASO BOOK INDUSTRIES - Deposit Schedule (Calendar + List, Asia/Colombo, Monday-Sunday, PDF/Excel)
import { appState, supabase } from './supabase-client.js';
import { addDays, colomboToday, escapeHtml, formatLKR, getMonthRange, getWeekRangeMondayToSunday, sourceLabel } from './format.js';
import { renderCalendar } from './calendar.js';
import { renderBadge, renderEmpty } from './ui.js';
import { exportReportToPdf } from './export-pdf.js';
import { exportToExcel } from './export-excel.js';

export async function renderDepositSchedule(container) {
  container.innerHTML = `<div class="card">Loading deposit schedule...</div>`;
  const today = colomboToday();
  const { data: cheques, error } = await supabase
    .from('cheques')
    .select('*')
    .neq('status', 'cancelled')
    .order('planned_deposit_date', { ascending: true });

  if (error) {
    container.innerHTML = `<div class="card">Error: ${escapeHtml(error.message)}</div>`;
    return;
  }

  // Exclude replaced originals from expected deposits to prevent double counting
  const all = (cheques || []).filter((c) => c.status !== 'replaced');

  let period = 'today';
  let viewMode = 'list';
  let customFrom = today;
  let customTo = today;
  let selectedDate = today;
  let calYear = Number(today.slice(0, 4));
  let calMonth = Number(today.slice(5, 7)) - 1;

  const getRange = () => {
    if (period === 'today') return { start: today, end: today };
    if (period === 'tomorrow') { const t = addDays(today, 1); return { start: t, end: t }; }
    if (period === 'this_week') return getWeekRangeMondayToSunday(today, 0);
    if (period === 'next_week') return getWeekRangeMondayToSunday(today, 1);
    if (period === 'this_month') return getMonthRange(today, 0);
    if (period === 'next_month') return getMonthRange(today, 1);
    if (period === 'date') return { start: selectedDate, end: selectedDate };
    return { start: customFrom, end: customTo };
  };

  const draw = () => {
    const range = getRange();
    const filtered = all.filter((c) => c.planned_deposit_date && c.planned_deposit_date >= range.start && c.planned_deposit_date <= range.end);

    const sumBy = (fn) => filtered.filter(fn).reduce((s, c) => s + Number(c.amount || 0), 0);
    const pendingDepVal = sumBy((c) => ['registered', 'with_salesperson', 'received_by_company', 'scheduled_deposit'].includes(c.status));
    const depositedVal = sumBy((c) => ['deposited', 'pending_clearance', 'cleared'].includes(c.status));
    const pendingClrVal = sumBy((c) => ['deposited', 'pending_clearance'].includes(c.status));
    const clearedVal = sumBy((c) => c.status === 'cleared');
    const returnedVal = sumBy((c) => c.status === 'returned');

    container.innerHTML = `
      <div class="toolbar">
        <select id="ds-period" style="max-width:180px;">
          <option value="today" ${period === 'today' ? 'selected' : ''}>Today (${today})</option>
          <option value="tomorrow" ${period === 'tomorrow' ? 'selected' : ''}>Tomorrow</option>
          <option value="this_week" ${period === 'this_week' ? 'selected' : ''}>This Week (Mon–Sun)</option>
          <option value="next_week" ${period === 'next_week' ? 'selected' : ''}>Next Week (Mon–Sun)</option>
          <option value="this_month" ${period === 'this_month' ? 'selected' : ''}>This Month</option>
          <option value="next_month" ${period === 'next_month' ? 'selected' : ''}>Next Month</option>
          <option value="custom" ${period === 'custom' ? 'selected' : ''}>Custom Range</option>
          ${period === 'date' ? `<option value="date" selected>Selected: ${selectedDate}</option>` : ''}
        </select>
        ${period === 'custom' ? `<input type="date" id="ds-from" class="input" style="max-width:150px;" value="${customFrom}" /><input type="date" id="ds-to" class="input" style="max-width:150px;" value="${customTo}" />` : ''}
        <button class="btn ${viewMode === 'list' ? 'btn-primary' : ''}" id="ds-view-list">List View</button>
        <button class="btn ${viewMode === 'calendar' ? 'btn-primary' : ''}" id="ds-view-cal">Calendar View</button>
        <button class="btn" id="ds-pdf">Export PDF</button>
        <button class="btn" id="ds-excel">Export Excel</button>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-label">Scheduled (${range.start} to ${range.end})</div><div class="kpi-value">${filtered.length} chq</div><div class="kpi-sub">${formatLKR(sumBy(() => true))}</div></div>
        <div class="kpi-card"><div class="kpi-label">Pending Deposit</div><div class="kpi-value">${formatLKR(pendingDepVal)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Deposited</div><div class="kpi-value">${formatLKR(depositedVal)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Pending Clearance</div><div class="kpi-value">${formatLKR(pendingClrVal)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Cleared</div><div class="kpi-value">${formatLKR(clearedVal)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Returned</div><div class="kpi-value">${formatLKR(returnedVal)}</div></div>
      </div>

      <div id="ds-cal-box" class="${viewMode === 'calendar' ? '' : 'hidden'}"></div>
      <div id="ds-list-box">
        ${filtered.length === 0 ? renderEmpty('No cheques scheduled in this period.') : `
          <div class="card">
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Cheque #</th><th>Customer</th><th>Bank</th><th class="text-right">Amount</th>
                    <th>Orig Date</th><th>Curr Date</th><th>Planned Dep</th><th>Actual Dep</th>
                    <th>Source</th><th>Route / Area</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered.map((c) => `
                    <tr>
                      <td><strong>${escapeHtml(c.cheque_number)}</strong><div class="font-mono text-muted" style="font-size:11px;">${escapeHtml(c.internal_ref)}</div></td>
                      <td>${escapeHtml(c.issuer_name)}</td>
                      <td>${escapeHtml(c.bank_name)}</td>
                      <td class="text-right">${formatLKR(c.amount)}</td>
                      <td>${escapeHtml(c.original_cheque_date)}</td>
                      <td>${escapeHtml(c.current_cheque_date)}</td>
                      <td>${escapeHtml(c.planned_deposit_date || '-')}</td>
                      <td>${escapeHtml(c.actual_deposit_date || '-')}</td>
                      <td>${escapeHtml(sourceLabel(c.collection_source, appState.companySettings))}</td>
                      <td>${escapeHtml([c.route_name, c.collection_area_name].filter(Boolean).join(' / ') || '-')}</td>
                      <td>${renderBadge(c.status)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `}
      </div>
    `;

    container.querySelector('#ds-period').onchange = (e) => { period = e.target.value; draw(); };
    if (period === 'custom') {
      container.querySelector('#ds-from').onchange = (e) => { customFrom = e.target.value; draw(); };
      container.querySelector('#ds-to').onchange = (e) => { customTo = e.target.value; draw(); };
    }
    container.querySelector('#ds-view-list').onclick = () => { viewMode = 'list'; draw(); };
    container.querySelector('#ds-view-cal').onclick = () => { viewMode = 'calendar'; draw(); };

    if (viewMode === 'calendar') {
      const byDate = new Map();
      for (const c of all) {
        if (!c.planned_deposit_date) continue;
        const arr = byDate.get(c.planned_deposit_date) || [];
        arr.push(c);
        byDate.set(c.planned_deposit_date, arr);
      }
      renderCalendar(container.querySelector('#ds-cal-box'), {
        year: calYear,
        month: calMonth,
        chequesByDate: byDate,
        selectedDate,
        onSelectDate: (d) => { selectedDate = d; period = 'date'; draw(); },
        onMonthChange: (delta) => {
          const d = new Date(Date.UTC(calYear, calMonth + delta, 1));
          calYear = d.getUTCFullYear();
          calMonth = d.getUTCMonth();
          draw();
        },
      });
    }

    const exportCols = [
      { key: 'internal_ref', label: 'Ref' },
      { key: 'cheque_number', label: 'Cheque #' },
      { key: 'issuer_name', label: 'Customer' },
      { key: 'bank_name', label: 'Bank' },
      { key: 'amount', label: 'Amount', type: 'number', align: 'right', format: (v) => formatLKR(v) },
      { key: 'current_cheque_date', label: 'Cheque Date' },
      { key: 'planned_deposit_date', label: 'Planned Deposit' },
      { key: 'actual_deposit_date', label: 'Actual Deposit' },
      { key: 'status', label: 'Status' },
    ];
    container.querySelector('#ds-pdf').onclick = () =>
      exportReportToPdf({ title: 'Deposit Schedule', filtersText: `${range.start} to ${range.end}`, columns: exportCols, rows: filtered });
    container.querySelector('#ds-excel').onclick = () =>
      exportToExcel({ filename: `deposit-schedule-${range.start}`, sheetName: 'DepositSchedule', columns: exportCols, rows: filtered });
  };
  draw();
}
