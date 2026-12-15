// Registers the bot's commands (/lobby, /crna-lista) on one Discord server (shows up at once).
// Run in your own terminal; the token stays on your machine:
//   $env:DISCORD_TOKEN="..."; $env:DISCORD_APP_ID="..."; $env:DISCORD_GUILD_ID="..."; node register.mjs
const { DISCORD_TOKEN, DISCORD_APP_ID, DISCORD_GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !DISCORD_APP_ID || !DISCORD_GUILD_ID) throw new Error('Set DISCORD_TOKEN, DISCORD_APP_ID and DISCORD_GUILD_ID');
const player = { type: 3, name: 'igrac', description: 'Igrač', required: true, autocomplete: true };
const commands = [{
  name: 'lobby',
  description: 'Pronađi balkan lobi i objavi ga ovdje',
  options: [{ type: 3, name: 'id', description: 'ID lobija ili aoe2de:// link (prazno = pronađi sam)', required: false }],
}, {
  name: 'crna-lista',
  description: 'Deksterova crna lista: tko je quittao, a da nije pitao',
  options: [
    { type: 1, name: 'upis', description: 'Upiši rage quit (samo gosn Dekster i admini)', options: [
      player,
      { type: 5, name: 'dusevna_bol', description: '+0,5 nqq za duševnu bol gosn Dekstera', required: false },
      { type: 10, name: 'nqq', description: 'Koliko nqq (zadano 1)', required: false, min_value: 0.1, max_value: 20 },
      { type: 3, name: 'razlog', description: 'Razlog (zadano: Rage quit)', required: false, max_length: 120 },
    ] },
    { type: 1, name: 'oprost', description: 'Poseban oprost (samo gosn Dekster i admini)', options: [
      player,
      { type: 10, name: 'nqq', description: 'Koliko nqq oprostiti (zadano 0,5)', required: false, min_value: 0.1, max_value: 20 },
      { type: 3, name: 'razlog', description: 'Razlog, npr. ispričao se', required: false, max_length: 120 },
    ] },
    { type: 1, name: 'ponisti', description: 'Poništi zadnji upis (samo gosn Dekster i admini)' },
    { type: 1, name: 'stanje', description: 'Pokaži tko je na crnoj listi' },
  ],
}];
const r = await fetch(`https://discord.com/api/v10/applications/${DISCORD_APP_ID}/guilds/${DISCORD_GUILD_ID}/commands`, {
  method: 'PUT',
  headers: { Authorization: `Bot ${DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(commands),
});
console.log(r.status, r.ok ? 'Komande /lobby i /crna-lista su registrovane.' : await r.text());
