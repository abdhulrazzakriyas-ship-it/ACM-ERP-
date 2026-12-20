// ATASO BOOK INDUSTRIES - Professional A4 PDF / Print Report & Receipt Exporter
import { appState } from './supabase-client.js';
import { escapeHtml, formatDateTimeColombo, formatLKR } from './format.js';

export function exportReportToPdf({ title, filtersText = 'All Records', columns, rows, totalsRow = null }) {
  const cs = appState.companySettings;
  const printArea = document.getElementById('print-area');
  const generatedAt = formatDateTimeColombo(new Date().toISOString());

  const headerHtml = `
    <div class="print-header">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;">
        <div>
          <h2 style="margin:0;font-size:18px;">${escapeHtml(cs.company_name)}</h2>
          <div style="font-size:11px;margin-top:2px;">${escapeHtml(cs.address)}</div>
          <div style="font-size:11px;">Tel: ${escapeHtml((cs.telephones || []).join(' / '))} | Email: ${escapeHtml(cs.email)}</div>
        </div>
        <div style="text-align:right;font-size:11px;">
          <div><strong>${escapeHtml(title)}</strong></div>
          <div>Generated: ${escapeHtml(generatedAt)}</div>
          <div>Filters: ${escapeHtml(filtersText)}</div>
        </div>
      </div>
    </div>
  `;

  const ths = columns.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('');
  const trs = rows
    .map(
      (r) =>
        `<tr>${columns
          .map((c) => `<td class="${c.align === 'right' ? 'text-right' : ''}">${escapeHtml(c.format ? c.format(r[c.key], r) : r[c.key] ?? '')}</td>`)
          .join('')}</tr>`
    )
    .join('');

  const tfoot = totalsRow
    ? `<tfoot><tr>${columns
        .map((c) => `<th class="${c.align === 'right' ? 'text-right' : ''}">${escapeHtml(totalsRow[c.key] ?? '')}</th>`)
        .join('')}</tr></tfoot>`
    : '';

  printArea.innerHTML = `
    ${headerHtml}
    <table class="print-table">
      <thead><tr>${ths}</tr></thead>
      <tbody>${trs}</tbody>
      ${tfoot}
    </table>
    <div style="margin-top:12px;font-size:10px;display:flex;justify-content:space-between;">
      <span>ATASO BOOK INDUSTRIES — Cheque Management System</span>
      <span>Total Records: ${rows.length}</span>
    </div>
  `;

  window.print();
}

export function printCustomerChequeReceipt(cheque, receiptNumber) {
  const cs = appState.companySettings;
  const printArea = document.getElementById('print-area');
  printArea.innerHTML = `
    <div class="receipt-box">
      <div style="text-align:center;border-bottom:1px solid #333;padding-bottom:8px;margin-bottom:10px;">
        <h2 style="margin:0;font-size:16px;">${escapeHtml(cs.company_name)}</h2>
        <div style="font-size:11px;">${escapeHtml(cs.address)}</div>
        <div style="font-size:11px;">Tel: ${escapeHtml((cs.telephones || []).join(' / '))} | ${escapeHtml(cs.email)}</div>
        <h3 style="margin:8px 0 0;font-size:13px;">CHEQUE COLLECTION RECEIPT</h3>
      </div>
      <table class="print-table" style="margin-bottom:12px;">
        <tr><th>Receipt No</th><td>${escapeHtml(receiptNumber || cheque.internal_ref)}</td></tr>
        <tr><th>Cheque Reference</th><td>${escapeHtml(cheque.internal_ref)}</td></tr>
        <tr><th>Customer / Issuer</th><td>${escapeHtml(cheque.issuer_name)}</td></tr>
        <tr><th>Bank & Branch</th><td>${escapeHtml(cheque.bank_name)} ${cheque.bank_branch ? `(${escapeHtml(cheque.bank_branch)})` : ''}</td></tr>
        <tr><th>Cheque Number</th><td>${escapeHtml(cheque.cheque_number)}</td></tr>
        <tr><th>Amount</th><td><strong>${escapeHtml(formatLKR(cheque.amount))}</strong></td></tr>
        <tr><th>Cheque Date</th><td>${escapeHtml(cheque.current_cheque_date)}</td></tr>
        <tr><th>Date Received</th><td>${escapeHtml(cheque.date_received)}</td></tr>
        <tr><th>Collection Source</th><td>${escapeHtml(cheque.collection_source.replace(/_/g, ' '))}</td></tr>
        <tr><th>Received By</th><td>${escapeHtml(cheque.received_by_name)}</td></tr>
      </table>
      <div style="display:flex;justify-content:space-between;margin-top:28px;font-size:11px;">
        <div>_______________________<br/>Customer Signature</div>
        <div>_______________________<br/>Authorized Receiver</div>
      </div>
    </div>
  `;
  window.print();
}
