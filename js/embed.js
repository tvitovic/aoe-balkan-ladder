// Embed mode: the ladder as a part of another page (the "Balkan tablica" page of aoebalkan.com).
// The host page has
//   <div id="ladder-app" class="ladder-app" data-lang="sh|en"> fallback text </div>
//   <link rel="stylesheet" href="<ladder>/css/embed.css?v=20261230152439">  <script type="module" src="<ladder>/js/embed.js?v=20261230152439">
// The ladder's markup has one source, index.html: this takes its tabs, panels, dialogs and credits
// (not its own site header, menu, page heading or skip link, which the host page has), puts them in
// the div and starts the app. Data and pictures still come from the ladder's folder (js/page.js).

const root = document.getElementById('ladder-app');
const base = new URL('../', import.meta.url);

// Relative links in the markup (pictures, the explainer) point into the ladder's folder.
function absolutize(scope) {
  for (const [sel, attr] of [['[src]', 'src'], ['[href]', 'href']]) {
    for (const el of scope.querySelectorAll(sel)) {
      const v = el.getAttribute(attr);
      if (v && !/^(#|[a-z][\w+.-]*:|\/\/)/i.test(v)) el.setAttribute(attr, new URL(v, base).href);
    }
  }
}

async function start() {
  const res = await fetch(new URL('index.html', base), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${res.status} index.html`);
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const tabs = doc.querySelector('nav.tabs');
  const main = doc.querySelector('main');
  if (!tabs || !main) throw new Error('ladder markup not found');

  // The host page has its own <main> and <footer>: the ladder's become plain blocks.
  const body = document.createElement('div');
  body.className = 'ladder-main';
  body.append(...main.childNodes);
  const parts = [tabs, body];
  const footer = doc.querySelector('body > footer');
  if (footer) {
    const credits = document.createElement('p');
    credits.className = 'ladder-credits';
    credits.append(...footer.childNodes);
    parts.push(credits);
  }
  for (const p of parts) absolutize(p);

  // Hidden (not removed from layout) until the app has translated and filled it: no flash of English.
  root.classList.add('is-loading');
  root.append(...parts);
  try {
    await import('./app.js?v=20261230152439');
  } catch (e) {
    for (const p of parts) p.remove();   // keep the host page's fallback text and link
    throw e;
  }
  root.querySelector('.ladder-fallback')?.remove();
  root.classList.remove('is-loading');
  root.setAttribute('aria-busy', 'false');

  // A shared link (#player=…, #game=…, #official, #how…) opens with the ladder in view, below the page heading.
  if (/^#(player|game|split|official|crew|real|how|season)/.test(location.hash)) root.scrollIntoView({ block: 'start' });
}

if (root) {
  start().catch((e) => {
    console.error(e);
    root.classList.remove('is-loading');
    root.setAttribute('aria-busy', 'false');
  });
}
