// Language: Serbo-Croatian ('sh', ijekavian, Latin script, as on aoebalkan.com/sh) or English ('en').
// The English text is the key: t('Games') gives 'Mečevi' in sh, 'Games' in en.
// Choice: ?lang=sh|en in the URL (saved), else the saved choice, else English.
// Embedded in aoebalkan.com: the host page's language (data-lang), nothing read from or saved to the URL or storage.
import SH from './i18n-sh.js?v=20261213223023';
import { root, embedded, asset } from './page.js?v=20261213223023';

const STORE = 'ladder-lang';

function pickLang() {
  if (embedded) return root.dataset.lang === 'sh' ? 'sh' : 'en';
  let q = null, saved = null;
  try { q = new URLSearchParams(location.search).get('lang'); } catch { /* no URL */ }
  if (q === 'sh' || q === 'en') {
    try { localStorage.setItem(STORE, q); } catch { /* private mode */ }
    return q;
  }
  try { saved = localStorage.getItem(STORE); } catch { /* private mode */ }
  return saved === 'sh' || saved === 'en' ? saved : 'en';
}

export const lang = pickLang();
export const locale = lang === 'sh' ? 'sr-Latn' : 'en-GB';
if (embedded) root.lang = lang === 'sh' ? 'sr-Latn' : 'en';
else document.documentElement.lang = lang === 'sh' ? 'sr-Latn' : 'en';

const dev = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const warned = new Set();
const missing = (key) => { if (dev && !warned.has(key)) { warned.add(key); console.warn(`i18n: no Serbian text for "${key}"`); } };
const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : s);
// A key may carry a context after '|' (same English, different Serbian): 'first at {t}|tower'.
const english = (key) => key.split('|')[0];

export function t(key, vars) {
  let s = english(key);
  if (lang === 'sh') {
    const v = SH[key];
    if (typeof v === 'string') s = v; else missing(key);
  }
  return fill(s, vars);
}

// Serbian plural form: 0 = one (1, 21, 31…), 1 = few (2–4, 22–24…), 2 = many (0, 5–20, 25…).
export function srPlural(n) {
  const a = Math.abs(Math.trunc(Number(n))), m10 = a % 10, m100 = a % 100;
  if (m10 === 1 && m100 !== 11) return 0;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 1;
  return 2;
}

// Counted text: tn(5, '{n} game', '{n} games') -> '5 games' / '5 mečeva'.
// With one English form only, tn(n, '{n} games', vars), English stays the same for every n.
// The Serbian entry sits under the (plural) English key as [one, few, many].
export function tn(n, one, many, vars = {}) {
  if (typeof many !== 'string') { vars = many || {}; many = one; }
  const v = { n, ...vars };
  if (lang === 'sh') {
    const forms = SH[many];
    if (Array.isArray(forms)) return fill(forms[srPlural(n)], v);
    missing(many);
  }
  return fill(english(n === 1 ? one : many), v);
}

// Numbers: num(1.25, 1) = '1.3' (en) / '1,3' (sh), no thousands grouping, like toFixed.
// int(12345) = '12,345' (en) / '12.345' (sh), like toLocaleString.
export const num = (v, digits = 0) => {
  const s = Number(v).toFixed(digits);
  return lang === 'sh' ? s.replace('.', ',') : s;
};
export const int = (v) => Math.round(v).toLocaleString(lang === 'sh' ? locale : 'en');

// English-only versions: player types, achievements and replay/match statistics stay in English
// in both languages, because they use the game's own (English) terms.
export const tEn = (key, vars) => fill(english(key), vars);
export function tnEn(n, one, many, vars = {}) {
  if (typeof many !== 'string') { vars = many || {}; many = one; }
  return fill(english(n === 1 ? one : many), { n, ...vars });
}
export const numEn = (v, digits = 0) => Number(v).toFixed(digits);
export const intEn = (v) => Math.round(v).toLocaleString('en');

// ---------- Static page: header, tabs, table heads, footer ----------
const SITE = 'https://aoebalkan.com';
const SH_PATHS = { '/en': '/sh', '/en/about': '/sh/o-nama', '/en/tournaments': '/sh/turniri', '/en/players': '/sh/igraci', '/en/statistics': '/sh/statistika' };

function translateText(root) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (/^(SCRIPT|STYLE)$/.test(n.parentNode?.nodeName) || n.parentNode?.closest?.('[data-lang="en"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const node of nodes) {
    // Leading icons and punctuation stay ("⚔ Ranking" -> "⚔ Rang lista"); whitespace inside is folded.
    const m = node.nodeValue.match(/^([\s\p{P}\p{S}️]*)([\s\S]*?)(\s*)$/u);
    const core = m[2].replace(/\s+/g, ' ');
    if (core && typeof SH[core] === 'string') node.nodeValue = m[1] + SH[core] + m[3];
  }
  for (const attr of ['title', 'aria-label', 'alt', 'placeholder']) {
    for (const el of root.querySelectorAll(`[${attr}]`)) {
      if (el.closest('[data-lang="en"]')) continue;
      const v = el.getAttribute(attr).replace(/\s+/g, ' ').trim();
      if (typeof SH[v] === 'string') el.setAttribute(attr, SH[v]);
    }
  }
}

export function applyStatic() {
  if (embedded) {
    // The host page owns its header, menu, language links and title: only the ladder's own markup changes.
    if (lang === 'sh') translateText(root);
    explainerPicture(root);
    return;
  }
  // SH / EN switch: same page and same #hash, other language (the page reloads).
  for (const a of document.querySelectorAll('.site-lang a, .site-menu__lang a')) {
    const code = a.textContent.trim().toLowerCase() === 'sh' ? 'sh' : 'en';
    const href = () => `${location.pathname}?lang=${code}${location.hash}`;
    a.href = href();
    if (code === lang) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    a.addEventListener('click', () => { a.href = href(); });
  }
  if (lang === 'sh') {
    for (const a of document.querySelectorAll(`a[href^="${SITE}/en"]`)) {
      const path = a.getAttribute('href').slice(SITE.length);
      if (SH_PATHS[path]) a.href = SITE + SH_PATHS[path];
    }
    translateText(document.body);
    document.title = t(document.title);
    const desc = document.querySelector('meta[name="description"]');
    if (desc) desc.content = t(desc.content);
  }
  explainerPicture(document);
  document.documentElement.classList.remove('i18n-wait');
}

// The Komunjara Elo explainer picture (link and modal) has its own Serbian version, from the ladder's folder.
function explainerPicture(scope) {
  const file = lang === 'sh' ? 'img/komunjara-elo-explained-sh.png' : 'img/komunjara-elo-explained.png';
  for (const el of scope.querySelectorAll('img[src$="img/komunjara-elo-explained.png"], a[href$="img/komunjara-elo-explained.png"]')) {
    el.setAttribute(el.tagName === 'A' ? 'href' : 'src', embedded ? asset(file) : file);
  }
}
