/* app.js - ממשק האפליקציה + Firebase (כניסה אנונימית אוטומטית, בלי מסך התחברות) */
(function () {
  'use strict';
  const C = window.Calc;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => (n < 0 ? '-' : '') + '₪' + Math.abs(Math.round(n || 0)).toLocaleString('he-IL');
  const today = () => C.iso(new Date());
  const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  const mLabel = m => { const [y, mm] = m.split('-').map(Number); return MONTHS[mm - 1] + ' ' + y; };
  const dShort = s => { const p = s.split('-'); return p[2] + '/' + p[1]; };
  const LEVELS = { must: 'חובה', flex: 'גמיש', optional: 'אופציונלי' };
  const DST = { sure: 'ודאי יורד', maybe: 'לא ודאי', paid: 'ירד ✓' };
  const PAY = { cash: 'מזומן', credit: 'אשראי', bank: 'הוראת קבע/בנק' };

  const S = { inc: [], debts: [], fixed: [], cats: [], exp: [], settings: { cards: [], weekChoice: {}, weekStart: 0 } };
  let user = null, view = 'home', cur = C.monthOf(today()), unsubs = [], db = null, auth = null;
  const dc = name => db.collection('households').doc(HOUSE_ID).collection(name);

  const NAV = [['home', '🏠', 'בית'], ['where', '📊', 'לאן הולך'], ['debts', '💳', 'חובות'], ['credit', '🧾', 'אשראי'], ['more', '☰', 'עוד']];
  const TITLES = { home: 'בית', where: 'לאן הולך הכסף', debts: 'חובות', credit: 'אשראי והתחייבויות', more: 'עוד', fixed: 'הוצאות קבועות ומשתנות', cats: 'קטגוריות', income: 'הכנסות', hist: 'היסטוריית הוצאות' };

  // ---------- התחלה ----------
  function boot() {
    if (typeof FIREBASE_CONFIG === 'undefined' || /PASTE/.test(FIREBASE_CONFIG.apiKey || 'PASTE') || typeof HOUSE_ID === 'undefined' || !HOUSE_ID) {
      $('#app').innerHTML = '<div class="login"><div class="card"><h2>נדרשת הגדרה</h2><p>יש להדביק את הגדרות ה-Firebase בקובץ <b>firebase-config.js</b>.</p></div></div>';
      return;
    }
    firebase.initializeApp(FIREBASE_CONFIG);
    auth = firebase.auth(); db = firebase.firestore();
    $('#app').innerHTML = '<div class="login"><div class="card"><h2>💰 תקציב הבית</h2><p class="sub" style="text-align:center">טוען...</p></div></div>';
    auth.onAuthStateChanged(u => {
      user = u;
      if (u) listen();
      else auth.signInAnonymously().catch(err => {
        console.error(err);
        $('#app').innerHTML = '<div class="login"><div class="card"><h2>שגיאת חיבור</h2><p>לא ניתן להתחבר. בדקו ב-Firebase: Authentication ← Sign-in method ← Anonymous ← Enable. (' + esc(err.code || err.message) + ')</p></div></div>';
      });
    });
  }

  function listen() {
    unlisten();
    ['inc', 'debts', 'fixed', 'cats', 'exp'].forEach(col => {
      unsubs.push(dc(col).onSnapshot(s => { S[col] = s.docs.map(d => Object.assign({ id: d.id }, d.data())); render(); },
        e => { console.error(col, e); toast('שגיאת הרשאה/חיבור: ' + col); }));
    });
    unsubs.push(dc('settings').doc('main').onSnapshot(d => {
      if (!d.exists) { dc('settings').doc('main').set({ cards: [], weekChoice: {}, weekStart: 0 }); return; }
      S.settings = Object.assign({ cards: [], weekChoice: {}, weekStart: 0 }, d.data());
      render();
    }, e => console.error('settings', e)));
    render();
  }
  function unlisten() { unsubs.forEach(f => f()); unsubs = []; }

  // ---------- שלד ----------
  function render() {
    if (!user) return;
    if ($('#modal').classList.contains('show')) return;
    const body = ({ home: vHome, where: vWhere, debts: vDebts, credit: vCredit, more: vMore, fixed: vFixed, cats: vCats, income: vIncome, hist: vHist })[view]();
    const nav = NAV.map(n => `<button class="${(view === n[0] || (n[0] === 'more' && ['fixed', 'cats', 'income', 'hist'].includes(view))) ? 'on' : ''}" data-a="nav" data-v="${n[0]}"><span>${n[1]}</span>${n[2]}</button>`).join('');
    $('#app').innerHTML = `<header><h1>${TITLES[view]}</h1><div class="mnav"><button data-a="mprev">›</button><span>${mLabel(cur)}</span><button data-a="mnext">‹</button></div></header>
      <main>${body}</main><button class="fab" data-a="addexp">+</button><nav>${nav}</nav>`;
  }

  // ---------- תצוגות ----------
  function vHome() {
    const sm = C.summary(S, cur), wk = C.weekly(S, cur, today()), cw = wk.weeks.find(w => w.isCurrent);
    const byCat = C.spentByCat(S, cur);
    let hero;
    if (cw) hero = `<div class="lbl">נשאר השבוע</div><div class="big">${fmt(cw.left)}</div><div class="sm">מסגרת ${fmt(cw.allow)}${cw.carryIn ? ' (כולל ' + fmt(cw.carryIn) + ' שהועברו)' : ''} · הוצאתם ${fmt(cw.spent)}</div>`;
    else hero = `<div class="lbl">נשאר מתקציב החודש</div><div class="big">${fmt(sm.catTotal - sm.spent)}</div><div class="sm">תקציב ${fmt(sm.catTotal)} · הוצאתם ${fmt(sm.spent)}</div>`;
    const neg = (cw ? cw.left : sm.catTotal - sm.spent) < 0;
    const catRows = S.cats.length ? S.cats.map(c => {
      const sp = byCat[c.id] || 0, pct = c.budget > 0 ? sp / c.budget * 100 : (sp > 0 ? 100 : 0);
      return `<div style="margin-bottom:10px"><div class="top"><span>${esc(c.name)}<span class="tag ${c.level}">${LEVELS[c.level] || ''}</span></span><b class="${sp > c.budget ? 'neg' : ''}">${fmt(sp)} / ${fmt(c.budget)}</b></div><div class="bar"><i class="${pct > 100 ? 'over' : pct > 80 ? 'warn' : ''}" style="width:${Math.min(100, pct)}%"></i></div></div>`;
    }).join('') : '<div class="empty">עוד אין קטגוריות. הוסיפו ב: עוד ← קטגוריות.</div>';
    const weeks = wk.weeks.map(w => {
      const nextBase = (wk.weeks[wk.weeks.indexOf(w) + 1] || {}).base;
      let choice = '';
      if (w.isPast && w.left > 0) {
        choice = `<div class="sub" style="margin-top:6px">נשאר עודף ${fmt(w.left)} - מה עושים איתו?${w.explicit ? '' : ' (כרגע: מועבר קדימה)'}</div>
        <div class="seg"><button class="${w.choice === 'carry' ? 'on carry' : ''}" data-a="wchoice" data-d="${w.start}" data-v="carry">להעביר לשבוע הבא${nextBase != null ? ' (' + fmt(nextBase + w.left) + ')' : ''}</button>
        <button class="${w.choice === 'pool' ? 'on pool' : ''}" data-a="wchoice" data-d="${w.start}" data-v="pool">להחזיר לקופה</button></div>`;
      }
      return `<div class="card wk ${w.isCurrent ? 'cur' : ''}" style="${w.isPast ? 'opacity:.92' : ''}"><div class="top"><b>${dShort(w.start)}–${dShort(w.end)}${w.isCurrent ? ' · השבוע' : ''}</b><b class="${w.left < 0 ? 'neg' : 'pos'}">${fmt(w.left)}</b></div>
        <div class="sub">מסגרת ${fmt(w.allow)} · הוצאות ${fmt(w.spent)}</div>${choice}</div>`;
    }).join('');
    return `<div class="card hero ${neg ? 'neg' : ''}">${hero}</div>
      ${S.cats.length === 0 ? '<div class="card">👋 להתחלה: הגדירו <b>הכנסות</b>, <b>חובות</b>, <b>הוצאות קבועות</b> ו<b>קטגוריות</b> דרך "עוד".</div>' : ''}
      <div class="card"><h3>סיכום ${mLabel(cur)}</h3>
        <div class="kv"><span>הכנסות</span><b>${fmt(sm.income)}</b></div>
        <div class="kv"><span>חובות (ודאיים)</span><b>-${fmt(sm.debtsCounted)}</b></div>
        <div class="kv"><span>הוצאות קבועות</span><b>-${fmt(sm.fixedTotal)}</b></div>
        <div class="kv"><span>פנוי לחלוקה</span><b>${fmt(sm.free)}</b></div>
        <div class="kv"><span>הוקצה לקטגוריות</span><b>${fmt(sm.catTotal)}</b></div>
        <div class="kv"><span>${sm.unalloc < 0 ? 'חוסר בתקציב ⚠️' : 'לא הוקצה'}</span><b class="${sm.unalloc < 0 ? 'neg' : 'pos'}">${fmt(sm.unalloc)}</b></div>
        ${sm.debtsMaybe ? `<div class="sub">חובות "לא ודאיים" בסך ${fmt(sm.debtsMaybe)} לא נספרו. אם ירדו, היתרה תהיה ${fmt(sm.unalloc - sm.debtsMaybe)}.</div>` : ''}
      </div>
      <div class="card"><h3>קטגוריות החודש</h3>${catRows}</div>
      <h3 style="margin:14px 4px 6px">תקציב שבועי</h3>${weeks}
      <div class="card"><div class="top"><b>🏺 קופה כללית (עודפים שהוחזרו)</b><b class="pos">${fmt(wk.pool)}</b></div></div>`;
  }

  function vWhere() {
    const w = C.where(S, cur), sm = w.sm, inc = sm.income || 0;
    const colors = { debts: '#dc2626', fixed: '#ea580c', must: '#d97706', flex: '#0d9488', optional: '#2563eb' };
    const rows = w.items.map(i => {
      const p = inc > 0 ? i.v / inc * 100 : 0;
      return `<div style="margin-bottom:12px"><div class="top"><span>${i.label}</span><b>${fmt(i.v)} <span class="sub">(${Math.round(p)}%)</span></b></div><div class="bar"><i style="width:${Math.min(100, p)}%;background:${colors[i.k]}"></i></div></div>`;
    }).join('');
    const optional = w.byLevel.optional;
    return `<div class="card"><h3>הכנסות החודש: ${fmt(inc)}</h3>${rows}</div>
      <div class="card"><div class="kv"><span>🔒 נעול (חובות + קבועות + חובה)</span><b>${fmt(w.locked)}</b></div>
      <div class="kv"><span>🔓 גמיש + אופציונלי</span><b>${fmt(w.byLevel.flex + optional)}</b></div>
      <div class="kv"><span>${sm.unalloc < 0 ? 'חסר' : 'לא מוקצה'}</span><b class="${sm.unalloc < 0 ? 'neg' : 'pos'}">${fmt(sm.unalloc)}</b></div>
      ${sm.unalloc < 0 ? `<div class="sub">כדי לאזן צריך לקצץ ${fmt(-sm.unalloc)}. כדאי להתחיל מהקטגוריות האופציונליות (${fmt(optional)}).</div>` : ''}
      ${sm.debtsMaybe ? `<div class="sub">חובות שלא נספרו כרגע: ${fmt(sm.debtsMaybe)}</div>` : ''}</div>`;
  }

  function vDebts() {
    const sm = C.summary(S, cur);
    const totalRem = C.sum(S.debts, d => C.debtRemaining(d));
    const rows = S.debts.length ? S.debts.map(d => {
      const st = C.debtStatus(d, cur), a = C.debtAmount(d, cur);
      return `<div class="card"><div class="top"><b>${esc(d.name)}</b><b>${fmt(a)} <span class="sub">/ חודש</span></b></div>
        <div class="sub">יתרה לסגירה: ${fmt(C.debtRemaining(d))}${d.day ? ' · יום חיוב ' + esc(d.day) : ''}${d.interest ? ' · ריבית ' + esc(d.interest) + '%' : ''}</div>
        <div class="seg">${['sure', 'maybe', 'paid'].map(s => `<button class="${st === s ? 'on ' + s : ''}" data-a="dstat" data-id="${d.id}" data-v="${s}">${DST[s]}</button>`).join('')}</div>
        <div class="row"><button class="lnk" data-a="damt" data-id="${d.id}">סכום החודש</button><button class="lnk" data-a="dedit" data-id="${d.id}">ערוך חוב</button></div></div>`;
    }).join('') : '<div class="empty">עוד אין חובות. לחצו "הוסף חוב".</div>';
    return `<div class="card"><div class="kv"><span>סך יתרות חובות</span><b>${fmt(totalRem)}</b></div>
      <div class="kv"><span>יורד החודש (ודאי + ירד)</span><b>${fmt(sm.debtsCounted)}</b></div>
      <div class="kv"><span>לא ודאי החודש</span><b>${fmt(sm.debtsMaybe)}</b></div>
      <div class="sub">"ודאי" ו"ירד" נספרים בתקציב. "לא ודאי" לא נספר. אם באמצע החודש המצב טוב, סמנו "ירד".</div></div>
      ${rows}<button class="btn pri full" data-a="dnew">+ הוסף חוב</button>`;
  }

  function vFixed() {
    const rows = S.fixed.length ? S.fixed.map(f => {
      const a = C.fixedAmount(f, cur), edited = ((f.monthly || {})[C.mk(cur)] || {}).actual != null;
      const card = f.pay === 'credit' ? (S.settings.cards.find(c => c.id === f.cardId) || {}).name : '';
      return `<div class="card"><div class="top"><b>${esc(f.name)}</b><b>${fmt(a)}</b></div>
        <div class="sub">${f.kind === 'variable' ? 'משתנה' : 'קבוע'} · ${PAY[f.pay] || ''}${card ? ' (' + esc(card) + ')' : ''}${f.kind === 'variable' || edited ? ' · הערכה ' + fmt(f.amount) : ''}${edited ? ' · עודכן בפועל' : ''}</div>
        <div class="row"><button class="lnk" data-a="fact" data-id="${f.id}">סכום בפועל החודש</button><button class="lnk" data-a="fedit" data-id="${f.id}">ערוך</button></div></div>`;
    }).join('') : '<div class="empty">עוד אין הוצאות קבועות.</div>';
    return `<div class="card"><div class="kv"><span>סך קבועות החודש</span><b>${fmt(C.summary(S, cur).fixedTotal)}</b></div></div>${rows}<button class="btn pri full" data-a="fnew">+ הוסף הוצאה קבועה/משתנה</button>`;
  }

  function vCats() {
    const by = C.spentByCat(S, cur);
    const rows = S.cats.length ? S.cats.map(c => `<div class="card" data-a="cedit" data-id="${c.id}"><div class="top"><b>${esc(c.name)}</b><b>${fmt(c.budget)}</b></div>
      <div class="sub"><span class="tag ${c.level}">${LEVELS[c.level] || ''}</span>${c.credit ? '<span class="tag credit">מותר באשראי</span>' : ''} הוצאתם החודש ${fmt(by[c.id] || 0)}</div></div>`).join('') : '<div class="empty">עוד אין קטגוריות.</div>';
    return `<div class="card"><div class="kv"><span>סך תקציב קטגוריות</span><b>${fmt(C.summary(S, cur).catTotal)}</b></div><div class="sub">הקשה על קטגוריה לעריכה. התקציב הוא חודשי, והמערכת מחלקת אותו לשבועות.</div></div>${rows}<button class="btn pri full" data-a="cnew">+ הוסף קטגוריה</button>`;
  }

  function vIncome() {
    const items = S.inc.filter(i => i.month === cur);
    const rows = items.length ? items.map(i => `<div class="card" data-a="iedit" data-id="${i.id}"><div class="top"><b>${esc(i.name)}</b><b class="pos">${fmt(i.amount)}</b></div></div>`).join('') : '<div class="empty">אין הכנסות לחודש זה.</div>';
    return `<div class="card"><div class="kv"><span>סך הכנסות ${mLabel(cur)}</span><b>${fmt(C.sum(items, i => i.amount))}</b></div></div>${rows}
      <button class="btn pri full" data-a="inew">+ הוסף הכנסה</button><div class="row"><button class="btn full" data-a="icopy">העתק הכנסות מהחודש הקודם</button></div>`;
  }

  function vHist() {
    const ex = S.exp.filter(e => C.monthOf(e.date) === cur).sort((a, b) => b.date.localeCompare(a.date));
    const rows = ex.length ? ex.map(e => {
      const c = S.cats.find(x => x.id === e.catId), card = S.settings.cards.find(x => x.id === e.cardId);
      return `<div class="card" data-a="eedit" data-id="${e.id}"><div class="top"><b>${esc(c ? c.name : (e.catName || '—'))}</b><b>${fmt(e.amount)}</b></div>
        <div class="sub">${dShort(e.date)} · ${PAY[e.pay]}${e.pay === 'credit' && card ? ' (' + esc(card.name) + ')' : ''}${e.pay === 'credit' ? (e.charged ? ' · חויב' : ' · ממתין לחיוב') : ''}${e.note ? ' · ' + esc(e.note) : ''}</div></div>`;
    }).join('') : '<div class="empty">אין הוצאות בחודש זה.</div>';
    return `<div class="card"><div class="kv"><span>סך הוצאות (${ex.length})</span><b>${fmt(C.sum(ex, e => e.amount))}</b></div></div>${rows}`;
  }

  function vCredit() {
    const real = C.monthOf(today());
    const cards = S.settings.cards || [];
    const noCard = S.exp.filter(e => e.pay === 'credit' && !e.cardId && !e.charged);
    const rows = cards.map(c => {
      const p = C.cardPending(S, c, real), nc = C.nextCharge(c, today());
      return `<div class="card"><div class="top"><b>${esc(c.name)}</b><span class="sub">חיוב ב-${esc(c.day)} לחודש</span></div>
        <div class="kv"><span>חיוב צפוי ${dShort(nc)}</span><b>${fmt(p.total)}</b></div>
        <div class="sub">הוצאות שנרשמו: ${fmt(p.exps)} (${p.count}) · קבועות באשראי: ${fmt(p.fixedIn)}</div>
        <div class="row"><button class="btn pri" data-a="charged" data-id="${c.id}">החיוב ירד ✓</button><button class="lnk" data-a="cardedit" data-id="${c.id}">ערוך כרטיס</button></div></div>`;
    }).join('') || '<div class="empty">הוסיפו כרטיס אשראי (או כמה) עם יום חיוב, כדי לראות כמה יורד בכל חיוב.</div>';
    const trend = C.creditTrend(S, cur, 6).map(t => `<div style="margin-bottom:8px"><div class="top"><span>${mLabel(t.m)}</span><b>${Math.round(t.pct)}%</b></div><div class="bar"><i class="${t.pct > 60 ? 'over' : t.pct > 30 ? 'warn' : ''}" style="width:${Math.min(100, t.pct)}%"></i></div></div>`).join('');
    return `${rows}<button class="btn full" data-a="cardnew">+ הוסף כרטיס / יום חיוב</button>
      ${noCard.length ? `<div class="card" style="margin-top:10px">⚠️ ${noCard.length} הוצאות באשראי ללא כרטיס (${fmt(C.sum(noCard, e => e.amount))}). ערכו אותן בהיסטוריה.</div>` : ''}
      <div class="card" style="margin-top:10px"><h3>אחוז האשראי מכלל ההוצאות</h3>${trend}<div class="sub">המטרה: שהאחוז ירד עם הזמן, ויישאר רק מה שאי אפשר לשלם במזומן.</div></div>`;
  }

  function vMore() {
    const b = (v, t) => `<button class="btn full" style="margin-bottom:8px;text-align:right" data-a="nav" data-v="${v}">${t}</button>`;
    return `${b('income', '💵 הכנסות')}${b('fixed', '📌 הוצאות קבועות ומשתנות')}${b('cats', '🗂️ קטגוריות ותקציבים')}${b('hist', '📜 היסטוריית הוצאות')}
      <div class="card"><div class="sub">הנתונים משותפים לכל מי שמשתמש באפליקציה מהקישור שלכם, ומתעדכנים בזמן אמת.</div></div>`;
  }

  // ---------- טפסים ----------
  function openForm(title, fields, vals, onSave, onDel) {
    vals = vals || {};
    const fh = f => {
      const v = vals[f.k] != null ? vals[f.k] : (f.def != null ? f.def : '');
      let inp;
      if (f.type === 'select') inp = `<select name="${f.k}">${f.options.map(o => `<option value="${esc(o[0])}" ${String(o[0]) === String(v) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
      else if (f.type === 'check') return `<div class="fld chk" data-w="${f.k}"><label><input type="checkbox" name="${f.k}" ${v ? 'checked' : ''}> ${f.label}</label></div>`;
      else if (f.type === 'number') inp = `<input name="${f.k}" inputmode="decimal" value="${esc(v)}" ${f.req ? 'required' : ''} autocomplete="off">`;
      else inp = `<input name="${f.k}" type="${f.type || 'text'}" value="${esc(v)}" ${f.req ? 'required' : ''} autocomplete="off">`;
      return `<div class="fld" data-w="${f.k}"><label>${f.label}</label>${inp}</div>`;
    };
    const m = $('#modal');
    m.innerHTML = `<div class="sheet"><h3>${title}</h3><form id="f">${fields.map(fh).join('')}<div class="row"><button class="btn pri" type="submit">שמירה</button>${onDel ? '<button type="button" class="btn dng" id="fdel">מחיקה</button>' : ''}<button type="button" class="btn" id="fcan">ביטול</button></div></form></div>`;
    m.classList.add('show');
    const form = $('#f');
    const read = () => {
      const o = {};
      fields.forEach(f => {
        const el = form.elements[f.k]; if (!el) return;
        if (f.type === 'check') o[f.k] = el.checked;
        else if (f.type === 'number') { const n = parseFloat(String(el.value).replace(',', '.')); o[f.k] = isNaN(n) ? null : n; }
        else o[f.k] = el.value.trim();
      });
      return o;
    };
    const toggle = () => {
      const o = {}; fields.forEach(f => { const el = form.elements[f.k]; if (el) o[f.k] = f.type === 'check' ? el.checked : el.value; });
      fields.forEach(f => { if (f.showIf) { const w = form.querySelector(`[data-w="${f.k}"]`); w.classList.toggle('hide', String(o[f.showIf.k]) !== String(f.showIf.v)); } });
    };
    form.addEventListener('change', toggle); toggle();
    $('#fcan').onclick = closeForm;
    m.onclick = e => { if (e.target === m) closeForm(); };
    if (onDel) $('#fdel').onclick = async () => { if (confirm('למחוק?')) { try { await onDel(); closeForm(); } catch (e) { fail(e); } } };
    form.onsubmit = async e => {
      e.preventDefault();
      const o = read();
      for (const f of fields) { if (f.req && f.type === 'number' && o[f.k] == null) { toast('יש להזין ' + f.label); return; } }
      try { const r = await onSave(o); if (r !== false) closeForm(); } catch (err) { fail(err); }
    };
    const first = form.querySelector('input:not([type=checkbox]),select'); if (first && !vals.id) setTimeout(() => first.focus(), 50);
  }
  function closeForm() { const m = $('#modal'); m.classList.remove('show'); m.innerHTML = ''; render(); }
  function fail(e) { console.error(e); toast('השמירה נכשלה: ' + (e.code || e.message)); }
  let tt; function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('show'), 2800); }

  const cardOpts = () => [['', 'ללא כרטיס'], ...(S.settings.cards || []).map(c => [c.id, c.name + ' (' + c.day + ')'])];
  const clean = o => { const r = {}; Object.keys(o).forEach(k => { if (o[k] !== undefined) r[k] = o[k]; }); return r; };

  function expForm(e) {
    if (!S.cats.length) { toast('קודם הגדירו קטגוריה'); view = 'cats'; render(); return; }
    const edit = !!e; e = e || { date: today(), pay: 'cash' };
    openForm(edit ? 'עריכת הוצאה' : 'הוצאה חדשה', [
      { k: 'amount', label: 'סכום', type: 'number', req: true },
      { k: 'catId', label: 'קטגוריה', type: 'select', options: S.cats.map(c => [c.id, c.name]) },
      { k: 'pay', label: 'אמצעי תשלום', type: 'select', options: [['cash', 'מזומן'], ['credit', 'אשראי']] },
      { k: 'cardId', label: 'כרטיס אשראי', type: 'select', options: cardOpts(), showIf: { k: 'pay', v: 'credit' } },
      { k: 'date', label: 'תאריך', type: 'date' },
      { k: 'note', label: 'הערה (לא חובה)' }
    ], e, async o => {
      const cat = S.cats.find(c => c.id === o.catId);
      if (o.pay === 'credit' && cat && !cat.credit && !confirm('הקטגוריה "' + cat.name + '" לא מסומנת כמותרת באשראי. לרשום בכל זאת?')) return false;
      const data = clean({ date: o.date || today(), amount: o.amount, catId: o.catId, catName: cat ? cat.name : '', pay: o.pay, cardId: o.pay === 'credit' ? (o.cardId || '') : '', note: o.note || '' });
      if (edit) await dc('exp').doc(e.id).set(data, { merge: true });
      else await dc('exp').add(Object.assign(data, { charged: false, ts: firebase.firestore.FieldValue.serverTimestamp() }));
      if (cat && !edit) {
        const left = cat.budget - ((C.spentByCat(S, C.monthOf(data.date))[cat.id] || 0) + o.amount);
        toast(left >= 0 ? 'נשמר. נשאר ב"' + cat.name + '": ' + fmt(left) : 'נשמר. חריגה של ' + fmt(-left) + ' ב"' + cat.name + '"');
      } else toast('נשמר');
    }, edit ? () => dc('exp').doc(e.id).delete() : null);
  }

  function debtForm(d) {
    const edit = !!d; d = d || { defaultStatus: 'sure' };
    openForm(edit ? 'עריכת חוב' : 'חוב חדש', [
      { k: 'name', label: 'שם הנושה / החוב', req: true },
      { k: 'balance', label: 'יתרה נוכחית לסגירה', type: 'number', req: true },
      { k: 'payment', label: 'תשלום חודשי', type: 'number', req: true },
      { k: 'day', label: 'יום חיוב בחודש (לא חובה)', type: 'number' },
      { k: 'interest', label: 'ריבית שנתית % (לא חובה)', type: 'number' },
      { k: 'defaultStatus', label: 'ברירת מחדל בכל חודש', type: 'select', options: [['sure', 'ודאי יורד'], ['maybe', 'לא ודאי / אופציונלי']] }
    ], d, async o => {
      const data = clean({ name: o.name, balance: o.balance, payment: o.payment, day: o.day, interest: o.interest, defaultStatus: o.defaultStatus });
      if (edit) await dc('debts').doc(d.id).set(data, { merge: true }); else await dc('debts').add(Object.assign(data, { monthly: {} }));
    }, edit ? () => dc('debts').doc(d.id).delete() : null);
  }

  function fixedForm(f) {
    const edit = !!f; f = f || { kind: 'fixed', pay: 'bank' };
    openForm(edit ? 'עריכת הוצאה קבועה' : 'הוצאה קבועה/משתנה חדשה', [
      { k: 'name', label: 'שם (לימודים, חשמל, טלפון...)', req: true },
      { k: 'kind', label: 'סוג', type: 'select', options: [['fixed', 'קבועה בסכום'], ['variable', 'משתנה (הערכה)']] },
      { k: 'amount', label: 'סכום / הערכה חודשית', type: 'number', req: true },
      { k: 'pay', label: 'אופן תשלום', type: 'select', options: [['bank', 'הוראת קבע/בנק'], ['credit', 'אשראי'], ['cash', 'מזומן']] },
      { k: 'cardId', label: 'כרטיס אשראי', type: 'select', options: cardOpts(), showIf: { k: 'pay', v: 'credit' } }
    ], f, async o => {
      const data = clean({ name: o.name, kind: o.kind, amount: o.amount, pay: o.pay, cardId: o.pay === 'credit' ? (o.cardId || '') : '' });
      if (edit) await dc('fixed').doc(f.id).set(data, { merge: true }); else await dc('fixed').add(Object.assign(data, { monthly: {} }));
    }, edit ? () => dc('fixed').doc(f.id).delete() : null);
  }

  function catForm(c) {
    const edit = !!c; c = c || { level: 'flex', credit: false };
    openForm(edit ? 'עריכת קטגוריה' : 'קטגוריה חדשה', [
      { k: 'name', label: 'שם (אוכל, דמי כיס, ביגוד...)', req: true },
      { k: 'budget', label: 'תקציב חודשי', type: 'number', req: true },
      { k: 'level', label: 'רמת חשיבות', type: 'select', options: [['must', 'חובה'], ['flex', 'גמיש'], ['optional', 'אופציונלי']] },
      { k: 'credit', label: 'מותר לשלם בה באשראי', type: 'check' }
    ], c, async o => {
      const data = { name: o.name, budget: o.budget, level: o.level, credit: !!o.credit };
      if (edit) await dc('cats').doc(c.id).set(data, { merge: true }); else await dc('cats').add(data);
    }, edit ? () => dc('cats').doc(c.id).delete() : null);
  }

  function incForm(i) {
    const edit = !!i; i = i || {};
    openForm(edit ? 'עריכת הכנסה' : 'הכנסה חדשה ל-' + mLabel(cur), [
      { k: 'name', label: 'מקור (משכורת, קצבה...)', req: true }, { k: 'amount', label: 'סכום', type: 'number', req: true }
    ], i, async o => {
      const data = { name: o.name, amount: o.amount };
      if (edit) await dc('inc').doc(i.id).set(data, { merge: true }); else await dc('inc').add(Object.assign(data, { month: cur }));
    }, edit ? () => dc('inc').doc(i.id).delete() : null);
  }

  function cardForm(c) {
    const edit = !!c; c = c || { day: 10 };
    openForm(edit ? 'עריכת כרטיס' : 'כרטיס / יום חיוב חדש', [
      { k: 'name', label: 'שם (ויזה, מאסטרקארד...)', req: true }, { k: 'day', label: 'יום חיוב בחודש', type: 'number', req: true }
    ], c, async o => {
      const day = Math.min(31, Math.max(1, Math.round(o.day)));
      const cards = (S.settings.cards || []).map(k => Object.assign({}, k));
      if (edit) { const x = cards.find(k => k.id === c.id); x.name = o.name; x.day = day; }
      else cards.push({ id: 'c' + Date.now().toString(36), name: o.name, day, chargedFixed: {} });
      await dc('settings').doc('main').set({ cards }, { merge: true });
    }, edit ? () => dc('settings').doc('main').set({ cards: S.settings.cards.filter(k => k.id !== c.id) }, { merge: true }) : null);
  }

  // ---------- פעולות ----------
  document.addEventListener('click', async ev => {
    const t = ev.target.closest('[data-a]'); if (!t || !user) return;
    const a = t.dataset.a, id = t.dataset.id, v = t.dataset.v;
    const by = arr => arr.find(x => x.id === id);
    try {
      switch (a) {
        case 'nav': view = v; render(); window.scrollTo(0, 0); break;
        case 'mprev': cur = C.addMonth(cur, -1); render(); break;
        case 'mnext': cur = C.addMonth(cur, 1); render(); break;
        case 'addexp': expForm(); break;
        case 'eedit': expForm(by(S.exp)); break;
        case 'wchoice': await dc('settings').doc('main').set({ weekChoice: { [C.wk(t.dataset.d)]: v } }, { merge: true }); break;
        case 'dnew': debtForm(); break;
        case 'dedit': debtForm(by(S.debts)); break;
        case 'dstat': {
          const d = by(S.debts), rec = { status: v };
          if (v === 'paid') rec.amount = C.debtAmount(d, cur);
          await dc('debts').doc(id).set({ monthly: { [C.mk(cur)]: rec } }, { merge: true });
          if (v === 'paid') toast('סומן שירד. היתרה לסגירה עודכנה');
          break;
        }
        case 'damt': {
          const d = by(S.debts);
          openForm('סכום ל-' + mLabel(cur) + ': ' + d.name, [{ k: 'amount', label: 'סכום החודש', type: 'number', req: true }], { amount: C.debtAmount(d, cur) },
            o => dc('debts').doc(id).set({ monthly: { [C.mk(cur)]: { amount: o.amount } } }, { merge: true }));
          break;
        }
        case 'fnew': fixedForm(); break;
        case 'fedit': fixedForm(by(S.fixed)); break;
        case 'fact': {
          const f = by(S.fixed);
          openForm('סכום בפועל ל-' + mLabel(cur) + ': ' + f.name, [{ k: 'actual', label: 'סכום בפועל (הערכה: ' + fmt(f.amount) + ')', type: 'number', req: true }], { actual: C.fixedAmount(f, cur) },
            o => dc('fixed').doc(id).set({ monthly: { [C.mk(cur)]: { actual: o.actual } } }, { merge: true }));
          break;
        }
        case 'cnew': catForm(); break;
        case 'cedit': catForm(by(S.cats)); break;
        case 'inew': incForm(); break;
        case 'iedit': incForm(by(S.inc)); break;
        case 'icopy': {
          const prev = C.addMonth(cur, -1), have = S.inc.filter(i => i.month === cur).map(i => i.name);
          const src = S.inc.filter(i => i.month === prev && !have.includes(i.name));
          if (!src.length) { toast('אין מה להעתיק'); break; }
          const b = db.batch(); src.forEach(i => b.set(dc('inc').doc(), { month: cur, name: i.name, amount: i.amount })); await b.commit(); toast('הועתקו ' + src.length + ' הכנסות');
          break;
        }
        case 'cardnew': cardForm(); break;
        case 'cardedit': cardForm((S.settings.cards || []).find(c => c.id === id)); break;
        case 'charged': {
          const real = C.monthOf(today()), card = S.settings.cards.find(c => c.id === id), p = C.cardPending(S, card, real);
          if (!confirm('לסמן שהחיוב של ' + card.name + ' ירד (' + fmt(p.total) + ')?')) break;
          const b = db.batch(); p.unch.forEach(e => b.update(dc('exp').doc(e.id), { charged: true }));
          const cards = S.settings.cards.map(c => c.id === id ? Object.assign({}, c, { chargedFixed: Object.assign({}, c.chargedFixed || {}, { [C.mk(real)]: true }) }) : c);
          b.set(dc('settings').doc('main'), { cards }, { merge: true });
          await b.commit(); toast('סומן שהחיוב ירד');
          break;
        }
      }
    } catch (e) { fail(e); }
  });

  boot();
})();
