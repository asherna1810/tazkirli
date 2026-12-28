(function () {
  'use strict';

  const KEY = 'tazkirli_state_v1';
  const MONTHS = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
  const DAYS_LONG = ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
  const DAYS_SHORT = ['א׳','ב׳','ג׳','ד׳','ה׳','ו׳','ש׳'];
  const $ = (id) => document.getElementById(id);

  function defaultSettings() {
    return {
      businessName: '',
      ownerName: '',
      link: '',
      signature: '',
      remindDayBefore: true,
      remindSameDay: true,
      weeklySatTime: '20:30',
      weeklyTueTime: '10:00',
      reminderTemplate: 'שלום {שם}, תזכורת לתור שלך ב{עסק}:\n\n📅 {תאריך}\n🕐 {שעה}\n{שירות}\n\nנשמח לראותך! אם יש צורך לשנות מועד, אפשר להשיב להודעה הזאת.\n{חתימה}',
      weeklyTemplate: 'שלום! 👋\nתזכורת נעימה – אפשר לקבוע תור בקלות בקישור הזה:\n{קישור}\n{חתימה}'
    };
  }
  function defaultState() {
    return { settings: defaultSettings(), clients: [], appointments: [], log: [] };
  }
  function loadState() {
    const base = defaultState();
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return base;
      const p = JSON.parse(raw);
      return Object.assign(base, p, { settings: Object.assign({}, base.settings, p.settings || {}) });
    } catch (e) { return base; }
  }
  let state = loadState();
  let ui = { tab: 'home' };
  let deferredPrompt = null;
  let returnToAppointment = false;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { toast('לא ניתן לשמור את הנתונים בדפדפן הזה'); }
  }
  const uid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9));
  const pad = (n) => String(n).padStart(2, '0');
  const toISO = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parseISO = (s) => { const p = String(s || '').split('-').map(Number); return new Date(p[0], (p[1] || 1) - 1, p[2] || 1); };
  const todayISO = () => toISO(new Date());
  function addDaysISO(iso, n) { const d = parseISO(iso); d.setDate(d.getDate() + n); return toISO(d); }
  function daysBetween(a, b) { return Math.round((parseISO(b) - parseISO(a)) / 86400000); }
  function fmtDateLong(iso) { const d = parseISO(iso); return 'יום ' + DAYS_LONG[d.getDay()] + ', ' + d.getDate() + ' ב' + MONTHS[d.getMonth()]; }
  function fmtDateShort(iso) { const d = parseISO(iso); return d.getDate() + '.' + (d.getMonth() + 1); }
  function relDay(iso) { const diff = daysBetween(todayISO(), iso); if (diff === 0) return 'היום'; if (diff === 1) return 'מחר'; if (diff === -1) return 'אתמול'; return fmtDateLong(iso); }
  function nowMinutes(d) { d = d || new Date(); return d.getHours() * 60 + d.getMinutes(); }
  function timeToMin(t) { const p = String(t || '00:00').split(':').map(Number); return (p[0] || 0) * 60 + (p[1] || 0); }
  function aptDateTime(apt) { const d = parseISO(apt.date); const p = String(apt.time || '00:00').split(':').map(Number); d.setHours(p[0] || 0, p[1] || 0, 0, 0); return d; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
  function nl2br(s) { return esc(s).replace(/\n/g, '<br>'); }
  function clientById(id) { return state.clients.find((c) => c.id === id) || null; }
  function avatarClass(name) { let sum = 0; for (const ch of String(name || '')) sum += ch.charCodeAt(0); return ['', 'g2', 'g3', 'g4'][sum % 4]; }
  function initials(name) { const p = String(name || '').trim().split(/\s+/).filter(Boolean); return (p.slice(0, 2).map((w) => w[0]).join('') || '?'); }
  function normalizePhone(raw) {
    let d = String(raw || '').replace(/[^\d+]/g, '');
    if (d.startsWith('+')) d = d.slice(1);
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('972')) return d;
    if (d.startsWith('0')) return '972' + d.slice(1);
    if (d.length === 9 && d.startsWith('5')) return '972' + d;
    return d;
  }
  function waLink(phone, text) {
    const p = normalizePhone(phone);
    const t = encodeURIComponent(text || '');
    return p ? 'https://wa.me/' + p + '?text=' + t : 'https://wa.me/?text=' + t;
  }
  function getSign() { return (state.settings.signature || '').trim() || (state.settings.businessName || '').trim(); }
  function fillTemplate(tpl, vars) {
    return String(tpl || '').replace(/\{([^{}]+)\}/g, (m, k) => Object.prototype.hasOwnProperty.call(vars, k) ? (vars[k] == null ? '' : vars[k]) : m);
  }
  function cleanMsg(s) { return String(s || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); }
  function reminderMessage(apt, client) {
    const s = state.settings;
    const c = client || clientById(apt.clientId);
    return cleanMsg(fillTemplate(s.reminderTemplate, {
      'שם': c ? c.name : 'לקוח יקר', 'עסק': s.businessName || '', 'תאריך': fmtDateLong(apt.date),
      'שעה': apt.time || '', 'שירות': apt.service || '', 'קישור': s.link || '', 'חתימה': getSign()
    }));
  }
  function weeklyMessage() {
    const s = state.settings;
    return cleanMsg(fillTemplate(s.weeklyTemplate, {
      'עסק': s.businessName || '', 'קישור': s.link || '[הקישור שלך – אפשר להגדיר בהגדרות]',
      'חתימה': getSign(), 'שם': ''
    }));
  }

  /* ---------- data queries ---------- */
  function upcomingAppointments(limit) {
    const now = new Date();
    let arr = state.appointments.filter((a) => a.status === 'scheduled' && aptDateTime(a) >= now).sort((a, b) => aptDateTime(a) - aptDateTime(b));
    if (limit) arr = arr.slice(0, limit);
    return arr;
  }
  function dueReminders(now) {
    now = now || new Date();
    const today = todayISO();
    const out = [];
    for (const apt of state.appointments) {
      if (apt.status !== 'scheduled' || apt.remind === false) continue;
      const diff = daysBetween(today, apt.date);
      const dt = aptDateTime(apt);
      const slots = [];
      if (state.settings.remindDayBefore && diff === 1) slots.push({ key: 'd1', label: 'יום לפני התור' });
      if (state.settings.remindSameDay && diff === 0 && now < dt) slots.push({ key: 'd0', label: 'ביום התור' });
      for (const sl of slots) {
        if (!state.log.some((l) => l.type === 'reminder' && l.aptId === apt.id && l.slot === sl.key)) {
          out.push({ apt: apt, client: clientById(apt.clientId), slot: sl.key, label: sl.label });
        }
      }
    }
    return out.sort((a, b) => aptDateTime(a.apt) - aptDateTime(b.apt));
  }
  function weeklyItems() {
    return [
      { key: 'sat', label: 'מוצ״ש', day: 6, time: state.settings.weeklySatTime || '20:30' },
      { key: 'tue', label: 'שלישי', day: 2, time: state.settings.weeklyTueTime || '10:00' }
    ];
  }
  function weeklyDue(now) {
    now = now || new Date();
    const today = todayISO();
    return weeklyItems().find((it) => now.getDay() === it.day && nowMinutes(now) >= timeToMin(it.time) && !state.log.some((l) => l.type === 'weekly' && l.slot === it.key && l.date === today)) || null;
  }
  function nextWeekly(now) {
    now = now || new Date();
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const list = [];
    for (let i = 0; i < 10; i++) {
      const d = new Date(base); d.setDate(d.getDate() + i);
      for (const it of weeklyItems()) {
        if (d.getDay() === it.day) {
          const p = it.time.split(':').map(Number);
          const dt = new Date(d); dt.setHours(p[0] || 0, p[1] || 0, 0, 0);
          if (dt > now) list.push(Object.assign({}, it, { date: toISO(d), dt: dt }));
        }
      }
    }
    list.sort((a, b) => a.dt - b.dt);
    return list[0] || null;
  }
  function weeklyWhenText(w) {
    if (!w) return '';
    const d = daysBetween(todayISO(), w.date);
    const when = d === 0 ? 'היום' : d === 1 ? 'מחר' : fmtDateLong(w.date);
    return w.label + ' · ' + when + ' בשעה ' + w.time;
  }

  /* ---------- small UI helpers ---------- */
  let toastTimer = null;
  function toast(msg) {
    const el = $('toast'); if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }
  async function copyText(text) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) {}
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; ta.style.top = '0';
    document.body.appendChild(ta); ta.focus(); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove(); return ok;
  }
  function openModal(html) { $('modalRoot').innerHTML = '<div class="modal-overlay"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>'; document.body.classList.add('modal-open'); }
  function closeModal() { $('modalRoot').innerHTML = ''; document.body.classList.remove('modal-open'); }
  function modalHead(title) { return '<div class="modal-head"><h3>' + esc(title) + '</h3><button type="button" class="modal-close" data-action="close-modal" aria-label="סגירה">✕</button></div>'; }

  /* ---------- render: home ---------- */
  function renderHome() {
    const now = new Date();
    const rem = dueReminders(now);
    const upcoming = upcomingAppointments(3);
    const upcomingCount = upcomingAppointments().length;
    const wDue = weeklyDue(now);
    const wNext = nextWeekly(now);
    const hour = now.getHours();
    const greeting = hour < 5 ? 'לילה טוב' : hour < 12 ? 'בוקר טוב' : hour < 17 ? 'צהריים טובים' : hour < 21 ? 'ערב טוב' : 'לילה טוב';
    const owner = (state.settings.ownerName || '').trim();
    const setupNeeded = !state.settings.businessName || !state.settings.link || state.clients.length === 0 || state.appointments.length === 0;
    const steps = [
      { done: !!state.settings.businessName && !!state.settings.link, label: 'פרטי העסק והקישור' },
      { done: state.clients.length > 0, label: 'הוספת לקוחות' },
      { done: state.appointments.length > 0, label: 'קביעת תור ראשון' }
    ];
    let html = '';

    if (setupNeeded) {
      html += '<div class="setup-card"><h3>✨ רגע לפני שמתחילים</h3><p>מגדירים את הפרטים פעם אחת – והמערכת מכינה עבורך את ההודעות.</p><div class="setup-steps">' +
        steps.map((s) => '<span class="setup-step' + (s.done ? ' done' : '') + '">' + (s.done ? '✓' : '○') + ' ' + esc(s.label) + '</span>').join('') +
        '</div><button type="button" class="btn btn-amber btn-sm" data-action="go-settings">למילוי הפרטים</button></div>';
    }

    html += '<div class="hero"><div class="hero-inner">' +
      '<span class="hero-date">📅 ' + esc(fmtDateLong(todayISO())) + '</span>' +
      '<h1>' + esc(greeting + (owner ? ', ' + owner : '')) + ' 👋</h1>' +
      '<p>התורים, הלקוחות וההודעות שלך מסודרים במקום אחד – וההודעות הבאות כבר מחכות כאן.</p>' +
      '<div class="hero-actions">' +
      '<button type="button" class="btn btn-amber" data-action="new-appointment">＋ קביעת תור</button>' +
      '<button type="button" class="btn btn-soft" data-action="new-client">＋ לקוח חדש</button>' +
      '<button type="button" class="btn btn-glass" data-action="go-tab" data-tab="messages">💬 להודעות שלי</button>' +
      '</div></div></div>';

    html += '<div class="stats-grid">' +
      '<div class="stat"><div class="stat-top"><span class="stat-ico blue">📅</span></div><div class="stat-num">' + upcomingCount + '</div><div class="stat-label">תורים קרובים</div></div>' +
      '<div class="stat"><div class="stat-top"><span class="stat-ico teal">👥</span></div><div class="stat-num">' + state.clients.length + '</div><div class="stat-label">לקוחות</div></div>' +
      '<div class="stat"><div class="stat-top"><span class="stat-ico gold">🔔</span></div><div class="stat-num">' + rem.length + '</div><div class="stat-label">תזכורות ממתינות</div></div>' +
      '<div class="stat"><div class="stat-top"><span class="stat-ico violet">📣</span></div><div class="stat-num" style="font-size:20px; padding-top:5px;">' + (wDue ? 'עכשיו!' : (wNext ? esc(wNext.label) : '—')) + '</div><div class="stat-label">' + (wNext ? 'שידור הבא · ' + esc(wNext.time) : 'הודעה שוטפת') + '</div></div>' +
      '</div>';

    html += '<div class="home-grid"><div class="stack">';

    // due reminders
    html += '<section class="card"><div class="section-title">🔔 תזכורות לשליחה היום' + (rem.length ? ' <span class="count-badge">' + rem.length + '</span>' : '') + '</div>';
    if (!rem.length) {
      html += '<div class="empty" style="padding:22px 14px;"><span class="empty-emoji">🎉</span><strong>אין תזכורות שממתינות</strong><p>כשמגיע הזמן, תזכורת לתור תופיע כאן אוטומטית.</p></div>';
    } else {
      for (const r of rem) {
        const c = r.client;
        const meta = relDay(r.apt.date) + ' · ' + r.apt.time + (r.apt.service ? ' · ' + r.apt.service : '');
        html += '<div class="reminder-item">' +
          '<div class="avatar ' + avatarClass(c ? c.name : '') + '">' + esc(initials(c ? c.name : '?')) + '</div>' +
          '<div class="rem-main"><div class="rem-name">' + esc(c ? c.name : 'לקוח ללא שם') + ' <span class="chip gold">' + esc(r.label) + '</span></div><div class="rem-meta">' + esc(meta) + '</div></div>' +
          '<div class="rem-actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="view-reminder" data-apt="' + esc(r.apt.id) + '" data-slot="' + r.slot + '">הצגה</button>' +
          '<button type="button" class="btn btn-soft btn-sm" data-action="copy-reminder" data-apt="' + esc(r.apt.id) + '" data-slot="' + r.slot + '">העתקה</button>' +
          '<button type="button" class="btn btn-success btn-sm" data-action="open-reminder" data-apt="' + esc(r.apt.id) + '" data-slot="' + r.slot + '">וואטסאפ</button>' +
          '</div></div>';
      }
    }
    html += '</section>';

    // upcoming
    html += '<section class="card"><div class="section-title">📅 התורים הקרובים</div>';
    if (!upcoming.length) {
      html += '<div class="empty" style="padding:22px 14px;"><span class="empty-emoji">🗓️</span><strong>אין תורים קרובים</strong><p>אפשר לקבוע תור חדש ולקבל תזכורת אוטומטית.</p><button type="button" class="btn btn-primary btn-sm" data-action="new-appointment">＋ קביעת תור</button></div>';
    } else {
      upcoming.forEach((a) => { html += aptCardHTML(a); });
      if (upcomingCount > upcoming.length) html += '<div style="text-align:center;margin-top:8px;"><button type="button" class="link-btn" data-action="go-tab" data-tab="appointments">לכל התורים (' + upcomingCount + ') ←</button></div>';
    }
    html += '</section>';

    html += '</div><div class="stack">';

    // weekly block
    if (wDue) {
      html += '<div class="weekly-due"><h3>📣 הודעת ' + esc(wDue.label) + ' מוכנה לשליחה</h3><p>הגיע הזמן לשלוח את ההודעה השוטפת עם הקישור שלך לרשימת התפוצה.</p><div class="msg-bubble" style="margin-bottom:13px; background:rgba(255,255,255,.72); border-color:rgba(255,255,255,.8);">' + nl2br(weeklyMessage()) + '</div><div class="btn-row"><button type="button" class="btn btn-primary btn-sm" data-action="open-weekly" data-slot="' + wDue.key + '">פתיחה בוואטסאפ</button><button type="button" class="btn btn-soft btn-sm" data-action="copy-weekly">העתקת הודעה</button><button type="button" class="btn btn-ghost btn-sm" data-action="mark-weekly" data-slot="' + wDue.key + '">סימון כנשלח</button></div></div>';
    } else if (wNext) {
      html += '<div class="weekly-due" style="background:linear-gradient(135deg,#F0F7FF,#E7F2FF); border-color:#CFE2F8; box-shadow:var(--shadow-sm);"><h3 style="color:#163D72;">📣 ההודעה השוטפת הבאה</h3><p style="color:#456383;">' + esc(weeklyWhenText(wNext)) + '</p><div class="btn-row"><button type="button" class="btn btn-soft btn-sm" data-action="go-tab" data-tab="messages">לצפייה בהודעה</button></div></div>';
    }

    // tip card
    html += '<div class="card" style="padding:19px 20px;"><div class="section-title" style="font-size:17px; margin-bottom:8px;">💡 איך זה עובד?</div>' +
      '<div style="display:flex; flex-direction:column; gap:11px; color:var(--ink-2); font-size:14px;">' +
      '<div style="display:flex; gap:10px;"><span>1️⃣</span><span>כשמתקרב תור, התזכורת האישית מופיעה בעמוד הבית.</span></div>' +
      '<div style="display:flex; gap:10px;"><span>2️⃣</span><span>לוחצים על <strong>וואטסאפ</strong> – ההודעה נפתחת מוכנה לשליחה.</span></div>' +
      '<div style="display:flex; gap:10px;"><span>3️⃣</span><span>במוצ״ש ובשלישי מופיעה הודעה שוטפת אחת להעברה לרשימת התפוצה.</span></div>' +
      '</div></div>';

    html += '</div></div>';
    return html;
  }

  function aptCardHTML(a) {
    const c = clientById(a.clientId);
    const d = parseISO(a.date);
    const today = a.date === todayISO();
    const past = a.status !== 'scheduled' || aptDateTime(a) < new Date();
    const statusMap = { scheduled: ['מתוכנן', 'green'], completed: ['התקיים', 'gray'], cancelled: ['בוטל', 'red'] };
    const st = statusMap[a.status] || statusMap.scheduled;
    return '<div class="apt-card ' + esc(a.status) + '">' +
      '<div class="apt-date ' + (today && !past ? 'today' : '') + (past ? ' past' : '') + '"><span class="dow">' + esc(DAYS_SHORT[d.getDay()]) + '</span><span class="day">' + d.getDate() + '</span><span class="mon">' + esc(MONTHS[d.getMonth()]) + '</span></div>' +
      '<div class="apt-main"><div class="apt-title-row"><strong>' + esc(c ? c.name : 'לקוח שנמחק') + '</strong><span class="chip ' + st[1] + '">' + st[0] + '</span></div>' +
      '<div class="apt-meta"><span>🕐 ' + esc(a.time || '') + '</span>' + (a.service ? '<span>🏷️ ' + esc(a.service) + '</span>' : '') + (c && c.phone ? '<span style="direction:ltr; unicode-bidi:plaintext;">📞 ' + esc(c.phone) + '</span>' : '') + '</div>' +
      (a.notes ? '<div class="apt-note">' + esc(a.notes) + '</div>' : '') +
      '</div><div class="apt-actions"><div class="apt-actions-row">' +
      (a.status === 'scheduled' ? '<button type="button" class="btn-icon" title="סמן כהתקיים" data-action="complete-appointment" data-id="' + esc(a.id) + '">✓</button>' : '') +
      '<button type="button" class="btn-icon" title="עריכה" data-action="edit-appointment" data-id="' + esc(a.id) + '">✏️</button>' +
      '<button type="button" class="btn-icon danger" title="מחיקה" data-action="delete-appointment" data-id="' + esc(a.id) + '">🗑️</button>' +
      '</div></div></div>';
  }

  /* ---------- render: appointments ---------- */
  function renderAppointments() {
    const now = new Date();
    const upcoming = state.appointments.filter((a) => a.status === 'scheduled' && aptDateTime(a) >= now).sort((a, b) => aptDateTime(a) - aptDateTime(b));
    const past = state.appointments.filter((a) => !(a.status === 'scheduled' && aptDateTime(a) >= now)).sort((a, b) => aptDateTime(b) - aptDateTime(a));
    let html = '<div class="page-head"><div><h2>תורים</h2><p class="page-sub">כאן מנהלים את היומן – וכל תור מקבל תזכורת אוטומטית.</p></div><div class="toolbar-right"><button type="button" class="btn btn-primary" data-action="new-appointment">＋ תור חדש</button></div></div>';
    if (!state.appointments.length) {
      html += '<div class="card"><div class="empty"><span class="empty-emoji">📅</span><strong>עדיין אין תורים</strong><p>קובעים את התור הראשון. המערכת תכין תזכורת יום לפני התור ובבוקר התור.</p><button type="button" class="btn btn-primary" data-action="new-appointment">＋ קביעת תור ראשון</button></div></div>';
      return html;
    }
    html += '<div class="section-title">תורים קרובים' + (upcoming.length ? ' <span class="count-badge">' + upcoming.length + '</span>' : '') + '</div>';
    if (!upcoming.length) html += '<div class="empty" style="padding:20px; margin-bottom:20px;"><strong>אין תורים קרובים</strong><p style="margin-bottom:0;">אפשר לקבוע תור חדש.</p></div>';
    else { html += '<div style="margin-bottom:24px;">' + upcoming.map(aptCardHTML).join('') + '</div>'; }
    if (past.length) {
      html += '<div class="section-title" style="margin-top:24px;">היסטוריה <span class="count-badge" style="background:#EEF1F5;color:#5E7088;">' + past.length + '</span></div>' + past.map(aptCardHTML).join('');
    }
    return html;
  }

  /* ---------- render: clients ---------- */
  function renderClients() {
    let html = '<div class="page-head"><div><h2>לקוחות</h2><p class="page-sub">' + (state.clients.length ? state.clients.length + ' לקוחות שמורים במערכת' : 'כל הלקוחות שלך במקום אחד') + '</p></div><div class="toolbar-right"><button type="button" class="btn btn-soft" data-action="import-clients">📋 ייבוא רשימה</button><button type="button" class="btn btn-primary" data-action="new-client">＋ לקוח חדש</button></div></div>';
    if (!state.clients.length) {
      html += '<div class="card"><div class="empty"><span class="empty-emoji">👥</span><strong>עדיין אין לקוחות</strong><p>מוסיפים לקוח ידנית או מדביקים כאן רשימת תפוצה קיימת. אפשר להדביק שם וטלפון בכל שורה.</p><div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;"><button type="button" class="btn btn-primary" data-action="new-client">＋ לקוח ראשון</button><button type="button" class="btn btn-soft" data-action="import-clients">📋 ייבוא רשימה</button></div></div></div>';
      return html;
    }
    html += '<div class="toolbar"><div class="search-box"><span class="search-ico">🔍</span><input type="search" id="clientSearch" placeholder="חיפוש לפי שם או טלפון..." autocomplete="off"></div></div>';
    html += '<div class="clients-grid">';
    const upcoming = upcomingAppointments();
    const sorted = state.clients.slice().sort((a, b) => a.name.localeCompare(b.name, 'he'));
    for (const c of sorted) {
      const next = upcoming.find((a) => a.clientId === c.id);
      const search = ((c.name || '') + ' ' + (c.phone || '')).toLowerCase();
      html += '<div class="client-card" data-client-card data-search="' + esc(search) + '">' +
        '<div class="avatar ' + avatarClass(c.name) + '">' + esc(initials(c.name)) + '</div>' +
        '<div class="client-main"><div class="client-name">' + esc(c.name) + '</div>' +
        (c.phone ? '<div class="client-phone">' + esc(c.phone) + '</div>' : '<div class="client-phone muted">ללא טלפון</div>') +
        (next ? '<div class="client-next">🗓️ התור הבא: ' + esc(relDay(next.date)) + ' · ' + esc(next.time) + '</div>' : '<div class="client-next none">אין תור קרוב</div>') +
        '</div><div class="client-actions">' +
        '<button type="button" class="btn-icon" title="קביעת תור" data-action="new-appointment" data-client="' + esc(c.id) + '">＋</button>' +
        '<button type="button" class="btn-icon" title="עריכה" data-action="edit-client" data-id="' + esc(c.id) + '">✏️</button>' +
        '<button type="button" class="btn-icon danger" title="מחיקה" data-action="delete-client" data-id="' + esc(c.id) + '">🗑️</button>' +
        '</div></div>';
    }
    html += '</div>';
    return html;
  }

  /* ---------- render: messages ---------- */
  function renderMessages() {
    const now = new Date();
    const wDue = weeklyDue(now);
    const wNext = nextWeekly(now);
    const sampleApt = { date: addDaysISO(todayISO(), 1), time: '10:00', service: 'תור' };
    const sampleMsg = reminderMessage(sampleApt, { name: 'שם הלקוח' });
    let html = '<div class="page-head"><div><h2>הודעות</h2><p class="page-sub">הנוסחים מוכנים – את השליחה עושים בוואטסאפ בלחיצה.</p></div></div>';

    if (wDue) {
      html += '<div class="weekly-due" style="margin-bottom:18px;"><h3>📣 הודעת ' + esc(wDue.label) + ' מוכנה לשליחה</h3><p>זה הזמן להעביר אותה לרשימת התפוצה שלך בוואטסאפ.</p><div class="btn-row"><button type="button" class="btn btn-primary" data-action="open-weekly" data-slot="' + wDue.key + '">פתיחה בוואטסאפ</button><button type="button" class="btn btn-soft" data-action="copy-weekly">העתקת הודעה</button><button type="button" class="btn btn-ghost" data-action="mark-weekly" data-slot="' + wDue.key + '">סימון כנשלח</button></div></div>';
    }

    html += '<div class="messages-grid">';

    // weekly
    html += '<section class="card"><div class="msg-card-head"><div><h3>📣 ההודעה השוטפת</h3><p>נשלחת פעמיים בשבוע לרשימת התפוצה</p></div><button type="button" class="btn btn-ghost btn-sm" data-action="edit-template" data-type="weekly">✏️ עריכת נוסח</button></div>' +
      '<div class="schedule-chips"><span class="chip gold">מוצ״ש · ' + esc(state.settings.weeklySatTime || '20:30') + '</span><span class="chip gold">שלישי · ' + esc(state.settings.weeklyTueTime || '10:00') + '</span>' + (wNext ? '<span class="chip">הבאה: ' + esc(weeklyWhenText(wNext)) + '</span>' : '') + '</div>' +
      '<div class="msg-bubble">' + nl2br(weeklyMessage()) + '<small>נשלח בוואטסאפ · הודעה אחת</small></div>' +
      '<div class="msg-actions"><button type="button" class="btn btn-primary btn-sm" data-action="open-weekly" data-slot="' + (wDue ? wDue.key : '') + '">פתיחה בוואטסאפ</button><button type="button" class="btn btn-soft btn-sm" data-action="copy-weekly">העתקת הודעה</button></div>' +
      '<p class="modal-note" style="margin-top:11px;">ההודעה מיועדת להעברה לרשימת התפוצה שלך. אם רוצים, אפשר לפתוח אותה ולבחור את רשימת התפוצה.</p></section>';

    // reminder template
    html += '<section class="card"><div class="msg-card-head"><div><h3>🔔 תזכורת אישית לתור</h3><p>אישית לכל לקוח, עם התאריך והשעה</p></div><button type="button" class="btn btn-ghost btn-sm" data-action="edit-template" data-type="reminder">✏️ עריכת נוסח</button></div>' +
      '<div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:13px;"><span class="chip green">יום לפני התור</span><span class="chip green">ביום התור</span><span class="chip">נשלחת מהודעות הבית</span></div>' +
      '<div class="msg-bubble dark">' + nl2br(sampleMsg) + '<small>תצוגה לדוגמה</small></div>' +
      '<p class="modal-note" style="margin-top:11px;">התזכורות האישיות מחכות בעמוד הבית ומוכנות לשליחה בלחיצה.</p></section>';

    html += '</div>';

    // history
    const logs = state.log.slice().sort((a, b) => new Date(b.at) - new Date(a.at));
    html += '<section class="card" style="margin-top:18px;"><div class="section-title">🗂️ היסטוריית שליחות</div>';
    if (!logs.length) {
      html += '<div class="empty" style="padding:20px;"><strong>עוד לא סומנו הודעות כנשלחו</strong><p style="margin-bottom:0;">אחרי שסומנת הודעה כנשלחה, היא תופיע כאן.</p></div>';
    } else {
      logs.slice(0, 40).forEach((l) => {
        let title = '', ico = '🔔';
        if (l.type === 'weekly') { title = 'הודעה שוטפת · ' + (l.label || ''); ico = '📣'; }
        else { title = 'תזכורת · ' + (l.recipient || 'לקוח') + ' · ' + (l.slot === 'd0' ? 'ביום התור' : 'יום לפני התור'); }
        const d = new Date(l.at);
        const dateTxt = (toISO(d) === todayISO() ? 'היום' : d.getDate() + '.' + (d.getMonth() + 1)) + ' · ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
        html += '<div class="log-item"><div class="log-ico ' + (l.type === 'weekly' ? 'weekly' : '') + '">' + ico + '</div><div class="log-main"><strong>' + esc(title) + '</strong><span>' + esc(dateTxt) + '</span></div><button type="button" class="btn btn-ghost btn-sm" data-action="undo-log" data-id="' + esc(l.id) + '">ביטול סימון</button></div>';
      });
    }
    html += '</section>';
    return html;
  }

  /* ---------- render: settings ---------- */
  function renderSettings() {
    const s = state.settings;
    return '<div class="page-head"><div><h2>הגדרות</h2><p class="page-sub">הפרטים פעם אחת – וההודעות מותאמות אוטומטית.</p></div></div>' +
      '<form id="settingsForm" class="settings-form">' +
      '<section class="form-section"><h3>הפרטים והקישור שלי</h3><p class="hint">השם, הקישור והחתימה ייכנסו אוטומטית לכל הודעה.</p>' +
      '<div class="form-grid">' +
      '<div class="field"><label for="setBusiness">שם העסק / השירות</label><input type="text" id="setBusiness" name="businessName" value="' + esc(s.businessName) + '" placeholder="לדוגמה: הקליניקה שלי"></div>' +
      '<div class="field"><label for="setOwner">השם שלך</label><input type="text" id="setOwner" name="ownerName" value="' + esc(s.ownerName) + '" placeholder="לדוגמה: אשר"></div>' +
      '<div class="field full"><label for="setLink">הקישור שלי</label><input type="url" id="setLink" name="link" dir="ltr" value="' + esc(s.link) + '" placeholder="https://..."><span class="field-hint">הקישור יופיע בהודעה השוטפת. לדוגמה: דף נחיתה, מערכת תורים או קבוצת וואטסאפ.</span></div>' +
      '<div class="field full"><label for="setSign">חתימה להודעות</label><input type="text" id="setSign" name="signature" value="' + esc(s.signature) + '" placeholder="לדוגמה: להתראות, אשר"></div>' +
      '</div></section>' +

      '<section class="form-section"><h3>תזכורות לתורים</h3><p class="hint">האפליקציה תכין את ההודעה מעצמה; אתם רק לוחצים על וואטסאפ.</p>' +
      '<div class="toggles"><label class="toggle-line"><input type="checkbox" name="remindDayBefore" ' + (s.remindDayBefore ? 'checked' : '') + '><span><strong>יום לפני התור</strong><span>התזכורת תופיע יום לפני</span></span></label>' +
      '<label class="toggle-line"><input type="checkbox" name="remindSameDay" ' + (s.remindSameDay ? 'checked' : '') + '><span><strong>ביום התור</strong><span>תזכורת בבוקר התור</span></span></label></div></section>' +

      '<section class="form-section"><h3>הודעות שוטפות</h3><p class="hint">פעמיים בשבוע ההודעה עם הקישור מוכנה לשליחה לרשימת התפוצה.</p>' +
      '<div class="time-row"><div class="field"><label for="setSat">שעת שליחה במוצ״ש</label><input type="time" id="setSat" name="weeklySatTime" value="' + esc(s.weeklySatTime || '20:30') + '"></div><div class="field"><label for="setTue">שעת שליחה בשלישי</label><input type="time" id="setTue" name="weeklyTueTime" value="' + esc(s.weeklyTueTime || '10:00') + '"></div></div></section>' +

      '<section class="form-section"><h3>נוסח ההודעות</h3><p class="hint">אפשר לערוך בחופשיות. המשתנים בסוגריים יוחלפו אוטומטית.</p>' +
      '<div class="form-grid">' +
      '<div class="field full"><label for="setRemTpl">נוסח התזכורת האישית</label><textarea id="setRemTpl" name="reminderTemplate">' + esc(s.reminderTemplate) + '</textarea><div class="placeholder-help">משתנים: <code>{שם}</code> <code>{עסק}</code> <code>{תאריך}</code> <code>{שעה}</code> <code>{שירות}</code> <code>{חתימה}</code></div></div>' +
      '<div class="field full"><label for="setWeekTpl">נוסח ההודעה השוטפת</label><textarea id="setWeekTpl" name="weeklyTemplate">' + esc(s.weeklyTemplate) + '</textarea><div class="placeholder-help">משתנים: <code>{קישור}</code> <code>{עסק}</code> <code>{חתימה}</code></div></div>' +
      '</div></section>' +
      '<div class="save-bar"><button type="submit" class="btn btn-primary">שמירת ההגדרות</button></div></form>' +

      '<section class="form-section" style="margin-top:18px;"><h3>גיבוי, התקנה ונתונים</h3><p class="hint">הנתונים נשמרים רק בדפדפן הזה – מומלץ לייצא גיבוי מעת לעת.</p>' +
      '<div class="danger-zone"><button type="button" class="btn btn-soft" data-action="export">📤 ייצוא גיבוי</button><button type="button" class="btn btn-soft" data-action="import-trigger">📥 ייבוא גיבוי</button><button type="button" class="btn btn-soft" data-action="demo">✨ נתוני דוגמה</button><button type="button" class="btn btn-danger" data-action="clear">🗑️ מחיקת הכול</button></div>' +
      '<p class="modal-note" style="margin-top:12px;">טיפ: הוסיפו את האפליקציה למסך הבית – כך היא נפתחת בלחיצה אחת ומרגישה כמו אפליקציה אמיתית.</p></section>';
  }

  /* ---------- modals ---------- */
  function openClientModal(id) {
    const c = id ? clientById(id) : null;
    openModal(modalHead(c ? 'עריכת לקוח' : 'לקוח חדש') +
      '<form id="clientForm" class="modal-form"><input type="hidden" name="id" value="' + esc(c ? c.id : '') + '">' +
      '<div class="field"><label>שם מלא *</label><input type="text" name="name" required autocomplete="off" value="' + esc(c ? c.name : '') + '" placeholder="לדוגמה: דנה לוי"></div>' +
      '<div class="field"><label>טלפון (לוואטסאפ)</label><input type="tel" name="phone" inputmode="tel" autocomplete="off" value="' + esc(c ? c.phone : '') + '" placeholder="050-1234567"></div>' +
      '<div class="field"><label>הערות</label><textarea name="notes" placeholder="מה חשוב לזכור?">' + esc(c ? c.notes : '') + '</textarea></div>' +
      '<div class="modal-actions"><button type="submit" class="btn btn-primary">שמירת לקוח</button>' + (c ? '<button type="button" class="btn btn-danger" data-action="delete-client" data-id="' + esc(c.id) + '">מחיקת לקוח</button>' : '') + '</div></form>');
    setTimeout(() => { const el = document.querySelector('#clientForm input[name="name"]'); if (el) el.focus(); }, 90);
  }

  function openAppointmentModal(id, prefillClientId) {
    const a = id ? state.appointments.find((x) => x.id === id) : null;
    if (!a && state.clients.length === 0) {
      openModal(modalHead('תור חדש') + '<div class="empty"><span class="empty-emoji">👥</span><strong>קודם מוסיפים לקוח</strong><p>כדי לקבוע תור צריך לבחור לקוח. אפשר להוסיף לקוח ראשון תוך רגע.</p><button type="button" class="btn btn-primary" data-action="new-client" data-return="appointment">＋ הוספת לקוח ראשון</button></div>');
      return;
    }
    const d = a || { clientId: prefillClientId || state.clients[0].id, date: addDaysISO(todayISO(), 1), time: '10:00', service: '', status: 'scheduled', remind: true, notes: '' };
    const options = state.clients.slice().sort((x, y) => x.name.localeCompare(y.name, 'he')).map((c) => '<option value="' + esc(c.id) + '" ' + (c.id === d.clientId ? 'selected' : '') + '>' + esc(c.name + (c.phone ? ' · ' + c.phone : '')) + '</option>').join('');
    openModal(modalHead(a ? 'עריכת תור' : 'תור חדש') +
      '<form id="appointmentForm" class="modal-form"><input type="hidden" name="id" value="' + esc(a ? a.id : '') + '">' +
      '<div class="field"><label>לקוח *</label><select name="clientId" required>' + options + '</select><button type="button" class="link-btn" style="align-self:flex-start; margin-top:2px;" data-action="new-client" data-return="appointment">＋ הוספת לקוח חדש</button></div>' +
      '<div class="form-grid"><div class="field"><label>תאריך *</label><input type="date" name="date" required value="' + esc(d.date) + '"></div><div class="field"><label>שעה *</label><input type="time" name="time" required value="' + esc(d.time) + '"></div></div>' +
      '<div class="field"><label>שירות / סוג התור</label><input type="text" name="service" value="' + esc(d.service || '') + '" placeholder="לדוגמה: ייעוץ ראשוני, פגישת המשך..."></div>' +
      '<div class="form-grid"><div class="field"><label>סטטוס</label><select name="status"><option value="scheduled" ' + (d.status === 'scheduled' ? 'selected' : '') + '>מתוכנן</option><option value="completed" ' + (d.status === 'completed' ? 'selected' : '') + '>התקיים</option><option value="cancelled" ' + (d.status === 'cancelled' ? 'selected' : '') + '>בוטל</option></select></div>' +
      '<label class="toggle-line" style="align-self:end;"><input type="checkbox" name="remind" ' + (d.remind !== false ? 'checked' : '') + '><span><strong>תזכורת</strong><span>לפי הכללים בהגדרות</span></span></label></div>' +
      '<div class="field"><label>הערות</label><textarea name="notes" placeholder="פרטים נוספים על התור">' + esc(d.notes || '') + '</textarea></div>' +
      '<div class="modal-actions"><button type="submit" class="btn btn-primary">' + (a ? 'שמירת שינויים' : 'קביעת התור') + '</button>' + (a ? '<button type="button" class="btn btn-danger" data-action="delete-appointment" data-id="' + esc(a.id) + '">מחיקה</button>' : '') + '</div></form>');
  }

  function openImportModal() {
    openModal(modalHead('ייבוא רשימת לקוחות') +
      '<form id="importForm" class="modal-form"><p class="modal-note" style="margin:0;">הדביקו שורה לכל לקוח, בצורה: <strong>שם, טלפון</strong>. אפשר גם רק שם. הרשימה תתווסף ללקוחות הקיימים בלי כפילויות לפי טלפון.</p>' +
      '<div class="field"><label>רשימת הלקוחות</label><textarea name="list" style="min-height:170px;" placeholder="דנה לוי, 050-1234567\nמשה כהן, 052-9876543\nרונית אברהם, 054-5551234"></textarea></div>' +
      '<div class="modal-actions"><button type="submit" class="btn btn-primary">ייבוא הרשימה</button><button type="button" class="btn btn-ghost" data-action="close-modal">ביטול</button></div></form>');
  }

  function openTemplateModal(type) {
    const isWeekly = type === 'weekly';
    const tpl = isWeekly ? state.settings.weeklyTemplate : state.settings.reminderTemplate;
    openModal(modalHead(isWeekly ? 'עריכת ההודעה השוטפת' : 'עריכת תזכורת אישית') +
      '<form id="templateForm" class="modal-form"><input type="hidden" name="type" value="' + esc(type) + '">' +
      '<div class="field"><label>נוסח ההודעה</label><textarea name="template" style="min-height:210px;">' + esc(tpl) + '</textarea>' +
      '<div class="placeholder-help">' + (isWeekly ? 'משתנים: <code>{קישור}</code> <code>{עסק}</code> <code>{חתימה}</code>' : 'משתנים: <code>{שם}</code> <code>{עסק}</code> <code>{תאריך}</code> <code>{שעה}</code> <code>{שירות}</code> <code>{חתימה}</code>') + '</div></div>' +
      '<div class="modal-actions"><button type="submit" class="btn btn-primary">שמירת הנוסח</button><button type="button" class="btn btn-ghost" data-action="close-modal">ביטול</button></div></form>');
  }

  function openReminderView(aptId, slot) {
    const apt = state.appointments.find((a) => a.id === aptId); if (!apt) return;
    const c = clientById(apt.clientId);
    const msg = reminderMessage(apt, c);
    openModal(modalHead('תזכורת עבור ' + (c ? c.name : 'לקוח')) +
      '<div class="msg-bubble dark" style="margin-bottom:15px;">' + nl2br(msg) + '</div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-success" data-action="open-reminder" data-apt="' + esc(apt.id) + '" data-slot="' + esc(slot) + '">פתיחה בוואטסאפ</button><button type="button" class="btn btn-soft" data-action="copy-reminder" data-apt="' + esc(apt.id) + '" data-slot="' + esc(slot) + '">העתקת הודעה</button></div>' +
      '<div style="text-align:center; margin-top:10px;"><button type="button" class="link-btn" data-action="close-modal">סגירה</button></div>');
  }

  /* ---------- log mutations ---------- */
  function markReminderSent(aptId, slot) {
    const apt = state.appointments.find((a) => a.id === aptId); if (!apt) return;
    if (state.log.some((l) => l.type === 'reminder' && l.aptId === aptId && l.slot === slot)) return;
    const c = clientById(apt.clientId);
    state.log.push({ id: uid(), type: 'reminder', aptId: aptId, slot: slot, recipient: c ? c.name : 'לקוח', at: new Date().toISOString(), message: reminderMessage(apt, c) });
    save();
  }
  function markWeeklySent(item, msg) {
    if (!item) return;
    const today = todayISO();
    if (state.log.some((l) => l.type === 'weekly' && l.slot === item.key && l.date === today)) return;
    state.log.push({ id: uid(), type: 'weekly', slot: item.key, label: item.label, date: today, at: new Date().toISOString(), message: msg || weeklyMessage() });
    save();
  }

  /* ---------- demo / backup ---------- */
  function seedDemo() {
    const today = todayISO();
    state = defaultState();
    state.settings = Object.assign(state.settings, {
      businessName: 'מרפאת הדרך', ownerName: 'אשר', link: 'https://example.com/book', signature: 'להתראות,\nאשר',
      reminderTemplate: state.settings.reminderTemplate, weeklyTemplate: state.settings.weeklyTemplate
    });
    const c1 = { id: uid(), name: 'דנה לוי', phone: '050-1234567', notes: 'לקוחה קבועה' };
    const c2 = { id: uid(), name: 'מירב כהן', phone: '052-9876543', notes: '' };
    const c3 = { id: uid(), name: 'רונית אברהם', phone: '054-5551234', notes: '' };
    const c4 = { id: uid(), name: 'יוסי מזרחי', phone: '053-7778899', notes: '' };
    state.clients = [c1, c2, c3, c4];
    state.appointments = [
      { id: uid(), clientId: c1.id, date: addDaysISO(today, 1), time: '10:00', service: 'ייעוץ ראשוני', status: 'scheduled', remind: true, notes: '' },
      { id: uid(), clientId: c2.id, date: addDaysISO(today, 1), time: '12:30', service: 'פגישת המשך', status: 'scheduled', remind: true, notes: '' },
      { id: uid(), clientId: c3.id, date: addDaysISO(today, 2), time: '09:00', service: 'טיפול', status: 'scheduled', remind: true, notes: '' },
      { id: uid(), clientId: c4.id, date: addDaysISO(today, -1), time: '11:00', service: 'ייעוץ', status: 'completed', remind: true, notes: '' }
    ];
    state.log = [];
    save();
  }
  function exportBackup() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'tazkirli-backup-' + todayISO() + '.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('קובץ הגיבוי ירד');
  }

  /* ---------- render & router ---------- */
  function render() {
    const screens = { home: renderHome, appointments: renderAppointments, clients: renderClients, messages: renderMessages, settings: renderSettings };
    const fn = screens[ui.tab] || renderHome;
    $('main').innerHTML = '<div class="screen">' + fn() + '</div>';
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
    const biz = (state.settings.businessName || '').trim();
    $('brandTitle').textContent = biz || 'תזכיר לי';
    $('brandSub').textContent = biz ? 'תזכיר לי · תורים, לקוחות והודעות' : 'תורים · לקוחות · הודעות';
  }
  function switchTab(tab) { ui.tab = tab; window.scrollTo({ top: 0, behavior: 'smooth' }); render(); }

  /* ---------- events ---------- */
  document.addEventListener('click', async function (e) {
    const tabBtn = e.target.closest('.tab-btn');
    if (tabBtn) { switchTab(tabBtn.dataset.tab); return; }
    if (e.target.classList && e.target.classList.contains('modal-overlay')) { closeModal(); return; }
    const el = e.target.closest('[data-action]'); if (!el) return;
    const action = el.dataset.action;
    try {
      if (action === 'close-modal') { closeModal(); }
      else if (action === 'go-tab') { switchTab(el.dataset.tab); }
      else if (action === 'go-settings') { switchTab('settings'); }
      else if (action === 'install') { if (deferredPrompt) { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; $('installBtn').classList.add('hidden'); } else { toast('ההתקנה זמינה מהתפריט של הדפדפן: הוספה למסך הבית'); } }
      else if (action === 'new-client') { returnToAppointment = el.dataset.return === 'appointment'; openClientModal(null); }
      else if (action === 'edit-client') { returnToAppointment = false; openClientModal(el.dataset.id); }
      else if (action === 'delete-client') { deleteClientFlow(el.dataset.id); }
      else if (action === 'new-appointment') { openAppointmentModal(null, el.dataset.client || null); }
      else if (action === 'edit-appointment') { openAppointmentModal(el.dataset.id); }
      else if (action === 'delete-appointment') { if (confirm('למחוק את התור?')) { const id = el.dataset.id; state.appointments = state.appointments.filter((a) => a.id !== id); state.log = state.log.filter((l) => l.aptId !== id); save(); closeModal(); render(); toast('התור נמחק'); } }
      else if (action === 'complete-appointment') { const a = state.appointments.find((x) => x.id === el.dataset.id); if (a) { a.status = 'completed'; save(); render(); toast('התור סומן כהתקיים'); } }
      else if (action === 'import-clients') { openImportModal(); }
      else if (action === 'view-reminder') { openReminderView(el.dataset.apt, el.dataset.slot); }
      else if (action === 'copy-reminder') { const apt = state.appointments.find((a) => a.id === el.dataset.apt); if (!apt) return; const ok = await copyText(reminderMessage(apt, clientById(apt.clientId))); toast(ok ? 'ההודעה הועתקה – אפשר להדביק בוואטסאפ' : 'לא הצלחתי להעתיק, אפשר לסמן ולהעתיק ידנית'); }
      else if (action === 'open-reminder') { const apt = state.appointments.find((a) => a.id === el.dataset.apt); if (!apt) return; const c = clientById(apt.clientId); const msg = reminderMessage(apt, c); const url = waLink(c ? c.phone : '', msg); window.open(url, '_blank', 'noopener'); markReminderSent(apt.id, el.dataset.slot); closeModal(); render(); toast('וואטסאפ נפתח – התזכורת סומנה כטופלה'); }
      else if (action === 'copy-weekly') { const ok = await copyText(weeklyMessage()); toast(ok ? 'ההודעה הועתקה – אפשר להעביר לרשימת התפוצה' : 'לא הצלחתי להעתיק, אפשר לסמן ולהעתיק ידנית'); }
      else if (action === 'open-weekly') { const msg = weeklyMessage(); window.open(waLink('', msg), '_blank', 'noopener'); const due = weeklyDue(); if (due && (!el.dataset.slot || el.dataset.slot === due.key)) { markWeeklySent(due, msg); render(); toast('וואטסאפ נפתח – ההודעה סומנה כנשלחה'); } else { toast('וואטסאפ נפתח עם ההודעה'); } }
      else if (action === 'mark-weekly') { const due = weeklyDue(); if (due) { markWeeklySent(due, weeklyMessage()); render(); toast('ההודעה סומנה כנשלחה'); } else { toast('אין הודעה שממתינה לשליחה כרגע'); } }
      else if (action === 'edit-template') { openTemplateModal(el.dataset.type); }
      else if (action === 'undo-log') { state.log = state.log.filter((l) => l.id !== el.dataset.id); save(); render(); toast('הסימון בוטל – הפריט חזר להמתנה'); }
      else if (action === 'export') { exportBackup(); }
      else if (action === 'import-trigger') { $('importFile').click(); }
      else if (action === 'demo') { if (!state.clients.length || confirm('לטעון נתוני דוגמה? הנתונים הקיימים יוחלפו בנתוני ההדגמה.')) { seedDemo(); render(); toast('נטענו נתוני דוגמה'); } }
      else if (action === 'clear') { if (confirm('למחוק את כל הלקוחות, התורים וההודעות? אי אפשר לשחזר בלי גיבוי.')) { state = defaultState(); save(); render(); toast('הנתונים נמחקו'); } }
    } catch (err) { console.error(err); toast('משהו השתבש, נסו שוב'); }
  });

  function deleteClientFlow(id) {
    const c = clientById(id); if (!c) return;
    const count = state.appointments.filter((a) => a.clientId === id).length;
    const msg = 'למחוק את הלקוח ' + c.name + '?' + (count ? ' יימחקו גם ' + count + ' התורים שלו.' : '');
    if (!confirm(msg)) return;
    const aptIds = state.appointments.filter((a) => a.clientId === id).map((a) => a.id);
    state.clients = state.clients.filter((x) => x.id !== id);
    state.appointments = state.appointments.filter((a) => a.clientId !== id);
    state.log = state.log.filter((l) => !(l.type === 'reminder' && aptIds.indexOf(l.aptId) !== -1));
    save(); closeModal(); render(); toast('הלקוח נמחק');
  }

  document.addEventListener('submit', function (e) {
    const form = e.target;
    try {
      if (form.id === 'clientForm') {
        e.preventDefault();
        const fd = new FormData(form); const id = fd.get('id'); const name = String(fd.get('name') || '').trim();
        if (!name) return;
        const phone = String(fd.get('phone') || '').trim(); const notes = String(fd.get('notes') || '').trim();
        let newId = id;
        if (id) { const c = clientById(id); if (c) { c.name = name; c.phone = phone; c.notes = notes; } }
        else { newId = uid(); state.clients.push({ id: newId, name: name, phone: phone, notes: notes }); }
        save(); closeModal(); render(); toast(id ? 'פרטי הלקוח עודכנו' : 'הלקוח נוסף בהצלחה');
        if (!id && returnToAppointment) { returnToAppointment = false; openAppointmentModal(null, newId); }
        return;
      }
      if (form.id === 'appointmentForm') {
        e.preventDefault();
        const fd = new FormData(form); const id = fd.get('id');
        const obj = { clientId: String(fd.get('clientId') || ''), date: String(fd.get('date') || ''), time: String(fd.get('time') || ''), service: String(fd.get('service') || '').trim(), status: String(fd.get('status') || 'scheduled'), remind: fd.get('remind') === 'on', notes: String(fd.get('notes') || '').trim() };
        if (!obj.clientId || !obj.date || !obj.time) return;
        if (id) { const a = state.appointments.find((x) => x.id === id); if (a) Object.assign(a, obj); }
        else { state.appointments.push(Object.assign({ id: uid() }, obj)); }
        save(); closeModal(); render(); toast(id ? 'השינויים נשמרו' : 'התור נקבע בהצלחה');
        return;
      }
      if (form.id === 'importForm') {
        e.preventDefault();
        const fd = new FormData(form); const text = String(fd.get('list') || '');
        const added = importClientsText(text);
        save(); closeModal(); render(); toast(added ? 'נוספו ' + added + ' לקוחות' : 'לא נמצאו לקוחות חדשים לייבוא');
        return;
      }
      if (form.id === 'templateForm') {
        e.preventDefault();
        const fd = new FormData(form); const type = fd.get('type'); const tpl = String(fd.get('template') || '').trim();
        if (!tpl) return;
        if (type === 'weekly') state.settings.weeklyTemplate = tpl; else state.settings.reminderTemplate = tpl;
        save(); closeModal(); render(); toast('הנוסח נשמר');
        return;
      }
      if (form.id === 'settingsForm') {
        e.preventDefault();
        const fd = new FormData(form); const s = state.settings;
        s.businessName = String(fd.get('businessName') || '').trim();
        s.ownerName = String(fd.get('ownerName') || '').trim();
        let link = String(fd.get('link') || '').trim();
        if (link && !/^https?:\/\//i.test(link)) link = 'https://' + link;
        s.link = link;
        s.signature = String(fd.get('signature') || '').trim();
        s.remindDayBefore = fd.get('remindDayBefore') === 'on';
        s.remindSameDay = fd.get('remindSameDay') === 'on';
        s.weeklySatTime = String(fd.get('weeklySatTime') || '20:30');
        s.weeklyTueTime = String(fd.get('weeklyTueTime') || '10:00');
        s.reminderTemplate = String(fd.get('reminderTemplate') || '').trim() || defaultSettings().reminderTemplate;
        s.weeklyTemplate = String(fd.get('weeklyTemplate') || '').trim() || defaultSettings().weeklyTemplate;
        save(); render(); toast('ההגדרות נשמרו בהצלחה');
        return;
      }
    } catch (err) { console.error(err); toast('משהו השתבש, נסו שוב'); }
  });

  function parseContactLine(line) {
    let cleaned = String(line || '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return null;
    let phone = '', name = cleaned;
    const m = cleaned.match(/(\+?972[\-\s]?\d[\d\-\s]{7,}|\b0\d[\d\-\s]{7,})/);
    if (m) {
      phone = m[0].trim();
      name = cleaned.replace(m[0], '').replace(/^[\s,;|\t\-–—:]+|[\s,;|\t\-–—:]+$/g, '').trim();
    }
    if (!name) name = phone;
    if (!name) return null;
    return { name: name, phone: phone };
  }
  function importClientsText(text) {
    const lines = String(text || '').split(/\r?\n/);
    let added = 0;
    for (const line of lines) {
      const p = parseContactLine(line); if (!p) continue;
      const norm = normalizePhone(p.phone);
      const dup = state.clients.some((c) => (norm && normalizePhone(c.phone) === norm) || (!norm && c.name.trim().toLowerCase() === p.name.trim().toLowerCase()));
      if (dup) continue;
      state.clients.push({ id: uid(), name: p.name, phone: p.phone, notes: '' });
      added++;
    }
    return added;
  }

  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'clientSearch') {
      const q = e.target.value.trim().toLowerCase();
      document.querySelectorAll('[data-client-card]').forEach((card) => { card.classList.toggle('hidden', q && !card.dataset.search.includes(q)); });
    }
  });

  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'importFile') {
      const file = e.target.files && e.target.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const data = JSON.parse(reader.result);
          if (!data || !Array.isArray(data.clients) || !Array.isArray(data.appointments)) throw new Error('bad');
          state = { settings: Object.assign(defaultSettings(), data.settings || {}), clients: data.clients, appointments: data.appointments, log: Array.isArray(data.log) ? data.log : [] };
          save(); render(); toast('הגיבוי יובא בהצלחה');
        } catch (err) { toast('קובץ הגיבוי אינו תקין'); }
        e.target.value = '';
      };
      reader.readAsText(file);
    }
  });

  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredPrompt = e; const b = $('installBtn'); if (b) b.classList.remove('hidden'); });
  window.addEventListener('appinstalled', function () { deferredPrompt = null; const b = $('installBtn'); if (b) b.classList.add('hidden'); toast('האפליקציה הותקנה'); });

  if ('serviceWorker' in navigator) { window.addEventListener('load', function () { navigator.serviceWorker.register('./sw.js').catch(function () {}); }); }

  (function init() {
    const params = new URLSearchParams(location.search);
    if (params.get('demo') === '1' && state.clients.length === 0) seedDemo();
    render();
  })();
})();
