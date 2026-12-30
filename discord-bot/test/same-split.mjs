// The bot and the site page must propose the same teams. Uses the repository's data: for some past games the
// site's saved data still shows the game as running, while the match service already has the result.
//   node test/same-split.mjs
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import worker, { tick } from '../src/index.js';
import { computeLadder, komunjaraEloCfg, skipReason, seasonsOf } from '../../js/ladder.js';
import { rankSplits } from '../../js/split.js';
import { slim } from '../src/aoe.js';

const J = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const cfg = J('config.json'), pdata = J('players.json'), games = J('games.json').games;
const nick = new Map(pdata.players.flatMap((p) => p.profileIds.map((i) => [i, p.nickname])));
const raw = (g) => ({ matchId: g.id, name: g.name, mapName: g.map, started: g.started, finished: g.finished,
  teams: g.teams.map((t) => ({ players: t.map((p) => ({ profileId: p.id, name: p.name, civName: p.civ, civ: p.civKey, won: p.won, slot: p.slot, colorHex: p.color })) })) });
const running = (g) => ({ ...g, finished: null, teams: g.teams.map((t) => t.map((p) => ({ ...p, won: null }))) });

const realNow = Date.now; let now = realNow(); Date.now = () => now;
const kv = new Map(); let site = [], live = [], liveDown = false, lobby = [], message = null, sent = [], liveCalls = 0, siteCalls = 0;
const STATE = { async get(k, t) { const v = kv.get(k); return v == null ? null : t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { kv.set(k, v); } };
const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const env = { SITE: 'https://site', DISCORD_TOKEN: 'x', DISCORD_APP_ID: 'app', STATE, WATCH_MS: 0, BOT_URL: 'https://bot',
  DISCORD_PUBLIC_KEY: Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey)).toString('hex') };
globalThis.WebSocket = class { constructor(u) { setTimeout(() => this.onmessage({ data: JSON.stringify(!u.includes('lobbies') || !lobby.length ? [] : [{ type: 'lobbyAdded', data: { matchId: 1, name: 'balkan', mapName: 'Arabia', totalSlotCount: 8 } }, ...lobby.map((id, slot) => ({ type: 'slotAdded', data: { matchId: 1, slot, profileId: id, name: `p${id}` } }))]) })); } close() {} };
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  const json = (x) => new Response(JSON.stringify(x));
  if (u.includes('discord.com')) {
    if (o.method === 'GET') return json(message);
    const b = JSON.parse(o.body); sent.push(b); if (o.method === 'PATCH') message = b; return json({ id: 'm' });
  }
  if (u.includes('/api/matches')) { liveCalls++; return liveDown ? new Response('You are making too many requests') : json({ matches: live }); }
  if (u.includes('config.json')) return json(cfg);
  if (u.includes('players.json')) return json(pdata);
  if (u.includes('games.json')) { siteCalls++; return json({ games: site }); }
  return new Response('{}', { status: 404 });
};
async function press(what) {
  const body = JSON.stringify({ type: 3, data: { custom_id: `${what}:1` }, message, token: 't' });
  const s = Buffer.from(await crypto.subtle.sign('Ed25519', keys.privateKey, new TextEncoder().encode(`1${body}`))).toString('hex');
  let job; await worker.fetch(new Request('https://bot/', { method: 'POST', body, headers: { 'X-Signature-Ed25519': s, 'X-Signature-Timestamp': '1' } }), env, { waitUntil: (p) => { job = p; } });
  await job;
}
const state = () => JSON.parse(kv.get('lobby:1'));
const names = (t) => t.map((p) => p.nick ?? p.key).sort().join(',');
const show = (options) => options.map((o) => `${[names(o.a), names(o.b)].sort().join(' vs ')} ${o.diff.toFixed(3)}`).join('\n');
// What the site page shows for these players: saved games with the live ones on top.
function siteSplit(ids) {
  const all = new Map(site.map((g) => [g.id, g]));
  for (const m of live) all.set(m.matchId, { ...all.get(m.matchId), ...slim(m) });
  const R = new Map(computeLadder(pdata.players, [...all.values()], komunjaraEloCfg(cfg)).table.map((s) => [s.nickname, s.rating]));
  return rankSplits(ids.map((i) => ({ key: nick.get(i), rating: R.get(nick.get(i)) }))).slice(0, 2);
}
const newLobby = (ids) => {
  lobby = ids; message = null; sent = [];
  kv.set('lobby:1', JSON.stringify({ id: 1, name: 'balkan', map: 'Arabia', total: 8, phase: 'lobby', players: ids.map((i) => ({ profileId: i, name: `p${i}`, nick: nick.get(i) })), channelId: 'c', messageId: 'm' }));
  kv.set('active', '[1]');
};

const real = games.filter((g) => g.finished && !g.byHand && !skipReason(g, nick, komunjaraEloCfg(cfg)) && g.teams.flat().every((p) => nick.has(p.id)) && new Set(g.teams.flat().map((p) => nick.get(p.id))).size === 8).slice(-12);
let changed = 0;
for (const g of real) {
  const ids = g.teams.flat().map((p) => p.id), before = games.filter((x) => x.started < g.started);
  now = Date.parse(g.finished) - 5 * 60e3; kv.clear(); site = [...before, running(g)]; live = [raw(running(g))];
  newLobby(ids); await press('split');
  const old = show(state().split.options); assert.equal(old, show(siteSplit(ids)));
  now = Date.parse(g.finished) + 60e3; live = [raw(g)];             // the game ends, the site's saved data is behind
  await tick(env);
  const next = show(state().split.options); assert.equal(next, show(siteSplit(ids)));
  if (next !== old) changed++;
  now += 60e3; const n = sent.length, calls = siteCalls; await tick(env);
  assert.equal(sent.length, n, 'nothing new: no edit'); assert.equal(siteCalls, calls, 'nothing new: not computed again');
}
assert(changed > 0); console.log(`ok  ${real.length} real games: bot and site propose the same teams before and right after each`);

// The match service refuses: the split is made with the ratings at hand; the next minute puts it right.
const g = real.at(-1), ids = g.teams.flat().map((p) => p.id);
now = Date.parse(g.finished) - 5 * 60e3; kv.clear(); site = [...games.filter((x) => x.started < g.started), running(g)]; live = [];
newLobby(ids); await press('split'); now = Date.parse(g.finished) + 60e3; live = [raw(g)]; liveDown = true;
await press('refresh'); assert.equal(state().split.options.length, 2); liveDown = false; now += 60e3; await tick(env);
assert.equal(show(state().split.options), show(siteSplit(ids))); console.log('ok  match service down: old ratings, right again a minute later');
// Data of the last game stays known when the service fails later and the site is still behind.
now += 40 * 60e3; liveDown = true; await tick(env); assert.equal(show(state().split.options), show(siteSplit(ids))); liveDown = false; console.log('ok  the last result is not forgotten');

// Season points of a game the site saved while it was running.
const s = real.filter((x) => x.started >= seasonsOf(cfg)[0].start).at(-1);
if (s) {
  now = Date.parse(s.finished) + 60e3; kv.clear(); lobby = []; site = [...games.filter((x) => x.started < s.started), running(s)]; live = [raw(s)];
  kv.set(`lobby:${s.id}`, JSON.stringify({ id: s.id, name: 'balkan', total: 8, phase: 'started', started: s.started, players: s.teams.flat().map((p) => ({ profileId: p.id, name: p.name })), channelId: 'c', messageId: 'm' })); kv.set('active', `[${s.id}]`);
  await tick(env); const st = JSON.parse(kv.get(`lobby:${s.id}`));
  assert(st.counted && st.teams.flat().every((p) => typeof p.change === 'number')); console.log('ok  points shown when the site saved the game unfinished');
}
process.exit(0);
