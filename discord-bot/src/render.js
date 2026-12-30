// Discord messages for one Balkan lobby. Pure functions: the same message is edited as the lobby
// fills, the game starts and the result comes in.

const ORANGE = 0xe67e22, RED = 0x8a1c1c, GREEN = 0x2e7d32, GREY = 0x7f8c8d;
const r0 = Math.round;
const ts = (iso, f = 't') => `<t:${Math.floor(Date.parse(iso) / 1000)}:${f}>`;
// Discord markdown: names like "[BLKN] uux" must not turn into links or formatting.
const md = (s) => String(s ?? '').replace(/([\\*_`~|>[\]()#-])/g, '\\$1');
const pct = (x) => `${r0(x * 100)}%`;

import EMOJI from './emojis.js';

// Player name linking to the player's profile on the ladder (guests: their aoe2companion page).
// L = { profile } base URL of the ladder page, or null for plain names.
const urlPart = (s) => encodeURIComponent(s).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
// Inside link text Discord shows most backslash escapes literally ("\\|"): escape only what would
// change the formatting there (bold/italic/strike/code, the link brackets) and break up "||" (spoiler).
const mdLink = (s) => String(s ?? '').replace(/([\\*_`~[\]])/g, '\\$1').replace(/\|\|/g, '|\u200b|');
const who = (p, L) => {
  if (!L) return p.nick ? `**${md(p.nick)}**` : `${md(p.name)} *(gost)*`;
  return p.nick
    ? `[**${mdLink(p.nick)}**](${L.profile}#player=${urlPart(p.nick)})`
    : `[${mdLink(p.name)}](https://www.aoe2companion.com/players/${p.profileId}) *(gost)*`;
};
export const mdName = md;
export const playerLink = (nick, page) => who({ nick }, { profile: page });
// Embed field values are capped at 1024 characters: links (long URLs) are dropped when they do not fit.
const fieldValue = (build, L) => {
  const v = build(L);
  return v.length <= 1024 ? v : build(null).slice(0, 1024);
};

// Player colour and civ icon: the bot's application emojis (emojis.mjs), plain circles until they are uploaded.
const COLOR_HEX = ['#405BFF', '#FF0000', '#00FF00', '#FFFF00', '#00FFFF', '#FF57B3', '#797979', '#FF9600'];
const COLOR_PLAIN = ['🔵', '🔴', '🟢', '🟡', '🩵', '🟣', '⚪', '🟠'];
const emoji = (name) => (EMOJI[name] ? `<:${name}:${EMOJI[name]}>` : '');
const colorDot = (hex) => {
  const i = COLOR_HEX.indexOf(String(hex || '').toUpperCase());
  return i < 0 ? '' : `${emoji(`p${i + 1}`) || COLOR_PLAIN[i]} `;
};
const civIcon = (key) => (key && emoji(key) ? `${emoji(key)} ` : '');

function splitFields(split, L) {
  if (!split?.options?.length) return [];
  return split.options.map((o, i) => ({
    name: `⚖️ Opcija ${'AB'[i]} · ${pct(o.winA)} – ${pct(1 - o.winA)} · razlika ${r0(o.diff)}`,
    value: fieldValue((l) => `**Tim 1** (Ø ${r0(o.avgA)}): ${o.a.map((p) => who(p, l)).join(', ')}\n**Tim 2** (Ø ${r0(o.avgB)}): ${o.b.map((p) => who(p, l)).join(', ')}`, L),
  }));
}

// Which proposed option the teams in the started game match, if any.
function playedOption(split, teams) {
  if (!split?.options?.length || teams.length !== 2) return null;
  const key = (list) => list.map((p) => p.profileId).sort().join(',');
  const real = teams.map(key).sort().join('|');
  const i = split.options.findIndex((o) => [key(o.a), key(o.b)].sort().join('|') === real);
  return i < 0 ? null : 'AB'[i];
}

// The game-stats link shows only once the replay stats are in the message (before that the site page is empty too).
// Team split only for a full lobby (all 8 players in).
export const SPLIT_AT = 8;
// Buttons under the message. join: page that opens AoE2 straight into the lobby (Discord link buttons
// take only http(s) links, so the aoe2de:// link goes through the bot's /join/<id> page).
const linkRow = (site, id, phase, stats = false, canSplit = false, join = null) => ({
  type: 1,
  components: [
    ...(phase === 'lobby' && join ? [{ type: 2, style: 5, label: 'Uđi u lobi', url: `${join}/join/${id}`, emoji: { name: '🎮' } }] : []),
    ...(phase === 'lobby' && canSplit ? [{ type: 2, style: 1, custom_id: `split:${id}`, label: 'Split teams', emoji: { name: '⚖️' } }] : []),
    ...(phase === 'lobby' ? [{ type: 2, style: 2, custom_id: `refresh:${id}`, label: 'Osvježi', emoji: { name: '🔄' } }] : []),
    ...(phase === 'done' && stats
      ? [{ type: 2, style: 5, label: 'Statistika partije', url: `${site}#game=${id}` }, { type: 2, style: 5, label: 'Tablica sezone', url: site }]
      : [{ type: 2, style: 5, label: 'Tablica', url: site }]),
  ],
});

// profile: base URL of the ladder page whose #player=<nickname> opens a profile (the new aoebalkan.com page).
// join: base URL of the bot (its /join/<id> page), for the "Uđi u lobi" button while the lobby fills.
export function render(st, site, profile = site, join = null) {
  const L = { profile };
  const head = st.map ? `Mapa: ${md(st.map)}` : '';
  const embed = { title: st.name || 'balkan', color: ORANGE, fields: [], footer: { text: `Lobby ID: ${st.id}` } };

  if (st.phase === 'lobby') {
    const n = st.players.length;
    embed.description = [`🟢 **Lobi otvoren** · ${n}/${st.total || 8} igrača`, head, `\`aoe2de://0/${st.id}\``, st.refreshed ? `🔄 Osvježeno u ${ts(new Date(st.refreshed).toISOString(), 'T')}` : ''].filter(Boolean).join('\n');
    embed.fields.push({ name: 'Igrači', value: n ? fieldValue((l) => st.players.map((p) => who(p, l)).join('\n'), L) : '–' });
    const full = n >= SPLIT_AT;
    if (full) embed.fields.push(...splitFields(st.split, L));
    if (full && st.split && st.resplit) embed.description += st.resplit === 'elo' ? '\n🔁 Stigao je rezultat zadnjeg meča, **podjela je nova**.' : '\n🔁 Igrači su se promijenili, **podjela je nova**.';
    if (!full && st.wantSplit) embed.fields.push({ name: '⚖️ Nova podjela', value: 'Pravim je čim lobi opet bude pun.' });
    if (full && st.split) embed.footer.text += ` · Split po Komunjara Elo (${st.split.players} igrača)${st.split.guests ? ' · gost = prosjek prijavljenih' : ''}`;
    return { embeds: [embed], components: [linkRow(site, st.id, 'lobby', false, full && !st.split, n < (st.total || 8) ? join : null)] };
  }

  if (st.phase === 'closed') {
    embed.color = GREY;
    embed.description = ['⚪ **Lobi zatvoren** bez meča', head].filter(Boolean).join('\n');
    return { embeds: [embed], components: [linkRow(site, st.id, 'closed')] };
  }

  // A full lobby whose game never showed up in the match data: the message stays, without a result.
  if (st.phase === 'unknown') {
    embed.color = GREY;
    embed.description = ['🏁 **Rezultat nije dostupan**\nPodaci o ovom meču nisu stigli.', head].filter(Boolean).join('\n');
    embed.fields.push({ name: 'Igrači', value: fieldValue((l) => st.players.map((p) => who(p, l)).join('\n'), L) || '–' });
    return { embeds: [embed], components: [linkRow(site, st.id, 'closed')] };
  }

  if (st.phase === 'starting') {
    embed.color = RED;
    embed.description = [st.noData ? '⚔️ **Meč se vjerovatno igra ili je već završen**\nPodaci o meču još nisu stigli. Rezultat dodajem čim se pojave.' : '⏳ **Meč počinje…**', head].filter(Boolean).join('\n');
    embed.fields.push({ name: 'Igrači', value: fieldValue((l) => st.players.map((p) => who(p, l)).join('\n'), L) || '–' });
    return { embeds: [embed], components: [linkRow(site, st.id, 'starting')] };
  }

  // started or done: teams with civs (and the result when done)
  const done = st.phase === 'done';
  const played = playedOption(st.split, st.teams || []);
  embed.color = done ? GREEN : RED;
  embed.footer.text = `Game ID: ${st.id}${done && st.counted ? ` · ± ${st.season || 'Season 1'}` : ''}`;
  const lines = [done ? '🏁 **Meč završen!**' : `⚔️ **Meč u toku** · počeo ${ts(st.started)}`, head];
  if (done && st.finished) {
    const sec = Math.round((Date.parse(st.finished) - Date.parse(st.started)) / 1000);
    lines.push(`Trajanje: ${Math.floor(sec / 60)} min ${String(sec % 60).padStart(2, '0')} s (stvarno vrijeme)`);
  }
  if (played) lines.push(`${done ? 'Odigrana' : 'Igra se'} **Opcija ${played}** iz predloga podjele`);
  embed.description = lines.filter(Boolean).join('\n');
  (st.teams || []).forEach((team, i) => {
    const won = done && team.some((p) => p.won);
    embed.fields.push({
      name: `Tim ${i + 1}${won ? ' 🏆 Pobjednici' : ''}`,
      value: fieldValue((l) => team.map((p) => {
        const change = done && p.change != null ? ` \`${p.change > 0 ? '+' : ''}${r0(p.change)}\`` : '';
        return `${colorDot(p.color)}${civIcon(p.civKey)}${who(p, l)}${p.civ || !st.byHand ? ` — ${md(p.civ || '?')}` : ''}${won ? ' 🏆' : ''}${change}`;
      }).join('\n'), L) || '–',
    });
  });
  return { embeds: [embed, ...(done && st.extra ? st.extra : [])], components: [linkRow(site, st.id, st.phase, !!st.extra)] };
}

// Best and second best split (Opcija A and B) for the players in the lobby.
export function splitOptions(players, ratings, rankSplits) {
  const list = players.map((p) => ({ ...p, key: p.nick || `p${p.profileId}`, guest: !p.nick, rating: p.nick ? ratings[p.nick] : null }));
  const known = list.filter((p) => p.rating != null);
  const avg = known.length ? known.reduce((s, p) => s + p.rating, 0) / known.length : 1400;
  for (const p of list) if (p.rating == null) p.rating = avg;
  const strip = (t) => t.map(({ profileId, nick, name }) => ({ profileId, nick, name }));
  const options = rankSplits(list).slice(0, 2).map((o) => ({ a: strip(o.a), b: strip(o.b), avgA: o.avgA, avgB: o.avgB, diff: o.diff, winA: o.winA }));
  return { options, players: list.length, guests: list.filter((p) => p.guest).length };
}

// Follow-up reply with replay stats (data/replays/<id>.json from the site), posted once the site has parsed the replay.
const mmss = (ms) => (ms == null ? '–' : `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`);
const pad = (s, n, right = false) => { s = String(s); s = s.length > n ? s.slice(0, n) : s; return right ? s.padStart(n) : s.padEnd(n); };


// Replay stats: extra embed added to the result message.
// cardUrl: the match card image (data/cards/<id>.webp); it replaces the text table and the awards.
export function statsEmbeds(rep, nickOf, map, roastLine = null, cardUrl = null) {
  const P = rep.players.map((p) => ({ ...p, nick: nickOf(p.id) || p.name }));
  const NOT_ARMY = new Set(['Villager', 'Fishing Ship', 'Trade Cart', 'Trade Cog', 'Transport Ship']); // economy, not army
  const top = (p) => Object.entries(p.units || {}).filter(([u]) => !NOT_ARMY.has(u)).sort((a, b) => b[1] - a[1])[0];
  const row = (p) => {
    const t = top(p);
    return `${pad(p.nick, 10)} ${pad(mmss(p.feudal), 6, true)} ${pad(mmss(p.castle), 6, true)} ${pad(mmss(p.imperial), 6, true)} ${pad(p.villagers ?? '–', 4, true)} ${pad(p.military ?? '–', 4, true)} ${pad(p.apm ?? '–', 4, true)}  ${t ? `${t[1]} ${t[0]}` : '–'}`;
  };
  const teams = [...new Set(P.map((p) => p.team))];
  const lines = [];
  teams.forEach((team, i) => {
    const list = P.filter((p) => p.team === team);
    const won = list.some((p) => p.won);
    lines.push(`${pad(`Tim ${i + 1}${won ? ' *' : ''}`, 10)} ${pad('Feudal', 6, true)} ${pad('Castle', 6, true)} ${pad('Imp', 6, true)} ${pad('Vil', 4, true)} ${pad('Voj', 4, true)} ${pad('APM', 4, true)}  Top unit`);
    lines.push(...list.map(row));
    // Trade (carts, cogs): economy but not villagers, shown only when someone traded.
    const tr = list.filter((p) => p.tradeUnits);
    if (tr.length) lines.push(`  Trgovina: ${tr.map((p) => `${p.nick} ${p.tradeUnits}${p.firstTrade != null ? ` (od ${mmss(p.firstTrade)})` : ''}`).join(', ')}`);
  });

  const best = (key, low = false) => {
    const has = P.filter((p) => p[key] != null && (low || p[key] > 0));
    if (!has.length) return null;
    return has.reduce((a, b) => ((low ? b[key] < a[key] : b[key] > a[key]) ? b : a));
  };
  const award = (name, key, fmt, low = false) => {
    const p = best(key, low);
    return p ? { name, value: `${md(p.nick)} · ${fmt(p[key])}`, inline: true } : null;
  };
  const n = (x) => Math.round(x).toLocaleString('en');
  const fields = [
    award('⚡ Najbrži Castle', 'castle', mmss, true),
    award('⚔️ Najviše vojske', 'military', n),
    award('🗡️ Prvi napad', 'firstAttack', mmss, true),
    award('🖱️ Najveći APM', 'apm', n),
    award('🎁 Najveći sling', 'tributeSent', n),
    award('🏰 Najviše castlova', 'castles', n),
  ].filter(Boolean);

  const embeds = [cardUrl ? {
      title: '📊 Statistika meča',
      color: 0x8a1c1c,
      ...(roastLine ? { description: `😏 ${roastLine}` } : {}),
      image: { url: cardUrl },
  } : {
      title: '📊 Statistika meča',
      color: 0x8a1c1c,
      description: `${roastLine ? `😏 ${roastLine}\n\n` : ''}\`\`\`\n${lines.join('\n')}\n\`\`\`\n* pobjednici · vremena su vrijeme u igri`,
      fields: fields.length ? [{ name: '🏅 Nagrade meča', value: '\u200b' }, ...fields] : [],
  }];
  return embeds;
}
