// Deksterova crna lista as it stood on the old page (15 Dec 2026), the start of the bot's list.
// The old list started on 9 Dec; quitAt: date of the last quit when the old page had one.
const at = '2026-12-09T12:00:00.000Z';
const note = 'Preneseno sa stare liste';
export const SEED = [
  { id: 's1', at, player: 'Athena', nqq: 7, note, quitAt: '2026-12-09' },
  { id: 's2', at, player: 'Jimmy', nqq: 7, note, quitAt: null },
  { id: 's3', at, player: 'Tomo', nqq: 3.5, note, quitAt: null },
  { id: 's4', at, player: 'Ceepki', nqq: 4, note, quitAt: '2026-12-09' },
  { id: 's5', at, player: 'Acke', nqq: 2, note, quitAt: null },
  { id: 's6', at, player: 'Sinatra', nqq: 2, note, quitAt: '2026-12-10' },
  { id: 's7', at, player: 'Ceki', nqq: 1, note, quitAt: null },
  { id: 's8', at, player: 'Haro', nqq: 1, note, quitAt: '2026-12-09' },
  { id: 's9', at, player: 'Dejan', nqq: 0.5, note, quitAt: '2026-12-10' },
  { id: 's10', at: '2026-12-10T12:00:00.000Z', player: 'Ceepki', nqq: -0.5, note: 'Poseban oprost: ispričao se, gosn Dekster prihvatio je ispriku' },
  { id: 's11', at: '2026-12-10T12:00:00.000Z', player: 'Jimmy', nqq: -0.5, note: 'Poseban oprost: ispričao se, gosn Dekster prihvatio je ispriku' },
  { id: 's12', at: '2026-12-12T12:00:00.000Z', player: 'Kreten', nqq: 1, note, quitAt: '2026-12-12' },
  { id: 's13', at: '2026-12-14T12:00:00.000Z', player: 'Tomo', nqq: 2, note: 'Rage quit', pain: true, quits: 1, quitAt: '2026-12-14' },
];
