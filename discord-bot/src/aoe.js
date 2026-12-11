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

// Open lobbies whose name contains lobbyMatch: Map id -> { id, name, map, total, players: [{ profileId, name, slot }] }.
export async function openLobbies(lobbyMatch) {
  const events = JSON.parse(await firstMessage('lobbies'));
  const lobbies = new Map();
  for (const ev of events) {
    if (ev.type === 'lobbyAdded' && (ev.data.name || '').toLowerCase().includes(lobbyMatch)) {
      const d = ev.data;
      lobbies.set(d.matchId, { id: d.matchId, name: d.name, map: d.mapName, total: d.totalSlotCount || 8, players: [] });
    }
  }
  for (const ev of events) {
    const l = ev.type === 'slotAdded' && lobbies.get(ev.data.matchId);
    if (l && ev.data.profileId > 0 && (!ev.data.status || ev.data.status === 'player')) {
      l.players.push({ profileId: ev.data.profileId, name: ev.data.name, slot: ev.data.slot });
    }
  }
  for (const l of lobbies.values()) l.players.sort((a, b) => a.slot - b.slot);
  return lobbies;
}

// Recent matches of these players (aoe2companion), including games still running.
export async function recentMatches(profileIds) {
  const ids = [...new Set(profileIds)].slice(0, 20).join(',');
  if (!ids) return [];
  const r = await fetch(`https://data.aoe2companion.com/api/matches?profile_ids=${ids}&per_page=20`, { headers: UA });
  if (!r.ok) throw new Error(`matches ${r.status}`);
  const text = await r.text();
  if (!text.startsWith('{')) throw new Error(`matches: ${text.slice(0, 80)}`);
  return JSON.parse(text).matches || [];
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
