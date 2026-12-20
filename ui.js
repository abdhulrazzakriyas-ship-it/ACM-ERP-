// ATASO BOOK INDUSTRIES - Reusable UI Helpers (Toast, Modal, Confirm, Searchable Select)
import { escapeHtml, formatCommaAmount, formatIsoToDMY, parseQuickDate, statusBadgeClass } from './format.js';

export function showToast(message, type = 'info', duration = 3800) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => el.remove(), duration);
}

export function openModal({ title, bodyHtml, footerHtml = '', onMount = null }) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="active-modal-backdrop">
      <div class="modal-box" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="card-title">${escapeHtml(title)}</h3>
          <button class="icon-btn" id="modal-close-btn" aria-label="Close">✕</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
      </div>
    </div>
  `;
  document.getElementById('modal-close-btn').onclick = closeModal;
  document.getElementById('active-modal-backdrop').onclick = (e) => {
    if (e.target.id === 'active-modal-backdrop') closeModal();
  };
  if (onMount) onMount(root);
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

export function confirmAction(title, message) {
  return new Promise((resolve) => {
    openModal({
      title,
      bodyHtml: `<p>${escapeHtml(message)}</p>`,
      footerHtml: `
        <button class="btn" id="confirm-no">Cancel</button>
        <button class="btn btn-primary" id="confirm-yes">Confirm</button>
      `,
      onMount: () => {
        document.getElementById('confirm-no').onclick = () => { closeModal(); resolve(false); };
        document.getElementById('confirm-yes').onclick = () => { closeModal(); resolve(true); };
      },
    });
  });
}

export function renderBadge(status) {
  const label = String(status || '').replace(/_/g, ' ');
  return `<span class="badge ${statusBadgeClass(status)}">${escapeHtml(label)}</span>`;
}

export function renderEmpty(message = 'No records found.') {
  return `<div class="card text-muted" style="text-align:center;padding:28px;">${escapeHtml(message)}</div>`;
}

export function attachSearchableSelect(containerEl, { items, placeholder = 'Search...', value = '', onSelect }) {
  const selected = items.find((i) => i.value === value);
  containerEl.innerHTML = `
    <div class="ss-wrap">
      <input type="text" class="input ss-input" placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(selected?.label || '')}" autocomplete="off" />
      <input type="hidden" class="ss-val" value="${escapeHtml(value)}" />
      <div class="ss-list hidden"></div>
    </div>
  `;
  const input = containerEl.querySelector('.ss-input');
  const hidden = containerEl.querySelector('.ss-val');
  const list = containerEl.querySelector('.ss-list');

  const renderOpts = (q = '') => {
    const lower = q.toLowerCase();
    const filtered = items.filter((i) => i.label.toLowerCase().includes(lower)).slice(0, 40);
    if (!filtered.length) {
      list.innerHTML = `<div class="ss-option text-muted">No matches</div>`;
    } else {
      list.innerHTML = filtered
        .map((i) => `<div class="ss-option" data-val="${escapeHtml(i.value)}">${escapeHtml(i.label)}</div>`)
        .join('');
    }
    list.classList.remove('hidden');
  };

  input.addEventListener('focus', () => renderOpts(input.value));
  input.addEventListener('input', () => renderOpts(input.value));
  list.addEventListener('mousedown', (e) => {
    const opt = e.target.closest('.ss-option');
    if (!opt || !opt.dataset.val) return;
    const item = items.find((i) => i.value === opt.dataset.val);
    if (item) {
      input.value = item.label;
      hidden.value = item.value;
      list.classList.add('hidden');
      if (onSelect) onSelect(item);
    }
  });
  input.addEventListener('blur', () => setTimeout(() => list.classList.add('hidden'), 150));
}

export async function withSaveState(buttonEl, asyncFn) {
  if (!buttonEl || buttonEl.disabled) return;
  const origText = buttonEl.textContent;
  buttonEl.disabled = true;
  buttonEl.textContent = 'Saving…';
  try {
    const result = await asyncFn();
    buttonEl.textContent = 'Saved.';
    return result;
  } catch (err) {
    buttonEl.textContent = 'Save failed — Retry';
    buttonEl.disabled = false;
    throw err;
  }
}

/**
 * Wires a quick-type DD/MM/YYYY text input (supports typing "2512", "25122026", "25/12/2026")
 * together with a native <input type="date"> picker.
 */
export function wireQuickDateInput({ textEl, dateEl, onIsoChange }) {
  if (!textEl || !dateEl) return;
  if (dateEl.value && !textEl.value) {
    textEl.value = formatIsoToDMY(dateEl.value);
  }

  textEl.addEventListener('input', () => {
    const raw = textEl.value.replace(/\D/g, '');
    if (raw.length === 8) {
      const iso = parseQuickDate(raw);
      if (iso) {
        dateEl.value = iso;
        textEl.value = formatIsoToDMY(iso);
        if (onIsoChange) onIsoChange(iso);
      }
    }
  });

  textEl.addEventListener('blur', () => {
    const iso = parseQuickDate(textEl.value);
    if (iso) {
      dateEl.value = iso;
      textEl.value = formatIsoToDMY(iso);
      if (onIsoChange) onIsoChange(iso);
    }
  });

  dateEl.addEventListener('change', () => {
    if (dateEl.value) {
      textEl.value = formatIsoToDMY(dateEl.value);
      if (onIsoChange) onIsoChange(dateEl.value);
    }
  });
}

/**
 * Formats an amount input with commas every 3 digits as the user types (e.g. 125,000.50).
 */
export function wireCommaAmountInput(inputEl, onFormatted = null) {
  if (!inputEl) return;
  if (inputEl.value) inputEl.value = formatCommaAmount(inputEl.value);
  inputEl.addEventListener('input', () => {
    const formatted = formatCommaAmount(inputEl.value);
    if (inputEl.value !== formatted) inputEl.value = formatted;
    if (onFormatted) onFormatted(formatted);
  });
}

