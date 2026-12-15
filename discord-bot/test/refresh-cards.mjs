// Re-sends the stats part of finished-game messages with the current match card (after the cards were
// re-rendered). Discord keeps showing a cached image for the same link, so the card link gets ?v=<time>.
// States come from the bot's KV (a JSON array of lobby states, e.g. dumped with wrangler kv key get).
// Run in your own terminal (the token stays with you):
//   $env:DISCORD_TOKEN="..."; node test/refresh-cards.mjs <states.json>
import { readFileSync } from 'node:fs';
import { render, statsEmbeds } from '../src/render.js';

const { DISCORD_TOKEN } = process.env;
if (!DISCORD_TOKEN || !process.argv[2]) { console.error('Usage: $env:DISCORD_TOKEN="..."; node test/refresh-cards.mjs <states.json>'); process.exit(1); }
const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
const v = (k) => toml.match(new RegExp(`^${k} = "([^"]*)"`, 'm'))?.[1];
const SITE = v('SITE'), PAGE = v('LADDER_URL') || SITE;
const players = (await (await fetch(`${SITE}/data/players.json?t=${Date.now()}`)).json()).players;
const nick = new Map(players.flatMap((p) => p.profileIds.map((id) => [id, p.nickname])));
const states = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const stamp = Date.now();

for (const st of states) {
  if (!st?.messageId || st.phase !== 'done') continue;
  const card = `${SITE}/data/cards/${st.id}.webp`;
  const rep = await (await fetch(`${SITE}/data/replays/${st.id}.json?t=${stamp}`)).json().catch(() => null);
  const ok = (await fetch(card, { method: 'HEAD' })).ok;
  if (!rep?.players || !ok) { console.log(st.id, 'skipped: no stats or card on the site'); continue; }
  st.extra = statsEmbeds(rep, (id) => nick.get(id), st.map, null, `${card}?v=${stamp}`);
  const r = await fetch(`https://discord.com/api/v10/channels/${st.channelId}/messages/${st.messageId}`, {
    method: 'PATCH', headers: { Authorization: `Bot ${DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...render(st, PAGE, PAGE), allowed_mentions: { parse: [] } }),
  });
  console.log(st.id, r.ok ? 'updated' : `${r.status} ${await r.text()}`);
}
