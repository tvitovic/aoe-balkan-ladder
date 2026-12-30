// Notable achievements of a season (English in both languages, like all awards). Pure and without imports:
// used by the page (js/season.js) and by the winner's card for Discord (tools/season_card.mjs).

const tEn = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
const PAIR_MIN = 12;       // games together / against each other
const RATE_MIN = 15;       // games of one player on one map, or as the underdog
const TOP = 10;            // places in an achievement's list
// Every version of a map counts together (Rage Forest 2026, 2026 Christmas...).
const KINGS = [['🌲', 'Rage Forest', /rage\s*forest/i], ['🦁', 'African Clearing', /african\s*clearing/i], ['⛺', 'Land Nomad', /land\s*nomad/i]];

// Pure: table = listed players, counted = the season's games with points. Returns [{ icon, title, note, list }],
// list = the best places, first one the achievement's holder: [{ who: [nick], text, value, game, raw }] (raw: the numbers in the text).
export function seasonFeats(table, counted) {
  const nicks = new Set(table.map((s) => s.nickname));
  const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/Belgrade' });
  const out = [];
  // Best first by value (equal: as listed); places with nothing to show are left out.
  const add = (icon, title, note, rows) => {
    const list = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value).slice(0, TOP);
    if (list.length) out.push({ icon, title, note, list });
  };
  // Win rates: more games first when equal.
  const rated = (m, min, who, text) => [...m.values()].filter((e) => e.games >= min && e.wins)
    .map((e) => ({ who: who(e), text: text(e), raw: { w: e.wins, n: e.games }, value: e.wins / e.games + e.games / 1e5 }));

  add('🏔️', 'Highest Peak', 'highest rating reached during the season', table.map((s) => ({ who: [s.nickname], value: s.peak,
    text: tEn('reached {r} on {date}', { r: Math.round(s.peak), date: day((s.history.find((h) => h.r === s.peak) || s.history[0]).t) }) })));
  add('🔥', 'Longest Win Streak', 'most wins in a row', table.filter((s) => s.bestStreak > 1).map((s) => ({ who: [s.nickname], value: s.bestStreak, text: `${s.bestStreak} wins in a row`, raw: { n: s.bestStreak } })));
  add('🛡️', 'Iron Man', 'most games played', table.map((s) => ({ who: [s.nickname], value: s.wins + s.losses, text: tEn('played {n} of {all} games', { n: s.wins + s.losses, all: counted.length }), raw: { w: s.wins + s.losses, n: counted.length } })));
  // From a low point to a later high point.
  add('🧗', 'Greatest Comeback', 'biggest climb from a low point to a later high point', table.map((s) => {
    let low = s.history[0].r, from = low, to = low;
    for (const { r } of s.history) { low = Math.min(low, r); if (r - low > to - from) { from = low; to = r; } }
    return { who: [s.nickname], value: to - from, text: tEn('climbed from {a} to {b}', { a: Math.round(from), b: Math.round(to) }), raw: { a: Math.round(from), b: Math.round(to) } };
  }));

  // Records of listed players: with each teammate, against each opponent, on the kings' maps, as the underdog.
  const mates = new Map(), foes = new Map(), under = new Map(), maps = KINGS.map(() => new Map());
  const count = (m, a, b, won) => { const k = `${a}\n${b}`, e = m.get(k) || { a, b, games: 0, wins: 0 }; e.games++; if (won) e.wins++; m.set(k, e); };
  for (const g of counted) {
    const rows = g.rows.filter((r) => nicks.has(r.nickname));
    for (const r of rows) {
      KINGS.forEach(([, , is], i) => { if (is.test(g.map || '')) count(maps[i], r.nickname, '', r.won); });
      if (r.expected < 0.5) count(under, r.nickname, '', r.won);
      for (const o of rows) {
        if (r === o) continue;
        if (r.team !== o.team) count(foes, r.nickname, o.nickname, r.won);
        else if (r.nickname < o.nickname) count(mates, r.nickname, o.nickname, r.won);
      }
    }
  }
  const wn = (e) => ({ w: e.wins, n: e.games });
  add('🤝', 'Unbeatable Duo', `best win rate as teammates, at least ${PAIR_MIN} games together`, rated(mates, PAIR_MIN, (e) => [e.a, e.b], (e) => tEn('won {w} of {n} games together', wn(e))));
  add('👻', 'Worst Nightmare', `best win rate against one opponent, at least ${PAIR_MIN} games`, rated(foes, PAIR_MIN, (e) => [e.a], (e) => tEn('beat {b} in {w} of {n} games', { b: e.b, ...wn(e) })));
  KINGS.forEach(([icon, map], i) => add(icon, `King of ${map}`, `best win rate on ${map}, at least ${RATE_MIN} games`, rated(maps[i], RATE_MIN, (e) => [e.a], (e) => tEn('won {w} of {n} games', wn(e)))));
  add('🗡️', 'Giant Slayer', `best win rate when the other team was the favourite, at least ${RATE_MIN} such games`, rated(under, RATE_MIN, (e) => [e.a], (e) => tEn('won {w} of {n} games as the underdog', wn(e))));

  const winners = (g) => g.rows.filter((r) => r.won);
  const names = (g) => winners(g).map((r) => r.nickname || r.name);
  const chance = (g) => winners(g)[0].expected;
  add('🎲', 'Biggest Upset', 'games won with the smallest chance of winning', counted.filter((g) => chance(g) < 0.5).map((g) => ({ who: names(g), value: 1 - chance(g), game: g.id, text: tEn('won with a {p}% chance on {map}', { p: Math.round(100 * chance(g)), map: g.map }) })));
  const mins = (g) => (g.finished ? (Date.parse(g.finished) - Date.parse(g.started)) / 6e4 : 0);
  add('⏳', 'Longest Battle', 'longest games and who won them', counted.map((g) => ({ who: names(g), value: mins(g), game: g.id, text: tEn('won after {n} minutes on {map}', { n: Math.round(mins(g)), map: g.map }) })));
  return out;
}
