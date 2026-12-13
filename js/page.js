// Where the ladder runs: its own page (index.html on GitHub Pages) or embedded in another page
// (aoebalkan.com: <div id="ladder-app" data-lang="sh"> plus js/embed.js, which fills that div).
// Everything the ladder loads (data, pictures) comes from the ladder's own folder, never the host page.

export const root = document.getElementById('ladder-app');   // null on the ladder's own page
export const embedded = !!root;

// 'data/games.json' -> full URL in the ladder's folder (same as the relative path on its own page).
const BASE = new URL('../', import.meta.url);
export const asset = (path) => new URL(path, BASE).href;

// Browser tab title. Embedded, the host page's own title stays and the view is put in front of it.
const hostTitle = document.title;
export function setTitle(view, ownTitle) {
  document.title = embedded ? (view ? `${view} · ${hostTitle}` : hostTitle) : (view ? `${view} · AoE Balkan Ladder` : ownTitle);
}

// A profile or game page opens at its top: the top of the page, or embedded, the top of the ladder
// (CSS scroll-margin keeps it below the host page's sticky header).
export function scrollToTop() {
  if (embedded) root.scrollIntoView({ behavior: 'smooth', block: 'start' });
  else scrollTo({ top: 0, behavior: 'smooth' });
}
