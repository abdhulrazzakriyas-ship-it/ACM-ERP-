// ATASO BOOK INDUSTRIES - Private Document Archive (Signed URLs, Permission-checked)
import { getSignedDocumentUrl, hasPerm, supabase } from './supabase-client.js';
import { escapeHtml, formatDateTimeColombo } from './format.js';
import { renderBadge, renderEmpty, showToast } from './ui.js';

export async function renderDocuments(container) {
  container.innerHTML = `<div class="card">Loading document archive...</div>`;
  const { data: docs, error } = await supabase
    .from('documents')
    .select('*, cheques(internal_ref, cheque_number, issuer_name)')
    .order('uploaded_at', { ascending: false });

  if (error) {
    container.innerHTML = `<div class="card">Error: ${escapeHtml(error.message)}</div>`;
    return;
  }

  let typeFilter = '';
  const draw = () => {
    const filtered = (docs || []).filter((d) => !typeFilter || d.document_type === typeFilter);
    container.innerHTML = `
      <div class="toolbar">
        <select id="doc-type-filter" style="max-width:220px;">
          <option value="">All Document Types</option>
          ${['cheque_front', 'cheque_back', 'deposit_slip', 'return_advice', 'date_change_doc', 'replacement_cheque_doc', 'handover_doc', 'cancellation_doc', 'supporting_doc'].map((t) => `<option value="${t}" ${typeFilter === t ? 'selected' : ''}>${t.replace(/_/g, ' ')}</option>`).join('')}
        </select>
      </div>
      ${filtered.length === 0 ? renderEmpty('No documents archived.') : `
        <div class="card">
          <div class="table-wrap">
            <table>
              <thead><tr><th>Type</th><th>File Name</th><th>Linked Cheque</th><th>Uploaded</th><th>Action</th></tr></thead>
              <tbody>
                ${filtered.map((d) => `
                  <tr>
                    <td>${renderBadge(d.document_type)}</td>
                    <td>${escapeHtml(d.file_name)}</td>
                    <td>${d.cheques ? `${escapeHtml(d.cheques.internal_ref)} (#${escapeHtml(d.cheques.cheque_number)})` : '-'}</td>
                    <td>${escapeHtml(formatDateTimeColombo(d.uploaded_at))}</td>
                    <td>${hasPerm('document_download') ? `<button class="btn btn-sm btn-primary" data-dl="${escapeHtml(d.storage_path)}">Secure View</button>` : 'Restricted'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `}
    `;

    container.querySelector('#doc-type-filter').onchange = (e) => { typeFilter = e.target.value; draw(); };
    container.querySelectorAll('[data-dl]').forEach((b) => {
      b.onclick = async () => {
        try {
          const url = await getSignedDocumentUrl(b.dataset.dl, 120);
          window.open(url, '_blank', 'noopener');
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    });
  };
  draw();
}
