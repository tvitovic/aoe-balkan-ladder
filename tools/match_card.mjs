// End-of-match card (HTML) for one game, from the site data: teams with colour, civ, Season 1 change,
// age-up times, villagers, army, APM and main units; age timeline; army over time; match awards.
// tools/match_cards.py turns it into data/cards/<id>.webp, which the Discord bot shows with the result.
//   node tools/match_card.mjs <game id> <out.html>
//   node tools/match_card.mjs --roasts      ("Ko je kriv" for all games that have none yet)

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { computeLadder } from '../js/ladder.js';
import { roast, RECENT_MAX } from '../discord-bot/src/roast.js';

const ROOT = new URL('../', import.meta.url);
const ROASTS = new URL('data/roasts.json', ROOT);   // { recent: [{ k, k2, who }], games: { <id>: { text, extra, ... } } }
const J = (f) => JSON.parse(readFileSync(new URL(f, ROOT), 'utf8'));
const MIN = 60000;
const mmss = (ms) => (ms == null ? '–' : `${Math.floor(ms / MIN)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const n = (v) => Math.round(v).toLocaleString('de-DE');
const CDN = 'https://backend.cdn.aoe2companion.com/public/aoe2/de';
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const MONTHS = ['januar', 'februar', 'mart', 'april', 'maj', 'jun', 'jul', 'avgust', 'septembar', 'oktobar', 'novembar', 'decembar'];

// "Ko je kriv" line of a game: made once and kept in data/roasts.json (same line on every re-render),
// with the recently used lines so the next games get different ones.
export function roastFor(id, rep, nickOf, wonOf, winProb) {
  let db = { recent: [], games: {} };
  try { db = JSON.parse(readFileSync(ROASTS, 'utf8')); } catch {}
  if (db.games[id]) return db.games[id];
  const line = roast(rep, { nickOf, wonOf, winProb, recent: db.recent });
  if (!line) return null;
  db.games[id] = { text: line.text, extra: line.extra, k: line.k, k2: line.k2, who: line.who };
  db.recent = [...db.recent, { k: line.k, k2: line.k2, who: line.who }].slice(-RECENT_MAX);
  writeFileSync(ROASTS, `${JSON.stringify(db, null, 1)}\n`);
  return db.games[id];
}

export function cardHtml(id) {
  const cfg = J('data/config.json'), players = J('data/players.json').players, games = J('data/games.json').games;
  const rep = J(`data/replays/${id}.json`), units = J('img/aoe/units.json');
  const g = games.find((x) => x.id === id);
  if (!g) throw new Error(`game ${id} not in games.json`);
  const byProfile = new Map(players.flatMap((p) => p.profileIds.map((pid) => [pid, p.nickname])));
  const komCfg = { ...cfg, seasonStart: cfg.komunjara.seasonStart, flatStart: cfg.komunjara.startRating };
  const det = computeLadder(players, games, komCfg).counted.find((x) => x.id === id);
  const change = new Map((det?.rows || []).filter((r) => r.nickname).map((r) => [r.nickname, r.change]));
  const gp = new Map(g.teams.flat().map((p) => [p.id, p]));

  const P = rep.players.map((p) => {
    const s = gp.get(p.id) || {};
    const nick = byProfile.get(p.id) || p.name;
    return { ...p, won: p.won ?? s.won ?? null, nick, guest: !byProfile.has(p.id), civKey: s.civKey, color: s.color || '#888', change: change.get(nick) };
  });
  const teams = [...new Set(P.map((p) => p.team))].map((t) => P.filter((p) => p.team === t))
    .sort((a, b) => (b.some((p) => p.won) ? 1 : 0) - (a.some((p) => p.won) ? 1 : 0));
  const known = teams.some((t) => t.some((p) => p.won));
  const winProb = det?.rows.find((r) => r.won)?.expected ?? null;
  const line = roastFor(id, rep, (pid) => byProfile.get(pid), (pid) => gp.get(pid)?.won ?? null, winProb);
  const md = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const blame = line ? `<div class="blame"><i>😏</i><div><small>Ko je kriv</small><p>${md(line.text)}</p>${line.extra ? `<p class="usput"><span>Usput:</span> ${md(line.extra)}</p>` : ''}</div></div>` : '';
  const L = rep.length;
  const unitImg = (u) => (units[u] ? new URL(`img/aoe/${units[u]}.png`, ROOT).href : '');
  // Main army: economy units (villagers, fishing ships, trade) are left out.
  const NOT_ARMY = new Set(['Villager', 'Fishing Ship', 'Trade Cart', 'Trade Cog', 'Transport Ship']);
  const top = (p, k = 2) => Object.entries(p.units || {}).filter(([u]) => !NOT_ARMY.has(u)).sort((a, b) => b[1] - a[1]).slice(0, k);
  const real = g.finished ? Math.round((Date.parse(g.finished) - Date.parse(g.started)) / 1000) : null;
  const d = new Date(g.started);
  const date = `${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}.`;
  const mapSlug = `rm_${String(g.map || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`;
  const ch = (v) => (v == null ? '' : `${v > 0 ? '+' : '−'}${Math.abs(Math.round(v))}`);
  const winChange = teams[0].find((p) => p.change != null)?.change;

  const row = (p) => `<tr>
    <td class="who"><div class="wb"><span class="sw" style="background:${esc(p.color)}"></span>${p.civKey ? `<img class="civ" src="${CDN}/civilizations/${esc(p.civKey)}.png" onerror="this.style.visibility='hidden'">` : '<span class="civ"></span>'}<div><b>${esc(p.nick)}</b><small>${esc(p.civ)}${p.guest ? ' · gost' : ''}</small></div></div></td>
    <td class="elo ${p.change > 0 ? 'up' : 'down'}">${ch(p.change)}</td>
    <td>${mmss(p.feudal)}</td><td>${mmss(p.castle)}</td><td>${mmss(p.imperial)}</td>
    <td>${p.villagers ?? '–'}${p.fishingShips ? `<small class="fish">🐟${p.fishingShips}</small>` : ''}</td><td>${p.military ?? '–'}</td><td>${p.apm ?? '–'}</td>
    <td class="units">${top(p).map(([u, k]) => `<span>${unitImg(u) ? `<img src="${unitImg(u)}">` : ''}${k}<i>${esc(u)}</i></span>`).join('')}</td>
  </tr>`;
  const sum = (t, k) => t.reduce((s, p) => s + (p[k] || 0), 0);
  // Trade (carts and cogs): its own line under the team, only when someone traded.
  const trade = (t) => {
    const tr = t.filter((p) => p.tradeUnits);
    return tr.length ? `<div class="trade"><i>🛒</i> Trgovina: ${tr.map((p) => `<b><span style="color:${esc(p.color)}">●</span> ${esc(p.nick)}</b> ${p.tradeUnits}${p.firstTrade != null ? ` <em>od ${mmss(p.firstTrade)}</em>` : ''}`).join(' · ')}</div>` : '';
  };
  const table = teams.map((t, i) => {
    const won = t.some((p) => p.won);
    return `<div class="team ${won ? 'won' : 'lost'}">
    <h3>${known ? (won ? 'Pobjednici' : 'Poraženi') : `Tim ${i + 1}`} <span>vojska ${n(sum(t, 'military'))} · villagera ${n(sum(t, 'villagers'))} · sling ${n(sum(t, 'tributeSent'))}</span></h3>
    <table><thead><tr><th></th><th>Elo</th><th>Feudal</th><th>Castle</th><th>Imp</th><th>Vil</th><th>Voj</th><th>APM</th><th>Glavna vojska</th></tr></thead>
    <tbody>${t.map(row).join('')}</tbody></table>${trade(t)}</div>`;
  }).join('');

  // Age-up timeline
  const W = 560, LW = 120, ordered = teams.flat(), H = ordered.length * 22;
  const x = (ms) => (ms / L) * W;
  const ticks = Array.from({ length: Math.floor(L / (10 * MIN)) + 1 }, (_, i) => i * 10 * MIN);
  const ages = `<svg viewBox="0 0 ${W + LW} ${H + 20}">
    ${ticks.map((t) => `<line x1="${LW + x(t)}" x2="${LW + x(t)}" y1="0" y2="${H}" class="grid"/><text x="${LW + x(t)}" y="${H + 15}" class="tick">${t / MIN}'</text>`).join('')}
    ${ordered.map((p, i) => {
      const y = i * 22 + 4;
      const seg = (a, b, cls) => (a == null ? '' : `<rect x="${LW + x(a)}" y="${y}" width="${Math.max(0, x(b ?? L) - x(a))}" height="14" class="${cls}"/>`);
      const nick = p.nick.length > 15 ? `${p.nick.slice(0, 14)}…` : p.nick;
      return `<text x="0" y="${y + 11}" class="lbl"><tspan fill="${esc(p.color)}">●</tspan> ${esc(nick)}</text>
        ${seg(0, p.feudal ?? L, 'dark')}${seg(p.feudal, p.castle, 'feudal')}${seg(p.castle, p.imperial, 'castle')}${seg(p.imperial, L, 'imp')}`;
    }).join('')}
  </svg>`;

  // Army over time (team totals)
  const series = teams.map((t) => {
    const len = Math.max(...t.map((p) => p.timeline?.military?.length || 0));
    return Array.from({ length: len }, (_, i) => t.reduce((s, p) => s + (p.timeline?.military?.[Math.min(i, (p.timeline.military.length || 1) - 1)] || 0), 0));
  });
  const maxM = Math.max(1, ...series.flat()), AH = 130, CW = 330, steps = Math.max(1, ...series.map((s) => s.length - 1));
  const bucket = rep.bucketMs || 5 * MIN;
  const pts = (s) => s.map((v, i) => `${(i / steps) * CW},${AH - (v / maxM) * AH}`).join(' ');
  const army = `<svg viewBox="-4 -6 ${CW + 8} ${AH + 26}">
    ${series.map((s, i) => `<polygon points="0,${AH} ${pts(s)} ${((s.length - 1) / steps) * CW},${AH}" class="area t${i}"/><polyline points="${pts(s)}" class="ln t${i}"/>`).join('')}
    ${[0, 15, 30, 45, 60, 75, 90].filter((m) => m * MIN <= steps * bucket).map((m) => `<text x="${(m * MIN / (steps * bucket)) * CW}" y="${AH + 16}" class="tick">${m}'</text>`).join('')}
  </svg>`;

  // Awards
  const best = (key, low = false, min = 0) => {
    const has = P.filter((p) => p[key] != null && p[key] >= min && (low || p[key] > 0));
    return has.length ? has.reduce((a, b) => ((low ? b[key] < a[key] : b[key] > a[key]) ? b : a)) : null;
  };
  const award = (icon, name, key, fmt, low, min) => {
    const p = best(key, low, min);
    return p ? `<div class="aw"><i>${icon}</i><div><small>${name}</small><b><span style="color:${esc(p.color)}">●</span> ${esc(p.nick)}</b><em>${fmt(p[key])}</em></div></div>` : '';
  };
  const awards = [
    award('⚡', 'Najbrži Castle', 'castle', mmss, true),
    award('⚔️', 'Najviše vojske', 'military', n),
    award('🗡️', 'Prvi napad', 'firstAttack', mmss, true, 5 * MIN), // before 5 min it is a scout, not an attack
    award('🖱️', 'Najveći APM', 'apm', n),
    award('🎣', 'Najviše ribarskih brodova', 'fishingShips', n),
    award('🏰', 'Najviše castlova', 'castles', n),
    award('🎁', 'Najveći sling', 'tributeSent', n),
  ].filter(Boolean).slice(0, 6).join('');

  return `<!doctype html><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Grenze+Gotisch:wght@700;900&family=Alegreya+Sans:wght@400;500;700&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}html,body{margin:0;background:#0A0D12}body{width:1100px}
.card{padding:26px 30px 22px;color:#E9DFC9;font:15px 'Alegreya Sans',sans-serif;background:radial-gradient(1200px 300px at 0 0,#2a1a10 0,transparent 60%),#0F1218;border-top:4px solid #FF7A1A}
header{display:flex;gap:20px;align-items:center;margin-bottom:18px}
.map{position:relative;overflow:hidden;width:92px;height:92px;flex:none;border-radius:10px;border:1px solid #2c3242;background:#1E2330 center/cover;display:grid;place-items:center;font:900 40px 'Grenze Gotisch',serif;color:#FF7A1A}
.map img{position:absolute;inset:0;width:100%;height:100%}
header h1{margin:0;font:900 42px/1 'Grenze Gotisch',serif;color:#fff;letter-spacing:.01em}header h1 span{color:#FF7A1A}
header p{margin:6px 0 0;color:#A99F8B;font-size:16px}header p b{color:#E9DFC9;font-weight:500}
.res{margin-left:auto;text-align:right;flex:none}.res b{display:block;font:700 30px 'Grenze Gotisch',serif;color:#FF7A1A}.res small{color:#8C8474}
.team{background:#11141B;border:1px solid #232838;border-radius:10px;padding:10px 14px 6px;margin-bottom:12px}
.team.won{border-color:#5a3a16;box-shadow:inset 3px 0 0 #FF7A1A}
.team h3{margin:0 0 4px;font:700 20px 'Grenze Gotisch',serif;color:#fff}.team.lost h3{color:#A99F8B}
.fish{display:block;font-size:11px;color:#7fb8d8;line-height:1}
.trade{margin:2px 0 6px;font-size:14px;color:#C9BFA9}.trade i{font-style:normal;margin-right:4px}.trade em{color:#8C8474;font-style:normal}
.team h3 span{font:400 13px 'Alegreya Sans';color:#8C8474;margin-left:8px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th{font-weight:500;color:#8C8474;font-size:12px;text-transform:uppercase;letter-spacing:.06em;text-align:right;padding:4px 6px}
td{text-align:right;padding:5px 6px;border-top:1px solid #1c2130;font-size:15px}
th:first-child,td.who{text-align:left}td.units,th:last-child{text-align:left;padding-left:16px}
td.who{width:250px}.wb{display:flex;align-items:center;gap:9px}
.sw{width:6px;height:34px;border-radius:3px;flex:none}.civ{width:32px;height:32px;flex:none}
td.who b{display:block;font-size:16px;color:#fff;font-weight:700;max-width:190px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}td.who small{color:#8C8474;font-size:12.5px}
.elo{font-weight:700;width:54px}.elo.up{color:#6fd37a}.elo.down{color:#e06a5a}
.units span{display:inline-flex;align-items:center;gap:4px;margin-right:12px}.units img{width:26px;height:26px;border-radius:4px;border:1px solid #2c3242}.units i{display:none}
.row{display:grid;grid-template-columns:1.75fr 1fr;gap:12px}
.box{background:#11141B;border:1px solid #232838;border-radius:10px;padding:10px 14px}
.box h4{margin:0 0 8px;font:700 17px 'Grenze Gotisch',serif;color:#fff}.box h4 small{font:400 12px 'Alegreya Sans';color:#8C8474;margin-left:6px}
svg{width:100%;display:block}.grid{stroke:#232838}.tick{fill:#8C8474;font-size:10px;text-anchor:middle}.lbl{fill:#E9DFC9;font-size:11.5px}
.dark{fill:#2a2f3c}.feudal{fill:#7a5a2e}.castle{fill:#b5782b}.imp{fill:#FF7A1A}
.legend{display:flex;gap:12px;font-size:12px;color:#A99F8B;margin-top:4px}.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.area.t0{fill:rgba(255,122,26,.18)}.ln.t0{fill:none;stroke:#FF7A1A;stroke-width:2.5}
.area.t1{fill:rgba(120,140,190,.15)}.ln.t1{fill:none;stroke:#8fa3d6;stroke-width:2.5}
.awards{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:12px}
.aw{display:flex;gap:10px;align-items:center;background:#11141B;border:1px solid #232838;border-radius:10px;padding:9px 12px;min-width:0}
.aw i{font-style:normal;font-size:24px;width:40px;height:40px;flex:none;display:grid;place-items:center;background:#1E2330;border-radius:50%}
.aw div{min-width:0}.aw small{display:block;color:#8C8474;font-size:12px;text-transform:uppercase;letter-spacing:.05em}.aw b{color:#fff;font-size:15.5px}.aw em{font-style:normal;color:#FF7A1A;margin-left:6px;font-weight:700}
.blame{display:flex;gap:14px;align-items:flex-start;background:linear-gradient(90deg,#2a1a10,#151821 70%);border:1px solid #5a3a16;border-radius:10px;padding:12px 16px;margin-bottom:12px}
.blame i{font-style:normal;font-size:30px;line-height:1}.blame small{display:block;font:700 15px 'Grenze Gotisch',serif;color:#FF7A1A;letter-spacing:.03em;margin-bottom:2px}
.blame p{margin:0;font-size:18px;line-height:1.35;color:#F3EBDA}.blame p b{color:#fff}.blame p.usput{margin-top:6px;font-size:15px;color:#A99F8B}.blame p.usput b{color:#E9DFC9}.usput span{color:#FF7A1A;font-weight:700}
footer{margin-top:14px;display:flex;justify-content:space-between;color:#8C8474;font-size:12.5px}
</style>
<div class="card" id="card">
<header>
  <div class="map">${esc([...String(g.map || '?')][0])}<img src="${CDN}/maps/${mapSlug}.png" onerror="this.remove()"></div>
  <div><h1>${esc(cap(g.name || 'Balkan'))} <span>·</span> ${esc(String(g.map || '').replace(/\s*\(Custom\)$/i, ''))}</h1>
  <p><b>${teams.map((t) => t.length).join(' v ')}</b> · trajanje u igri <b>${mmss(L)}</b>${real ? ` · stvarno vrijeme <b>${Math.round(real / 60)} min</b>` : ''} · ${date}</p></div>
  <div class="res">${winChange != null ? `<b>±${Math.abs(Math.round(winChange))} Elo</b><small>Season 1 · Komunjara</small>` : `<b>${known ? 'Kraj' : '?'}</b><small>ne broji se za Season 1</small>`}</div>
</header>
${blame}
${table}
<div class="row">
  <div class="box"><h4>Napredak kroz ere <small>vrijeme u igri</small></h4>${ages}
    <div class="legend"><span><i style="background:#2a2f3c"></i>Dark</span><span><i style="background:#7a5a2e"></i>Feudal</span><span><i style="background:#b5782b"></i>Castle</span><span><i style="background:#FF7A1A"></i>Imperial</span></div></div>
  <div class="box"><h4>Vojska kroz meč <small>ukupno po timu</small></h4>${army}
    <div class="legend"><span><i style="background:#FF7A1A"></i>${known ? 'Pobjednici' : 'Tim 1'}</span><span><i style="background:#8fa3d6"></i>${known ? 'Poraženi' : 'Tim 2'}</span></div></div>
</div>
<div class="awards">${awards}</div>
<footer><span>Game ID ${id}</span><span>AoE Balkan Ladder</span></footer>
</div>
<script>addEventListener('load', () => { document.title = 'h=' + Math.ceil(document.getElementById('card').getBoundingClientRect().height); });</script>`;
}

// "Ko je kriv" for every game with replay stats that has none yet (also old games without a card), oldest
// first. The site shows it on the game page. The list of recently used lines is kept as it was, so new
// games still avoid the jokes of the last few cards.
export function fillRoasts() {
  const cfg = J('data/config.json'), players = J('data/players.json').players, games = J('data/games.json').games;
  const byProfile = new Map(players.flatMap((p) => p.profileIds.map((pid) => [pid, p.nickname])));
  const komCfg = { ...cfg, seasonStart: cfg.komunjara.seasonStart, flatStart: cfg.komunjara.startRating };
  const counted = new Map(computeLadder(players, games, komCfg).counted.map((g) => [g.id, g]));
  let db = { recent: [], games: {} };
  try { db = JSON.parse(readFileSync(ROASTS, 'utf8')); } catch {}
  let tail = [...(db.recent || [])], made = 0;
  for (const g of [...games].sort((a, b) => a.started.localeCompare(b.started))) {
    if (db.games[g.id]) continue;
    let rep;
    try { rep = J(`data/replays/${g.id}.json`); } catch { continue; }
    const gp = new Map(g.teams.flat().map((p) => [p.id, p]));
    const winProb = counted.get(g.id)?.rows.find((r) => r.won)?.expected ?? null;
    const opts = { nickOf: (pid) => byProfile.get(pid), wonOf: (pid) => gp.get(pid)?.won ?? null, winProb };
    // the last lines used steer the choice; when they rule out every line, any line will do
    const line = roast(rep, { ...opts, recent: tail }) || roast(rep, { ...opts, recent: [] });
    if (!line) continue;
    db.games[g.id] = { text: line.text, extra: line.extra, k: line.k, k2: line.k2, who: line.who };
    tail = [...tail, { k: line.k, k2: line.k2, who: line.who }].slice(-RECENT_MAX);
    made++;
  }
  if (made) writeFileSync(ROASTS, `${JSON.stringify(db, null, 1)}\n`);   // db.recent stays as it was
  return made;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fileURLToPath(pathToFileURL(process.argv[1]))) {
  if (process.argv[2] === '--roasts') console.log(`ko je kriv: ${fillRoasts()} new`);
  else {
    const [id, out] = process.argv.slice(2);
    writeFileSync(out, cardHtml(Number(id)));
  }
}
