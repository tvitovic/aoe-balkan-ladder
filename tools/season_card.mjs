// The winner's card of a season (podium picture as HTML) and the facts for its Discord message.
// tools/season_card.py turns the HTML into data/seasons/<season-1>.png; the bot posts both (discord-bot/src/season.js).
//   node tools/season_card.mjs <season name> <out.html> <out.json>

import { readFileSync, writeFileSync } from 'node:fs';
import { computeLadder, seasonCfg, seasonsOf, listedPlayers } from '../js/ladder.js';
import { seasonFeats } from '../js/feats.js';

const J = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const [name, outHtml, outJson] = process.argv.slice(2);

const cfg = J('data/config.json'), players = J('data/players.json').players, games = J('data/games.json').games;
const list = seasonsOf(cfg), season = list.find((s) => s.name === name);
if (!season?.end) throw new Error(`no season "${name}" with an end in data/config.json`);
const ladder = computeLadder(players, games, seasonCfg(cfg, season));
const table = listedPlayers(cfg, season, ladder, Date.parse(season.end));
const three = table.slice(0, 3);
const count = ladder.table.filter((s) => s.wins + s.losses > 0).length;
const avatars = new Map(players.map((p) => [p.nickname, p.avatar?.replace('_medium.', '_full.')]));

// Games of the last two days whose result is in this card: the bot waits until the last game is among them.
const since = new Date(Date.parse(season.end) - 2 * 864e5).toISOString();
const known = games.filter((g) => g.started >= since && g.started < season.end && g.teams.some((t) => t.some((p) => p.won === true))).map((g) => g.id);

writeFileSync(outJson, `${JSON.stringify({
  look: 3,   // raise when the picture's design changes, so it is made again
  season: season.name, start: season.start, end: season.end, next: list[list.indexOf(season) + 1]?.name ?? null, startRating: list[list.indexOf(season) + 1]?.startRating ?? null,
  games: ladder.counted.length, players: count, known,
  podium: three.map((s) => ({ nick: s.nickname, rating: Math.round(s.rating), wins: s.wins, losses: s.losses })),
  feats: seasonFeats(table, ladder.counted).map((f) => ({ icon: f.icon, title: f.title, who: f.list.filter((r) => r.value === f.list[0].value && !r.game).flatMap((r) => r.who), raw: f.list[0].raw ?? null })).filter((f) => f.raw),
}, null, 1)}\n`);

const date = (iso, y) => new Intl.DateTimeFormat('sr-Latn-ME', { day: 'numeric', month: 'long', ...(y && { year: 'numeric' }), timeZone: 'Europe/Belgrade' }).format(new Date(iso));
const sh = season.name.replace(/^Season\b/, 'Sezona');
const crown = '<svg class="crown" viewBox="0 0 64 44"><path d="M4 12l13 12L32 3l15 21 13-12-6 30H10z" fill="#FF8A2B"/><circle cx="4" cy="10" r="4" fill="#FFB067"/><circle cx="32" cy="4" r="4" fill="#FFB067"/><circle cx="60" cy="10" r="4" fill="#FFB067"/></svg>';
const step = (s, i) => `<div class="step p${i + 1}"><div class="who">${i ? '' : crown}
  <span class="ava"><b>${esc([...s.nickname][0]).toUpperCase()}</b>${avatars.get(s.nickname) ? `<img src="${esc(avatars.get(s.nickname))}" onerror="this.remove()">` : ''}</span>
  <strong>${esc(s.nickname)}</strong><p class="elo">${Math.round(s.rating)}</p><p><i class="w">${s.wins}</i>–<i class="l">${s.losses}</i> · <b>${Math.round((100 * s.wins) / (s.wins + s.losses))}%</b></p></div><div class="block">${i + 1}</div></div>`;

writeFileSync(outHtml, `<!doctype html><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Grenze+Gotisch:wght@700;900&family=Alegreya:wght@400;700&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}html,body{margin:0;background:#0A0D12}
.card{position:relative;width:1200px;height:800px;overflow:hidden;display:flex;flex-direction:column;align-items:center;color:#E9DFC9;font:26px Alegreya,serif;
  background:radial-gradient(620px 480px at 50% 46%,rgba(255,122,26,.24),transparent 70%),#11141B;border-top:6px solid #FF7A1A}
header{padding-top:28px;text-align:center}h1{margin:0;font:900 62px/1 'Grenze Gotisch',serif;color:#fff}header p{margin:8px 0 0;color:#A99F8B}
.podium{margin-top:auto;display:grid;grid-template-columns:repeat(3,310px);gap:14px;align-items:end}
.p1{order:2;--m:#FF8A2B}.p2{order:1;--m:#C3CAD3}.p3{order:3;--m:#C98149}
.who{display:flex;flex-direction:column;align-items:center;padding-bottom:16px;text-align:center}
.crown{width:78px;margin-bottom:8px}
.ava{position:relative;width:116px;height:116px;border-radius:50%;overflow:hidden;background:#1E2330;box-shadow:0 0 0 5px var(--m);display:grid;place-items:center;font:900 54px 'Grenze Gotisch',serif}
.ava img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.p1 .ava{width:168px;height:168px}
.who strong{margin-top:14px;font:700 40px/1.05 'Grenze Gotisch',serif;color:#E9DFC9;max-width:310px;overflow-wrap:anywhere}.p1 strong{font-size:56px;color:#fff}
.who p{margin:4px 0 0;color:#A99F8B}.who p b{color:#E9DFC9}.p1 .who p{font-size:30px}
.who p.elo{margin-top:2px;font:700 40px/1.1 'Grenze Gotisch',serif;color:var(--m)}.p1 .who p.elo{font-size:54px}.who i{font-style:normal;font-weight:700}.w{color:#4ade80}.l{color:#f87171}
.block{border-top:6px solid var(--m);border-radius:8px 8px 0 0;background:linear-gradient(180deg,#2b2e35,#171a21);text-align:center;font:700 64px/1 'Grenze Gotisch',serif;color:var(--m);padding-top:14px}
.p1 .block{height:170px}.p2 .block{height:122px}.p3 .block{height:88px}
</style>
<div class="card"><header><h1>${esc(sh)}: pobednik</h1><p>${date(season.start)} – ${date(Date.parse(season.end) - 1000, true)} · ${ladder.counted.length} mečeva · ${count} igrača</p></header>
<div class="podium">${three.map(step).join('')}</div></div>`);
