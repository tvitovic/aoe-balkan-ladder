// Posts one test lobby message, with the @monks ping at the top, into a channel found by name.
// Run in your own terminal (the token stays with you):
//   $env:DISCORD_TOKEN="..."; node test/ping-test.mjs sparrows
// Add --bez-pinga to post the same message without pinging anyone.
import { readFileSync } from 'node:fs';
import { render } from '../src/render.js';

const { DISCORD_TOKEN } = process.env;
const name = process.argv[2] || 'sparrows';
const noPing = process.argv.includes('--bez-pinga');
if (!DISCORD_TOKEN) { console.error('Postavi $env:DISCORD_TOKEN prije pokretanja.'); process.exit(1); }

const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
const v = (k) => toml.match(new RegExp(`^${k} = "([^"]*)"`, 'm'))?.[1];
const GUILD = '676773175572561922', ROLE = v('LOBBY_PING_ROLE'), SITE = v('SITE'), PAGE = v('LADDER_URL') || SITE;

const api = async (method, path, body) => {
  const r = await fetch(`https://discord.com/api/v10${path}`, { method, headers: { Authorization: `Bot ${DISCORD_TOKEN}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) { console.error(r.status, JSON.stringify(out)); process.exit(1); }
  return out;
};

const channels = await api('GET', `/guilds/${GUILD}/channels`);
const ch = channels.find((c) => c.type === 0 && c.name.toLowerCase().includes(name.toLowerCase()));
if (!ch) { console.error(`Nema tekstualnog kanala s imenom "${name}".`); process.exit(1); }

// A made-up open lobby with the players of the last game on the site.
const games = (await (await fetch(`${SITE}/data/games.json`)).json()).games;
const g = games.filter((x) => x.teams.flat().length === 8).at(-1);
const players = (await (await fetch(`${SITE}/data/players.json`)).json()).players;
const nick = new Map(players.flatMap((p) => p.profileIds.map((id) => [id, p.nickname])));
const list = g.teams.flat().slice(0, 5).map((p) => ({ profileId: p.id, name: p.name, nick: nick.get(p.id) || null }));
const st = { id: 0, name: `${g.name} (TEST)`, map: g.map, total: 8, phase: 'lobby', players: list };

const head = !noPing && ROLE ? { content: `<@&${ROLE}> (test poruka bota)`, allowed_mentions: { parse: [], roles: [ROLE] } }
  : { content: '(test poruka bota)', allowed_mentions: { parse: [] } };
const msg = await api('POST', `/channels/${ch.id}/messages`, { ...render(st, PAGE, PAGE, v('BOT_URL')), ...head });
console.log(`Poslano u #${ch.name}${noPing ? ' bez pinga' : ' s pingom @monks'}: https://discord.com/channels/${GUILD}/${ch.id}/${msg.id}`);
