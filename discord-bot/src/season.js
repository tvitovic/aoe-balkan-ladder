// End of a season: one message in the lobby channel with the winner, the podium picture and a few achievements.
// The picture and the facts come from the site (data/seasons/, made by tools/season_card.py in the data refresh).
// Posted at the season's end, or as soon as its last game is over and counted in the picture.

import { liveGames } from './aoe.js';
import { mdName, playerLink } from './render.js';

const LAST_GAME = 3 * 3600e3;   // wait at most this long after the end for games that are still running
const NO_RESULT = 15 * 60e3;
const GIVE_UP = 24 * 3600e3;    // no picture by then: no message
const KEY = 'seasonsAnnounced';

export const announced = async (env) => (await env.STATE.get(KEY, 'json')) || [];
export const slugOf = (name) => name.toLowerCase().replace(/\s+/g, '-');
const sh = (name, word = 'Sezona') => name.replace(/^Season\b/, word);
const hasResult = (g) => g.teams.some((t) => t.some((p) => p.won === true));

// Text of the shown achievements, from their numbers (titles stay in English, as on the site).
const LINES = {
  'Longest Win Streak': (r) => `${r.n} ${r.n % 10 >= 2 && r.n % 10 <= 4 && (r.n < 12 || r.n > 14) ? 'pobede' : 'pobeda'} zaredom`,
  'Iron Man': (r) => `igra u ${r.w} od ${r.n} mečeva`,
  'Greatest Comeback': (r) => `od ${r.a} do ${r.b}`,
  'Unbeatable Duo': (r) => `${r.w} od ${r.n} zajedno`,
};
const share = (r) => `${r.w} od ${r.n} (${Math.round((100 * r.w) / r.n)}%)`;
const SHOWN = [...Object.keys(LINES), 'King of Rage Forest', 'King of African Clearing', 'King of Land Nomad', 'Giant Slayer'];

// The first three as a coloured table. Discord has text colours only in "ansi" code blocks (no links in those;
// an app that does not show the colours shows the same table in plain text).
const paint = (code, text) => `\u001b[${code}m${text}\u001b[0m`;
const GOLD = '1;33', WHITE = '1;37', GREEN = '1;32', RED = '1;31', CYAN = '1;36';
const width = (s) => [...s].length;
function topThree(podium) {
  const names = podium.map((p) => { const c = [...p.nick.replace(/`/g, "'")]; return c.length > 14 ? `${c.slice(0, 13).join('')}…` : c.join(''); });
  const w = Math.max(...names.map(width)), wl = Math.max(...podium.map((p) => `${p.wins}–${p.losses}`.length));
  const rows = podium.map((p, i) => [
    `${['🥇', '🥈', '🥉'][i]} ${paint(i ? WHITE : GOLD, names[i])}${' '.repeat(w - width(names[i]))}`,
    `${paint(i ? WHITE : GOLD, String(p.rating).padStart(4))} elo`,
    `${' '.repeat(wl - `${p.wins}–${p.losses}`.length)}${paint(GREEN, p.wins)}–${paint(RED, p.losses)}`,
    paint(CYAN, `${Math.round((100 * p.wins) / (p.wins + p.losses))}%`),
  ].join('  '));
  return `\`\`\`ansi\n${rows.join('\n')}\n\`\`\``;
}

// picture: its address on the site, as with the match cards (a file would need the Attach Files permission).
export function seasonMessage(card, page, role, picture) {
  const link = (nick) => playerLink(nick, page);
  const [first] = card.podium;
  const url = `${page}#${slugOf(card.season)}`;
  const feats = SHOWN.map((title) => card.feats.find((f) => f.title === title)).filter(Boolean)
    .map((f) => `${f.icon} **${f.title}:** ${f.who.map(link).join(', ')} · ${(LINES[f.title] || share)(f.raw)}`);
  // Discord puts an embed's picture under its text: winners with the picture first, achievements in a second embed below.
  const description = topThree(card.podium);
  const below = [
    feats.length ? `**Dostignuća ${sh(card.season, 'Sezone')}**\n${feats.join('\n')}` : '',
    card.next ? `⚔️ **${sh(card.next)} je počela**, svi opet kreću od ${card.startRating}.` : '',
  ].filter(Boolean).join('\n\n');
  return {
    content: `${role ? `<@&${role}> ` : ''}🏆 **${sh(card.season)} je završena! Pobednik je ${mdName(first.nick)}!**`,
    allowed_mentions: { parse: [], roles: role ? [role] : [] },
    embeds: [{ title: `${sh(card.season)}: pobednik je ${mdName(first.nick)}`, url, color: 0xff7a1a, description, image: { url: picture } },
      ...(below ? [{ color: 0xff7a1a, description: below, footer: { text: `${card.games} mečeva · ${card.players} igrača` } }] : [])],
    components: [{ type: 1, components: [
      { type: 2, style: 5, label: `${sh(card.season)}: postolje i Top 10`, url, emoji: { name: '🏆' } },
      ...(card.next ? [{ type: 2, style: 5, label: `${sh(card.next)}: tablica`, url: page }] : []),
    ] }],
    // Discord drops a second message with the same nonce, should two runs ever overlap.
    nonce: slugOf(card.season), enforce_nonce: true,
  };
}

async function send(env, message) {
  const r = await fetch(`https://discord.com/api/v10/channels/${env.CHANNEL_ID}/messages`, {
    method: 'POST', body: JSON.stringify(message),
    headers: { Authorization: `Bot ${env.DISCORD_TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'DiscordBot (https://github.com/tvitovic/aoe-balkan-ladder, 1.0)' },
  });
  if (!r.ok) throw new Error(`season message: ${r.status} ${(await r.text()).slice(0, 200)}`);
}

// Every minute. R: names and seasons (ratings in index.js); following(): the lobbies the bot follows.
export async function announceSeason(env, R, following) {
  const now = Date.now();
  const s = (R.seasons || []).find((x) => now >= Date.parse(x.end) && now < Date.parse(x.end) + GIVE_UP);
  if (!s || !env.CHANNEL_ID) return;
  const done = await announced(env);
  if (done.includes(s.name)) return;

  const slug = slugOf(s.name), facts = `${env.SITE}/data/seasons/${slug}.json?t=${now}`;
  const late = now > Date.parse(s.end) + LAST_GAME;
  if (!late) {
    const before = (iso) => iso && Date.parse(iso) < Date.parse(s.end);
    if ((await following()).some((st) => (st.phase === 'started' && before(st.started)) || (st.phase === 'starting' && before(st.goneAt)))) return;
  }
  const r = await fetch(facts, { headers: { 'User-Agent': 'aoe-balkan-ladder-bot' } });
  if (!r.ok) return;
  const card = await r.json();
  if (!card.podium?.length) return;
  if (!late) {
    // Every game that began in the season must be over and counted in the card. No answer: ask again in a minute.
    const from = new Date(Date.parse(s.end) - 5 * 3600e3).toISOString();
    const live = (await liveGames(Object.keys(R.byProfile), R.lobbyMatch)).filter((g) => g.started >= from && Date.parse(g.started) < Date.parse(s.end));
    // (Ended without a winner, e.g. a drop: not waited for longer than NO_RESULT.)
    if (live.some((g) => (hasResult(g) ? !card.known.includes(g.id) : !g.finished || now - Date.parse(g.finished) < NO_RESULT))) return;
  }
  // The address changes with every new result, so nobody gets an older picture from a cache.
  const picture = `${env.SITE}/data/seasons/${slug}.png?v=${card.games}-${card.known.at(-1) ?? 0}`;
  const img = await fetch(picture, { method: 'HEAD', headers: { 'User-Agent': 'aoe-balkan-ladder-bot' } });
  if (!img.ok) return;
  await env.STATE.put(KEY, JSON.stringify([...done, s.name]));   // first, so a slow answer cannot make a second message
  try { await send(env, seasonMessage(card, env.LADDER_URL || env.SITE, env.LOBBY_PING_ROLE, picture)); }
  catch (e) { await env.STATE.put(KEY, JSON.stringify(done)); throw e; }
}
