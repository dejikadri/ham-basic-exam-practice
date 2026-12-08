'use strict';

/* =========================================================================
   Ham Radio Basic Exam Practice — vanilla JS, no build step.
   Data: window.QUESTIONS (questions.js), generated from the ISED PDF.
   Each question: { id: "B-001-001-001", q: text, o: [4 options], a: index }
   ========================================================================= */

const SECTIONS = {
  'B-001': 'Regulations and Policies',
  'B-002': 'Operating and Procedures',
  'B-003': 'Station Assembly, Practice and Safety',
  'B-004': 'Circuit Components',
  'B-005': 'Basic Electronics and Theory',
  'B-006': 'Feedlines and Antenna Systems',
  'B-007': 'Radio Wave Propagation',
  'B-008': 'Interference and Suppression',
};
const PASS = 70;          // % to pass
const HONOURS = 80;       // % for honours (HF access)
const MASTER_STREAK = 3;  // correct in a row to count as "mastered"
const STORE_KEY = 'hamBasicPractice.v1';
const LETTERS = ['A', 'B', 'C', 'D'];

const QUESTIONS = window.QUESTIONS || [];
const QMAP = new Map(QUESTIONS.map(q => [q.id, q]));
const secOf = id => id.slice(0, 5);
const groupOf = id => id.slice(0, 9);
const app = document.getElementById('app');

/* ---------------------------- storage ---------------------------- */

function defaults() {
  return {
    stats: {},   // id -> { n: attempts, c: correct, s: current streak, t: last time }
    exams: [],   // { d, score, total, secs: {sec: [correct, total]}, dur }
    days: [],    // ISO dates with any study activity
    settings: { theme: 'auto', shuffle: true, size: 25, timer: 0 },
  };
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && s.stats) {
      const d = defaults();
      return { ...d, ...s, settings: { ...d.settings, ...s.settings } };
    }
  } catch (e) { /* fall through */ }
  return defaults();
}
let S = load();
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { console.warn('Could not save progress', e); }
}
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local time

function record(id, correct) {
  const st = S.stats[id] || (S.stats[id] = { n: 0, c: 0, s: 0 });
  st.n++;
  if (correct) { st.c++; st.s++; } else { st.s = 0; }
  st.t = Date.now();
  const d = today();
  if (S.days[S.days.length - 1] !== d) S.days.push(d);
  save();
}

/* status: unseen | mastered | weak (missed before, not yet re-mastered) | learning */
function status(id) {
  const st = S.stats[id];
  if (!st || !st.n) return 'unseen';
  if (st.s >= MASTER_STREAK) return 'mastered';
  if (st.c < st.n) return 'weak';
  return 'learning';
}
const weakIds = () => QUESTIONS.filter(q => status(q.id) === 'weak').map(q => q.id);

function studyStreak() {
  const set = new Set(S.days);
  const d = new Date();
  if (!set.has(d.toLocaleDateString('en-CA'))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(d.toLocaleDateString('en-CA'))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

/* ---------------------------- helpers ---------------------------- */

const h = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const optionOrder = () => (S.settings.shuffle ? shuffle([0, 1, 2, 3]) : [0, 1, 2, 3]);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const fmtTime = sec => {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60, hr = Math.floor(m / 60);
  return hr ? `${hr}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const fmtDate = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
function verdict(p) {
  if (p >= HONOURS) return { cls: 'honours', text: 'Pass with Honours' };
  if (p >= PASS) return { cls: 'pass', text: 'Pass' };
  return { cls: 'fail', text: 'Not yet — keep practising' };
}

function applyTheme() {
  const t = S.settings.theme;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

/* ------------------------- session state ------------------------- */
// The one active practice / flashcard / exam session (not persisted).
let session = null;
let lastResult = null;
let timerHandle = null;

function stopTimer() { clearInterval(timerHandle); timerHandle = null; }

function startPractice(ids, label) {
  if (!ids.length) return;
  session = {
    kind: 'practice', label,
    items: ids.map(id => ({ id, order: optionOrder(), pick: null })),
    i: 0, correct: 0,
  };
  go('practice');
}

function startFlash(ids, label) {
  if (!ids.length) return;
  session = { kind: 'flash', label, items: shuffle(ids).map(id => ({ id, known: null })), i: 0, shown: false };
  go('flash');
}

// Prefer questions that aren't mastered yet, then the rest; trim to session size.
function pickForPractice(pool) {
  const notMastered = shuffle(pool.filter(id => status(id) !== 'mastered'));
  const mastered = shuffle(pool.filter(id => status(id) === 'mastered'));
  const size = S.settings.size === 0 ? pool.length : S.settings.size;
  return notMastered.concat(mastered).slice(0, size);
}

// Like the real exam: one question from each of the 100 sub-topics.
function startExam() {
  const groups = new Map();
  for (const q of QUESTIONS) {
    const g = groupOf(q.id);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(q.id);
  }
  const ids = [...groups.values()].map(list => list[Math.floor(Math.random() * list.length)]);
  session = {
    kind: 'exam',
    items: ids.map(id => ({ id, order: optionOrder(), pick: null, flag: false })),
    i: 0, started: Date.now(),
    limit: S.settings.timer ? S.settings.timer * 60 : 0,
    showGrid: false,
  };
  go('exam');
}

function finishExam() {
  stopTimer();
  const s = session;
  const secs = {};
  let score = 0;
  for (const it of s.items) {
    const q = QMAP.get(it.id);
    const ok = it.pick === q.a;
    if (ok) score++;
    const k = secOf(it.id);
    secs[k] = secs[k] || [0, 0];
    secs[k][1]++;
    if (ok) secs[k][0]++;
    if (it.pick !== null) record(it.id, ok);
    else record(it.id, false);
  }
  const entry = { d: Date.now(), score, total: s.items.length, secs, dur: Math.round((Date.now() - s.started) / 1000) };
  S.exams.push(entry);
  save();
  lastResult = { ...entry, items: s.items };
  session = null;
  go('results');
}

/* ---------------------------- routing ---------------------------- */

function go(route) {
  const target = '#/' + (route === 'home' ? '' : route);
  if (location.hash === target) render(); else location.hash = target;
}
function currentRoute() { return (location.hash.replace(/^#\/?/, '') || 'home').split('?')[0]; }

function render() {
  const route = currentRoute();
  if (route !== 'exam') stopTimer();
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === route));
  const views = { home: viewHome, practice: viewPractice, flash: viewFlash, exam: viewExam, results: viewResults, browse: viewBrowse, settings: viewSettings };
  (views[route] || viewHome)();
}

window.addEventListener('hashchange', () => {
  // Leaving an exam in progress via nav/back loses it — confirm first.
  if (session && session.kind === 'exam' && currentRoute() !== 'exam') {
    if (!confirm('Leave the mock exam? Your answers will be lost.')) { history.back(); return; }
    stopTimer();
    session = null;
  }
  render();
  app.focus({ preventScroll: true });
  window.scrollTo(0, 0);
});
window.addEventListener('beforeunload', e => {
  if (session && session.kind === 'exam') { e.preventDefault(); e.returnValue = ''; }
});

/* ------------------------------ views ------------------------------ */

function viewHome() {
  const counts = { mastered: 0, learning: 0, weak: 0, unseen: 0 };
  for (const q of QUESTIONS) counts[status(q.id)]++;
  const total = QUESTIONS.length;
  const best = S.exams.reduce((m, e) => Math.max(m, pct(e.score, e.total)), 0);
  const weak = counts.weak;

  const secCards = Object.entries(SECTIONS).map(([k, name]) => {
    const ids = QUESTIONS.filter(q => secOf(q.id) === k).map(q => q.id);
    const c = { mastered: 0, learning: 0, weak: 0, unseen: 0 };
    ids.forEach(id => c[status(id)]++);
    const n = ids.length;
    return `
      <div class="card section-card">
        <div>
          <div class="title">${h(name)}</div>
          <div class="meta">${k} · ${n} questions · ${pct(c.mastered, n)}% mastered${c.weak ? ` · <span class="chip bad">${c.weak} to review</span>` : ''}</div>
        </div>
        <div class="actions">
          <button class="btn small primary" data-act="practice-sec" data-sec="${k}">Practice</button>
          <button class="btn small" data-act="flash-sec" data-sec="${k}">Flashcards</button>
        </div>
        <div class="bar" title="${c.mastered} mastered, ${c.learning + c.weak} in progress, ${c.unseen} not seen">
          <span class="m" style="width:${(c.mastered / n) * 100}%"></span>
          <span class="l" style="width:${((c.learning + c.weak) / n) * 100}%"></span>
        </div>
      </div>`;
  }).join('');

  const recent = S.exams.slice(-5).reverse();
  const history = recent.length ? `
    <h2>Recent mock exams</h2>
    <div class="card">
      <table class="history">
        <tr><th>Date</th><th>Score</th><th>Result</th><th>Time</th></tr>
        ${recent.map(e => {
          const p = pct(e.score, e.total), v = verdict(p);
          return `<tr><td>${fmtDate(e.d)}</td><td><b>${p}%</b> <span class="muted small">(${e.score}/${e.total})</span></td>
            <td><span class="chip ${v.cls === 'fail' ? 'bad' : 'good'}">${v.cls === 'honours' ? 'Honours' : v.cls === 'pass' ? 'Pass' : 'Fail'}</span></td>
            <td class="muted">${fmtTime(e.dur)}</td></tr>`;
        }).join('')}
      </table>
    </div>` : '';

  app.innerHTML = `
    <h1>Amateur Radio Basic Qualification</h1>
    <div class="muted">ISED Canada question bank · 15 July 2025 · ${total} questions</div>

    <div class="stats">
      <div class="card stat"><div class="value">${pct(counts.mastered, total)}%</div><div class="label">Mastered (${counts.mastered}/${total})</div></div>
      <div class="card stat"><div class="value">${total - counts.unseen}</div><div class="label">Questions seen</div></div>
      <div class="card stat"><div class="value">${studyStreak()} 🔥</div><div class="label">Day study streak</div></div>
      <div class="card stat"><div class="value">${S.exams.length ? best + '%' : '—'}</div><div class="label">Best exam (${S.exams.length} taken)</div></div>
    </div>

    <div class="cta">
      <div class="card">
        <h3>Mock exam</h3>
        <p>100 questions, one from each sub-topic, like the real exam. ${PASS}% to pass, ${HONOURS}% for honours.</p>
        <button class="btn primary" data-act="exam">Start mock exam</button>
      </div>
      <div class="card">
        <h3>Quick practice</h3>
        <p>${S.settings.size || 'All'} mixed questions from every section, with instant feedback.</p>
        <button class="btn" data-act="practice-all">Start practice</button>
      </div>
      <div class="card">
        <h3>Review weak questions</h3>
        <p>${weak ? `${weak} question${weak === 1 ? '' : 's'} you've missed. Get each right ${MASTER_STREAK}× in a row to clear it.` : 'Nothing to review yet. Questions you miss show up here.'}</p>
        <button class="btn" data-act="practice-weak" ${weak ? '' : 'disabled'}>Review ${weak || ''}</button>
      </div>
    </div>

    <h2>Sections</h2>
    <div class="legend"><span><i style="background:var(--good)"></i>Mastered</span><span><i style="background:var(--warn)"></i>In progress</span><span><i style="background:var(--surface-2);border:1px solid var(--border)"></i>Not seen</span></div>
    <div class="sections">${secCards}</div>
    ${history}
  `;
}

function questionHeader(s, extra = '') {
  return `
    <div class="q-head">
      <b>${s.i + 1} / ${s.items.length}</b>
      <span class="muted small">${h(s.label || '')}</span>
      <span class="spacer"></span>
      ${extra}
    </div>
    <div class="progress"><span style="width:${(s.i / s.items.length) * 100}%"></span></div>`;
}

function optionsHtml(q, it, { reveal }) {
  return it.order.map((oi, pos) => {
    let cls = '';
    if (reveal) {
      if (oi === q.a) cls = 'correct';
      else if (oi === it.pick) cls = 'wrong';
    } else if (oi === it.pick) cls = 'selected';
    return `<button class="option ${cls}" data-act="pick" data-opt="${oi}" ${reveal ? 'disabled' : ''}>
      <span class="letter">${LETTERS[pos]}</span><span>${h(q.o[oi])}</span></button>`;
  }).join('');
}

function viewPractice() {
  const s = session;
  if (!s || s.kind !== 'practice') return go('home');

  if (s.i >= s.items.length) {
    const missed = s.items.filter(it => it.pick !== QMAP.get(it.id).a).map(it => it.id);
    app.innerHTML = `
      <div class="card score-hero">
        <div class="muted">${h(s.label)}</div>
        <div class="big">${pct(s.correct, s.items.length)}%</div>
        <div class="muted">${s.correct} of ${s.items.length} correct</div>
        <div class="row" style="justify-content:center;margin-top:20px">
          ${missed.length ? `<button class="btn primary" data-act="practice-missed">Retry ${missed.length} missed</button>` : ''}
          <button class="btn" data-act="practice-again">New set</button>
          <a class="btn" href="#/">Home</a>
        </div>
      </div>
      ${missed.length ? `<h2>Missed questions</h2>${missed.map(reviewItem.bind(null, s.items)).join('')}` : ''}`;
    s.missed = missed;
    return;
  }

  const it = s.items[s.i], q = QMAP.get(it.id);
  const answered = it.pick !== null;
  const ok = answered && it.pick === q.a;
  app.innerHTML = `
    ${questionHeader(s, `<span class="chip good">${s.correct} correct</span>`)}
    <div class="card">
      <div class="q-meta">${q.id} · ${h(SECTIONS[secOf(q.id)])} ${statusChip(q.id)}</div>
      <p class="q-text">${h(q.q)}</p>
      <div class="options">${optionsHtml(q, it, { reveal: answered })}</div>
      ${answered ? `<div class="feedback ${ok ? 'good' : 'bad'}">${ok ? '✓ Correct!' : `✗ Incorrect — the answer is ${LETTERS[it.order.indexOf(q.a)]}: ${h(q.o[q.a])}`}</div>` : ''}
      <div class="q-actions">
        <a class="btn small" href="#/">End</a>
        <span class="spacer"></span>
        ${answered ? `<button class="btn primary" data-act="next" id="nextBtn">${s.i + 1 < s.items.length ? 'Next →' : 'See results'}</button>` : ''}
      </div>
    </div>
    <div class="hint">Keys: <kbd>1</kbd>–<kbd>4</kbd> or <kbd>A</kbd>–<kbd>D</kbd> to answer · <kbd>Enter</kbd> next</div>`;
  if (answered) document.getElementById('nextBtn').focus({ preventScroll: true });
}

function statusChip(id) {
  const st = status(id);
  if (st === 'mastered') return '<span class="chip good">mastered</span>';
  if (st === 'weak') return '<span class="chip bad">review</span>';
  if (st === 'learning') return '<span class="chip warn">learning</span>';
  return '';
}

function viewFlash() {
  const s = session;
  if (!s || s.kind !== 'flash') return go('home');
  if (s.i >= s.items.length) {
    const known = s.items.filter(x => x.known).length;
    app.innerHTML = `
      <div class="card score-hero">
        <div class="muted">${h(s.label)}</div>
        <div class="big">${known}/${s.items.length}</div>
        <div class="muted">cards you knew</div>
        <div class="row" style="justify-content:center;margin-top:20px">
          <button class="btn primary" data-act="flash-again">Shuffle again</button>
          <a class="btn" href="#/">Home</a>
        </div>
      </div>`;
    return;
  }
  const q = QMAP.get(s.items[s.i].id);
  app.innerHTML = `
    ${questionHeader(s)}
    <div class="card flash" data-act="flip">
      <div class="q-meta">${q.id} · ${h(SECTIONS[secOf(q.id)])}</div>
      <p class="q-text">${h(q.q)}</p>
      ${s.shown ? `<div class="answer">${h(q.o[q.a])}</div>` : '<div class="tap">Tap or press <kbd>Space</kbd> to show the answer</div>'}
    </div>
    <div class="q-actions">
      <a class="btn small" href="#/">End</a>
      <span class="spacer"></span>
      ${s.shown ? `
        <button class="btn" data-act="flash-mark" data-known="0">✗ Didn't know <kbd>1</kbd></button>
        <button class="btn primary" data-act="flash-mark" data-known="1">✓ Knew it <kbd>2</kbd></button>` : ''}
    </div>`;
}

function viewExam() {
  const s = session;
  if (!s || s.kind !== 'exam') return go('home');
  const it = s.items[s.i], q = QMAP.get(it.id);
  const answered = s.items.filter(x => x.pick !== null).length;
  const flagged = s.items.filter(x => x.flag).length;

  app.innerHTML = `
    <div class="q-head">
      <b>Question ${s.i + 1} / ${s.items.length}</b>
      <span class="muted small">${answered} answered${flagged ? ` · ${flagged} flagged` : ''}</span>
      <span class="spacer"></span>
      <span class="timer" id="timer"></span>
    </div>
    <div class="progress"><span style="width:${(answered / s.items.length) * 100}%"></span></div>
    <div class="card">
      <div class="q-meta">${h(SECTIONS[secOf(q.id)])}</div>
      <p class="q-text">${h(q.q)}</p>
      <div class="options">${optionsHtml(q, it, { reveal: false })}</div>
      <div class="q-actions">
        <button class="btn" data-act="exam-prev" ${s.i === 0 ? 'disabled' : ''}>← Prev</button>
        <button class="btn ${it.flag ? 'flagged' : ''}" data-act="exam-flag">⚑ ${it.flag ? 'Flagged' : 'Flag'}</button>
        <span class="spacer"></span>
        ${s.i + 1 < s.items.length
          ? '<button class="btn primary" data-act="exam-next">Next →</button>'
          : '<button class="btn primary" data-act="exam-submit">Submit exam</button>'}
      </div>
    </div>
    <div class="q-actions">
      <button class="btn small" data-act="exam-grid">${s.showGrid ? 'Hide' : 'Show'} question map</button>
      <span class="spacer"></span>
      <button class="btn small" data-act="exam-submit">Submit exam</button>
    </div>
    ${s.showGrid ? `<div class="grid">${s.items.map((x, i) =>
      `<button data-act="exam-goto" data-i="${i}" class="${x.pick !== null ? 'answered' : ''} ${x.flag ? 'flag' : ''} ${i === s.i ? 'current' : ''}" title="${x.flag ? 'Flagged' : x.pick !== null ? 'Answered' : 'Not answered'}">${i + 1}</button>`).join('')}</div>` : ''}
    <div class="hint">Keys: <kbd>1</kbd>–<kbd>4</kbd> answer · <kbd>←</kbd> <kbd>→</kbd> move · <kbd>F</kbd> flag</div>`;

  tickTimer();
  if (!timerHandle) timerHandle = setInterval(tickTimer, 1000);
}

function tickTimer() {
  const s = session;
  const el = document.getElementById('timer');
  if (!s || s.kind !== 'exam') return stopTimer();
  const elapsed = (Date.now() - s.started) / 1000;
  if (s.limit) {
    const left = s.limit - elapsed;
    if (left <= 0) { alert('Time is up! Your exam will be submitted.'); return finishExam(); }
    if (el) { el.textContent = '⏱ ' + fmtTime(left); el.classList.toggle('low', left < 300); }
  } else if (el) {
    el.textContent = '⏱ ' + fmtTime(elapsed);
  }
}

function reviewItem(items, id) {
  const q = QMAP.get(id);
  const it = items.find(x => x.id === id);
  const your = it && it.pick !== null ? h(q.o[it.pick]) : '<i>Not answered</i>';
  return `<div class="card review-item">
    <div class="q-meta">${q.id} · ${h(SECTIONS[secOf(q.id)])}</div>
    <p class="q-text">${h(q.q)}</p>
    <div class="ans bad"><b>Your answer:</b>${your}</div>
    <div class="ans good"><b>Correct:</b>${h(q.o[q.a])}</div>
  </div>`;
}

function viewResults() {
  const r = lastResult;
  if (!r) return go('home');
  const p = pct(r.score, r.total), v = verdict(p);
  const missed = r.items.filter(it => it.pick !== QMAP.get(it.id).a).map(it => it.id);
  const secRows = Object.keys(SECTIONS).filter(k => r.secs[k]).map(k => {
    const [c, t] = r.secs[k], sp = pct(c, t);
    return `<div class="sec-row"><div>${h(SECTIONS[k])}</div><div class="num">${c}/${t}</div>
      <div class="bar"><span class="${sp >= PASS ? 'm' : 'l'}" style="width:${sp}%"></span></div></div>`;
  }).join('');

  app.innerHTML = `
    <div class="card score-hero">
      <div class="muted">Mock exam result</div>
      <div class="big">${p}%</div>
      <div class="muted">${r.score} of ${r.total} correct · ${fmtTime(r.dur)}</div>
      <div class="verdict ${v.cls}">${v.text}</div>
      <div class="muted small" style="margin-top:10px">Pass: ${PASS}% · Honours: ${HONOURS}%</div>
      <div class="row" style="justify-content:center;margin-top:20px">
        ${missed.length ? `<button class="btn primary" data-act="practice-exam-missed">Practice ${missed.length} missed</button>` : ''}
        <button class="btn" data-act="exam">New exam</button>
        <a class="btn" href="#/">Home</a>
      </div>
    </div>
    <h2>By section</h2>
    <div class="card">${secRows}</div>
    ${missed.length ? `<h2>Questions you missed (${missed.length})</h2>${missed.map(reviewItem.bind(null, r.items)).join('')}` : ''}`;
}

/* ---------- browse / search ---------- */
const browseState = { text: '', sec: '', st: '', limit: 40 };

function viewBrowse() {
  app.innerHTML = `
    <h1>Browse questions</h1>
    <div class="muted">Search every question and answer by keyword or ID.</div>
    <div class="filters">
      <input type="search" id="bq" placeholder="Search, e.g. “repeater” or B-005-003" value="${h(browseState.text)}" aria-label="Search questions">
      <select id="bs" aria-label="Section">
        <option value="">All sections</option>
        ${Object.entries(SECTIONS).map(([k, n]) => `<option value="${k}" ${browseState.sec === k ? 'selected' : ''}>${k} ${h(n)}</option>`).join('')}
      </select>
      <select id="bt" aria-label="Status">
        ${[['', 'Any status'], ['weak', 'To review'], ['learning', 'Learning'], ['mastered', 'Mastered'], ['unseen', 'Not seen']]
          .map(([v, l]) => `<option value="${v}" ${browseState.st === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
    </div>
    <div id="results"></div>`;
  const update = () => {
    browseState.text = document.getElementById('bq').value;
    browseState.sec = document.getElementById('bs').value;
    browseState.st = document.getElementById('bt').value;
    browseState.limit = 40;
    renderBrowseResults();
  };
  document.getElementById('bq').addEventListener('input', update);
  document.getElementById('bs').addEventListener('change', update);
  document.getElementById('bt').addEventListener('change', update);
  renderBrowseResults();
}

function browseMatches() {
  const terms = browseState.text.toLowerCase().split(/\s+/).filter(Boolean);
  return QUESTIONS.filter(q => {
    if (browseState.sec && secOf(q.id) !== browseState.sec) return false;
    if (browseState.st && status(q.id) !== browseState.st) return false;
    if (!terms.length) return true;
    const hay = (q.id + ' ' + q.q + ' ' + q.o.join(' ')).toLowerCase();
    return terms.every(t => hay.includes(t));
  });
}

function highlight(text) {
  const escaped = h(text);
  const terms = browseState.text.trim().split(/\s+/).filter(t => t.length > 1).map(t => h(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!terms.length) return escaped;
  // Only highlight outside of HTML entities.
  return escaped.replace(new RegExp(`(${terms.join('|')})(?![^&]*;)`, 'gi'), '<mark>$1</mark>');
}

function renderBrowseResults() {
  const box = document.getElementById('results');
  if (!box) return;
  const list = browseMatches();
  const shown = list.slice(0, browseState.limit);
  box.innerHTML = `
    <div class="row" style="margin-bottom:12px">
      <span class="muted small">${list.length} question${list.length === 1 ? '' : 's'}</span>
      <span class="spacer"></span>
      ${list.length ? `<button class="btn small" data-act="practice-browse">Practice these</button>
                       <button class="btn small" data-act="flash-browse">Flashcards</button>` : ''}
    </div>
    ${shown.map(q => `
      <div class="card result">
        <div class="q-meta">${highlight(q.id)} · ${h(SECTIONS[secOf(q.id)])} ${statusChip(q.id)}</div>
        <p class="q-text">${highlight(q.q)}</p>
        <ol type="A">${q.o.map((o, i) => `<li class="${i === q.a ? 'right' : ''}">${highlight(o)}${i === q.a ? ' ✓' : ''}</li>`).join('')}</ol>
      </div>`).join('')}
    ${list.length > shown.length ? `<div class="row" style="justify-content:center"><button class="btn" data-act="browse-more">Show more (${list.length - shown.length} left)</button></div>` : ''}
    ${!list.length ? '<div class="empty">No questions match.</div>' : ''}`;
}

/* ---------- settings ---------- */
function viewSettings() {
  const st = S.settings;
  const sel = (id, opts, val) => `<select id="${id}">${opts.map(([v, l]) => `<option value="${v}" ${String(val) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  app.innerHTML = `
    <h1>Settings</h1>
    <div class="card" style="margin-top:16px">
      <div class="setting"><div><div>Theme</div></div>
        ${sel('setTheme', [['auto', 'Match system'], ['light', 'Light'], ['dark', 'Dark']], st.theme)}</div>
      <div class="setting"><div><div>Practice session size</div><div class="desc">Questions per practice set</div></div>
        ${sel('setSize', [[10, '10'], [25, '25'], [50, '50'], [100, '100'], [0, 'All']], st.size)}</div>
      <div class="setting"><div><div>Shuffle answer order</div><div class="desc">Learn the answers, not their letters</div></div>
        <input type="checkbox" class="toggle" id="setShuffle" ${st.shuffle ? 'checked' : ''}></div>
      <div class="setting"><div><div>Mock exam timer</div><div class="desc">Count down and auto-submit when time runs out</div></div>
        ${sel('setTimer', [[0, 'Off (count up)'], [60, '60 minutes'], [90, '90 minutes'], [120, '2 hours'], [180, '3 hours']], st.timer)}</div>
    </div>

    <h2>Your progress</h2>
    <div class="card">
      <p class="muted small" style="margin-top:0">Progress is saved in this browser only. Export it to back up or move it to another device.</p>
      <div class="row">
        <button class="btn" data-act="export">Export progress</button>
        <label class="btn">Import progress<input type="file" id="importFile" accept="application/json,.json" hidden></label>
        <span class="spacer"></span>
        <button class="btn danger" data-act="reset">Reset all progress</button>
      </div>
    </div>

    <h2>About</h2>
    <div class="card small muted">
      Questions come from the <i>Basic Qualification Question Bank for Amateur Radio Operator Certificate Examinations</i>,
      Innovation, Science and Economic Development Canada, 15 July 2025 (${QUESTIONS.length} questions).
      The mock exam draws one question from each of the 100 sub-topics. This is an unofficial study aid.
    </div>`;

  const bind = (id, fn) => document.getElementById(id).addEventListener('change', e => { fn(e.target); save(); });
  bind('setTheme', el => { st.theme = el.value; applyTheme(); });
  bind('setSize', el => { st.size = Number(el.value); });
  bind('setShuffle', el => { st.shuffle = el.checked; });
  bind('setTimer', el => { st.timer = Number(el.value); });
  document.getElementById('importFile').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || typeof data.stats !== 'object') throw new Error('Not a progress file');
      if (!confirm('Replace your current progress with this file?')) return;
      const d = defaults();
      S = { ...d, ...data, settings: { ...d.settings, ...data.settings } };
      save(); applyTheme(); alert('Progress imported.'); render();
    } catch (err) {
      alert('Could not import: ' + err.message);
    }
  });
}

/* ----------------------------- actions ----------------------------- */

function answerCurrent(opt) {
  const s = session;
  if (!s) return;
  const it = s.items[s.i];
  if (s.kind === 'practice') {
    if (it.pick !== null) return;
    it.pick = opt;
    const ok = opt === QMAP.get(it.id).a;
    if (ok) s.correct++;
    record(it.id, ok);
    viewPractice();
  } else if (s.kind === 'exam') {
    it.pick = opt;
    viewExam();
  }
}

const actions = {
  'exam': () => startExam(),
  'practice-all': () => startPractice(pickForPractice(QUESTIONS.map(q => q.id)), 'Mixed practice'),
  'practice-weak': () => startPractice(shuffle(weakIds()), 'Weak questions'),
  'practice-sec': el => startPractice(pickForPractice(QUESTIONS.filter(q => secOf(q.id) === el.dataset.sec).map(q => q.id)), SECTIONS[el.dataset.sec]),
  'flash-sec': el => startFlash(QUESTIONS.filter(q => secOf(q.id) === el.dataset.sec).map(q => q.id), SECTIONS[el.dataset.sec]),
  'practice-browse': () => startPractice(shuffle(browseMatches().map(q => q.id)), 'Search results'),
  'flash-browse': () => startFlash(browseMatches().map(q => q.id), 'Search results'),
  'browse-more': () => { browseState.limit += 40; renderBrowseResults(); },
  'pick': el => answerCurrent(Number(el.dataset.opt)),
  'next': () => { session.i++; viewPractice(); window.scrollTo(0, 0); },
  'practice-missed': () => startPractice(shuffle(session.missed), 'Retry missed'),
  'practice-again': () => {
    const label = session.label;
    const pool = label === 'Mixed practice' ? QUESTIONS.map(q => q.id)
      : QUESTIONS.filter(q => SECTIONS[secOf(q.id)] === label).map(q => q.id);
    startPractice(pool.length ? pickForPractice(pool) : shuffle(session.items.map(x => x.id)), label);
  },
  'practice-exam-missed': () => {
    const missed = lastResult.items.filter(it => it.pick !== QMAP.get(it.id).a).map(it => it.id);
    startPractice(shuffle(missed), 'Missed in mock exam');
  },
  'flip': () => { if (!session.shown) { session.shown = true; viewFlash(); } },
  'flash-mark': el => {
    const known = el.dataset.known === '1';
    const it = session.items[session.i];
    it.known = known;
    record(it.id, known);
    session.i++; session.shown = false; viewFlash();
  },
  'flash-again': () => startFlash(session.items.map(x => x.id), session.label),
  'exam-prev': () => { if (session.i > 0) { session.i--; viewExam(); } },
  'exam-next': () => { if (session.i < session.items.length - 1) { session.i++; viewExam(); } },
  'exam-flag': () => { const it = session.items[session.i]; it.flag = !it.flag; viewExam(); },
  'exam-grid': () => { session.showGrid = !session.showGrid; viewExam(); },
  'exam-goto': el => { session.i = Number(el.dataset.i); viewExam(); },
  'exam-submit': () => {
    const left = session.items.filter(x => x.pick === null).length;
    const msg = left ? `You have ${left} unanswered question${left === 1 ? '' : 's'}. Submit anyway?` : 'Submit your exam?';
    if (confirm(msg)) finishExam();
  },
  'export': () => {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ham-basic-progress-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  'reset': () => {
    if (confirm('Erase all progress and exam history? This cannot be undone.')) {
      const settings = S.settings;
      S = defaults(); S.settings = settings; save(); go('home');
    }
  },
};

app.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.act];
  if (fn) fn(el);
});

document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target instanceof Element && e.target.matches('input, select, textarea')) return;
  const s = session;
  if (!s) return;
  const route = currentRoute();
  const k = e.key.toLowerCase();
  const pos = '1234'.indexOf(k) >= 0 ? '1234'.indexOf(k) : 'abcd'.indexOf(k);

  if (route === 'practice' && s.kind === 'practice' && s.i < s.items.length) {
    const it = s.items[s.i];
    if (pos >= 0 && it.pick === null) { e.preventDefault(); answerCurrent(it.order[pos]); }
    else if ((k === 'enter' || k === 'arrowright') && it.pick !== null) { e.preventDefault(); actions.next(); }
  } else if (route === 'exam' && s.kind === 'exam') {
    if (pos >= 0) { e.preventDefault(); answerCurrent(s.items[s.i].order[pos]); }
    else if (k === 'arrowright' || k === 'enter') { e.preventDefault(); actions['exam-next'](); }
    else if (k === 'arrowleft') { e.preventDefault(); actions['exam-prev'](); }
    else if (k === 'f') { e.preventDefault(); actions['exam-flag'](); }
  } else if (route === 'flash' && s.kind === 'flash' && s.i < s.items.length) {
    if ((k === ' ' || k === 'enter') && !s.shown) { e.preventDefault(); actions.flip(); }
    else if (s.shown && (k === '1' || k === '2')) {
      e.preventDefault();
      actions['flash-mark']({ dataset: { known: k === '2' ? '1' : '0' } });
    }
  }
});

/* ------------------------------ start ------------------------------ */

applyTheme();
if (!QUESTIONS.length) {
  app.innerHTML = '<div class="empty">Question data (questions.js) failed to load.</div>';
} else {
  // Session views can't be restored after a reload; start from home.
  if (['practice', 'flash', 'exam', 'results'].includes(currentRoute())) history.replaceState(null, '', '#/');
  render();
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service worker not registered', err));
}
