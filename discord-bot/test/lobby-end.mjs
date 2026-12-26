// What happens to a lobby's message after the lobby closes. No network: feeds, matches and Discord are faked.
//   node test/lobby-end.mjs
import assert from 'node:assert';
import worker, { tick } from '../src/index.js';

const MIN = 60e3, NOW = Date.now;
let siteGames = [];
const kv = new Map(); let sent, lobbies, matches, clock = 0;
Date.now = () => NOW() + clock;
const STATE = { async get(k, t) { const v = kv.get(k); return v == null ? null : t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { kv.set(k, v); } };
const env = { SITE: 'https://site', DISCORD_TOKEN: 'x', STATE, WATCH_MS: 0 };
const feed = () => JSON.stringify(lobbies.flatMap((l) => [{ type: 'lobbyAdded', data: { matchId: l.id, name: 'balkan', totalSlotCount: 8 } },
  ...l.ids.map((id, slot) => ({ type: 'slotAdded', data: { matchId: l.id, slot, profileId: id, name: `p${id}` } }))]));
globalThis.WebSocket = class { constructor(u) { setTimeout(() => this.onmessage({ data: u.includes('lobbies') ? feed() : '[]' })); } close() {} };
globalThis.fetch = async (u, o = {}) => {
  if (String(u).includes('discord.com')) { sent.push(`${o.method} ${o.body ? (JSON.parse(o.body).content ?? JSON.parse(o.body).embeds[0].description.split('\n')[0]) : ''}`); return new Response(o.method === 'DELETE' ? null : '{"id":"m2"}', { status: o.method === 'DELETE' ? 204 : 200 }); }
  if (String(u).includes('https://site/data/')) return new Response(JSON.stringify(String(u).includes('config') ? {} : { players: [], games: siteGames }));
  if (String(u).includes('/api/matches')) return new Response(JSON.stringify({ matches }));
  return new Response('{}', { status: 404 });
};
const ids = (n, from = 1) => Array.from({ length: n }, (_, i) => from + i);
async function start(n) {
  kv.clear(); sent = []; lobbies = []; matches = []; clock = 0;
  // two of the players are guests (7 and 8)
  await STATE.put('ratings', JSON.stringify({ at: Date.now() + 1e9, done: [], extra: [], lobbyMatch: 'balkan', byProfile: Object.fromEntries(ids(6).map((i) => [i, `N${i}`])), real: {}, kom: {} }));
  await STATE.put('lobby:1', JSON.stringify({ id: 1, name: 'balkan', total: 8, phase: 'lobby', players: ids(n).map((i) => ({ profileId: i, name: `p${i}`, nick: i < 7 ? `N${i}` : null })), channelId: 'c', messageId: 'm' }));
  await STATE.put('active', '[1]');
  await tick(env);
}
const at = async (min) => { clock = min * MIN; await tick(env); return JSON.parse(kv.get('lobby:1')); };
const deleted = () => sent.some((s) => s.startsWith('DELETE'));
const game = { matchId: 1, name: 'balkan', mapName: 'Arabia', started: new Date(NOW()).toISOString(), finished: new Date(NOW() + 40 * MIN).toISOString(),
  teams: [ids(4), ids(4, 5)].map((t, i) => ({ players: t.map((id) => ({ profileId: id, name: `p${id}`, won: i === 0 })) })) };
let st;

await start(8); st = await at(16);
assert(!deleted() && st.noData && sent.at(-1).includes('vjerovatno')); console.log('ok  full lobby with guests, no match data: message stays');
const n = sent.length; await at(20); assert.equal(sent.length, n); console.log('ok  no repeated edits while waiting');
lobbies = [{ id: 2, ids: ids(8) }]; await at(45); assert(!deleted()); console.log('ok  same players open the next lobby after the game: message stays');
matches = [game]; st = await at(60); assert.equal(st.phase, 'done'); assert(!deleted()); console.log('ok  data arrives late: result added to the same message');
await start(8); await at(16); st = await at(301); assert.equal(st.phase, 'unknown'); assert(!deleted() && kv.get('active') === '[]'); console.log('ok  data never arrives: message stays, following stops');
await start(8); lobbies = [{ id: 2, ids: [1, 20] }]; await at(2); assert(!deleted()); lobbies = [{ id: 2, ids: ids(5) }]; await at(3); assert(deleted()); console.log('ok  full lobby remade right away: old message deleted');
await start(4); st = await at(16); assert(deleted() && st.phase === 'cancelled'); console.log('ok  lobby that never filled: deleted after 15 min');
await start(4); lobbies = [{ id: 2, ids: [1] }]; await at(1); assert(deleted()); console.log('ok  unfilled lobby, a player moved: deleted at once');
// A message deleted earlier (the old behaviour) comes back with /lobby <id>.
await start(8); st = JSON.parse(kv.get('lobby:1')); await STATE.put('lobby:1', JSON.stringify({ ...st, phase: 'cancelled' })); await STATE.put('active', '[]'); sent = [];
const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
env.DISCORD_PUBLIC_KEY = Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey)).toString('hex');
const body = JSON.stringify({ type: 2, data: { name: 'lobby', options: [{ name: 'id', value: '000000001' }] }, guild_id: 'g', channel_id: 'c1', token: 't' });
const sig = Buffer.from(await crypto.subtle.sign('Ed25519', keys.privateKey, new TextEncoder().encode(`1${body}`))).toString('hex');
let job; const ask = () => worker.fetch(new Request('https://bot/', { method: 'POST', body, headers: { 'X-Signature-Ed25519': sig, 'X-Signature-Timestamp': '1' } }), env, { waitUntil: (p) => { job = p; } });
await ask(); await job; assert(sent[0].startsWith('POST') && sent[0].includes('vjerovatno') && kv.get('active') === '[1]', sent.join(' | '));
matches = [game]; st = await at(2); assert.equal(st.phase, 'done'); console.log('ok  /lobby <id> brings a deleted full lobby back, then its result');
// A game entered by hand on the site (data/manual-games.json): no end time, civs or replay.
await start(8); st = JSON.parse(kv.get('lobby:1')); await STATE.put('lobby:1', JSON.stringify({ ...st, phase: 'cancelled' })); await STATE.put('active', '[]'); sent = [];
siteGames = [{ id: 1, name: 'balkan', map: 'Land Nomad', started: game.started, finished: null, byHand: true, teams: game.teams.map((t) => t.players.map((p) => ({ id: p.profileId, name: p.name, civ: null, won: p.won }))) }];
await ask(); await job; assert(sent.some((x) => x.includes('Meč završen'))); await at(1); assert(!deleted() && kv.get('active') === '[]' && !kv.get('lobby:1').includes('NaN'));
console.log('ok  /lobby <id> of a game entered by hand: posts the result, waits for no stats');
process.exit(0);
