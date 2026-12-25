// Replay stats: game detail page (#game=<id>), season "Tavern Gossip" awards and profile averages.
// Data comes from tools/replay_stats.py: data/replays.json (short, all games) and data/replays/<id>.json (one game).
import { tEn as t, tnEn as tn, numEn as num, intEn as int } from './i18n.js?v=20261225142443';
import { asset } from './page.js?v=20261225142443';

const mmss = (ms) => (ms == null ? '–' : `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`);
// Economy units, not army: left out of the top unit.
const NOT_ARMY = new Set(['Villager', 'Fishing Ship', 'Trade Cart', 'Trade Cog', 'Transport Ship']);
const armyTop = (units) => Object.entries(units || {}).filter(([u]) => !NOT_ARMY.has(u)).sort((a, b) => b[1] - a[1])[0];
const COLORS = ['#2f6fd6', '#d2322d', '#2e9a3c', '#d9a514', '#1aa7b8', '#8e44ad', '#7a7a7a', '#e2721b'];
const METRICS = [
  ['villagers', t('Villagers'), t('Villagers and fishing ships made (total)')],
  ['military', t('Military'), t('Military units made (total)')],
  ['buildings', t('Buildings'), t('Buildings placed (total)')],
  ['techs', t('Techs'), t('Technologies researched (total)')],
  ['apm', t('APM'), t('Actions per minute in each 5 minutes')],
];

// "Ko je kriv": the joke line of each game (data/roasts.json, made with the match card; kept for good).
let roastsPromise = null;
const loadRoasts = () => (roastsPromise ||= fetch(asset('data/roasts.json')).then((r) => (r.ok ? r.json() : { games: {} })).catch(() => ({ games: {} })));

let indexPromise = null;
export function loadReplayIndex() {
  indexPromise ||= fetch(asset('data/replays.json')).then((r) => (r.ok ? r.json() : { games: {} })).catch(() => ({ games: {} }));
  return indexPromise;
}

// ---------- Season rows per player ----------
function perPlayer(index, byProfile) {
  const m = new Map();
  for (const g of Object.values(index.games || {})) {
    for (const p of g.players) {
      const nick = byProfile.get(p.id);
      if (!nick) continue;
      if (!m.has(nick)) m.set(nick, { nick, games: [], firstResigns: 0, bestSpam: null });
      const e = m.get(nick);
      e.games.push({ ...p, gameId: g.id });
      // Early exit: resigned 2+ minutes before the game ended (not the usual resign at the end).
      if (p.resign != null && g.length - p.resign > 120000) e.firstResigns++;
      if (p.topUnit && p.topUnit[0] && !NOT_ARMY.has(p.topUnit[0]) && (!e.bestSpam || p.topUnit[1] > e.bestSpam.n)) e.bestSpam = { unit: p.topUnit[0], n: p.topUnit[1], gameId: g.id };
    }
  }
  return m;
}
const avg = (xs) => { const v = xs.filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

export function playerReplayStats(nick, index, byProfile) {
  const e = perPlayer(index, byProfile).get(nick);
  if (!e) return null;
  const G = e.games;
  return {
    games: G.length,
    // A Feudal click before 5:00 is a misclick that was cancelled: left out.
    feudal: avg(G.map((g) => (g.feudal >= 300000 ? g.feudal : null))),
    castle: avg(G.map((g) => g.castle)), imperial: avg(G.map((g) => g.imperial)),
    darkIdle: avg(G.map((g) => g.darkIdle)), idleGames: G.filter((g) => g.darkIdle != null).length,
    apm: avg(G.map((g) => g.apm)), firstMilitary: avg(G.map((g) => g.firstMilitary)),
    castles: avg(G.map((g) => g.castles)), flares: avg(G.map((g) => g.flares)),
    market: avg(G.map((g) => (g.sold || 0) + (g.bought || 0))), tribute: avg(G.map((g) => g.tributeSent)),
    wheelbarrow: avg(G.map((g) => g.wheelbarrow)), noWheelbarrow: G.filter((g) => g.wheelbarrow == null).length,
    doubleBit: avg(G.map((g) => g.doubleBit)), horseCollar: avg(G.map((g) => g.horseCollar)),
    walls: avg(G.map((g) => (g.palisade ?? 0) + (g.stone ?? 0))), deletedVillagers: avg(G.map((g) => g.deletedVillagers)),
    attacks: avg(G.map((g) => g.attacks)), firstAttack: avg(G.map((g) => g.firstAttack)), forward: avg(G.map((g) => g.forward)),
    nomadGames: G.filter((g) => g.nomad).length,
    tcEnemy: avg(G.filter((g) => g.nomad).map((g) => g.tcEnemy)), firstTc: avg(G.filter((g) => g.nomad).map((g) => g.firstTc)),
    // TC built = first villager (or Loom) queued in it; games whose replay is gone have only the placing time.
    tcUsedGames: G.filter((g) => g.tcUsed != null).length, tcUsed: avg(G.map((g) => g.tcUsed)),
    townCenters: avg(G.map((g) => g.townCenters)), farms: avg(G.map((g) => g.farms)), firstFarm: avg(G.map((g) => g.firstFarm)),
    fishTraps: avg(G.map((g) => g.fishTraps)), towers: avg(G.map((g) => g.towers)), firstTower: avg(G.map((g) => g.firstTower)), towerGames: G.filter((g) => g.firstTower != null).length,
    outposts: avg(G.map((g) => g.outposts)), rams: avg(G.map((g) => g.rams)),
    tradeUnits: avg(G.map((g) => g.tradeUnits)), firstTrade: avg(G.map((g) => g.firstTrade)), tradeGames: G.filter((g) => g.firstTrade != null).length,
    fishingShips: avg(G.map((g) => g.fishingShips)), fishGames: G.filter((g) => g.fishingShips).length,
    villagers: avg(G.map((g) => g.villagers)), military: avg(G.map((g) => g.military)), techs: avg(G.map((g) => g.techs)),
    forwardCastles: avg(G.map((g) => g.forwardCastles)), uniqueTechs: avg(G.map((g) => g.uniqueTechs)), advTechs: avg(G.map((g) => g.advTechs)),
    spread: avg(G.map((g) => g.spread)), chat: avg(G.map((g) => g.chat)),
    firstVictim: avg(G.map((g) => (g.firstVictim == null ? null : +g.firstVictim))), victimGames: G.filter((g) => g.firstVictim != null).length,
    bestSpam: e.bestSpam, firstResigns: e.firstResigns,
  };
}

// ---------- Player types (Achievements tab) ----------
// Play styles made of several stats, so they are not the same as the single-stat season awards.
// Each part: [stat, +1 = more is the style / -1 = less is the style, label, format].
const n1 = (v) => num(v, 1), n0 = (v) => int(v);
export const TYPES = [
  { key: 'boomer', icon: '🌾', title: t('The Boomer'), line: t('Villagers first, villagers second, army maybe at 30 minutes.'),
    parts: [['villagers', 1, t('villagers / game'), n0], ['townCenters', 1, t('Town Centers / game|fact'), n1], ['farms', 1, t('farms / game'), n0], ['firstMilitary', 1, t('first military unit'), mmss]] },
  { key: 'rusher', icon: '🏇', title: t('The Rusher'), line: t('Has seen your Dark Age. Did not like it.'),
    parts: [['firstMilitary', -1, t('first military unit'), mmss], ['firstAttack', -1, t('first army at an enemy base'), mmss], ['feudal', -1, t('Feudal click'), mmss]] },
  { key: 'turtle', icon: '🐢', title: t('The Turtle'), line: t('Walls, towers, castles. Come and get it (nobody does).'),
    parts: [['walls', 1, t('wall tiles / game'), n0], ['towers', 1, t('towers / game'), n1], ['castles', 1, t('castles / game'), n1], ['attacks', -1, t('army moves into enemy bases / game'), n1]] },
  { key: 'brawler', icon: '🥊', title: t('Frontline Brawler'), line: t('Lives in the enemy base. Pays rent there.'),
    parts: [['attacks', 1, t('army moves into enemy bases / game'), n1], ['forward', 1, t('buildings near enemy bases / game'), n1], ['military', 1, t('military units / game'), n0]] },
  { key: 'tycoon', icon: '💼', title: t('The Tycoon'), line: t('Trade carts on the road, market on speed dial.'),
    parts: [['tradeUnits', 1, t('trade units / game'), n0], ['market', 1, t('market trades / game'), n0], ['firstTrade', -1, t('first trade unit'), mmss]] },
  { key: 'support', icon: '🤝', title: t('The Caretaker'), line: t('Feeds the team, flares the danger, never asks for thanks.'),
    parts: [['tribute', 1, t('sling / game'), n0], ['flares', 1, t('flares / game'), n1]] },
  { key: 'siege', icon: '🔨', title: t('Siege Breaker'), line: t('If it has walls, it will have rams under it.'),
    parts: [['rams', 1, t('rams / game'), n1], ['castles', 1, t('castles / game'), n1], ['forward', 1, t('buildings near enemy bases / game'), n1]] },
  { key: 'nerd', icon: '🧪', title: t('Tech Nerd'), line: t('Unique techs, Hand Cart, university and monastery: researches it all.'),
    parts: [['techs', 1, t('techs / game'), n0], ['uniqueTechs', 1, t('unique techs / game'), n1], ['advTechs', 1, t('Hand Cart, last eco, university & monastery techs / game'), n1]] },
  { key: 'chaos', icon: '🎲', title: t('Chaos Agent'), line: t('Clicks everything, deletes villagers, drops castles in your base.'),
    parts: [['apm', 1, t('APM'), n0], ['deletedVillagers', 1, t('own villagers deleted / game'), n1], ['attacks', 1, t('army moves into enemy bases / game'), n1], ['forwardCastles', 1, t('castles near enemy bases / game'), n1]] },
  { key: 'late', icon: '🐌', title: t('Late Bloomer'), line: t('Slow start, big finish. The TC was resting, not idle.'),
    parts: [['feudal', 1, t('Feudal click'), mmss], ['darkIdle', 1, t('idle TC before Feudal'), mmss], ['castle', 1, t('Castle click'), mmss], ['firstMilitary', 1, t('first military unit'), mmss]] },
  { key: 'ecoonly', icon: '🏡', title: t('All Eco, No War'), line: t('Builds the perfect economy and forgets to use it.'),
    parts: [['villagers', 1, t('villagers / game'), n0], ['military', -1, t('military units / game'), n0], ['attacks', -1, t('army moves into enemy bases / game'), n1]] },
  { key: 'homebody', icon: '🏠', title: t('The Homebody'), line: t('Small, tidy base: everything a few steps from the Town Center.'),
    parts: [['spread', -1, t('tiles: typical building distance from base'), n0], ['townCenters', -1, t('Town Centers / game|fact'), n1]] },
  { key: 'sprawler', icon: '🗺️', title: t('Land Grabber'), line: t('Town Centers all over the map. Base? Which one?'),
    parts: [['spread', 1, t('tiles: typical building distance from base'), n0], ['townCenters', 1, t('Town Centers / game|fact'), n1]] },
];
const ALL_ROUNDER = { key: 'allround', icon: '🎖️', title: t('All-Rounder'), line: t('No weak spot, no obvious habit. Suspicious.') };
const RECRUIT = { key: 'recruit', icon: '🥚', title: t('Fresh Recruit'), line: t('Not enough replays yet to know what this one is.') };

// Each player's types: style score = average of the player's z-scores on its stats, shrunk toward 0
// for players with fewer games (score × games / (games + 25)). A player gets every style that scores
// 0.6 or more (at most 3, strongest first), and at least the best one if it scores 0.3+;
// below that = All-Rounder; < minGames = Fresh Recruit.
export function playerTypes(index, byProfile, minGames = 25) {
  const out = new Map();
  const all = [...perPlayer(index, byProfile).keys()].map((nick) => ({ nick, s: playerReplayStats(nick, index, byProfile) }));
  const rows = all.filter((r) => r.s.games >= minGames);
  const stats = [...new Set(TYPES.flatMap((t) => t.parts.map((p) => p[0])))];
  const z = new Map(rows.map((r) => [r.nick, {}]));
  const rank = new Map(rows.map((r) => [r.nick, {}]));
  for (const k of stats) {
    const vals = rows.map((r) => r.s[k]).filter((v) => v != null);
    const m = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / vals.length) || 1;
    const sorted = [...vals].sort((a, b) => b - a);
    for (const r of rows) {
      const v = r.s[k];
      z.get(r.nick)[k] = v == null ? null : (v - m) / sd;
      rank.get(r.nick)[k] = v == null ? null : { hi: sorted.indexOf(v) + 1, lo: vals.length - sorted.lastIndexOf(v), of: vals.length };
    }
  }
  for (const r of rows) {
    const zz = z.get(r.nick), rk = rank.get(r.nick);
    const scored = TYPES.map((t) => {
      const zs = t.parts.map(([k, sign]) => (zz[k] == null ? null : sign * zz[k])).filter((v) => v != null);
      const score = zs.length ? (zs.reduce((a, b) => a + b, 0) / zs.length) * (r.s.games / (r.s.games + 25)) : -9;
      const facts = t.parts.filter(([k]) => r.s[k] != null).map(([k, sign, label, fmt]) => {
        const x = rk[k]; const place = sign > 0 ? x.hi : x.lo;
        return { text: `${fmt(r.s[k])} ${label}`, place, of: x.of };
      });
      return { ...t, score, facts };
    }).sort((a, b) => b.score - a.score).filter((t, i) => t.score >= 0.6 || (i === 0 && t.score >= 0.3)).slice(0, 3);
    out.set(r.nick, { games: r.s.games, types: scored.length ? scored : [ALL_ROUNDER] });
  }
  for (const r of all) if (!out.has(r.nick)) out.set(r.nick, { games: r.s.games, types: [RECRUIT] });
  return out;
}

// ---------- Season awards ----------
const AWARDS = [
  { icon: '📣', title: t('Flare Spammer'), note: t('most flares per game'), val: (s) => s.flares, fmt: (v) => t('{v} flares/game', { v: num(v, 1) }), high: true },
  { icon: '💰', title: t('Market Tycoon'), note: t('most market buys + sells per game'), val: (s) => s.market, fmt: (v) => tn(Math.round(v), '{n} trades/game'), high: true },
  { icon: '😴', title: t('Sleepy Town Center'), note: t('most idle TC time before Feudal (maps with a starting TC)'), val: (s) => (s.idleGames >= 3 ? s.darkIdle : null), fmt: (v) => t('{t} idle/game', { t: mmss(v) }), high: true },
  { icon: '🪓', title: t('Blunt Axe'), note: t('latest Double-Bit Axe click on average'), val: (s) => s.doubleBit, fmt: (v) => t('at {t}', { t: mmss(v) }), high: true },
  { icon: '🐴', title: t('No Horse Collar'), note: t('latest Horse Collar click on average'), val: (s) => s.horseCollar, fmt: (v) => t('at {t}', { t: mmss(v) }), high: true },
  { icon: '🧱', title: t('Great Wall'), note: t('most wall tiles placed per game'), val: (s) => s.walls, fmt: (v) => tn(Math.round(v), '{n} tiles/game'), high: true },
  { icon: '⚔️', title: t('Warmonger'), note: t('big army and many army moves into enemy bases (both count equally, vs other players)'), combo: ['military', 'attacks'],
    fmt: (v, s) => t('{u} · {a} attacks /game', { u: tn(Math.round(s.military), '{n} units'), a: num(s.attacks, 1) }), high: true },
  { icon: '🏹', title: t('First Strike'), note: t('earliest army (3+ units) at an enemy base on average'), val: (s) => s.firstAttack, fmt: (v) => t('at {t}', { t: mmss(v) }), high: false },
  { icon: '🏗️', title: t('Forward Builder'), note: t('most buildings placed near enemy bases per game'), val: (s) => s.forward, fmt: (v) => t('{v} per game', { v: num(v, 1) }), high: true },
  { icon: '🏕️', title: t('Bold Settler'), note: t('nomad maps: Town Center closest to an enemy TC (3+ nomad games)'), val: (s) => (s.nomadGames >= 3 ? s.tcEnemy : null), fmt: (v) => tn(Math.round(v), '{n} tiles away'), high: false },
  { icon: '🎒', title: t('Homeless'), note: t('nomad maps: last to build a Town Center, on average (3+ nomad games)'), val: (s) => (s.tcUsedGames >= 3 ? s.tcUsed : null), fmt: (v) => t('at {t}', { t: mmss(v) }), high: true },
  { icon: '🏛️', title: t('Expansionist'), note: t('most Town Centers placed per game'), val: (s) => s.townCenters, fmt: (v) => t('{v} TCs/game', { v: num(v, 1) }), high: true },
  { icon: '🚜', title: t('Farmer'), note: t('most farms placed per game (mill reseeds not counted)'), val: (s) => s.farms, fmt: (v) => tn(Math.round(v), '{n} farms/game'), high: true },
  { icon: '🐟', title: t('Fish Farmer'), note: t('most fish traps placed per game'), val: (s) => s.fishTraps || null, fmt: (v) => t('{v} traps/game', { v: num(v, 1) }), high: true },
  { icon: '🗼', title: t('Tower Lover'), note: t('most towers placed per game'), val: (s) => s.towers || null, fmt: (v) => t('{v} towers/game', { v: num(v, 1) }), high: true },
  { icon: '⚡', title: t('Tower Rush'), note: t('earliest first tower on average (games with a tower, 5+)'), val: (s) => (s.towerGames >= 5 ? s.firstTower : null), fmt: (v) => t('at {t}', { t: mmss(v) }), high: false },
  { icon: '🔭', title: t('Lookout'), note: t('most outposts placed per game'), val: (s) => s.outposts || null, fmt: (v) => t('{v} outposts/game', { v: num(v, 1) }), high: true },
  { icon: '🎣', title: t('Old Man and the Sea'), note: t('most fishing ships per game'), val: (s) => s.fishingShips || null, fmt: (v) => t('{v} fishing ships/game', { v: num(v, 1) }), high: true },
  { icon: '🛤️', title: t('Silk Road'), note: t('most trade carts / cogs queued per game'), val: (s) => s.tradeUnits || null, fmt: (v) => t('{v} per game', { v: Math.round(v) }), high: true },
  { icon: '🐏', title: t('Ram Lord'), note: t('most rams queued per game'), val: (s) => s.rams || null, fmt: (v) => t('{v} rams/game', { v: num(v, 1) }), high: true },
  { icon: '💀', title: t('Villager Sacrifice'), note: t('most own villagers deleted per game'), val: (s) => s.deletedVillagers || null, fmt: (v) => t('{v} per game', { v: num(v, 1) }), high: true },
  { icon: '🕊️', title: t('Pacifist'), note: t('latest first military unit on average'), val: (s) => s.firstMilitary, fmt: (v) => t('first unit at {t}', { t: mmss(v) }), high: true },
  { icon: '🏰', title: t('Castle Addict'), note: t('most castles placed per game'), val: (s) => s.castles, fmt: (v) => t('{v} castles/game', { v: num(v, 1) }), high: true },
  { icon: '🎅', title: t('Santa Claus'), note: t('most sling to teammates per game'), val: (s) => s.tribute, fmt: (v) => t('{v} sling/game', { v: int(v) }), high: true },
  { icon: '🖱️', title: t('Fastest Fingers'), note: t('highest actions per minute'), val: (s) => s.apm, fmt: (v) => `${Math.round(v)} APM`, high: true },
  { icon: '⏳', title: t('Feudal? Later.'), note: t('latest Feudal Age click on average'), val: (s) => s.feudal, fmt: (v) => t('at {t}', { t: mmss(v) }), high: true },
  { icon: '💬', title: t('Chatter'), note: t('most chat messages per game (not taunts, numbers or plain gg)'), val: (s) => s.chat || null, fmt: (v) => t('{v} messages/game', { v: num(v, 1) }), high: true },
  { icon: '🩹', title: t('First Victim'), note: t('most often the player whose base the enemy army went to first (10+ games)'), val: (s) => (s.victimGames >= 10 ? s.firstVictim : null), fmt: (v) => t('{v}% of games', { v: Math.round(100 * v) }), high: true },
  { icon: '🏳️', title: t('Early Exit'), note: t('most games resigned 2+ minutes before the end'), val: (s) => s.firstResigns || null, fmt: (v) => tn(v, '{n} times'), high: true },
];

export function renderGossip(el, index, byProfile, h) {
  const { esc, avatar } = h;
  const minGames = h.minGames ?? 25;
  const all = [...perPlayer(index, byProfile).keys()].map((nick) => ({ nick, s: playerReplayStats(nick, index, byProfile) }));
  const rows = all.filter((r) => r.s.games >= minGames);
  const left = all.filter((r) => r.s.games < minGames).sort((a, b) => b.s.games - a.s.games);
  const n = Object.keys(index.games || {}).length;
  if (!n || !rows.length) { el.innerHTML = ''; return; }
  const plink = (x) => `<a class="plink" href="#player=${encodeURIComponent(x)}">${esc(x)}</a>`;
  const spam = rows.filter((r) => r.s.bestSpam).sort((a, b) => b.s.bestSpam.n - a.s.bestSpam.n).slice(0, 3);
  // Combined awards: average z-score of their stats among the listed players (each stat counts the same).
  const zOf = (k) => {
    const vals = rows.map((r) => r.s[k]).filter((v) => v != null);
    const m = vals.reduce((x, y) => x + y, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((x, y) => x + (y - m) ** 2, 0) / vals.length) || 1;
    return (v) => (v == null ? null : (v - m) / sd);
  };
  const cards = AWARDS.map((a) => {
    const zs = a.combo?.map((k) => [k, zOf(k)]);
    const val = zs ? (s) => (zs.some(([k]) => s[k] == null) ? null : zs.reduce((t, [k, z]) => t + z(s[k]), 0) / zs.length) : a.val;
    const top = rows.map((r) => ({ ...r, v: val(r.s) })).filter((r) => r.v != null).sort((x, y) => (a.high ? y.v - x.v : x.v - y.v)).slice(0, 3);
    if (!top.length) return '';
    return `<div class="award"><div class="a-icon">${a.icon}</div><div class="a-body"><div class="a-title">${a.title}</div><div class="a-note">${a.note}</div>
      <ol>${top.map((r, i) => `<li class="${i ? '' : 'first'}">${avatar(r.nick, 'sm')}${plink(r.nick)}<span>${a.fmt(r.v, r.s)}<small class="a-games">${tn(r.s.games, '{n} games')}</small></span></li>`).join('')}</ol></div></div>`;
  });
  cards.push(`<div class="award"><div class="a-icon">🎯</div><div class="a-body"><div class="a-title">${t('One Unit Is Enough')}</div><div class="a-note">${t('most of one unit queued in a single game')}</div>
    <ol>${spam.map((r, i) => `<li class="${i ? '' : 'first'}">${avatar(r.nick, 'sm')}${plink(r.nick)}<span><a href="#game=${r.s.bestSpam.gameId}">${r.s.bestSpam.n} ${esc(r.s.bestSpam.unit)}</a><small class="a-games">${tn(r.s.games, '{n} games')}</small></span></li>`).join('')}</ol></div></div>`);
  el.innerHTML = `<h2 class="section-title">${t('Tavern Gossip')}</h2>
    <div class="awards">${cards.join('')}</div>`;
}

// ---------- One game ----------
// Unit name -> in-game icon (img/aoe/units.json), loaded once.
let unitIconsP = null;
const loadUnitIcons = () => (unitIconsP ??= fetch(asset('img/aoe/units.json')).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));

export async function renderGame(el, game, detail, byProfile, h) {
  const { esc, civIcon, dateFmt, signed, cls, avatar } = h;
  el.innerHTML = `<p class="sub">${t('Loading replay stats…')}</p>`;
  let s = null;
  try { const r = await fetch(asset(`data/replays/${game.id}.json`)); if (r.ok) s = await r.json(); } catch { /* no stats */ }
  const unitIcons = await loadUnitIcons();
  const line = (await loadRoasts()).games?.[game.id];
  const md = (x) => esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const blame = line ? `<div class="blame"><span>😏</span><div><b>Ko je kriv</b><p>${md(line.text)}</p>${line.extra ? `<p class="usput"><em>Usput:</em> ${md(line.extra)}</p>` : ''}</div></div>` : '';
  const nickOf = (id) => byProfile.get(id);
  const change = new Map((detail?.rows || []).map((r) => [r.name, r.change]));
  const civKey = new Map(game.teams.flat().map((p) => [p.id, p.civKey]));
  const who = (p) => { const nick = nickOf(p.id); return `<span class="who">${nick ? avatar(nick, 'sm') : ''}${civIcon(civKey.get(p.id), p.civ)}${nick ? `<a class="plink" href="#player=${encodeURIComponent(nick)}">${esc(nick)}</a>` : `<i>${esc(p.name)}</i>`}</span>`; };
  const winners = game.teams.findIndex((t) => t.some((p) => p.won));

  const head = `<div class="panel-head"><div><h2>${esc(game.map || t('Unknown map'))}</h2>
      <p class="sub">${esc(game.name || '')} · ${new Date(game.started).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${s ? ` · ${t('{t} game time', { t: mmss(s.length) })}` : ''}${game.byHand && !game.finished ? ` · ${t('result entered by hand')}` : ''}</p>
      <p class="sub xcheck">${t('Compare with:')} <a href="https://www.aoe2companion.com/matches/${game.id}" target="_blank" rel="noopener">aoe2companion</a> · <a href="https://www.aoe2insights.com/match/${game.id}/" target="_blank" rel="noopener">aoe2insights</a></p></div>
      <a class="back" href="#" onclick="history.back(); return false;">${t('← Back')}</a></div>`;
  if (!s) {
    el.innerHTML = `${head}<p class="sub">${(game.byHand ? t('No stats for this game yet. They will be added later.') : t('No replay stats for this game (the replay was not available or not read yet).'))}</p>`;
    return;
  }

  // In-game player colours from the lobby (aoe2companion), else the standard colour of that player number.
  const colorOf = new Map(game.teams.flat().map((p) => [p.id, p.color]));
  const P = s.players.map((p) => ({ ...p, nick: nickOf(p.id), color: colorOf.get(p.id) || COLORS[(p.pid - 1) % 8] }));
  const teams = [0, 1].map((t) => P.filter((p) => p.team === t));
  const best = (f, high = true) => { const v = P.filter((p) => f(p) != null); return v.length ? v.reduce((a, b) => ((high ? f(b) > f(a) : f(b) < f(a)) ? b : a)) : null; };
  const nm = (p) => esc(p.nick || p.name);

  const rowsFor = (team) => team.map((p) => {
    const top = armyTop(p.units);
    const ch = p.nick ? change.get(p.name) : null;
    return `<tr><td class="g-player" style="--pc:${p.color}">${who(p)}</td>
      <td>${mmss(p.feudal)}</td><td>${mmss(p.castle)}</td><td>${mmss(p.imperial)}</td>
      <td>${p.darkIdle == null ? '–' : mmss(p.darkIdle)}</td>
      <td>${p.firstMilitary == null ? '–' : `${mmss(p.firstMilitary)}<small>${esc(p.firstMilitaryUnit || '')}</small>`}</td>
      <td>${p.villagers}${p.fishingShips ? `<small>${`🐟 ${tn(p.fishingShips, '{n} fishing ship', '{n} fishing ships')}`}</small>` : ''}</td><td>${p.military}</td>
      <td class="topu">${top ? `<div class="tu">${unitIcons[top[0]] ? `<img src="${asset(`img/aoe/${unitIcons[top[0]]}.png`)}" alt="">` : '<i></i>'}<span><b>${top[1]}</b><small>${esc(top[0])}</small></span></div>` : '–'}</td>
      <td>${p.apm}</td>
      <td class="${ch != null ? cls(ch) : ''}">${ch != null ? signed(ch, 1) : '–'}</td></tr>`;
  }).join('');
  // Second table: army moves, nomad start, walls, teamwork and market (kept apart so neither table needs side scrolling).
  // Maps with a starting TC have no nomad TC: there the column shows when the second TC was placed.
  const nomadMap = P.some((p) => p.nomad);
  const tcCell = (p) => (nomadMap
    ? (p.nomad ? `${mmss(p.tcUsed ?? p.firstTc)}<small>${p.tcUsed != null ? `${t('placed {t}', { t: mmss(p.firstTc) })} · ` : ''}${t('{n} tiles to enemy', { n: p.tcEnemy ?? '–' })}</small>` : '–')
    : p.secondTc != null ? mmss(p.secondTc) : t('never'));
  const market = (p) => (p.sold + p.bought ? `${p.sold + p.bought}<small>${t('{b} bought · {s} sold', { b: p.bought, s: p.sold })}</small>` : '0');
  const rowsAct = (team) => team.map((p) => `<tr><td class="g-player" style="--pc:${p.color}">${who(p)}</td>
      <td>${p.attacks ?? '–'}${p.firstAttack != null ? `<small>${t('first {t}', { t: mmss(p.firstAttack) })}</small>` : ''}</td><td>${tcCell(p)}</td>
      <td>${(p.palisade ?? 0) + (p.stone ?? 0)}</td><td>${p.tributeSent ? int(p.tributeSent) : '0'}</td>
      <td>${p.flares}</td><td>${market(p)}</td></tr>`).join('');
  const result = (i) => (i === winners ? t('VICTORY') : t('DEFEAT'));
  const th = (label, title) => `<th${title ? ` title="${t(title)}"` : ''}>${t(label)}</th>`;
  const table = `<div class="table-wrap"><table class="gtable"><thead><tr>${th('Player')}${th('Feudal')}${th('Castle')}${th('Imperial')}
      ${th('Dark Age idle', 'Town Center idle before the Feudal click (only maps with a starting TC)')}${th('First army')}
      ${th('Villagers', 'Villagers and fishing ships queued')}${th('Military', 'Military units queued')}${th('Top unit')}${th('APM', 'Actions per minute')}${th('Pts', 'Komunjara Elo change from this game')}</tr></thead>
      ${teams.map((tm, i) => `<tbody class="${i === winners ? 'won' : 'lost'}"><tr class="team-row"><td colspan="11">${result(i)}</td></tr>${rowsFor(tm)}</tbody>`).join('')}
    </table></div>`;
  const tableAct = `<h3 class="section-title">${t('Attacks, teamwork &amp; market')}</h3>
    <div class="table-wrap"><table class="gtable g2"><thead><tr>${th('Player')}${th('Attacks', 'Army moves (3+ units) into an enemy base')}${nomadMap ? th('Nomad TC', 'Nomad maps: when the Town Center was built (first villager), when it was placed and how far from the nearest enemy TC') : th('Second TC', 'When the second Town Center was placed')}${th('Walls', 'Wall tiles placed (palisade + stone)')}${th('Sling', 'Resources sent to teammates (sling)')}${th('Flares')}${th('Market ×100', 'Resources bought + sold at the market, in lots of 100 (one click = 100, a Shift-click = 500)')}</tr></thead>
      ${teams.map((tm, i) => `<tbody class="${i === winners ? 'won' : 'lost'}"><tr class="team-row"><td colspan="7">${result(i)}</td></tr>${rowsAct(tm)}</tbody>`).join('')}
    </table></div>`;

  const anyFish = P.some((p) => p.fishingShips), anyTrade = P.some((p) => p.tradeUnits);
  const first = (n, ms) => `${n ?? 0}${ms != null ? `<small>${t('first {t}', { t: mmss(ms) })}</small>` : ''}`;
  const rows2 = (team) => team.map((p) => `<tr><td class="g-player" style="--pc:${p.color}">${who(p)}</td>
      <td>${p.townCenters ?? '–'}</td><td>${first(p.castles, p.firstCastle)}</td><td>${first(p.towers, p.firstTower)}</td><td>${p.outposts ?? '–'}</td>
      <td>${p.siege ?? '–'}</td><td>${first(p.farms, p.firstFarm)}</td>${anyTrade ? `<td>${first(p.tradeUnits, p.firstTrade)}</td>` : ''}${anyFish ? `<td>${p.fishingShips ?? 0}</td>` : ''}<td>${p.fishTraps ?? '–'}</td></tr>`).join('');
  const table2 = s.players[0].outposts === undefined ? '' : `<h3 class="section-title">${t('Economy &amp; buildings')}</h3>
    <div class="table-wrap"><table class="gtable g2"><thead><tr>${th('Player')}${th('TCs', 'Town Centers placed')}${th('Castles', 'Castles, Kreposts and Donjons placed')}${th('Towers')}${th('Outposts')}${th('Siege', 'Siege units queued: rams, mangonels, scorpions, bombard cannons, trebuchets, siege towers…')}${th('Farms')}${anyTrade ? th('Trade', 'Trade carts and cogs queued (economy units, not villagers)') : ''}${anyFish ? th('Fishing ships', 'Fishing ships queued (also counted with the villagers)') : ''}${th('Fish traps')}</tr></thead>
      ${teams.map((tm, i) => `<tbody class="${i === winners ? 'won' : 'lost'}"><tr class="team-row"><td colspan="${7 + anyTrade + anyFish}">${result(i)}</td></tr>${rows2(tm)}</tbody>`).join('')}
    </table></div>`;

  const award = (icon, title, p, text) => (p ? `<div class="gaward"><span>${icon}</span><div><b>${t(title)}</b>${nm(p)} · ${text}</div></div>` : '');
  const tops = (p) => armyTop(p.units) || ['', 0];
  const spam = best((p) => tops(p)[1]);
  // Warmonger: big army and many attacks, each as a z-score among this game's players (needs at least one attack).
  const zIn = (k) => { const v = P.map((p) => p[k] || 0); const m = v.reduce((a, b) => a + b, 0) / v.length; const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) || 1; return (p) => ((p[k] || 0) - m) / sd; };
  const zMil = zIn('military'), zAtt = zIn('attacks');
  const warmonger = best((p) => (p.attacks ? (zMil(p) + zAtt(p)) / 2 : null));
  // Longest on one TC (maps with a starting TC): until the second TC was placed, else until the player
  // resigned or the game ended. No award when nobody placed a second one.
  const usedTc = P.some((p) => p.tcUsed != null);
  const tcBuilt = (p) => (!p.nomad ? null : usedTc ? p.tcUsed : p.firstTc);
  const homeless = best(tcBuilt);
  const oneTc = (p) => (nomadMap || !P.some((x) => x.secondTc != null) ? null : p.secondTc ?? p.resign ?? s.length);
  const oneTcBest = best(oneTc);
  const awards = [
    award('🐎', 'Fastest Feudal', best((p) => p.feudal, false), t('clicked at {t}', { t: mmss(best((p) => p.feudal, false)?.feudal) })),
    award('🏰', 'First Castle', best((p) => p.firstCastle, false), t('placed at {t}|castle', { t: mmss(best((p) => p.firstCastle, false)?.firstCastle) })),
    award('🛡️', 'Biggest Army', best((p) => p.military), tn(best((p) => p.military)?.military, '{n} military units')),
    award('🎯', 'One Unit Is Enough', spam, `${tops(spam)[1]} ${esc(tops(spam)[0])}`),
    award('🎅', 'Santa Claus', best((p) => p.tributeSent || null), t('sling of {n}', { n: (() => { const v = best((p) => p.tributeSent || null)?.tributeSent; return v == null ? v : int(v); })() })),
    award('📣', 'Flare Spammer', best((p) => p.flares || null), tn(best((p) => p.flares || null)?.flares, '{n} flares')),
    award('💰', 'Market Tycoon', best((p) => (p.sold + p.bought) || null), tn((() => { const b = best((p) => (p.sold + p.bought) || null); return b ? b.sold + b.bought : 0; })(), '{n} market trades')),
    award('😴', 'Sleepy TC', best((p) => p.darkIdle || null), t('{t} TC idle before Feudal', { t: mmss(best((p) => p.darkIdle || null)?.darkIdle) })),
    award('🕊️', 'Pacifist', best((p) => p.firstMilitary), t('first military unit at {t}', { t: mmss(best((p) => p.firstMilitary)?.firstMilitary) })),
    award('🪓', 'Blunt Axe', best((p) => p.doubleBit), t('Double-Bit Axe at {t}', { t: mmss(best((p) => p.doubleBit)?.doubleBit) })),
    award('🐴', 'No Horse Collar', best((p) => p.horseCollar), t('Horse Collar at {t}', { t: mmss(best((p) => p.horseCollar)?.horseCollar) })),
    award('🧱', 'Great Wall', best((p) => ((p.palisade ?? 0) + (p.stone ?? 0)) || null), tn((() => { const b = best((p) => ((p.palisade ?? 0) + (p.stone ?? 0)) || null); return b ? b.palisade + b.stone : 0; })(), '{n} wall tiles')),
    award('⚔️', 'Warmonger', warmonger, t('{units} · {attacks}', { units: tn(warmonger?.military, '{n} military units'), attacks: tn(warmonger?.attacks, '{n} attacks') })),
    award('🏹', 'First Strike', best((p) => p.firstAttack, false), t('army at an enemy base at {t}', { t: mmss(best((p) => p.firstAttack, false)?.firstAttack) })),
    award('🏗️', 'Forward Builder', best((p) => p.forward || null), tn(best((p) => p.forward || null)?.forward, '{n} buildings near enemy bases')),
    award('🏕️', 'Bold Settler', best((p) => (p.nomad ? p.tcEnemy : null), false), tn(best((p) => (p.nomad ? p.tcEnemy : null), false)?.tcEnemy, 'TC {n} tiles from an enemy TC')),
    award('🎒', 'Homeless', homeless, t('last to build a Town Center, at {t}', { t: mmss(homeless ? tcBuilt(homeless) : null) })),
    award('🏠', 'Longest 1 TC', oneTcBest, oneTcBest?.secondTc != null ? t('second Town Center at {t}', { t: mmss(oneTcBest.secondTc) }) : t('never placed a second Town Center')),
    award('🏛️', 'Expansionist', best((p) => p.townCenters || null), tn(best((p) => p.townCenters || null)?.townCenters, '{n} Town Centers')),
    award('🚜', 'Farmer', best((p) => p.farms || null), tn(best((p) => p.farms || null)?.farms, '{n} farms')),
    award('🎣', 'Old Man and the Sea', best((p) => p.fishingShips || null), tn(best((p) => p.fishingShips || null)?.fishingShips, '{n} fishing ship', '{n} fishing ships')),
    award('🛤️', 'Silk Road', best((p) => p.tradeUnits || null), tn(best((p) => p.tradeUnits || null)?.tradeUnits, '{n} trade unit', '{n} trade units')),
    award('🐟', 'Fish Farmer', best((p) => p.fishTraps || null), tn(best((p) => p.fishTraps || null)?.fishTraps, '{n} fish traps')),
    award('⚡', 'Tower Rush', best((p) => p.firstTower, false), t('first tower at {t}', { t: mmss(best((p) => p.firstTower, false)?.firstTower) })),
    award('🔭', 'Lookout', best((p) => p.outposts || null), tn(best((p) => p.outposts || null)?.outposts, '{n} outposts')),
    award('🐏', 'Ram Lord', best((p) => p.rams || null), tn(best((p) => p.rams || null)?.rams, '{n} rams')),
    award('💀', 'Villager Sacrifice', best((p) => p.deletedVillagers || null), tn(best((p) => p.deletedVillagers || null)?.deletedVillagers, 'deleted {n} own villagers')),
    award('🖱️', 'Fastest Fingers', best((p) => p.apm), `${best((p) => p.apm)?.apm} APM`),
  ].join('');

  el.innerHTML = `${head}
    ${blame}
    <div class="gawards">${awards}</div>
    <h3 class="g-h">${t('Every 5 minutes')}</h3>
    <div class="metric-tabs">${METRICS.map(([k, label], i) => `<button type="button" class="metric ${i ? '' : 'active'}" data-k="${k}">${label}</button>`).join('')}</div>
    <div class="gchart" id="gchart"></div>
    <div class="glegend">${P.map((p, j) => `<span style="--pc:${p.color}" class="${p.team === winners ? '' : 'dashed'}" data-j="${j}" title="${t('Click to show only this player')}"><i></i>${nm(p)}</span>`).join('')}</div>
    <h3 class="g-h">${t('Players')}</h3>
    ${table}
    ${tableAct}
    ${table2}`;

  let metric = 'villagers', focus = null;
  const draw = () => {
    drawChart(el.querySelector('#gchart'), P, metric, s.bucketMs, winners, METRICS.find((m) => m[0] === metric)[2], nm, focus);
    const kinds = EVENT_KINDS[metric] || [];
    el.querySelectorAll('.glegend span').forEach((x) => x.classList.toggle('faded', focus != null && +x.dataset.j !== focus));
  };
  draw();
  for (const b of el.querySelectorAll('.metric')) {
    b.addEventListener('click', () => { el.querySelectorAll('.metric').forEach((x) => x.classList.toggle('active', x === b)); metric = b.dataset.k; draw(); });
  }
  for (const l of el.querySelectorAll('.glegend span')) {
    l.addEventListener('click', () => { focus = focus === +l.dataset.j ? null : +l.dataset.j; draw(); });
  }
}

// Which replay events are marked on which chart, and their icons.
const EVENT_KINDS = { villagers: ['tc'], buildings: ['b', 'tc'], techs: ['t', 'ut'], military: ['m'] };
const MONK_TECHS = ['Redemption', 'Atonement', 'Fervor', 'Sanctity', 'Illumination', 'Block Printing', 'Faith', 'Heresy', 'Theocracy'];
// In-game icon path for an event (unique techs without their own icon use the generic unique tech icon).
const iconOf = (e) => e[3] || (e[1] === 'ut' ? 'Tech/107' : null);
function eventIcon([, kind, label]) {
  if (kind === 'tc') return '🏠';
  if (kind === 'ut') return '⭐';
  if (kind === 'm') return label.startsWith('First') ? '⚔️' : '🔄';
  if (kind === 'b') return { Castle: '🏰', Krepost: '🏰', Donjon: '🏰', Feitoria: '💰', Wonder: '🗽' }[label] || '🏗️';
  if (label.endsWith('Age')) return { 'Feudal Age': 'II', 'Castle Age': 'III', 'Imperial Age': 'IV' }[label];
  if (label === 'Siege Engineers') return '🔧';
  if (label === 'Wheelbarrow' || label === 'Hand Cart') return '🛒';
  if (MONK_TECHS.includes(label)) return '✝️';
  return '•';
}
// Event names from the replay: unit, tech and building names stay as in the game.
const evLabel = (label) => String(label).replace(/^First unit: /, t('First unit: ')).replace(/^Switch to /, t('Switch to '));
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const KEY_TEXT = {
  villagers: 'Icons: Town Centers placed',
  buildings: 'Icons: castles, Feitorias, Wonders and Town Centers placed',
  techs: 'Icons: ages, unique techs, Siege Engineers, monk techs, Wheelbarrow and Hand Cart',
  military: 'Icons: first military unit, then each new main unit (made 10+ times)',
};
const ICON_NAMES = { '🏠': 'Town Center', '⭐': 'unique tech', '⚔️': 'first military unit', '🔄': 'new main unit (10+ made)', '🏰': 'castle', '💰': 'Feitoria', '🗽': 'Wonder',
  II: 'Feudal', III: 'Castle', IV: 'Imperial', '🔧': 'Siege Engineers', '🛒': 'Wheelbarrow / Hand Cart', '✝️': 'monk tech' };

function drawChart(box, P, k, bucketMs, winners, label, nm, focus = null) {
  const W = 900, H = 280, L = 44, R = 14, T = 14, B = 30;
  const series = P.map((p) => (k === 'apm' ? p.timeline[k] : [0, ...p.timeline[k]]));
  const n = Math.max(...series.map((s) => s.length));
  const xMin = k === 'apm' ? 1 : 0;
  const minuteAt = (i) => (k === 'apm' ? (i + 1) * 5 : i * 5);
  const hi = Math.max(1, ...series.flat()) * 1.05;
  const x = (i) => L + ((minuteAt(i) - minuteAt(0)) / Math.max(1, minuteAt(n - 1) - minuteAt(0))) * (W - L - R);
  const y = (v) => T + (1 - v / hi) * (H - T - B);
  const ticks = 5;
  const grid = Array.from({ length: ticks + 1 }, (_, i) => { const v = (hi / ticks) * i; return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="g-grid"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${Math.round(v)}</text>`; }).join('');
  const xt = Array.from({ length: n }, (_, i) => `<text x="${x(i)}" y="${H - 10}" text-anchor="middle">${minuteAt(i)}'</text>`).join('');
  // Dark edge under each line so bright in-game colours (yellow, cyan) stay visible on parchment.
  const pts = (j) => series[j].map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const shown = (j) => focus == null || focus === j;
  const lines = P.map((p, j) => `<g class="${shown(j) ? '' : 'faded'}"><polyline points="${pts(j)}" class="edge ${p.team === winners ? '' : 'dashed'}"/><polyline points="${pts(j)}" stroke="${p.color}" class="${p.team === winners ? '' : 'dashed'}"/></g>`).join('');
  // Event markers on each player's line, at the event time (value read off the line).
  const kinds = EVENT_KINDS[k] || [];
  const tMax = minuteAt(n - 1) * 60000;
  const at = (j, ms) => {
    const f = ms / bucketMs, a = Math.min(Math.floor(f), series[j].length - 1), b = Math.min(a + 1, series[j].length - 1);
    return series[j][a] + (series[j][b] - series[j][a]) * (f - Math.floor(f));
  };
  const xMs = (ms) => L + (ms / Math.max(1, tMax)) * (W - L - R);
  const S = 18;  // icon size in chart units
  // Same event (same icon and name) by one player within 2 minutes = one icon with a count badge, e.g. 3 TCs at once.
  const groups = P.map((p) => {
    const out = [];
    for (const e of (p.events || []).filter((ev) => kinds.includes(ev[1]) && ev[0] <= tMax)) {
      const last = out.at(-1);
      if (last && last.e[2] === e[2] && iconOf(last.e) === iconOf(e) && e[0] - last.times.at(-1) <= 120000) last.times.push(e[0]);
      else out.push({ e, times: [e[0]] });
    }
    return out;
  });
  box._groups = groups;
  const marks = P.map((p, j) => (!shown(j) ? '' : groups[j].map(({ e, times }, ei) => {
    const cx = xMs(e[0]), cy = y(at(j, e[0]));
    const badge = times.length > 1 ? `<circle cx="${(cx + S / 2).toFixed(1)}" cy="${(cy - S / 2).toFixed(1)}" r="7" class="g-badge"/><text x="${(cx + S / 2).toFixed(1)}" y="${(cy - S / 2 + 3.5).toFixed(1)}" text-anchor="middle" class="g-badge-n">${times.length}</text>` : '';
    const img = iconOf(e) ? `<image href="${asset(`img/aoe/${iconOf(e)}.png`)}" x="${(cx - S / 2).toFixed(1)}" y="${(cy - S / 2).toFixed(1)}" width="${S}" height="${S}"/>`
      : `<text x="${cx.toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="middle">${eventIcon(e)}</text>`;
    return `<g class="g-mark" data-j="${j}" data-e="${ei}"><rect x="${(cx - S / 2 - 1.5).toFixed(1)}" y="${(cy - S / 2 - 1.5).toFixed(1)}" width="${S + 3}" height="${S + 3}" rx="3" fill="${p.color}"/>${img}${badge}</g>`;
  }).join(''))).join('');
  box.innerHTML = `<div class="g-label">${label}</div><svg viewBox="0 0 ${W} ${H}" class="gsvg">${grid}${xt}${lines}${marks}<line class="g-cursor" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/></svg><div class="g-tip" hidden></div>`;
  void xMin;
  const svg = box.querySelector('svg'), tip = box.querySelector('.g-tip'), cur = box.querySelector('.g-cursor');
  svg.addEventListener('pointermove', (e) => {
    const r = svg.getBoundingClientRect();
    const mark = e.target.closest?.('.g-mark');
    if (mark) {
      // Over an icon: show just that event, next to the icon.
      const p = P[+mark.dataset.j], grp = box._groups[+mark.dataset.j][+mark.dataset.e], ev = grp.e;
      const when = grp.times.length > 1 ? t('{k}× at {times}', { k: grp.times.length, times: grp.times.map(mmss).join(', ') }) : mmss(ev[0]);
      const mr = mark.getBoundingClientRect();
      cur.setAttribute('visibility', 'hidden');
      tip.hidden = false;
      tip.classList.add('ev');
      tip.innerHTML = `<div class="g-ev">${iconOf(ev) ? `<img src="${asset(`img/aoe/${iconOf(ev)}.png`)}" alt="">` : `<span>${eventIcon(ev)}</span>`}<div><b>${grp.times.length > 1 ? `${grp.times.length}× ` : ''}${esc(evLabel(ev[2]))}</b><div><i style="background:${p.color}"></i>${nm(p)}</div><div class="g-when">${when}</div></div></div>`;
      const px = mr.left - r.left + mr.width / 2;
      tip.style.left = `${px > r.width / 2 ? px - 250 : px + 16}px`;
      tip.style.top = `${Math.max(0, mr.top - r.top - 10)}px`;
      return;
    }
    tip.classList.remove('ev');
    tip.style.top = '';
    const vx = ((e.clientX - r.left) / r.width) * W;
    let i = 0;
    for (let j = 0; j < n; j++) if (Math.abs(x(j) - vx) < Math.abs(x(i) - vx)) i = j;
    cur.setAttribute('x1', x(i)); cur.setAttribute('x2', x(i)); cur.setAttribute('visibility', 'visible');
    const vals = P.map((p, j) => ({ p, v: series[j][i] ?? series[j].at(-1) })).sort((a, b) => b.v - a.v);
    tip.hidden = false;
    const from = (minuteAt(i) - 5) * 60000, to = minuteAt(i) * 60000;
    const evs = P.flatMap((p, j) => (shown(j) ? (p.events || []).filter((e) => kinds.includes(e[1]) && e[0] > from && e[0] <= to).map((e) => ({ p, e })) : []));
    tip.innerHTML = `<b>${t('{n} min', { n: minuteAt(i) })}</b>${vals.filter(({ p }) => shown(P.indexOf(p))).map(({ p, v }) => `<div><i style="background:${p.color}"></i>${nm(p)}<span>${v}</span></div>`).join('')}
      ${evs.length ? `<div class="g-tip-ev">${evs.sort((a, b) => a.e[0] - b.e[0]).map(({ p, e }) => `<div>${eventIcon(e)} ${mmss(e[0])} ${nm(p)}: ${evLabel(e[2])}</div>`).join('')}</div>` : ''}`;
    const px = (x(i) / W) * r.width;
    tip.style.left = `${px > r.width / 2 ? px - 170 : px + 14}px`;
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; cur.setAttribute('visibility', 'hidden'); });
}
