/* ==========================================================================
   GeoAttend — Attendance logic
   Pure functions that turn stored records into day statuses, monthly
   statistics, streaks and durations.
   ========================================================================== */
(function (GA) {
  'use strict';

  const { store } = GA;
  const HOUR = 3600000;

  function startOfDay(d) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }

  const isSameDay = (a, b) => startOfDay(a).getTime() === startOfDay(b).getTime();

  function timeOn(date, hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    const d = new Date(date);
    d.setHours(h, m, 0, 0);
    return d;
  }

  /** Status of a calendar day: present | late | absent | leave | holiday | weekoff | today | upcoming */
  function status(date) {
    const key = store.dateKey(date);
    const rec = store.getRecord(key);
    if (rec && rec.in) return rec.late ? 'late' : 'present';

    const mark = store.getMark(key);
    if (mark === 'holiday' || mark === 'leave') return mark;
    if (store.settings.weeklyOff.includes(date.getDay())) return 'weekoff';

    const today = startOfDay(new Date());
    const day = startOfDay(date);
    if (day < today) return 'absent';
    if (day.getTime() === today.getTime()) return 'today';
    return 'upcoming';
  }

  /** Milliseconds worked. Open sessions count up live only for today. */
  function workedMs(rec, now = Date.now()) {
    if (!rec || !rec.in) return 0;
    const end = rec.out || (isSameDay(rec.in, now) ? now : rec.in);
    return Math.max(0, end - rec.in);
  }

  function isLate(ts) {
    const s = store.settings;
    return ts - timeOn(ts, s.shiftStart).getTime() > (Number(s.graceMinutes) || 0) * 60000;
  }

  function shiftMs() {
    const s = store.settings;
    const now = new Date();
    let ms = timeOn(now, s.shiftEnd) - timeOn(now, s.shiftStart);
    if (ms <= 0) ms += 24 * HOUR; // overnight shift
    return ms;
  }

  function monthStats(year, month) {
    const days = new Date(year, month + 1, 0).getDate();
    const c = { present: 0, late: 0, absent: 0, leave: 0, holiday: 0, weekoff: 0, remaining: 0, hoursMs: 0, completed: 0, completedMs: 0 };

    for (let d = 1; d <= days; d++) {
      const date = new Date(year, month, d);
      const st = status(date);
      if (st === 'present' || st === 'late') c.present++;
      if (st === 'late') c.late++;
      if (st === 'absent') c.absent++;
      if (st === 'leave') c.leave++;
      if (st === 'holiday') c.holiday++;
      if (st === 'weekoff') c.weekoff++;
      if (st === 'today' || st === 'upcoming') c.remaining++;

      const rec = store.getRecord(store.dateKey(date));
      if (rec && rec.in) {
        const ms = workedMs(rec);
        c.hoursMs += ms;
        if (rec.out) { c.completed++; c.completedMs += ms; }
      }
    }
    const counted = c.present + c.absent;
    c.rate = counted ? Math.round((c.present / counted) * 100) : null;
    c.avgMs = c.completed ? c.completedMs / c.completed : null;
    return c;
  }

  /** Consecutive working days attended, skipping offs, holidays and leaves. */
  function streak() {
    let n = 0;
    const d = startOfDay(new Date());
    for (let i = 0; i < 400; i++) {
      const st = status(d);
      if (st === 'present' || st === 'late') n++;
      else if (st === 'absent') break;
      d.setDate(d.getDate() - 1);
    }
    return n;
  }

  function fmtDuration(ms) {
    const mins = Math.floor((ms || 0) / 60000);
    return `${Math.floor(mins / 60)}h ${store.pad(mins % 60)}m`;
  }

  const fmtHours = (ms) => `${((ms || 0) / HOUR).toFixed(1)}h`;

  GA.att = { status, workedMs, isLate, shiftMs, monthStats, streak, fmtDuration, fmtHours, isSameDay };
})(window.GA = window.GA || {});
