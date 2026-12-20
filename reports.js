// ATASO BOOK INDUSTRIES - All 25 Reports + Filters + PDF/Excel/A4 Print
import { appState, hasPerm, supabase } from './supabase-client.js';
import { colomboToday, escapeHtml, formatLKR, getMonthRange, getWeekRangeMondayToSunday, sourceLabel } from './format.js';
import { exportReportToPdf } from './export-pdf.js';
import { exportToExcel } from './export-excel.js';
import { renderBadge, renderEmpty, showToast } from './ui.js';

const REPORT_TYPES = [
  { id: 'sp1', label: '1. Salesperson 1 Report' },
  { id: 'sp2', label: '2. Salesperson 2 Report' },
  { id: 'direct', label: '3. Direct Company Collection Report' },
  { id: 'customer', label: '4. Customer-wise Report' },
  { id: 'area', label: '5. Area-wise Report' },
  { id: 'route', label: '6. Route-wise Report' },
  { id: 'bank', label: '7. Bank-wise Report' },
  { id: 'daily_col', label: '8. Daily Collection Report' },
  { id: 'weekly_col', label: '9. Weekly Collection Report' },
  { id: 'monthly_col', label: '10. Monthly Collection Report' },
  { id: 'upcoming_dep', label: '11. Upcoming Deposit Report' },
  { id: 'overdue_dep', label: '12. Overdue Deposit Report' },
  { id: 'deposited', label: '13. Deposited Cheque Report' },
  { id: 'pending_clr', label: '14. Pending Clearance Report' },
  { id: 'cleared', label: '15. Cleared Cheque Report' },
  { id: 'returned', label: '16. Returned Cheque Report' },
  { id: 'replacement', label: '17. Replacement Cheque Report' },
  { id: 'date_history', label: '18. Date-Change History Report' },
  { id: 'handover_history', label: '19. Handover History Report' },
  { id: 'reconciliation', label: '20. Bank Reconciliation Report' },
  { id: 'cancelled', label: '21. Cancelled Cheque Report' },
  { id: 'cust_outstanding', label: '22. Customer Outstanding Statement' },
  { id: 'deposit_batch', label: '23. Deposit Batch Report' },
  { id: 'daily_summary', label: '24. Daily Collection Summary' },
  { id: 'monthly_summary', label: '25. Monthly Collection Summary' },
];

export async function renderReports(container) {
  container.innerHTML = `<div class="card">Loading reports engine...</div>`;
  const today = colomboToday();
  const week = getWeekRangeMondayToSunday(today, 0);
  const month = getMonthRange(today, 0);

  const [{ data: cheques }, { data: dateHist }, { data: handovers }, { data: recons }, { data: batches }, { data: banks }, { data: areas }, { data: routes }] =
    await Promise.all([
      supabase.from('cheques').select('*').order('date_received', { ascending: false }),
      supabase.from('cheque_date_history').select('*, cheques(internal_ref, cheque_number, issuer_name, amount)').order('changed_at', { ascending: false }),
      supabase.from('handover_records').select('*, cheques(internal_ref, cheque_number, issuer_name, amount)').order('created_at', { ascending: false }),
      supabase.from('bank_reconciliations').select('*, cheques(internal_ref, cheque_number, issuer_name)').order('created_at', { ascending: false }),
      supabase.from('deposit_batches').select('*').order('actual_deposit_date', { ascending: false }),
      supabase.from('banks').select('name').order('name'),
      supabase.from('areas').select('name').order('name'),
      supabase.from('routes').select('name').order('name'),
    ]);

  let reportId = 'sp1';
  let dateFrom = month.start;
  let dateTo = month.end;
  let filterBank = '';
  let filterArea = '';
  let filterRoute = '';
  let filterStatus = '';
  let filterChqNum = '';

  const buildDataset = () => {
    const baseCheques = (cheques || []).filter((c) => {
      if (filterBank && c.bank_name !== filterBank) return false;
      if (filterArea && c.collection_area_name !== filterArea) return false;
      if (filterRoute && c.route_name !== filterRoute) return false;
      if (filterStatus && c.status !== filterStatus) return false;
      if (filterChqNum && !c.cheque_number.includes(filterChqNum)) return false;
      return true;
    });

    const inRange = (d) => (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo);
    const chqCols = [
      { key: 'internal_ref', label: 'Ref' },
      { key: 'cheque_number', label: 'Cheque #' },
      { key: 'issuer_name', label: 'Customer' },
      { key: 'bank_name', label: 'Bank' },
      { key: 'amount', label: 'Amount (LKR)', type: 'number', align: 'right', format: (v) => formatLKR(v) },
      { key: 'current_cheque_date', label: 'Cheque Date' },
      { key: 'planned_deposit_date', label: 'Planned Dep' },
      { key: 'collection_source', label: 'Source', format: (v) => sourceLabel(v, appState.companySettings) },
      { key: 'status', label: 'Status' },
    ];

    if (reportId === 'date_history') {
      return {
        columns: [
          { key: 'ref', label: 'Cheque Ref' },
          { key: 'chq_num', label: 'Cheque #' },
          { key: 'customer', label: 'Customer' },
          { key: 'change_type', label: 'Type' },
          { key: 'previous_date', label: 'Previous Date' },
          { key: 'new_date', label: 'New Date' },
          { key: 'reason', label: 'Reason' },
        ],
        rows: (dateHist || []).map((h) => ({
          ref: h.cheques?.internal_ref,
          chq_num: h.cheques?.cheque_number,
          customer: h.cheques?.issuer_name,
          change_type: h.change_type,
          previous_date: h.previous_date,
          new_date: h.new_date,
          reason: h.reason,
        })),
      };
    }

    if (reportId === 'handover_history') {
      return {
        columns: [
          { key: 'ref', label: 'Cheque Ref' },
          { key: 'chq_num', label: 'Cheque #' },
          { key: 'from_holder_name', label: 'From' },
          { key: 'to_holder_name', label: 'To' },
          { key: 'handover_date', label: 'Date' },
          { key: 'location', label: 'Location' },
          { key: 'handover_status', label: 'Status' },
        ],
        rows: (handovers || []).map((h) => ({ ...h, ref: h.cheques?.internal_ref, chq_num: h.cheques?.cheque_number })),
      };
    }

    if (reportId === 'reconciliation') {
      return {
        columns: [
          { key: 'ref', label: 'Cheque Ref' },
          { key: 'chq_num', label: 'Cheque #' },
          { key: 'bank_name', label: 'Bank' },
          { key: 'deposit_reference', label: 'Deposit Ref' },
          { key: 'recorded_amount', label: 'Recorded', type: 'number', align: 'right', format: (v) => formatLKR(v) },
          { key: 'bank_statement_amount', label: 'Statement', type: 'number', align: 'right', format: (v) => (v !== null ? formatLKR(v) : '-') },
          { key: 'reconciliation_status', label: 'Status' },
        ],
        rows: (recons || []).map((r) => ({ ...r, ref: r.cheques?.internal_ref, chq_num: r.cheques?.cheque_number })),
      };
    }

    if (reportId === 'deposit_batch') {
      return {
        columns: [
          { key: 'batch_reference', label: 'Batch Ref' },
          { key: 'actual_deposit_date', label: 'Deposit Date' },
          { key: 'bank_name', label: 'Bank' },
          { key: 'total_amount', label: 'Total Amount', type: 'number', align: 'right', format: (v) => formatLKR(v) },
          { key: 'deposit_reference', label: 'Deposit Ref' },
          { key: 'deposited_by_name', label: 'Deposited By' },
        ],
        rows: batches || [],
      };
    }

    let rows = baseCheques;
    if (reportId === 'sp1') rows = rows.filter((c) => c.collection_source === 'salesperson_1' && c.status !== 'cancelled');
    else if (reportId === 'sp2') rows = rows.filter((c) => c.collection_source === 'salesperson_2' && c.status !== 'cancelled');
    else if (reportId === 'direct') rows = rows.filter((c) => c.collection_source === 'direct_company' && c.status !== 'cancelled');
    else if (reportId === 'daily_col' || reportId === 'daily_summary') rows = rows.filter((c) => c.date_received === today && c.status !== 'cancelled');
    else if (reportId === 'weekly_col') rows = rows.filter((c) => c.date_received >= week.start && c.date_received <= week.end && c.status !== 'cancelled');
    else if (reportId === 'monthly_col' || reportId === 'monthly_summary') rows = rows.filter((c) => c.date_received >= month.start && c.date_received <= month.end && c.status !== 'cancelled');
    else if (reportId === 'upcoming_dep') rows = rows.filter((c) => c.planned_deposit_date >= today && !['deposited', 'pending_clearance', 'cleared', 'returned', 'replaced', 'cancelled'].includes(c.status));
    else if (reportId === 'overdue_dep') rows = rows.filter((c) => c.planned_deposit_date && c.planned_deposit_date < today && !['deposited', 'pending_clearance', 'cleared', 'returned', 'replaced', 'cancelled'].includes(c.status));
    else if (reportId === 'deposited') rows = rows.filter((c) => ['deposited', 'pending_clearance', 'cleared'].includes(c.status));
    else if (reportId === 'pending_clr') rows = rows.filter((c) => ['deposited', 'pending_clearance'].includes(c.status));
    else if (reportId === 'cleared') rows = rows.filter((c) => c.status === 'cleared');
    else if (reportId === 'returned') rows = rows.filter((c) => ['returned', 'replaced'].includes(c.status));
    else if (reportId === 'replacement') rows = rows.filter((c) => c.is_replacement === true);
    else if (reportId === 'cancelled') rows = rows.filter((c) => c.status === 'cancelled');
    else if (reportId === 'cust_outstanding') rows = rows.filter((c) => !['cleared', 'cancelled', 'replaced'].includes(c.status));
    else rows = rows.filter((c) => inRange(c.date_received) && c.status !== 'cancelled');

    return { columns: chqCols, rows };
  };

  const draw = () => {
    const { columns, rows } = buildDataset();
    const hasAmount = columns.some((c) => c.key === 'amount');
    // Avoid double-counting replaced cheques in totals
    const totalVal = hasAmount
      ? rows.filter((r) => r.status !== 'replaced').reduce((s, r) => s + Number(r.amount || 0), 0)
      : 0;
    const reportTitle = REPORT_TYPES.find((r) => r.id === reportId)?.label || 'Report';

    container.innerHTML = `
      <div class="card">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Select Report (25 Available)</label>
            <select id="rep-type">${REPORT_TYPES.map((r) => `<option value="${r.id}" ${reportId === r.id ? 'selected' : ''}>${escapeHtml(r.label)}</option>`).join('')}</select>
          </div>
          <div class="form-group"><label class="form-label">From Date</label><input type="date" id="rep-from" class="input" value="${dateFrom}" /></div>
          <div class="form-group"><label class="form-label">To Date</label><input type="date" id="rep-to" class="input" value="${dateTo}" /></div>
          <div class="form-group"><label class="form-label">Bank</label><select id="rep-bank"><option value="">All Banks</option>${(banks || []).map((b) => `<option value="${escapeHtml(b.name)}" ${filterBank === b.name ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label">Area</label><select id="rep-area"><option value="">All Areas</option>${(areas || []).map((a) => `<option value="${escapeHtml(a.name)}" ${filterArea === a.name ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label">Route</label><select id="rep-route"><option value="">All Routes</option>${(routes || []).map((r) => `<option value="${escapeHtml(r.name)}" ${filterRoute === r.name ? 'selected' : ''}>${escapeHtml(r.name)}</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label">Cheque #</label><input class="input" id="rep-chqnum" value="${escapeHtml(filterChqNum)}" placeholder="Filter cheque #" /></div>
        </div>
        <div class="toolbar" style="margin-top:8px;margin-bottom:0;">
          ${hasPerm('pdf_export') ? `<button class="btn btn-primary" id="rep-pdf">Export PDF / A4 Print</button>` : ''}
          ${hasPerm('excel_export') ? `<button class="btn" id="rep-excel">Export Excel</button>` : ''}
          <span class="text-muted">Records: <strong>${rows.length}</strong>${hasAmount ? ` • Net Total (excl. replaced): <strong>${formatLKR(totalVal)}</strong>` : ''}</span>
        </div>
      </div>

      ${rows.length === 0 ? renderEmpty('No records match the selected report and filters.') : `
        <div class="card">
          <div class="table-wrap">
            <table>
              <thead><tr>${columns.map((c) => `<th class="${c.align === 'right' ? 'text-right' : ''}">${escapeHtml(c.label)}</th>`).join('')}</tr></thead>
              <tbody>
                ${rows.map((r) => `<tr>${columns.map((c) => `<td class="${c.align === 'right' ? 'text-right' : ''}">${c.key === 'status' ? renderBadge(r[c.key]) : escapeHtml(c.format ? c.format(r[c.key], r) : (r[c.key] ?? '-'))}</td>`).join('')}</tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `}
    `;

    container.querySelector('#rep-type').onchange = (e) => { reportId = e.target.value; draw(); };
    container.querySelector('#rep-from').onchange = (e) => { dateFrom = e.target.value; draw(); };
    container.querySelector('#rep-to').onchange = (e) => { dateTo = e.target.value; draw(); };
    container.querySelector('#rep-bank').onchange = (e) => { filterBank = e.target.value; draw(); };
    container.querySelector('#rep-area').onchange = (e) => { filterArea = e.target.value; draw(); };
    container.querySelector('#rep-route').onchange = (e) => { filterRoute = e.target.value; draw(); };
    container.querySelector('#rep-chqnum').onchange = (e) => { filterChqNum = e.target.value; draw(); };

    const pdfBtn = container.querySelector('#rep-pdf');
    if (pdfBtn) {
      pdfBtn.onclick = () => {
        supabase.from('audit_logs').insert({ user_id: appState.user.id, action: 'report_exported', entity_type: 'reports', record_reference: reportTitle });
        exportReportToPdf({
          title: reportTitle,
          filtersText: `${dateFrom} to ${dateTo}${filterBank ? ` | ${filterBank}` : ''}`,
          columns,
          rows,
          totalsRow: hasAmount ? { internal_ref: 'NET TOTAL', amount: formatLKR(totalVal) } : null,
        });
      };
    }

    const xlsBtn = container.querySelector('#rep-excel');
    if (xlsBtn) {
      xlsBtn.onclick = () => {
        supabase.from('audit_logs').insert({ user_id: appState.user.id, action: 'report_exported', entity_type: 'reports', record_reference: reportTitle });
        exportToExcel({ filename: `ataso-${reportId}-${today}`, sheetName: reportId, columns, rows });
        showToast('Excel file downloaded.', 'success');
      };
    }
  };
  draw();
}
