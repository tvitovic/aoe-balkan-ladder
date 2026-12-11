// Rating engine. Pure functions, no DOM: runs in the browser and in Node (for checks).

// Uses the official elos frozen at the season start (p.start), not the daily-refreshed ones,
// so the ladder's starting point never moves.
export function startRating(p, cfg) {
  // Komunjara Elo: everyone starts from the same rating.
  if (cfg.flatStart != null) return cfg.flatStart;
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

// Why a game does not count, or null when it counts.
export function skipReason(game, byProfile, cfg) {
  if (!(game.name || '').toLowerCase().includes(cfg.lobbyMatch)) return 'lobby name';
  if (game.started < cfg.seasonStart) return 'before season';
  const sizes = game.teams.map((t) => t.length);
  const size = cfg.teamSize ?? 4;
  if (sizes.length !== 2 || sizes[0] !== size || sizes[1] !== size) return `not a ${size}v${size}`;
  const all = game.teams.flat();
  const listed = all.filter((p) => byProfile.has(p.id)).length;
  if (listed < cfg.minListedShare * all.length) return 'too many guests';
  const winners = game.teams.map((t) => t.some((p) => p.won === true));
  if (winners.filter(Boolean).length !== 1) return 'no result';
  if (game.finished && (new Date(game.finished) - new Date(game.started)) / 60000 < MIN_MINUTES) return 'too short';
  return null;
}

// Replays all games in time order. Returns per-player state and per-game details.
export function computeLadder(players, games, cfg) {
  const byProfile = new Map();
  for (const p of players) for (const id of p.profileIds) byProfile.set(id, p.nickname);

  const state = new Map(players.map((p) => {
    const start = startRating(p, cfg);
    return [p.nickname, {
      nickname: p.nickname, player: p, start, rating: start, peak: start,
      wins: 0, losses: 0, streak: 0, bestStreak: 0, form: [], lastChange: null, lastPlayed: null,
      history: [{ t: cfg.seasonStart, r: start }],
    }];
  }));

  const counted = [];
  const sorted = [...games].sort((a, b) => a.started.localeCompare(b.started));
  for (const g of sorted) {
    if (skipReason(g, byProfile, cfg)) continue;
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
        const change = cfg.k * ((won ? 1 : 0) - expected);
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
