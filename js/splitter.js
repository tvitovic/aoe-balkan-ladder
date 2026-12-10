import { rankSplits, parseLobbyId } from './split.js?v=20261210171559';

const SOCKET = 'wss://socket.aoe2companion.com/listen?handler=lobbies';
const FIND_TIMEOUT_MS = 6000;

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r0 = Math.round;

let getLadder;            // () => { table, players }
let ws = null;
let lobbyId = null;
let lobby = null;         // lobby info from the feed
let slots = new Map();    // slot number -> slot data
let excluded = new Set(); // keys the user switched off
let added = [];           // nicknames added by hand
let shownOptions = 2;
let findTimer = null;

export function initSplitter(ladderGetter) {
  getLadder = ladderGetter;
  $('#lobby-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = parseLobbyId($('#lobby-input').value);
    if (!id) { status('warn', 'Paste a lobby link like aoe2de://0/123456789 or the lobby number.'); return; }
    history.replaceState(null, '', `#split=${id}`);
    watchLobby(id);
  });
  $('#add-player').addEventListener('change', (e) => {
    if (e.target.value) { added.push(e.target.value); e.target.value = ''; excluded.clear(); renderAll(); }
  });
  $('#more-options').addEventListener('click', () => { shownOptions += 2; renderOptions(); });
  $('#clear-lobby').addEventListener('click', () => { closeSocket(); lobbyId = null; lobby = null; slots.clear(); added = []; excluded.clear(); history.replaceState(null, '', '#split'); status('', ''); renderAll(); });

  const m = location.hash.match(/split=(\d+)/);
  if (m) { $('#lobby-input').value = `aoe2de://0/${m[1]}`; watchLobby(Number(m[1])); }
  renderAll();
}

export function refreshSplitter() { renderAll(); }

// Open a lobby by id (used by the lobby shortcuts and the "Split teams" links).
export function openLobby(id) {
  if (id === lobbyId && ws) return;
  $('#lobby-input').value = `aoe2de://0/${id}`;
  history.replaceState(null, '', `#split=${id}`);
  watchLobby(id);
  document.querySelectorAll('#lobby-shortcuts .shortcut').forEach((b) => b.classList.toggle('active', Number(b.dataset.id) === id));
}

// Buttons for the Balkan lobbies open right now.
export function setLobbyShortcuts(list) {
  const box = $('#lobby-shortcuts');
  if (!box) return;
  box.innerHTML = list.length
    ? `<span class="sub">Open Balkan lobbies:</span>` + list.map((l) => {
      const total = l.totalSlotCount || 8;
      return `<button type="button" class="shortcut ${l.matchId === lobbyId ? 'active' : ''}" data-id="${l.matchId}">${esc(l.name)} · ${l.players.length}/${total}</button>`;
    }).join('')
    : '';
  for (const b of box.querySelectorAll('.shortcut')) {
    b.addEventListener('click', () => {
      openLobby(Number(b.dataset.id));
      box.querySelectorAll('.shortcut').forEach((x) => x.classList.toggle('active', x === b));
    });
  }
}

function status(kind, text) {
  const el = $('#lobby-status');
  el.className = `lobby-status ${kind}`;
  el.innerHTML = text;
}

function closeSocket() {
  clearTimeout(findTimer);
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
}

function watchLobby(id) {
  closeSocket();
  lobbyId = id; lobby = null; slots = new Map(); excluded.clear(); added = []; shownOptions = 2;
  status('busy', `<span class="spinner"></span> Looking for lobby ${id}…`);
  renderAll();
  ws = new WebSocket(SOCKET);
  findTimer = setTimeout(() => {
    if (!lobby) status('warn', `Lobby ${id} was not found among open lobbies. It may have started already. You can still add players by hand below.`);
  }, FIND_TIMEOUT_MS);
  ws.onmessage = (msg) => {
    let changed = false;
    for (const ev of JSON.parse(msg.data)) {
      const d = ev.data;
      if (!d || d.matchId !== lobbyId) continue;
      changed = true;
      if (ev.type === 'lobbyAdded' || ev.type === 'lobbyUpdated') lobby = { ...lobby, ...d };
      else if (ev.type === 'slotAdded') slots.set(d.slot, d);
      else if (ev.type === 'slotUpdated') slots.set(d.slot, { ...slots.get(d.slot), ...d });
      else if (ev.type === 'slotRemoved') slots.delete(d.slot);
      else if (ev.type === 'lobbyRemoved') {
        status('warn', 'The lobby has closed or the game has started. The split below uses the last players seen.');
        closeSocket();
        renderAll();
        return;
      }
    }
    if (changed) {
      if (lobby) status('ok', `<span class="dot"></span> Watching <b>${esc(lobby.name || 'lobby')}</b> · ${esc(lobby.mapName || '')} · updates as players join or leave`);
      renderAll();
    }
  };
  ws.onerror = () => status('warn', 'Could not reach the lobby feed. You can still add players by hand below.');
  ws.onclose = () => { if (lobbyId === id && lobby) status('warn', 'Lost the lobby feed. Paste the link again to reconnect.'); };
}

// Everyone who is in: lobby players plus hand-added, minus switched off.
function roster() {
  const { table, players } = getLadder();
  const byProfile = new Map();
  for (const p of players) for (const id of p.profileIds) byProfile.set(id, p.nickname);
  const rating = new Map(table.map((s) => [s.nickname, s.rating]));

  const list = [];
  for (const s of [...slots.values()].sort((a, b) => a.slot - b.slot)) {
    if (s.status && s.status !== 'player') continue;
    if (!(s.profileId > 0)) continue; // open or closed slot
    const nick = byProfile.get(s.profileId);
    list.push({ key: nick || `p${s.profileId}`, nickname: nick, name: s.name, rating: nick ? rating.get(nick) : null, guest: !nick, source: 'lobby' });
  }
  for (const nick of added) {
    if (!list.some((p) => p.key === nick)) list.push({ key: nick, nickname: nick, name: nick, rating: rating.get(nick), guest: false, source: 'hand' });
  }
  const known = list.filter((p) => !p.guest && !excluded.has(p.key));
  const avg = known.length ? known.reduce((s, p) => s + p.rating, 0) / known.length : 1400;
  for (const p of list) if (p.guest) p.rating = avg;
  return list;
}

function renderAll() {
  if (!getLadder) return;
  const list = roster();
  const { table } = getLadder();
  const inList = new Set(list.map((p) => p.key));
  $('#add-player').innerHTML = '<option value="">+ Add a player by hand…</option>' +
    table.filter((s) => !inList.has(s.nickname)).sort((a, b) => a.nickname.localeCompare(b.nickname))
      .map((s) => `<option value="${esc(s.nickname)}">${esc(s.nickname)} (${r0(s.rating)})</option>`).join('');
  $('#clear-lobby').hidden = !list.length && !lobbyId;

  $('#roster').innerHTML = list.length ? list.map((p) => `
    <label class="chip ${p.guest ? 'guest' : ''} ${excluded.has(p.key) ? 'off' : ''}">
      <input type="checkbox" data-key="${esc(p.key)}" ${excluded.has(p.key) ? '' : 'checked'}>
      <span class="chip-name">${esc(p.nickname || p.name)}</span>
      <span class="chip-rating">${p.guest ? 'guest' : r0(p.rating)}</span>
    </label>`).join('') : '<p class="sub">No players yet. Paste a lobby link above, or add players by hand.</p>';
  for (const cb of document.querySelectorAll('#roster input')) {
    cb.addEventListener('change', () => { cb.checked ? excluded.delete(cb.dataset.key) : excluded.add(cb.dataset.key); renderAll(); });
  }
  renderOptions(list);
}

function renderOptions(list = roster()) {
  const active = list.filter((p) => !excluded.has(p.key));
  const guests = active.filter((p) => p.guest).length;
  $('#roster-note').textContent = active.length
    ? `${active.length} players in${guests ? ` · ${guests} guest${guests > 1 ? 's' : ''} play at the average rating of the listed players` : ''}`
    : '';
  const box = $('#options');
  if (active.length < 2) { box.innerHTML = ''; $('#more-options').hidden = true; return; }
  const splits = rankSplits(active);
  const show = splits.slice(0, shownOptions);
  box.innerHTML = show.map((s, i) => {
    const team = (t, avg, label) => `<div class="split-team">
      <div class="split-head"><span>${label}</span><b>${r0(avg)}</b></div>
      <ol>${t.map((p) => `<li class="${p.guest ? 'guest' : ''}"><span>${esc(p.nickname || p.name)}</span><span>${p.guest ? 'guest' : r0(p.rating)}</span></li>`).join('')}</ol></div>`;
    const pct = r0(s.winA * 100);
    const text = `Team 1: ${s.a.map((p) => p.nickname || p.name).join(', ')} | Team 2: ${s.b.map((p) => p.nickname || p.name).join(', ')}`;
    return `<article class="split ${i === 0 ? 'best' : ''}" style="animation-delay:${(i % 2) * 90}ms">
      <header><h3>${i === 0 ? '⚖ Fairest split' : `Option ${i + 1}`}</h3><span class="gap">gap ${r0(s.diff)}</span></header>
      <div class="split-body">${team(s.a, s.avgA, 'Team 1')}<span class="vs">vs</span>${team(s.b, s.avgB, 'Team 2')}</div>
      <div class="odds" title="Expected chance to win from the team averages"><span style="width:${pct}%">${pct}%</span><span style="width:${100 - pct}%">${100 - pct}%</span></div>
      <button type="button" class="copy" data-text="${esc(text)}">Copy for lobby chat</button>
    </article>`;
  }).join('');
  for (const b of box.querySelectorAll('.copy')) {
    b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.text); b.textContent = 'Copied ✓'; }
      catch { b.textContent = 'Copy failed'; }
      setTimeout(() => { b.textContent = 'Copy for lobby chat'; }, 1800);
    });
  }
  $('#more-options').hidden = splits.length <= shownOptions;
}
