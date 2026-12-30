// AoE Balkan Discord bot (Cloudflare Worker).
// - Every minute (cron): posts new Balkan lobbies with our players, keeps one message per lobby up to date;
//   while a lobby is open the run checks it every 5 s until shortly before the next run
//   (players → civs when the game starts → winners and season points when it ends).
// - Button "Split teams" (only in a full lobby of 8): adds the best two team splits (Komunjara Elo) to the same message;
//   when the players or their Elo change the split is made again by itself. Button "Osvježi": reads the lobby right now.
// - /lobby [id]: finds a Balkan lobby (or the given one) and posts it in the channel where it was called.
// - End of a season: the winner, with the podium picture (src/season.js); the site asks GET /season.json.
// - /crna-lista: Deksterova crna lista (src/crna.js); the site reads it from GET /crna-lista.json.

import { computeLadder, skipReason, komunjaraEloCfg, seasonAt, seasonCfg } from '../../js/ladder.js';
import { rankSplits, parseLobbyId } from '../../js/split.js';
import { crnaCommand, crnaAutocomplete, listJson } from './crna.js';
import { openLobbies, watchLobbies, recentMatches, liveGames, ongoingMatch, slim, siteData } from './aoe.js';
import { render, splitOptions, statsEmbeds, SPLIT_AT } from './render.js';
import { roast, RECENT_MAX } from './roast.js';
import { announceSeason, announced } from './season.js';

const RATINGS_MAX_AGE = 30 * 60e3;   // names and ratings for messages: computed again after 30 min
const FRESH_MAX_AGE = 10 * 60e3;     // ratings for a split: after 10 min, or as soon as a game has ended (freshRatings)
const FRESH_EVERY = 20e3;            // look for newly ended games at most this often
const START_WAIT = 15 * 60e3;        // lobby gone and no game started within this time: cancelled, message deleted
                                     // (at once when one of its players is seen in another open lobby)
                                     // A full lobby that closed was most likely played, also when the match data does not
                                     // show the game: its message stays (see probablyPlayed)
const REMADE_WAIT = 10 * 60e3;       // full lobby: deleted only when half its players sit in another lobby this soon after
const GAME_MAX = 5 * 3600e3;         // stop following a game after this long
const STATE_TTL = 3 * 24 * 3600;     // seconds a lobby's state is kept (also stops re-posting it)
const CARD_WAIT = 90 * 60e3;       // replay stats are in but the match card is not: wait this long for it, then post without
const STATS_MAX = 24 * 3600e3;       // wait this long after the game for the site to parse its replay (aoe.ms can take an hour or more)

// ---------- Discord REST ----------
async function discord(env, method, path, body) {
  const r = await fetch(`https://discord.com/api/v10${path}`, {
    method,
    headers: { Authorization: `Bot ${env.DISCORD_TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'DiscordBot (https://github.com/tvitovic/aoe-balkan-ladder, 1.0)' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    const err = new Error(`${method} ${path}: ${r.status} ${(await r.text()).slice(0, 200)}`);
    err.status = r.status;
    throw err;
  }
  return r.status === 204 ? null : r.json();
}
const noPings = { allowed_mentions: { parse: [] } };

// ---------- State (Workers KV) ----------
const load = (env, id) => env.STATE.get(`lobby:${id}`, 'json');
const save = (env, st) => env.STATE.put(`lobby:${st.id}`, JSON.stringify(st), { expirationTtl: STATE_TTL });
const getActive = async (env) => (await env.STATE.get('active', 'json')) || [];
const setActive = (env, list) => env.STATE.put('active', JSON.stringify([...new Set(list)]));

// Ratings by nickname (Komunjara Elo, for splits) and nickname by profile id.
// The site page adds the newest games live to its saved data; the bot does the same, or the two would make
// different splits right after a game. Ratings are not rounded, for the same reason.
//   done: recent finished games that are in these ratings.  extra: those the site's saved data does not have yet.
const hasResult = (g) => !!(g.finished || g.byHand) && g.teams.some((t) => t.some((p) => p.won === true));
const RECENT = 3 * 24 * 3600e3;
const mergeGames = (games, extra) => {
  const all = new Map(games.map((g) => [g.id, g]));
  for (const g of extra || []) all.set(g.id, { ...all.get(g.id), ...g }); // keeps flags of the saved game (noFeudal)
  return all;
};
async function ratings(env) {
  const cached = await env.STATE.get('ratings', 'json');
  if (cached?.done && Date.now() - cached.at < RATINGS_MAX_AGE) return cached;
  return computeRatings(env, cached);
}
async function computeRatings(env, cached, live = null) {
  const { cfg, players, games } = await siteData(env.SITE);
  live ??= await liveGames(players.flatMap((p) => p.profileIds), cfg.lobbyMatch).catch((e) => { console.warn(e.message); return []; });
  const since = new Date(Date.now() - RECENT).toISOString();
  const saved = new Map(games.map((g) => [g.id, g]));
  const extra = [...mergeGames(cached?.extra || [], live).values()]
    .filter((g) => g.started > since && hasResult(g) && !(saved.has(g.id) && hasResult(saved.get(g.id))));
  const all = [...mergeGames(games, extra).values()];
  const real = computeLadder(players, all, komunjaraEloCfg(cfg)).table;
  const out = {
    at: Date.now(), lobbyMatch: cfg.lobbyMatch, seasons: (cfg.seasons || []).filter((s) => s.end).map(({ name, end }) => ({ name, end })),
    byProfile: Object.fromEntries(players.flatMap((p) => p.profileIds.map((id) => [id, p.nickname]))),
    real: Object.fromEntries(real.map((s) => [s.nickname, s.rating])),
    done: all.filter((g) => g.started > since && hasResult(g)).map((g) => g.id), extra,
  };
  await env.STATE.put('ratings', JSON.stringify(out));
  return out;
}
// Ratings with every game finished until now, for a split. Costs one request; computed again only when a game
// ended since, or after FRESH_MAX_AGE. When the match service does not answer: the ratings we have.
let checked = { at: 0, R: null };
async function freshRatings(env) {
  if (checked.R && Math.abs(Date.now() - checked.at) < FRESH_EVERY) return checked.R;
  let R = await ratings(env);
  try {
    const live = await liveGames(Object.keys(R.byProfile), R.lobbyMatch);
    const since = new Date(Date.now() - RECENT).toISOString();
    if (Date.now() - R.at > FRESH_MAX_AGE || live.some((g) => g.started > since && hasResult(g) && !R.done.includes(g.id))) R = await computeRatings(env, R, live);
    checked = { at: Date.now(), R };
  } catch (e) { console.warn(`fresh ratings: ${e.message}`); }
  return R;
}

// The lobby closed full, or one short (the last player can join and the game start between two checks).
const probablyPlayed = (st) => (st.players || []).length >= (st.total || 8) - 1;

const withNick = (R, list) => list.map((p) => ({ profileId: p.profileId ?? p.id, name: p.name, nick: R.byProfile[p.profileId ?? p.id] || null, civ: p.civ, civKey: p.civKey, color: p.color, won: p.won }));
const sig = (list) => list.map((p) => p.profileId).join(',');

// ---------- Message per lobby ----------
// Links in the message go to LADDER_URL (the ladder page on aoebalkan.com), else to the ladder site.
const view = (env, st) => { const page = env.LADDER_URL || env.SITE; return render(st, page, page, env.BOT_URL); };
// A lobby found automatically pings the role LOBBY_PING_ROLE (@monks) at the top of the message.
// Only the first post pings; edits keep the text and ping nobody.
async function post(env, st, ping = false) {
  const role = ping && env.LOBBY_PING_ROLE;
  const head = role ? { content: `<@&${role}>`, allowed_mentions: { parse: [], roles: [role] } } : noPings;
  const msg = await discord(env, 'POST', `/channels/${st.channelId}/messages`, { ...view(env, st), ...head });
  st.messageId = msg.id;
  await save(env, st);
}
async function edit(env, st) {
  await save(env, st);
  try {
    await discord(env, 'PATCH', `/channels/${st.channelId}/messages/${st.messageId}`, { ...view(env, st), ...noPings });
  } catch (e) {
    if (e.status === 404) { st.phase = 'gone'; await save(env, st); return; } // message deleted: stop following
    throw e;
  }
}

function newState(R, l, channelId) {
  return { id: l.id, name: l.name, map: l.map, total: l.total, phase: 'lobby', players: withNick(R, l.players), channelId, created: new Date().toISOString() };
}

// Season points of each listed player in a finished game (when it counts).
async function komChanges(env, R, match) {
  const { cfg, players, games } = await siteData(env.SITE);
  // The site may have saved this game while it was still running: the result we have goes over it.
  const all = mergeGames(games, [...(R.extra || []), slim(match)]);
  const g = all.get(match.matchId);
  const season = seasonAt(cfg, g.started), rules = seasonCfg(cfg, season);
  const byProfile = new Map(players.flatMap((p) => p.profileIds.map((id) => [id, p.nickname])));
  if (skipReason(g, byProfile, rules)) return null;
  const detail = computeLadder(players, [...all.values()], rules).counted.find((x) => x.id === g.id);
  if (!detail) return null;
  const changes = new Map(detail.rows.filter((r) => r.nickname).map((r) => [r.nickname, r.change]));
  changes.season = season.name;
  changes.winProb = detail.rows.find((r) => r.won)?.expected ?? null; // winners' chance before the game
  return changes;
}

async function applyMatch(env, R, st, m) {
  const g = slim(m);
  const teams = g.teams.map((t) => withNick(R, t));
  const finished = (m.finished || m.byHand) && teams.some((t) => t.some((p) => p.won === true));
  if (finished) {
    const ch = await komChanges(env, R, m).catch(() => null);
    if (ch) for (const p of teams.flat()) if (p.nick && ch.has(p.nick)) p.change = ch.get(p.nick);
    Object.assign(st, { phase: 'done', teams, started: m.started, finished: m.finished, map: m.mapName || st.map, counted: !!ch, season: ch?.season ?? null, winProb: ch?.winProb ?? null, byHand: !!m.byHand, statsPending: !!m.finished });
    await edit(env, st);
    return true;
  }
  if (st.phase !== 'started' || sig(teams.flat()) !== sig((st.teams || []).flat())) {
    Object.assign(st, { phase: 'started', teams, started: m.started, map: m.mapName || st.map });
    await edit(env, st);
  }
  return false;
}

// Match card image on the site (WebP from the data refresh; PNG when made without Pillow), or null.
async function cardFor(env, id) {
  for (const ext of ['webp', 'png']) {
    const url = `${env.SITE}/data/cards/${id}.${ext}`;
    const r = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': 'aoe-balkan-ladder-bot' } }).catch(() => null);
    if (r?.ok) return url;
  }
  return null;
}

// Replay stats and analysis added to the same result message, once the site has parsed the replay (every ~30 min). True when done.
async function postStats(env, R, st) {
  const r = await fetch(`${env.SITE}/data/replays/${st.id}.json?t=${Date.now()}`, { headers: { 'User-Agent': 'aoe-balkan-ladder-bot' } });
  if (!r.ok) return false;
  const rep = await r.json();
  if (!rep.players?.length) return false;
  // The match card is made in the same data refresh as the replay stats; wait a little for it, then go without.
  const cardUrl = await cardFor(env, st.id);
  if (!cardUrl) {
    if (!st.statsSeen) { st.statsSeen = Date.now(); await save(env, st); } // one KV write, not one per minute
    if (Date.now() - st.statsSeen < CARD_WAIT) return false;
  }
  // "Ko je kriv" line: on the card when there is one (made with the card, data/roasts.json); without a card
  // the bot makes it here, keeping the last lines used so the same joke does not come again soon.
  let line = null;
  if (!cardUrl) {
    const recent = (await env.STATE.get('roastRecent', 'json')) || [];
    const wonOf = (id) => (st.teams || []).flat().find((p) => p.profileId === id)?.won ?? null;
    line = roast(rep, { nickOf: (id) => R.byProfile[id], wonOf, winProb: st.winProb, recent });
    if (line) await env.STATE.put('roastRecent', JSON.stringify([...recent, { k: line.k, k2: line.k2, who: line.who }].slice(-RECENT_MAX)));
  }
  st.extra = statsEmbeds(rep, (id) => R.byProfile[id], st.map, line ? `${line.text}${line.extra ? `\n*Usput:* ${line.extra}` : ''}` : null, cardUrl);
  st.statsPending = false;
  await edit(env, st);
  return true;
}

// New players, name or map of an open lobby: update its message.
// A split was asked for in this message (shown now, or waiting for the lobby to fill again). Read from the
// message itself too: KV can be up to a minute behind when the button was pressed in another data center.
const showsSplit = (msg) => /⚖️ Opcija|⚖️ Nova podjela/.test(JSON.stringify(msg?.embeds || []));

// The split of the lobby's players, with the Elo it was made from (at: when that Elo was computed).
const makeSplit = (R, players) => ({ ...splitOptions(players, R.real, rankSplits), at: R.at, elo: Object.fromEntries(players.filter((p) => p.nick).map((p) => [p.nick, R.real[p.nick] ?? null])) });
const teamsOf = (split) => split.options.map((o) => [o.a, o.b].map((t) => t.map((p) => p.profileId).sort().join(',')).sort().join('|')).join('/');
const samePlayers = (a, b) => { const ids = (list) => list.map((p) => p.profileId).sort().join(','); return ids(a) === ids(b); };

// Puts the lobby's current players into st. A split once asked for follows the lobby: new players or a new Elo
// (their last game just ended), new split; someone leaves, it waits until the lobby is full again.
// Returns whether anything changed.
function takeLobby(R, st, l) {
  const players = withNick(R, l.players);
  const swapped = !samePlayers(players, st.players);
  let changed = sig(players) !== sig(st.players) || l.name !== st.name || l.map !== st.map;
  Object.assign(st, { players, name: l.name, map: l.map, total: l.total });
  if (st.split) st.wantSplit = true;
  if (players.length < SPLIT_AT) st.split = null;
  else if (st.wantSplit && (swapped || !st.split)) {
    st.split = makeSplit(R, players);
    st.resplit = 'players';
    changed = true;
  } else if (st.split && R.at > (st.split.at || 0) && players.some((p) => p.nick && Math.abs((R.real[p.nick] ?? 0) - (st.split.elo?.[p.nick] ?? 0)) > 0.01)) {
    const next = makeSplit(R, players);
    if (teamsOf(next) !== teamsOf(st.split)) st.resplit = 'elo';
    st.split = next;
    changed = true;
  }
  return changed;
}

// check: also look whether a game of these players ended since the split (once per cron run).
async function updateLobby(env, R, st, l, check = false) {
  const swapped = !samePlayers(withNick(R, l.players), st.players);
  if (!st.split && !st.wantSplit && sig(l.players) !== sig(st.players)) {
    const msg = await discord(env, 'GET', `/channels/${st.channelId}/messages/${st.messageId}`).catch(() => null);
    if (showsSplit(msg)) st.wantSplit = true;
  }
  if ((st.split || st.wantSplit) && l.players.length >= SPLIT_AT && (check || swapped)) R = await freshRatings(env);
  if (takeLobby(R, st, l)) await edit(env, st);
}

// While one of our lobbies is open the cron run keeps checking the lobbies every 5 s until shortly before the
// next run, so a full lobby gets the Split teams button within seconds instead of up to a minute (the lobby
// feed itself changes about every 15 s). Once the game starts the plain minute tick is enough.
const WATCH_UNTIL = 50e3; // ms after the start of the cron run
const WATCH_EVERY = 5e3;
async function watch(env, R, startedAt, prevText) {
  const ms = (env.WATCH_MS ?? WATCH_UNTIL) - (Date.now() - startedAt);
  if (ms < WATCH_EVERY) return;
  await watchLobbies(R.lobbyMatch, ms, WATCH_EVERY, async (lobbies) => {
    let open = false;
    for (const id of await getActive(env)) {
      const l = lobbies.get(id);
      if (!l) continue; // closed: the next minute tick checks whether the game started
      const st = await load(env, id);
      if (st?.phase !== 'lobby') continue;
      open = true;
      await updateLobby(env, R, st, l);
    }
    return open;
  }, prevText);
}

// ---------- Cron: every minute ----------
async function tick(env) {
  const startedAt = Date.now();
  const R = await ratings(env);
  await announceSeason(env, R, async () => (await Promise.all((await getActive(env)).map((id) => load(env, id)))).filter(Boolean)).catch((e) => console.error('season', e));
  const lobbies = await openLobbies(R.lobbyMatch);
  let active = await getActive(env);
  const keep = [];
  const waiting = [];

  for (const id of active) {
    const st = await load(env, id);
    if (!st || st.phase === 'gone') continue;
    if (st.phase === 'lobby') {
      const l = lobbies.get(id);
      if (l) await updateLobby(env, R, st, l, true);
      else {
        Object.assign(st, { phase: 'starting', goneAt: new Date().toISOString() });
        await edit(env, st);
      }
    }
    if (st.phase === 'gone') continue;
    keep.push(id);
    if (st.phase === 'starting' || st.phase === 'started') waiting.push(st);
    if (st.phase === 'done') {
      if (!st.statsPending || await postStats(env, R, st).catch((e) => { console.warn(e.message); return false; }) || Date.now() - Date.parse(st.finished) > STATS_MAX) keep.pop();
    }
  }

  if (waiting.length) {
    const open = [...lobbies.values()].map((l) => new Set(l.players.map((p) => p.profileId)));
    let matches = [];
    try { matches = await recentMatches(waiting.flatMap((st) => (st.teams?.flat() || st.players).map((p) => p.profileId))); }
    catch (e) { console.warn(e.message); }
    for (const st of waiting) {
      let m = matches.find((x) => x.matchId === st.id);
      if (!m && st.phase === 'starting' && !st.noData) m = await ongoingMatch(st.id).catch(() => null);
      if (m) {
        await applyMatch(env, R, st, m);
        continue;
      }
      const since = Date.now() - Date.parse(st.phase === 'starting' ? st.goneAt : st.started);
      // A player of this lobby sits in another open lobby: this one did not start (e.g. the host remade it).
      // A full lobby needs half its players together in another one, soon after it closed: later they are
      // simply gathering for the next game.
      const played = probablyPlayed(st);
      const together = Math.max(0, ...open.map((ids) => (st.players || []).filter((p) => ids.has(p.profileId)).length));
      const moved = st.phase === 'starting' && (played ? since < REMADE_WAIT && together >= st.players.length / 2 : together > 0);
      if (st.phase === 'starting' && played && !moved) {
        // No data about the game: say so, keep looking for the result, and leave the message in any case.
        if (since > GAME_MAX) {
          st.phase = 'unknown';
          await edit(env, st);
          keep.splice(keep.indexOf(st.id), 1);
        } else if (since > START_WAIT && !st.noData) {
          st.noData = true;
          await edit(env, st);
          if (st.phase === 'gone') keep.splice(keep.indexOf(st.id), 1);
        }
      }
      else if (st.phase === 'starting' && (moved || since > START_WAIT)) {
        // Lobby closed without a game: remove its message.
        await discord(env, 'DELETE', `/channels/${st.channelId}/messages/${st.messageId}`).catch((e) => { if (e.status !== 404) throw e; });
        st.phase = 'cancelled';
        await save(env, st);
        keep.splice(keep.indexOf(st.id), 1);
      }
      else if (st.phase === 'started' && since > GAME_MAX) keep.splice(keep.indexOf(st.id), 1);
    }
  }

  // New lobbies with at least one of our players go to the bot channel.
  if (env.CHANNEL_ID) {
    for (const l of lobbies.values()) {
      if (keep.includes(l.id) || !l.players.some((p) => R.byProfile[p.profileId])) continue;
      const old = await load(env, l.id);
      if (old && old.phase !== 'cancelled') continue; // already posted (also when it was followed by /lobby)
      await post(env, newState(R, l, env.CHANNEL_ID), true);
      keep.push(l.id);
    }
  }
  if (JSON.stringify(keep) !== JSON.stringify(active)) await setActive(env, keep);
  console.log(`tick: ${lobbies.size} balkan lobbies open, following ${keep.length}`);
  if (keep.some((id) => lobbies.has(id))) await watch(env, R, startedAt, lobbies.text);
}

// ---------- Interactions (slash command and button) ----------
const hex = (s) => new Uint8Array(s.match(/../g).map((h) => parseInt(h, 16)));
async function verified(request, publicKey) {
  const sigHex = request.headers.get('X-Signature-Ed25519');
  const time = request.headers.get('X-Signature-Timestamp');
  const body = await request.text();
  if (!sigHex || !time) return null;
  const key = await crypto.subtle.importKey('raw', hex(publicKey), { name: 'Ed25519' }, false, ['verify']);
  const ok = await crypto.subtle.verify('Ed25519', key, hex(sigHex), new TextEncoder().encode(time + body));
  return ok ? JSON.parse(body) : null;
}
const json = (o) => new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json' } });
const ephemeral = (content) => json({ type: 4, data: { content, flags: 64 } });

// A game from the site's games.json in the shape of an aoe2companion match.
const matchFromSite = (g) => ({
  matchId: g.id, name: g.name, mapName: g.map, started: g.started, finished: g.finished, byHand: g.byHand,
  teams: g.teams.map((t) => ({ players: t.map((p) => ({ profileId: p.id, name: p.name, civName: p.civ, civ: p.civKey, won: p.won, colorHex: p.color })) })),
});

async function lobbyCommand(env, it) {
  const reply = (content) => discord(env, 'PATCH', `/webhooks/${env.DISCORD_APP_ID}/${it.token}/messages/@original`, { content });
  try {
    const R = await ratings(env);
    const arg = it.data.options?.find((o) => o.name === 'id')?.value;
    const wanted = arg ? parseLobbyId(arg) : null;
    if (arg && !wanted) return reply('Ne prepoznajem ID lobija. Pošalji broj ili link oblika `aoe2de://0/123456789`.');
    const lobbies = await openLobbies(R.lobbyMatch);
    const known = (l) => l.players.filter((p) => R.byProfile[p.profileId]).length;
    const l = wanted ? lobbies.get(wanted) : [...lobbies.values()].filter(known).sort((a, b) => known(b) - known(a))[0];
    const old = wanted ? await load(env, wanted) : null;
    let st = l ? await load(env, l.id) : null;
    if (st && st.phase !== 'gone' && st.phase !== 'cancelled') {
      return reply(`Već pratim ovaj lobi: https://discord.com/channels/${it.guild_id}/${st.channelId}/${st.messageId}`);
    }
    if (l) {
      st = newState(R, l, it.channel_id);
    } else if (wanted) {
      // Not open any more: maybe the game is already running.
      const m = await ongoingMatch(wanted).catch(() => null);
      if (!m) {
        // A finished game from the site: post its result (and the stats and match card once they are there).
        const g = (await siteData(env.SITE)).games.find((x) => x.id === wanted);
        // A full lobby whose message is gone: post it again from what the bot remembers and look for the result.
        const result = g && (g.finished || g.byHand);
        if (!result && old && probablyPlayed(old) && old.goneAt) {
          st = { ...old, phase: 'starting', noData: true, channelId: it.channel_id, messageId: null };
          await post(env, st);
          await setActive(env, [...(await getActive(env)), st.id]);
          return reply(`Vratio sam lobi **${st.name || st.id}** ↓ Rezultat dodajem ako podaci o meču stignu.`);
        }
        if (!result) return reply(`Ne nalazim otvoren lobi, meč u toku ni završen meč s ID-jem ${wanted}.`);
        st = { id: wanted, name: g.name, map: g.map, total: 8, phase: 'starting', players: [], channelId: it.channel_id, created: new Date().toISOString() };
        await post(env, st);
        await applyMatch(env, R, st, matchFromSite(g));
        await setActive(env, [...(await getActive(env)), st.id]);
        return reply(`Objavio sam završen meč **${st.name || st.id}** ↓ Statistika i kartica dolaze za minut, ako ih sajt već ima.`);
      }
      st = { id: wanted, name: m.name, map: m.mapName, total: 8, phase: 'starting', players: [], channelId: it.channel_id, created: new Date().toISOString() };
    } else {
      return reply('Trenutno nema otvorenog balkan lobija s našim igračima.');
    }
    await post(env, st);
    await setActive(env, [...(await getActive(env)), st.id]);
    return reply(`Pratim lobi **${st.name || st.id}** ↓`);
  } catch (e) {
    console.error(e);
    return reply('Nešto nije u redu, pokušaj ponovo za minut.');
  }
}

// Buttons "Split teams" and "Osvježi": both first read the lobby as it is right now, so a split is never made
// for players who have left. Reading the feed can take longer than Discord waits for an answer (3 s), so the
// answer comes as an edit of the message.
async function lobbyButton(env, it, action, id) {
  const hook = `/webhooks/${env.DISCORD_APP_ID}/${it.token}`;
  const tell = (content) => discord(env, 'POST', hook, { content, flags: 64 });
  try {
    const st = await load(env, id);
    if (!st) return await tell('Ovaj lobi više ne pratim.');
    const R = await freshRatings(env);
    const before = JSON.stringify(st);
    if (showsSplit(it.message)) st.wantSplit = true;
    let l = null, feed = true;
    try { l = (await openLobbies(R.lobbyMatch)).get(id); } catch (e) { console.warn(e.message); feed = false; }
    if (st.phase !== 'lobby' || (feed && !l)) return await tell('Ovaj lobi više nije otvoren. Meč vjerovatno počinje, poruka se mijenja sama.');
    if (l) takeLobby(R, st, l);
    if (action === 'split') {
      if (st.players.length < SPLIT_AT) await tell(`Podjela timova je moguća tek kad je lobi pun (${st.players.length}/${SPLIT_AT}).`);
      else if (!st.split) st.split = makeSplit(R, st.players);
    }
    // Nothing new writes nothing (KV has a daily write limit).
    if (JSON.stringify(st) !== before) await save(env, st);
    await discord(env, 'PATCH', `${hook}/messages/@original`, { ...view(env, { ...st, refreshed: feed ? Date.now() : null }), ...noPings });
    if (!feed) await tell('Podaci o lobiju trenutno nisu dostupni, pokušaj ponovo za koji sekund.');
  } catch (e) {
    console.error(e);
    await tell('Nešto nije u redu, pokušaj ponovo za koji sekund.').catch(() => {});
  }
}

// "Uđi u lobi": opens AoE2 DE into the lobby (aoe2de://0/<id>); the page also shows the link to copy.
function joinPage(id) {
  const link = `aoe2de://0/${id}`;
  return new Response(`<!doctype html><html lang="sh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ulazak u lobi ${id}</title><style>body{font:16px system-ui,sans-serif;background:#12151c;color:#e9dfc9;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center}
a.b{display:inline-block;margin:14px 0;padding:12px 22px;border-radius:8px;background:#ff7a1a;color:#12151c;font-weight:700;text-decoration:none}code{background:#232833;padding:4px 8px;border-radius:6px}small{opacity:.7}</style>
<div><h2>Otvaram Age of Empires II…</h2><a class="b" href="${link}">🎮 Uđi u lobi</a>
<p><small>Ako se igra ne otvori sama: pokreni AoE2 DE pa klikni dugme, ili kopiraj link u Steam/browser:</small><br><code>${link}</code></p></div>
<script>location.href=${JSON.stringify(link)}</script></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'GET' && new URL(request.url).pathname === '/crna-lista.json') return listJson(env);
    if (request.method === 'GET' && new URL(request.url).pathname === '/season.json') {
      return new Response(JSON.stringify({ announced: await announced(env) }), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'max-age=30' } });
    }
    const jm = request.method === 'GET' && new URL(request.url).pathname.match(/^\/join\/(\d+)$/);
    if (jm) return joinPage(jm[1]);
    if (request.method !== 'POST') return new Response('AoE Balkan bot', { status: 200 });
    const it = await verified(request, env.DISCORD_PUBLIC_KEY);
    if (!it) return new Response('bad signature', { status: 401 });
    if (it.type === 1) return json({ type: 1 });
    if (it.type === 2 && it.data.name === 'lobby') {
      ctx.waitUntil(lobbyCommand(env, it));
      return json({ type: 5, data: { flags: 64 } });
    }
    if (it.type === 2 && it.data.name === 'crna-lista') return crnaCommand(env, it);
    if (it.type === 4 && it.data.name === 'crna-lista') return crnaAutocomplete(env, it);
    if (it.type === 3) {
      const m = it.data.custom_id.match(/^(split|refresh):(\d+)$/);
      if (m) {
        ctx.waitUntil(lobbyButton(env, it, m[1], Number(m[2])));
        return json({ type: 6 });   // "got it": the message is edited in a moment
      }
    }
    return ephemeral('Nepoznata komanda.');
  },
  async scheduled(event, env, ctx) {
    // Awaited (not waitUntil): a run that watches an open lobby takes up to about 50 s.
    await tick(env).catch((e) => console.error('tick failed', e));
  },
};

// For tests.
export { tick, ratings, applyMatch, save };
