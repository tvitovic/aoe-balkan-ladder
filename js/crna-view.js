// "Crna lista" tab: Deksterova crna lista, kept by the Discord bot (/crna-lista) and read from its endpoint
// (config crnaListaUrl). In Croatian in both site languages, as gosn Dekster wrote it.
import { standings, daysSince } from './crna.js?v=20261218140138';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (x) => x.toLocaleString('hr', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dana = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'dan' : 'dana'}`;
const datum = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('hr', { day: 'numeric', month: 'long', timeZone: 'Europe/Zagreb' });
function prijavljeno(date) {
  if (!date) return '<span class="cl-muted">Nije zabilježeno</span>';
  const n = daysSince(date);
  return n <= 0 ? 'Prijavljeno danas' : n === 1 ? 'Prijavljeno jučer' : `Prijavljeno prije ${dana(n)}`;
}

let data = null;
export async function loadCrna(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`crna lista ${r.status}`);
  data = await r.json();
  return data;
}

// Standing of one player (for the profile), or null.
export const crnaOf = (nick) => (data ? standings(data.entries).find((s) => s.player === nick && s.nqq > 0) || null : null);

export function renderCrna(el, known) {
  if (!data) { el.innerHTML = '<p class="sub">Crna lista se učitava…</p>'; return; }
  const all = standings(data.entries);
  const latest = data.entries.reduce((a, e) => (!a || e.at > a.at ? e : a), null);
  const plink = (n) => (known.has(n) ? `<a class="plink" href="#player=${encodeURIComponent(n)}">${esc(n)}</a>` : esc(n));
  const moli = data.dekster ? `https://discord.com/users/${data.dekster}` : null;
  const active = all.filter((s) => s.nqq > 0);
  const forgiven = all.filter((s) => s.nqq === 0).sort((a, b) => (b.forgivenOn || '').localeCompare(a.forgivenOn || ''));
  const pardons = data.entries.filter((e) => e.nqq < 0).sort((a, b) => b.at.localeCompare(a.at));
  const pardonOf = (s) => data.entries.filter((e) => e.player === s.player && e.nqq < 0).reduce((t, e) => t - e.nqq, 0);

  const row = (s) => {
    const isLast = latest && s.last === latest;
    const pain = s.last?.pain && s.last.nqq > 0;
    const pardon = pardonOf(s);
    return `<tr class="${isLast ? 'cl-last' : ''}">
      <td class="cl-name">${isLast ? `<span class="cl-tag">Zadnji upis: ${latest.nqq > 0 ? '+' : '−'}${num(Math.abs(latest.nqq)).replace(',0', '')}</span>` : ''}${plink(s.player)}</td>
      <td class="cl-when">${prijavljeno(s.lastQuit)}</td>
      <td class="cl-num">${dana(s.days)}</td>
      <td class="cl-num">${s.months}</td>
      <td class="cl-num">${s.decayed ? `−${num(s.decayed)}` : '0'}</td>
      <td class="cl-total"><b>${num(s.nqq)}</b> <small>nqq</small>${pain ? '<sup>*</sup>' : ''}</td>
      <td class="cl-act">${pardon ? `<span class="cl-pardoned">Oprošteno ${num(pardon)} nqq</span>` : moli ? `<a class="cl-btn" href="${moli}" target="_blank" rel="noopener">Moli za oprost</a>` : ''}</td>
    </tr>`;
  };

  el.innerHTML = `
    <div class="panel-head"><div>
      <h2>Deksterova crna lista</h2>
      <p class="sub">Tko je quittao, a da nije pitao? Tko se zamjerio gosn Deksteru? Tko je najslabija karika?</p>
    </div></div>
    <div class="cl-paper">
      <div class="cl-head"><h3>Zapisnik o nestanku iz lobbyja</h3><span class="cl-stamp">Nije pitao</span></div>
      ${active.length ? `<div class="table-wrap"><table class="cl-table">
        <thead><tr><th>Igrač</th><th>Od zadnjeg rage quita</th><th class="cl-num">Do oprosta</th><th class="cl-num">Puni mjeseci do oprosta</th><th class="cl-num">Decay</th><th class="cl-num">Ukupno</th><th class="cl-act">Moli za oprost</th></tr></thead>
        <tbody>${active.map(row).join('')}</tbody></table></div>` : '<p class="cl-empty">🕊️ Lista je prazna. Svima je oprošteno.</p>'}
      <div class="cl-notes">
        <p><b>nqq</b> – no question quit</p>
        <p>Svake ponoći po zagrebačkom vremenu: −0,1 nqq, najmanje do nule.</p>
        <p>* 1 nqq za rage quit + 0,5 nqq za duševnu bol gosn Dekstera.</p>
        ${pardons.map((e) => `<p class="cl-pardon"><b>Poseban oprost · ${datum(e.at.slice(0, 10))}:</b> ${plink(e.player)}, ${num(-e.nqq)} nqq${e.note && e.note !== 'Poseban oprost' ? ` (${esc(e.note.replace(/^Poseban oprost:?\s*/, ''))})` : ''}.</p>`).join('')}
        <p class="cl-sign">Žalbe prima gosn Dekster. Samo prvo pitaj smiješ li otići.</p>
      </div>
    </div>
    ${forgiven.length ? `<div class="cl-paper cl-forgiven">
      <div class="cl-head"><h3>Oprošteno</h3><span class="cl-stamp cl-stamp-ok">Oprost istekao</span></div>
      <div class="table-wrap"><table class="cl-table">
        <thead><tr><th>Igrač</th><th>Oprošteno</th><th class="cl-num">Ukupno nqq ikad</th></tr></thead>
        <tbody>${forgiven.map((s) => `<tr><td class="cl-name">${plink(s.player)}</td><td class="cl-when">${s.forgivenOn ? datum(s.forgivenOn) : '–'}</td><td class="cl-num">${num(s.total)}</td></tr>`).join('')}</tbody>
      </table></div>
      <p class="cl-sign">Čista prošlost, ali gosn Dekster pamti.</p>
    </div>` : ''}`;
}
