// The season's box on the ranking page. While a season with an end runs: a countdown to it (days to seconds),
// a fuse that burns from start to end, and who leads. After the end, first a wait for games that started before
// it, then the podium. A season that has just begun: an opening line and the winner of the one before.
// Also the season's notable achievements (renderFeats), shown with the podium.
import { seasonFeats } from './feats.js?v=20261230152439';
import { t, tn, int, locale } from './i18n.js?v=20261230152439';

const SETTLE = 2 * 3600e3;   // games started before the end may still be running: no winner until then
const DAY = 864e5;
const UNITS = [['{n} days', DAY], ['{n} hours', 3600e3], ['{n} minutes', 60e3], ['{n} seconds', 1e3]];
const ONE = ['{n} day', '{n} hour', '{n} minute', '{n} second'];

// Ends of seasons whose winner the Discord bot has already announced (the last game is in): no more waiting.
const declared = new Set();
export const declareSeason = (end) => { if (declared.has(end)) return false; declared.add(end); return true; };
export const seasonPhase = (end, now) => (now < end ? 'running' : now < end + SETTLE && !declared.has(end) ? 'settling' : 'done');

const NEW_FOR = 21 * DAY;    // how long a season counts as new and the last winner is shown above its table

const linkTo = (esc) => (nick) => `<a class="plink" href="#player=${encodeURIComponent(nick)}">${esc(nick)}</a>`;

// Podium: second, first, third, as people stand on one.
function podium(name, table, esc, avatar) {
  const link = linkTo(esc), three = table.slice(0, 3);
  const step = (s, place) => `<li class="step p${place}"><div class="who">${place === 1 ? '<span class="crown" aria-hidden="true">♛</span>' : ''}${avatar(s.nickname)}
      <b>${link(s.nickname)}</b><span class="score"><strong>${Math.round(s.rating)}</strong> · ${s.wins}–${s.losses}</span></div><div class="block"><span>${place}</span></div></li>`;
  return `<h3>${t('Winner of {season}', { season: esc(name) })}</h3>
    <ol class="podium" aria-label="${t('{season}: final podium', { season: esc(name) })}">${three.map((s, i) => step(s, i + 1)).join('')}</ol>`;
}

// "X leads, 12 points ahead of Y"
function lead(first, second, link) {
  const gap = second ? Math.round(first.rating) - Math.round(second.rating) : 0;
  return !second ? t('{a} leads', { a: link(first) })
    : gap ? tn(gap, '{a} leads, {n} point ahead of {b}', '{a} leads, {n} points ahead of {b}', { a: link(first), b: link(second) })
      : t('{a} and {b} are level at the top', { a: link(first), b: link(second) });
}

// el: the box. opts: { name, start, end (ms or null), table (listed players, best first), games (counted so far),
//   startRating, next (name of the season after), previous ({ name, end, href, table }), onEnd (called when the
//   countdown runs out), esc, avatar, now() }
export function renderSeason(el, opts) {
  const { name, start, end, table, esc, avatar, now = Date.now } = opts;
  clearInterval(el.timer);
  const again = () => renderSeason(el, opts);
  const phase = end == null ? 'open' : seasonPhase(end, now());
  const [first, second] = table;
  const link = (s) => linkTo(esc)(s.nickname);
  el.hidden = false;
  el.className = `season ${phase}`;

  if (phase === 'open') {
    const prev = opts.previous;
    if (now() - start > NEW_FOR) { el.hidden = true; el.innerHTML = ''; return; }
    const known = prev && seasonPhase(prev.end, now()) === 'done' && prev.table[0];
    el.innerHTML = `<div class="season-text"><h3>${t('{season} has begun', { season: esc(name) })}</h3>
        <p>${opts.games ? (first ? lead(first, second, link) : '') : t('Everyone is back at {r}. The first games decide who takes the lead.', { r: opts.startRating })}</p></div>
      ${!prev ? '' : known ? `<div class="season-last">${avatar(known.nickname)}<div><p>${t('{season} was won by {a}', { season: esc(prev.name), a: link(known) })}</p>
          <a href="${prev.href}">${t('See the podium and the final table')}</a></div></div>`
    : `<p class="season-note">${t('{season} is over. The winner is announced as soon as the last games finish.', { season: esc(prev.name) })}</p>`}`;
    if (prev && !known) el.timer = setInterval(() => { if (seasonPhase(prev.end, now()) === 'done') again(); }, 30e3);
    return;
  }
  if (phase !== 'running') {
    el.innerHTML = phase === 'settling' || !first
      ? `<div class="season-text"><h3>${t('{season} is over', { season: esc(name) })}</h3><p>${t('Waiting for the last games to finish. The winner comes right after.')}</p></div>`
      : podium(name, table, esc, avatar);
    if (phase === 'settling') el.timer = setInterval(() => { if (seasonPhase(end, now()) === 'done') opts.onEnd(); }, 30e3);
    return;
  }

  // The end is midnight in Belgrade, so the last day is named in that time zone for everyone.
  const last = new Date(end - 1000).toLocaleDateString(locale, { day: 'numeric', month: 'long', timeZone: 'Europe/Belgrade' });
  el.innerHTML = `
    <div class="season-text"><h3>${t('{season} ends in', { season: esc(name) })}</h3><p>${first ? lead(first, second, link) : ''}</p></div>
    <div class="season-clock" role="timer">${UNITS.map(() => '<div class="season-unit"><b></b><span></span></div>').join('')}</div>
    <div class="season-fuse" aria-hidden="true"><i></i></div>
    <p class="season-note">${t('The winner is announced when {date} runs out, at midnight CET.', { date: last })}${opts.next ? ` ${t('Right after that {next} starts, everyone from {r}.', { next: esc(opts.next), r: opts.startRating })}` : ''}</p>`;
  const cells = [...el.querySelectorAll('.season-unit')].map((u) => [u.querySelector('b'), u.querySelector('span')]);
  const fuse = el.querySelector('.season-fuse');
  const set = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const tick = () => {
    const ms = end - now();
    if (ms <= 0) { clearInterval(el.timer); opts.onEnd(); return; }
    let left = Math.ceil(ms / 1000) * 1000;
    UNITS.forEach(([key, size], i) => {
      const n = Math.floor(left / size);
      left -= n * size;
      set(cells[i][0], i ? String(n).padStart(2, '0') : int(n));
      set(cells[i][1], tn(n, ONE[i], key).replace(/^\S+\s/, ''));   // the word only: the number is above it
    });
    fuse.style.setProperty('--burnt', `${Math.min(100, Math.max(0, (100 * (now() - start)) / (end - start))).toFixed(2)}%`);
    el.classList.toggle('final', ms < DAY);
  };
  el.timer = setInterval(tick, 1000);
  tick();
}

// ---------- Notable achievements of a finished season (js/feats.js) ----------
// el: the achievements' box; dlg: the window with one achievement's list.
export function renderFeats(el, dlg, opts) {
  el.hidden = !opts;
  if (!opts) { el.innerHTML = ''; if (dlg.open) dlg.close(); return; }
  const { name, table, counted, esc } = opts;
  const known = new Set(counted.flatMap((g) => g.rows.map((r) => r.nickname).filter(Boolean)));
  const names = (who) => who.map((n) => (known.has(n) ? linkTo(esc)(n) : esc(n))).join(', ');
  const text = (r) => `${esc(r.text)}${r.game ? ` · <a href="#game=${r.game}">Game</a>` : ''}`;
  const feats = seasonFeats(table, counted);
  // Holders level at the top share it.
  const first = (f) => f.list.filter((r) => !r.game && r.value === f.list[0].value).flatMap((r) => r.who);
  el.innerHTML = `<h2 class="section-title">${esc(name)}: Notable Achievements</h2>
    <ul class="feat-list">${feats.map((f, i) => `<li><span class="feat-icon" aria-hidden="true">${f.icon}</span><div><h4>${f.title}</h4>
      <p class="feat-who">${names(f.list[0].game || f.list[0].who.length > 1 ? f.list[0].who : first(f))}</p><p>${text(f.list[0])}</p>
      ${f.list.length > 1 ? `<button type="button" class="feat-more" data-i="${i}" aria-label="${f.title}: top ${f.list.length}">Top ${f.list.length}</button>` : ''}</div></li>`).join('')}</ul>`;
  el.onclick = (e) => {
    const b = e.target.closest('.feat-more');
    if (!b) return;
    const f = feats[b.dataset.i];
    dlg.setAttribute('aria-label', `${name}: ${f.title}`);
    dlg.innerHTML = `<div class="feat-box"><button type="button" class="feat-close" aria-label="Close">✕</button>
      <h3><span aria-hidden="true">${f.icon}</span> ${f.title}</h3><p class="feat-note">${esc(name)} · ${f.note}</p>
      <ol>${f.list.map((r) => `<li value="${1 + f.list.findIndex((x) => x.value === r.value)}"><b>${names(r.who)}</b><span>${text(r)}</span></li>`).join('')}</ol></div>`;
    dlg.showModal();
  };
  // Closes with the button, a click outside the box, or by following a link from the list (Esc is built in).
  dlg.onclick = (e) => { if (e.target === dlg || e.target.closest('.feat-close, a')) dlg.close(); };
}
