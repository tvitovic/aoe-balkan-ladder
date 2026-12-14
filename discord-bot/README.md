# AoE Balkan Discord bot

A Cloudflare Worker (free plan) that keeps one Discord message per Balkan lobby up to date:

1. **Lobby open**: players in the lobby and a **⚖️ Split teams** button. The button adds the best and
   second best team split (Opcija A and B) by Komunjara Elo, the same split as the site's Team Splitter.
2. **Game running**: teams with civs, and which option (A or B) is being played.
3. **Game over**: winners, duration, and each player's Season 1 rating change when the game counts.

It checks the aoe2companion lobby feed every minute (cron). New Balkan lobbies with at least one listed player
are posted to `CHANNEL_ID`. `/lobby` finds a lobby on demand (`/lobby id:<number or aoe2de:// link>` for a
specific one) and posts it in the channel where it was called. Ratings come from the site's data files
(`data/config.json`, `players.json`, `games.json`) and are recomputed at most every 30 minutes.

## Files

- `src/index.js`: cron tick, Discord interactions (signature check, `/lobby`, split button), state in Workers KV
- `src/aoe.js`: lobby feed, match lookups, site data
- `src/render.js`: message layout (Serbian/Croatian text)
- `register.mjs`: registers `/lobby` on one server
- `emojis.mjs`: uploads civ icons and the 8 player colours as application emojis and writes their ids to
  `src/emojis.js` (`$env:DISCORD_TOKEN="..."; node emojis.mjs`, then deploy). Until then the colours show as
  plain circles and civs only as text.
- `test/simulate.mjs`: local run with a fake Discord and KV (`npm test`)

The Worker imports `../js/ladder.js` and `../js/split.js`, so ratings and splits match the site exactly.

## Setup

1. Discord Developer Portal: create an application, add a bot, copy the Application ID and Public Key into
   `wrangler.toml`. Keep the bot token secret.
2. Invite the bot to the server (View Channels, Send Messages, Embed Links, Read Message History):
   `https://discord.com/oauth2/authorize?client_id=<APP_ID>&scope=bot+applications.commands&permissions=84992`
3. Put the test channel ID in `CHANNEL_ID`.
4. Cloudflare (free account): `npx wrangler login`, then `npx wrangler kv namespace create STATE` and put the id
   in `wrangler.toml`.
5. `npx wrangler secret put DISCORD_TOKEN` (paste the bot token at the prompt), then `npx wrangler deploy`.
6. In the Developer Portal set **Interactions Endpoint URL** to the Worker URL that deploy prints.
7. Register the command:
   `$env:DISCORD_TOKEN="..."; $env:DISCORD_APP_ID="..."; $env:DISCORD_GUILD_ID="..."; node register.mjs`

Links go to `LADDER_URL` (`wrangler.toml`, the ladder page on aoebalkan.com): player names to
`#player=<nickname>` (guests to their aoe2companion page), the buttons to the ladder and to `#game=<id>`.

Match card: the data refresh (GitHub Action) makes `data/cards/<id>.webp` for new games with replay stats
(`tools/match_cards.py`: `tools/match_card.mjs` HTML → headless Chrome → WebP; cards older than 60 days are
removed). The stats message shows that image instead of the text table, after waiting up to 90 minutes for it.

Logs: `npx wrangler tail`.
