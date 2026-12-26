// AoE2 data: open lobbies (aoe2companion lobby feed), matches, and ladder ratings from the site.

const UA = { 'User-Agent': 'aoe-balkan-ladder-bot' };

// First message of an aoe2companion socket feed (it lists everything open right now).
async function firstMessage(handler, timeoutMs = 8000) {
  const url = `https://socket.aoe2companion.com/listen?handler=${handler}`;
  if (typeof WebSocketPair === 'undefined') {
    // Node (tests): standard WebSocket client.
    const ws = new WebSocket(url.replace('https:', 'wss:'));
    return new Promise((res, rej) => {
      const t = setTimeout(() => { ws.close(); rej(new Error(`${handler} feed timed out`)); }, timeoutMs);
      ws.onmessage = (m) => { clearTimeout(t); ws.close(); res(String(m.data)); };
      ws.onerror = () => { clearTimeout(t); rej(new Error(`${handler} feed unavailable`)); };
    });
  }
  // Cloudflare Workers: outbound WebSocket through fetch.
  const resp = await fetch(url, { headers: { Upgrade: 'websocket', ...UA } });
  const ws = resp.webSocket;
  if (!ws) throw new Error(`${handler} feed: no websocket (${resp.status})`);
  ws.accept();
  return new Promise((res, rej) => {
    const t = setTimeout(() => { ws.close(); rej(new Error(`${handler} feed timed out`)); }, timeoutMs);
    ws.addEventListener('message', (m) => { clearTimeout(t); ws.close(); res(String(m.data)); });
    ws.addEventListener('error', () => { clearTimeout(t); rej(new Error(`${handler} feed unavailable`)); });
  });
}

// Lobby state from feed events: raw is Map id -> { id, name, map, total, slots: Map(slot -> slot data) }.
function applyLobbyEvents(raw, events, lobbyMatch) {
  for (const ev of events) {
    const d = ev.data || {};
    const l = raw.get(d.matchId);
    if (ev.type === 'lobbyAdded') {
      if ((d.name || '').toLowerCase().includes(lobbyMatch)) raw.set(d.matchId, { id: d.matchId, name: d.name, map: d.mapName, total: d.totalSlotCount || 8, slots: new Map() });
    } else if (!l) continue;
    else if (ev.type === 'lobbyUpdated') {
      if (d.name != null) l.name = d.name;
      if (d.mapName != null) l.map = d.mapName;
      if (d.totalSlotCount != null) l.total = d.totalSlotCount;
    } else if (ev.type === 'lobbyRemoved') raw.delete(d.matchId);
    else if (ev.type === 'slotAdded') l.slots.set(d.slot, { ...d });
    else if (ev.type === 'slotUpdated') l.slots.set(d.slot, { ...(l.slots.get(d.slot) || {}), ...d });
    else if (ev.type === 'slotRemoved') l.slots.delete(d.slot);
  }
}

// Map id -> { id, name, map, total, players: [{ profileId, name, slot }] } (players only, not AI or spectators).
function toLobbies(raw) {
  const out = new Map();
  for (const l of raw.values()) {
    const players = [...l.slots.values()]
      .filter((p) => p.profileId > 0 && (!p.status || p.status === 'player'))
      .sort((a, b) => a.slot - b.slot)
      .map((p) => ({ profileId: p.profileId, name: p.name, slot: p.slot }));
    out.set(l.id, { id: l.id, name: l.name, map: l.map, total: l.total, players });
  }
  return out;
}

// Open lobbies whose name contains lobbyMatch (see toLobbies). The raw feed text is kept as .text, so a
// later poll can skip parsing when nothing changed.
export async function openLobbies(lobbyMatch) {
  const text = await firstMessage('lobbies');
  const raw = new Map();
  applyLobbyEvents(raw, JSON.parse(text), lobbyMatch);
  const out = toLobbies(raw);
  out.text = text;
  return out;
}

// Polls the open lobbies every `every` ms for `ms` (the feed itself changes about every 15 s) and calls
// onChange(lobbies) when something changed; stops early when onChange returns false.
export async function watchLobbies(lobbyMatch, ms, every, onChange, prevText = null) {
  const end = Date.now() + ms;
  while (Date.now() + every < end) {
    await new Promise((r) => setTimeout(r, every));
    let text;
    try { text = await firstMessage('lobbies'); } catch (e) { console.warn(e.message); continue; }
    if (text === prevText) continue; // nothing changed: no parsing (CPU time)
    prevText = text;
    const raw = new Map();
    applyLobbyEvents(raw, JSON.parse(text), lobbyMatch);
    if (await onChange(toLobbies(raw)) === false) return;
  }
}

// Recent matches of these players (aoe2companion), including games still running.
export async function recentMatches(profileIds) {
  const all = [...new Set(profileIds)];
  if (!all.length) return [];
  if (all.length > 20) { // the service takes a limited number of players at once
    const out = [];
    for (let i = 0; i < Math.min(all.length, 60); i += 20) out.push(...await recentMatches(all.slice(i, i + 20)));
    return out;
  }
  const ids = all.join(',');
  const r = await fetch(`https://data.aoe2companion.com/api/matches?profile_ids=${ids}&per_page=20`, { headers: UA });
  if (!r.ok) throw new Error(`matches ${r.status}`);
  const text = await r.text();
  if (!text.startsWith('{')) throw new Error(`matches: ${text.slice(0, 80)}`);
  return JSON.parse(text).matches || [];
}

// The newest custom games of all listed players, the same request the site page makes to be up to date.
export async function liveGames(profileIds, lobbyMatch) {
  const r = await fetch(`https://data.aoe2companion.com/api/matches?profile_ids=${[...new Set(profileIds)].join(',')}&leaderboard_ids=unranked&per_page=60`, { headers: UA });
  const text = await r.text();
  if (!r.ok || !text.startsWith('{')) throw new Error(`live games: ${r.status} ${text.slice(0, 80)}`);
  return (JSON.parse(text).matches || []).filter((m) => (m.name || '').toLowerCase().includes(lobbyMatch)).map(slim);
}

// A running game from the ongoing feed, found by its id without parsing the whole (large) feed.
export async function ongoingMatch(id) {
  const data = await firstMessage('ongoing-matches', 10000);
  const at = data.indexOf(`"matchId":${id},`);
  if (at < 0) return null;
  // Walk back to the start of this event object and forward to its end.
  const start = data.lastIndexOf('{"type":', at);
  let depth = 0, i = start, inStr = false;
  for (; i < data.length; i++) {
    const c = data[i];
    if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) break;
  }
  try { return JSON.parse(data.slice(start, i + 1)).data || null; } catch { return null; }
}

// Same shape as the site's games.json.
export function slim(m) {
  const teams = m.teams
    ? m.teams.map((t) => t.players)
    : Object.values((m.players || []).reduce((acc, p) => { (acc[p.team] ??= []).push(p); return acc; }, {}));
  return {
    id: m.matchId, started: m.started, finished: m.finished, name: m.name, map: m.mapName,
    teams: teams.map((t) => t.filter((p) => p.profileId > 0).map((p) => ({ id: p.profileId, name: p.name, civ: p.civName, civKey: p.civ, won: p.won ?? null, slot: p.slot, color: p.colorHex }))),
  };
}

// Site data the ratings are computed from.
export async function siteData(site) {
  const get = async (f) => {
    const r = await fetch(`${site}/data/${f}?t=${Date.now()}`, { headers: UA });
    if (!r.ok) throw new Error(`${f} ${r.status}`);
    return r.json();
  };
  const [cfg, pdata, gdata] = await Promise.all([get('config.json'), get('players.json'), get('games.json')]);
  return { cfg, players: pdata.players, games: gdata.games };
}
