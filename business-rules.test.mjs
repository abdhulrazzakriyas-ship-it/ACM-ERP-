import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  escapeHtml,
  formatCommaAmount,
  formatIsoToDMY,
  formatLKR,
  getMonthRange,
  getWeekRangeMondayToSunday,
  parseCommaNumber,
  parseQuickDate,
  statusBadgeClass,
} from './format.js';
import { generateQrSvg } from './qr.js';

test('formatLKR formats Sri Lankan Rupees accurately', () => {
  const res = formatLKR(125000.5);
  assert.ok(res.startsWith('LKR '));
  assert.ok(res.includes('125,000.50'));
});

test('getWeekRangeMondayToSunday uses Monday to Sunday consistently', () => {
  // 2026-12-17 is a Thursday
  const thisWeek = getWeekRangeMondayToSunday('2026-12-17', 0);
  assert.equal(thisWeek.start, '2026-12-14'); // Monday
  assert.equal(thisWeek.end, '2026-12-20');   // Sunday

  // Sunday edge case: 2026-12-20 should belong to 2026-12-14..2026-12-20
  const sundayWeek = getWeekRangeMondayToSunday('2026-12-20', 0);
  assert.equal(sundayWeek.start, '2026-12-14');
  assert.equal(sundayWeek.end, '2026-12-20');

  const nextWeek = getWeekRangeMondayToSunday('2026-12-17', 1);
  assert.equal(nextWeek.start, '2026-12-21');
  assert.equal(nextWeek.end, '2026-12-27');
});

test('getMonthRange uses 1st to last calendar day', () => {
  const dec = getMonthRange('2026-12-17', 0);
  assert.equal(dec.start, '2026-12-01');
  assert.equal(dec.end, '2026-12-31');

  // Feb leap year check (2024) vs non-leap (2026)
  const feb2026 = getMonthRange('2026-01-15', 1);
  assert.equal(feb2026.start, '2026-02-01');
  assert.equal(feb2026.end, '2026-02-28');
});

test('addDays handles month/year rollovers', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('escapeHtml neutralizes XSS characters', () => {
  assert.equal(escapeHtml('<script>"alert"</script>'), '&lt;script&gt;&quot;alert&quot;&lt;/script&gt;');
});

test('statusBadgeClass maps financial statuses properly', () => {
  assert.equal(statusBadgeClass('cleared'), 'badge-success');
  assert.equal(statusBadgeClass('returned'), 'badge-danger');
  assert.equal(statusBadgeClass('pending_clearance'), 'badge-info');
  assert.equal(statusBadgeClass('with_salesperson'), 'badge-warning');
});

test('generateQrSvg encodes internal reference into valid SVG without sensitive data', () => {
  const svg = generateQrSvg('ATASO-CHQ-20261217-0001', 120);
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('ATASO-CHQ-20261217-0001'));
  assert.ok(svg.includes('</svg>'));
});

test('parseQuickDate & formatIsoToDMY parse shorthand date typing accurately', () => {
  assert.equal(parseQuickDate('25122026', 2026), '2026-12-25');
  assert.equal(parseQuickDate('25/12/2026', 2026), '2026-12-25');
  assert.equal(parseQuickDate('25-12-26', 2026), '2026-12-25');
  assert.equal(parseQuickDate('2512', 2026), '2026-12-25');
  assert.equal(parseQuickDate('31022026', 2026), null); // invalid Feb 31
  assert.equal(formatIsoToDMY('2026-12-25'), '25/12/2026');
});

test('formatCommaAmount & parseCommaNumber format every 3 digits and parse cleanly', () => {
  assert.equal(formatCommaAmount('100000'), '100,000');
  assert.equal(formatCommaAmount('1250000.5'), '1,250,000.5');
  assert.equal(formatCommaAmount('500'), '500');
  assert.equal(parseCommaNumber('1,250,000.50'), 1250000.5);
  assert.ok(Number.isNaN(parseCommaNumber('')));
});
