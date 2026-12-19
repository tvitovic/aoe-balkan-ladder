// Player profile: season games of one player and stats by map, civ, teammate and opponent.
// Uses only counted games (the same ones the ladder uses).
import { t, tn } from './i18n.js?v=20261219233715';

// Pure: collects everything the profile shows for one nickname.
export function playerStats(nick, counted) {
  const games = [];
  const maps = new Map(), civs = new Map(), mates = new Map(), foes = new Map();
  const add = (m, key, won, extra) => {
    if (!key) return;
    const e = m.get(key) || { key, games: 0, wins: 0, change: 0, ...extra };
    e.games++; if (won) e.wins++;
    m.set(key, e);
    return e;
  };
  for (const g of counted) {
    const me = g.rows.find((r) => r.nickname === nick);
    if (!me) continue;
    const team = g.rows.filter((r) => r.team === me.team && r !== me);
    const opp = g.rows.filter((r) => r.team !== me.team);
    games.push({ g, me, team, opp, after: me.before + me.change });
    add(maps, g.map || t('Unknown map'), me.won).change += me.change;
    add(civs, me.civ || t('Unknown'), me.won, { civKey: me.civKey }).change += me.change;
    for (const t of team) if (t.nickname) add(mates, t.nickname, me.won).change += me.change;
    for (const o of opp) if (o.nickname) add(foes, o.nickname, me.won).change += me.change;
  }
  const list = (m) => [...m.values()].sort((a, b) => b.games - a.games || b.wins / b.games - a.wins / a.games);
  return { games: games.reverse(), maps: list(maps), civs: list(civs), mates: list(mates), foes: list(foes) };
}

// Best / worst entry with at least `min` games.
function pick(list, min, better) {
  const ok = list.filter((e) => e.games >= min);
  return ok.length ? ok.reduce((a, b) => (better(b, a) ? b : a)) : null;
}
const rate = (e) => e.wins / e.games;
const sortBy = (list, k) => [...list].sort((a, b) => (k === 'name' ? a.key.localeCompare(b.key)
  : (k === 'rate' ? rate(b) - rate(a) : b[k] - a[k]) || b.change - a.change || b.games - a.games));

export function renderProfile(el, s, counted, h) {
  const { esc, civIcon, dateFmt, sparkline, signed, cls, r0, avatar } = h;
  const st = playerStats(s.nickname, counted);
  const games = s.wins + s.losses;
  const pct = (e) => `${Math.round(100 * rate(e))}%`;
  const bar = (e) => `<span class="wbar"><i style="width:${Math.round(100 * rate(e))}%"></i></span>`;
  const plink = (n) => `<a class="plink" href="#player=${encodeURIComponent(n)}">${esc(n)}</a>`;

  // Best = most rating points won, worst = most points lost.
  const top = (list) => { const e = list.reduce((a, b) => (b.change > (a?.change ?? -Infinity) ? b : a), null); return e && e.change > 0 ? e : null; };
  const low = (list) => { const e = list.reduce((a, b) => (b.change < (a?.change ?? Infinity) ? b : a), null); return e && e.change < 0 ? e : null; };
  const rec = (e) => t('{pts} pts · {w}–{l} in {n}', { pts: signed(e.change, 0), w: e.wins, l: e.games - e.wins, n: e.games });
  const card = (label, value, note, extra = '') => `<div class="stat ${extra}"><div class="label">${label}</div><div class="value">${value}</div><div class="note">${note}</div></div>`;

  const tables = [];
  const table = (title, one, list, nameCell, empty) => {
    const id = tables.push({ list, nameCell }) - 1;
    return `<div class="pbox"><h3>${title}</h3>
      ${list.length ? `<div class="pscroll"><table class="ptable" data-t="${id}"><thead><tr><th data-k="name">${one}</th>
        <th data-k="games">${t('Games')}</th><th data-k="wins">${t('W–L')}</th><th data-k="rate">${t('Win %')}</th><th data-k="change" class="sorted">${t('Pts')} ▾</th></tr></thead>
        <tbody>${rowsHtml(sortBy(list, 'change'), nameCell)}</tbody></table></div>` : `<p class="sub">${empty}</p>`}
    </div>`;
  };
  const rowsHtml = (list, nameCell) => list.map((e) => `<tr><td class="pt-name">${nameCell(e)}</td><td>${e.games}</td><td>${e.wins}–${e.games - e.wins}</td>
    <td class="pt-rate">${bar(e)}${pct(e)}</td><td class="${cls(e.change)}">${signed(e.change, 0)}</td></tr>`).join('');
  const names = (rows, me) => rows.map((r) => `<span class="${r === me ? 'me' : r.nickname ? '' : 'guest'}" title="${esc((r.nickname || r.name) + ' · ' + (r.civ || ''))}">${civIcon(r.civKey, r.civ)}<span class="nm">${r.nickname ? plink(r.nickname) : esc(r.name)}</span></span>`).join('');

  el.innerHTML = `
    <div class="panel-head">
      <div class="prof-title">
        ${avatar(s.nickname, 'big')}
        <span class="rank-badge">${s.rank}</span>
        <div><h2>${esc(s.nickname)}</h2><p class="sub">${esc(s.player.inGameName || '')} · ${t('rank {n}', { n: s.rank })} · ${tn(games, '{n} games this season')}</p></div>
      </div>
      <a class="back" href="#">${t('← Back to rankings')}</a>
    </div>

    <div class="prof-top">
      <div class="prof-rating"><span class="label">${t('Rating')}</span><b>${r0(s.rating)}</b>
        <span class="${cls(s.rating - s.start)}">${t('{d} since season start', { d: signed(s.rating - s.start, 0) })}</span></div>
      <ul class="facts">
        <li><span>${t('Record')}</span><b>${s.wins}–${s.losses}${games ? ` (${Math.round((100 * s.wins) / games)}%)` : ''}</b></li>
        <li><span>${t('Season start / Peak')}</span><b>${r0(s.start)} / ${r0(s.peak)}</b></li>
        <li><span>${t('Best win streak')}</span><b>${s.bestStreak}</b></li>
        ${s.real ? `<li><span title="${t('Rating used by the Team Splitter')}">Komunjara Elo</span><b>${r0(s.real.rating)} <small>#${s.real.rank}</small></b></li>` : ''}
        <li><span>${t('Official 1v1 / Team today')}</span><b>${s.player.rm1v1 ?? '–'} / ${s.player.rmTeam ?? '–'}</b></li>
        <li><span>aoe2companion</span><span>${s.player.profileIds.map((id) => `<a href="https://www.aoe2companion.com/players/${id}" target="_blank" rel="noopener">${id}</a>`).join(', ')}</span></li>
      </ul>
    </div>
    ${sparkline(s.history, s.start)}

    <div class="stats pstats">
      ${[
        ['Best map', top(st.maps), (e) => esc(e.key)],
        ['Best civ', top(st.civs), (e) => `${civIcon(e.civKey, e.key)}${esc(e.key)}`],
        ['Best partner', top(st.mates), (e) => `${avatar(e.key, 'sm')}${plink(e.key)}`],
        ['Favourite victim', top(st.foes), (e) => `${avatar(e.key, 'sm')}${plink(e.key)}`],
        ['Worst map', low(st.maps), (e) => esc(e.key)],
        ['Worst civ', low(st.civs), (e) => `${civIcon(e.civKey, e.key)}${esc(e.key)}`],
        ['Worst partner', low(st.mates), (e) => `${avatar(e.key, 'sm')}${plink(e.key)}`],
        ['Nemesis', low(st.foes), (e) => `${avatar(e.key, 'sm')}${plink(e.key)}`],
      ].map(([label, e, name]) => card(t(label), e ? name(e) : '–', e ? rec(e) : t('none yet'), label.startsWith('Worst') || label === 'Nemesis' ? 'bad' : '')).join('')}
    </div>

    <div class="pgrid">
      ${table(t('Maps'), t('Map'), st.maps, (e) => esc(e.key), t('No games yet.'))}
      ${table(t('Civilizations'), t('Civilization'), st.civs, (e) => `<span class="who">${civIcon(e.civKey, e.key)}${esc(e.key)}</span>`, t('No games yet.'))}
      ${table(t('Teammates'), t('Teammate'), st.mates, (e) => `<span class="who">${avatar(e.key, 'sm')}${plink(e.key)}</span>`, t('No teammates from the ladder yet.'))}
      ${table(t('Opponents'), t('Opponent'), st.foes, (e) => `<span class="who">${avatar(e.key, 'sm')}${plink(e.key)}</span>`, t('No opponents from the ladder yet.'))}
    </div>

    <div id="prof-replay"></div>

    <h2 class="section-title">${t('Game History')}</h2>
    ${st.games.length ? `<div class="hist">${st.games.map(({ g, me, team, opp, after }) => `
      <div class="hrow ${me.won ? 'won' : 'lost'}">
        <span class="pip ${me.won ? 'W' : 'L'}">${t(me.won ? 'W' : 'L')}</span>
        <a class="h-when" href="#game=${g.id}" title="${t('Game stats')}">${dateFmt.format(new Date(g.started))}<small>${esc(g.map || '')}</small></a>
        <span class="h-teams"><span class="h-mates">${names([me, ...team], me)}</span><span class="vs">vs</span><span class="h-foes">${names(opp)}</span></span>
        <span class="h-change ${cls(me.change)}">${signed(me.change, 1)}<small>${r0(after)}</small></span>
      </div>`).join('')}</div>` : `<p class="sub">${t('No games this season yet.')}</p>`}
  `;
  for (const th of el.querySelectorAll('.ptable th[data-k]')) {
    th.addEventListener('click', () => {
      const t = th.closest('table'), { list, nameCell } = tables[t.dataset.t], k = th.dataset.k;
      t.querySelector('tbody').innerHTML = rowsHtml(sortBy(list, k), nameCell);
      t.querySelectorAll('th').forEach((x) => { x.classList.toggle('sorted', x === th); x.textContent = x.textContent.replace(' ▾', '') + (x === th ? ' ▾' : ''); });
    });
  }
}
