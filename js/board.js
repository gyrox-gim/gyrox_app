import {
  sb, configured, createStore, syncClock, getProfile, signOut, loginForm, notConfiguredHtml, now, rankViews,
  SEQS, CATS, fmt, segLabel, $, $$, esc,
} from './core.js';

const app = $('#app');
const params = new URLSearchParams(location.search);
let cat = params.get('cat') || 'all';
let day = params.get('day') || 'all';
let rotate = params.get('rotate') === '1';
let store = null;
const CYCLE = ['all', 'men', 'women', 'mixed'];

async function boot() {
  if (!configured) { app.innerHTML = `<main class="narrow">${notConfiguredHtml()}</main>`; return; }
  const me = await getProfile();
  if (!me || me.role !== 'admin' || !me.active) {
    app.innerHTML = '<main class="narrow" id="lg"></main>';
    if (me) {
      $('#lg').innerHTML = '<div class="panel"><h2 class="display">Admins only</h2><p class="muted">The projector leaderboard needs an admin login.</p><button id="so">Sign out</button></div>';
      $('#so').onclick = signOut;
    } else loginForm($('#lg'), boot, { title: 'Projector · admin sign in' });
    return;
  }
  document.body.classList.add('board');
  await syncClock();
  app.innerHTML = `<div class="b-wrap">
    <header class="b-head">
      <div><div class="label lime" style="font-size:.85vw;white-space:nowrap">GIM's own fitness race · The Health Club</div><div class="b-logo">GYRO<b>X</b></div></div>
      <div class="b-title">Live<br><span class="lime">Leaderboard</span></div>
      <span class="spacer"></span>
      <div class="b-filters" id="filters"></div>
      <div class="b-clock" id="clock"></div>
    </header>
    <section class="b-main">
      <div class="b-col"><h2><span id="lbtitle"></span><span id="lbcount"></span></h2><div class="b-list" id="lb"></div></div>
      <div class="b-col"><h2><span>On course · live</span><span id="occount"></span></h2><div class="b-list" id="oc"></div></div>
    </section>
    <footer class="b-foot" id="foot"></footer>
  </div><div class="b-help">1–4 category · D day · R rotate · F full screen</div>`;
  store = createStore({ onChange: draw, withProfiles: false });
  await store.loadAll().catch(() => {});
  draw();
  setInterval(tickTimes, 100);
  setInterval(() => { if (rotate) { cat = CYCLE[(CYCLE.indexOf(cat) + 1) % CYCLE.length]; draw(); } }, 15000);
}

function filters() {
  $('#filters').innerHTML = `
    <div class="seg-ctl">${CYCLE.map((k) => `<button data-c="${k}" class="${cat === k ? 'active' : ''}">${k === 'all' ? 'All' : CATS[k]}</button>`).join('')}</div>
    <div class="seg-ctl">${[['all', 'Both days'], ['1', 'Day 1'], ['2', 'Day 2']].map(([k, l]) => `<button data-d="${k}" class="${day === k ? 'active' : ''}">${l}</button>`).join('')}</div>`;
  $$('[data-c]').forEach((b) => b.addEventListener('click', () => { cat = b.dataset.c; draw(); }));
  $$('[data-d]').forEach((b) => b.addEventListener('click', () => { day = b.dataset.d; draw(); }));
}

function strip(v) {
  return `<div class="strip">${SEQS.map((s) => {
    const seg = v.segs.find((x) => x.seq === s.seq);
    return `<div class="${seg?.ended_at ? 'done' : seg ? (v.openPause ? 'paused' : 'on') : ''} ${s.run ? 'run' : ''}"></div>`;
  }).join('')}</div>`;
}

function draw() {
  if (!store) return;
  filters();
  const { finished, onCourse } = rankViews(store.views(), { cat, day });
  $('#lbtitle').textContent = `Standings · ${cat === 'all' ? 'All categories' : CATS[cat]} · ${day === 'all' ? 'Both days' : 'Day ' + day}`;
  $('#lbcount').textContent = `${finished.length} finished`;
  $('#occount').textContent = `${onCourse.length} racing`;
  const maxRows = Math.max(5, Math.floor((window.innerHeight * 0.68) / (window.innerHeight * 0.085)));
  $('#lb').innerHTML = finished.slice(0, maxRows).map((v, i) => `
    <div class="lb-row p${i + 1}">
      <div class="lb-rank">${String(i + 1).padStart(2, '0')}</div>
      <div style="min-width:0"><div class="lb-name">${esc(v.team.name)}</div>
        <div class="lb-meta">${esc(v.team.code)} <span class="tag">${CATS[v.team.category]}</span><span class="tag d">Day ${v.team.day}</span></div></div>
      <div><div class="lb-time">${fmt(v.totalMs)}</div>${v.penaltySec ? `<div class="lb-pen">incl. +${v.penaltySec}s penalty</div>` : ''}</div>
    </div>`).join('') || '<div class="b-empty">No finishers yet. First team across the line takes the top spot.</div>';
  const ocMax = Math.max(4, Math.floor((window.innerHeight * 0.68) / (window.innerHeight * 0.095)));
  $('#oc').innerHTML = onCourse.slice(0, ocMax).map((v) => `
    <div class="oc-row">
      <div class="oc-top"><div class="oc-name">${esc(v.team.name)} <span class="tag">${CATS[v.team.category]}</span><span class="tag d">D${v.team.day}</span></div>
        <div class="oc-time" data-tid="${v.team.id}"></div></div>
      <div class="oc-where">${v.openPause ? '<span class="amber">Paused</span>' : v.current ? `${segLabel(v.current.seq)} · ${esc(SEQS[v.current.seq - 1].name)} · ${v.current.post}` : `Heading to ${segLabel(v.nextSeq)}`}
        ${v.penaltySec ? ` · <span class="red">+${v.penaltySec}s</span>` : ''}</div>
      ${strip(v)}
    </div>`).join('') + (onCourse.length > ocMax ? `<div class="b-empty">+${onCourse.length - ocMax} more on course</div>` : '')
    || '<div class="b-empty">No team on course right now.</div>';
  const leader = finished[0];
  $('#foot').innerHTML = `<span class="big">${leader ? `Leader · ${esc(leader.team.name)} · ${fmt(leader.totalMs)}` : 'Run to the finish'}</span>
    <span>Station ▸ Run ▸ Station ▸ Run ▸ Station ▸ Run ▸ Station ▸ Run ▸ Clock stops</span>
    <span>14–15 Dec 2026 · MPH · GIM</span>`;
  tickTimes();
}

function tickTimes() {
  if (!store) return;
  const t = now();
  $('#clock').textContent = new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  $$('[data-tid]').forEach((el) => {
    const tm = store.teams.get(el.dataset.tid);
    if (tm) el.textContent = fmt(store.view(tm, t).parentMs);
  });
}

document.addEventListener('keydown', (e) => {
  if (e.key >= '1' && e.key <= '4') { cat = CYCLE[+e.key - 1]; draw(); }
  else if (e.key.toLowerCase() === 'd') { day = day === 'all' ? '1' : day === '1' ? '2' : 'all'; draw(); }
  else if (e.key.toLowerCase() === 'r') { rotate = !rotate; }
  else if (e.key.toLowerCase() === 'f') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); }
});
window.addEventListener('resize', () => draw());
boot();
