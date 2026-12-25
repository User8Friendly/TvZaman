#!/usr/bin/env node
// Builds the site into dist/, where Cloudflare Pages publishes it from. Of the clip list only the guide goes to
// visitors; the clips and the admin panel go into a folder whose name only the server functions know (lib/folder.gen.js).
// On Cloudflare it also refreshes the live channels first. Run: node scripts/build-site.mjs
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { shelve } from '../lib/shelf.js';

const root = path.join(import.meta.dirname, '..');
const from = (...p) => path.join(root, 'public', ...p);
const to = (...p) => path.join(root, 'dist', ...p);
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const write = (f, data) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data)); };

// The live channels: checked again at every build. If that goes wrong the site keeps the list of the repository.
function refreshLive() {
  const file = from('data/channels.json');
  const before = fs.readFileSync(file);
  const count = () => read(file).countries.reduce((n, c) => n + c.channels.length, 0);
  const had = count();
  const run = (...cmd) => execFileSync(cmd[0], cmd.slice(1), { cwd: root, stdio: 'inherit', timeout: 6 * 60000 });
  try {
    for (const name of ['database', 'iptv']) if (!fs.existsSync(path.join(root, 'vendor', name))) run('git', 'clone', '--depth', '1', `https://github.com/iptv-org/${name}`, `vendor/${name}`);
    run('node', 'scripts/youtube-live.mjs');
    run('node', 'scripts/build-playlists.mjs', '--check');
    if (count() < had / 2) throw new Error(`only ${count()} channels, there were ${had}`);
  } catch (e) {
    console.warn(`Live channels not refreshed: ${e.message}`);
    fs.writeFileSync(file, before);
  }
}
if (process.env.CF_PAGES) refreshLive();

fs.rmSync(to(), { recursive: true, force: true });
const privately = new Set(['data', 'admin.html', 'admin.js', 'admin.css']);
fs.cpSync(from(), to(), { recursive: true, filter: f => !privately.has(path.relative(from(), f)) });
write(to('data/channels.json'), read(from('data/channels.json')));
// a page must never meet the scripts or styles of an older version in a visitor's browser
execFileSync('node', [path.join(import.meta.dirname, 'stamp.mjs'), to()], { stdio: 'inherit' });

const { guide, shelves } = shelve(read(from('data/retro.json')));
write(to('data/guide.json'), guide);
const folder = `s-${randomBytes(16).toString('hex')}`;
for (const [place, shelf] of Object.entries(shelves)) write(to(folder, `${place}.json`), shelf);
write(path.join(root, 'lib/folder.gen.js'), `export const FOLDER = '${folder}';\n`);

// the panel, which functions/admin/[[path]].js gives to whoever has the password
fs.mkdirSync(to(folder, 'admin/data'), { recursive: true });
fs.copyFileSync(from('admin.html'), to(folder, 'admin/index.html'));
for (const f of ['admin.js', 'admin.css', 'data/review.json']) fs.copyFileSync(from(f), to(folder, 'admin', f));

// search engines should find the site at its own domain, not at Cloudflare's address
write(to('_headers'), 'https://:project.pages.dev/*\n  X-Robots-Tag: noindex\nhttps://:version.:project.pages.dev/*\n  X-Robots-Tag: noindex\n');
console.log(`Built dist/: ${Object.keys(shelves).length} shelves, ${Object.values(shelves).reduce((n, s) => n + s.clips.length, 0)} clips`);
