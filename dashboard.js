// ATASO BOOK INDUSTRIES - Business Dashboard (All 19 KPIs + 10 Summary Sections)
import { appState, supabase } from './supabase-client.js';
import { colomboToday, escapeHtml, formatDateTimeColombo, formatLKR, getMonthRange, getWeekRangeMondayToSunday, sourceLabel } from './format.js';
import { renderCalendar } from './calendar.js';
import { renderBadge } from './ui.js';

export async function renderDashboard(container, navigate) {
  container.innerHTML = `<div class="card">Loading dashboard from database...</div>`;
  const cs = appState.companySettings;
  const today = colomboToday();
  const week = getWeekRangeMondayToSunday(today, 0);
  const month = getMonthRange(today, 0);

  const [
    { data: summary, error: sumErr },
    { data: cheques },
    { data: recentLogs },
  ] = await Promise.all([
    supabase.rpc('get_dashboard_summary'),
    supabase.from('cheques').select('id, internal_ref, amount, status, date_received, planned_deposit_date, collection_source, bank_name, collection_area_name, route_name').neq('status', 'cancelled'),
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(10),
  ]);

  if (sumErr) {
    container.innerHTML = `<div class="card">Error loading dashboard: ${escapeHtml(sumErr.message)}</div>`;
    return;
  }

  const s = summary || {};
  const list = cheques || [];
  const activeForValue = list.filter((c) => c.status !== 'replaced');

  // Collection summaries
  const dailyCol = activeForValue.filter((c) => c.date_received === today);
  const weeklyCol = activeForValue.filter((c) => c.date_received >= week.start && c.date_received <= week.end);
  const monthlyCol = activeForValue.filter((c) => c.date_received >= month.start && c.date_received <= month.end);

  const sumVal = (arr) => arr.reduce((a, c) => a + Number(c.amount || 0), 0);

  const groupBy = (arr, keyFn) => {
    const map = new Map();
    for (const c of arr) {
      const k = keyFn(c) || 'Unassigned';
      const cur = map.get(k) || { count: 0, value: 0 };
      cur.count += 1;
      cur.value += Number(c.amount || 0);
      map.set(k, cur);
    }
    return Array.from(map.entries()).sort((a, b) => b[1].value - a[1].value);
  };

  const bySalesperson = groupBy(activeForValue, (c) => sourceLabel(c.collection_source, cs));
  const byArea = groupBy(activeForValue, (c) => c.collection_area_name);
  const byRoute = groupBy(activeForValue, (c) => c.route_name);
  const byBank = groupBy(activeForValue, (c) => c.bank_name);

  const kpis = [
    ['Total Registered Cheques', s.total_registered_cheques || 0, 'Active portfolio'],
    ['Total Cheque Value', formatLKR(s.total_cheque_value), 'Excl. cancelled/replaced'],
    [cs.salesperson_1_label || 'Salesperson 1', `${s.salesperson_1_count || 0} chq`, formatLKR(s.salesperson_1_value)],
    [cs.salesperson_2_label || 'Salesperson 2', `${s.salesperson_2_count || 0} chq`, formatLKR(s.salesperson_2_value)],
    ['Direct Company', `${s.direct_company_count || 0} chq`, formatLKR(s.direct_company_value)],
    ['With Salespeople', `${s.with_salespeople_count || 0} chq`, formatLKR(s.with_salespeople_value)],
    ['Received by Company', `${s.received_by_company_count || 0} chq`, formatLKR(s.received_by_company_value)],
    ['Pending Handovers', s.pending_handovers_count || 0, 'Awaiting completion'],
    ['Upcoming Deposits', `${s.upcoming_deposits_count || 0} chq`, formatLKR(s.upcoming_deposits_value)],
    ['Deposits Due Today', `${s.due_today_count || 0} chq`, formatLKR(s.due_today_value)],
    ['Deposits Due Tomorrow', `${s.due_tomorrow_count || 0} chq`, formatLKR(s.due_tomorrow_value)],
    ['Overdue Deposits', `${s.overdue_deposits_count || 0} chq`, formatLKR(s.overdue_deposits_value)],
    ['Deposited Cheques', `${s.deposited_count || 0} chq`, formatLKR(s.deposited_value)],
    ['Pending Bank Clearance', `${s.pending_clearance_count || 0} chq`, formatLKR(s.pending_clearance_value)],
    ['Cleared Cheques', `${s.cleared_count || 0} chq`, formatLKR(s.cleared_value)],
    ['Returned Cheques', `${s.returned_count || 0} chq`, formatLKR(s.returned_value)],
    ['Replacement Cheques', `${s.replacement_count || 0} chq`, formatLKR(s.replacement_value)],
    ['Date-Changed Cheques', s.date_changed_count || 0, 'With approved history'],
    ['Cancelled Cheques', `${s.cancelled_count || 0} chq`, formatLKR(s.cancelled_value)],
  ];

  const renderGroupTable = (title, rows) => `
    <div class="card">
      <h3 class="card-title" style="margin-bottom:10px;">${escapeHtml(title)}</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Group</th><th class="text-right">Count</th><th class="text-right">Value</th></tr></thead>
          <tbody>
            ${rows.slice(0, 8).map(([name, d]) => `<tr><td>${escapeHtml(name)}</td><td class="text-right">${d.count}</td><td class="text-right">${formatLKR(d.value)}</td></tr>`).join('') || '<tr><td colspan="3" class="text-muted">No data</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.innerHTML = `
    <div class="toolbar">
      <button class="btn btn-primary" id="dash-new-cheque">+ Register Cheque</button>
      <button class="btn" id="dash-schedule">Deposit Schedule</button>
      <button class="btn" id="dash-reports">All Reports</button>
    </div>

    <div class="kpi-grid">
      ${kpis.map(([label, val, sub]) => `
        <div class="kpi-card">
          <div class="kpi-label">${escapeHtml(label)}</div>
          <div class="kpi-value">${escapeHtml(String(val))}</div>
          <div class="kpi-sub">${escapeHtml(String(sub))}</div>
        </div>
      `).join('')}
    </div>

    <div class="grid-3">
      <div class="card"><div class="kpi-label">Daily Collection (${today})</div><div class="kpi-value">${dailyCol.length} chq</div><div class="kpi-sub">${formatLKR(sumVal(dailyCol))}</div></div>
      <div class="card"><div class="kpi-label">Weekly Collection (${week.start} to ${week.end})</div><div class="kpi-value">${weeklyCol.length} chq</div><div class="kpi-sub">${formatLKR(sumVal(weeklyCol))}</div></div>
      <div class="card"><div class="kpi-label">Monthly Collection (${month.start} to ${month.end})</div><div class="kpi-value">${monthlyCol.length} chq</div><div class="kpi-sub">${formatLKR(sumVal(monthlyCol))}</div></div>
    </div>

    <div class="grid-2">
      ${renderGroupTable('Salesperson / Source Summary', bySalesperson)}
      ${renderGroupTable('Bank-wise Summary', byBank)}
      ${renderGroupTable('Area-wise Summary', byArea)}
      ${renderGroupTable('Route-wise Summary', byRoute)}
    </div>

    <div class="grid-2">
      <div id="dash-calendar-wrap"></div>
      <div>
        <div class="card">
          <h3 class="card-title" style="margin-bottom:10px;">Recent Activities</h3>
          ${(recentLogs || []).map((l) => `
            <div style="padding:6px 0;border-bottom:1px solid var(--border-color);font-size:12px;">
              ${renderBadge(l.action)} <strong>${escapeHtml(l.record_reference || '')}</strong>
              <span class="text-muted">by ${escapeHtml(l.username || 'system')} • ${escapeHtml(formatDateTimeColombo(l.created_at))}</span>
            </div>
          `).join('') || '<div class="text-muted">No activity yet.</div>'}
        </div>
      </div>
    </div>
  `;

  container.querySelector('#dash-new-cheque').onclick = () => navigate('cheques');
  container.querySelector('#dash-schedule').onclick = () => navigate('deposit-schedule');
  container.querySelector('#dash-reports').onclick = () => navigate('reports');

  // Render Deposit Calendar widget
  const byDate = new Map();
  for (const c of list) {
    if (!c.planned_deposit_date || ['deposited', 'pending_clearance', 'cleared', 'returned', 'replaced'].includes(c.status)) continue;
    const arr = byDate.get(c.planned_deposit_date) || [];
    arr.push(c);
    byDate.set(c.planned_deposit_date, arr);
  }
  let calYear = Number(today.slice(0, 4));
  let calMonth = Number(today.slice(5, 7)) - 1;
  const drawCal = () => {
    renderCalendar(container.querySelector('#dash-calendar-wrap'), {
      year: calYear,
      month: calMonth,
      chequesByDate: byDate,
      selectedDate: today,
      onSelectDate: () => navigate('deposit-schedule'),
      onMonthChange: (delta) => {
        const d = new Date(Date.UTC(calYear, calMonth + delta, 1));
        calYear = d.getUTCFullYear();
        calMonth = d.getUTCMonth();
        drawCal();
      },
    });
  };
  drawCal();
}
