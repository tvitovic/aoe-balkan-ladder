// Team split: pure functions (browser and Node).

export function expectedWin(avgA, avgB) {
  return 1 / (1 + 10 ** ((avgB - avgA) / 400));
}

// All ways to split players into two teams (sizes floor/ceil of n/2), best first,
// keeping the two strongest players apart.
// players: [{ key, rating }]. Mirror splits are counted once.
export function rankSplits(players) {
  const n = players.length;
  if (n < 2) return [];
  const size = Math.floor(n / 2);
  const out = [];
  const pick = (start, chosen) => {
    if (chosen.length === size) {
      // Count each split once: player 0 is always on team A when teams are the same size.
      if (n % 2 === 0 && !chosen.includes(0)) return;
      const a = chosen.map((i) => players[i]);
      const b = players.filter((_, i) => !chosen.includes(i));
      const avg = (t) => t.reduce((s, p) => s + p.rating, 0) / t.length;
      const avgA = avg(a), avgB = avg(b);
      out.push({ a, b, avgA, avgB, diff: Math.abs(avgA - avgB), winA: expectedWin(avgA, avgB) });
      return;
    }
    for (let i = start; i < n; i++) pick(i + 1, [...chosen, i]);
  };
  pick(0, []);
  for (const s of out) {
    // Show the stronger side first so options read the same way.
    if (s.avgB > s.avgA) Object.assign(s, { a: s.b, b: s.a, avgA: s.avgB, avgB: s.avgA, winA: 1 - s.winA });
    s.a.sort((x, y) => y.rating - x.rating);
    s.b.sort((x, y) => y.rating - x.rating);
  }
  // The two strongest known players (not guests) are never on the same team, when 4+ players.
  const top = n >= 4 ? players.filter((p) => !p.guest).sort((x, y) => y.rating - x.rating).slice(0, 2) : [];
  const apart = (s) => top.length < 2 || s.a.includes(top[0]) !== s.a.includes(top[1]);
  // Guests are interchangeable: two splits that only swap guests are the same option.
  const sig = (t) => t.map((p) => (p.guest ? 'guest' : p.key)).sort().join(',');
  const seen = new Set();
  return out.filter(apart).sort((x, y) => x.diff - y.diff).filter((s) => {
    const k = [sig(s.a), sig(s.b)].sort().join('|');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Lobby id from whatever was pasted: aoe2de://0/526495210, a web link with the id, or the bare number.
export function parseLobbyId(text) {
  const nums = String(text || '').match(/\d{6,}/g);
  return nums ? Number(nums[nums.length - 1]) : null;
}
