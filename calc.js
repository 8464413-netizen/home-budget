/* calc.js - כל החישובים של האפליקציה (בלי תלות ב-Firebase) */
(function (root) {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const monthOf = s => s.slice(0, 7);
  const dim = m => { const [y, mm] = m.split('-').map(Number); return new Date(y, mm, 0).getDate(); };
  const addMonth = (m, n) => { const [y, mm] = m.split('-').map(Number); const d = new Date(y, mm - 1 + n, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
  const mk = m => 'm' + m.replace('-', '');
  const wk = d => 'w' + d.replace(/-/g, '');
  const sum = (a, f) => a.reduce((t, x) => t + (Number(f(x)) || 0), 0);

  // שבועות של חודש (שבוע מתחיל ביום ראשון). שבוע חלקי בתחילת/סוף חודש נחשב לפי מספר הימים שלו.
  function weeks(m, ws) {
    ws = ws || 0;
    const [y, mm] = m.split('-').map(Number);
    const n = dim(m), out = [];
    let start = 1;
    while (start <= n) {
      const dt = new Date(y, mm - 1, start);
      const dow = (dt.getDay() - ws + 7) % 7;
      const end = Math.min(n, start + (6 - dow));
      out.push({ start: iso(new Date(y, mm - 1, start)), end: iso(new Date(y, mm - 1, end)), days: end - start + 1 });
      start = end + 1;
    }
    return out;
  }

  // ---- חובות ----
  const debtRec = (d, m) => (d.monthly || {})[mk(m)] || {};
  const debtStatus = (d, m) => debtRec(d, m).status || d.defaultStatus || 'sure';
  const debtAmount = (d, m) => { const r = debtRec(d, m); return r.amount != null ? Number(r.amount) : (Number(d.payment) || 0); };
  const debtPaidTotal = d => sum(Object.values(d.monthly || {}).filter(x => x.status === 'paid'), x => x.amount != null ? x.amount : d.payment);
  const debtRemaining = d => Math.max(0, (Number(d.balance) || 0) - debtPaidTotal(d));

  // ---- הוצאות קבועות/משתנות ----
  const fixedAmount = (f, m) => { const r = (f.monthly || {})[mk(m)]; return r && r.actual != null ? Number(r.actual) : (Number(f.amount) || 0); };

  // ---- סיכום חודשי ----
  function summary(S, m) {
    const income = sum(S.inc.filter(i => i.month === m), i => i.amount);
    let debtsCounted = 0, debtsMaybe = 0, debtsPaid = 0;
    S.debts.forEach(d => {
      const st = debtStatus(d, m), a = debtAmount(d, m);
      if (st === 'maybe') debtsMaybe += a;
      else { debtsCounted += a; if (st === 'paid') debtsPaid += a; }
    });
    const fixedTotal = sum(S.fixed, f => fixedAmount(f, m));
    const catTotal = sum(S.cats, c => c.budget);
    const free = income - debtsCounted - fixedTotal;
    const unalloc = free - catTotal;
    const ex = S.exp.filter(e => monthOf(e.date) === m);
    const spent = sum(ex, e => e.amount);
    const creditVar = sum(ex.filter(e => e.pay === 'credit'), e => e.amount);
    const creditFixed = sum(S.fixed.filter(f => f.pay === 'credit'), f => fixedAmount(f, m));
    const totalOut = spent + fixedTotal;
    const creditPct = totalOut > 0 ? (creditVar + creditFixed) / totalOut * 100 : 0;
    return { income, debtsCounted, debtsMaybe, debtsPaid, fixedTotal, catTotal, free, unalloc, spent, creditVar, creditFixed, creditPct,
             unallocIfMaybeFree: unalloc + debtsMaybe };
  }

  function spentByCat(S, m) {
    const r = {};
    S.exp.filter(e => monthOf(e.date) === m).forEach(e => { r[e.catId] = (r[e.catId] || 0) + (Number(e.amount) || 0); });
    return r;
  }

  // ---- תקציב שבועי עם יתרה ----
  // מסגרת שבוע = (סך תקציבי הקטגוריות × ימי השבוע / ימי החודש) + יתרה שהועברה.
  // שבוע שעבר עם עודף: 'carry' (לשבוע הבא) או 'pool' (לקופה כללית). חריגה תמיד עוברת קדימה.
  function weekly(S, m, todayIso) {
    const ws = (S.settings && S.settings.weekStart) || 0;
    const W = weeks(m, ws), n = dim(m);
    const budget = sum(S.cats, c => c.budget);
    const choices = (S.settings && S.settings.weekChoice) || {};
    let carry = 0, pool = 0;
    const out = W.map(w => {
      const base = budget * w.days / n;
      const allow = base + carry;
      const spent = sum(S.exp.filter(e => e.date >= w.start && e.date <= w.end), e => e.amount);
      const left = allow - spent;
      const explicit = choices[wk(w.start)];
      const choice = explicit || 'carry';
      const isPast = w.end < todayIso;
      const isCurrent = w.start <= todayIso && todayIso <= w.end;
      let carryOut = left, toPool = 0;
      if (left > 0 && choice === 'pool' && isPast) { toPool = left; carryOut = 0; }
      pool += toPool;
      const row = Object.assign({}, w, { base, carryIn: carry, allow, spent, left, choice, explicit: !!explicit, isPast, isCurrent, toPool, carryOut });
      carry = carryOut;
      return row;
    });
    return { weeks: out, pool, budget };
  }

  // ---- אשראי ----
  function cardPending(S, card, m) {
    const unch = S.exp.filter(e => e.pay === 'credit' && (e.cardId || '') === (card.id || '') && !e.charged);
    const exps = sum(unch, e => e.amount);
    const fixedDone = (card.chargedFixed || {})[mk(m)];
    const fixedIn = fixedDone ? 0 : sum(S.fixed.filter(f => f.pay === 'credit' && (f.cardId || '') === (card.id || '')), f => fixedAmount(f, m));
    return { exps, fixedIn, total: exps + fixedIn, count: unch.length, unch };
  }
  function nextCharge(card, todayIso) {
    const t = new Date(todayIso + 'T00:00:00');
    const day = Number(card.day) || 10;
    let y = t.getFullYear(), mo = t.getMonth();
    if (t.getDate() > day) mo += 1;
    const last = new Date(y, mo + 1, 0).getDate();
    return iso(new Date(y, mo, Math.min(day, last)));
  }
  function creditTrend(S, m, n) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) { const mm = addMonth(m, -i); out.push({ m: mm, pct: summary(S, mm).creditPct }); }
    return out;
  }

  // ---- לאן הולך הכסף ----
  function where(S, m) {
    const sm = summary(S, m);
    const byLevel = { must: 0, flex: 0, optional: 0 };
    S.cats.forEach(c => { byLevel[c.level || 'flex'] += Number(c.budget) || 0; });
    const items = [
      { k: 'debts', label: 'החזרי חובות (ודאיים)', v: sm.debtsCounted },
      { k: 'fixed', label: 'הוצאות קבועות', v: sm.fixedTotal },
      { k: 'must', label: 'קטגוריות חובה', v: byLevel.must },
      { k: 'flex', label: 'קטגוריות גמישות', v: byLevel.flex },
      { k: 'optional', label: 'קטגוריות אופציונליות', v: byLevel.optional }
    ];
    return { items, sm, locked: sm.debtsCounted + sm.fixedTotal + byLevel.must, byLevel };
  }

  root.Calc = { pad, iso, monthOf, dim, addMonth, mk, wk, sum, weeks, debtRec, debtStatus, debtAmount, debtPaidTotal, debtRemaining,
                fixedAmount, summary, spentByCat, weekly, cardPending, nextCharge, creditTrend, where };
  if (typeof module !== 'undefined') module.exports = root.Calc;
})(typeof window !== 'undefined' ? window : globalThis);
