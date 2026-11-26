/* ==========================================================================
   GeoAttend — Application controller
   Wires the UI to the storage, geolocation, camera, map and attendance
   modules.
   ========================================================================== */
(function (GA) {
  'use strict';

  const { store, geo, camera, att } = GA;
  const $ = (sel, root = document) => root.querySelector(sel);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const RING_C = 2 * Math.PI * 54;   // shift progress ring circumference
  const DONUT_C = 2 * Math.PI * 52;  // attendance donut circumference

  const STATUS_LABEL = {
    present: 'Present', late: 'Present · Late', absent: 'Absent', leave: 'On leave',
    holiday: 'Holiday', weekoff: 'Weekly off', today: 'Today', upcoming: 'Upcoming',
  };
  const TOAST_ICON = { success: 'check-circle', error: 'alert', warning: 'alert', info: 'info' };

  // ---- element cache -------------------------------------------------------
  const el = {};
  [
    'clockTime', 'clockDate', 'demoBadge', 'themeBtn', 'settingsBtn',
    'avatarBtn', 'avatarImg', 'avatarInitials', 'greeting', 'profileName', 'profileRole', 'statusPill',
    'shiftRing', 'punchBtn', 'punchIcon', 'punchLabel', 'punchSub', 'punchHint',
    'shiftText', 'inText', 'outText', 'workedText',
    'officeLabel', 'fenceBadge', 'map', 'mapFallback', 'mapOverlay', 'mapOverlayText', 'enableLocBtn',
    'locateBtn', 'officeBtn', 'distText', 'accText', 'dirText', 'updText',
    'statsMonth', 'streakNum', 'rateRing', 'rateText', 'hoursText', 'avgText', 'lateText',
    'presentDays', 'absentDays', 'leaveDays', 'holidayDays', 'weekoffDays', 'remainingDays',
    'calPrev', 'calNext', 'calTitle', 'calGrid',
    'historyCount', 'exportBtn', 'historyBody', 'historyEmpty', 'tableWrap',
    'cameraDialog', 'camFrame', 'camVideo', 'camPreview', 'camStatus', 'camSkip', 'camRetake', 'camCapture', 'camConfirm',
    'dayDialog', 'dayTitle', 'dayBody', 'dayActions',
    'settingsDialog', 'settingsForm', 'radiusOut', 'useHereBtn', 'changePhotoBtn', 'removePhotoBtn',
    'sampleBtn', 'backupBtn', 'importBtn', 'resetBtn',
    'photoInput', 'importInput', 'toasts', 'year',
  ].forEach((id) => { el[id] = document.getElementById(id); });

  // ---- runtime state -------------------------------------------------------
  let position = null;        // last known { lat, lng, acc, ts, demo }
  let watchId = null;
  let firstFix = true;
  let busy = false;
  let lastDayKey = store.dateKey();
  let openDayKey = null;
  let selfieResolver = null;
  let capturedSelfie = '';
  const now0 = new Date();
  const view = { y: now0.getFullYear(), m: now0.getMonth() };

  // ---- small helpers -------------------------------------------------------
  const fmtTime = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const monthLabel = (y, m) => new Date(y, m, 1).toLocaleDateString([], { month: 'long', year: 'numeric' });
  const isSafeImage = (src) => typeof src === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(src);

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    return ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  function greeting(h) {
    if (h < 5) return 'Working late';
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }

  function download(content, filename, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function animateNumber(node, to) {
    const from = Number(node.dataset.val || 0);
    node.dataset.val = to;
    if (reduceMotion || from === to) { node.textContent = to; return; }
    const t0 = performance.now(), dur = 650;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      node.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---- toasts --------------------------------------------------------------
  function bringToastsToFront() {
    const box = el.toasts;
    if (typeof box.showPopover !== 'function') return;
    try { if (box.matches(':popover-open')) box.hidePopover(); box.showPopover(); } catch (e) { /* ignore */ }
  }

  function toast(type, title, message) {
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.setAttribute('role', type === 'error' ? 'alert' : 'status');
    t.innerHTML = `<svg class="i"><use href="#i-${TOAST_ICON[type]}"/></svg>
      <div><strong>${escapeHtml(title)}</strong>${message ? `<p>${escapeHtml(message)}</p>` : ''}</div>`;
    el.toasts.appendChild(t);
    bringToastsToFront();
    requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('show')));

    const remove = () => {
      t.remove();
      if (!el.toasts.children.length && typeof el.toasts.hidePopover === 'function') {
        try { el.toasts.hidePopover(); } catch (e) { /* ignore */ }
      }
    };
    setTimeout(() => {
      t.classList.remove('show');
      setTimeout(remove, 400);
    }, type === 'error' ? 5500 : 3800);
  }

  function warnIfNotSaved(ok) {
    if (!ok) toast('warning', 'Storage is full', 'Some data could not be saved. Export a backup and clear old records.');
  }

  // ---- confetti ------------------------------------------------------------
  function confetti() {
    if (reduceMotion) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'confetti';
    document.body.appendChild(canvas);
    const dpr = window.devicePixelRatio || 1;
    const W = window.innerWidth, H = window.innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    const r = el.punchBtn.getBoundingClientRect();
    const ox = r.left + r.width / 2, oy = r.top + r.height / 2;
    const colors = ['#6366f1', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];
    const parts = Array.from({ length: 110 }, () => ({
      x: ox, y: oy,
      vx: (Math.random() - 0.5) * 14,
      vy: -Math.random() * 13 - 4,
      s: Math.random() * 7 + 4,
      c: colors[(Math.random() * colors.length) | 0],
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.35,
    }));
    const t0 = performance.now(), life = 1900;
    (function frame(t) {
      const elapsed = t - t0;
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = Math.max(0, 1 - elapsed / life);
      for (const p of parts) {
        p.vy += 0.38; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        ctx.restore();
      }
      if (elapsed < life) requestAnimationFrame(frame); else canvas.remove();
    })(t0);
  }

  // ---- theme ---------------------------------------------------------------
  function toggleTheme() {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('geoattend:theme', next); } catch (e) { /* ignore */ }
    document.querySelector('meta[name="theme-color"]').content = next === 'dark' ? '#070b16' : '#4f46e5';
  }

  // ---- profile -------------------------------------------------------------
  function renderProfile() {
    const p = store.profile;
    el.profileName.textContent = p.name;
    el.profileRole.textContent = p.role || '—';
    el.avatarInitials.textContent = initials(p.name);
    const hasPhoto = isSafeImage(p.photo);
    el.avatarImg.hidden = !hasPhoto;
    el.avatarInitials.hidden = hasPhoto;
    if (hasPhoto) el.avatarImg.src = p.photo; else el.avatarImg.removeAttribute('src');
  }

  async function onPhotoChosen(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = await camera.resizeImage(file, 256);
      warnIfNotSaved(store.updateProfile({ photo: data }));
      renderProfile();
      toast('success', 'Profile photo updated');
    } catch (err) {
      toast('error', 'Photo not updated', err.message);
    }
  }

  // ---- today / punch card ---------------------------------------------------
  function todayState(rec) {
    if (!rec) return 'in';
    return rec.out ? 'done' : 'out';
  }

  function renderToday() {
    const s = store.settings;
    const rec = store.getRecord(store.dateKey());
    const state = todayState(rec);
    const worked = att.workedMs(rec);

    el.shiftText.textContent = `${s.shiftStart} – ${s.shiftEnd}`;
    el.inText.textContent = rec ? fmtTime(rec.in) : '--:--';
    el.outText.textContent = rec && rec.out ? fmtTime(rec.out) : '--:--';
    el.workedText.textContent = att.fmtDuration(worked);

    const progress = Math.min(1, worked / att.shiftMs());
    el.shiftRing.style.strokeDashoffset = RING_C * (1 - progress);

    const pill = {
      in: 'Not checked in',
      out: rec && rec.late ? 'On duty · Late' : 'On duty',
      done: 'Day complete',
    }[state];
    el.statusPill.dataset.state = state;
    el.statusPill.textContent = pill;

    if (el.punchBtn.classList.contains('loading')) return;
    el.punchBtn.dataset.state = state;
    el.punchBtn.disabled = false;
    if (state === 'in') {
      el.punchIcon.setAttribute('href', '#i-login');
      el.punchLabel.textContent = 'Check In';
      el.punchSub.textContent = 'Verify location to start';
    } else if (state === 'out') {
      el.punchIcon.setAttribute('href', '#i-logout');
      el.punchLabel.textContent = 'Check Out';
      el.punchSub.textContent = `On duty · ${att.fmtDuration(worked)}`;
    } else {
      el.punchIcon.setAttribute('href', '#i-check-circle');
      el.punchLabel.textContent = 'All done';
      el.punchSub.textContent = `Worked ${att.fmtDuration(worked)}`;
    }
  }

  function setLoading(on, label) {
    el.punchBtn.classList.toggle('loading', on);
    el.punchBtn.setAttribute('aria-busy', String(on));
    if (on) {
      el.punchIcon.setAttribute('href', '#i-refresh');
      el.punchLabel.textContent = label || 'Verifying…';
      el.punchSub.textContent = 'Getting a GPS fix';
    } else {
      renderToday();
    }
  }

  function shake() {
    el.punchBtn.classList.remove('shake');
    void el.punchBtn.offsetWidth; // restart animation
    el.punchBtn.classList.add('shake');
    if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
  }

  // ---- location & geofence -------------------------------------------------
  function renderFence() {
    const s = store.settings;
    el.officeLabel.textContent = `${s.officeName} · ${geo.format(s.radius)} radius`;

    if (!position) {
      el.fenceBadge.dataset.state = 'unknown';
      el.fenceBadge.textContent = 'No location';
      el.distText.textContent = el.accText.textContent = el.dirText.textContent = el.updText.textContent = '—';
      return;
    }

    const d = geo.distance(position.lat, position.lng, s.lat, s.lng);
    const inside = d <= s.radius;
    const brg = geo.bearing(position.lat, position.lng, s.lat, s.lng);

    el.fenceBadge.dataset.state = inside ? 'inside' : 'outside';
    el.fenceBadge.textContent = inside ? 'Inside fence' : 'Outside fence';
    el.distText.textContent = geo.format(d);
    el.accText.textContent = `±${geo.format(position.acc)}`;
    el.dirText.textContent = d < 8 ? 'Right here' : `${geo.compass(brg)} · ${Math.round(brg)}°`;
    el.updText.textContent = new Date(position.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    let hint = inside
      ? `You're inside ${s.officeName}.`
      : `You're ${geo.format(d - s.radius)} outside ${s.officeName}. Head ${geo.compass(brg)}.`;
    if (position.demo) hint += ' (demo location)';
    else if (position.acc > s.radius) hint += ' GPS accuracy is low. Try moving near a window.';
    el.punchHint.textContent = hint;
    el.punchHint.dataset.state = inside ? 'inside' : 'outside';

    GA.map.setUser(position, inside);
  }

  function onPosition(p) {
    if (store.settings.demoMode) return;
    position = p;
    el.mapOverlay.hidden = true;
    renderFence();
    if (firstFix) { firstFix = false; GA.map.fitBoth(position); }
  }

  function onPositionError(err) {
    if (store.settings.demoMode) return;
    el.punchHint.textContent = geo.errorMessage(err);
    el.punchHint.dataset.state = 'outside';
    if (err && err.code === 1) {
      stopWatch();
      showLocationOverlay('Location permission is blocked. Enable it in your browser\'s site settings, then try again.');
    }
  }

  function showLocationOverlay(text) {
    el.mapOverlayText.textContent = text;
    el.mapOverlay.hidden = false;
  }

  function startWatch() {
    stopWatch();
    watchId = geo.watch(onPosition, onPositionError);
  }

  function stopWatch() {
    geo.clearWatch(watchId);
    watchId = null;
  }

  function useDemoPosition() {
    stopWatch();
    const s = store.settings;
    const p = geo.destination(s.lat, s.lng, s.radius * (0.2 + Math.random() * 0.4), Math.random() * 360);
    position = { lat: p.lat, lng: p.lng, acc: 12, ts: Date.now(), demo: true };
    el.mapOverlay.hidden = true;
    renderFence();
    GA.map.fitBoth(position);
  }

  async function initLocation() {
    if (store.settings.demoMode) { useDemoPosition(); return; }
    if (!geo.supported()) {
      el.punchHint.textContent = 'This browser does not support geolocation.';
      return;
    }
    const state = await geo.permissionState();
    if (state === 'granted') {
      startWatch();
    } else if (state === 'denied') {
      showLocationOverlay('Location permission is blocked. Enable it in your browser\'s site settings to use GeoAttend.');
      el.punchHint.textContent = 'Location access is blocked.';
    } else {
      showLocationOverlay('Allow location access to see where you are relative to the geofence.');
      el.punchHint.textContent = 'Tap Check In and we\'ll verify your location.';
    }
  }

  async function enableLocation() {
    try {
      el.enableLocBtn.disabled = true;
      const p = await geo.getPosition();
      firstFix = true;
      onPosition(p);
      startWatch();
    } catch (err) {
      toast('error', 'Location unavailable', geo.errorMessage(err));
    } finally {
      el.enableLocBtn.disabled = false;
    }
  }

  /** Fresh position for a check-in/out (simulated in demo mode). */
  async function acquirePosition() {
    if (store.settings.demoMode) {
      if (!position || !position.demo) useDemoPosition();
      position.ts = Date.now();
      return position;
    }
    // Reuse a fresh fix from the live tracker instead of waiting for a new one.
    if (position && !position.demo && watchId != null && Date.now() - position.ts < 15000) {
      return position;
    }
    const p = await geo.getPosition();
    onPosition(p);
    if (watchId == null) startWatch();
    return p;
  }

  // ---- selfie flow ---------------------------------------------------------
  function resetCameraUI() {
    capturedSelfie = '';
    el.camVideo.hidden = false;
    el.camPreview.hidden = true;
    el.camStatus.hidden = false;
    el.camStatus.textContent = 'Starting camera…';
    el.camCapture.hidden = false;
    el.camCapture.disabled = true;
    el.camRetake.hidden = true;
    el.camConfirm.hidden = true;
    el.camSkip.hidden = true;
  }

  function takeSelfie() {
    return new Promise((resolve) => {
      selfieResolver = resolve;
      resetCameraUI();
      el.cameraDialog.showModal();

      if (!camera.supported()) {
        cameraFailed('Camera is not available in this browser.');
        return;
      }
      camera.start(el.camVideo)
        .then(() => {
          el.camStatus.textContent = 'Center your face in the circle';
          el.camCapture.disabled = false;
        })
        .catch((err) => {
          cameraFailed(err && err.name === 'NotAllowedError'
            ? 'Camera permission was denied.'
            : 'Could not start the camera.');
        });
    });
  }

  function cameraFailed(msg) {
    el.camStatus.textContent = msg;
    el.camCapture.hidden = true;
    el.camSkip.hidden = false;
  }

  function finishSelfie(value) {
    const resolve = selfieResolver;
    selfieResolver = null;
    camera.stop();
    if (el.cameraDialog.open) el.cameraDialog.close();
    if (resolve) resolve(value);
  }

  function captureSelfie() {
    const data = camera.capture(el.camVideo);
    if (!data) return;
    capturedSelfie = data;
    el.camFrame.classList.remove('flash');
    void el.camFrame.offsetWidth;
    el.camFrame.classList.add('flash');
    el.camPreview.src = data;
    el.camPreview.hidden = false;
    el.camVideo.hidden = true;
    el.camStatus.hidden = true;
    el.camCapture.hidden = true;
    el.camRetake.hidden = false;
    el.camConfirm.hidden = false;
    el.camConfirm.focus();
  }

  function retakeSelfie() {
    capturedSelfie = '';
    el.camPreview.hidden = true;
    el.camVideo.hidden = false;
    el.camStatus.hidden = false;
    el.camCapture.hidden = false;
    el.camRetake.hidden = true;
    el.camConfirm.hidden = true;
  }

  // ---- check in / out ------------------------------------------------------
  async function punch() {
    if (busy) return;
    const key = store.dateKey();
    const existing = store.getRecord(key);
    if (existing && existing.out) {
      toast('info', 'Attendance complete', `You worked ${att.fmtDuration(att.workedMs(existing))} today. See you tomorrow!`);
      return;
    }

    busy = true;
    setLoading(true, existing ? 'Checking out…' : 'Verifying…');
    try {
      const p = await acquirePosition();
      const s = store.settings;
      const dist = geo.distance(p.lat, p.lng, s.lat, s.lng);

      if (dist > s.radius) {
        shake();
        toast('error', 'Outside the geofence',
          `You are ${geo.format(dist)} from ${s.officeName}. Move within ${geo.format(s.radius)} to continue.`);
        return;
      }

      const now = Date.now();
      if (!existing) {
        let selfie = '';
        if (s.requireSelfie) {
          setLoading(false);
          el.punchBtn.disabled = true;
          selfie = await takeSelfie();
          if (selfie === null) { toast('info', 'Check-in cancelled'); return; }
        }
        const late = att.isLate(now);
        warnIfNotSaved(store.setRecord(key, {
          in: now, out: null,
          inDist: Math.round(dist), inAcc: Math.round(p.acc || 0),
          selfie, late, demo: !!p.demo,
        }));
        confetti();
        toast(late ? 'warning' : 'success',
          `Checked in at ${fmtTime(now)}`,
          late ? `You're late. Shift started at ${s.shiftStart}.` : 'Location verified. Have a great day!');
      } else {
        warnIfNotSaved(store.setRecord(key, Object.assign({}, existing, {
          out: now, outDist: Math.round(dist), outAcc: Math.round(p.acc || 0),
        })));
        toast('success', `Checked out at ${fmtTime(now)}`,
          `You worked ${att.fmtDuration(now - existing.in)} today.`);
      }
      renderAll();
    } catch (err) {
      shake();
      toast('error', 'Location error', geo.errorMessage(err));
    } finally {
      busy = false;
      setLoading(false);
    }
  }

  // ---- stats ---------------------------------------------------------------
  function renderStats() {
    const st = att.monthStats(view.y, view.m);
    el.statsMonth.textContent = monthLabel(view.y, view.m);

    animateNumber(el.presentDays, st.present);
    animateNumber(el.absentDays, st.absent);
    animateNumber(el.leaveDays, st.leave);
    animateNumber(el.holidayDays, st.holiday);
    animateNumber(el.weekoffDays, st.weekoff);
    animateNumber(el.remainingDays, st.remaining);

    el.rateText.textContent = st.rate == null ? '—' : `${st.rate}%`;
    el.rateRing.style.strokeDashoffset = DONUT_C * (1 - (st.rate || 0) / 100);
    el.hoursText.textContent = att.fmtHours(st.hoursMs);
    el.avgText.textContent = st.avgMs ? att.fmtDuration(st.avgMs) : '—';
    el.lateText.textContent = st.late;
    el.streakNum.textContent = att.streak();
  }

  // ---- calendar ------------------------------------------------------------
  function renderCalendar() {
    const { y, m } = view;
    el.calTitle.textContent = monthLabel(y, m);
    const firstDay = new Date(y, m, 1).getDay();
    const days = new Date(y, m + 1, 0).getDate();
    const todayKey = store.dateKey();

    let html = '<span class="cal-cell empty"></span>'.repeat(firstDay);
    for (let d = 1; d <= days; d++) {
      const date = new Date(y, m, d);
      const key = store.dateKey(date);
      const st = att.status(date);
      const label = `${date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}: ${STATUS_LABEL[st]}`;
      html += `<button type="button" class="cal-cell" data-status="${st}" data-key="${key}"
        ${key === todayKey ? 'aria-current="date"' : ''} aria-label="${escapeHtml(label)}" title="${escapeHtml(STATUS_LABEL[st])}">${d}</button>`;
    }
    el.calGrid.innerHTML = html;
  }

  function shiftMonth(delta) {
    const d = new Date(view.y, view.m + delta, 1);
    view.y = d.getFullYear();
    view.m = d.getMonth();
    renderCalendar();
    renderStats();
  }

  // ---- history -------------------------------------------------------------
  function statusChips(rec, key) {
    const chips = [rec.late ? '<span class="chip late">Late</span>' : '<span class="chip present">On time</span>'];
    if (!rec.out && key !== store.dateKey()) chips.push('<span class="chip absent">No check-out</span>');
    if (rec.demo) chips.push('<span class="chip demo">Demo</span>');
    if (rec.sample) chips.push('<span class="chip weekoff">Sample</span>');
    return chips.join('');
  }

  function renderHistory() {
    const keys = Object.keys(store.records).sort().reverse();
    el.historyCount.textContent = keys.length
      ? `${keys.length} day${keys.length === 1 ? '' : 's'} recorded${keys.length > 60 ? ' · showing latest 60' : ''}`
      : 'No records yet';
    el.tableWrap.hidden = !keys.length;
    el.historyEmpty.hidden = !!keys.length;
    el.exportBtn.disabled = !keys.length && !Object.keys(store.marks).length;

    const todayKey = store.dateKey();
    el.historyBody.innerHTML = keys.slice(0, 60).map((key) => {
      const r = store.records[key];
      const d = store.parseKey(key);
      const out = r.out
        ? fmtTime(r.out)
        : key === todayKey ? '<span class="live-dot"></span>On duty' : '—';
      const photo = isSafeImage(r.selfie)
        ? `<img class="thumb" src="${r.selfie}" alt="Selfie for ${key}" loading="lazy">`
        : '<span class="thumb ph"><svg class="i"><use href="#i-user"/></svg></span>';
      return `<tr data-key="${key}" tabindex="0">
        <td><strong>${d.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })}</strong>
            <span class="sub">${d.toLocaleDateString([], { weekday: 'short' })}</span></td>
        <td>${fmtTime(r.in)}</td>
        <td>${out}</td>
        <td>${att.fmtDuration(att.workedMs(r))}</td>
        <td>${r.inDist != null ? geo.format(r.inDist) : '—'}</td>
        <td><div class="chips">${statusChips(r, key)}</div></td>
        <td>${photo}</td>
      </tr>`;
    }).join('');
  }

  function exportCSV() {
    const header = ['Date', 'Day', 'Status', 'Check In', 'Check Out', 'Worked (h)', 'In Distance (m)', 'Out Distance (m)', 'GPS Accuracy (m)', 'Mode'];
    const keys = Array.from(new Set([...Object.keys(store.records), ...Object.keys(store.marks)])).sort();
    const rows = keys.map((k) => {
      const d = store.parseKey(k);
      const r = store.getRecord(k);
      const day = d.toLocaleDateString('en-US', { weekday: 'long' });
      if (!r) return [k, day, STATUS_LABEL[store.getMark(k)] || '', '', '', '', '', '', '', ''];
      return [
        k, day, r.late ? 'Late' : 'On time',
        fmtTime(r.in), r.out ? fmtTime(r.out) : '',
        (att.workedMs(r) / 3600000).toFixed(2),
        r.inDist ?? '', r.outDist ?? '', r.inAcc ?? '',
        r.demo ? 'Demo' : r.sample ? 'Sample' : 'GPS',
      ];
    });
    const csv = [header, ...rows]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    download('﻿' + csv, `attendance-${store.dateKey()}.csv`, 'text/csv;charset=utf-8');
    toast('success', 'CSV exported', `${rows.length} row${rows.length === 1 ? '' : 's'} downloaded.`);
  }

  // ---- day dialog ----------------------------------------------------------
  function openDay(key) {
    openDayKey = key;
    const date = store.parseKey(key);
    const rec = store.getRecord(key);
    const mark = store.getMark(key);
    const st = att.status(date);
    const isToday = key === store.dateKey();

    el.dayTitle.textContent = date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    const cell = (label, value) => `<div><small>${label}</small><strong>${value}</strong></div>`;
    let body = `<p><span class="chip ${st}">${STATUS_LABEL[st]}</span></p>`;
    if (rec) {
      body += `<div class="day-grid">
        ${cell('Check in', fmtTime(rec.in))}
        ${cell('Check out', rec.out ? fmtTime(rec.out) : isToday ? 'On duty' : 'Missed')}
        ${cell('Worked', att.fmtDuration(att.workedMs(rec)))}
        ${cell('Distance', rec.inDist != null ? geo.format(rec.inDist) : '—')}
        ${cell('GPS accuracy', rec.inAcc != null ? `±${geo.format(rec.inAcc)}` : '—')}
        ${cell('Verified by', rec.demo ? 'Demo mode' : rec.sample ? 'Sample data' : 'Live GPS')}
      </div>`;
      if (isSafeImage(rec.selfie)) {
        body += `<figure class="day-selfie"><img src="${rec.selfie}" alt="Check-in selfie"><figcaption>Check-in selfie</figcaption></figure>`;
      }
    } else {
      const msg = {
        absent: 'No check-in was recorded on this day. If you were on leave or it was a holiday, mark it below.',
        weekoff: 'This is a weekly off day.',
        holiday: 'Marked as a holiday.',
        leave: 'Marked as leave.',
        today: 'You haven\'t checked in yet today.',
        upcoming: 'Plan ahead: mark this day as leave or holiday.',
      }[st] || '';
      body += `<p class="muted">${msg}</p>`;
    }
    el.dayBody.innerHTML = body;

    const actions = [];
    if (rec) {
      actions.push('<button class="btn danger" type="button" data-action="delete"><svg class="i"><use href="#i-trash"/></svg>Delete record</button>');
    } else {
      actions.push(`<button class="btn ghost" type="button" data-action="leave">${mark === 'leave' ? 'Remove leave' : 'Mark as leave'}</button>`);
      actions.push(`<button class="btn ghost" type="button" data-action="holiday">${mark === 'holiday' ? 'Remove holiday' : 'Mark as holiday'}</button>`);
    }
    actions.push('<button class="btn primary" type="button" data-close>Done</button>');
    el.dayActions.innerHTML = actions.join('');
    el.dayDialog.showModal();
  }

  function onDayAction(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn || !openDayKey) return;
    const key = openDayKey;
    const action = btn.dataset.action;

    if (action === 'delete') {
      if (!confirm('Delete this attendance record? This cannot be undone.')) return;
      store.deleteRecord(key);
      toast('info', 'Record deleted');
    } else {
      const next = store.getMark(key) === action ? null : action;
      warnIfNotSaved(store.setMark(key, next));
      toast('success', next ? `Marked as ${action}` : 'Mark removed');
    }
    el.dayDialog.close();
    renderAll();
  }

  // ---- settings ------------------------------------------------------------
  function openSettings() {
    const f = el.settingsForm.elements;
    const s = store.settings;
    const p = store.profile;
    f.namedItem('name').value = p.name;
    f.namedItem('role').value = p.role;
    f.namedItem('officeName').value = s.officeName;
    f.namedItem('lat').value = s.lat;
    f.namedItem('lng').value = s.lng;
    f.namedItem('radius').value = s.radius;
    el.radiusOut.textContent = geo.format(s.radius);
    f.namedItem('shiftStart').value = s.shiftStart;
    f.namedItem('shiftEnd').value = s.shiftEnd;
    f.namedItem('graceMinutes').value = s.graceMinutes;
    el.settingsForm.querySelectorAll('input[name="weeklyOff"]').forEach((cb) => {
      cb.checked = s.weeklyOff.includes(Number(cb.value));
    });
    f.namedItem('requireSelfie').checked = !!s.requireSelfie;
    f.namedItem('demoMode').checked = !!s.demoMode;
    el.removePhotoBtn.disabled = !p.photo;
    el.settingsDialog.showModal();
  }

  function saveSettings(e) {
    e.preventDefault();
    const form = el.settingsForm;
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    const name = String(fd.get('name')).trim();
    const lat = parseFloat(fd.get('lat'));
    const lng = parseFloat(fd.get('lng'));
    if (!name) { toast('error', 'Name is required'); return; }
    if (!isFinite(lat) || !isFinite(lng)) { toast('error', 'Invalid coordinates'); return; }

    const wasDemo = store.settings.demoMode;
    store.updateProfile({ name, role: String(fd.get('role')).trim() });
    const ok = store.updateSettings({
      officeName: String(fd.get('officeName')).trim() || 'Office',
      lat, lng,
      radius: Math.min(1000, Math.max(25, parseInt(fd.get('radius'), 10) || 100)),
      shiftStart: fd.get('shiftStart'),
      shiftEnd: fd.get('shiftEnd'),
      graceMinutes: Math.min(120, Math.max(0, parseInt(fd.get('graceMinutes'), 10) || 0)),
      weeklyOff: fd.getAll('weeklyOff').map(Number),
      requireSelfie: fd.has('requireSelfie'),
      demoMode: fd.has('demoMode'),
    });
    warnIfNotSaved(ok);
    el.settingsDialog.close();

    GA.map.setOffice(store.settings);
    applyLocationMode(wasDemo);
    renderAll();
    toast('success', 'Settings saved');
  }

  function applyLocationMode(wasDemo) {
    const demo = store.settings.demoMode;
    el.demoBadge.hidden = !demo;
    if (demo) {
      useDemoPosition();
    } else if (wasDemo) {
      position = null;
      firstFix = true;
      renderFence();
      initLocation();
    } else {
      renderFence();
      GA.map.fitBoth(position);
    }
  }

  async function useCurrentLocationAsOffice() {
    const btn = el.useHereBtn;
    btn.disabled = true;
    try {
      const p = await geo.getPosition();
      const f = el.settingsForm.elements;
      f.namedItem('lat').value = p.lat.toFixed(6);
      f.namedItem('lng').value = p.lng.toFixed(6);
      toast('success', 'Location captured', `Accuracy ±${geo.format(p.acc)}. Save to apply.`);
    } catch (err) {
      toast('error', 'Could not get location', geo.errorMessage(err));
    } finally {
      btn.disabled = false;
    }
  }

  function loadSample() {
    const added = store.seedSample();
    renderAll();
    toast('success', 'Sample data loaded', added ? `${added} days of attendance added.` : 'Nothing to add. Days already have data.');
  }

  function resetAll() {
    if (!confirm('Erase ALL attendance records, marks and settings on this device?')) return;
    store.reset();
    el.settingsDialog.close();
    GA.map.setOffice(store.settings);
    applyLocationMode(true);
    renderAll();
    toast('info', 'Everything was reset');
  }

  async function onImportChosen(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const wasDemo = store.settings.demoMode;
      warnIfNotSaved(store.importData(data));
      el.settingsDialog.close();
      GA.map.setOffice(store.settings);
      applyLocationMode(wasDemo);
      renderAll();
      toast('success', 'Backup restored', `${Object.keys(store.records).length} records loaded.`);
    } catch (err) {
      toast('error', 'Restore failed', err.message);
    }
  }

  // ---- render all ----------------------------------------------------------
  function renderAll() {
    renderProfile();
    renderToday();
    renderFence();
    renderStats();
    renderCalendar();
    renderHistory();
    el.demoBadge.hidden = !store.settings.demoMode;
  }

  // ---- clock ---------------------------------------------------------------
  function tick() {
    const now = new Date();
    el.clockTime.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    el.clockDate.textContent = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
    el.greeting.textContent = greeting(now.getHours());

    const key = store.dateKey(now);
    if (key !== lastDayKey) {      // midnight rollover
      lastDayKey = key;
      renderAll();
    } else {
      renderToday();
    }
  }

  // ---- events --------------------------------------------------------------
  function bindEvents() {
    el.themeBtn.addEventListener('click', toggleTheme);
    el.settingsBtn.addEventListener('click', openSettings);
    document.querySelectorAll('[data-open-settings]').forEach((b) => b.addEventListener('click', openSettings));
    el.punchBtn.addEventListener('click', punch);

    el.avatarBtn.addEventListener('click', () => el.photoInput.click());
    el.changePhotoBtn.addEventListener('click', () => el.photoInput.click());
    el.removePhotoBtn.addEventListener('click', () => {
      store.updateProfile({ photo: '' });
      renderProfile();
      el.removePhotoBtn.disabled = true;
      toast('info', 'Profile photo removed');
    });
    el.photoInput.addEventListener('change', onPhotoChosen);

    el.enableLocBtn.addEventListener('click', enableLocation);
    el.locateBtn.addEventListener('click', () => {
      if (position) GA.map.focus(position.lat, position.lng);
      else if (store.settings.demoMode) useDemoPosition();
      else enableLocation();
    });
    el.officeBtn.addEventListener('click', () => GA.map.fitBoth(position));

    el.calPrev.addEventListener('click', () => shiftMonth(-1));
    el.calNext.addEventListener('click', () => shiftMonth(1));
    el.calTitle.addEventListener('click', () => {
      const n = new Date();
      view.y = n.getFullYear(); view.m = n.getMonth();
      renderCalendar(); renderStats();
    });
    el.calGrid.addEventListener('click', (e) => {
      const cell = e.target.closest('.cal-cell[data-key]');
      if (cell) openDay(cell.dataset.key);
    });

    el.historyBody.addEventListener('click', (e) => {
      const row = e.target.closest('tr[data-key]');
      if (row) openDay(row.dataset.key);
    });
    el.historyBody.addEventListener('keydown', (e) => {
      const row = e.target.closest('tr[data-key]');
      if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDay(row.dataset.key); }
    });
    el.exportBtn.addEventListener('click', exportCSV);

    // camera dialog
    el.camCapture.addEventListener('click', captureSelfie);
    el.camRetake.addEventListener('click', retakeSelfie);
    el.camConfirm.addEventListener('click', () => finishSelfie(capturedSelfie));
    el.camSkip.addEventListener('click', () => finishSelfie(''));
    el.cameraDialog.addEventListener('close', () => { if (selfieResolver) finishSelfie(null); });

    // day dialog
    el.dayActions.addEventListener('click', onDayAction);

    // settings dialog
    el.settingsForm.addEventListener('submit', saveSettings);
    el.settingsForm.elements.namedItem('radius').addEventListener('input', (e) => {
      el.radiusOut.textContent = geo.format(Number(e.target.value));
    });
    el.useHereBtn.addEventListener('click', useCurrentLocationAsOffice);
    el.sampleBtn.addEventListener('click', loadSample);
    el.backupBtn.addEventListener('click', () => {
      download(store.exportData(), `geoattend-backup-${store.dateKey()}.json`, 'application/json');
      toast('success', 'Backup downloaded');
    });
    el.importBtn.addEventListener('click', () => el.importInput.click());
    el.importInput.addEventListener('change', onImportChosen);
    el.resetBtn.addEventListener('click', resetAll);

    // generic dialog behaviour: [data-close] buttons and backdrop clicks
    document.querySelectorAll('dialog').forEach((dlg) => {
      dlg.addEventListener('click', (e) => {
        if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
      });
    });

    // follow system theme when the user hasn't picked one
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
      let saved = null;
      try { saved = localStorage.getItem('geoattend:theme'); } catch (err) { /* ignore */ }
      if (!saved) document.documentElement.dataset.theme = e.matches ? 'dark' : 'light';
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) { tick(); renderStats(); renderCalendar(); }
    });
  }

  // ---- boot ----------------------------------------------------------------
  function boot() {
    el.year.textContent = new Date().getFullYear();
    if (document.documentElement.dataset.theme === 'dark') {
      document.querySelector('meta[name="theme-color"]').content = '#070b16';
    }

    if (GA.map.init(el.map, store.settings)) {
      setTimeout(() => GA.map.invalidate(), 300);
    } else {
      el.mapFallback.hidden = false;
    }

    bindEvents();
    renderAll();
    tick();
    setInterval(tick, 1000);
    initLocation();

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
    }
  }

  boot();
})(window.GA = window.GA || {});
