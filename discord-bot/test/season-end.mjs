// The winner's message at the end of a season: when it is sent, and that it is sent once. No network.
//   node test/season-end.mjs [out.json]      (out.json: the message, to look at)
import assert from 'node:assert';
import { writeFileSync } from 'node:fs';
import worker, { tick } from '../src/index.js';

const MIN = 60e3, END = Date.parse('2026-12-31T23:00:00.000Z');
let now, kv, sent, card, live, liveDown, discordDown;
Date.now = () => now;
const env = { SITE: 'https://site', LADDER_URL: 'https://page', CHANNEL_ID: 'c', LOBBY_PING_ROLE: 'r42', DISCORD_TOKEN: 'x', WATCH_MS: 0,
  STATE: { async get(k, t) { const v = kv.get(k); return v == null ? null : t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { kv.set(k, v); } } };
globalThis.WebSocket = class { constructor() { setTimeout(() => this.onmessage({ data: '[]' })); } close() {} };
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.includes('discord.com')) {
    if (discordDown) return new Response('down', { status: 500 });
    assert(o.body instanceof FormData); sent.push({ url: u, message: JSON.parse(o.body.get('payload_json')), file: o.body.get('files[0]') });
    return new Response('{"id":"m"}');
  }
  if (u.includes('/data/seasons/season-1.json')) return card ? new Response(JSON.stringify(card)) : new Response('', { status: 404 });
  if (u.includes('/data/seasons/season-1.png')) return new Response(new Uint8Array([1, 2, 3]));
  if (u.includes('/api/matches')) return liveDown ? new Response('You are making too many requests', { status: 429 }) : new Response(JSON.stringify({ matches: live }));
  return new Response('{}', { status: 404 });
};
const game = (id, start, end, won = true) => ({ matchId: id, name: 'balkan', mapName: 'Arabia', started: new Date(END + start * MIN).toISOString(), finished: end == null ? null : new Date(END + end * MIN).toISOString(),
  teams: [0, 1].map((t) => ({ players: [1, 2, 3, 4].map((i) => ({ profileId: t * 4 + i, name: 'p', won: end == null || !won ? null : t === 0 })) })) });
const makeCard = (...known) => ({ season: 'Season 1', next: 'Season 2', startRating: 1000, games: 257, players: 37, known,
  podium: [['Zlatni židov', 1226, 65, 41], ['Ceepki', 1210, 57, 47], ['Pudjo', 1135, 84, 63]].map(([nick, rating, wins, losses]) => ({ nick, rating, wins, losses })),
  feats: [['🔥', 'Longest Win Streak', ['Hajduk'], { n: 9 }], ['🛡️', 'Iron Man', ['Jimmy'], { w: 174, n: 257 }], ['🧗', 'Greatest Comeback', ['Pudjo'], { a: 939, b: 1262 }],
    ['🤝', 'Unbeatable Duo', ['Sinatra', 'Zlatni židov'], { w: 10, n: 13 }], ['🌲', 'King of Rage Forest', ['Zlatni židov'], { w: 23, n: 33 }], ['🦁', 'King of African Clearing', ['Jimmy'], { w: 30, n: 49 }],
    ['⛺', 'King of Land Nomad', ['Zupa'], { w: 12, n: 16 }], ['🗡️', 'Giant Slayer', ['Zlatni židov'], { w: 20, n: 28 }]].map(([icon, title, who, raw]) => ({ icon, title, who, raw })) });
function start() {
  kv = new Map(); sent = []; card = makeCard(1); live = [game(1, -90, -40)]; liveDown = discordDown = false;
  kv.set('ratings', JSON.stringify({ at: END + 1e12, lobbyMatch: 'balkan', done: [], extra: [], byProfile: { 1: 'A' }, real: {}, seasons: [{ name: 'Season 1', end: new Date(END).toISOString() }] }));
}
const at = async (min) => { now = END + min * MIN; await tick(env); return sent.length; };
const ok = (s) => console.log(`ok  ${s}`);

start(); assert.equal(await at(-1), 0); assert.equal(await at(0), 1); assert.equal(await at(1), 1); assert.equal(await at(600), 1); ok('nobody playing: sent at midnight, once');
const { message: m, file, url } = sent[0];
assert(url.endsWith('/channels/c/messages') && file.name === 'season-1.png' && m.embeds[0].image.url === 'attachment://season-1.png');
assert(m.content.startsWith('<@&r42>') && m.content.includes('Zlatni židov') && m.allowed_mentions.roles[0] === 'r42' && m.components[0].components[0].url === 'https://page#season-1');
assert(m.embeds[1].description.includes('King of Rage Forest') && m.embeds.every((e) => e.description.length < 4096));
assert(!/pobj|mjest/i.test(JSON.stringify(m))); ok('pings the role, picture attached, link to Season 1');
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(m, null, 1));
const r = await worker.fetch(new Request('https://bot/season.json'), env, {}); assert.deepEqual((await r.json()).announced, ['Season 1']); ok('the site can see that it was announced');

start(); live.push(game(2, -10, null)); assert.equal(await at(0), 0); assert.equal(await at(30), 0);
live[1] = game(2, -10, 40); assert.equal(await at(41), 0); card = makeCard(1, 2); assert.equal(await at(55), 1); ok('last game runs over midnight: waits for it and for the picture that counts it');
start(); live.push(game(3, 5, null)); assert.equal(await at(6), 1); ok('a game started after midnight is not waited for');
start(); kv.set('active', '[9]'); kv.set('lobby:9', JSON.stringify({ id: 9, phase: 'started', started: new Date(END - 5 * MIN).toISOString(), statsPending: true, players: [], teams: [[], []], channelId: 'c', messageId: 'm' })); assert.equal(await at(0), 0); ok('a followed game that began before midnight is waited for');
start(); live.push(game(4, -30, -10, false)); assert.equal(await at(0), 0); assert.equal(await at(6), 1); ok('a dropped game without a winner holds it up only shortly');
start(); liveDown = true; assert.equal(await at(0), 0); liveDown = false; assert.equal(await at(1), 1); ok('match service busy: tried again a minute later');
start(); liveDown = true; assert.equal(await at(181), 1); ok('after 3 hours: sent in any case');
start(); card = null; assert.equal(await at(0), 0); card = makeCard(1); assert.equal(await at(9), 1); ok('picture late: sent when it is there');
start(); discordDown = true; assert.equal(await at(0), 0); discordDown = false; assert.equal(await at(1), 1); ok('Discord down: sent a minute later');
start(); assert.equal(await at(24 * 60 + 1), 0); ok('a day later: not sent any more');
process.exit(0);
