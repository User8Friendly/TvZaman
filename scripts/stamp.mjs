// Gives every script and stylesheet the site loads an address that changes with its content (style.css?v=1a2b3c4d).
// Browsers keep files for a while: without this, the new page can meet the old stylesheet right after an update
// and the TV falls apart. build-site.mjs runs it on dist/, the copy that is published: node scripts/stamp.mjs dist
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = process.argv[2] || 'dist';
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const names = fs.readdirSync(root);
const pages = names.filter(f => f.endsWith('.html')), scripts = names.filter(f => f.endsWith('.js')), sheets = names.filter(f => f.endsWith('.css'));

// one version for all of them: a script's address must be the same wherever it is imported from
const hash = createHash('sha256');
for (const f of [...scripts, ...sheets, 'vendor/hls.min.js']) hash.update(f).update(read(f));
const v = hash.digest('hex').slice(0, 8);

let count = 0;
const stamp = (f, pattern) => {
  const out = read(f).replace(pattern, (_, before, file, after) => {
    if (!fs.existsSync(path.join(root, file))) throw new Error(`${f} loads ${file}, which does not exist`);
    count++;
    return `${before}${file}?v=${v}${after}`;
  });
  fs.writeFileSync(path.join(root, f), out);
};
for (const f of pages) stamp(f, /(<(?:script|link)\b[^>]*?\b(?:src|href)=")([\w./-]+\.(?:js|css))(")/g);
for (const f of scripts) stamp(f, /(\b(?:from|import)\s*\(?\s*['"]\.\/)([\w./-]+\.js)(['"])/g);
if (!count) throw new Error('nothing to stamp');
console.log(`stamped ${count} addresses with ${v}`);
