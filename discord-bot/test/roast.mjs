// Prints the "ko je kriv" line for the last N site games with replay stats: node test/roast.mjs [N]
import { readFileSync, existsSync } from 'node:fs';
import { computeLadder } from '../../js/ladder.js';
import { roast, RECENT_MAX } from '../src/roast.js';

const ROOT = new URL('../../', import.meta.url);
const J = (f) => JSON.parse(readFileSync(new URL(f, ROOT), 'utf8'));
const cfg = J('data/config.json'), players = J('data/players.json').players, games = J('data/games.json').games;
const byProfile = new Map(players.flatMap((p) => p.profileIds.map((id) => [id, p.nickname])));
const komCfg = { ...cfg, seasonStart: cfg.komunjara.seasonStart, flatStart: cfg.komunjara.startRating };
const counted = new Map(computeLadder(players, games, komCfg).counted.map((d) => [d.id, d]));
const N = Number(process.argv[2] || 10);
const list = games.filter((g) => existsSync(new URL(`data/replays/${g.id}.json`, ROOT))).slice(-N);
const recent = [];
for (const g of list) {
  const rep = J(`data/replays/${g.id}.json`);
  const d = counted.get(g.id);
  const w = d?.rows.find((r) => r.won);
  const r = roast(rep, { nickOf: (id) => byProfile.get(id), winProb: w ? w.expected : null, wonOf: (id) => g.teams.flat().find((p) => p.id === id)?.won ?? null, recent });
  console.log(`${g.id} ${g.map} (${Math.round(rep.length / 60000)} min)\n  ${r ? `[${r.k}] ${r.text}` : '—'}${r?.extra ? `\n  Usput [${r.k2}]: ${r.extra}` : ''}`);
  if (r) { recent.push({ k: r.k, k2: r.k2, who: r.who }); if (recent.length > RECENT_MAX) recent.shift(); }
}
