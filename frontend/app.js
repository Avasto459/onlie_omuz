'use strict';
// ---------- API ----------
async function api(path, body, method) {
  let res;
  try {
    res = await fetch('/api/' + path, {
      method: method || (body === undefined ? 'GET' : 'POST'),
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) { throw Object.assign(new Error('Бо сервер пайваст нашуд. Интернетро санҷед.'), { status: 0 }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.detail || 'Хатои сервер. Дертар аз нав кӯшиш кунед.'), { status: res.status });
  return data;
}

let C = null;              // мундариҷа аз сервер
let ME = { user: null };   // ҳолати корбар аз сервер
async function refreshMe() {
  ME = await api('me');
  const chip = $('#xpchip');
  chip.textContent = ME.user ? ME.user.xp + ' XP' : 'Воридшавӣ';
  chip.href = ME.user ? '#dashboard' : '#login';
}

// ---------- Ёрирасонҳо ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const tex = (t, display) => window.katex ? katex.renderToString(t, { output:'mathml', displayMode:display, throwOnError:false }) : '<code>' + esc(t) + '</code>';
const rich = s => String(s).replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => tex(t, true)).replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => tex(t, false));
const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

function highlight(code) {
  const re = /(#[^\n]*)|("""[\s\S]*?"""|f?"[^"\n]*"|'[^'\n]*')|\b(def|return|if|elif|else|for|while|in|import|from|class|raise|and|or|not|True|False|None)\b|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)(?=\()/g;
  let out = '', last = 0, m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    const cls = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'k' : m[4] ? 'n' : 'f';
    out += `<span class="${cls}">${esc(m[0])}</span>`;
    last = re.lastIndex;
  }
  return out + esc(code.slice(last));
}
const codeBlock = c => `<div class="code"><button class="copy">Нусха</button><pre><code>${highlight(c)}</code></pre></div>`;

let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 3500); }

// Пас аз амале, ки XP ё нишон медиҳад, ҳолатро нав мекунад ва табрик мегӯяд.
async function refreshAndCelebrate() {
  const before = ME.user && { level: ME.user.level, badges: ME.badges };
  await refreshMe();
  if (!before || !ME.user) return;
  const got = ME.badges.find((b, i) => b.done && !before.badges[i].done);
  if (before.level !== ME.user.level) toast('Дараҷаи нав! Акнун шумо: ' + ME.user.level);
  else if (got) toast('Нишони нав: ' + got.name);
}

const prog = id => ME.progress?.[id] || { video:false, quiz:false, practice:false, solved:[], percent:0, complete:false };
const subjectProgress = key => { const ls = C.lessons.filter(l => l.subject === key); return Math.round(ls.reduce((s, l) => s + prog(l.id).percent, 0) / ls.length); };

// ---------- Графики парабола ----------
const coef = { a:1, b:-2, c:-3 };
function parabolaSVG() {
  const { a, b, c } = coef, W = 400, H = 260, X = x => (x + 8) / 16 * W, Y = y => (8 - y) / 16 * H;
  let grid = '';
  for (let i = -8; i <= 8; i += 2) grid += `<path d="M${X(i)} 0V${H}M0 ${Y(i)}H${W}" stroke="var(--line)" fill="none"/>`;
  let d = '';
  for (let x = -8; x <= 8.001; x += .2) { const y = Math.max(-40, Math.min(40, a * x * x + b * x + c)); d += (d ? 'L' : 'M') + X(x).toFixed(1) + ' ' + Y(y).toFixed(1); }
  const D = b * b - 4 * a * c;
  let roots = [];
  if (a !== 0) { if (D > 0) roots = [(-b - Math.sqrt(D)) / (2 * a), (-b + Math.sqrt(D)) / (2 * a)].sort((p, r) => p - r); else if (D === 0) roots = [-b / (2 * a)]; }
  else if (b !== 0) roots = [-c / b];
  const dots = roots.filter(r => Math.abs(r) <= 8).map(r => `<circle cx="${X(r)}" cy="${Y(0)}" r="6" fill="var(--orange)" stroke="var(--ink)" stroke-width="2"/>`).join('');
  const text = roots.length ? 'решаҳо: ' + roots.map(r => 'x = ' + +r.toFixed(2)).join(', ') : 'решаи ҳақиқӣ нест';
  return { svg:`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Графики функсия, ${text}">${grid}<path d="M${X(0)} 0V${H}M0 ${Y(0)}H${W}" stroke="var(--muted)" stroke-width="1.5" fill="none"/><path d="${d}" fill="none" stroke="var(--ink)" stroke-width="3"/>${dots}</svg>`,
    info:`${a === 0 ? 'Функсия хаттӣ: a = 0' : 'D = ' + D} · ${text}` };
}
function equation() {
  let out = '';
  [[coef.a, 'x^2'], [coef.b, 'x'], [coef.c, '']].forEach(([v, x]) => {
    if (!v) return;
    out += (out ? (v < 0 ? ' - ' : ' + ') : (v < 0 ? '-' : '')) + (Math.abs(v) === 1 && x ? '' : Math.abs(v)) + x;
  });
  return out || '0';
}
const parabolaHTML = () => `<div class="plot" data-plot><div class="row between"><strong data-eq></strong><span class="small muted">Лағжонакҳоро кашед</span></div><div data-svg></div><p class="small" data-info aria-live="polite"></p>
  ${['a','b','c'].map(k => `<label>${k}<input type="range" data-co="${k}" min="${k === 'a' ? -3 : -6}" max="${k === 'a' ? 3 : 6}" step="1" value="${coef[k]}"><output>${coef[k]}</output></label>`).join('')}</div>`;
function bindPlot(root) {
  $$('[data-plot]', root).forEach(p => {
    const draw = () => { const g = parabolaSVG(); $('[data-svg]', p).innerHTML = g.svg; $('[data-info]', p).textContent = g.info; $('[data-eq]', p).innerHTML = tex('y = ' + equation()); };
    p.addEventListener('input', e => { const k = e.target.dataset.co; coef[k] = +e.target.value; e.target.nextElementSibling.textContent = coef[k]; draw(); });
    draw();
  });
}

// ---------- Намоиши ҷустуҷӯи дуӣ ----------
function searchWidget(el) {
  const a = [2,5,8,12,16,23,31,38,45,56,67,72,91];
  let target = 56, lo, hi, mid, steps, done;
  const reset = () => { lo = 0; hi = a.length - 1; mid = -1; steps = 0; done = ''; draw(); };
  const draw = () => {
    el.innerHTML = `<h3>Санҷед: ҷустуҷӯ қадам ба қадам</h3><div class="row"><label for="target">Адади ҷустуҷӯӣ</label><select id="target" class="btn">${a.concat(40).sort((x, y) => x - y).map(v => `<option${v === target ? ' selected' : ''}>${v}</option>`).join('')}</select><button class="btn primary" data-step ${done ? 'disabled' : ''}>Қадами навбатӣ</button><button class="btn" data-reset>Аз нав</button></div>
    <div class="cells">${a.map((v, i) => `<div class="${i === mid ? 'mid' : i < lo || i > hi ? 'out' : ''}">${v}</div>`).join('')}</div>
    <p class="small" aria-live="polite">${done || (steps ? `Қадами ${steps}: ${a[mid]} санҷида шуд. ${a[mid] < target ? 'Хурд аст, нимаи ростро нигоҳ медорем' : 'Калон аст, нимаи чапро нигоҳ медорем'}.` : '«Қадами навбатӣ»-ро пахш кунед, то элементи миёна санҷида шавад.')}</p>`;
    $('select', el).onchange = e => { target = +e.target.value; reset(); };
    $('[data-reset]', el).onclick = reset;
    $('[data-step]', el).onclick = () => {
      if (steps) { if (a[mid] < target) lo = mid + 1; else hi = mid - 1; }
      if (lo > hi) { done = `${target} дар рӯйхат нест. Шумораи санҷишҳо: ${steps}.`; mid = -1; }
      else { mid = (lo + hi) >> 1; steps++; if (a[mid] === target) done = `${target} дар индекси ${mid} ёфт шуд. Шумораи санҷишҳо: ${steps}.`; }
      draw();
    };
  };
  reset();
}

// ---------- Дарси видеоӣ ----------
let player = null;
function stopPlayer() { if (player) { clearInterval(player.timer); player = null; } }
function mountPlayer(el, l) {
  if (l.video) {
    el.innerHTML = `<div class="player"><video controls playsinline style="width:100%;display:block" src="${esc(l.video)}"></video></div>`;
    $('video', el).onended = () => markWatched(l);
    return;
  }
  const SEG = 9, total = l.scenes.length * SEG;
  const p = player = { t:0, rate:1, playing:false, played:new Set(), key:'', timer:0, sent:false };
  el.innerHTML = `<div class="player"><div class="stage"></div><div class="caption" aria-live="polite"></div>
    <div class="controls"><button data-play></button><input type="range" id="seek" aria-label="Гузаштан ба вақт" min="0" max="${total}" step="1" value="0"><span data-time></span><button data-rate aria-label="Суръат">1×</button></div></div>
    <div class="chapters" style="margin-top:12px">${l.scenes.map((s, i) => `<button class="btn small" data-ch="${i}">${i + 1}. ${s.title}</button>`).join('')}</div>`;
  const draw = () => {
    const i = Math.min(l.scenes.length - 1, Math.floor(p.t / SEG)), s = l.scenes[i];
    const items = [...(s.code ? [`<pre><code>${highlight(s.code)}</code></pre>`] : []), ...s.lines.map(rich)];
    const shown = p.t === 0 && !p.playing ? items.length : Math.min(items.length, 1 + Math.floor((p.t - i * SEG) / 2.5));
    const key = i + ':' + shown;
    if (key !== p.key) {
      if (p.key.split(':')[0] !== String(i)) { $('.stage', el).innerHTML = `<h3>${s.title}</h3>`; $('.caption', el).textContent = s.say; }
      const have = $$('.stage .line', el).length;
      items.slice(have, shown).forEach(h => $('.stage', el).insertAdjacentHTML('beforeend', `<div class="line">${h}</div>`));
      p.key = key;
    }
    $('#seek', el).value = p.t;
    $('[data-time]', el).textContent = clock(p.t) + ' / ' + clock(total);
    $('[data-play]', el).textContent = p.playing ? '❚❚ Таваққуф' : p.t >= total ? '↻ Такрор' : '▶ Оғоз';
  };
  const jump = t => { p.t = t; p.key = ''; draw(); };
  const toggle = () => {
    if (p.playing) { p.playing = false; clearInterval(p.timer); }
    else {
      if (p.t >= total) p.t = 0;
      p.playing = true; p.key = '';
      p.timer = setInterval(() => {
        p.played.add(Math.floor(p.t * 2));
        p.t = Math.min(total, p.t + .25 * p.rate);
        if (!p.sent && p.played.size >= total && p.t >= total * .9) { p.sent = true; markWatched(l); }
        if (p.t >= total) { p.playing = false; clearInterval(p.timer); }
        draw();
      }, 250);
    }
    draw();
  };
  $('[data-play]', el).onclick = toggle;
  $('.stage', el).onclick = toggle;
  $('#seek', el).oninput = e => jump(+e.target.value);
  $('[data-rate]', el).onclick = e => { p.rate = p.rate === 1 ? 1.5 : p.rate === 1.5 ? 2 : 1; e.target.textContent = p.rate + '×'; };
  $$('[data-ch]', el).forEach(b => b.onclick = () => jump(+b.dataset.ch * SEG + .01));
  draw();
}
async function markWatched(l) {
  if (prog(l.id).video) return;
  if (!ME.user) return toast('Барои захираи пешрафт ворид шавед');
  try { await api('video', { lesson_id: l.id }); await refreshAndCelebrate(); toast('Видео тамошо шуд'); updateSteps(l); }
  catch (e) { toast(e.message); }
}
function updateSteps(l) {
  const bar = $('#lbar'); if (!bar) return;
  const p = prog(l.id);
  bar.style.width = p.percent + '%'; $('#lpct').textContent = p.percent + '% анҷом ёфт';
  [['video', p.video], ['practice', p.practice], ['quiz', p.quiz]].forEach(([k, done]) => { const b = $(`[data-tab="${k}"] i`); if (b) b.textContent = done ? ' ✓' : ''; });
}

// ---------- Саҳифаҳо ----------
const app = $('#app');
const shell = html => `<div class="wrap page view stack">${html}</div>`;
const needLogin = what => `<div class="card stack"><p>${what}</p><div><a class="btn primary" href="#login">Ворид шудан ё сабти ном</a></div></div>`;
const lessonCard = l => `<a class="card subject" href="#lesson-${l.id}">
  <div class="row between"><span class="tag">${l.level}</span><span class="small muted">${l.minutes} дақиқа</span></div>
  <h3>${l.title}</h3><p class="muted small" style="flex:1">${l.summary}</p>
  <div class="bar"><i style="width:${prog(l.id).percent}%"></i></div><span class="small muted">${C.subjects[l.subject].name} · ${prog(l.id).percent}%</span></a>`;

let filterSubject = 'all', filterLevel = 'all', afterLogin = '';
const views = {
  async home(_, alive) {
    const board = await api('leaderboard'); if (!alive()) return;
    const next = C.lessons.find(l => prog(l.id).percent < 100) || C.lessons[0];
    app.innerHTML = `<div class="view">
    <section class="hero"><div class="wrap"><div>
      <h1>Математикаро бубин.<br>Кодро <em>дарк кун</em>.</h1>
      <p>Дарсҳои кӯтоҳи видеоӣ, қайдҳои равшан ва квизҳои вақтдор аз математика ва информатика. Барои ҳар ҷавоби дуруст XP гиред ва дар рейтинг боло равед.</p>
      <div class="row" style="margin-top:24px"><a class="btn primary" href="#lesson-${next.id}">Давом: ${next.title}</a><a class="btn ghost" href="#exams">Имтиҳони машқӣ</a></div>
    </div>${parabolaHTML()}</div></section>
    <div class="wrap page stack">
      <div class="metrics"><div><strong>${C.lessons.length}</strong><span class="muted small">дарс</span></div><div><strong>${C.quizzes.length}</strong><span class="muted small">квиз ва имтиҳон</span></div><div><strong>${board.learners}</strong><span class="muted small">хонандаи сабтшуда</span></div></div>
      <h2>Фанро интихоб кунед</h2>
      <div class="grid grid2">${Object.entries(C.subjects).map(([k, s]) => `<a class="card subject" href="#lessons-${k}"><div class="glyph">${esc(s.glyph)}</div><h3>${s.name}</h3><p class="muted">${s.blurb}</p><div class="bar"><i style="width:${subjectProgress(k)}%"></i></div><span class="small muted">${C.lessons.filter(l => l.subject === k).length} дарс · ${subjectProgress(k)}% анҷом ёфт</span></a>`).join('')}</div>
    </div></div>`;
    bindPlot(app);
  },
  lessons(subject) {
    if (C.subjects[subject]) filterSubject = subject;
    const chips = (kind, value, opts) => `<div class="row filters" role="group">${opts.map(([k, t]) => `<button data-${kind}="${k}" aria-pressed="${value === k}">${t}</button>`).join('')}</div>`;
    const levels = [...new Set(C.lessons.map(l => l.level))].sort((a, b) => ['Ибтидоӣ','Миёна','Пешрафта'].indexOf(a) - ['Ибтидоӣ','Миёна','Пешрафта'].indexOf(b));
    const draw = () => {
      const list = C.lessons.filter(l => (filterSubject === 'all' || l.subject === filterSubject) && (filterLevel === 'all' || l.level === filterLevel));
      const group = l => C.subjects[l.subject].name + ': ' + l.topic;
      app.innerHTML = shell(`<h2>Дарсҳо</h2>
        ${chips('subject', filterSubject, [['all','Ҳамаи фанҳо'], ...Object.entries(C.subjects).map(([k, s]) => [k, s.name])])}
        ${chips('level', filterLevel, [['all','Ҳамаи дараҷаҳо'], ...levels.map(v => [v, v])])}
        ${[...new Set(list.map(group))].map(t => `<h3>${t}</h3><div class="grid">${list.filter(l => group(l) === t).map(lessonCard).join('')}</div>`).join('') || '<div class="card">Ба ҳар ду филтр мувофиқ дарс нест. «Ҳамаи дараҷаҳо»-ро интихоб кунед.</div>'}`);
      $$('[data-subject]').forEach(b => b.onclick = () => { filterSubject = b.dataset.subject; draw(); });
      $$('[data-level]').forEach(b => b.onclick = () => { filterLevel = b.dataset.level; draw(); });
    };
    draw();
  },
  lesson(id) {
    const l = C.lessons.find(x => x.id === id); if (!l) return views.lessons();
    app.innerHTML = shell(`<div><a href="#lessons" class="small">← Ҳамаи дарсҳо</a><h2 style="margin-top:6px">${l.title}</h2>
      <div class="row small muted"><span class="tag">${l.level}</span>${C.subjects[l.subject].name} · ${l.minutes} дақиқа · <span id="lpct"></span></div></div>
      <div class="bar"><i id="lbar"></i></div>
      <div class="tabs" role="tablist">${[['video','Дарси видеоӣ'],['theory','Назария'],['practice','Машқҳо'],['quiz','Квиз']].map(([k, t], i) => `<button role="tab" data-tab="${k}" aria-selected="${!i}">${t}<i style="font-style:normal"></i></button>`).join('')}</div>
      <div id="panel" class="stack"></div>`);
    const show = tab => {
      stopPlayer();
      $$('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab));
      const panel = $('#panel'); panel.innerHTML = '<div class="view stack"></div>';
      const v = panel.firstChild;
      if (tab === 'video') mountPlayer(v, l);
      if (tab === 'theory') {
        v.innerHTML = `<article class="card notes">${rich(l.notes)}${codeBlock(l.code)}</article>${l.widget === 'parabola' ? `<div style="max-width:520px">${parabolaHTML()}</div>` : ''}${l.widget === 'search' ? '<div class="card stack" data-search></div>' : ''}`;
        bindPlot(v); const s = $('[data-search]', v); if (s) searchWidget(s);
      }
      if (tab === 'practice') {
        if (!ME.user) { v.innerHTML = needLogin('Барои ҳал кардани машқҳо ва гирифтани XP ворид шавед.'); return; }
        v.innerHTML = l.exercises.map((x, i) => `<form class="card" data-ex="${i}"><p><b>Машқи ${i + 1}.</b> ${rich(x.q)}</p><div class="row" style="margin-top:12px"><input class="answer" id="ex-${l.id}-${i}" aria-label="Ҷавоби машқи ${i + 1}" autocomplete="off" maxlength="100" placeholder="Ҷавоби шумо"><button class="btn primary">Санҷидан</button><button type="button" class="btn" data-hint>Маслиҳат</button><button type="button" class="btn" data-sol>Ҳалро нишон деҳ</button>${prog(l.id).solved.includes(i) ? '<span class="tag done">Ҳал шуд</span>' : ''}</div><div aria-live="polite" data-fb></div></form>`).join('');
        $$('[data-ex]', v).forEach(f => {
          const i = +f.dataset.ex, x = l.exercises[i], fb = (cls, h) => $('[data-fb]', f).innerHTML = `<div class="feedback ${cls}">${h}</div>`;
          $('[data-hint]', f).onclick = () => fb('hint', rich(x.hint));
          $('[data-sol]', f).onclick = async () => {
            try { const r = await api('exercise/solution', { lesson_id:l.id, index:i }); fb('hint', rich(r.solution)); } catch (e) { fb('bad', esc(e.message)); }
          };
          f.onsubmit = async e => {
            e.preventDefault();
            const answer = $('input', f).value.trim();
            if (!answer) return fb('hint', 'Аввал ҷавоб нависед.');
            try {
              const r = await api('exercise', { lesson_id:l.id, index:i, answer });
              if (!r.correct) return fb('bad', 'Нодуруст. Аз нав кӯшиш кунед ё маслиҳатро кушоед.');
              fb('good', `Дуруст. ${rich(r.solution)}${r.xp ? ` <b>+${r.xp} XP</b>` : ''}`);
              await refreshAndCelebrate(); updateSteps(l);
            } catch (err) { fb('bad', esc(err.message)); }
          };
        });
      }
      if (tab === 'quiz') {
        const z = C.quizzes.find(z => z.id === 'topic-' + l.id), r = ME.quizzes?.[z.id];
        v.innerHTML = `<div class="card stack"><h3>${z.title}</h3><p>${l.questions} савол, ${z.minutes} дақиқа. Барои ҳар ҷавоби дурусти нав 10 XP. Барои анҷоми ин қадам 60% ё бештар гиред.</p>${r ? `<p class="muted">Беҳтарин натиҷа: ${r.best}% · Кӯшишҳо: ${r.attempts}</p>` : ''}<div><a class="btn primary" href="#quiz-${z.id}">Кушодани квиз</a></div></div>`;
      }
    };
    $$('[data-tab]').forEach(b => b.onclick = () => show(b.dataset.tab));
    show('video'); updateSteps(l);
  },
  exams() {
    const card = z => { const r = ME.quizzes?.[z.id]; return `<div class="card stack" style="gap:10px"><div class="row between"><span class="tag">${z.subject === 'mixed' ? 'Ҳар ду фан' : C.subjects[z.subject].name}</span>${r ? `<span class="tag ${r.best >= 60 ? 'done' : ''}">Беҳтарин ${r.best}%</span>` : ''}</div><h3>${z.title}</h3><p class="muted small" style="flex:1">${z.count} савол · ${z.minutes} дақиқа</p><a class="btn ${z.exam ? 'primary' : ''}" href="#quiz-${z.id}">${ME.open?.includes(z.id) ? 'Давом додан' : 'Кушодан'}</a></div>`; };
    app.innerHTML = shell(`<h2>Имтиҳонҳо ва квизҳо</h2><p class="muted">Ҷавоби дурусти нав 10 XP дорад. Такрори саволи пештар ҳалшуда 2 XP, на бештар аз як бор дар як рӯз.</p><h3>Имтиҳонҳои машқӣ</h3><div class="grid">${C.quizzes.filter(z => z.exam).map(card).join('')}</div><h3>Санҷишҳои мавзӯӣ</h3><div class="grid">${C.quizzes.filter(z => !z.exam).map(card).join('')}</div>`);
  },
  quiz(id) {
    const z = C.quizzes.find(x => x.id === id); if (!z) return views.exams();
    if (Q && Q.quiz.id === id) return Q.result ? drawResult() : drawQuestion();
    if (ME.open?.includes(id)) return startQuiz(z);
    app.innerHTML = shell(`<div class="quizbox card stack"><a href="#exams" class="small">← Ҳамаи квизҳо</a><h2>${z.title}</h2>
      <p>${z.count} савол · ${z.minutes} дақиқа. Вақти квиз дар сервер ҳисоб мешавад ва саҳифаро пӯшед ҳам, намеистад. Вақте ба сифр расад, квиз худаш супорида мешавад.</p>
      ${ME.user ? '<div><button class="btn primary" id="start">Оғози квиз</button></div>' : needLogin('Барои супоридани квиз ворид шавед.')}</div>`);
    const b = $('#start'); if (b) b.onclick = () => { b.disabled = true; startQuiz(z); };
  },
  async leaderboard(_, alive) {
    const board = await api('leaderboard'); if (!alive()) return;
    const me = board.rows.find(r => r.me), tenth = board.rows.filter(r => r.rank <= 10).at(-1);
    const note = !me ? 'Барои дидани ҷойи худ ворид шавед.' : me.rank <= 10 ? `Шумо дар ҷойи ${me.rank}-ум ҳастед.` : `Шумо дар ҷойи ${me.rank}-ум ҳастед. Барои дохил шудан ба 10-тои беҳтарин боз ${tenth.xp - me.xp + 1} XP лозим.`;
    app.innerHTML = shell(`<h2>10 хонандаи беҳтарин</h2><p class="muted">${note} Дараҷаҳо: Навомӯз то 150 XP, Донанда аз 150, Устод аз 350.</p>
      <div class="card table"><table><thead><tr><th>Ҷой</th><th>Хонанда</th><th>Дараҷа</th><th class="num hide-s">Дарсҳо</th><th class="num">XP</th></tr></thead><tbody>
      ${board.rows.map(r => `<tr class="${r.me ? 'me' : ''}"><td>${['🥇','🥈','🥉'][r.rank - 1] || r.rank}</td><td><span class="avatar">${esc(r.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase())}</span><b>${esc(r.name)}</b>${r.me ? ' (шумо)' : ''}${r.sample ? ' <span class="tag">намунавӣ</span>' : ''}</td><td><span class="tag">${r.level}</span></td><td class="num hide-s">${r.lessons}</td><td class="num"><b>${r.xp}</b></td></tr>`).join('')}
      </tbody></table></div>`);
  },
  dashboard() {
    if (!ME.user) { app.innerHTML = shell(`<h2>Профил</h2>${needLogin('Пешрафт ва нишонҳои шумо пас аз воридшавӣ намоён мешаванд.')}`); return; }
    const u = ME.user, nextAt = u.xp < 150 ? 150 : u.xp < 350 ? 350 : null;
    const overall = Math.round(C.lessons.reduce((s, l) => s + prog(l.id).percent, 0) / C.lessons.length);
    const done = C.lessons.filter(l => prog(l.id).complete).length;
    app.innerHTML = shell(`<div class="card row" style="gap:24px"><div class="ring" style="--p:${overall}"><span>${overall}%</span></div>
      <div class="stack" style="flex:1;gap:8px;min-width:220px"><h2>${esc(u.name)}</h2><p><span class="tag">${u.level}</span> <b>${u.xp} XP</b> · Дарсҳои анҷомёфта: ${done} аз ${C.lessons.length} · Квизҳо: ${ME.taken}</p>
      <div class="bar"><i style="width:${nextAt ? u.xp / nextAt * 100 : 100}%"></i></div><p class="small muted">${nextAt ? `То дараҷаи ${nextAt === 150 ? 'Донанда' : 'Устод'}: ${nextAt - u.xp} XP` : 'Шумо ба дараҷаи баландтарин расидед.'}</p>
      <form class="row" id="nameform"><input class="answer" id="name" aria-label="Ном" maxlength="30" value="${esc(u.name)}"><button class="btn">Захираи ном</button><button type="button" class="btn" id="logout">Баромадан</button></form></div></div>
      <h2>Пешрафт аз рӯи фанҳо</h2><div class="grid grid2">${Object.entries(C.subjects).map(([k, s]) => `<div class="card stack" style="gap:12px"><div class="row between"><h3>${s.name}</h3><b>${subjectProgress(k)}%</b></div><div class="bar"><i style="width:${subjectProgress(k)}%"></i></div>${C.lessons.filter(l => l.subject === k).map(l => `<div><div class="row between small"><a href="#lesson-${l.id}">${l.topic}: ${l.title}</a><span>${prog(l.id).percent}%</span></div><div class="bar"><i style="width:${prog(l.id).percent}%"></i></div></div>`).join('')}</div>`).join('')}</div>
      <h2>Нишонҳо</h2><div class="grid">${ME.badges.map(b => `<div class="card badge ${b.done ? '' : 'locked'}"><div class="glyph">${b.icon}</div><div><h3>${b.name}</h3><p class="small muted">${b.how}</p><div class="bar" style="margin:8px 0 4px"><i style="width:${b.have / b.need * 100}%"></i></div><span class="small">${b.done ? 'Гирифта шуд' : `${b.have} аз ${b.need}`}</span></div></div>`).join('')}</div>
      <h2>Квизҳои охирин</h2>${ME.history.length ? `<div class="card table"><table><thead><tr><th>Квиз</th><th class="num">Натиҷа</th><th class="num">XP</th></tr></thead><tbody>${ME.history.map(h => `<tr><td>${C.quizzes.find(z => z.id === h.quiz_id)?.title || esc(h.quiz_id)}</td><td class="num">${h.correct}/${h.total}</td><td class="num">+${h.xp}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card">Ҳанӯз квиз насупоридаед. <a href="#exams">Аввалинашро оғоз кунед</a>.</div>'}`);
    $('#nameform').onsubmit = async e => { e.preventDefault(); try { await api('me', { name:$('#name').value }, 'PATCH'); await refreshMe(); views.dashboard(); toast('Ном захира шуд'); } catch (err) { toast(err.message); } };
    $('#logout').onclick = async () => { try { await api('logout', {}); dropQuiz(); await refreshMe(); location.hash = 'home'; } catch (err) { toast(err.message); } };
  },
  login() { authForm(false); },
  register() { authForm(true); },
};

function authForm(isNew) {
  if (ME.user) { location.replace('#dashboard'); return; }
  const field = (id, label, type, extra) => `<label class="field">${label}<input class="answer" id="${id}" type="${type}" required ${extra}></label>`;
  app.innerHTML = shell(`<form class="card stack authbox" id="auth"><h2>${isNew ? 'Сабти ном' : 'Воридшавӣ'}</h2>
    ${isNew ? field('name', 'Ном ва насаб', 'text', 'maxlength="30" autocomplete="name"') : ''}
    ${field('username', 'Логин (ҳарфҳои лотинӣ)', 'text', 'maxlength="20" autocomplete="username" autocapitalize="none"')}
    ${field('password', isNew ? 'Парол (на камтар аз 8 аломат)' : 'Парол', 'password', `maxlength="128" autocomplete="${isNew ? 'new' : 'current'}-password"`)}
    <div class="feedback bad" id="err" role="alert" hidden></div>
    <button class="btn primary">${isNew ? 'Сохтани ҳисоб' : 'Ворид шудан'}</button>
    <p class="small muted">${isNew ? 'Ҳисоб доред? <a href="#login">Ворид шавед</a>' : 'Ҳисоб надоред? <a href="#register">Сабти ном кунед</a>'}</p></form>`);
  $('#auth').onsubmit = async e => {
    e.preventDefault();
    const body = { username:$('#username').value, password:$('#password').value };
    if (isNew) body.name = $('#name').value;
    try { await api(isNew ? 'register' : 'login', body); await refreshMe(); location.hash = afterLogin || 'dashboard'; }
    catch (err) { $('#err').textContent = err.message; $('#err').hidden = false; }
  };
}

// ---------- Квиз (вақт ва баҳо дар сервер) ----------
let Q = null;
function dropQuiz() { if (Q) { clearInterval(Q.timer); Q = null; } }
const onQuizPage = () => Q && location.hash === '#quiz-' + Q.quiz.id;
const left = () => Math.max(0, Math.ceil((Q.end - performance.now()) / 1000));
const answered = a => a !== null && a !== '';

async function startQuiz(z) {
  try {
    const a = await api(`quizzes/${z.id}/start`, {});
    dropQuiz();
    Q = { quiz:z, id:a.id, items:a.items, answers:a.answers, i:0, end:performance.now() + a.left * 1000, result:null, saving:Promise.resolve(), saveTimer:0, sending:false };
    Q.timer = setInterval(tick, 500);
    await refreshMe();
    if (onQuizPage()) drawQuestion();
  } catch (e) { toast(e.message); }
}
// Ҷавобҳо фавран дар сервер захира мешаванд, то баъди навсозии саҳифа гум нашаванд.
function autosave(delay = 0) {
  const q = Q;
  clearTimeout(q.saveTimer);
  q.saveTimer = setTimeout(() => {
    q.saving = q.saving.then(() => q.result || api('attempts/' + q.id, { answers:q.answers }, 'PUT')).catch(e => { if (e.status === 0) toast(e.message); });
  }, delay);
}
function tick() {
  if (!Q || Q.result) return;
  const s = left(), el = $('#timer');
  if (el && onQuizPage()) { el.textContent = clock(s); el.classList.toggle('low', s <= 30); }
  if (s <= 0) finishQuiz();
}
async function finishQuiz() {
  const q = Q;
  if (!q || q.sending || q.result) return;
  q.sending = true;
  clearTimeout(q.saveTimer);
  try {
    await q.saving;
    q.result = await api(`attempts/${q.id}/submit`, { answers:q.answers });
    clearInterval(q.timer);
    await refreshAndCelebrate();
    if (onQuizPage()) drawResult(); else toast('Квиз супорида шуд');
  } catch (e) {
    q.sending = false;
    toast(e.message);
    if (e.status === 401 || e.status === 404) { dropQuiz(); route(); }
  }
}
function drawQuestion() {
  const it = Q.items[Q.i], a = Q.answers[Q.i], done = Q.answers.filter(answered).length, last = Q.i === Q.items.length - 1;
  app.innerHTML = `<div class="wrap page ${$('.quizhead') ? '' : 'view'}"><div class="quizbox stack">
    <div class="quizhead"><div class="row between"><div><h3>${Q.quiz.title}</h3><span class="small muted">Саволи ${Q.i + 1} аз ${Q.items.length} · ҷавобдода: ${done}</span></div><span class="timer ${left() <= 30 ? 'low' : ''}" id="timer" role="timer">${clock(left())}</span></div><div class="bar"><i style="width:${done / Q.items.length * 100}%"></i></div></div>
    <div class="card"><p style="font-size:1.12rem;font-weight:600">${rich(it.text)}</p>
    ${it.options ? `<div class="options" role="radiogroup">${it.options.map((o, k) => `<button class="option" role="radio" aria-checked="${a === k}" data-o="${k}"><b>${'ABCD'[k]}</b><span>${rich(o)}</span></button>`).join('')}</div>`
      : `<p style="margin-top:16px"><input class="answer" id="numans" autocomplete="off" maxlength="50" placeholder="Адад нависед" aria-label="Ҷавоби шумо" value="${a === null ? '' : esc(a)}"></p>`}</div>
    <div class="row between"><button class="btn" id="prev" ${Q.i ? '' : 'disabled'}>Қафо</button><button class="btn ${last ? '' : 'primary'}" id="next" ${last ? 'disabled' : ''}>Пеш</button></div>
    <div class="dots">${Q.items.map((_, k) => `<button data-go="${k}" class="${answered(Q.answers[k]) ? 'ans' : ''}" aria-label="Саволи ${k + 1}" ${k === Q.i ? 'aria-current="step"' : ''}>${k + 1}</button>`).join('')}</div>
    <div class="row"><button class="btn ${last || done === Q.items.length ? 'primary' : ''}" id="submit">Супоридани квиз</button><span class="small" id="warn" aria-live="polite"></span></div></div></div>`;
  $$('[data-o]').forEach(b => b.onclick = () => { Q.answers[Q.i] = +b.dataset.o; autosave(); drawQuestion(); $(`[data-o="${b.dataset.o}"]`).focus({ preventScroll:true }); });
  const num = $('#numans');
  if (num) {
    num.oninput = () => { Q.answers[Q.i] = num.value.trim(); $(`[data-go="${Q.i}"]`).classList.toggle('ans', !!num.value.trim()); autosave(500); };
    num.onkeydown = e => { if (e.key === 'Enter' && !last) { Q.i++; drawQuestion(); } };
  }
  $('#prev').onclick = () => { Q.i--; drawQuestion(); };
  $('#next').onclick = () => { Q.i++; drawQuestion(); };
  $$('[data-go]').forEach(b => b.onclick = () => { Q.i = +b.dataset.go; drawQuestion(); });
  let sure = false;
  $('#submit').onclick = () => {
    const missing = Q.items.length - Q.answers.filter(answered).length;
    if (missing && !sure) { sure = true; $('#warn').textContent = `Саволҳои беҷавоб: ${missing}. Барои супоридан боз як бор пахш кунед.`; return; }
    finishQuiz();
  };
}
function drawResult() {
  const r = Q.result, z = Q.quiz;
  app.innerHTML = shell(`<div class="quizbox stack">
    <div class="card stack" style="text-align:center;align-items:center"><h2>${r.timed_out ? 'Вақт тамом шуд' : r.percent === 100 ? 'Натиҷаи комил' : r.percent >= 60 ? 'Офарин' : 'Машқро давом диҳед'}</h2><div class="score">${r.percent}%</div>
      <div class="row" style="justify-content:center"><span class="tag done">Дуруст: ${r.correct}</span><span class="tag">Нодуруст: ${r.total - r.correct}</span><span class="tag">Вақт: ${clock(r.used)}</span><span class="xpchip">+${r.xp} XP</span></div>
      <div class="row" style="justify-content:center"><button class="btn primary" id="again">Аз нав</button>${z.lesson ? `<a class="btn" href="#lesson-${z.lesson}">Ба дарс</a>` : ''}<a class="btn" href="#exams">Ҳамаи квизҳо</a><a class="btn" href="#leaderboard">Рейтинг</a></div></div>
    <h2>Таҳлил</h2>
    ${r.review.map((v, i) => `<div class="card review ${v.ok ? '' : 'wrong'}"><p><b>${i + 1}. ${rich(v.text)}</b></p><p class="small" style="margin-top:8px">${v.ok ? '✓ Дуруст' : '✗ Нодуруст'} · Ҷавоби шумо: ${v.yours === null ? 'ҷавоб надодед' : v.yours_is_code ? esc(v.yours) : rich(v.yours)}</p>${v.ok ? '' : `<p class="small">Ҷавоби дуруст: <b>${rich(v.right)}</b></p>`}<p class="small muted" style="margin-top:6px">${rich(v.explain)}</p></div>`).join('')}</div>`);
  $('#again').onclick = () => startQuiz(z);
}

// ---------- Роутер ----------
let turn = 0;
async function route() {
  stopPlayer();
  const hash = location.hash.slice(1) || 'home', [page, ...rest] = hash.split('-'), arg = rest.join('-');
  if (Q && Q.result && hash !== 'quiz-' + Q.quiz.id) dropQuiz();
  const view = Object.hasOwn(views, page) ? page : 'home';
  if (page !== 'login' && page !== 'register') afterLogin = hash === 'home' ? '' : hash;
  const mine = ++turn, alive = () => mine === turn;
  const navKey = view === 'lesson' ? 'lessons' : view === 'quiz' ? 'exams' : view;
  $$('[data-nav]').forEach(a => a.dataset.nav === navKey ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  try { await views[view](arg, alive); }
  catch (e) { if (alive()) app.innerHTML = shell(`<div class="card">${esc(e.message)}</div>`); }
  window.scrollTo({ top:0, behavior:'instant' });
}
document.addEventListener('click', e => {
  const b = e.target.closest('.copy'); if (!b) return;
  const code = b.nextElementSibling;
  const fallback = () => { const r = document.createRange(); r.selectNodeContents(code); getSelection().removeAllRanges(); getSelection().addRange(r); b.textContent = 'Интихоб шуд'; };
  try { navigator.clipboard.writeText(code.textContent).then(() => b.textContent = 'Нусха шуд', fallback); } catch (err) { fallback(); }
});

(async () => {
  try { C = await api('content'); await refreshMe(); }
  catch (e) { app.innerHTML = shell(`<div class="card">${esc(e.message)}</div>`); return; }
  window.addEventListener('hashchange', route);
  route();
})();
