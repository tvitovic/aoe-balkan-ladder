// Deksterova crna lista: who quit a game without asking gosn Dekster first.
// Entries (the Discord bot keeps them, /crna-lista): { id, at, player, nqq, note?, pain?, quitAt?, by? }
//   quitAt: date of the quit when it differs from `at` (null: not known)
//   nqq > 0: a quit (1 nqq, +0.5 "za duševnu bol gosn Dekstera" when pain), nqq < 0: forgiveness.
// Every midnight in Zagreb a player loses 0.1 nqq, never below 0. At 0 the player is forgiven.
// Shared by the site (js/app.js) and the bot (discord-bot).

const DAY = 864e5;
const zagreb = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zagreb', year: 'numeric', month: '2-digit', day: '2-digit' });
// Day number of a moment in Zagreb time (days since 1970-01-01).
export const zagrebDay = (t) => {
  const [y, m, d] = zagreb.format(new Date(t)).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
};
export const dayToDate = (day) => new Date(day * DAY).toISOString().slice(0, 10);

// Standing of every player with entries, at `now`. Balances in tenths of nqq (no float drift).
// { player, nqq, days (until forgiven), months (full months until forgiven), decayed (nqq),
//   lastQuit (date of the last quit or null), total (nqq ever got), quits, forgivenOn (date when 0, or null),
//   last (latest entry of the player) }
export function standings(entries, now = Date.now()) {
  const by = new Map();
  const today = zagrebDay(now);
  const decay = (p, day) => {
    const d = Math.min(p.tenths, Math.max(0, day - p.day));
    if (d && d === p.tenths) p.zeroDay = p.day + d;
    p.tenths -= d;
    p.decayed += d;
    p.day = Math.max(p.day, day);
  };
  for (const e of [...entries].sort((a, b) => a.at.localeCompare(b.at))) {
    const day = zagrebDay(e.at);
    let p = by.get(e.player);
    if (!p) by.set(e.player, (p = { player: e.player, tenths: 0, day, decayed: 0, total: 0, quits: 0, lastQuit: null, zeroDay: null, last: null }));
    decay(p, day);
    const add = Math.round(e.nqq * 10);
    p.tenths = Math.max(0, p.tenths + add);
    if (add > 0) { p.total += add; p.quits += e.quits ?? 1; p.lastQuit = e.quitAt !== undefined ? e.quitAt : e.at.slice(0, 10); p.zeroDay = null; }
    else if (p.tenths === 0 && p.zeroDay == null) p.zeroDay = day;
    p.last = e;
  }
  const out = [];
  for (const p of by.values()) {
    decay(p, today);
    out.push({
      player: p.player,
      nqq: p.tenths / 10,
      days: p.tenths,
      months: Math.floor(p.tenths / 30),
      decayed: p.decayed / 10,
      total: p.total / 10,
      quits: p.quits,
      lastQuit: p.lastQuit,
      forgivenOn: p.tenths === 0 && p.zeroDay != null ? dayToDate(p.zeroDay) : null,
      last: p.last,
    });
  }
  return out.sort((a, b) => b.nqq - a.nqq || a.player.localeCompare(b.player));
}

// Days since a date (YYYY-MM-DD) in Zagreb time.
export const daysSince = (date, now = Date.now()) => zagrebDay(now) - Date.parse(date) / DAY;
