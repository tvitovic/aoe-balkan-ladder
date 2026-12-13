// Prints the ladder computed from data/ so results can be compared with the docs.
import { readFileSync } from 'node:fs';
import { computeLadder, komunjaraEloCfg } from '../js/ladder.js';
const load = (f) => JSON.parse(readFileSync(new URL('../data/' + f, import.meta.url), 'utf8'));
const cfg = load('config.json'), players = load('players.json').players, games = load('games.json').games;
const { table, counted } = computeLadder(players, games, komunjaraEloCfg(cfg));
console.log('counted games', counted.length);
for (const s of table) console.log(String(s.rank).padStart(2), s.nickname.padEnd(20), Math.round(s.start), '->', Math.round(s.rating), `${s.wins}-${s.losses}`);
