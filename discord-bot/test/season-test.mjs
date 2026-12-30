// Sends the season winner's message, with today's standings and marked as a test, to #sparrows (or the channel id given).
// Nobody is pinged and the real announcement is not affected. Run in your own terminal (the token stays with you):
//   $env:DISCORD_TOKEN = Read-Host "Token"; node test/season-test.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seasonMessage, slugOf } from '../src/season.js';

const SPARROWS = '1580891358829219981';   // on the test server (417071323999764480), not the AoE Balkan one
const token = (process.env.DISCORD_TOKEN || '').trim(), id = process.argv[2] || SPARROWS, season = process.argv[3] || 'Season 1';
if (!token) { console.error('Prvo postavi token (vidi vrh ovog fajla).'); process.exit(1); }
const page = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8').match(/^LADDER_URL = "([^"]*)"/m)[1];

const r = await fetch(`https://discord.com/api/v10/channels/${id}`, { headers: { Authorization: `Bot ${token}` } });
if (!r.ok) { console.error({ 401: 'Token nije ispravan (401).', 403: 'Bot nema pristup tom kanalu (403).', 404: 'Kanal ne postoji ili bot nije na tom serveru (404).' }[r.status] || `Discord: ${r.status} ${await r.text()}`); process.exit(1); }
const channel = await r.json();

const dir = mkdtempSync(join(tmpdir(), 'sezona-')), root = fileURLToPath(new URL('../../', import.meta.url)), slug = slugOf(season);
try {
  console.log('Pravim sliku...');
  execFileSync('python', ['tools/season_card.py', season, dir], { cwd: root, stdio: 'inherit' });
  const message = seasonMessage(JSON.parse(readFileSync(join(dir, `${slug}.json`), 'utf8')), page, null, `attachment://${slug}.png`);
  message.content = `**(TEST)** ${message.content}`;
  delete message.nonce; delete message.enforce_nonce;
  // The picture is not on the site before the season's end: here it goes along as a file.
  const form = new FormData();
  form.append('payload_json', JSON.stringify({ ...message, attachments: [{ id: 0, filename: `${slug}.png` }] }));
  form.append('files[0]', new Blob([readFileSync(join(dir, `${slug}.png`))], { type: 'image/png' }), `${slug}.png`);
  const sent = await fetch(`https://discord.com/api/v10/channels/${channel.id}/messages`, { method: 'POST', body: form, headers: { Authorization: `Bot ${token}` } });
  if (!sent.ok) throw new Error(`Discord: ${sent.status} ${await sent.text()}`);
  console.log(`Poslato u #${channel.name}.`);
} catch (e) { console.error(e.message); process.exitCode = 1; } finally { rmSync(dir, { recursive: true, force: true }); }
