// Match analysis from replay stats: short reasons why one team won and the other lost.
// Only what the replay shows (commands, not game state): ages, production, activity, attacks, starting position.

const MIN = 60000;
const mmss = (ms) => `${Math.floor(ms / MIN)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const avg = (xs) => (xs.length ? sum(xs) / xs.length : null);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

// When the player stopped playing: resign, or the end of the last 5-minute block with real activity.
export function activeUntil(p, rep) {
  if (p.resign != null) return p.resign;
  const apm = p.timeline?.apm || [];
  let last = -1;
  apm.forEach((a, i) => { if (a >= 5) last = i; });
  return last < 0 ? 0 : Math.min(rep.length, (last + 1) * rep.bucketMs);
}

// Value of a cumulative timeline series at a time.
const at = (series, ms, bucketMs) => (series?.length ? series[Math.min(series.length - 1, Math.max(0, Math.floor(ms / bucketMs) - 1))] : 0);

export function analyze(rep, nickOf) {
  const len = rep.length;
  const P = rep.players.map((p) => ({ ...p, nick: nickOf(p.id) || p.name, until: activeUntil(p, rep) }));
  const winners = P.filter((p) => p.won);
  const losers = P.filter((p) => p.won === false);
  if (!winners.length || !losers.length || len < 10 * MIN) return null;

  const stayed = P.filter((p) => p.until >= 0.8 * len);
  const avgMil = avg(stayed.map((p) => p.military || 0)) || 0;
  const avgVil = avg(stayed.map((p) => p.villagers || 0)) || 0;
  const castleMed = median(P.filter((p) => p.castle != null).map((p) => p.castle));
  const enemyGap = median(P.filter((p) => p.tcEnemy != null).map((p) => p.tcEnemy));

  // Problems of one player, worst first: [score, text].
  function problems(p) {
    const out = [];
    const early = p.until < 0.6 * len && len >= 15 * MIN;
    if (early) {
      const why = [];
      if (p.nomad && p.tcEnemy != null && enemyGap != null && p.tcEnemy < 0.75 * enemyGap) why.push(`na nomadu je TC postavio samo ${Math.round(p.tcEnemy)} polja od neprijatelja`);
      if (p.darkIdle >= 60e3) why.push(`TC mu je u Dark Age stajao ${mmss(p.darkIdle)}`);
      const mil = at(p.timeline?.military, p.until, rep.bucketMs);
      if (mil <= 5) why.push(mil ? `do tada je imao samo ${mil} vojnih jedinica` : 'do tada nije imao vojsku');
      out.push([10, `**${p.nick}** je ispao rano, oko ${Math.round(p.until / MIN)}. minuta od ${Math.round(len / MIN)}${why.length ? `: ${why.join(', ')}` : ''}`]);
      return out; // the rest follows from leaving early
    }
    if (p.castle == null && len >= 30 * MIN) out.push([7, `**${p.nick}** nikad nije ušao u Castle Age`]);
    else if (p.castle != null && castleMed != null && p.castle >= Math.max(20 * MIN, castleMed + 4 * MIN)) out.push([6, `**${p.nick}** je u Castle ušao tek u ${mmss(p.castle)} (medijan meča ${mmss(castleMed)})`]);
    if ((p.military || 0) === 0) out.push([8, `**${p.nick}** nije napravio nijednu vojnu jedinicu`]);
    else if (avgMil && p.military < 0.35 * avgMil && avgVil && p.villagers < 0.85 * avgVil) out.push([7, `**${p.nick}** je imao malo i ekonomije i vojske (${p.villagers} seljaka, ${p.military} vojnih jedinica; prosjek ${Math.round(avgVil)} / ${Math.round(avgMil)})`]);
    else if (avgMil && p.military < 0.35 * avgMil) out.push([5, `**${p.nick}** je napravio samo ${p.military} vojnih jedinica (prosjek ${Math.round(avgMil)})`]);
    if (p.darkIdle >= 90e3) out.push([3, `**${p.nick}**: TC u Dark Age stajao ${mmss(p.darkIdle)}`]);
    return out;
  }

  // Team against team: [score, text] in favour of the winners.
  const team = (list) => ({
    mil: sum(list.map((p) => p.military || 0)),
    vil: sum(list.map((p) => p.villagers || 0)),
    castle: avg(list.filter((p) => p.castle != null).map((p) => p.castle)),
    attacks: sum(list.map((p) => p.attacks || 0)),
    siege: sum(list.map((p) => p.siege || 0)),
    trade: sum(list.map((p) => p.tradeUnits || 0)),
    castles: sum(list.map((p) => p.castles || 0)),
  });
  const W = team(winners), L = team(losers);
  const edges = [];
  const more = (a, b, k, text) => { if (a >= 10 && a >= k * b) edges.push([Math.min(9, 4 * (a / Math.max(b, 1))), text(Math.round(100 * (a / Math.max(b, 1) - 1)))]); };
  more(W.mil, L.mil, 1.25, (x) => `napravili ${x}% više vojske (${W.mil} : ${L.mil})`);
  more(W.vil, L.vil, 1.15, (x) => `imali ${x}% više seljaka (${W.vil} : ${L.vil})`);
  more(W.attacks, L.attacks, 1.4, () => `više napadali (${W.attacks} : ${L.attacks} pokreta vojske u bazu protivnika)`);
  more(W.siege, L.siege, 1.6, () => `imali više opsadnih jedinica (${W.siege} : ${L.siege})`);
  more(W.trade, L.trade, 1.6, () => `imali jači trade (${W.trade} : ${L.trade} trade jedinica)`);
  if (W.castle != null && L.castle != null && L.castle - W.castle >= 90e3) edges.push([5, `ušli u Castle u prosjeku ${mmss(L.castle - W.castle)} ranije`]);
  more(W.castles, L.castles, 1.5, () => `podigli više castlova (${W.castles} : ${L.castles})`);

  const lose = losers.flatMap(problems).sort((a, b) => b[0] - a[0]).slice(0, 3).map((x) => x[1]);
  const win = edges.sort((a, b) => b[0] - a[0]).slice(0, 3).map((x) => x[1]);
  // Winners who still had a bad game are worth a line too, when there is room.
  const winWeak = winners.flatMap(problems).filter((x) => x[0] >= 8).slice(0, 1).map((x) => `${x[1]}, ali je tim ipak dobio`);
  if (!lose.length && !win.length) return null;
  return { win, lose, note: winWeak };
}
