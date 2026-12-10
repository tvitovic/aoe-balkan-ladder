// Player profile: season games of one player and stats by map, civ, teammate and opponent.
// Uses only counted games (the same ones the ladder uses).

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
    add(maps, g.map || 'Unknown map', me.won).change += me.change;
    add(civs, me.civ || 'Unknown', me.won, { civKey: me.civKey }).change += me.change;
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

export function renderProfile(el, s, counted, h) {
  const { esc, civIcon, dateFmt, sparkline, signed, cls, r0 } = h;
  const st = playerStats(s.nickname, counted);
  const games = s.wins + s.losses;
  const pct = (e) => `${Math.round(100 * rate(e))}%`;
  const bar = (e) => `<span class="wbar"><i style="width:${Math.round(100 * rate(e))}%"></i></span>`;
  const plink = (n) => `<a class="plink" href="#player=${encodeURIComponent(n)}">${esc(n)}</a>`;

  const MIN = 3;
  const bestMap = pick(st.maps, MIN, (a, b) => rate(a) > rate(b) || (rate(a) === rate(b) && a.games > b.games));
  const favCiv = st.civs[0];
  const bestCiv = pick(st.civs, MIN, (a, b) => rate(a) > rate(b) || (rate(a) === rate(b) && a.games > b.games));
  const partner = pick(st.mates, MIN, (a, b) => rate(a) > rate(b) || (rate(a) === rate(b) && a.games > b.games));
  const nemesis = pick(st.foes, MIN, (a, b) => rate(a) < rate(b) || (rate(a) === rate(b) && a.games > b.games));
  const card = (label, value, note) => `<div class="stat"><div class="label">${label}</div><div class="value">${value}</div><div class="note">${note}</div></div>`;

  const table = (title, list, nameCell, empty) => `
    <div class="pbox"><h3>${title}</h3>
      ${list.length ? `<table class="ptable"><thead><tr><th></th><th>Games</th><th>W–L</th><th>Win %</th><th>Pts</th></tr></thead><tbody>
      ${list.map((e) => `<tr><td class="pt-name">${nameCell(e)}</td><td>${e.games}</td><td>${e.wins}–${e.games - e.wins}</td>
        <td class="pt-rate">${bar(e)}${pct(e)}</td><td class="${cls(e.change)}">${signed(e.change, 0)}</td></tr>`).join('')}
      </tbody></table>` : `<p class="sub">${empty}</p>`}
    </div>`;

  const names = (rows) => rows.map((r) => `<span class="${r.nickname ? '' : 'guest'}">${civIcon(r.civKey, r.civ)}${r.nickname ? plink(r.nickname) : esc(r.name)}</span>`).join('');

  el.innerHTML = `
    <div class="panel-head">
      <div class="prof-title">
        <span class="rank-badge">${s.rank}</span>
        <div><h2>${esc(s.nickname)}</h2><p class="sub">${esc(s.player.inGameName || '')} · rank ${s.rank} · ${games} games this season</p></div>
      </div>
      <a class="back" href="#">← Back to rankings</a>
    </div>

    <div class="prof-top">
      <div class="prof-rating"><span class="label">Rating</span><b>${r0(s.rating)}</b>
        <span class="${cls(s.rating - s.start)}">${signed(s.rating - s.start, 0)} since season start</span></div>
      <ul class="facts">
        <li><span>Record</span><b>${s.wins}–${s.losses}${games ? ` (${Math.round((100 * s.wins) / games)}%)` : ''}</b></li>
        <li><span>Season start / Peak</span><b>${r0(s.start)} / ${r0(s.peak)}</b></li>
        <li><span>Best win streak</span><b>${s.bestStreak}</b></li>
        <li><span>Official 1v1 / Team today</span><b>${s.player.rm1v1 ?? '–'} / ${s.player.rmTeam ?? '–'}</b></li>
        <li><span>aoe2companion</span><span>${s.player.profileIds.map((id) => `<a href="https://www.aoe2companion.com/players/${id}" target="_blank" rel="noopener">${id}</a>`).join(', ')}</span></li>
      </ul>
    </div>
    ${sparkline(s.history, s.start)}

    <div class="stats">
      ${card('Best map', bestMap ? esc(bestMap.key) : '–', bestMap ? `${pct(bestMap)} of ${bestMap.games} games` : `needs ${MIN}+ games on a map`)}
      ${card('Favourite civ', favCiv ? `${civIcon(favCiv.civKey, favCiv.key)} ${esc(favCiv.key)}` : '–', favCiv ? `${favCiv.games} games${bestCiv && bestCiv !== favCiv ? ` · best: ${esc(bestCiv.key)} ${pct(bestCiv)}` : ` · ${pct(favCiv)} won`}` : '')}
      ${card('Best partner', partner ? plink(partner.key) : '–', partner ? `${pct(partner)} won together in ${partner.games}` : `needs ${MIN}+ games together`)}
      ${card('Nemesis', nemesis ? plink(nemesis.key) : '–', nemesis ? `${pct(nemesis)} won against in ${nemesis.games}` : `needs ${MIN}+ games against`)}
    </div>

    <div class="pgrid">
      ${table('Maps', st.maps, (e) => esc(e.key), 'No games yet.')}
      ${table('Civilizations', st.civs, (e) => `<span class="who">${civIcon(e.civKey, e.key)}${esc(e.key)}</span>`, 'No games yet.')}
      ${table('Teammates', st.mates, (e) => plink(e.key), 'No teammates from the ladder yet.')}
      ${table('Opponents', st.foes, (e) => plink(e.key), 'No opponents from the ladder yet.')}
    </div>

    <h2 class="section-title">Game History</h2>
    ${st.games.length ? `<div class="hist">${st.games.map(({ g, me, team, opp, after }) => `
      <div class="hrow ${me.won ? 'won' : 'lost'}">
        <span class="pip ${me.won ? 'W' : 'L'}">${me.won ? 'W' : 'L'}</span>
        <span class="h-when">${dateFmt.format(new Date(g.started))}<small>${esc(g.map || '')}</small></span>
        <span class="h-civ who">${civIcon(me.civKey, me.civ)}${esc(me.civ || '')}</span>
        <span class="h-teams"><span class="h-mates">${names(team)}</span><span class="vs">vs</span><span class="h-foes">${names(opp)}</span></span>
        <span class="h-change ${cls(me.change)}">${signed(me.change, 1)}<small>${r0(after)}</small></span>
      </div>`).join('')}</div>` : '<p class="sub">No games this season yet.</p>'}
  `;
}
