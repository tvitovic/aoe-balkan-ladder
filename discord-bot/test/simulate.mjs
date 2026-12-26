// Local run without Discord or Cloudflare: fake KV, Discord calls are recorded instead of sent.
// Uses the real lobby feed and the live site data. Prints the messages the bot would post.
import { existsSync } from 'node:fs';
import worker, { tick, ratings, applyMatch, save } from '../src/index.js';

const kv = new Map();
const STATE = {
  async get(k, type) { const v = kv.get(k); return v == null ? null : type === 'json' ? JSON.parse(v) : v; },
  async put(k, v) { kv.set(k, v); },
};
const sent = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  if (String(url).startsWith('https://discord.com/')) {
    sent.push({ method: opts.method, path: String(url).replace('https://discord.com/api/v10', ''), body: opts.body && JSON.parse(opts.body) });
    return new Response(JSON.stringify({ id: `msg${sent.length}` }), { status: 200 });
  }
  // Match cards: CARD=1 pretends the site already has the card for every game.
  if (String(url).includes('/data/cards/') && process.env.CARD) return new Response(null, { status: String(url).endsWith('.webp') ? 200 : 404 });
  return realFetch(url, opts);
};

const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const pub = Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey)).toString('hex');
const env = { SITE: 'https://tvitovic.github.io/aoe-balkan-ladder', CHANNEL_ID: 'c1', LOBBY_PING_ROLE: 'r42', BOT_URL: 'https://bot.test', DISCORD_APP_ID: 'app', DISCORD_PUBLIC_KEY: pub, DISCORD_TOKEN: 'x', STATE, WATCH_MS: Number(process.env.WATCH_MS || 0) };
const ctx = { waitUntil: (p) => p };

async function interact(body, badSig = false) {
  const time = String(Math.floor(Date.now() / 1000));
  const raw = JSON.stringify(body);
  const sig = Buffer.from(await crypto.subtle.sign('Ed25519', keys.privateKey, new TextEncoder().encode(time + raw + (badSig ? 'x' : '')))).toString('hex');
  const res = await worker.fetch(new Request('https://bot/', { method: 'POST', body: raw, headers: { 'X-Signature-Ed25519': sig, 'X-Signature-Timestamp': time } }), env, ctx);
  return { status: res.status, body: res.status === 200 ? await res.json() : await res.text() };
}

const show = (title, msg) => {
  console.log(`\n===== ${title} =====`);
  for (const e of msg.embeds || []) {
    console.log(`# ${e.title}\n${e.description || ''}`);
    for (const f of e.fields || []) console.log(`-- ${f.name}\n${f.value}`);
    if (e.image) console.log(`[image] ${e.image.url}`);
    console.log(`(${e.footer?.text || ''})`);
  }
  for (const row of msg.components || []) console.log('[buttons]', row.components.map((c) => c.label + (c.url ? ` → ${c.url}` : ` (${c.custom_id})`)).join(' | '));
};

// 1. Signature check and ping
console.log('bad signature →', (await interact({ type: 1 }, true)).status);
console.log('ping →', JSON.stringify((await interact({ type: 1 })).body));

// 2. One cron tick against the real lobby feed
await tick(env);
console.log(`\ncron tick: ${sent.length} message(s) posted for open Balkan lobbies right now`);
for (const s of sent) show(`${s.method} ${s.path}`, s.body);

// 3. A made-up open lobby with the 8 players of the last site game, then the split button
const R = await ratings(env);
const games = (await (await realFetch(`${env.SITE}/data/games.json`)).json()).games;
const g = games.filter((x) => x.teams.flat().length === 8).at(-1);
const players = g.teams.flat().map((p) => ({ profileId: p.id, name: p.name, nick: R.byProfile[p.id] || null }));
await save(env, { id: 1, name: g.name, map: g.map, total: 8, phase: 'lobby', players, channelId: 'c1', messageId: 'm1' });
const RealWS = globalThis.WebSocket;
const events = [{ type: 'lobbyAdded', data: { matchId: 1, name: 'balkan', mapName: g.map, totalSlotCount: 8 } }, ...players.map((p, slot) => ({ type: 'slotAdded', data: { matchId: 1, slot, profileId: p.profileId, name: p.name } }))];
globalThis.WebSocket = class { constructor() { setTimeout(() => this.onmessage({ data: JSON.stringify(events) })); } close() {} };
await interact({ type: 3, data: { custom_id: 'split:1' }, guild_id: 'g', channel_id: 'c1', token: 't' });
for (let i = 0; i < 40 && !sent.some((x) => x.path.endsWith('@original')); i++) await new Promise((ok) => setTimeout(ok, 500)); // the button works in the background (waitUntil)
globalThis.WebSocket = RealWS;
show('lobby after pressing "Split teams"', sent.at(-1).body);

// 4. Same lobby: game finished with the real result of that game
const st = JSON.parse(kv.get('lobby:1'));
const match = { matchId: g.id, name: g.name, mapName: g.map, started: g.started, finished: g.finished,
  teams: g.teams.map((t) => ({ players: t.map((p) => ({ profileId: p.id, name: p.name, civName: p.civ, civ: p.civKey, won: p.won })) })) };
st.id = g.id;
await applyMatch(env, R, st, { ...match, finished: null, teams: match.teams.map((t) => ({ players: t.players.map((p) => ({ ...p, won: null })) })) });
show('game running', sent.at(-1).body);
await applyMatch(env, R, st, match);
show('game finished', sent.at(-1).body);

// 5. Next tick after the game: stats and analysis added to the same message
await STATE.put('active', JSON.stringify([g.id]));
await tick(env);
show('same message with stats', sent.at(-1).body);
console.log(sent.at(-1).method, sent.at(-1).path, '· following after stats:', kv.get('active'));

// 6. /lobby with the id of a finished game: its result is posted, the next tick adds stats and the card
kv.clear(); sent.length = 0;
const done = games.filter((x) => x.finished && x.teams.flat().some((p) => p.won) && existsSync(new URL(`../../data/replays/${x.id}.json`, import.meta.url))).at(-1);
await interact({ type: 2, data: { name: 'lobby', options: [{ name: 'id', value: String(done.id) }] }, guild_id: 'g', channel_id: 'c1', token: 't' });
await new Promise((ok) => setTimeout(ok, 8000)); // the command runs in the background (waitUntil)
show(`/lobby id:${done.id} (finished game)`, sent.filter((x) => x.path.startsWith('/channels/')).at(-1).body);
console.log('reply:', sent.filter((x) => x.path.startsWith('/webhooks/')).at(-1)?.body?.content);
await tick(env);
show('after the next tick', sent.at(-1).body);
