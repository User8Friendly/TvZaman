// Checks how series are put in order and scheduled, and which clips count as copies. Run: node tests/schedule.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { organise, readEpisode } from '../lib/episodes.js';
import { createSeen } from '../public/seen.js';
import { shelve, unshelve } from '../lib/shelf.js';
import { answer, channelsOf, scheduleAt } from '../lib/onair.js';
import { choose } from '../public/ticks.js';
import { partAt } from '../public/airing.js';

let n = 0;
const clip = (title, secs = 2400, channel = 'a') => ({ id: `v${n++}`, title, secs, channel });
const read = title => { const e = readEpisode(title); return e && [e.name, e.season, e.episode]; };

// titles as uploaders write them
assert.deepEqual(read('مسلسل أرابيسك | الحلقة الخامسة والثلاثون | Arabesque Series'), ['أرابيسك', 1, 35]);
assert.deepEqual(read('المال والبنون جـ2: الحلقة 15 من 31'), ['المال والبنون', 2, 15]);
assert.deepEqual(read('المسلسل النادر | امي الحبيبة | 1982 : امينة رزق | الحلقة الاخيرة'), ['امي الحبيبة', 1, Infinity]);
assert.deepEqual(read('الحلقة 27 من الكابتن ماجد الجزء الثاني'), ['الكابتن ماجد', 2, 27]);
assert.deepEqual(read('المسلسل اللبناني بالفصحى(اللعبة) ح1 بطولة جورج شهلوب 1977'), ['اللعبة', 1, 1]);
assert.deepEqual(read('Dessin animé - Popeye le Marin - S02E06 - Deux visages'), ['Popeye le Marin', 2, 6]);
assert.deepEqual(read('المسلسل النادر/حالة خاصة❤️الحلقةالحادية عشر1985'), ['حالة خاصة', 1, 11]);
assert.deepEqual(read('برنامج حروف لعام 1415 من تقديم ماجد الشبل الحلقة الحادية عشر.'), ['حروف لعام 1415', 1, 11]);
assert.equal(readEpisode('مسرحية الحلقة فيها وفيها كاملة 1976'), null);
assert.equal(readEpisode('إشهار زبدة لابريري سنة 1998'), null);

// seasons and episodes in order, however the list and the spelling are
{
  const { shows, copies } = organise([
    clip('مسلسل الراية البيضاء الموسم الثاني الحلقة 1'), clip('الراية البيضا الحلقة 10'), clip('مسلسل الراية البيضاء الحلقة 2'), clip('الراية البيضاء الحلقة الأولى'),
    clip('الراية البيضاء - الحلقة 2 كاملة HD', 2410, 'b'), clip('الراية البيضاء الحلقة 10 لقطة', 90, 'b'),
  ]);
  assert.equal(shows.length, 1);
  assert.deepEqual(shows[0].episodes.map(e => { const x = readEpisode(e[0].title); return `${x.season}x${x.episode}`; }), ['1x1', '1x2', '1x10', '2x1']);
  assert.equal(copies.size, 1); // the second upload of episode 2, but not the short excerpt of episode 10
}
// parts are not copies; the same clip under nearly the same title is; two episodes named by subject are not
{
  const play = [clip('مسرحية الحراز - الجزء 2', 3600), clip('مسرحية الحراز - الجزء 1', 3600)];
  const o = organise([...play, clip('إشهار علكة فلاش سنة 1994', 45), clip('إشهار علكة فلاش 1994', 45, 'b'),
    clip('Il était une fois la Vie - La bouche et les dents', 1526), clip('Il était une fois la Vie - Les os et le squelette', 1527)]);
  assert.deepEqual(o.sets, [[play[1], play[0]]]);
  assert.equal(o.copies.size, 1);
}

// the real lineup: every decade and country
const data = JSON.parse(fs.readFileSync(new URL('../public/data/retro.json', import.meta.url)));
const { guide, shelves } = shelve(data);
const HOUR = 3600000, start = Date.UTC(2026, 11, 24);
for (const [decade, countries] of Object.entries(data.decades)) {
  for (const c of countries) {
    const where = `${decade}/${c.code}`;
    const shelf = JSON.parse(JSON.stringify(shelves[`${decade}-${c.code}`])); // as the server reads it
    const plan = unshelve(shelf);
    for (const [copy, kept] of organise(shelf.clips).copies) assert(!plan.copies.has(kept), `${where}: ${copy} gives way to a clip that doesn't air`);
    const channels = channelsOf(shelf, where);
    // the page works out the number of channels from the guide, without the clips
    const inGuide = guide.decades[decade].find(x => x.code === c.code);
    for (const [off, langs] of [[[], []], [['ads', 'songs'], []], [[], ['ar']], [shelf.cats.slice(1).map(x => x.id), ['fr', 'en']]].map(x => x.map(y => new Set(y)))) {
      assert.equal(channelsOf(shelf, where, off, langs).length, Math.min(12, choose(inGuide, off, langs).clips), `${where}: channels in the guide`);
    }
    const mixed = new Set(channels.flatMap(ch => ch.videos.map(v => v.id)));
    for (const id of plan.copies) assert(!mixed.has(id), `${where}: copy ${id} airs`);
    if (!channels[0].episodesAt) continue;
    // sixty days, looked at every hour, half a minute in
    const aired = new Map();
    for (let h = 0; h < 60 * 24; h++) channels.forEach((ch, k) => {
      const when = start + h * HOUR + 30000;
      const e = ch.episodesAt(when).episodes[0];
      if (!e || partAt(e, when)?.offset !== 30) return;
      const show = plan.shows.find(s => s.episodes.includes(e.videos)) || plan.shows.find(s => s.episodes.some(x => x[0] === e.videos[0]));
      (aired.get(show) || aired.set(show, []).get(show)).push({ h, k, no: show.episodes.findIndex(x => x[0] === e.videos[0]) });
      assert(!mixed.has(e.videos[0].id), `${where}: an episode airs in the mix too`);
    });
    assert.equal(aired.size, plan.shows.length, `${where}: every series airs`);
    for (const [show, times] of aired) {
      assert.equal(new Set(times.map(t => `${t.k}/${t.h % 12}`)).size, 1, `${where}: ${show.key} keeps its channel and hour`);
      const nos = times.filter((t, i) => i % 2 === 0).map(t => t.no);
      nos.forEach((no, i) => assert.equal(no, (nos[0] + i) % show.episodes.length, `${where}: ${show.key} in order`));
      times.forEach((t, i) => i % 2 && assert.equal(t.no, times[i - 1].no, `${where}: ${show.key} repeats the same day`));
    }
  }
}
// watched clips: skipped, remembered, and back again once nothing new is left
{
  const store = {};
  const storage = () => ({ getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } });
  const videos = 'abcdef'.split('').map(id => ({ id }));
  let seen = createSeen(storage), i = 0;
  const order = [];
  for (let t = 1; t <= 9; t++) { i = seen.pick(videos, i, { now: t }); order.push(videos[i].id); seen.add(videos[i].id, t); i = (i + 1) % 6; }
  assert.equal(order.join(''), 'abcdefabc');
  seen = createSeen(storage);
  assert.equal(videos[seen.pick(videos, 1, { now: 9e9 })].id, 'd'); // a, b and c were watched last
  assert.equal(createSeen(() => { throw new Error('blocked'); }).pick(videos, 2), 2);
}
// what the server gives away: a few clips at a time, to the site's own page only
{
  const page = { 'Sec-Fetch-Site': 'same-origin' };
  const ask = async (q, headers = page, o = { limit: false }) => {
    const r = await answer(new Request(`https://tv.test/api/channel?${q}`, { headers }), async p => shelves[p] || null, o);
    return { status: r.status, ...(await r.json()) };
  };
  const when = start + 5 * HOUR;
  const a = await ask('d=80&c=MA&n=3', page, { when, limit: false });
  const { videos } = channelsOf(shelves['80-MA'], '80/MA')[2];
  const at = scheduleAt(videos, when);
  assert.deepEqual([a.status, a.clips.length, a.clips[0].id, a.offset, a.total], [200, 8, videos[at.i].id, at.offset, videos.length]);
  assert.equal((await ask(`d=80&c=MA&n=3&from=${a.from}`)).clips[0].id, videos[(at.i + 8) % videos.length].id);
  const songs = await ask(`d=80&c=MA&n=3&off=${shelves['80-MA'].cats.map(c => c.id).filter(id => id !== 'songs')}`);
  assert(songs.clips.every(v => v.cats.includes('songs')));
  for (const [q, status] of [['d=80&c=XX&n=1', 404], ['d=80&c=MA&n=13', 404], ['d=80&c=MA', 404], ['d=../x&c=MA&n=1', 400], ['d=80&c=MA&n=1&from=-1', 400], ['d=80&c=MA&n=1&off=%2F', 400]]) assert.equal((await ask(q)).status, status, q);
  assert.equal((await ask('d=80&c=MA&n=1', {})).status, 403);
  assert.equal((await ask('d=80&c=MA&n=1', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await ask('d=80&c=MA&n=1', { Referer: 'https://tv.test/' })).status, 200);
  const many = [];
  for (let n = 0; n < 45; n++) many.push((await ask('d=80&c=MA&n=1', { ...page, 'CF-Connecting-IP': '1.2.3.4' }, {})).status);
  assert.deepEqual([many[39], many[44]], [200, 429]);
  assert.equal((await ask('d=80&c=MA&n=1', { ...page, 'CF-Connecting-IP': '5.6.7.8' }, {})).status, 200);
  const text = JSON.stringify(guide);
  assert(!Object.values(shelves).some(x => x.clips.some(v => text.includes(v.id))), 'no clip ids in the guide');
}
console.log('all passed');
