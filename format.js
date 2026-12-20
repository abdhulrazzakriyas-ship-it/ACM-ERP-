// ATASO BOOK INDUSTRIES - Formatting & Asia/Colombo Date Utilities

export const TIMEZONE = 'Asia/Colombo';

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatLKR(amount) {
  const num = Number(amount || 0);
  return `LKR ${num.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function parseCommaNumber(val) {
  const cleaned = String(val ?? '').replace(/,/g, '').trim();
  if (!cleaned) return NaN;
  return Number(cleaned);
}

export function formatCommaAmount(val) {
  const raw = String(val ?? '').replace(/[^0-9.]/g, '');
  if (!raw) return '';
  const dotIdx = raw.indexOf('.');
  const intPart = (dotIdx >= 0 ? raw.slice(0, dotIdx) : raw).replace(/^0+(?=\d)/, '');
  const decPart = dotIdx >= 0 ? raw.slice(dotIdx + 1).replace(/\./g, '').slice(0, 2) : null;
  const formattedInt = (intPart || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decPart !== null ? `${formattedInt}.${decPart}` : formattedInt;
}

export function colomboToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

/**
 * Parses quick-typed dates like "25122026", "25/12/2026", "25-12-2026",
 * "2512" (uses current Colombo year), or "2026-12-25" into YYYY-MM-DD.
 * Returns null if invalid.
 */
export function parseQuickDate(raw, defaultYear = Number(colomboToday().slice(0, 4))) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  let d, m, y;
  const digits = s.replace(/\D/g, '');
  if (s.includes('/') || s.includes('-')) {
    const parts = s.split(/[/-]/).map((p) => p.trim());
    if (parts.length === 3) {
      [d, m, y] = parts.map(Number);
      if (y < 100) y += 2000;
    } else if (parts.length === 2) {
      [d, m] = parts.map(Number);
      y = defaultYear;
    }
  } else if (digits.length === 8) {
    d = Number(digits.slice(0, 2));
    m = Number(digits.slice(2, 4));
    y = Number(digits.slice(4, 8));
  } else if (digits.length === 6) {
    d = Number(digits.slice(0, 2));
    m = Number(digits.slice(2, 4));
    y = 2000 + Number(digits.slice(4, 6));
  } else if (digits.length === 4) {
    d = Number(digits.slice(0, 2));
    m = Number(digits.slice(2, 4));
    y = defaultYear;
  }

  if (!d || !m || !y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

export function formatIsoToDMY(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Monday to Sunday week range in Asia/Colombo for a given YYYY-MM-DD date.
 */
export function getWeekRangeMondayToSunday(isoDate, weekOffset = 0) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const day = d.getUTCDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMon + weekOffset * 7);
  const start = d.toISOString().slice(0, 10);
  const end = addDays(start, 6);
  return { start, end };
}

/**
 * First to last calendar day of month for a given YYYY-MM-DD date.
 */
export function getMonthRange(isoDate, monthOffset = 0) {
  const [y, m] = isoDate.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + monthOffset, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  return {
    start: first.toISOString().slice(0, 10),
    end: last.toISOString().slice(0, 10),
  };
}

export function formatDateTimeColombo(isoTs) {
  if (!isoTs) return '-';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(isoTs));
}

export function statusBadgeClass(status) {
  switch (status) {
    case 'cleared':
    case 'completed':
    case 'matched':
    case 'resolved':
      return 'badge-success';
    case 'returned':
    case 'cancelled':
    case 'unresolved':
    case 'amount_mismatch':
      return 'badge-danger';
    case 'deposited':
    case 'pending_clearance':
    case 'scheduled_deposit':
    case 'received_by_company':
      return 'badge-info';
    case 'with_salesperson':
    case 'pending':
    case 'awaiting_replacement':
    case 'unmatched':
      return 'badge-warning';
    default:
      return 'badge-neutral';
  }
}

export function sourceLabel(source, companySettings) {
  if (source === 'salesperson_1') return companySettings?.salesperson_1_label || 'Salesperson 1';
  if (source === 'salesperson_2') return companySettings?.salesperson_2_label || 'Salesperson 2';
  if (source === 'direct_company') return 'Direct Company Collection';
  return source || '-';
}
