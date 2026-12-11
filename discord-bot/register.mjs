// Registers the /lobby command on one Discord server (shows up at once).
// Run in your own terminal; the token stays on your machine:
//   $env:DISCORD_TOKEN="..."; $env:DISCORD_APP_ID="..."; $env:DISCORD_GUILD_ID="..."; node register.mjs
const { DISCORD_TOKEN, DISCORD_APP_ID, DISCORD_GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !DISCORD_APP_ID || !DISCORD_GUILD_ID) throw new Error('Set DISCORD_TOKEN, DISCORD_APP_ID and DISCORD_GUILD_ID');
const commands = [{
  name: 'lobby',
  description: 'Pronađi balkan lobi i objavi ga ovdje',
  options: [{ type: 3, name: 'id', description: 'ID lobija ili aoe2de:// link (prazno = pronađi sam)', required: false }],
}];
const r = await fetch(`https://discord.com/api/v10/applications/${DISCORD_APP_ID}/guilds/${DISCORD_GUILD_ID}/commands`, {
  method: 'PUT',
  headers: { Authorization: `Bot ${DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(commands),
});
console.log(r.status, r.ok ? 'Komanda /lobby je registrovana.' : await r.text());
