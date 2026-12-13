// Prints Komunjara Elo from the saved data: start, how settled the official 1v1 Elo is, games, rating.
// Usage: node tools/check_komunjara_elo.mjs
import fs from 'fs';
import { computeLadder, komunjaraEloCfg } from '../js/ladder.js';
const read = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const cfg = read('config.json');
const { table } = computeLadder(read('players.json').players, read('games.json').games, komunjaraEloCfg(cfg));
for (const s of table.filter((s) => s.wins + s.losses)) {
  const p = s.player;
  console.log([s.rank, s.nickname, `${p.rm1v1AllGames ?? '?'}/${p.rm1v1Recent ?? '?'}`, s.settled.toFixed(2),
    Math.round(s.start), s.wins + s.losses, `${Math.round(s.rating)} (${s.rating >= s.start ? '+' : '−'}${Math.abs(Math.round(s.rating - s.start))})`].join('\t'));
}
