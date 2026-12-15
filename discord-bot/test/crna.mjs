// Deksterova crna lista commands with a fake KV: node test/crna.mjs
import { crnaCommand, crnaAutocomplete, listJson } from '../src/crna.js';
const kv = new Map();
const env = { SITE: 'https://tvitovic.github.io/aoe-balkan-ladder', LADDER_URL: 'https://aoebalkan.com/sh/balkan-tablica', CRNA_LISTA_ADMINS: '720353802506731521',
  STATE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v) } };
const dekster = { user: { id: '720353802506731521', username: 'dekster' }, permissions: '0' };
const someone = { user: { id: '1', username: 'neko' }, permissions: '0' };
const cmd = (member, name, options = []) => ({ type: 2, member, data: { name: 'crna-lista', options: [{ type: 1, name, options }] } });
const show = async (label, res) => { const b = await res.json(); console.log(`-- ${label}\n${b.data.content ?? JSON.stringify(b.data.choices?.map((c) => c.name))}${b.data.flags ? '   (samo on vidi)' : ''}`); };

await show('stanje', await crnaCommand(env, cmd(someone, 'stanje')));
await show('upis kao admin servera (ne smije)', await crnaCommand(env, cmd({ user: { id: '2', username: 'admin' }, permissions: '8' }, 'upis', [{ name: 'igrac', value: 'tomo' }])));
await show('upis bez dozvole', await crnaCommand(env, cmd(someone, 'upis', [{ name: 'igrac', value: 'tomo' }])));
await show('upis Valanar + duševna bol', await crnaCommand(env, cmd(dekster, 'upis', [{ name: 'igrac', value: 'valanar' }, { name: 'dusevna_bol', value: true }])));
await show('oprost Athena 1', await crnaCommand(env, cmd(dekster, 'oprost', [{ name: 'igrac', value: 'Athena' }, { name: 'nqq', value: 1 }, { name: 'razlog', value: 'donijela rakiju' }])));
await show('oprost Dejan (već 0)', await crnaCommand(env, cmd(dekster, 'oprost', [{ name: 'igrac', value: 'Dejan' }])));
await show('poništi', await crnaCommand(env, cmd(dekster, 'ponisti')));
await show('autocomplete "ce"', await crnaAutocomplete(env, { type: 4, data: { name: 'crna-lista', options: [{ type: 1, name: 'upis', options: [{ name: 'igrac', value: 'ce', focused: true }] }] } }));
const j = await (await listJson(env)).json();
console.log('-- JSON', j.entries.length, 'upisa, dekster', j.dekster);
