// The team split when players come and go, and the buttons "Split teams" and "Osvježi". Feed and Discord are faked.
//   node test/split-again.mjs
import assert from 'node:assert';
import worker, { tick } from '../src/index.js';

const kv = new Map(); let sent = [], ids = [], open = true, feedDown = false, message = null;
const STATE = { async get(k, t) { const v = kv.get(k); return v == null ? null : t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { kv.set(k, v); } };
const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const env = { SITE: 'https://site', DISCORD_TOKEN: 'x', DISCORD_APP_ID: 'app', STATE, WATCH_MS: 0, BOT_URL: 'https://bot',
  DISCORD_PUBLIC_KEY: Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey)).toString('hex') };
globalThis.WebSocket = class { constructor(u) { setTimeout(() => (feedDown ? this.onerror() : this.onmessage({ data: JSON.stringify(!open || !u.includes('lobbies') ? [] : [{ type: 'lobbyAdded', data: { matchId: 1, name: 'balkan', mapName: 'Arabia', totalSlotCount: 8 } }, ...ids.map((id, slot) => ({ type: 'slotAdded', data: { matchId: 1, slot, profileId: id, name: `p${id}` } }))]) }))); } close() {} };
globalThis.fetch = async (u, o = {}) => {
  if (!String(u).includes('discord.com')) return new Response('{"matches":[]}');
  if (o.method === 'GET') return new Response(JSON.stringify(message));
  const body = JSON.parse(o.body); sent.push(body); if (o.method === 'PATCH') message = body;
  return new Response('{"id":"m"}');
};
const press = async (what) => {
  sent = [];
  const body = JSON.stringify({ type: 3, data: { custom_id: `${what}:1` }, message, token: 't' });
  const sig = Buffer.from(await crypto.subtle.sign('Ed25519', keys.privateKey, new TextEncoder().encode(`1${body}`))).toString('hex');
  let job; const r = await worker.fetch(new Request('https://bot/', { method: 'POST', body, headers: { 'X-Signature-Ed25519': sig, 'X-Signature-Timestamp': '1' } }), env, { waitUntil: (p) => { job = p; } });
  assert.equal((await r.json()).type, 6); await job;
};
const run = async (list) => { ids = list; sent = []; await tick(env); };
const fields = () => message.embeds[0].fields.filter((f) => f.name.includes('⚖️'));
const inSplit = (id) => fields().every((f) => f.value.includes(`**N${id}**`));
const buttons = () => message.components[0].components.map((c) => c.label).join(',');
const P = (n) => Array.from({ length: n }, (_, i) => i + 1);
kv.set('ratings', JSON.stringify({ at: Date.now() + 1e9, done: [], extra: [], lobbyMatch: 'balkan', byProfile: Object.fromEntries(P(10).map((i) => [i, `N${i}`])), real: Object.fromEntries(P(10).map((i) => [`N${i}`, 1000 + i * 70])), kom: {} }));
kv.set('lobby:1', JSON.stringify({ id: 1, name: 'balkan', map: 'Arabia', total: 8, phase: 'lobby', players: [], channelId: 'c', messageId: 'm' })); kv.set('active', '[1]');

await run(P(8)); assert.equal(buttons(), 'Split teams,Osvježi,Tablica'); assert.equal(fields().length, 0);
const unsplit = kv.get('lobby:1');
await press('split'); assert.equal(fields().length, 2); assert.equal(buttons(), 'Osvježi,Tablica'); console.log('ok  split on demand');
await run(P(7)); assert(fields()[0].name.includes('Nova podjela')); assert.equal(buttons(), 'Uđi u lobi,Osvježi,Tablica'); console.log('ok  one leaves: old split gone, new one announced');
await run([...P(7), 9]); assert(fields().length === 2 && inSplit(9) && !JSON.stringify(fields()).includes('**N8**') && message.embeds[0].description.includes('podjela je nova')); console.log('ok  another joins: split made again by itself');
await run([...P(6), 9, 10]); assert(inSplit(10) && !JSON.stringify(fields()).includes('**N7**')); console.log('ok  swap between two checks: split made again');
await run([10, 9, ...P(6)]); assert(inSplit(10)); console.log('ok  only the order changes: split stays');
kv.set('lobby:1', unsplit); await run(P(7)); await run(P(8)); assert.equal(fields().length, 2); console.log('ok  storage behind the message: split is not lost');
ids = [...P(7), 10]; await press('refresh'); assert(inSplit(10) && message.embeds[0].description.includes('Osvježeno')); console.log('ok  Osvježi: new players and new split at once');
kv.set('lobby:1', unsplit); message = null; ids = [...P(7), 9]; await press('split'); assert(inSplit(9)); console.log('ok  Split teams uses the players in the lobby now');
kv.set('lobby:1', unsplit); message = null; ids = P(6); await press('refresh'); assert(fields().length === 0 && message.embeds[0].description.includes('6/8')); console.log('ok  Osvježi without a split does not make one');
await press('split'); assert(sent.some((m) => m.content?.includes('6/8'))); console.log('ok  Split teams in a lobby no longer full: says so');
open = false; await press('refresh'); assert(sent.length === 1 && sent[0].flags === 64); open = true; console.log('ok  lobby closed: message untouched');
feedDown = true; await press('refresh'); assert(sent.some((m) => m.content?.includes('nisu dostupni'))); console.log('ok  feed down: says so');
process.exit(0);
