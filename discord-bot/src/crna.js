// Deksterova crna lista in Discord: /crna-lista upis | oprost | ponisti | stanje.
// Entries live in KV ('crna-lista'); the site reads them from GET /crna-lista.json (js/crna.js computes the standings).
// Only gosn Dekster (CRNA_LISTA_ADMINS in wrangler.toml) may write; anyone may look.
import { standings } from '../../js/crna.js';
import { SEED } from './crna-seed.js';

const KEY = 'crna-lista';

export async function loadList(env) {
  const raw = await env.STATE.get(KEY);
  return raw ? JSON.parse(raw) : SEED;
}
const saveList = (env, list) => env.STATE.put(KEY, JSON.stringify(list));

// GET /crna-lista.json for the site.
export async function listJson(env) {
  return new Response(JSON.stringify({ entries: await loadList(env), dekster: firstAdmin(env) }), {
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'max-age=30' },
  });
}

const admins = (env) => String(env.CRNA_LISTA_ADMINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const firstAdmin = (env) => admins(env)[0] || null;
function mayWrite(env, it) {
  return admins(env).includes(it.member?.user?.id ?? it.user?.id);
}

const num = (x) => x.toLocaleString('hr', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dana = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'dan' : 'dana'}`;
const md = (s) => String(s).replace(/[\\*_`~|[\]]/g, '\\$&');

// Our nicknames, for autocomplete and to write a name the way the ladder has it.
let nickCache = null;
async function nicknames(env) {
  if (!nickCache || Date.now() - nickCache.t > 10 * 60e3) {
    const r = await fetch(`${env.SITE}/data/players.json`);
    nickCache = { t: Date.now(), list: r.ok ? (await r.json()).players.map((p) => p.nickname) : [] };
  }
  return nickCache.list;
}
async function normalize(env, name, list) {
  const n = name.trim();
  const known = [...await nicknames(env), ...list.map((e) => e.player)];
  return known.find((k) => k.toLowerCase() === n.toLowerCase()) || n;
}

const json = (o) => new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json' } });
const say = (content, hidden = false) => json({ type: 4, data: { content, allowed_mentions: { parse: [] }, ...(hidden ? { flags: 64 } : {}) } });

// Autocomplete of the player option: our nicknames and names already on the list.
export async function crnaAutocomplete(env, it) {
  const sub = it.data.options?.[0];
  const focused = (sub?.options || []).find((o) => o.focused);
  const q = String(focused?.value || '').toLowerCase();
  const list = await loadList(env);
  const names = [...new Set([...list.map((e) => e.player), ...await nicknames(env)])];
  const hits = names.filter((n) => n.toLowerCase().includes(q)).sort((a, b) => a.toLowerCase().indexOf(q) - b.toLowerCase().indexOf(q) || a.localeCompare(b));
  return json({ type: 8, data: { choices: hits.slice(0, 25).map((n) => ({ name: n, value: n })) } });
}

// nqq as typed: '0,5', '0.5', '2' (text, because Discord's number field read '0,5' as 5). A number (the
// old number option) passes through. Not a number: NaN, and the command says so.
export const parseNqq = (v) => (v == null || v === '' ? null : typeof v === 'number' ? v
  : /^\s*\d+([.,]\d+)?\s*$/.test(String(v)) ? Number(String(v).trim().replace(',', '.')) : NaN);

export async function crnaCommand(env, it) {
  const sub = it.data.options?.[0];
  const opt = Object.fromEntries((sub?.options || []).map((o) => [o.name, o.value]));
  const site = `${env.LADDER_URL || env.SITE}#crna`;
  const list = await loadList(env);

  if (sub?.name === 'stanje') {
    const rows = standings(list).filter((s) => s.nqq > 0);
    if (!rows.length) return say('🕊️ Deksterova crna lista je prazna. Svima je oprošteno.');
    const lines = rows.map((s, i) => `${i + 1}. **${md(s.player)}** · ${num(s.nqq)} nqq · do oprosta ${dana(s.days)}`);
    return say(`🏴 **Deksterova crna lista**\n${lines.join('\n')}\n[Cijela lista](<${site}>)`);
  }
  if (!mayWrite(env, it)) return say('Na crnu listu upisuje samo gosn Dekster. Žalbe prima također on.', true);

  const by = it.member?.user?.username ?? it.user?.username ?? null;
  const at = new Date().toISOString();
  if (sub?.name === 'ponisti') {
    const last = list.at(-1);
    if (!last || String(last.id).startsWith('s')) return say('Nema novog upisa za poništiti.', true);
    await saveList(env, list.slice(0, -1));
    return say(`↩️ Poništen zadnji upis: **${md(last.player)}** ${last.nqq > 0 ? '+' : ''}${num(last.nqq)} nqq.`);
  }

  const player = await normalize(env, opt.igrac || '', list);
  if (!player) return say('Koji igrač?', true);
  if (sub?.name === 'upis') {
    const pain = !!opt.dusevna_bol;
    const given = parseNqq(opt.nqq);
    if (Number.isNaN(given)) return say(`"${md(String(opt.nqq))}" nije broj. Upiši npr. 0,5 ili 2. Za skidanje bodova je \`/crna-lista oprost\`.`, true);
    const nqq = Math.round(((given ?? 1) + (pain ? 0.5 : 0)) * 10) / 10;
    if (!(nqq > 0) || nqq > 20) return say('nqq mora biti između 0,1 i 20.', true);
    const note = [opt.razlog || 'Rage quit', pain ? 'duševna bol gosn Dekstera' : null].filter(Boolean).join(' + ');
    const next = [...list, { id: `${Date.now()}`, at, player, nqq, note, ...(pain ? { pain: true } : {}), by }];
    await saveList(env, next);
    const s = standings(next).find((x) => x.player === player);
    return say(`📛 **${md(player)}** je upisan na Deksterovu crnu listu: **+${num(nqq)} nqq** (${md(note)}).\nStanje: **${num(s.nqq)} nqq** · do oprosta **${dana(s.days)}**. [Crna lista](<${site}>)`);
  }
  if (sub?.name === 'oprost') {
    const before = standings(list).find((x) => x.player === player);
    if (!before || before.nqq <= 0) return say(`**${md(player)}** nije na crnoj listi, nema se što oprostiti.`, true);
    const want = parseNqq(opt.nqq) ?? 0.5;
    if (!(want > 0)) return say('nqq mora biti broj veći od 0, npr. 0,5.', true);
    const nqq = Math.min(want, before.nqq);
    const note = `Poseban oprost${opt.razlog ? `: ${opt.razlog}` : ''}`;
    const next = [...list, { id: `${Date.now()}`, at, player, nqq: -nqq, note, by }];
    await saveList(env, next);
    const s = standings(next).find((x) => x.player === player);
    return say(`🕊️ Poseban oprost gosn Dekstera: **${md(player)}** −${num(nqq)} nqq${opt.razlog ? ` (${md(opt.razlog)})` : ''}.\n${s.nqq > 0 ? `Stanje: **${num(s.nqq)} nqq** · do oprosta **${dana(s.days)}**.` : 'Potpuno oprošteno!'} [Crna lista](<${site}>)`);
  }
  return say('Nepoznata komanda.', true);
}
