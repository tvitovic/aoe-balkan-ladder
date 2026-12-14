// "Ko je kriv": one joking line about a finished game, from the replay stats.
// Detectors find what stood out (with the facts), templates say it. Only facts the replay shows.
// The tone is friendly teasing among friends: nobody should feel insulted.
// No repeats: the caller keeps the last lines used (recent = [{ k, who }]) and passes them back.

import { activeUntil } from './analyze.js';

const MIN = 60000;
const mmss = (ms) => `${Math.floor(ms / MIN)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const mins = (ms) => Math.round(ms / MIN);
// "1 minut", "3 minute", "25 minuta" (21 minut, 32 minute, 12 minuta)
const mn = (m) => `${m} ${m % 10 === 1 && m % 100 !== 11 ? 'minut' : m % 10 >= 2 && m % 10 <= 4 && (m % 100 < 12 || m % 100 > 14) ? 'minute' : 'minuta'}`;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const avg = (xs) => (xs.length ? sum(xs) / xs.length : 0);
const n = (v) => Math.round(v).toLocaleString('de-DE'); // 4.308
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const topUnit = (p) => Object.entries(p.units || {}).filter(([u]) => u !== 'Villager').sort((a, b) => b[1] - a[1])[0];
const maxBy = (xs, f) => xs.reduce((a, b) => (f(b) > f(a) ? b : a), xs[0]);
const minBy = (xs, f) => xs.reduce((a, b) => (f(b) < f(a) ? b : a), xs[0]);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const B = (s) => `**${s}**`;
// Military units queued up to a time (the timeline is cumulative, in buckets of rep.bucketMs).
const milAt = (p, ms, bucketMs) => {
  const s = p.timeline?.military || [];
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.floor(ms / bucketMs) - 1))] : 0;
};

// A: explains the loss. B: may explain it, depends on the game. C: fun fact or context only (a side line).
const TIER = {
  leftEarly: 'A', ecoNotArmy: 'A', bigArmyLost: 'A', noImp: 'A', lateCastle: 'A', darkIdle: 'A', noLoom: 'A', noEco: 'A', noSiege: 'A', fallback: 'A',
  tooAggressive: 'B', earlyRush: 'B', lowApm: 'B', deadHeat: 'B',
};

// Each detector: (ctx) => null | { score, who, lines: [string, ...] }. Higher score = more worth telling.
const DETECTORS = {
  leftEarly({ losers, len }) {
    if (len < 15 * MIN) return null;
    const p = minBy(losers, (x) => x.until);
    if (p.until >= 0.6 * len) return null;
    const m = mins(p.until), w = B(p.nick), rest = mn(mins(len - p.until));
    return { score: 10, who: p.nick, lines: [
      `${w} je izašao u ${m}. minuti i ostavio tim da igra 3v4. Taunt 13 ("Sure, blame it on your ISP") je spreman.`,
      `${w} je u ${m}. minuti uradio Back to Age 1, samo u stvarnom životu. Tim je odigrao još ${rest} bez njega.`,
      `Ovo nije bio poraz, ovo je bio 3v4. ${w} se odjavio u ${m}. minuti. Krivac pronađen, istraga zatvorena.`,
      `${w} je nestao u ${m}. minuti. Villageri mu i dalje stoje idle i čekaju naređenja.`,
      `U ${m}. minuti mama je zvala ${w} na ručak. Tim je ostatak meča igrao na prazan stomak i sa tri igrača.`,
      `${w} je izašao u ${m}. minuti. Saigrači su ostatak meča odigrali kao Byzantinci: puno odbrane, malo nade.`,
    ] };
  },

  quick({ len, losers }) {
    if (len >= 22 * MIN) return null;
    const m = mins(len), slow = minBy(losers, (x) => x.military || 0);
    return { score: 7, who: null, lines: [
      `Meč je trajao ${mn(m)}. Poraženi su još tražili ovce po mapi.`,
      `${mn(m)} i gotovo. Neki igrači su duže lurovali vepra.`,
      `${mn(m)}. Poraženi nisu stigli ni do Castle Agea, a kamoli do plana.`,
      `Kraj u ${m}. minuti. ${B(slow.nick)} je taman htio da istraži Loom.`,
      `${mn(m)} igre. Taunt 14 ("Start the game already!") je ovaj put došao nakon kraja.`,
      `Gotovo za ${mn(m)}. Kraće od Feudal Agea u prosječnom balkanskom meču.`,
    ] };
  },

  upset({ winProb, losers }) {
    if (winProb == null || winProb > 0.4) return null;
    const pct = Math.round(100 * (1 - winProb)), top = maxBy(losers, (x) => x.military || 0);
    return { score: 7, who: null, lines: [
      `Po elu su poraženi bili favoriti sa ${pct}%. Po igri nisu. Elo je, kao i uvijek, samo broj.`,
      `Elo je davao poraženima ${pct}% šanse. Elo ne zna da se villageri ne vraćaju sami na posao.`,
      `Favoriti sa ${pct}% su izgubili. ${B(top.nick)} će večeras gledati replay i tražiti sabotažu.`,
      `${pct}% šanse za pobjedu i ipak poraz. Wololo, i favoriti su promijenili stranu.`,
      `Elo kaže ${pct}%, a Trebuchet ne čita elo.`,
      `Favoriti sa ${pct}% su izgubili. Kao kad 4 Paladina izgube od 4 Spearmana.`,
    ] };
  },

  deadHeat({ W, L, losers }) {
    if (W.mil < 200 || Math.abs(W.mil - L.mil) > 0.03 * Math.max(W.mil, L.mil)) return null;
    const p = minBy(losers, (x) => x.military || 0);
    return { score: 6, who: p.nick, lines: [
      `Vojske ${n(W.mil)} : ${n(L.mil)}, skoro isto. Razlika je bila u tome što je ${B(p.nick)} svoju vojsku čuvao za neki drugi meč.`,
      `Ista vojska, različit kraj. Pobjednici su znali kontrirati, poraženi su znali samo da prave.`,
      `${n(W.mil)} naspram ${n(L.mil)} vojnika. Ovaj meč nije dobio broj, nego mikro. ${B(p.nick)}, to je ona stvar sa kontrolnim grupama.`,
      `Vojske izjednačene (${n(W.mil)} : ${n(L.mil)}). Odlučili su upgradeovi, kontra jedinice i to što ${B(p.nick)} nije gledao minimapu.`,
    ] };
  },

  ecoNotArmy({ W, L, losers }) {
    if (!(L.vil >= 0.95 * W.vil && L.mil < 0.8 * W.mil && W.mil >= 100)) return null;
    const p = maxBy(losers, (x) => (x.villagers || 0) / Math.max(1, x.military || 0));
    const w = B(p.nick);
    return { score: 7, who: p.nick, lines: [
      `${w}: ${p.villagers} villagera i ${p.military} vojnika. Najljepša ekonomija na mapi, i pobjednici su je baš uživali razbijati.`,
      `${w} je napravio ${p.villagers} villagera i boom do neba. Protivnici su mu se zahvalili Paladinima.`,
      `Poraženi su imali ${n(L.vil)} villagera i ${n(L.mil)} vojnika. ${w} je mislio da se pobjeđuje Wonderom.`,
      `${w} je igrao boom kao da je Treaty 60. Nije bio.`,
      `${w}: ${p.villagers} villagera, ${p.military} vojnika. Farme pune, kasarne prazne.`,
      `${w} je imao ekonomiju za primjer. Šteta što je pripala pobjednicima kao plijen.`,
    ] };
  },

  bigArmyLost({ P, losers }) {
    const p = maxBy(P, (x) => x.military || 0);
    if (p.won || (p.military || 0) < 300 || !losers.includes(p)) return null;
    const mate = minBy(losers.filter((x) => x !== p), (x) => x.military || 0);
    const m = n(p.military), w = B(p.nick), q = mate ? B(mate.nick) : 'ostatak tima';
    return { score: 6, who: mate ? mate.nick : p.nick, lines: [
      `${w} je napravio ${m} vojnika, najviše u meču, i opet izgubio. ${q} je imao ${mate?.military ?? 0}. ${q}, pitanje je za tebe.`,
      `${w} je sam napravio ${m} vojnika. ${q} je za to vrijeme, izgleda, tražio relikvije.`,
      `${w}: ${m} vojnika. ${q}: ${mate?.military ?? 0}. Neko je u ovom timu igrao Age of Empires, a neko Farmville.`,
      `${w} je vodio rat sa ${m} vojnika, a ${q} je vodio ekonomiju sa ${mate?.military ?? 0}. Rat je izgubljen ekonomski.`,
      `${w} je napravio ${m} vojnika i izgubio. ${q}, gdje si bio?`,
    ] };
  },

  tooAggressive({ losers, P }) {
    const p = maxBy(losers, (x) => x.attacks || 0);
    const med = median(P.map((x) => x.attacks || 0));
    if ((p.attacks || 0) < 120 || p.attacks < 1.6 * med) return null;
    const a = p.attacks, w = B(p.nick);
    return { score: 6, who: p.nick, lines: [
      `${w} je napao ${a} puta. Agresivno i za njegove standarde, a kamoli za ostale.`,
      `${w}: ${a} napada. Taunt 31 ("Attack an enemy now") je shvatio kao životni moto.`,
      `${w} je ${a} puta poslao vojsku u bazu protivnika. Negdje oko 80. napada protivnici su prestali i da flareuju.`,
      `${w} je igrao kao da mu neko plaća po napadu. ${a} komada, a ekonomija kod kuće je čekala da se neko vrati.`,
      `${w}: ${a} napada. Raiding party svakih par minuta, a kući niko da istraži upgrade.`,
      `${w} je napadao ${a} puta. Hrabrost 10/10, mikro za nijansu manje.`,
    ] };
  },

  earlyRush({ losers }) {
    const p = minBy(losers.filter((x) => x.firstAttack != null && x.firstAttack >= 5 * MIN), (x) => x.firstAttack);
    if (!p || p.firstAttack > 11 * MIN) return null;
    const t = mmss(p.firstAttack), w = B(p.nick);
    return { score: 5, who: p.nick, lines: [
      `${w} je napao već u ${t}. Drush koji je zaboravio da protivnici imaju Loom.`,
      `${w} je krenuo u ${t}. Man-at-Arms su otišli, ekonomija je ostala bez nadzora.`,
      `${w} je napao u ${t}, a protivnici su odgovorili tauntom 12 ("Ah! Being rushed!") i onda ga lijepo dočekali.`,
      `Napad u ${t}. ${w} nije čekao ni da se istraži Double-Bit Axe.`,
      `${w} je u ${t} već bio kod protivnika. Rush je bio brz, povratak kući još brži.`,
    ] };
  },

  pacifist({ winners, losers }) {
    const p = maxBy(winners.filter((x) => x.firstMilitary != null), (x) => x.firstMilitary);
    if (!p || p.firstMilitary < 27 * MIN) return null;
    const m = mins(p.firstMilitary), w = B(p.nick), q = B(maxBy(losers, (x) => x.villagers || 0).nick);
    return { score: 5, who: p.nick, lines: [
      `${w} je prvu vojnu jedinicu napravio u ${m}. minuti i pobijedio. Fast Imp bez ijednog vojnika, Balkan edition.`,
      `${w} do ${m}. minute nije imao ni jednog vojnika. ${q}, imao si ${mn(m)} da ga kazniš. Šta se desilo?`,
      `${w} je do ${m}. minute pravio samo villagere i farme. Ni Scout Cavalry nije stigao da napravi, a pobijedio je.`,
      `${w} je prvog vojnika napravio u ${mmss(p.firstMilitary)}. Protivnici su imali ${mn(m)} da ga raziđu i nisu poslali ni Scouta.`,
      `${w} je do ${m}. minute igrao Age of Empires bez vojske. Pobjednik je, a protivnici imaju šta da objašnjavaju.`,
    ] };
  },

  // Never in Imperial, and not making up for it with a strong Castle Age army.
  noImp({ losers, len, avgMil }) {
    if (len < 45 * MIN) return null;
    const p = losers.find((x) => x.castle != null && x.imperial == null && x.until >= 0.8 * len && (x.military || 0) < 0.8 * avgMil);
    if (!p) return null;
    const w = B(p.nick);
    return { score: 5, who: p.nick, lines: [
      `${w} ni za ${mn(mins(len))} nije stigao u Imperial. Trebuchete je gledao samo kod protivnika.`,
      `${w} je o Imperial Ageu samo slušao priče. Protivnici su mu ih pričali Bombard Cannonima.`,
      `${mn(mins(len))} igre, a ${w} i dalje u Castle Ageu. Ni vojske ni Impa, samo nada.`,
      `${w} je Imperial čekao kao papire na šalteru: "dođite sutra". Protivnici su ušli danas.`,
      `${w}: ${mn(mins(len))} igre, Imperial nikad, vojska slaba. Taunt 10 ("Back to Age 1") bi bio blag.`,
    ] };
  },

  // Late into Castle Age, and not because of a Feudal fight (army or towers before Castle).
  lateCastle({ losers, castleMed, bucketMs }) {
    const late = losers.filter((x) => x.castle != null && castleMed != null && x.castle >= Math.max(20 * MIN, castleMed + 5 * MIN))
      .filter((x) => milAt(x, x.castle, bucketMs) < 25 && !(x.firstTower != null && x.firstTower < x.castle));
    if (!late.length) return null;
    const p = maxBy(late, (x) => x.castle);
    const t = mmss(p.castle), w = B(p.nick), d = mn(mins(p.castle - castleMed));
    return { score: 5, who: p.nick, lines: [
      `${w} je u Castle Age ušao u ${t}, ${d} poslije ostalih. Bez feudalne vojske i bez izgovora.`,
      `Castle Age u ${t}. ${w} je Feudal proveo sakupljajući drvo i razmišljajući o životu.`,
      `Dok je ${w} stigao u Castle (${t}), protivnici su već imali Knightove na njegovim farmama.`,
      `${w} je kliknuo Castle Age u ${t}. Fast Castle to sigurno nije bio, a ni feudalni rat.`,
      `${w} je u Castle Age stigao u ${t}, kao Balkanac na dogovoreno "u osam": oko pola deset.`,
    ] };
  },

  noLoom({ losers, len }) {
    if (len < 25 * MIN) return null;
    const p = losers.find((x) => x.loom == null && x.until >= 0.8 * len);
    if (!p) return null;
    const w = B(p.nick);
    return { score: 6, who: p.nick, lines: [
      `${w} nije istražio Loom cijeli meč. Villageri su mu išli u šumu bez jakne.`,
      `Loom: nikad. ${w} je vjerovao da će mu se villageri sami odbraniti od Scouta.`,
      `${w} je preskočio Loom. Najjeftiniji upgrade u igri, a i njega je bilo žao.`,
      `${w} bez Looma cijeli meč. Villageri su podnijeli kolektivnu žalbu sindikatu.`,
    ] };
  },

  noEco({ losers, len }) {
    if (len < 40 * MIN) return null;
    const p = losers.find((x) => x.wheelbarrow == null && x.until >= 0.8 * len);
    if (!p) return null;
    const w = B(p.nick);
    return { score: 4, who: p.nick, lines: [
      `${w} ni za ${mn(mins(len))} nije istražio Wheelbarrow. Villageri su drvo nosili u rukama, po starinski.`,
      `Wheelbarrow: nikad. ${w} vjeruje u tradicionalnu poljoprivredu.`,
      `${w} je preskočio Wheelbarrow. Villageri su mu do mlina išli kao na hodočašće.`,
      `${w} je cijeli meč igrao bez Wheelbarrowa. Ekonomija na pedale.`,
    ] };
  },

  noSiege({ losers, winners, len }) {
    if (len < 40 * MIN) return null;
    const ls = sum(losers.map((x) => x.siege || 0)), ws = sum(winners.map((x) => x.siege || 0));
    if (ls > 0 || ws < 10) return null;
    return { score: 4, who: null, lines: [
      `Poraženi nisu napravili ni jedan komad opsade, pobjednici ${ws}. Taunt 19 ("Long time no siege") je napisan za njih.`,
      `Opsada kod poraženih: 0. Castlove protivnika su, izgleda, planirali rušiti Villagerima.`,
      `Pobjednici su doveli ${ws} komada opsade, poraženi nijedan. Zidovi su ostali netaknuti, ali baza nije.`,
    ] };
  },

  wololo({ P }) {
    const mk = (p) => (p.units || {}).Monk || 0;
    const p = maxBy(P, mk);
    if (mk(p) < 20) return null;
    const w = B(p.nick);
    return { score: p.won ? 3 : 4, who: p.nick, lines: [
      `${w} je napravio ${mk(p)} monka. Wololo${p.won ? ' je radio' : ', ali protivnici nisu htjeli da se preobrate'}.`,
      `${w}: ${mk(p)} monka. Ovo više nije vojska, ovo je hodočašće.`,
      `${w} je poslao ${mk(p)} monka u rat. Taunt 30 je bio njegova jedina strategija${p.won ? ', i upalilo je' : ''}.`,
    ] };
  },

  firstResign({ losers }) {
    const r = losers.filter((x) => x.resign != null).sort((a, b) => a.resign - b.resign);
    if (r.length < 2 || r[1].resign - r[0].resign < 60e3) return null;
    const p = r[0], w = B(p.nick);
    return { score: 4, who: p.nick, lines: [
      `${w} je predao prvi, u ${mmss(p.resign)}. Ostali su to shvatili kao savjet.`,
      `Prva bijela zastava: ${w}, ${mmss(p.resign)}. Wonder za predaju je izgrađen.`,
      `${w} je kliknuo resign ${mn(mins(r[1].resign - p.resign))} prije ostalih. Gotovo je kad ${w} kaže da je gotovo.`,
      `${w} je predao prvi, kao kad prvi ustaneš od stola na slavi. Ostali su ubrzo krenuli za njim.`,
    ] };
  },

  santaLost({ losers }) {
    const p = maxBy(losers, (x) => x.tributeSent || 0);
    if ((p.tributeSent || 0) < 5000) return null;
    const s = n(p.tributeSent), w = B(p.nick);
    const to = Object.entries(p.tributeTo || {}).sort((a, b) => b[1] - a[1])[0];
    return { score: 4, who: p.nick, lines: [
      `${w} je slingovao ${s} resursa saigračima. Djeda Mraz je došao, ali poklone niko nije znao iskoristiti.`,
      `${w} je slingovao ${s} resursa. Investicija bez povrata, kao Spies tech u 4v4.`,
      `${w} je slao ${s} resursa kao gastarbajter paket iz Njemačke. ${to ? `${B(to[0])} je sve potrošio na glupe stvari.` : 'Kod kuće su sve potrošili na glupe stvari.'}`,
      `${w}: ${s} resursa slinga, nula zahvalnosti na tabeli.${to ? ` ${B(to[0])}, gdje su pare?` : ''}`,
    ] };
  },

  noSling({ winners, losers }) {
    const ws = sum(winners.map((x) => x.tributeSent || 0)), ls = sum(losers.map((x) => x.tributeSent || 0));
    if (ws < 5000 || ls > 0) return null;
    return { score: 3, who: null, lines: [
      `Pobjednici su jedni drugima slingovali ${n(ws)} resursa. Poraženi nijedan. Timski duh u brojkama.`,
      `Sling kod poraženih: 0. Svako je čuvao svoje, i svako je izgubio svoje.`,
      `Poraženi nisu slingovali ni jedan jedini resurs. Kao da dijele račun u kafani na cente.`,
    ] };
  },

  flares({ P }) {
    const p = maxBy(P, (x) => x.flares || 0);
    if ((p.flares || 0) < 25) return null;
    const f = p.flares, w = B(p.nick);
    return { score: p.won ? 2 : 3, who: p.nick, lines: [
      `${w} je pustio ${f} flareova. Niko nije došao.`,
      `${w} je komunicirao isključivo flareovima, ${f} puta. Poruka je i dalje nejasna.`,
      `${w} je pustio ${f} flareova. Više vatrometa nego na svadbi u Leskovcu.`,
      `${w}: ${f} flareova. Minimapa saigrača je izgledala kao novogodišnja jelka.`,
    ] };
  },

  oneUnit({ P }) {
    const c = P.map((p) => ({ p, t: topUnit(p) })).filter(({ p, t }) => t && (p.military || 0) >= 250 && t[1] >= 0.8 * p.military)
      .sort((a, b) => b.t[1] - a.t[1])[0];
    if (!c) return null;
    const { p, t } = c, w = B(p.nick);
    return { score: p.won ? 2 : 3, who: p.nick, lines: [
      `${w} je napravio ${t[1]} × ${t[0]}. Raznovrsnost je precijenjena.`,
      `${w} zna šta voli: ${t[1]} × ${t[0]}. Kontra jedinica? Nikad čuo.`,
      `${w} je pravio ${t[0]} kao baka pite: ${t[1]} komada, svi isti, i niko ne smije da kaže da je dosta.`,
      `${t[1]} × ${t[0]}. ${w} je otkrio jednu jedinicu u tech tree-u i ostatak nije ni otvarao.`,
    ] };
  },

  waller({ P }) {
    const p = maxBy(P, (x) => (x.palisade || 0) + (x.stone || 0));
    const c = (p.palisade || 0) + (p.stone || 0), w = B(p.nick);
    if (c < 150 || p.won) return null;
    return { score: 3, who: p.nick, lines: [
      `${w} je postavio ${c} komada zida i opet izgubio. Protivnici su, izgleda, imali Petarde.`,
      `${w}: ${c} komada zida. Kad zid ne pomogne, ne pomaže ni drugi zid.`,
      `${w} je ozidao pola mape (${c} komada). Protivnici su ušli kroz drugu polovinu.`,
    ] };
  },

  market({ P }) {
    const p = maxBy(P, (x) => (x.sold || 0) + (x.bought || 0));
    const t = (p.sold || 0) + (p.bought || 0), w = B(p.nick);
    if (t < 200) return null;
    return { score: 2, who: p.nick, lines: [
      `${w} je ${t} puta kliknuo na market. Cijena kamena je i dalje u oporavku.`,
      `${w} je trgovao na marketu ${t} puta. Age of Empires i Wall Street istovremeno.`,
      `${w} je na marketu bio ${t} puta, kao na buvljaku u nedjelju ujutro. Cjenkao se za svaku stotku drveta.`,
    ] };
  },

  deletes({ losers }) {
    const p = maxBy(losers, (x) => x.deletedVillagers || 0);
    if ((p.deletedVillagers || 0) < 15) return null;
    const d = p.deletedVillagers, w = B(p.nick);
    return { score: 4, who: p.nick, lines: [
      `${w} je obrisao ${d} villagera. Navodno slučajno, Delete je preblizu.`,
      `${d} obrisanih villagera. ${w} je najveći neprijatelj vlastite ekonomije.`,
      `Protivnici nisu morali ni da raidaju: ${w} je sam obrisao ${d} villagera.`,
    ] };
  },

  darkIdle({ losers }) {
    const p = maxBy(losers, (x) => x.darkIdle || 0);
    if ((p.darkIdle || 0) < 90e3) return null;
    const t = mmss(p.darkIdle), w = B(p.nick);
    return { score: 4, who: p.nick, lines: [
      `${w} je pustio TC da u Dark Ageu stoji prazan ${t}. Svaki pro igrač je upravo osjetio bol.`,
      `${w}: ${t} praznog TC-a u Dark Ageu. Ostatak meča je bio samo vraćanje tog duga.`,
      `${t} bez villagera iz TC-a. ${w}, queue postoji s razlogom.`,
      `${w}: TC prazan ${t} u Dark Ageu. Kao šalter u pola dva: otvoreno, ali niko ne radi.`,
    ] };
  },

  lowApm({ losers, P }) {
    const p = minBy(losers, (x) => x.apm || 0);
    const med = median(P.map((x) => x.apm || 0));
    if (!p.apm || p.apm > 25 || med < 35) return null;
    const w = B(p.nick);
    return { score: 3, who: p.nick, lines: [
      `${w}: ${p.apm} APM. Villageri su sami odlučivali šta će raditi.`,
      `${p.apm} akcija u minuti. ${w} je igrao meč, a možda i nešto drugo uz to.`,
      `${w} je igrao sa ${p.apm} APM, kao čika koji igra domine u parku. Protivnici su igrali Age of Empires.`,
    ] };
  },

  // Always something: the losers simply had less army.
  fallback({ W, L, losers }) {
    const p = minBy(losers, (x) => x.military || 0);
    return { score: 1, who: p.nick, lines: [
      `Pobjednici su napravili ${n(W.mil)} vojnika, poraženi ${n(L.mil)}. ${B(p.nick)} je dao najmanji doprinos (${p.military}).`,
      `Nema velike filozofije: ${n(W.mil)} vojnika protiv ${n(L.mil)}. Najmanje vojske kod poraženih: ${B(p.nick)}.`,
      `Poraženi će reći da je bio lag. Statistika kaže ${n(W.mil)} : ${n(L.mil)} u vojsci, i prst pokazuje na ${B(p.nick)}.`,
      `Krivca nema. Kao i u svakoj dobroj balkanskoj priči, krivi su drugi. Ali ${B(p.nick)} je bio najbliži.`,
    ] };
  },
};

// The lines for one game: { text, extra, k, k2, who } or null. recent: the last lines used ([{ k, who }], newest last).
// wonOf(profileId): the result from the match list, for replays that do not know the winner.
export function roast(rep, { nickOf = () => null, wonOf = () => null, winProb = null, recent = [] } = {}) {
  const len = rep.length;
  const P = rep.players.map((p) => ({ ...p, won: p.won ?? wonOf(p.id), nick: nickOf(p.id) || p.name, until: activeUntil(p, rep) }));
  const winners = P.filter((p) => p.won), losers = P.filter((p) => p.won === false);
  if (!winners.length || !losers.length || len < 5 * MIN) return null;
  const team = (list) => ({ mil: sum(list.map((p) => p.military || 0)), vil: sum(list.map((p) => p.villagers || 0)) });
  const castles = P.filter((p) => p.castle != null).map((p) => p.castle);
  const ctx = {
    P, winners, losers, len, winProb, bucketMs: rep.bucketMs || 300000,
    W: team(winners), L: team(losers),
    castleMed: castles.length ? median(castles) : null,
    avgMil: avg(P.filter((p) => p.until >= 0.8 * len).map((p) => p.military || 0)),
  };

  const used = new Set(recent.flatMap((r) => [r.k, r.k2]).filter(Boolean));
  const recentIds = recent.slice(-3).flatMap((r) => [r.k, r.k2]).filter(Boolean).map((k) => k.split(':')[0]);
  const lastWho = recent.slice(-2).map((r) => r.who).filter(Boolean);
  const blamedTwice = lastWho.length === 2 && lastWho[0] === lastWho[1] ? lastWho[0] : null; // not three games in a row
  const found = Object.entries(DETECTORS)
    .map(([id, f]) => { try { const c = f(ctx); return c && { id, tier: TIER[id] || 'C', ...c }; } catch { return null; } })
    .filter(Boolean)
    .filter((c) => !c.who || c.who !== blamedTwice)
    // A finding used in the last 3 games counts less, so the same kind of joke does not come every time.
    .map((c) => ({ ...c, score: c.score - (recentIds.includes(c.id) ? 4 : 0) }))
    .sort((a, b) => b.score - a.score);

  const pick = (list) => {
    for (const c of list) {
      const free = c.lines.map((t, i) => i).filter((i) => !used.has(`${c.id}:${i}`));
      if (!free.length) continue; // all of this detector's lines were used lately: the next finding
      const i = free[hash(`${rep.id}:${c.id}`) % free.length];
      return { text: c.lines[i], k: `${c.id}:${i}`, who: c.who };
    }
    return null;
  };
  // Main line: why the game was lost (A, B). Side line ("Usput"): a fun fact (C), when one stands out.
  const main = pick(found.filter((c) => c.tier !== 'C'));
  if (!main) return null;
  const side = pick(found.filter((c) => c.tier === 'C' && c.score >= 3));
  return { ...main, extra: side?.text || null, k2: side?.k || null };
}

export const RECENT_MAX = 40;
