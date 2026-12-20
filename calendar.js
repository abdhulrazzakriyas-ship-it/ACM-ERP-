// ATASO BOOK INDUSTRIES - Interactive Deposit Calendar Component (Monday-Sunday, Asia/Colombo)
import { colomboToday, formatLKR } from './format.js';

export function renderCalendar(container, { year, month, chequesByDate, selectedDate, onSelectDate, onMonthChange }) {
  const firstDay = new Date(Date.UTC(year, month, 1));
  const lastDate = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const startDow = (firstDay.getUTCDay() + 6) % 7; // Monday = 0, Sunday = 6
  const today = colomboToday();
  const monthLabel = firstDay.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  let cells = '';
  for (let i = 0; i < startDow; i++) {
    cells += `<div></div>`;
  }

  for (let day = 1; day <= lastDate; day++) {
    const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayItems = chequesByDate.get(iso) || [];
    const total = dayItems.reduce((s, c) => s + Number(c.amount || 0), 0);
    const cls = [
      'cal-cell',
      iso === today ? 'today' : '',
      iso === selectedDate ? 'selected' : '',
    ].filter(Boolean).join(' ');

    cells += `
      <div class="${cls}" data-date="${iso}">
        <div class="cal-cell-num">${day}</div>
        ${dayItems.length ? `<div class="cal-cell-meta">${dayItems.length} chq<br/>${formatLKR(total).replace('LKR ', '')}</div>` : ''}
      </div>
    `;
  }

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <button class="btn btn-sm" id="cal-prev">◀ Prev</button>
        <h3 class="card-title">${monthLabel}</h3>
        <button class="btn btn-sm" id="cal-next">Next ▶</button>
      </div>
      <div class="calendar-grid">
        <div class="cal-day-header">Mon</div>
        <div class="cal-day-header">Tue</div>
        <div class="cal-day-header">Wed</div>
        <div class="cal-day-header">Thu</div>
        <div class="cal-day-header">Fri</div>
        <div class="cal-day-header">Sat</div>
        <div class="cal-day-header">Sun</div>
        ${cells}
      </div>
    </div>
  `;

  container.querySelector('#cal-prev').onclick = () => onMonthChange(-1);
  container.querySelector('#cal-next').onclick = () => onMonthChange(1);
  container.querySelectorAll('.cal-cell[data-date]').forEach((el) => {
    el.onclick = () => onSelectDate(el.dataset.date);
  });
}
