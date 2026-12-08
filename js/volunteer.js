import {
  sb, configured, createStore, syncClock, getProfile, signOut, loginForm, notConfiguredHtml, now,
  POSTS, SEQS, seqForPost, CATS, fmt, segLabel, $, $$, esc, toast, errMsg, modal, brandBar,
} from './core.js';

const app = $('#app');
const bar = $('#bar');
let me = null;
let store = null;
let post = localStorage.getItem('gyrox.post') || '';
let focusId = null; // team looked up by code

const PENALTY_REASONS = [
  'Early tag', 'Tag/switch at Farmer\'s Carry or run', 'No arm band', 'Incomplete laps or reps',
  'Technique not followed', 'Left the marked route', 'Lighter load', 'Unsafe handling of weights', 'Interfering with other teams',
];

async function boot() {
  if (!configured) { app.innerHTML = notConfiguredHtml(); return; }
  me = await getProfile();
  if (!me) { bar.innerHTML = brandBar(); loginForm(app, boot); return; }
  if (!me.active) { app.innerHTML = `<div class="panel"><h2 class="display">Account inactive</h2><p class="muted">Ask an admin to activate your account.</p><button id="so">Sign out</button></div>`; $('#so').onclick = signOut; return; }
  await syncClock();
  store = createStore({ onChange: render });
  await store.loadAll().catch((e) => toast(errMsg(e), true));
  render();
  setInterval(tick, 100);
}

function setPost(p, keepFocus = false) {
  post = p;
  localStorage.setItem('gyrox.post', p);
  if (!keepFocus) focusId = null;
  render();
  if (keepFocus) window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Which station/run lanes are occupied right now (post -> team code).
function busyLanes() {
  const m = {};
  for (const sg of store.segments.values()) {
    if (!sg.ended_at && sg.post[0] !== 'R') m[sg.post] = store.teams.get(sg.team_id)?.code || '?';
  }
  return m;
}

function renderBar() {
  bar.innerHTML = brandBar(`
    <span class="conn ${store?.connected ? 'ok' : ''}" title="Live connection"></span>
    ${post ? `<button class="chip lime" id="chpost" style="padding:6px 10px">${post}</button>` : ''}
    <button class="chip" id="me" style="padding:6px 10px">${esc(me.full_name || me.username)}</button>`);
  $('#chpost')?.addEventListener('click', () => setPost(''));
  $('#me').addEventListener('click', () => modal(`<h3 class="display">${esc(me.full_name || me.username)}</h3>
    <p class="label" style="margin:8px 0 16px">${esc(me.role)} · @${esc(me.username)}</p>
    <div class="stack">${me.role === 'admin' ? '<a class="btn primary" href="admin.html">Open admin panel</a>' : ''}
    <button id="so" class="danger">Sign out</button><button data-close class="ghost">Close</button></div>`, {
    onMount: (el) => $('#so', el).addEventListener('click', signOut),
  }));
}

function postPicker() {
  app.dataset.shell = '';
  const row = (letter, title) => `<div class="label" style="margin:16px 0 8px">${title}</div><div class="posts">${[1, 2, 3, 4].map((n) => `<button data-post="${letter}${n}">${letter}${n}</button>`).join('')}</div>`;
  app.innerHTML = `<div class="panel"><div class="label lime">Step 1</div><h2 class="display" style="margin:6px 0 4px">Where are you posted?</h2>
    <p class="muted mono" style="font-size:13px">A and B are the two lanes of each station. R1–R4 are the 1 km runs (shared route).</p>
    ${row('A', 'Lane A · stations 1–4')}${row('B', 'Lane B · stations 1–4')}${row('R', 'Runs · after each station')}
    <div class="label" style="margin-top:16px">${SEQS.filter((s) => !s.run).map((s) => `${s.n} ${esc(s.name)}`).join(' · ')}</div></div>`;
  $$('button[data-post]', app).forEach((b) => b.addEventListener('click', () => setPost(b.dataset.post)));
}

function render() {
  if (!store) return;
  renderBar();
  if (!post) { postPicker(); return; }
  const mySeq = seqForPost(post);
  const t = now();
  const views = store.views(t);
  const here = views.filter((v) => v.current && v.current.post === post);
  const coming = views.filter((v) => !v.dq && !here.includes(v) && (
    (v.status === 'transition' && v.nextSeq === mySeq) || (v.current && v.current.seq === mySeq - 1)
  )).sort((a, b) => (a.status === 'transition' ? -1 : 1) - (b.status === 'transition' ? -1 : 1));
  const recent = views.filter((v) => !here.includes(v) && !coming.includes(v) && v.segs.some((s) => s.post === post && s.ended_at && t - new Date(s.ended_at) < 10 * 60000) && v.status !== 'finished');
  const finishedHere = views.filter((v) => mySeq === 8 && v.status === 'finished' && t - v.finish < 10 * 60000);
  const focus = focusId ? views.find((v) => v.team.id === focusId) : null;
  const sq = SEQS[mySeq - 1];

  if (app.dataset.shell !== post) {
    app.dataset.shell = post;
    app.innerHTML = `
    <div class="panel">
      <div class="row between"><div><div class="label lime">${post[0] === 'R' ? 'Run' : 'Lane ' + post[0]} · ${sq.short}</div>
      <h2 class="display" style="margin-top:4px">${esc(sq.name)}</h2></div><div class="display lime" style="font-size:44px">${post}</div></div>
      <div class="postbar" id="postbar">${POSTS.slice().sort((a, b) => seqForPost(a) - seqForPost(b) || a.localeCompare(b)).map((p) => `<button type="button" data-jump="${p}" class="${p === post ? 'sel' : ''}">${p}</button>`).join('')}</div>
      <form id="cf" class="row" style="margin-top:14px">
        <input id="code" class="code grow" maxlength="6" placeholder="CODE" autocomplete="off" autocapitalize="characters" spellcheck="false">
        <button class="primary" style="padding:18px">Find</button>
      </form>
      <select id="pick" class="pick" aria-label="Pick a team"></select>
    </div><div id="lists"></div>`;
    $$('[data-jump]').forEach((b) => b.addEventListener('click', () => setPost(b.dataset.jump, true)));
    $('#postbar [data-jump].sel')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    $('#cf').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = $('#code').value.trim().toUpperCase();
      if (!code) return;
      const tm = store.teamByCode(code);
      if (!tm) { toast(`No team with code ${code}`, true); return; }
      focusId = tm.id;
      $('#code').value = '';
      $('#code').blur();
      render();
    });
    $('#pick').addEventListener('change', (e) => {
      if (!e.target.value) return;
      focusId = e.target.value;
      e.target.value = '';
      e.target.blur();
      render();
    });
  }
  fillPicker(views, coming, here);
  // Show each team once: if the team you looked up is already on your post, open it in place
  // instead of repeating it in a separate "Team found" card.
  const focusHere = !!focus && here.includes(focus);
  const lists = $('#lists');
  lists.innerHTML = `
    ${focus && !focusHere ? `<div class="label" style="margin:4px 0 8px">Team found</div>${card(focus, true)}` : ''}
    <div class="label" style="margin:18px 0 8px">On ${post} now · ${here.length}</div>
    ${here.length ? here.map((v) => card(v, focusHere && v.team.id === focus.team.id)).join('') : `<div class="empty">No team on ${post}. Type a team code above to start one.</div>`}
    <div class="label" style="margin:18px 0 8px">Coming to ${sq.short} · ${coming.length}</div>
    ${coming.length ? coming.filter((v) => v !== focus).map((v) => mini(v)).join('') : '<div class="empty">Nobody on the way yet.</div>'}
    ${recent.length || finishedHere.length ? `<div class="label" style="margin:18px 0 8px">Left ${post} recently</div>${[...recent, ...finishedHere].filter((v) => v !== focus).map((v) => mini(v)).join('')}` : ''}
  `;
  $$('[data-open]', lists).forEach((b) => b.addEventListener('click', () => { focusId = b.dataset.open; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
  $$('[data-act]', lists).forEach((b) => b.addEventListener('click', () => act(b.dataset.act, b.dataset.code, b.dataset.seg, b.dataset.post)));
  $$('[data-goto]', lists).forEach((b) => b.addEventListener('click', () => { focusId = b.dataset.team; setPost(b.dataset.goto, true); }));
  tick();
}

// Dropdown of teams (code + name) as an alternative to typing the code.
// Teams on or heading to this post come first, then every other team by name.
function fillPicker(views, coming, here) {
  const sel = $('#pick');
  if (!sel || document.activeElement === sel) return; // don't rebuild while someone is picking
  const opt = (v) => `<option value="${v.team.id}">${esc(v.team.code)} · ${esc(v.team.name)} (${CATS[v.team.category]}, D${v.team.day})</option>`;
  // At the start lanes, teams the desk has called (but not started) count as coming.
  const called = seqForPost(post) === 1 ? views.filter((v) => v.status === 'waiting' && !v.dq && v.team.called_at) : [];
  const near = [...here, ...coming, ...called];
  const rest = views.filter((v) => !near.includes(v) && !v.dq && v.status !== 'finished')
    .sort((a, b) => a.team.day - b.team.day || a.team.name.localeCompare(b.team.name));
  const html = `<option value="">or pick a team from the list ▾</option>`
    + (near.length ? `<optgroup label="On or coming to ${post}">${near.map(opt).join('')}</optgroup>` : '')
    + (rest.length ? `<optgroup label="All other teams">${rest.map(opt).join('')}</optgroup>` : '');
  if (sel.dataset.sig !== html) { sel.innerHTML = html; sel.dataset.sig = html; }
}

function statusChip(v) {
  if (v.dq) return '<span class="chip red">DQ</span>';
  if (v.openPause) return `<span class="chip amber pulse">Paused</span>`;
  if (v.status === 'finished') return '<span class="chip cyan">Finished</span>';
  if (v.status === 'on') return `<span class="chip lime">On ${v.current.post}</span>`;
  if (v.status === 'transition') return `<span class="chip">Moving to ${segLabel(v.nextSeq)}</span>`;
  return '<span class="chip">Not started</span>';
}

function strip(v) {
  return `<div class="strip">${SEQS.map((s) => {
    const seg = v.segs.find((x) => x.seq === s.seq);
    let c = '';
    if (seg?.ended_at) c = 'done';
    else if (seg) c = v.openPause ? 'paused' : 'on';
    return `<div class="${c} ${s.run ? 'run' : ''}" title="${s.short}"></div>`;
  }).join('')}</div>`;
}

function mini(v) {
  return `<div class="card ${v.openPause ? 'paused' : ''}" data-open="${v.team.id}" style="cursor:pointer">
    <div class="row between"><div><span class="display" style="font-size:18px">${esc(v.team.code)}</span>
    <span class="muted"> ${esc(v.team.name)}</span></div>${statusChip(v)}</div>
    <div class="row between mono" style="margin-top:8px;font-size:13px"><span class="muted">Race</span>
    <span data-tid="${v.team.id}" data-k="parent">${fmt(v.parentMs)}</span></div>
    <div style="margin-top:8px">${strip(v)}</div></div>`;
}

function card(v, isFocus = false) {
  const mySeq = seqForPost(post);
  const code = esc(v.team.code);
  const t = now();
  const onMine = v.current && v.current.post === post;
  const dueHere = !v.current && v.nextSeq === mySeq && v.status !== 'finished';
  const lastEnded = [...v.segs].reverse().find((s) => s.ended_at);
  const canUndoStart = onMine && v.current.started_by === me.id && t - new Date(v.current.started_at) < 120000 && !v.openPause;
  const canUndoStop = !v.current && lastEnded && lastEnded.post === post && lastEnded.ended_by === me.id && t - new Date(lastEnded.ended_at) < 120000 && !v.openPause;

  let main = '';
  let note = '';
  if (v.dq) note = `<span class="red">Disqualified${v.team.dq_reason ? ': ' + esc(v.team.dq_reason) : ''}</span>`;
  else if (v.openPause) main = `<button class="warn big" data-act="resume" data-code="${code}">Resume</button>`;
  else if (onMine) main = `<button class="danger big" data-act="stop" data-code="${code}">Stop ${post}</button>`;
  else if (dueHere) {
    const busy = busyLanes();
    const lanes = SEQS[mySeq - 1].posts;
    if (lanes.length === 1 || !busy[post]) {
      main = `<button class="primary big" data-act="start" data-code="${code}" data-post="${post}">Start ${post}</button>`;
    } else {
      note = `<span class="amber">${post} is busy with team ${esc(busy[post])}.</span>`;
    }
    const others = lanes.filter((p) => p !== post);
    if (others.length) {
      main += `<div class="btns" style="margin-top:8px">${others.map((p) => busy[p]
        ? `<button class="ghost" disabled>${p} busy (${esc(busy[p])})</button>`
        : `<button class="${busy[post] ? 'primary big' : 'ghost'}" data-act="start" data-code="${code}" data-post="${p}">Start on ${p} instead</button>`).join('')}</div>`;
    }
  }
  else if (v.status === 'finished') note = 'Race finished.';
  else if (v.current) note = `Team is on <b>${v.current.post}</b> right now.`;
  else {
    note = `Team is due at <b>${segLabel(v.nextSeq)}</b> next.`;
    const busy = busyLanes();
    main = `<div class="btns">${SEQS[v.nextSeq - 1].posts.map((p) => `<button class="${busy[p] ? 'ghost' : 'primary'}" data-goto="${p}" data-team="${v.team.id}">Go to ${p}${busy[p] ? ` (busy: ${esc(busy[p])})` : ' →'}</button>`).join('')}</div>`;
  }

  const segK = v.current ? 'seg' : 'trans';
  const segTitle = v.current ? `${v.current.post} · ${SEQS[v.current.seq - 1].name}` : v.status === 'transition' ? `Transition → ${segLabel(v.nextSeq)}` : 'Station';

  return `<div class="card ${isFocus ? 'picked' : ''} ${v.dq ? 'dq' : v.openPause ? 'paused' : v.current ? 'on' : v.status === 'finished' ? 'done' : ''}">
    <div class="row between"><div><span class="display" style="font-size:28px">${code}</span>
      <div class="muted" style="margin-top:2px">${esc(v.team.name)} · ${CATS[v.team.category]} · Day ${v.team.day}</div></div>
      <div class="stack" style="text-align:right">${statusChip(v)}${isFocus ? `<button class="sm ghost" data-open="">Close</button>` : ''}</div></div>
    <div class="timers">
      <div class="timer parent ${v.openPause ? 'paused' : ''}"><div class="label">Race (parent)</div><div class="t" data-tid="${v.team.id}" data-k="parent">${fmt(v.parentMs)}</div></div>
      <div class="timer ${v.openPause && v.openPause.scope === 'both' ? 'paused' : ''}"><div class="label">${esc(segTitle)}</div><div class="t" data-tid="${v.team.id}" data-k="${segK}">--:--</div></div>
    </div>
    ${v.openPause ? `<div class="mono amber" style="font-size:13px;margin-bottom:10px">⏸ Paused (${v.openPause.scope === 'both' ? 'station + race clock' : 'race clock'}) by ${esc(store.name(v.openPause.paused_by))}: ${esc(v.openPause.reason)}</div>` : ''}
    ${note ? `<div class="mono" style="font-size:13px;margin-bottom:10px">${note}</div>` : ''}
    ${main}
    <div class="btns three" style="margin-top:8px">
      ${!v.dq && !v.openPause && v.raceStart && v.status !== 'finished' ? `<button class="ghost sm" data-act="pause" data-code="${code}">Pause</button>` : '<span></span>'}
      ${!v.dq ? `<button class="ghost sm" data-act="penalty" data-code="${code}">+ Penalty</button>` : '<span></span>'}
      ${canUndoStart ? `<button class="ghost sm" data-act="undo" data-code="${code}" data-seg="${v.current.id}">Undo start</button>`
        : canUndoStop ? `<button class="ghost sm" data-act="undo" data-code="${code}" data-seg="${lastEnded.id}">Undo stop</button>` : '<span></span>'}
    </div>
    <div style="margin-top:12px">${strip(v)}</div>
    ${v.pens.length ? `<div class="mono" style="font-size:12px;margin-top:10px"><span class="red">+${v.penaltySec}s penalties</span> <span class="muted">· ${v.pens.map((p) => `${p.seconds}s ${esc(p.reason)}`).join(' · ')}</span></div>` : ''}
  </div>`;
}

function tick() {
  if (!store) return;
  const t = now();
  const cache = new Map();
  $$('[data-tid]').forEach((el) => {
    const id = el.dataset.tid;
    let v = cache.get(id);
    if (!v) { const tm = store.teams.get(id); if (!tm) return; v = store.view(tm, t); cache.set(id, v); }
    const k = el.dataset.k;
    let val = null;
    if (k === 'parent') val = v.parentMs;
    else if (k === 'seg' && v.current) val = v.segTimes[v.current.seq].ms;
    else if (k === 'trans') { const last = v.segs[v.segs.length - 1]; val = last ? v.transitions[last.seq]?.ms ?? null : null; }
    el.textContent = fmt(val);
  });
}

async function rpc(name, args, okMsg) {
  const { data, error } = await sb.rpc(name, args);
  if (error) { toast(errMsg(error), true); return null; }
  if (okMsg) toast(okMsg);
  await store.loadAll().catch(() => {});
  return data ?? true;
}

function askReason({ title, withSeconds = false }) {
  return new Promise((resolve) => {
    let done = false;
    modal(`<h3 class="display" style="margin-bottom:14px">${esc(title)}</h3>
      <form class="stack">
        ${withSeconds ? `<label class="f"><span class="label">Seconds to add</span><input name="s" type="number" inputmode="decimal" step="0.1" min="0.1" required></label>
          <div class="row">${[10, 15, 30, 60].map((s) => `<button type="button" class="sm" data-s="${s}">+${s}s</button>`).join('')}</div>` : ''}
        <label class="f"><span class="label">Reason</span><input name="r" list="reasons" required autocomplete="off"></label>
        <datalist id="reasons">${(withSeconds ? PENALTY_REASONS : ['Equipment issue', 'Medical check', 'Course blocked', 'Referee review', 'Weather']).map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
        <div class="btns"><button type="button" data-close class="ghost">Cancel</button><button class="primary">Confirm</button></div>
      </form>`, {
      onMount(el, close) {
        const f = $('form', el);
        $$('[data-s]', el).forEach((b) => b.addEventListener('click', () => { f.s.value = b.dataset.s; }));
        (withSeconds ? f.s : f.r).focus();
        f.addEventListener('submit', (e) => { e.preventDefault(); done = true; resolve({ s: f.s?.value, r: f.r.value }); close(); });
        $('[data-close]', el).addEventListener('click', () => { if (!done) resolve(null); });
      },
    });
  });
}

const busy = new Set();
async function act(kind, code, segId, atPost) {
  const key = kind + code;
  if (busy.has(key)) return;
  busy.add(key);
  try {
    if (kind === 'start') {
      const p = atPost || post;
      const ok = await rpc('start_segment', { p_code: code, p_post: p }, `${code} started on ${p}`);
      if (ok && p !== post) setPost(p, true);
    } else if (kind === 'stop') {
      const ok = await rpc('end_segment', { p_code: code, p_post: post }, `${code} stopped on ${post}. Tap “Go to” to follow it.`);
      if (ok) { const tm = store.teamByCode(code); if (tm) { focusId = tm.id; render(); } }
    }
    else if (kind === 'resume') await rpc('resume_team', { p_code: code }, `${code} resumed`);
    else if (kind === 'pause') {
      const r = await askReason({ title: `Pause ${code}` });
      if (r) await rpc('pause_team', { p_code: code, p_post: post, p_reason: r.r }, `${code} paused`);
    } else if (kind === 'penalty') {
      const r = await askReason({ title: `Penalty for ${code}`, withSeconds: true });
      if (r) await rpc('add_penalty', { p_code: code, p_seconds: Number(r.s), p_reason: r.r, p_post: post }, `+${r.s}s logged for ${code}`);
    } else if (kind === 'undo') {
      if (confirm('Undo your last tap for this team?')) await rpc('undo_segment', { p_segment: segId }, 'Undone');
    }
  } finally {
    busy.delete(key);
  }
}

sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') location.reload(); });
boot();
