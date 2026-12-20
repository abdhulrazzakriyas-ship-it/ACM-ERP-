// ATASO BOOK INDUSTRIES - Supabase Realtime, Connection Status & Offline Queue Engine
import { appState, loadSessionContext, supabase } from './supabase-client.js';
import { escapeHtml } from './format.js';
import { openModal, showToast } from './ui.js';

const QUEUE_KEY = 'ataso_pending_ops_v1';
const REALTIME_TABLES = [
  'customers',
  'orders',
  'cheques',
  'cheque_date_history',
  'collection_records',
  'handover_records',
  'deposit_batches',
  'deposit_transactions',
  'bank_reconciliations',
  'returned_cheques',
  'replacement_cheques',
  'areas',
  'routes',
  'user_profiles',
  'user_permission_overrides',
  'company_settings',
];

let realtimeChannel = null;
let currentStatus = navigator.onLine ? 'connected' : 'offline';
let onDataChangeCallback = null;
let refreshDebounce = null;
const seenEventKeys = new Set();

export function generateClientTxId() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return `tx-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getPendingQueue() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
}

function savePendingQueue(queue) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  updateStatusUi();
}

export function enqueuePendingOp({ table, action, payload, matchColumn = 'id', matchValue = null, label = '' }) {
  const queue = getPendingQueue();
  const op = {
    id: generateClientTxId(),
    table,
    action, // 'insert' | 'update'
    payload,
    matchColumn,
    matchValue,
    label: label || `${action} on ${table}`,
    createdAt: new Date().toISOString(),
    status: 'pending',
    error: null,
  };
  queue.push(op);
  savePendingQueue(queue);
  return op;
}

export function setConnectionStatus(status) {
  currentStatus = status;
  updateStatusUi();
}

export function updateStatusUi() {
  const el = document.getElementById('conn-status-pill');
  if (!el) return;
  const pending = getPendingQueue();
  const failedCount = pending.filter((p) => p.status === 'failed').length;
  const pendingCount = pending.length;

  const labels = {
    connected: 'Connected',
    synchronizing: 'Synchronizing…',
    offline: 'Offline',
    reconnecting: 'Reconnecting…',
    sync_failed: 'Sync failed',
  };

  let text = labels[currentStatus] || 'Connected';
  if (failedCount > 0) text = `Sync failed (${failedCount})`;
  else if (pendingCount > 0 && currentStatus !== 'synchronizing') text = `${text} (${pendingCount} pending)`;

  el.textContent = text;
  el.className = `conn-pill conn-${failedCount > 0 ? 'sync_failed' : currentStatus}`;
}

export async function flushPendingQueue() {
  if (!supabase || !navigator.onLine) return;
  const queue = getPendingQueue();
  if (!queue.length) return;

  setConnectionStatus('synchronizing');
  const remaining = [];

  for (const op of queue) {
    try {
      if (op.action === 'insert') {
        const { error } = await supabase.from(op.table).insert(op.payload);
        if (error && !String(error.message).includes('duplicate key')) throw error;
      } else if (op.action === 'update') {
        const { error } = await supabase.from(op.table).update(op.payload).eq(op.matchColumn, op.matchValue);
        if (error) throw error;
      }
    } catch (err) {
      op.status = 'failed';
      op.error = err.message || 'Sync error';
      remaining.push(op);
    }
  }

  savePendingQueue(remaining);
  if (remaining.length === 0) {
    setConnectionStatus('connected');
    showToast('Pending cloud changes synchronized.', 'success');
    if (onDataChangeCallback) onDataChangeCallback('queue_flushed');
  } else {
    setConnectionStatus('sync_failed');
  }
}

export function openPendingQueueModal() {
  const queue = getPendingQueue();
  openModal({
    title: 'Cloud Sync & Pending Operations',
    bodyHtml: `
      <p class="text-muted" style="font-size:13px;">Connection Status: <strong>${escapeHtml(currentStatus)}</strong></p>
      ${!queue.length ? '<div class="card">All changes are synchronized with Supabase.</div>' : `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Operation</th><th>Table</th><th>Status</th><th>Error</th></tr></thead>
            <tbody>
              ${queue.map((q) => `<tr><td>${escapeHtml(q.label)}</td><td>${escapeHtml(q.table)}</td><td>${escapeHtml(q.status)}</td><td class="text-muted">${escapeHtml(q.error || '-')}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      `}
    `,
    footerHtml: queue.length
      ? `<button class="btn" id="sync-clear-failed">Discard Failed</button><button class="btn btn-primary" id="sync-retry-now">Retry Sync Now</button>`
      : '',
    onMount: () => {
      const retryBtn = document.getElementById('sync-retry-now');
      if (retryBtn) retryBtn.onclick = () => flushPendingQueue();
      const clrBtn = document.getElementById('sync-clear-failed');
      if (clrBtn) {
        clrBtn.onclick = () => {
          savePendingQueue(getPendingQueue().filter((q) => q.status !== 'failed'));
          openPendingQueueModal();
        };
      }
    },
  });
}

export function startRealtimeSync(onDataChange) {
  onDataChangeCallback = onDataChange;
  stopRealtimeSync();
  if (!supabase || !appState.user) return;

  setConnectionStatus(navigator.onLine ? 'synchronizing' : 'offline');

  realtimeChannel = supabase.channel(`ataso-sync-${appState.user.id}`);

  for (const table of REALTIME_TABLES) {
    realtimeChannel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table },
      async (payload) => {
        const key = `${table}:${payload.eventType}:${payload.commit_timestamp}:${payload.new?.id || payload.old?.id || ''}`;
        if (seenEventKeys.has(key)) return;
        seenEventKeys.add(key);
        if (seenEventKeys.size > 300) seenEventKeys.clear();

        // Immediate security reaction if current user is deactivated or permissions change
        if (
          (table === 'user_profiles' && payload.new?.id === appState.user?.id) ||
          (table === 'user_permission_overrides' && payload.new?.user_id === appState.user?.id)
        ) {
          const stillActive = await loadSessionContext();
          if (!stillActive) {
            showToast('Your account access was revoked by the Owner.', 'error');
            window.location.reload();
            return;
          }
        }

        clearTimeout(refreshDebounce);
        refreshDebounce = setTimeout(() => {
          if (onDataChangeCallback) onDataChangeCallback(table, payload);
        }, 250);
      }
    );
  }

  realtimeChannel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      setConnectionStatus('connected');
      flushPendingQueue();
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      setConnectionStatus('reconnecting');
    } else if (status === 'CLOSED') {
      setConnectionStatus(navigator.onLine ? 'reconnecting' : 'offline');
    }
  });

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
}

function handleOnline() {
  setConnectionStatus('reconnecting');
  flushPendingQueue();
  if (onDataChangeCallback) startRealtimeSync(onDataChangeCallback);
}

function handleOffline() {
  setConnectionStatus('offline');
}

export function stopRealtimeSync() {
  if (realtimeChannel && supabase) {
    supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
  window.removeEventListener('online', handleOnline);
  window.removeEventListener('offline', handleOffline);
}

/**
 * Safe cloud mutation wrapper:
 * - Prevents duplicate submissions
 * - Handles offline fallback queuing if network drops
 * - Detects optimistic concurrency conflicts via row_version when provided
 */
export async function saveWithCloudSync({ table, action, payload, matchColumn = 'id', matchValue = null, expectedVersion = null, label = '' }) {
  if (!navigator.onLine) {
    enqueuePendingOp({ table, action, payload, matchColumn, matchValue, label });
    throw new Error('You are offline. Operation queued safely and will retry when reconnected.');
  }

  setConnectionStatus('synchronizing');
  try {
    if (action === 'insert') {
      const { data, error } = await supabase.from(table).insert(payload).select().single();
      if (error) throw error;
      setConnectionStatus('connected');
      return data;
    }

    if (action === 'update') {
      let query = supabase.from(table).update(payload).eq(matchColumn, matchValue);
      if (expectedVersion !== null && expectedVersion !== undefined) {
        query = query.eq('row_version', expectedVersion);
      }
      const { data, error } = await query.select().maybeSingle();
      if (error) throw error;
      if (expectedVersion !== null && !data) {
        throw new Error('Conflict detected: This record was modified on another device. Please refresh and review before saving.');
      }
      setConnectionStatus('connected');
      return data;
    }
  } catch (err) {
    if (!navigator.onLine || String(err.message).toLowerCase().includes('fetch')) {
      enqueuePendingOp({ table, action, payload, matchColumn, matchValue, label });
      setConnectionStatus('offline');
      throw new Error('Network interrupted. Saved to pending sync queue for automatic retry.');
    }
    setConnectionStatus('connected');
    throw err;
  }
}
