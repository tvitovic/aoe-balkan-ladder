import { computeLadder } from './ladder.js';
import { initSplitter, refreshSplitter } from './splitter.js';

const API = 'https://data.aoe2companion.com/api/matches';
const MAX_LIVE_PAGES = 8;

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r0 = (x) => Math.round(x);
const signed = (x, digits = 0) => {
  const v = Number(x.toFixed(digits));
  return (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(digits);
};
const cls = (x) => (x > 0.05 ? 'pos' : x < -0.05 ? 'neg' : '');
const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

let cfg, players, games = new Map();
let shown = new Map();      // nickname -> rating currently on screen (for count-up)
let lastRanks = null;       // nickname -> rank on the previous render (to flash changes)
let openRow = null;
let showInactive = false;
let ladder = { table: [], players: [] }; // latest result, shared with the splitter

async function getJSON(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

// Same shape as tools/build_snapshot.py writes.
function slim(m) {
  return {
    id: m.matchId, started: m.started, finished: m.finished, name: m.name, map: m.mapName,
    teams: m.teams.map((t) => t.players.map((p) => ({ id: p.profileId, name: p.name, civ: p.civName, won: p.won }))),
  };
}

async function fetchLive() {
  const ids = [...new Set(players.flatMap((p) => p.profileIds))].join(',');
  const newestKnown = [...games.values()].reduce((m, g) => (g.started > m ? g.started : m), cfg.seasonStart);
  let added = 0;
  for (let page = 1; page <= MAX_LIVE_PAGES; page++) {
    const url = `${API}?profile_ids=${ids}&leaderboard_ids=unranked&per_page=100&page=${page}`;
    const d = await getJSON(url);
    const ms = d.matches || [];
    for (const m of ms) {
      if (m.started < cfg.seasonStart || !(m.name || '').toLowerCase().includes(cfg.lobbyMatch)) continue;
      const before = games.get(m.matchId);
      const g = slim(m);
      if (!before || JSON.stringify(before) !== JSON.stringify(g)) { games.set(m.matchId, g); added++; }
    }
    if (!ms.length || ms[ms.length - 1].started < newestKnown) break;
  }
  return added;
}

function setLive(state, text) {
  const el = $('#live');
  el.className = `live ${state}`;
  $('#live-text').textContent = text;
}

// ---------- Rendering ----------

function render() {
  const all = [...games.values()];
  const { table, counted } = computeLadder(players, all, cfg);

  // Rank movement: compare with the ladder before the most recent session (games within 12 h of the last one).
  const last = counted.at(-1);
  let prevRank = [];
  if (last) {
    const cutoff = new Date(new Date(last.started) - 12 * 3600e3).toISOString();
    const before = computeLadder(players, all.filter((g) => g.started < cutoff), cfg).table;
    prevRank = before;
  }

  // Players without a game in the last N days are hidden unless the switch is on. Ranks count visible players only.
  const days = cfg.inactiveDays ?? 30;
  const isActive = (s) => s.lastPlayed && Date.now() - Date.parse(s.lastPlayed) <= days * 864e5;
  const visible = showInactive ? table : table.filter(isActive);
  const hidden = table.length - table.filter(isActive).length;
  visible.forEach((s, i) => { s.rank = i + 1; });
  const keep = new Set(visible.map((s) => s.nickname));
  prevRank = new Map((prevRank.length ? prevRank : []).filter((s) => keep.has(s.nickname)).map((s, i) => [s.nickname, i + 1]));
  $('#inactive-label').textContent = `Show inactive (${hidden})`;
  $('#inactive-toggle').closest('label').title = `Players with no counted game in the last ${days} days`;

  renderStats(visible, counted);
  renderTable(visible, prevRank);
  renderBattles(counted.slice(-8).reverse());
  lastRanks = new Map(visible.map((s) => [s.nickname, s.rank]));
  ladder = { table, players };
  refreshSplitter();
}

function renderStats(table, counted) {
  const active = table.filter((s) => s.wins + s.losses > 0);
  const top = table[0];
  if (!top) { $('#stats').innerHTML = ''; return; }
  const climber = [...active].sort((a, b) => (b.rating - b.start) - (a.rating - a.start))[0];
  const streaker = [...active].sort((a, b) => b.streak - a.streak)[0];
  const veteran = [...active].sort((a, b) => (b.wins + b.losses) - (a.wins + a.losses))[0];
  const card = (label, value, note) => `<div class="stat"><div class="label">${label}</div><div class="value">${esc(value)}</div><div class="note">${esc(note)}</div></div>`;
  $('#stats').innerHTML = [
    card('Champion', top.nickname, `${r0(top.rating)} rating`),
    card('Biggest climber', climber.nickname, `${signed(climber.rating - climber.start)} this season`),
    streaker.streak > 1 ? card('On fire', streaker.nickname, `${streaker.streak} wins in a row`) : card('Battles fought', counted.length, 'this season'),
    card('Most battles', veteran.nickname, `${veteran.wins + veteran.losses} games`),
  ].join('');
}

function renderTable(table, prevRank) {
  const body = $('#ladder-body');
  const firstRender = shown.size === 0;
  body.innerHTML = table.map((s, i) => {
    const games = s.wins + s.losses;
    const prev = prevRank.get(s.nickname);
    const move = prev && prev !== s.rank
      ? `<span class="move ${prev > s.rank ? 'up' : 'down'}">${prev > s.rank ? '▲' : '▼'}${Math.abs(prev - s.rank)}</span>` : '';
    const form = s.form.slice(-5).map((f) => `<span class="pip ${f}">${f}</span>`).join('');
    const streak = s.streak >= 3 ? `<span class="streak hot">🔥 ${s.streak} win streak</span>`
      : s.streak <= -3 ? `<span class="streak">${-s.streak} losses in a row</span>` : '';
    const rankCls = s.rank <= 3 ? `r${s.rank}` : '';
    const delay = firstRender ? `style="animation-delay:${Math.min(i * 35, 900)}ms"` : '';
    return `<tr class="row ${rankCls}" data-nick="${esc(s.nickname)}" ${delay} tabindex="0" aria-expanded="false">
      <td class="c-rank"><span class="rank-badge">${s.rank}</span>${move}</td>
      <td class="c-player"><span class="pname">${esc(s.nickname)}</span><span class="ign">${esc(s.player.inGameName)}</span></td>
      <td class="c-rating"><span class="rating" data-to="${s.rating}">${r0(shown.get(s.nickname) ?? s.start)}</span></td>
      <td class="c-delta ${cls(s.rating - s.start)}">${signed(s.rating - s.start)}</td>
      <td class="c-num">${games}</td>
      <td class="c-wl">${s.wins}–${s.losses}</td>
      <td class="c-num">${games ? Math.round((100 * s.wins) / games) + '%' : '–'}</td>
      <td class="c-form">${form || '–'}${streak}</td>
      <td class="c-last ${s.lastChange != null ? cls(s.lastChange) : ''}">${s.lastChange != null ? signed(s.lastChange, 1) : '–'}</td>
    </tr>`;
  }).join('');

  // Count ratings up from what was on screen (season start on first load).
  for (const el of body.querySelectorAll('.rating')) {
    const nick = el.closest('tr').dataset.nick;
    const to = Number(el.dataset.to);
    const from = shown.get(nick) ?? table.find((s) => s.nickname === nick).start;
    countUp(el, from, to, firstRender ? 1400 : 900);
    shown.set(nick, to);
  }

  // Flash rows whose rank changed since the last refresh.
  if (lastRanks) {
    for (const tr of body.querySelectorAll('tr.row')) {
      const s = table.find((x) => x.nickname === tr.dataset.nick);
      if (lastRanks.get(s.nickname) !== s.rank) tr.querySelectorAll('td').forEach((td) => td.classList.add('flash'));
    }
  }

  for (const tr of body.querySelectorAll('tr.row')) {
    const toggle = () => toggleDetail(tr, table.find((s) => s.nickname === tr.dataset.nick));
    tr.addEventListener('click', toggle);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
  }
  if (openRow) {
    const tr = [...body.querySelectorAll('tr.row')].find((t) => t.dataset.nick === openRow);
    if (tr) toggleDetail(tr, table.find((s) => s.nickname === openRow), true);
  }
}

function countUp(el, from, to, ms) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || from === to) { el.textContent = r0(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    const e = 1 - (1 - k) ** 3;
    el.textContent = r0(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function toggleDetail(tr, s, forceOpen = false) {
  const next = tr.nextElementSibling;
  const isOpen = next && next.classList.contains('detail');
  document.querySelectorAll('tr.detail').forEach((d) => d.remove());
  document.querySelectorAll('tr.row[aria-expanded="true"]').forEach((r) => r.setAttribute('aria-expanded', 'false'));
  if (isOpen && !forceOpen) { openRow = null; return; }
  openRow = s.nickname;
  tr.setAttribute('aria-expanded', 'true');
  const links = s.player.profileIds.map((id) => `<a href="https://www.aoe2companion.com/profile/${id}" target="_blank" rel="noopener">${id}</a>`).join(', ');
  const d = document.createElement('tr');
  d.className = 'detail';
  d.innerHTML = `<td colspan="9"><div class="detail-grid">
    ${sparkline(s.history, s.start)}
    <ul class="facts">
      <li><span>Season start</span><b>${r0(s.start)}</b></li>
      <li><span>Peak</span><b>${r0(s.peak)}</b></li>
      <li><span>Best win streak</span><b>${s.bestStreak}</b></li>
      <li><span>Official 1v1 / Team</span><b>${s.player.rm1v1 ?? '–'} / ${s.player.rmTeam ?? '–'}</b></li>
      <li><span>Last game</span><b>${s.lastPlayed ? dateFmt.format(new Date(s.lastPlayed)) : '–'}</b></li>
      <li><span>Profile</span><span>${links}</span></li>
    </ul></div></td>`;
  tr.after(d);
}

function sparkline(history, start) {
  const W = 600, H = 120, P = 8;
  if (history.length < 2) return `<p class="sub">No games yet this season.</p>`;
  const rs = history.map((h) => h.r);
  const lo = Math.min(...rs, start) - 10, hi = Math.max(...rs, start) + 10;
  const x = (i) => P + (i / (history.length - 1)) * (W - 2 * P);
  const y = (r) => H - P - ((r - lo) / (hi - lo)) * (H - 2 * P);
  const pts = history.map((h, i) => `${x(i).toFixed(1)},${y(h.r).toFixed(1)}`);
  const line = `M${pts.join('L')}`;
  const area = `${line}L${x(history.length - 1)},${H - P}L${x(0)},${H - P}Z`;
  let len = 0;
  for (let i = 1; i < history.length; i++) len += Math.hypot(x(i) - x(i - 1), y(rs[i]) - y(rs[i - 1]));
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Rating over the season">
    <defs><linearGradient id="sparkfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a1c1c" stop-opacity=".28"/><stop offset="1" stop-color="#8a1c1c" stop-opacity="0"/></linearGradient></defs>
    <line class="base" x1="${P}" x2="${W - P}" y1="${y(start)}" y2="${y(start)}"/>
    <path class="area" d="${area}"/>
    <path class="line" d="${line}" style="--len:${Math.ceil(len)}"/>
    <text x="${W - P}" y="${Math.max(12, y(start) - 4)}" text-anchor="end">start ${r0(start)}</text>
  </svg>`;
}

function renderBattles(list) {
  $('#battles').innerHTML = list.map((g, i) => {
    const side = (t) => {
      const rows = g.rows.filter((r) => r.team === t);
      const won = rows[0].won;
      return `<div class="side ${won ? 'won' : 'lost'}">
        <div class="result">${won ? 'VICTORY' : 'DEFEAT'} · ${r0(g.avg[t])}</div>
        <ul>${rows.map((r) => `<li class="${r.nickname ? '' : 'guest'}"><span>${esc(r.nickname || r.name)} <span class="civ">${esc(r.civ || '')}</span></span>
          <span class="${r.nickname ? cls(r.change) : ''}">${r.nickname ? signed(r.change, 1) : 'guest'}</span></li>`).join('')}</ul></div>`;
    };
    return `<article class="battle" style="animation-delay:${i * 60}ms">
      <header><b>${esc(g.map || 'Unknown map')}</b><span>${esc(g.name)} · ${dateFmt.format(new Date(g.started))}</span></header>
      <div class="sides">${side(0)}<span class="vs">vs</span>${side(1)}</div></article>`;
  }).join('') || '<p class="sub">No battles yet.</p>';
}

function renderRules() {
  const w = cfg.startWeights;
  $('#season-line').textContent = `Season from ${new Date(cfg.seasonStart).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} · ${players.length} players`;
  $('#rules-body').innerHTML = `
    <p><b>Starting rating:</b> ${Math.round(w.rm1v1 * 100)}% of the official ranked 1v1 elo and ${Math.round(w.rmTeam * 100)}% of the ranked Team Game elo.
    A ladder with fewer than ${cfg.fullConfidenceGames} games counts proportionally less.</p>
    <p><b>Which games count:</b> lobby name contains “Balkan”, two even teams, at least ${Math.round(cfg.minListedShare * 100)}% of the players are on the list,
    a winner is recorded and the game lasted at least 5 minutes. Guests play at the average rating of the listed players in that game.</p>
    <p><b>Each game:</b> <code>change = ${cfg.k} × (result − expected)</code>, where result is 1 for a win and 0 for a loss and
    <code>expected = 1 / (1 + 10^((opponent team average − effective) / 400))</code>.
    Effective rating is <code>team average + ${cfg.strengthSplit} × (own rating − team average)</code>,
    so stronger players gain a little less and lose a little more than their teammates.</p>`;
}

// ---------- Tabs ----------
function showTab(name) {
  document.querySelectorAll('.tab').forEach((b) => { b.classList.toggle('active', b.dataset.tab === name); b.setAttribute('aria-selected', b.dataset.tab === name); });
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== name; });
}
for (const btn of document.querySelectorAll('.tab')) {
  btn.addEventListener('click', () => {
    if (btn.dataset.tab === 'splitter' && !location.hash.startsWith('#split')) history.replaceState(null, '', '#split');
    if (btn.dataset.tab === 'ranking') history.replaceState(null, '', location.pathname);
    document.querySelectorAll('.tab').forEach((b) => { b.classList.toggle('active', b === btn); b.setAttribute('aria-selected', b === btn); });
    document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== btn.dataset.tab; });
  });
}

// ---------- Embers ----------
function embers() {
  const c = $('#embers');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ctx = c.getContext('2d');
  let w, h;
  const resize = () => { w = c.width = innerWidth * devicePixelRatio; h = c.height = innerHeight * devicePixelRatio; };
  resize(); addEventListener('resize', resize);
  const sparks = Array.from({ length: 38 }, () => spawn(true));
  function spawn(anywhere) {
    return { x: Math.random() * w, y: anywhere ? Math.random() * h : h + 10, r: (Math.random() * 1.8 + .6) * devicePixelRatio,
      vy: (Math.random() * .5 + .25) * devicePixelRatio, drift: Math.random() * Math.PI * 2, life: Math.random() };
  }
  (function frame() {
    ctx.clearRect(0, 0, w, h);
    for (const s of sparks) {
      s.y -= s.vy; s.drift += .02; s.x += Math.sin(s.drift) * .4 * devicePixelRatio; s.life += .003;
      if (s.y < -10) Object.assign(s, spawn(false));
      const a = .35 + .35 * Math.sin(s.life * 8);
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, ${150 + Math.floor(60 * a)}, 70, ${a})`;
      ctx.shadowColor = 'rgba(255,140,40,.9)'; ctx.shadowBlur = 8 * devicePixelRatio;
      ctx.fill();
    }
    requestAnimationFrame(frame);
  })();
}

// ---------- Start ----------
async function refresh() {
  try {
    const added = await fetchLive();
    if (added) render();
    setLive('on', `Live · checked ${timeFmt.format(new Date())}`);
  } catch (e) {
    console.warn('Live update failed', e);
    setLive('off', 'Live data unavailable · showing saved games');
  }
}

async function main() {
  embers();
  [cfg, { players }] = await Promise.all([getJSON('data/config.json'), getJSON('data/players.json')]);
  const snap = await getJSON('data/games.json').catch(() => ({ games: [] }));
  for (const g of snap.games) games.set(g.id, g);
  renderRules();
  if (location.hash.startsWith('#split')) showTab('splitter');
  render();
  initSplitter(() => ladder);
  $('#inactive-toggle').addEventListener('change', (e) => { showInactive = e.target.checked; lastRanks = null; render(); });
  await refresh();
  setInterval(refresh, cfg.refreshSeconds * 1000);
}

main().catch((e) => {
  console.error(e);
  $('#ladder-body').innerHTML = `<tr><td colspan="9" class="loading">Could not load the ladder: ${esc(e.message)}</td></tr>`;
});

