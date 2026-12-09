// Balkan games being played right now, from aoe2companion's ongoing-matches feed.
// The first message of the feed lists every ongoing match; we read it and close.

const SOCKET = 'wss://socket.aoe2companion.com/listen?handler=ongoing-matches';
const MAX_AGE_H = 3; // ignore "ongoing" games that started long ago (crashed or never reported)

export function fetchOngoing(lobbyMatch, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    let ws;
    const done = (fn, v) => { clearTimeout(timer); try { ws.close(); } catch { /* already closed */ } fn(v); };
    const timer = setTimeout(() => done(reject, new Error('ongoing feed timed out')), timeoutMs);
    try { ws = new WebSocket(SOCKET); } catch (e) { done(reject, e); return; }
    ws.onerror = () => done(reject, new Error('ongoing feed unavailable'));
    ws.onmessage = (msg) => {
      const cutoff = Date.now() - MAX_AGE_H * 3600e3;
      const games = JSON.parse(msg.data)
        .filter((ev) => ev.type === 'matchAdded' && ev.data)
        .map((ev) => ev.data)
        .filter((m) => (m.name || '').toLowerCase().includes(lobbyMatch) && !m.finished && Date.parse(m.started) >= cutoff);
      done(resolve, games);
    };
  });
}

// Group the flat player list into teams.
export function teamsOf(match) {
  const byTeam = new Map();
  for (const p of match.players || []) {
    if (p.status && p.status !== 'player') continue;
    if (!(p.profileId > 0)) continue;
    const key = p.team ?? `solo${p.slot}`;
    if (!byTeam.has(key)) byTeam.set(key, []);
    byTeam.get(key).push(p);
  }
  return [...byTeam.values()];
}
