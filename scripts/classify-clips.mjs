#!/usr/bin/env node
// Researches the clips waiting on the review page: which country the content really belongs to (the
// series, singer or show's origin, not the search that happened to find it), its decade and category,
// and a one-line reason you can check. Results go to data/ai-suggestions.json, which retro-search.mjs
// merges into the review queue and the lineup.
//
// Needs an Anthropic API key in ANTHROPIC_API_KEY (a repository secret in the hourly workflow); without
// one it does nothing. Only clips not researched yet are sent, in small batches, up to --max per run, the
// focus countries of data/search-terms.json first.
//
// Usage: node scripts/classify-clips.mjs [--max 150] [--batch 25] [--model claude-sonnet-5-5]
//          [--review public/data/review.json] [--out data/ai-suggestions.json]

import fs from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const MAX = Number(arg('max', 150));
const BATCH = Number(arg('batch', 25));
const MODEL = arg('model', process.env.CLASSIFY_MODEL || 'claude-sonnet-5-5');
const REVIEW = arg('review', 'public/data/review.json');
const OUT = arg('out', 'data/ai-suggestions.json');
const KEY = process.env.ANTHROPIC_API_KEY;
const BASE = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';

if (!KEY) { console.log('No ANTHROPIC_API_KEY: skipping the research step.'); process.exit(0); }

const readJSON = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : d);
const review = readJSON(REVIEW, null);
if (!review?.queue) { console.log(`No review queue at ${REVIEW}.`); process.exit(0); }
const file = readJSON(OUT, { version: 1, items: {} });
file.items ||= {};
const focus = new Set(readJSON('data/search-terms.json', {}).focus || []);

const countries = review.countries || {};
const categories = Object.keys(review.categories || {}).filter(k => k !== 'theatre');
const todo = review.queue
  .filter(q => !file.items[q.id])
  .sort((a, b) => (focus.has(b.country) ? 1 : 0) - (focus.has(a.country) ? 1 : 0) || b.rank - a.rank)
  .slice(0, MAX);
console.log(`${review.queue.length - Object.keys(file.items).length} clips not researched yet; doing ${todo.length}.`);

const SYSTEM = `You research old Arabic television clips for a retro TV website (70s, 80s, 90s and 2000s). For each YouTube video you get its title, the uploader, its length and the website's rough guess. Work out:
- c: the countries the CONTENT belongs to: where the series, show, singer, film or ad was made or broadcast. A Lebanese series uploaded by an Egyptian channel is "LB". Use only these codes: ${Object.keys(countries).join(', ')}, or "XX" for content shared by every Arab country (Arabic-dubbed cartoons, pan-Arab shows). Give one country unless the content really is shared (at most 3). Empty list if you cannot tell.
- d: the decades, from "70", "80", "90", "00" (2000 to 2009): from the year in the title or what you know. Usually one.
- k: categories, from: ${categories.join(', ')}. Usually one.
- conf: "high" only when the title or well-known facts settle it (a named country, a famous series or singer). "medium" for a reasoned guess. "low" when you are unsure. Never guess a famous work you do not recognise.
- skip: true when it is not old Arab TV content: commentary or reactions, modern material, foreign-language material with no Arabic TV connection, home videos, tourism clips.
- why: at most 15 words naming the evidence, e.g. "Egyptian series starring Mohamed Sobhi" or "Hassan II speech: Moroccan state TV".
Answer with a JSON array only, one object per video, in the same order: [{"id":"...","c":["MA"],"d":["80"],"k":["ads"],"conf":"high","skip":false,"why":"..."}]`;

async function ask(batch) {
  const lines = batch.map(q => `${q.id} | ${q.title.replace(/\s+/g, ' ').slice(0, 160)} | uploader: ${(q.uploader || '').replace(/\s+/g, ' ').trim().slice(0, 40)} | ${Math.round((q.secs || 0) / 60)} min | guess: ${q.country} ${q.decade}s ${q.channel}`);
  const res = await fetch(`${BASE}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 4096, system: SYSTEM, messages: [{ role: 'user', content: lines.join('\n') }] }),
  });
  if (!res.ok) throw new Error(`API ${res.status} ${(await res.text()).slice(0, 200)}`);
  const text = (await res.json()).content?.map(b => b.text || '').join('') || '';
  const m = /\[[\s\S]*\]/.exec(text);
  if (!m) throw new Error('no JSON in the answer');
  return JSON.parse(m[0]);
}

const clean = (a, ids) => {
  if (!a || !ids.has(a.id)) return null;
  const pick = (v, ok, n) => [...new Set((Array.isArray(v) ? v : []).map(String).filter(ok))].slice(0, n);
  return {
    c: pick(a.c, x => x === 'XX' || x in countries, 3),
    d: pick(a.d, x => ['70', '80', '90', '00'].includes(x), 3),
    k: pick(a.k, x => categories.includes(x), 3),
    conf: ['high', 'medium', 'low'].includes(a.conf) ? a.conf : 'low',
    skip: a.skip === true,
    why: String(a.why || '').slice(0, 160),
    by: 'api',
  };
};

let done = 0;
for (let i = 0; i < todo.length; i += BATCH) {
  const batch = todo.slice(i, i + BATCH);
  try {
    const ids = new Set(batch.map(q => q.id));
    for (const a of await ask(batch)) {
      const c = clean(a, ids);
      if (c) { file.items[a.id] = { ...c, at: new Date().toISOString().slice(0, 10) }; done++; }
    }
  } catch (e) {
    console.log(`Stopping: ${e.message}`);
    break;
  }
  fs.writeFileSync(OUT, JSON.stringify(file, null, 1) + '\n'); // saved after every batch
  console.log(`  ${Math.min(i + BATCH, todo.length)}/${todo.length}`);
}
fs.writeFileSync(OUT, JSON.stringify(file, null, 1) + '\n');
console.log(`Researched ${done} clips; ${Object.keys(file.items).length} in total.`);
