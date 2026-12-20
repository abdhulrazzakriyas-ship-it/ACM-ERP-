// ATASO BOOK INDUSTRIES - Main Application Router & Shell Controller
import { appState, hasPerm, loadSessionContext, supabase } from './supabase-client.js';
import { escapeHtml, formatLKR } from './format.js';
import { showToast } from './ui.js';
import { openPendingQueueModal, startRealtimeSync, stopRealtimeSync } from './sync-engine.js';
import { renderLogin } from './login.js';
import { renderDashboard } from './dashboard.js';
import { openChequeDetailModal, renderCheques } from './cheques.js';
import { renderCollections } from './collections.js';
import { renderDepositSchedule } from './deposit-schedule.js';
import { renderBankDeposits } from './bank-deposits.js';
import { renderReconciliation } from './reconciliation.js';
import { renderReturnedCheques } from './returned-cheques.js';
import { renderDocuments } from './documents.js';
import { renderReports } from './reports.js';
import { renderUsers } from './users.js';
import { renderSettings } from './settings.js';

const NAV_ITEMS = [
  { id: 'dashboard', label: '1. Dashboard', perm: 'dashboard' },
  { id: 'cheques', label: '2. Cheque Management', perm: 'cheque_view' },
  { id: 'deposit-schedule', label: '3. Deposit Schedule', perm: 'deposit_schedule' },
  { id: 'bank-deposits', label: '4. Bank Deposits', perm: 'bank_deposits' },
  { id: 'reconciliation', label: '5. Bank Reconciliation', perm: 'bank_reconciliation' },
  { id: 'returned-cheques', label: '6. Returned Cheques', perm: 'returned_cheques' },
  { id: 'documents', label: '7. Document Archive', perm: 'document_download' },
  { id: 'reports', label: '8. Reports', perm: 'reports' },
  { id: 'users', label: '9. User Management', perm: 'user_management' },
  { id: 'settings', label: '10. Settings', perm: 'system_settings' },
];

let currentRoute = 'dashboard';

async function init() {
  // Register Service Worker for PWA & Push
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => null);
  }

  // Restore theme
  const savedTheme = localStorage.getItem('ataso_theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);

  const authEl = document.getElementById('auth-container');
  const mainEl = document.getElementById('main-shell');

  try {
    const ok = await loadSessionContext();
    if (!ok) {
      mainEl.classList.add('hidden');
      authEl.classList.remove('hidden');
      renderLogin(authEl, init);
      return;
    }

    authEl.classList.add('hidden');
    mainEl.classList.remove('hidden');

    document.getElementById('brand-company-name').textContent = appState.companySettings?.company_name || 'ATASO BOOK INDUSTRIES';
    document.getElementById('sidebar-user-info').innerHTML = `
      <strong>${escapeHtml(appState.profile.full_name)}</strong><br/>
      <span class="text-muted">${escapeHtml(appState.role?.name || '')}</span>
    `;

    renderSidebar();
    wireTopbar();

    startRealtimeSync(() => {
      // Avoid interrupting if user currently has a modal open; otherwise refresh current view
      if (!document.getElementById('modal-root')?.innerHTML.trim()) {
        navigate(currentRoute);
      }
    });

    const hashRoute = window.location.hash.replace('#', '').split('/')[0] || 'dashboard';
    navigate(hashRoute);
  } catch (err) {
    mainEl.classList.add('hidden');
    authEl.classList.remove('hidden');
    authEl.innerHTML = `
      <div class="auth-card">
        <h2 style="margin-top:0;">ATASO BOOK INDUSTRIES</h2>
        <div class="card" style="border-left:4px solid var(--danger);background:var(--danger-soft);">
          <strong>Startup Error:</strong> ${escapeHtml(err?.message || String(err))}
        </div>
        <button class="btn btn-primary w-full" onclick="window.location.reload()">Retry</button>
      </div>
    `;
  }
}

function renderSidebar() {
  const nav = document.getElementById('sidebar-nav');
  const visible = NAV_ITEMS.filter((item) => !item.perm || hasPerm(item.perm));
  nav.innerHTML = visible
    .map((item) => `<button class="nav-item ${currentRoute === item.id ? 'active' : ''}" data-route="${item.id}">${escapeHtml(item.label)}</button>`)
    .join('');

  nav.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => {
      closeDrawer();
      navigate(btn.dataset.route);
    };
  });
}

function navigate(route, extra = null) {
  // Keep Handovers bottom-nav shortcut working while excluding it from main sidebar
  if (route === 'collections') {
    if (!hasPerm('collection_management') && !hasPerm('handover_management')) {
      showToast('You do not have permission to view Handovers.', 'warning');
      return;
    }
    currentRoute = 'collections';
    window.location.hash = '#collections';
    document.getElementById('page-title').textContent = 'Handovers & Collections';
    document.querySelectorAll('.nav-item').forEach((el) => el.classList.remove('active'));
    document.querySelectorAll('.bottom-nav-item[data-route]').forEach((el) => el.classList.toggle('active', el.dataset.route === 'collections'));
    renderCollections(document.getElementById('page-content'));
    return;
  }

  const item = NAV_ITEMS.find((i) => i.id === route) || NAV_ITEMS[0];
  if (item.perm && !hasPerm(item.perm)) {
    showToast('You do not have permission to view this section.', 'warning');
    return;
  }
  currentRoute = item.id;
  window.location.hash = `#${item.id}`;
  document.getElementById('page-title').textContent = item.label.replace(/^\d+\.\s*/, '');

  document.querySelectorAll('.nav-item').forEach((el) => el.classList.toggle('active', el.dataset.route === currentRoute));
  document.querySelectorAll('.bottom-nav-item[data-route]').forEach((el) => el.classList.toggle('active', el.dataset.route === currentRoute));

  const container = document.getElementById('page-content');
  if (currentRoute === 'dashboard') renderDashboard(container, navigate);
  else if (currentRoute === 'cheques') renderCheques(container, extra);
  else if (currentRoute === 'deposit-schedule') renderDepositSchedule(container);
  else if (currentRoute === 'bank-deposits') renderBankDeposits(container);
  else if (currentRoute === 'reconciliation') renderReconciliation(container);
  else if (currentRoute === 'returned-cheques') renderReturnedCheques(container);
  else if (currentRoute === 'documents') renderDocuments(container);
  else if (currentRoute === 'reports') renderReports(container);
  else if (currentRoute === 'users') renderUsers(container);
  else if (currentRoute === 'settings') renderSettings(container);
}

function wireTopbar() {
  document.getElementById('btn-logout-desktop').onclick = async () => {
    stopRealtimeSync();
    await supabase.auth.signOut();
    window.location.reload();
  };

  document.getElementById('conn-status-pill').onclick = () => openPendingQueueModal();

  document.getElementById('btn-theme-toggle').onclick = () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('ataso_theme', next);
  };

  // Mobile drawer & bottom nav
  const openDrawer = () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('drawer-backdrop').classList.remove('hidden');
  };
  document.getElementById('btn-menu-toggle').onclick = openDrawer;
  document.getElementById('btn-mobile-more').onclick = openDrawer;
  document.getElementById('drawer-backdrop').onclick = closeDrawer;

  document.querySelectorAll('.bottom-nav-item[data-route]').forEach((b) => {
    b.onclick = () => navigate(b.dataset.route);
  });

  // QR / Internal Ref Lookup
  document.getElementById('btn-qr-lookup').onclick = async () => {
    const ref = prompt('Scan or enter Internal Cheque Reference (e.g. ATASO-CHQ-...):');
    if (!ref || !ref.trim()) return;
    const { data } = await supabase.from('cheques').select('id').eq('internal_ref', ref.trim()).maybeSingle();
    if (!data) showToast('Cheque not found or access denied.', 'warning');
    else openChequeDetailModal(data.id, () => navigate(currentRoute));
  };

  // Global search
  const searchInput = document.getElementById('global-search-input');
  const resultsBox = document.getElementById('global-search-results');
  let timer = null;
  searchInput.oninput = () => {
    clearTimeout(timer);
    const q = searchInput.value.trim();
    if (q.length < 2) {
      resultsBox.classList.add('hidden');
      return;
    }
    timer = setTimeout(async () => {
      const { data } = await supabase
        .from('cheques')
        .select('id, internal_ref, cheque_number, issuer_name, bank_name, amount, status')
        .or(`internal_ref.ilike.%${q}%,cheque_number.ilike.%${q}%,issuer_name.ilike.%${q}%,bank_name.ilike.%${q}%,contact_number.ilike.%${q}%`)
        .limit(10);
      if (!data || !data.length) {
        resultsBox.innerHTML = `<div class="ss-option text-muted">No matching cheques</div>`;
      } else {
        resultsBox.innerHTML = data
          .map((c) => `<div class="ss-option" data-id="${c.id}"><strong>${escapeHtml(c.internal_ref)}</strong> — #${escapeHtml(c.cheque_number)} (${escapeHtml(c.issuer_name)}, ${formatLKR(c.amount)})</div>`)
          .join('');
      }
      resultsBox.classList.remove('hidden');
      resultsBox.querySelectorAll('[data-id]').forEach((el) => {
        el.onmousedown = () => {
          resultsBox.classList.add('hidden');
          openChequeDetailModal(el.dataset.id, () => navigate(currentRoute));
        };
      });
    }, 250);
  };
  searchInput.onblur = () => setTimeout(() => resultsBox.classList.add('hidden'), 180);
}

function closeDrawer() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('drawer-backdrop').classList.add('hidden');
}

init();
