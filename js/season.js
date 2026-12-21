// Season countdown on the ranking page: days, hours, minutes and seconds to the end of the season
// (config komunjara.seasonEnd), a fuse that burns from the season's start to its end, and who leads.
// After the end it names the winner; first it waits a while for games that started before the end.
import { t, tn, int, locale } from './i18n.js?v=20261221142140';

const SETTLE = 2 * 3600e3;   // games started before the end may still be running: no winner until then
const DAY = 864e5;
const UNITS = [['{n} days', DAY], ['{n} hours', 3600e3], ['{n} minutes', 60e3], ['{n} seconds', 1e3]];
const ONE = ['{n} day', '{n} hour', '{n} minute', '{n} second'];

export const seasonPhase = (end, now) => (now < end ? 'running' : now < end + SETTLE ? 'settling' : 'done');

// el: the countdown's box. opts: { name, start, end (ms), table (best first), esc, avatar, now() }
export function renderSeason(el, opts) {
  const { name, start, end, table, esc, avatar, now = Date.now } = opts;
  clearInterval(el.timer);
  const phase = seasonPhase(end, now());
  const [first, second] = table.filter((s) => s.wins + s.losses > 0);
  const link = (s) => `<a class="plink" href="#player=${encodeURIComponent(s.nickname)}">${esc(s.nickname)}</a>`;
  el.hidden = false;
  el.className = `season ${phase}`;

  if (phase !== 'running') {
    el.innerHTML = phase === 'settling' || !first
      ? `<div class="season-text"><h3>${t('{season} is over', { season: esc(name) })}</h3><p>${t('Waiting for the last games to finish. The winner comes right after.')}</p></div>`
      : `<div class="season-win">${avatar(first.nickname)}<div><h3>${t('Winner of {season}', { season: esc(name) })}</h3>
          <b class="season-winner">${link(first)}</b><p>${t('{r} rating', { r: Math.round(first.rating) })} · ${first.wins}–${first.losses}</p></div></div>`;
    if (phase === 'settling') el.timer = setInterval(() => { if (seasonPhase(end, now()) === 'done') renderSeason(el, opts); }, 30e3);
    return;
  }

  const gap = first && second ? Math.round(first.rating) - Math.round(second.rating) : 0;
  const lead = !first ? '' : !second ? t('{a} leads', { a: link(first) })
    : gap ? tn(gap, '{a} leads, {n} point ahead of {b}', '{a} leads, {n} points ahead of {b}', { a: link(first), b: link(second) })
      : t('{a} and {b} are level at the top', { a: link(first), b: link(second) });
  // The end is midnight in Belgrade, so the last day is named in that time zone for everyone.
  const last = new Date(end - 1000).toLocaleDateString(locale, { day: 'numeric', month: 'long', timeZone: 'Europe/Belgrade' });
  el.innerHTML = `
    <div class="season-text"><h3>${t('{season} ends in', { season: esc(name) })}</h3><p>${lead}</p></div>
    <div class="season-clock" role="timer">${UNITS.map(() => '<div class="season-unit"><b></b><span></span></div>').join('')}</div>
    <div class="season-fuse" aria-hidden="true"><i></i></div>
    <p class="season-note">${t('The winner is announced when {date} runs out, at midnight CET.', { date: last })}</p>`;
  const cells = [...el.querySelectorAll('.season-unit')].map((u) => [u.querySelector('b'), u.querySelector('span')]);
  const fuse = el.querySelector('.season-fuse');
  const set = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const tick = () => {
    const ms = end - now();
    if (ms <= 0) { renderSeason(el, opts); return; }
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
  tick();
  el.timer = setInterval(tick, 1000);
}
