/* ==========================================================================
   GeoAttend — Storage layer
   Persists profile, settings, attendance records and day marks in
   localStorage. Everything lives in the browser: no server required.
   ========================================================================== */
(function (GA) {
  'use strict';

  const KEY = 'geoattend:v1';

  const DEFAULTS = Object.freeze({
    profile: { name: 'Employee Name', role: 'Intern', photo: '' },
    settings: {
      officeName: 'Head Office',
      lat: 19.314962,
      lng: 84.79409,
      radius: 100,          // metres
      shiftStart: '09:00',
      shiftEnd: '18:00',
      graceMinutes: 15,     // minutes after shift start before "late"
      weeklyOff: [0],       // 0 = Sunday … 6 = Saturday
      requireSelfie: true,
      demoMode: false,
    },
    records: {},            // { 'YYYY-MM-DD': { in, out, inDist, outDist, inAcc, outAcc, selfie, late, demo, sample } }
    marks: {},              // { 'YYYY-MM-DD': 'leave' | 'holiday' }
  });

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const pad = (n) => String(n).padStart(2, '0');
  const rand = (min, max) => Math.round(min + Math.random() * (max - min));

  function normalize(d) {
    d = d && typeof d === 'object' ? d : {};
    const settings = Object.assign(clone(DEFAULTS.settings), d.settings);
    if (!Array.isArray(settings.weeklyOff)) settings.weeklyOff = [0];
    return {
      profile: Object.assign(clone(DEFAULTS.profile), d.profile),
      settings,
      records: d.records && typeof d.records === 'object' ? d.records : {},
      marks: d.marks && typeof d.marks === 'object' ? d.marks : {},
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? normalize(JSON.parse(raw)) : clone(DEFAULTS);
    } catch (e) {
      return clone(DEFAULTS);
    }
  }

  let state = load();

  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.warn('GeoAttend: could not save data', e);
      return false;
    }
  }

  /** Local-time date key, e.g. 2026-11-27 */
  function dateKey(d) {
    d = d || new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function parseKey(k) {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  /** Fills the previous and current month with realistic sample data (for demos). */
  function seedSample() {
    const s = state.settings;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const holidayMonths = new Set();
    const [sh, sm] = s.shiftStart.split(':').map(Number);
    const [eh, em] = s.shiftEnd.split(':').map(Number);
    let added = 0;

    for (const d = new Date(start); d < today; d.setDate(d.getDate() + 1)) {
      const k = dateKey(d);
      if (state.records[k] || state.marks[k]) continue;
      if (s.weeklyOff.includes(d.getDay())) continue;

      const r = Math.random();
      if (!holidayMonths.has(d.getMonth()) && d.getDate() >= 10 && r < 0.12) {
        state.marks[k] = 'holiday';
        holidayMonths.add(d.getMonth());
        continue;
      }
      if (r < 0.06) { state.marks[k] = 'leave'; continue; }
      if (r < 0.11) continue; // absent

      const shiftStart = new Date(d); shiftStart.setHours(sh, sm, 0, 0);
      const inT = new Date(shiftStart);
      inT.setMinutes(inT.getMinutes() + rand(-20, 28), rand(0, 59));
      const outT = new Date(d);
      outT.setHours(eh, em, 0, 0);
      outT.setMinutes(outT.getMinutes() + rand(-10, 45), rand(0, 59));

      state.records[k] = {
        in: inT.getTime(),
        out: outT.getTime(),
        inDist: rand(4, Math.max(5, s.radius * 0.8)),
        outDist: rand(4, Math.max(5, s.radius * 0.8)),
        inAcc: rand(6, 30),
        outAcc: rand(6, 30),
        selfie: '',
        late: inT - shiftStart > s.graceMinutes * 60000,
        sample: true,
      };
      added++;
    }
    persist();
    return added;
  }

  GA.store = {
    get profile() { return state.profile; },
    get settings() { return state.settings; },
    get records() { return state.records; },
    get marks() { return state.marks; },
    pad,
    dateKey,
    parseKey,

    updateProfile(patch) { Object.assign(state.profile, patch); return persist(); },
    updateSettings(patch) { Object.assign(state.settings, patch); return persist(); },

    getRecord(k) { return state.records[k] || null; },
    setRecord(k, rec) { state.records[k] = rec; return persist(); },
    deleteRecord(k) { delete state.records[k]; return persist(); },

    getMark(k) { return state.marks[k] || null; },
    setMark(k, type) {
      if (type) state.marks[k] = type; else delete state.marks[k];
      return persist();
    },

    seedSample,
    reset() { state = clone(DEFAULTS); return persist(); },

    exportData() {
      return JSON.stringify({ app: 'GeoAttend', version: 1, exportedAt: new Date().toISOString(), ...state }, null, 2);
    },
    importData(obj) {
      if (!obj || typeof obj !== 'object' || typeof obj.records !== 'object') {
        throw new Error('This file is not a valid GeoAttend backup.');
      }
      state = normalize(obj);
      return persist();
    },
  };
})(window.GA = window.GA || {});
