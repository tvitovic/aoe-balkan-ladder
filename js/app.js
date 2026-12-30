import { computeLadder, komunjaraEloCfg, seasonsOf, seasonAt, seasonCfg, listedFrom, listedPlayers } from './ladder.js?v=20261230152439';
import { initSplitter, refreshSplitter, setLobbyShortcuts, openLobby } from './splitter.js?v=20261230152439';
import { fetchOngoing, fetchOpenLobbies, teamsOf } from './live.js?v=20261230152439';
import { expectedWin } from './split.js?v=20261230152439';
import { renderProfile } from './profile.js?v=20261230152439';
import { loadReplayIndex, renderGossip, renderGame, playerReplayStats, playerTypes } from './replays.js?v=20261230152439';
import { t, tn, num, int, tEn, tnEn, numEn, intEn, locale, applyStatic } from './i18n.js?v=20261230152439';
import { asset, setTitle, scrollToTop } from './page.js?v=20261230152439';
import { loadCrna, renderCrna, crnaOf } from './crna-view.js?v=20261230152439';
import { renderSeason, renderFeats, seasonPhase, declareSeason } from './season.js?v=20261230152439';

applyStatic();

const API = 'https://data.aoe2companion.com/api/matches';
const MAX_LIVE_PAGES = 8;

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r0 = (x) => Math.round(x);
const signed = (x, digits = 0) => {
  const v = Number(x.toFixed(digits));
  return (v > 0 ? '+' : v < 0 ? '−' : '±') + num(Math.abs(v), digits);
};
const CIV_ICONS = 'https://backend.cdn.aoe2companion.com/public/aoe2/de/civilizations/';
const civIcon = (key, name) => (key || name
  ? `<img class="civ-icon" src="${CIV_ICONS}${encodeURIComponent(key || String(name).toLowerCase())}.png" alt="" title="${esc(name || key)}" loading="lazy" onerror="this.remove()">`
  : '');
// Player picture (Steam) with the first letter underneath as fallback.
let avatarByNick = new Map();
const avatar = (nick, extra = '') => {
  const url = avatarByNick.get(nick);
  return `<span class="ava ${extra}" aria-hidden="true"><b>${esc([...String(nick).replace(/^[^\p{L}\p{N}]+/u, '')][0] || '?').toUpperCase()}</b>${url ? `<img src="${esc(url)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;
};
const cls = (x) => (x > 0.05 ? 'pos' : x < -0.05 ? 'neg' : '');
const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const timeFmt = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });

let cfg, players, games = new Map();
let shown = new Map();      // nickname -> rating currently on screen (for count-up)
let lastRanks = null;       // nickname -> rank on the previous render (to flash changes)
let openRow = null;
let openProfile = null;   // nickname whose profile is shown
let lastCounted = [];
let openGame = null;      // match id whose detail page is shown
let byProfileAll = new Map();
let showInactive = false;
let ladder = { table: [], players: [] }; // Komunjara Elo (1v1 start since 1 Sep), shared with the splitter
let home = { table: [], counted: [] };    // Season ranking on screen: shown first
let current = home;                       // ranking of the season being played (points at stake in live games)
let counts = new Map();                   // match id -> counted game with its season points, of every season
let viewed = null;                        // name of the past season picked in the menu; null = the one being played
let seasonShown = null;                   // name of the season on screen at the last render
const season = () => (viewed && seasonsOf(cfg).find((s) => s.name === viewed)) || seasonAt(cfg);
const isPast = (s) => s !== seasonAt(cfg);

async function getJSON(url) {
  const r = await fetch(asset(url), { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

// Same shape as tools/build_snapshot.py writes.
function slim(m) {
  return {
    id: m.matchId, started: m.started, finished: m.finished, name: m.name, map: m.mapName,
    teams: m.teams.map((t) => t.players.map((p) => ({ id: p.profileId, name: p.name, civ: p.civName, civKey: p.civ, won: p.won, slot: p.slot, color: p.colorHex }))),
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
      if (m.started < cfg.ratingStart || !(m.name || '').toLowerCase().includes(cfg.lobbyMatch)) continue;
      const before = games.get(m.matchId);
      const g = { ...before, ...slim(m) }; // keeps flags from the snapshot (noFeudal)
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
  const real = computeLadder(players, all, komunjaraEloCfg(cfg));
  const k = season(), past = isPast(k), started = seasonsOf(cfg).filter((s) => Date.parse(s.start) <= Date.now());
  const ladders = new Map((started.length ? started : [k]).map((s) => [s, computeLadder(players, all, seasonCfg(cfg, s))]));
  ladder = { table: real.table, players };
  home = ladders.get(k);
  current = ladders.get(seasonAt(cfg));
  counts = new Map([...ladders.values()].flatMap((l) => l.counted.map((g) => [g.id, g])));
  const { table, counted } = home;
  if (seasonShown !== k.name) { shown = new Map(); lastRanks = null; openRow = null; seasonShown = k.name; renderSeasonLine(); }
  lastCounted = real.counted.filter((g) => g.started >= cfg.seasonStart);   // replay stats, awards and player types: from cfg.seasonStart

  // Rank movement: compare with the ladder before the most recent session (games within 12 h of the last one).
  const last = counted.at(-1);
  let prevRank = [];
  if (last && !past) {
    const cutoff = new Date(new Date(last.started) - 12 * 3600e3).toISOString();
    const before = computeLadder(players, all.filter((g) => g.started < cutoff), seasonCfg(cfg, k)).table;
    prevRank = before;
  }

  // Players without a game in the last N days are hidden unless the switch is on. Ranks count visible players only.
  const days = cfg.inactiveDays ?? 30;
  const isActive = (s) => s.lastPlayed && Date.now() - Date.parse(s.lastPlayed) <= days * 864e5;
  // Ranked: a counted game in the last N days and enough counted games this season (few while it is young: listedFrom).
  const minGames = listedFrom(k, counted.length);
  const ranked = listedPlayers(cfg, k, home);
  const visible = showInactive ? table : ranked;
  const hidden = table.length - ranked.length;
  visible.forEach((s, i) => { s.rank = i + 1; });
  const keep = new Set(visible.map((s) => s.nickname));
  prevRank = new Map((prevRank.length ? prevRank : []).filter((s) => keep.has(s.nickname)).map((s, i) => [s.nickname, i + 1]));
  $('#inactive-label').textContent = t('Show hidden ({n})', { n: hidden });
  $('#inactive-toggle').closest('label').title = t('Hidden: no counted game in the last {days} days, or fewer than {min} counted games this season', { days, min: minGames });

  const list = seasonsOf(cfg), before = list[list.indexOf(k) - 1], after = list[list.indexOf(k) + 1];
  const top = (s) => listedPlayers(cfg, s, ladders.get(s));
  renderSeason($('#season'), { name: seasonName(k.name), start: Date.parse(k.start), end: k.end ? Date.parse(k.end) : null, table: ranked, games: counted.length,
    startRating: k.startRating, next: after && seasonName(after.name),
    previous: before && ladders.has(before) ? { name: seasonName(before.name), end: Date.parse(before.end), href: seasonHref(before), table: top(before) } : null,
    onEnd: () => { render(); refresh(); }, esc, avatar });
  const over = past && seasonPhase(Date.parse(k.end), Date.now()) === 'done';
  renderFeats($('#feats'), $('#feat-dialog'), over ? { name: k.name, table: ranked, counted, esc, avatar } : null);
  $('#ranking').classList.toggle('past-season', past);
  renderStats(over ? [] : visible, counted);   // a finished season has its podium and achievements instead
  renderTable(visible, prevRank);
  renderBattles(counted.slice(-8).reverse());
  lastRanks = new Map(visible.map((s) => [s.nickname, s.rank]));
  renderReal(real.table, isActive);
  loadReplayIndex().then((idx) => {
    const ci = countedReplays(idx);
    // A past season's gossip is from its own games; otherwise from all replays, so a new season does not start empty.
    renderGossip($('#gossip'), past ? onlyGames(ci, counted) : ci, byProfileAll, H());
    ptypes = playerTypes(ci, byProfileAll, cfg.awardMinGames);
    renderTable(visible, prevRank);
    // Best of the season being played first; players level in it (a new season) by Komunjara Elo.
    const ke = new Map(real.table.map((s) => [s.nickname, s.rating]));
    renderCrew([...current.table].sort((a, b) => b.rating - a.rating || ke.get(b.nickname) - ke.get(a.nickname)));
  });
  renderOfficial();
  refreshSplitter();
  if (openProfile) showProfile(openProfile, false);
}

function renderStats(table, counted) {
  const active = table.filter((s) => s.wins + s.losses > 0);
  const top = table[0];
  if (!top) { $('#stats').innerHTML = ''; return; }
  const winPct = (s) => s.wins / (s.wins + s.losses);
  const sharp = [...active].filter((s) => s.wins + s.losses >= Math.min(20, Math.max(3, counted.length / 5))).sort((a, b) => winPct(b) - winPct(a))[0];
  const streaker = [...active].sort((a, b) => b.streak - a.streak)[0];
  const veteran = [...active].sort((a, b) => (b.wins + b.losses) - (a.wins + a.losses))[0];
  const card = (label, value, note) => `<div class="stat"><div class="label">${label}</div><div class="value">${esc(value)}</div><div class="note">${esc(note)}</div></div>`;
  $('#stats').innerHTML = [
    card(t('Champion'), top.nickname, t('{r} rating', { r: r0(top.rating) })),
    sharp ? card(t('Best win rate'), sharp.nickname, tn(sharp.wins + sharp.losses, '{p}% of {n} games', { p: Math.round(100 * winPct(sharp)) })) : '',
    streaker.streak > 1 ? card(t('On fire'), streaker.nickname, tn(streaker.streak, '{n} wins in a row')) : card(t('Battles fought'), counted.length, t('this season')),
    card(t('Most battles'), veteran.nickname, tn(veteran.wins + veteran.losses, '{n} games')),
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
    const form = s.form.slice(-5).map((f) => `<span class="pip ${f}">${t(f)}</span>`).join('');
    const streak = s.streak >= 3 ? `<span class="streak hot">🔥 ${tn(s.streak, '{n} win streak')}</span>`
      : s.streak <= -3 ? `<span class="streak">${tn(-s.streak, '{n} losses in a row')}</span>` : '';
    const rankCls = s.rank <= 3 ? `r${s.rank}` : '';
    const delay = firstRender ? `style="animation-delay:${Math.min(i * 35, 900)}ms"` : '';
    return `<tr class="row ${rankCls}" data-nick="${esc(s.nickname)}" ${delay} tabindex="0" aria-expanded="false">
      <td class="c-rank"><span class="rank-badge">${s.rank}</span>${move}</td>
      <td class="c-player"><div class="pwrap">${avatar(s.nickname)}<div class="pcell"><a class="pname plink" href="#player=${encodeURIComponent(s.nickname)}">${esc(s.nickname)}</a>${typeIcons(s.nickname)}<span class="ign">${esc(s.player.inGameName)}</span></div></div></td>
      <td class="c-rating"><span class="rating" data-to="${s.rating}">${r0(shown.get(s.nickname) ?? s.start)}</span></td>
      <td class="c-num">${games}</td>
      <td class="c-wl">${s.wins}–${s.losses}</td>
      <td class="c-num">${games ? Math.round((100 * s.wins) / games) + '%' : '–'}</td>
      <td class="c-form">${form || '–'}${streak}</td>
      <td class="c-last ${s.lastChange != null ? cls(s.lastChange) : ''}">${s.lastChange != null ? signed(s.lastChange, 1) : '–'}</td>
    </tr>`;
  }).join('') || `<tr><td colspan="8" class="loading">${t('The table fills up with the first games of the season.')}</td></tr>`;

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
    tr.addEventListener('click', (e) => { if (!e.target.closest('a')) toggle(); });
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
  const links = s.player.profileIds.map((id) => `<a href="https://www.aoe2companion.com/players/${id}" target="_blank" rel="noopener">${id}</a>`).join(', ');
  const d = document.createElement('tr');
  d.className = 'detail';
  d.innerHTML = `<td colspan="8"><div class="detail-grid">
    ${sparkline(s.history, s.start)}
    <ul class="facts">
      <li><span>${t('Season start')}</span><b>${r0(s.start)}</b></li>
      <li><span>${t('Peak')}</span><b>${r0(s.peak)}</b></li>
      <li><span>${t('Best win streak')}</span><b>${s.bestStreak}</b></li>
      <li><span title="${t('Rating used by the Team Splitter')}">Komunjara Elo</span><b>${realOf(s.nickname)}</b></li>
      <li><span>${t('Official 1v1 / Team today')}</span><b>${s.player.rm1v1 ?? '–'} / ${s.player.rmTeam ?? '–'}</b></li>
      <li><span>${t('Last game')}</span><b>${s.lastPlayed ? dateFmt.format(new Date(s.lastPlayed)) : '–'}</b></li>
      <li><span>${t('Profile')}</span><span>${links}</span></li>
    </ul></div>
    <a class="open-profile" href="#player=${encodeURIComponent(s.nickname)}">${t('Open full profile: games, maps, civs, teammates →')}</a></td>`;
  tr.after(d);
}

function sparkline(history, start) {
  const W = 600, H = 120, P = 8;
  if (history.length < 2) return `<p class="sub">${t('No games yet this season.')}</p>`;
  const rs = history.map((h) => h.r);
  const lo = Math.min(...rs, start) - 10, hi = Math.max(...rs, start) + 10;
  const x = (i) => P + (i / (history.length - 1)) * (W - 2 * P);
  const y = (r) => H - P - ((r - lo) / (hi - lo)) * (H - 2 * P);
  const pts = history.map((h, i) => `${x(i).toFixed(1)},${y(h.r).toFixed(1)}`);
  const line = `M${pts.join('L')}`;
  const area = `${line}L${x(history.length - 1)},${H - P}L${x(0)},${H - P}Z`;
  let len = 0;
  for (let i = 1; i < history.length; i++) len += Math.hypot(x(i) - x(i - 1), y(rs[i]) - y(rs[i - 1]));
  const data = esc(JSON.stringify(history.map((h) => [h.t, Math.round(h.r)])));
  return `<div class="spark-wrap" data-pts="${data}" data-lo="${lo}" data-hi="${hi}"><svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${t('Rating over the season')}">
    <defs><linearGradient id="sparkfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF7A1A" stop-opacity=".22"/><stop offset="1" stop-color="#8a1c1c" stop-opacity="0"/></linearGradient></defs>
    <line class="base" x1="${P}" x2="${W - P}" y1="${y(start)}" y2="${y(start)}"/>
    <path class="area" d="${area}"/>
    <path class="line" d="${line}" style="--len:${Math.ceil(len)}"/>
    <text x="${W - P}" y="${Math.max(12, y(start) - 4)}" text-anchor="end">${t('start {r}', { r: r0(start) })}</text>
  </svg><span class="spark-dot" hidden></span><span class="spark-tip" hidden></span></div>`;
}

function renderBattles(list) {
  $('#battles').innerHTML = list.map((g, i) => {
    const side = (team) => {
      const rows = g.rows.filter((r) => r.team === team);
      const won = rows[0].won;
      return `<div class="side ${won ? 'won' : 'lost'}">
        <div class="result">${won ? t('VICTORY') : t('DEFEAT')} · ${r0(g.avg[team])}</div>
        <ul>${rows.map((r) => `<li class="${r.nickname ? '' : 'guest'}"><span class="who">${civIcon(r.civKey, r.civ)}${r.nickname ? `<a class="plink" href="#player=${encodeURIComponent(r.nickname)}">${esc(r.nickname)}</a>` : esc(r.name)} <span class="civ">${esc(r.civ || '')}</span></span>
          <span class="${r.nickname ? cls(r.change) : ''}">${r.nickname ? signed(r.change, 1) : t('guest')}</span></li>`).join('')}</ul></div>`;
    };
    return `<article class="battle" style="animation-delay:${i * 60}ms">
      <header><b>${esc(g.map || t('Unknown map'))}</b><span>${esc(g.name)} · ${dateFmt.format(new Date(g.started))} · <a class="gd" href="#game=${g.id}">${t('Game stats →')}</a></span></header>
      <div class="sides">${side(0)}<span class="vs">vs</span>${side(1)}</div></article>`;
  }).join('') || `<p class="sub">${t('No battles yet.')}</p>`;
}

// ---------- Player types ----------
let ptypes = new Map();
const typeIcons = (nick) => {
  const t = ptypes.get(nick);
  if (!t) return '';
  return `<span class="ptypes">${t.types.map((x) => `<span title="${esc(x.title)}: ${esc(x.line)}">${x.icon}</span>`).join('')}</span>`;
};
const typeCard = (x) => `<div class="ptype"><span class="pt-icon">${x.icon}</span><div><b>${esc(x.title)}</b><i>${esc(x.line)}</i>
  ${x.facts ? `<ul>${x.facts.map((f) => `<li>${esc(f.text)}${f.place ? ` <span class="pt-rank">${tEn('#{place} of {of}', { place: f.place, of: f.of })}</span>` : ''}</li>`).join('')}</ul>` : ''}</div></div>`;

function renderCrew(table) {
  const order = table.map((s) => s.nickname).filter((n) => ptypes.has(n));
  $('#crew-body').innerHTML = order.map((n) => {
    const pt = ptypes.get(n);
    return `<article class="crew-card"><header>${avatar(n)}<a class="plink" href="#player=${encodeURIComponent(n)}">${esc(n)}</a><small>${tnEn(pt.games, '{n} games')}</small></header>
      ${pt.types.map((x) => `<div class="crew-type"><span>${x.icon}</span><div><b>${esc(x.title)}</b><i>${esc(x.line)}</i></div></div>`).join('')}</article>`;
  }).join('');
}

// "How it works" for Komunjara Elo: the explainer picture in a modal (the link still opens it without JS).
{
  const dlg = document.getElementById('how-dialog');
  document.getElementById('how-open')?.addEventListener('click', (e) => { if (dlg?.showModal) { e.preventDefault(); dlg.showModal(); } });
  document.getElementById('how-close')?.addEventListener('click', () => dlg.close());
  dlg?.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });   // click outside the picture
  if (location.hash === '#how' && dlg?.showModal) dlg.showModal();   // shareable link straight to the explanation
}

// 'Season 1' from data/config.json -> 'Sezona 1'.
const seasonName = (name) => String(name).replace(/^Season\b/, t('Season'));
const longDate = (iso) => new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
const seasonHref = (s) => `#${s.name.toLowerCase().replace(/\s+/g, '-')}`;   // "Season 1" -> #season-1
const seasonFromHash = () => seasonsOf(cfg).find((s) => seasonHref(s) === location.hash && Date.parse(s.start) <= Date.now());
// Menu with the seasons played so far, newest first; only once there is more than one.
function seasonMenu() {
  const list = seasonsOf(cfg).filter((s) => Date.parse(s.start) <= Date.now()).reverse();
  if (list.length < 2) return '';
  return `<select class="season-pick" aria-label="${t('Choose a season')}">${list.map((s) => `<option value="${esc(s.name)}"${s === season() ? ' selected' : ''}>${esc(seasonName(s.name))}${isPast(s) ? '' : ` · ${t('now')}`}</option>`).join('')}</select>`;
}
function pickSeason(name) {
  const s = seasonsOf(cfg).find((x) => x.name === name);
  viewed = s && isPast(s) ? s.name : null;
  // On the ranking the season is in the address, so it can be shared; a profile keeps its own address.
  if (!openProfile && !openGame) history.replaceState(null, '', viewed ? seasonHref(s) : location.pathname + location.search);
  render();
}
document.addEventListener('change', (e) => { if (e.target.matches?.('.season-pick')) pickSeason(e.target.value); });
const onlyGames = (idx, counted) => { const ids = new Set(counted.map((g) => String(g.id))); return { ...idx, games: Object.fromEntries(Object.entries(idx.games || {}).filter(([id]) => ids.has(id))) }; };

function renderSeasonLine() {
  const k = season();
  $('#season-title').textContent = seasonName(k.name);
  $('#season-menu').innerHTML = seasonMenu();
  $('#season-line').textContent = t('{from} – {to} · everyone started at {r} · {players}', {
    from: longDate(k.start), to: k.end ? longDate(Date.parse(k.end) - 1000) : t('ongoing'), r: k.startRating,
    players: tn(isPast(k) && home.table.length ? home.table.filter((s) => s.wins + s.losses > 0).length : players.length, '{n} players') });
  $('#real-season').textContent = seasonName(seasonAt(cfg).name);
  $('#real-line').textContent = t('Used by the Team Splitter · every Balkan 4v4 since {date} · starts from the official 1v1 Elo', { date: longDate(cfg.ratingStart) });
}

const realOf = (nick) => {
  const s = ladder.table.find((x) => x.nickname === nick);
  return s ? `${r0(s.rating)} <small>#${ladder.table.indexOf(s) + 1}</small>` : '–';
};

// ---------- Komunjara Elo tab: the rating the Team Splitter uses ----------
function renderReal(table, isActive) {
  const komRating = new Map(current.table.map((s) => [s.nickname, s.rating]));
  const list = showInactive ? table : table.filter(isActive);
  $('#real-body').innerHTML = list.map((s, i) => {
    const n = s.wins + s.losses;
    return `<tr class="row ${i < 3 ? `r${i + 1}` : ''}">
      <td class="c-rank"><span class="rank-badge">${i + 1}</span></td>
      <td class="c-player"><div class="pwrap">${avatar(s.nickname)}<div class="pcell"><a class="pname plink" href="#player=${encodeURIComponent(s.nickname)}">${esc(s.nickname)}</a><span class="ign">${esc(s.player.inGameName)}</span></div></div></td>
      <td class="c-rating"><span class="rating">${r0(s.rating)}</span></td>
      <td class="c-num">${r0(s.start)}</td>
      <td class="c-num">${n}</td>
      <td class="c-wl">${s.wins}–${s.losses}</td>
      <td class="c-num">${n ? Math.round((100 * s.wins) / n) + '%' : '–'}</td>
      <td class="c-num">${komRating.has(s.nickname) ? r0(komRating.get(s.nickname)) : '–'}</td>
    </tr>`;
  }).join('');
}

// ---------- Official 1v1 tab: ranked by current RM 1v1 Elo ----------
function renderOfficial() {
  const ladderRating = new Map(ladder.table.map((s) => [s.nickname, s.rating]));
  const list = [...players].sort((a, b) => (b.rm1v1 ?? -1) - (a.rm1v1 ?? -1) || (b.rm1v1Max ?? -1) - (a.rm1v1Max ?? -1));
  let rank = 0;
  $('#official-body').innerHTML = list.map((p) => {
    const has = p.rm1v1 != null;
    if (has) rank++;
    const rk = has ? rank : '–';
    const peakGap = has && p.rm1v1Max ? p.rm1v1Max - p.rm1v1 : 0;
    return `<tr class="row ${has && rank <= 3 ? `r${rank}` : ''}">
      <td class="c-rank"><span class="rank-badge">${rk}</span></td>
      <td class="c-player"><div class="pwrap">${avatar(p.nickname)}<div class="pcell"><a class="pname plink" href="#player=${encodeURIComponent(p.nickname)}">${esc(p.nickname)}</a><span class="ign">${esc(p.inGameName)}</span></div></div></td>
      <td class="c-rating"><span class="rating">${p.rm1v1 ?? '–'}</span></td>
      <td class="c-rating c-peak">${p.rm1v1Max ?? '–'}${peakGap > 0 ? `<small>${t('−{n} from best', { n: peakGap })}</small>` : has ? `<small>${t('at best')}</small>` : ''}</td>
      <td class="c-num">${p.rm1v1Games ?? '–'}</td>
      <td class="c-num">${ladderRating.has(p.nickname) ? r0(ladderRating.get(p.nickname)) : '–'}</td>
    </tr>`;
  }).join('');
  const upd = (window.__elosUpdated || '');
  $('#official-line').textContent = t('Ranked by current RM 1v1 Elo · highest = best 1v1 Elo ever (all accounts)') + (upd ? t(' · updated {date}', { date: upd }) : '');
}

// ---------- Player profile (#player=<nickname>) ----------
function showProfile(nick, scroll = true) {
  const k = home.table.find((x) => x.nickname === nick);
  if (!k) return false;
  const r = ladder.table.find((x) => x.nickname === nick);
  const s = { ...k, real: r && { rating: r.rating, rank: ladder.table.indexOf(r) + 1 } };
  openProfile = nick;
  document.querySelectorAll('.tab').forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== 'profile'; });
  openGame = null;
  renderProfile($('#profile'), s, home.counted, H());
  $('#profile .prof-title')?.insertAdjacentHTML('beforeend', `<div class="prof-season">${seasonMenu()}</div>`);
  const crna = crnaOf(nick);
  if (crna) $('#profile .prof-title .sub')?.insertAdjacentHTML('beforeend', ` · <a class="cl-badge" href="#crna" title="Deksterova crna lista: do oprosta ${crna.days} d">🏴 ${crna.nqq.toLocaleString('hr', { minimumFractionDigits: 1 })} nqq</a>`);
  loadReplayIndex().then((idx) => { if (openProfile === nick) fillReplayBox(nick, countedReplays(idx)); });
  setTitle(nick);
  if (scroll) scrollToTop();
  return true;
}

const H = () => ({ esc, civIcon, dateFmt, sparkline, signed, cls, r0, avatar, minGames: cfg.awardMinGames });
// Replay stats only of games that count for the ladder (same games as everywhere else).
const countedReplays = (idx) => {
  const ids = new Set(lastCounted.map((g) => String(g.id)));
  return { ...idx, games: Object.fromEntries(Object.entries(idx.games || {}).filter(([id]) => ids.has(id))) };
};

// Replay averages on a profile (filled when data/replays.json has loaded).
function fillReplayBox(nick, idx) {
  const t = tEn, tn = tnEn, num = numEn, int = intEn;   // game terms: English in both languages
  const box = document.getElementById('prof-replay');
  if (!box) return;
  const s = playerReplayStats(nick, idx, byProfileAll);
  if (!s) { box.innerHTML = ''; return; }
  const mm = (ms) => (ms == null ? '–' : `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`);
  const f = (label, v, note = '') => `<div class="rstat"><span>${t(label)}</span><b>${v}</b>${note ? `<small>${note}</small>` : ''}</div>`;
  const n1 = (v) => (v == null ? '–' : num(v, 1));
  const games = (n) => tn(n, '{n} games');
  const pt = playerTypes(idx, byProfileAll, cfg.awardMinGames).get(nick);
  box.innerHTML = `${pt ? `<h2 class="section-title">${t('Player Type')}</h2><div class="ptype-list">${pt.types.map(typeCard).join('')}</div>` : ''}
    <h2 class="section-title">${t('From the Replays')}</h2>
    <div class="rstats">
      ${f('Feudal Age', mm(s.feudal))}${f('Castle Age', mm(s.castle))}${f('Imperial Age', mm(s.imperial))}
      ${f('Dark Age idle TC', mm(s.darkIdle), s.idleGames ? tn(s.idleGames, '{n} games with a starting TC') : t('no games with a starting TC'))}
      ${f('First military unit', mm(s.firstMilitary))}${f('First army at enemy', mm(s.firstAttack))}
      ${f('Double-Bit Axe', mm(s.doubleBit))}${f('Horse Collar', mm(s.horseCollar))}${f('Wheelbarrow', mm(s.wheelbarrow), s.noWheelbarrow ? tn(s.noWheelbarrow, 'skipped in {n} games') : '')}
      ${f('Attacks / game', n1(s.attacks), t('army moves into enemy bases'))}${f('Wall tiles / game', s.walls != null ? Math.round(s.walls) : '–')}
      ${f('Nomad TC', s.nomadGames ? mm(s.tcUsed ?? s.firstTc) : '–', s.nomadGames ? t('{tiles} from an enemy TC · {games}', { tiles: tn(Math.round(s.tcEnemy ?? 0), '{n} tiles'), games: games(s.nomadGames) }) : t('no nomad games'))}
      ${f('Villagers deleted / game', n1(s.deletedVillagers))}
      ${f('Town Centers / game', n1(s.townCenters))}${f('Farms / game', s.farms != null ? Math.round(s.farms) : '–', s.firstFarm != null ? t('first farm at {t}', { t: mm(s.firstFarm) }) : '')}
      ${f('Towers / game', n1(s.towers), s.towerGames ? t('first at {t} · {games}|tower', { t: mm(s.firstTower), games: games(s.towerGames) }) : t('never built one'))}${f('Outposts / game', n1(s.outposts))}${f('Fish traps / game', n1(s.fishTraps))}${f('Fishing ships / game', n1(s.fishingShips), s.fishGames ? games(s.fishGames) : t('never fished'))}
      ${f('Trade units / game', s.tradeUnits != null ? Math.round(s.tradeUnits) : '–', s.tradeGames ? t('first at {t} · {games}|trade', { t: mm(s.firstTrade), games: games(s.tradeGames) }) : t('no trade'))}${f('Rams / game', n1(s.rams))}
      ${f('APM', s.apm != null ? Math.round(s.apm) : '–')}${f('Castles / game', n1(s.castles))}
      ${f('Flares / game', n1(s.flares))}${f('Market trades / game', s.market != null ? num(s.market, 0) : '–')}
      ${f('Sling / game', s.tribute != null ? int(s.tribute) : '–')}
      ${f('Biggest unit spam', s.bestSpam ? `${s.bestSpam.n}` : '–', s.bestSpam ? `<a href="#game=${s.bestSpam.gameId}">${esc(s.bestSpam.unit)}</a>` : '')}
    </div>`;
}

function showGame(id) {
  const game = games.get(id);
  if (!game) return false;
  openGame = id; openProfile = null;
  document.querySelectorAll('.tab').forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== 'game'; });
  setTitle(game.map || t('Game'));
  scrollToTop();
  renderGame($('#game'), game, counts.get(id) || lastCounted.find((g) => g.id === id), byProfileAll, H());
  return true;
}

function route() {
  const gm = location.hash.match(/^#game=(\d+)$/);
  if (gm && showGame(Number(gm[1]))) return;
  const sh = seasonFromHash();
  if (sh && season() !== sh) { viewed = isPast(sh) ? sh.name : null; render(); if (!openProfile && !openGame) showTab('ranking'); scrollToTop(); }
  else if (!location.hash && viewed) {
    // "Back" from a profile or a game stays in the season it was opened from; otherwise the plain address is the current one.
    if (openProfile || openGame) history.replaceState(null, '', seasonHref(season())); else { viewed = null; render(); }
  }
  const p = location.hash.match(/^#player=(.+)$/);
  if (p && showProfile(decodeURIComponent(p[1]))) return;
  if (openProfile || openGame) {
    openProfile = null; openGame = null;
    setTitle(null, t('AoE Balkan Ladder · AoE II Community Rankings'));
    showTab(location.hash.startsWith('#split') ? 'splitter' : ({ '#official': 'official', '#crew': 'crew', '#real': 'real', '#how': 'real', '#crna': 'crna' })[location.hash] || 'ranking');
  }
}

// Hover on a rating chart: show the rating after the nearest game.
document.addEventListener('pointermove', (e) => {
  const wrap = e.target.closest?.('.spark-wrap');
  for (const w of document.querySelectorAll('.spark-wrap')) if (w !== wrap) w.querySelectorAll('.spark-dot, .spark-tip').forEach((x) => { x.hidden = true; });
  if (!wrap) return;
  const pts = JSON.parse(wrap.dataset.pts), lo = Number(wrap.dataset.lo), hi = Number(wrap.dataset.hi);
  const box = wrap.querySelector('svg').getBoundingClientRect();
  const P = 8 / 600 * box.width, PY = 8 / 120 * box.height;
  const f = Math.min(1, Math.max(0, (e.clientX - box.left - P) / (box.width - 2 * P)));
  const i = Math.round(f * (pts.length - 1));
  const [when, r] = pts[i];
  const x = P + (i / (pts.length - 1)) * (box.width - 2 * P);
  const y = box.height - PY - ((r - lo) / (hi - lo)) * (box.height - 2 * PY);
  const dot = wrap.querySelector('.spark-dot'), tip = wrap.querySelector('.spark-tip');
  dot.hidden = tip.hidden = false;
  dot.style.left = `${x}px`; dot.style.top = `${y}px`;
  const diff = i ? r - pts[i - 1][1] : 0;
  tip.innerHTML = `<b>${r}</b>${i ? ` <span class="${cls(diff)}">${signed(diff)}</span>` : ''}<small>${i ? dateFmt.format(new Date(when)) : t('Season start')}${i ? t(' · game {n}', { n: i }) : ''}</small>`;
  tip.style.left = `${Math.min(Math.max(x, 60), box.width - 60)}px`;
  tip.style.top = `${y}px`;
});

// ---------- Tabs ----------
function showTab(name) {
  document.querySelectorAll('.tab').forEach((b) => { b.classList.toggle('active', b.dataset.tab === name); b.setAttribute('aria-selected', b.dataset.tab === name); });
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== name; });
  // On a phone the tab row scrolls sideways: keep the chosen tab in view.
  const tab = document.querySelector(`.tab[data-tab="${name}"]`), row = tab?.parentElement;
  if (row && row.scrollWidth > row.clientWidth) row.scrollBy({ left: tab.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' });
}
for (const btn of document.querySelectorAll('.tab')) {
  btn.addEventListener('click', () => {
    if (btn.dataset.tab === 'splitter' && !location.hash.startsWith('#split')) history.replaceState(null, '', '#split');
    if (btn.dataset.tab === 'ranking') history.replaceState(null, '', viewed ? seasonHref(season()) : location.pathname + location.search);
    if (btn.dataset.tab === 'official') history.replaceState(null, '', '#official');
    if (btn.dataset.tab === 'crew') history.replaceState(null, '', '#crew');
    if (btn.dataset.tab === 'real') history.replaceState(null, '', '#real');
    if (btn.dataset.tab === 'crna') history.replaceState(null, '', '#crna');
    openProfile = null; openGame = null;
    document.querySelectorAll('.tab').forEach((b) => { b.classList.toggle('active', b === btn); b.setAttribute('aria-selected', b === btn); });
    document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== btn.dataset.tab; });
  });
}

// ---------- Embers ----------
function embers() {
  const c = $('#embers');
  if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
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

// ---------- Games in progress ----------
async function checkOngoing() {
  let list;
  try { list = await fetchOngoing(cfg.lobbyMatch); } catch (e) { console.warn(e); return; }
  const byProfile = new Map();
  for (const p of players) for (const id of p.profileIds) byProfile.set(id, p.nickname);
  const rating = new Map(current.table.map((s) => [s.nickname, s.rating]));
  const kom = new Map(ladder.table.map((s) => [s.nickname, s.rating]));
  // Only games that will count: our players in it, and a 4v4 (cfg.teamSize).
  const size = cfg.teamSize ?? 4;
  list = list.filter((m) => (m.players || []).some((p) => byProfile.has(p.profileId))
    && teamsOf(m).length === 2 && teamsOf(m).every((t) => t.length === size));
  $('#ongoing').innerHTML = list.map((m) => {
    const teams = teamsOf(m).map((t) => t.map((p) => {
      const nick = byProfile.get(p.profileId);
      return { nick, name: p.name, civ: p.civName, civKey: p.civ, rating: nick ? rating.get(nick) : null,
        kom: nick ? kom.get(nick) ?? null : null };
    }));
    // Guests count at the average of listed players, as in the ladder.
    const teamAvg = (key) => {
      const known = teams.flat().filter((p) => p[key] != null);
      const stand = known.length ? known.reduce((a, p) => a + p[key], 0) / known.length : 1000;
      return teams.map((t) => t.reduce((a, p) => a + (p[key] ?? stand), 0) / t.length);
    };
    const avg = teamAvg('rating');
    const two = teams.length === 2;
    // Season points at stake come from the season rating; the chance to win from Komunjara Elo, as in the Team Splitter.
    const win = two ? expectedWin(avg[0], avg[1]) : null;
    const komAvg = two ? teamAvg('kom') : null;
    const odds = two ? expectedWin(komAvg[0], komAvg[1]) : null;
    const mins = Math.max(0, Math.round((Date.now() - Date.parse(m.started)) / 60000));
    const side = (team, i) => `<div class="side live-side">
        <div class="result" title="${t('Team average, Komunjara Elo')}">${t('TEAM {n}', { n: i + 1 })}${two ? ` · ${r0(komAvg[i])}` : ''}</div>
        <ul>${team.map((p) => `<li class="${p.nick ? '' : 'guest'}"><span class="who">${civIcon(p.civKey, p.civ)}${esc(p.nick || p.name)} <span class="civ">${esc(p.civ || '')}</span></span><span title="Komunjara Elo">${p.kom != null ? r0(p.kom) : t('guest')}</span></li>`).join('')}</ul>
        ${two ? `<div class="stake" title="${t('Rating points for this team, about the same for each player: Komunjara Elo and the season ranking each use their own ratings')}">${t('Komunjara: win {w} · lose {l}', { w: `<b class="pos">+${(cfg.k * (1 - (i ? 1 - odds : odds))).toFixed(0)}</b>`, l: `<b class="neg">−${(cfg.k * (i ? 1 - odds : odds)).toFixed(0)}</b>` })}<br>${t('Season: win {w} · lose {l}', { w: `<b class="pos">+${(cfg.k * (1 - (i ? 1 - win : win))).toFixed(0)}</b>`, l: `<b class="neg">−${(cfg.k * (i ? 1 - win : win)).toFixed(0)}</b>` })}</div>` : ''}
      </div>`;
    return `<article class="ongoing-card">
      <header><span class="live-badge"><span class="dot"></span>${t('Battle in progress')}</span>
        <span><b>${esc(m.mapName || t('Unknown map'))}</b> · ${esc(m.name)} · ${t('started {n} min ago', { n: mins })}</span></header>
      <div class="sides">${teams.map(side).join('<span class="vs">vs</span>')}</div>
      ${two ? `<div class="odds" title="${t('Chance to win from Komunjara Elo (team averages {a} vs {b}), as in the Team Splitter', { a: r0(komAvg[0]), b: r0(komAvg[1]) })}"><span style="width:${r0(odds * 100)}%">${r0(odds * 100)}%</span><span style="width:${100 - r0(odds * 100)}%">${100 - r0(odds * 100)}%</span></div>` : ''}
    </article>`;
  }).join('');
}

// ---------- Open lobbies (shown only; a lobby counts once its game is finished with a result) ----------
async function checkLobbies() {
  let list;
  try { list = await fetchOpenLobbies(cfg.lobbyMatch); } catch (e) { console.warn(e); return; }
  const byProfile = new Map();
  for (const p of players) for (const id of p.profileIds) byProfile.set(id, p.nickname);
  const rating = new Map(ladder.table.map((s) => [s.nickname, s.rating])); // Komunjara Elo, as in the Team Splitter
  list.sort((a, b) => b.players.length - a.players.length);
  setLobbyShortcuts(list);
  $('#lobbies').innerHTML = list.map((l) => {
    const total = l.totalSlotCount || 8;
    const chips = l.players.map((p) => {
      const nick = byProfile.get(p.profileId);
      return `<span class="lchip ${nick ? '' : 'guest'}">${esc(nick || p.name)}${nick ? ` <b title="Komunjara Elo">${r0(rating.get(nick))}</b>` : ''}</span>`;
    }).join('');
    return `<article class="lobby-card">
      <header><span class="lobby-badge">⚑ ${t('Gathering')}</span>
        <span><b>${esc(l.name)}</b> · ${esc(l.mapName || '')} · ${t('{n}/{total} players', { n: l.players.length, total })}${l.password ? ' · 🔒' : ''}</span>
        <a class="split-link" href="#split=${l.matchId}">⚖ ${t('Split teams')}</a></header>
      <div class="lchips">${chips}</div>
    </article>`;
  }).join('');
}

// ---------- Start ----------
// A season that has just ended: once the Discord bot has announced the winner, the page shows the podium too.
async function checkWinner() {
  const s = seasonsOf(cfg).find((x) => x.end && seasonPhase(Date.parse(x.end), Date.now()) === 'settling');
  if (!s || !cfg.botUrl) return;
  try {
    const r = await fetch(`${cfg.botUrl}/season.json`, { cache: 'no-cache' });
    if (r.ok && (await r.json()).announced.includes(s.name) && declareSeason(Date.parse(s.end))) render();
  } catch (e) { console.warn(e); }
}

async function refresh() {
  checkWinner();
  checkOngoing();
  checkLobbies();
  try {
    const added = await fetchLive();
    if (added) render();
    setLive('on', t('Live · checked {time}', { time: timeFmt.format(new Date()) }));
  } catch (e) {
    console.warn('Live update failed', e);
    setLive('off', t('Live data unavailable · showing saved games'));
  }
}

// On this computer only (localhost): ?season2=2026-12-26 or ?season2=in:20 (seconds) moves the start of the
// newest season, to see the change of seasons before it happens.
function tryOutSeason() {
  const v = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('season2');
  if (!v) return;
  const list = seasonsOf(cfg), at = new Date(v.startsWith('in:') ? Date.now() + 1000 * v.slice(3) : v).toISOString();
  list.at(-1).start = at; list.at(-2).end = at;
}

async function main() {
  embers();
  let pdata;
  [cfg, pdata] = await Promise.all([getJSON('data/config.json'), getJSON('data/players.json')]);
  players = pdata.players;
  window.__elosUpdated = pdata.elosUpdated;
  const snap = await getJSON('data/games.json').catch(() => ({ games: [] }));
  for (const g of snap.games) games.set(g.id, g);
  avatarByNick = new Map(players.filter((p) => p.avatar).map((p) => [p.nickname, p.avatar]));
  for (const p of players) for (const id of p.profileIds) byProfileAll.set(id, p.nickname);
  tryOutSeason();
  if (seasonFromHash() && isPast(seasonFromHash())) viewed = seasonFromHash().name;
  renderSeasonLine();
  if (location.hash.startsWith('#split')) showTab('splitter');
  if (location.hash === '#official') showTab('official');
  if (location.hash === '#crew') showTab('crew');
  if (location.hash === '#real' || location.hash === '#how') showTab('real');
  if (location.hash === '#crna') showTab('crna');
  render();
  // Deksterova crna lista: from the bot; the tab says so when it cannot be loaded.
  const crnaEl = $('#crna'), known = new Set(players.map((p) => p.nickname));
  renderCrna(crnaEl, known);
  if (cfg.crnaListaUrl) loadCrna(cfg.crnaListaUrl).then(() => { renderCrna(crnaEl, known); if (openProfile) showProfile(openProfile, false); })
    .catch((e) => { console.warn(e); crnaEl.innerHTML = '<p class="sub">Crna lista trenutno nije dostupna.</p>'; });
  initSplitter(() => ladder);
  route();
  // "Split teams" links on lobby cards point to #split=<id>.
  addEventListener('hashchange', () => {
    const m = location.hash.match(/^#split=(\d+)/);
    if (m) { showTab('splitter'); openLobby(Number(m[1])); scrollToTop(); }
    route();
  });
  $('#inactive-toggle').addEventListener('change', (e) => { showInactive = e.target.checked; lastRanks = null; render(); });
  await refresh();
  setInterval(refresh, cfg.refreshSeconds * 1000);
}

main().catch((e) => {
  console.error(e);
  $('#ladder-body').innerHTML = `<tr><td colspan="8" class="loading">${t('Could not load the ladder: {msg}', { msg: esc(e.message) })}</td></tr>`;
});

