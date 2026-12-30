// Rating engine. Pure functions, no DOM: runs in the browser and in Node (for checks).

// Komunjara Elo (the rating the Team Splitter uses): all Balkan games from cfg.ratingStart.
export const komunjaraEloCfg = (cfg) => ({ ...cfg, seasonStart: cfg.ratingStart || cfg.seasonStart });

// Seasons (config "seasons", oldest first). A game belongs to the season it started in, so a game that runs
// over midnight still counts for the old one. A season without an end runs until one is set.
export const seasonsOf = (cfg) => cfg.seasons || [{ name: cfg.komunjara.seasonName, start: cfg.komunjara.seasonStart,
  end: cfg.komunjara.seasonEnd, startRating: cfg.komunjara.startRating, minGames: cfg.komunjara.minGames }];
export function seasonAt(cfg, time = Date.now()) {
  const list = seasonsOf(cfg), at = new Date(time).getTime();
  return list.findLast((s) => Date.parse(s.start) <= at) || list[0];
}
// Season ranking: same games and scoring as Komunjara Elo, but only its own games and everyone starts level.
export const seasonCfg = (cfg, s) => ({ ...cfg, seasonStart: s.start, seasonEnd: s.end || null, flatStart: s.startRating });
// Games a player needs to be listed: 1 when the season opens, one more for every 10 games played in it, up to minGames.
export const listedFrom = (s, gamesPlayed) => Math.min(s.minGames ?? 0, Math.max(1, Math.floor(gamesPlayed / 10)));

// The season's table as shown: enough games (listedFrom) and a game in the last inactiveDays (counted back from
// the season's end once it is over).
export function listedPlayers(cfg, s, ladder, now = Date.now()) {
  const min = listedFrom(s, ladder.counted.length), at = s.end ? Math.min(now, Date.parse(s.end)) : now;
  return ladder.table.filter((x) => x.lastPlayed && at - Date.parse(x.lastPlayed) <= (cfg.inactiveDays ?? 30) * 864e5 && x.wins + x.losses >= min);
}

// Komunjara Elo's starting point, from today's official 1v1 over all the player's accounts:
// halfway between the current Elo and the highest ever, but at least `backOff` below the highest.
// No 1v1 Elo: the team Elo, else 1000.
export function anchorRating(p, ke) {
  const now = p.rm1v1All ?? p.rm1v1;
  let r;
  if (now != null) {
    const max = Math.max(p.rm1v1Max ?? now, now);
    r = Math.min((now + max) / 2, max - ke.backOff);
  } else r = p.rmTeam ?? 1000;
  return r + (p.manualFactor || 0);
}

// How settled the official 1v1 Elo is, 0..1: grows from settledGames[0] to settledGames[1] ranked
// 1v1 games (all accounts), times recent activity (settledRecent games in the last 6 months = full).
export function settledShare(p, ke) {
  const [lo, hi] = ke.settledGames;
  const games = p.rm1v1AllGames ?? p.rm1v1Games ?? 0;
  const byGames = Math.min(1, Math.max(0, (games - lo) / (hi - lo)));
  return byGames * Math.min(1, (p.rm1v1Recent ?? 0) / ke.settledRecent);
}

// Share of a rating change that is kept. Changes that take a player further from their starting
// point (anchor) shrink the further away they already are: 1 / (1 + w * (x / pullDistance)^2),
// never below minShare. Climbing: the first freeClimb points are free and w is how settled the
// official Elo is. Falling: w = 1 from the start.
export function pullShare(change, before, anchor, settled, ke) {
  const d = before - anchor;
  if (!change || Math.sign(change) !== Math.sign(d)) return 1;
  const up = change > 0;
  const x = Math.abs(d) - (up ? ke.freeClimb : 0);
  if (x <= 0) return 1;
  const w = up ? settled : 1;
  return Math.max(ke.minShare, 1 / (1 + w * (x / ke.pullDistance) ** 2));
}

// Season ranking (cfg.flatStart): everyone starts from the same rating. Komunjara Elo
// (cfg.komunjaraElo): see anchorRating. Otherwise the official elos frozen in p.start.
export function startRating(p, cfg) {
  if (cfg.flatStart != null) return cfg.flatStart;
  if (cfg.komunjaraElo) return anchorRating(p, cfg.komunjaraElo);
  const e = p.start || p;
  const parts = [];
  const ladders = [
    [e.rm1v1, e.rm1v1Games, cfg.startWeights.rm1v1],
    [e.rmTeam, e.rmTeamGames, cfg.startWeights.rmTeam],
  ];
  for (const [rating, games, weight] of ladders) {
    if (rating == null || !weight) continue;
    const confidence = Math.max(Math.min(1, (games || 0) / cfg.fullConfidenceGames), cfg.minConfidence);
    parts.push([rating, weight * confidence]);
  }
  // No rating on the weighted ladders (e.g. no 1v1 Elo): fall back to any official Elo, else 1000.
  if (!parts.length) {
    const any = ladders.find(([rating]) => rating != null);
    return (any ? any[0] : 1000) + (p.manualFactor || 0);
  }
  const total = parts.reduce((s, [, w]) => s + w, 0);
  return parts.reduce((s, [r, w]) => s + r * w, 0) / total + (p.manualFactor || 0);
}

const MIN_MINUTES = 5;
const RESTORE_GAP_MINUTES = 15;

// Why a game does not count, or null when it counts.
// game.manual: added by hand (config extraGames), counts whatever the lobby name.
// game.noFeudal: set from the replay (tools/build_snapshot.py): nobody reached Feudal, an early drop that was remade.
export function skipReason(game, byProfile, cfg) {
  if (!game.manual && !(game.name || '').toLowerCase().includes(cfg.lobbyMatch)) return 'lobby name';
  if (game.started < cfg.seasonStart) return 'before season';
  if (cfg.seasonEnd && game.started >= cfg.seasonEnd) return 'after season';
  const sizes = game.teams.map((t) => t.length);
  const size = cfg.teamSize ?? 4;
  if (sizes.length !== 2 || sizes[0] !== size || sizes[1] !== size) return `not a ${size}v${size}`;
  const all = game.teams.flat();
  const listed = all.filter((p) => byProfile.has(p.id)).length;
  if (listed < cfg.minListedShare * all.length) return 'too many guests';
  const winners = game.teams.map((t) => t.some((p) => p.won === true));
  if (winners.filter(Boolean).length !== 1) return 'no result';
  if (game.finished && (new Date(game.finished) - new Date(game.started)) / 60000 < MIN_MINUTES) return 'too short';
  if (game.noFeudal) return 'nobody reached Feudal';
  return null;
}

// A game that dropped and was restored shows up twice (or more): same teams, same civs, same map, the restored
// one starting a few minutes after the first ended. Only the last one that counts is the real result.
// Returns a Map: id of a replaced game -> id of the game that replaces it. `sorted` is in start order.
const lineup = (g) => g.teams.map((t) => t.map((p) => `${p.id}:${p.civKey}`).sort().join(',')).sort().join('|');
export function restoredGames(sorted, counts) {
  const replaced = new Map();
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    const end = Date.parse(a.finished || a.started);
    const key = lineup(a);
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (Date.parse(b.started) - end > RESTORE_GAP_MINUTES * 60000) break;
      if (b.map === a.map && lineup(b) === key && counts(b)) { replaced.set(a.id, b.id); break; }
    }
  }
  return replaced;
}

// Replays all games in time order. Returns per-player state and per-game details.
export function computeLadder(players, games, cfg) {
  const byProfile = new Map();
  for (const p of players) for (const id of p.profileIds) byProfile.set(id, p.nickname);

  const ke = cfg.flatStart == null ? cfg.komunjaraElo : null;
  const state = new Map(players.map((p) => {
    const start = startRating(p, cfg);
    return [p.nickname, {
      nickname: p.nickname, player: p, start, rating: start, peak: start, settled: ke ? settledShare(p, ke) : null,
      wins: 0, losses: 0, streak: 0, bestStreak: 0, form: [], lastChange: null, lastPlayed: null,
      history: [{ t: cfg.seasonStart, r: start }],
    }];
  }));

  const counted = [];
  const sorted = [...games].sort((a, b) => a.started.localeCompare(b.started));
  const replaced = restoredGames(sorted, (g) => !skipReason(g, byProfile, cfg));
  for (const g of sorted) {
    if (skipReason(g, byProfile, cfg) || replaced.has(g.id)) continue;
    const nickOf = (p) => byProfile.get(p.id);
    const listed = g.teams.flat().filter(nickOf).map((p) => state.get(nickOf(p)).rating);
    const standIn = listed.reduce((s, r) => s + r, 0) / listed.length;
    const ratingOf = (p) => (nickOf(p) ? state.get(nickOf(p)).rating : standIn);
    const avg = g.teams.map((t) => t.reduce((s, p) => s + ratingOf(p), 0) / t.length);

    const detail = { ...g, avg, rows: [] };
    g.teams.forEach((team, i) => {
      const won = team.some((p) => p.won === true);
      const opp = avg[1 - i];
      for (const p of team) {
        const before = ratingOf(p);
        const effective = avg[i] + cfg.strengthSplit * (before - avg[i]);
        const expected = 1 / (1 + 10 ** ((opp - effective) / 400));
        let change = cfg.k * ((won ? 1 : 0) - expected);
        if (ke && nickOf(p)) {
          const s = state.get(nickOf(p));
          change *= pullShare(change, before, s.start, s.settled, ke);
        }
        detail.rows.push({ team: i, nickname: nickOf(p) || null, name: p.name, civ: p.civ, civKey: p.civKey, won, before, change, expected });
      }
    });
    for (const row of detail.rows) {
      if (!row.nickname) continue;
      const s = state.get(row.nickname);
      s.rating += row.change;
      s.peak = Math.max(s.peak, s.rating);
      if (row.won) { s.wins++; s.streak = s.streak > 0 ? s.streak + 1 : 1; }
      else { s.losses++; s.streak = s.streak < 0 ? s.streak - 1 : -1; }
      s.bestStreak = Math.max(s.bestStreak, s.streak);
      s.form.push(row.won ? 'W' : 'L');
      s.lastChange = row.change;
      s.lastPlayed = g.started;
      s.history.push({ t: g.started, r: s.rating });
    }
    counted.push(detail);
  }

  const table = [...state.values()].sort((a, b) => b.rating - a.rating);
  table.forEach((s, i) => { s.rank = i + 1; });
  return { table, counted };
}
