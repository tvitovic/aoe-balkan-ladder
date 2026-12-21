// Local test of Deksterova crna lista without Discord: runs the bot's /crna-lista code against a file
// (crna-local.json in the site folder), which the local site reads when config crnaListaUrl is "crna-local.json".
//   node test/crna-local.mjs stanje
//   node test/crna-local.mjs upis Valanar [--bol] [--nqq 2] [--razlog "tekst"] [--kao neko]
//   node test/crna-local.mjs oprost Athena [--nqq 1] [--razlog "tekst"]
//   node test/crna-local.mjs ponisti
//   node test/crna-local.mjs reset          (back to the list from the old page)
// --kao neko: as a player who is not gosn Dekster (to see the refusal).
import fs from 'fs';
import { crnaCommand } from '../src/crna.js';
import { SEED } from '../src/crna-seed.js';

const FILE = new URL('../../crna-local.json', import.meta.url);
const DEKSTER = '720353802506731521';
const [sub = 'stanje', ...rest] = process.argv.slice(2);
const flags = {}; const args = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) { const k = rest[i].slice(2); flags[k] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true; }
  else args.push(rest[i]);
}

const read = () => (fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')).entries : SEED);
const write = (entries) => fs.writeFileSync(FILE, JSON.stringify({ entries, dekster: DEKSTER }, null, 1));
if (sub === 'reset') { write(SEED); console.log('Lista vraćena na stanje sa stare stranice.'); process.exit(0); }
if (!fs.existsSync(FILE)) write(SEED);

const env = {
  SITE: 'https://tvitovic.github.io/aoe-balkan-ladder', LADDER_URL: 'http://127.0.0.1:8611/?lang=sh', CRNA_LISTA_ADMINS: DEKSTER,
  STATE: { get: async () => JSON.stringify(read()), put: async (k, v) => write(JSON.parse(v)) },
};
const options = [];
if (args[0]) options.push({ name: 'igrac', value: args.join(' ') });
if (flags.bol) options.push({ name: 'dusevna_bol', value: true });
if (flags.nqq) options.push({ name: 'nqq', value: String(flags.nqq) });   // as Discord sends it now: text
if (flags.razlog) options.push({ name: 'razlog', value: flags.razlog });
const member = flags.kao ? { user: { id: '1', username: flags.kao }, permissions: '0' } : { user: { id: DEKSTER, username: 'dekster' }, permissions: '0' };

const res = await crnaCommand(env, { type: 2, member, data: { name: 'crna-lista', options: [{ type: 1, name: sub, options }] } });
const b = await res.json();
console.log(`\nBot odgovara${b.data.flags ? ' (vidi samo onaj ko je pokrenuo komandu)' : ' u kanalu'}:\n`);
console.log(b.data.content);
console.log('\nOsvježi stranicu: http://127.0.0.1:8611/?lang=sh#crna');
