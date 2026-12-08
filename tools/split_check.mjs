import { rankSplits, parseLobbyId } from '../js/split.js';
const ps = [2081, 1844, 1600, 1527, 1473, 1360, 1150, 1094].map((r, i) => ({ key: 'p' + i, rating: r }));
const s = rankSplits(ps);
console.log('splits', s.length, 'best gaps', s.slice(0, 3).map((x) => x.diff.toFixed(1)));
console.log(s[0].a.map((p) => p.rating), s[0].b.map((p) => p.rating), s[0].winA.toFixed(3));
console.log('odd n splits', rankSplits(ps.slice(0, 7)).length);
console.log(parseLobbyId('aoe2de://0/526495210'), parseLobbyId('https://www.aoe2insights.com/lobby/526495210/'), parseLobbyId('x'));
