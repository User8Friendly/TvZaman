// Checks how series are put in order and scheduled, and which clips count as copies. Run: node tests/schedule.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { organise, readEpisode } from '../lib/episodes.js';
import { createSeen } from '../public/seen.js';
import { shelve, unshelve } from '../lib/shelf.js';
import { answer, channelsOf, scheduleAt } from '../lib/onair.js';
import { choose } from '../public/ticks.js';
import { yearOf, programmeYear, together } from '../public/years.js';
import { spotOrNot } from '../lib/spots.js';
import { partOfDay, homesOf } from '../lib/grid.js';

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
assert.deepEqual(read('مسلسل ولد الناس | الحلقة الثانية العشر'), ['ولد الناس', 1, 12]);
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

// adverts: short ones air wherever they were filed, collections don't
for (const [title, secs, cats, what] of [
  ['PUB maroc 80s اشهارات مغربية قديمة', 607, ['ads'], 'collection'], ['الاعلانات التجارية عام 1987', 90, ['ads'], 'collection'],
  ['إشهار صابون تيد 1993', 45, ['ads'], 'spot'], ['Publicité Tide Maroc', 46, ['theater'], 'spot'],
  ['أحسن و أغرب 10 إشهارات التسعينات', 332, ['theater'], 'collection'], ['JINGLE PUB 2M MAROC 1996', 374, ['tv'], 'collection'],
  ['جيهان نصر: بدأت في الإعلانات', 805, ['tv'], null], ['كوكتيل أغاني التسعينات', 5175, ['songs'], null], ['إعلان الوحدة اليمنية', 91, ['news'], null],
]) assert.equal(spotOrNot({ title, secs }, cats), what, title);

// the year a clip is from
for (const [title, year] of [['إشهار تيد سنة ١٩٩٣', 1993], ['Pub Tide 1994-1995', 1994], ['Dallas 1978 - 1991', null], ['مسلسل قديم', null], ['Tel 05221998123', null]]) assert.equal(yearOf({ title }), year, title);
assert.equal(programmeYear({ title: 'سباق 2000 متر' }, '80'), null);
assert.equal(programmeYear({ title: 'مباراة 2000' }, '90'), 2000);
assert.equal(programmeYear({ title: 'مباراة 2004' }, '00'), 2004);

// the real lineup: every decade and country
const data = JSON.parse(fs.readFileSync(new URL('../public/data/retro.json', import.meta.url)));
const { guide, shelves } = shelve(data);
const HOUR = 3600000, DAY = 24 * HOUR, MINUTE = 60000, start = Date.UTC(2026, 11, 24);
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
    if (!channels[0].episodesAt) {
      const aired = new Set(channels.flatMap(ch => ch.videos.map(v => v.id)));
      for (const id of plan.copies) assert(!aired.has(id), `${where}: copy ${id} airs`);
      for (const ch of channels) ch.videos.forEach((v, i) => {
        const before = ch.videos[i - 1];
        if (before && v.cats.includes('ads') && !before.cats.includes('ads')) assert(together(yearOf(v), programmeYear(before, decade)), `${where}: an advert of ${yearOf(v)} among the series`);
      });
      continue;
    }
    // the next day never brings a channel's programmes back in the same order
    for (let t = start, before = null; t < start + 7 * DAY; t += DAY) {
      const lists = channels.map(ch => ch.programmeAt(t + 17 * HOUR).videos.filter(v => !v.cats.includes('ads')).map(v => v.id));
      if (before) lists.forEach((l, k) => assert(l.length < 6 || l.join() !== before[k].join(), `${where}: channel ${k + 1} repeats the day before`));
      before = lists;
    }
    // ten days of the mix, part by part: no copies, no episodes, always something on, and the clock never runs backwards
    const inShow = new Set(plan.shows.flatMap(s => s.episodes.flat().map(v => v.id)));
    let twice = 0, looks = 0;
    for (let t = start; t < start + 10 * DAY;) {
      const { part } = channels[0].programmeAt(t);
      assert(part.start === t && part.end > t, `${where}: ${part.id} follows the part before`);
      for (const ch of channels) {
        const { videos } = ch.programmeAt(t);
        assert(videos.length, `${where}: nothing on channel ${ch.id} in ${part.id}`);
        // a few short adverts between programmes
        const line = videos.map(v => (v.cats.includes('ads') ? 'a' : '-')).join('');
        assert(!/a{4}/.test(line), `${where}: a long break on channel ${ch.id} in ${part.id}`);
        assert(videos.every(v => !v.cats.includes('ads') || v.secs - (v.start || 0) <= 120), `${where}: a long advert`);
        let year = null; // of the last programme that says it
        for (const v of videos) {
          if (!v.cats.includes('ads')) year = programmeYear(v, decade) ?? year;
          else assert(together(yearOf(v), year), `${where}: an advert of ${yearOf(v)} after a programme of ${year} on channel ${ch.id} in ${part.id}`);
        }
        for (const v of videos) assert(!plan.copies.has(v.id) && !inShow.has(v.id), `${where}: ${v.id} airs in the mix`);
      }
      // flipping through the channels finds different things: over the first half, hardly ever one clip on two channels, where there are enough
      for (let s = 60; s < (part.end - part.start) / 2000; s += 300, looks++) {
        const now = channels.map(ch => { const { videos } = ch.programmeAt(t); return videos[scheduleAt(videos, s).i]; }).filter(v => !v.cats.includes('ads')).map(v => v.id);
        twice += now.length - new Set(now).size;
      }
      t = part.end;
    }
    assert(shelf.clips.length < 300 || twice < looks, `${where}: the same clip on several channels: ${twice} in ${looks} looks`);
    // sixty days of series
    const aired = new Map();
    channels.forEach((ch, k) => {
      const all = new Map();
      for (let t = start; t < start + 60 * DAY; t += HOUR) for (const e of ch.episodesAt(t).episodes) all.set(e.id, e);
      for (const { start: at, videos } of all.values()) {
        const show = plan.shows.find(s => s.episodes.some(x => x[0].id === videos[0].id));
        const day = Math.floor((at - start) / DAY);
        (aired.get(show) || aired.set(show, []).get(show)).push({ k, day, minute: (at - start - day * DAY) / MINUTE, no: show.episodes.findIndex(x => x[0].id === videos[0].id) });
      }
    });
    assert.equal(aired.size, plan.shows.length, `${where}: every series airs`);
    const hours = homesOf(c.code);
    for (const [show, times] of aired) {
      const child = show.episodes[0][0].cats.some(x => x === 'cartoons' || x === 'kids');
      const isFirst = t => (child ? hours.children : hours.grown).some(([first]) => t.minute >= first && t.minute <= first + 20);
      const firsts = times.filter(isFirst).sort((a, b) => a.day - b.day), repeats = times.filter(t => !isFirst(t));
      assert.equal(new Set(firsts.map(t => `${t.k}/${t.minute}`)).size, 1, `${where}: ${show.key} keeps its channel and hour`);
      firsts.forEach((t, i) => assert.equal(t.no, (firsts[0].no + i) % show.episodes.length, `${where}: ${show.key} in order`));
      const first = new Map(firsts.map(t => [t.day, t.no]));
      for (const t of repeats) if (first.has(t.day - 1)) assert.equal(t.no, first.get(t.day - 1), `${where}: ${show.key} repeats the day after`);
    }
  }
}
// what follows on a channel is from around the same year, where the years are known
for (const place of ['80-MA', '90-MA', '00-MA', '80-EG', '90-SA']) {
  let near = 0, all = 0;
  for (const ch of channelsOf(shelves[place], place.replace('-', '/'))) for (let h = 0; h < 72; h++) {
    const { part, videos } = ch.programmeAt(start + h * HOUR);
    if (part.start !== start + h * HOUR) continue;
    const years = videos.filter(v => !v.cats.includes('ads')).map(v => programmeYear(v, place.split('-')[0])).filter(y => y !== null);
    years.slice(1).forEach((y, i) => { all++; near += together(y, years[i]); });
  }
  assert(near / all > 0.65, `${place}: only ${near} of ${all} programmes are from around the year of the one before`);
}
// the hours of the day: Morocco in the 80s and 90s has enough of everything
{
  const on = (decade, code, local, off = new Set()) => {
    const lists = channelsOf(shelves[`${decade}-${code}`], `${decade}/${code}`, off).map(ch => ch.programmeAt(local).videos.filter(v => !v.cats.includes('ads')));
    return ids => lists.filter(vs => { const { i } = scheduleAt(vs, 600); return vs[i].cats.some(x => ids.includes(x)); }).length;
  };
  const day = (d, h, m = 0) => Date.UTC(2027, 0, d, h, m); // 1 January 2027 is a Friday
  const mostly = (what, count) => assert(count >= 6, `${what}: ${count} channels of 12`);
  for (const era of ['80', '90']) {
    mostly('cartoons on Monday at 17:00', on(era, 'MA', day(4, 17))(['cartoons', 'kids']));
    mostly('sports on Sunday afternoon', on(era, 'MA', day(3, 16))(['sports']));
    mostly('films, plays, songs and series after midnight', on(era, 'MA', day(4, 0, 30))(['movies', 'theater', 'songs', 'series']));
    assert(on(era, 'MA', day(4, 22))(['cartoons', 'kids']) <= 1, 'no cartoons late in the evening');
  }
  // where an hour is short of clips, cartoons and prayers don't fill it as long as there is something else
  for (const code of ['SA', 'MA', 'EG', 'KW', 'JO']) for (const h of [14, 22]) assert.equal(on('90', code, day(4, h))(['cartoons', 'kids', 'religious']), 0, `90/${code}: cartoons or prayers at ${h}:00`);
  // the ticks rule: cartoons alone are on at any hour
  const others = new Set(shelves['90-MA'].cats.map(x => x.id).filter(id => id !== 'cartoons'));
  for (const h of [3, 12, 22]) assert.equal(on('90', 'MA', day(4, h), others)(['cartoons']), 12, `only cartoons at ${h}:00`);
  assert.equal(partOfDay('MA', day(4, 20, 30)).weights.news, 8);
  assert.equal(partOfDay('EG', day(4, 21)).weights.news, 8);
  assert.equal(partOfDay('SA', day(4, 21, 30)).weights.news, 8);
  assert.equal(partOfDay('SA', day(1, 12, 30)).weights.religious, 8);
  assert.equal(partOfDay('SA', day(1, 16)).weights.sports, 8);
  assert.equal(partOfDay('MA', day(1, 17)).weights.cartoons, 7);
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
  assert.equal(JSON.parse(store['tvzaman:seen']).length, 6); // and none is forgotten
  // two tabs: neither forgets what was watched in the other
  const [one, two] = [createSeen(storage), createSeen(storage)];
  one.add('x', 20); two.add('y', 21); one.add('z', 22);
  assert.deepEqual(JSON.parse(store['tvzaman:seen']).slice(-3).map(x => x[0]), ['x', 'y', 'z']);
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
  const here = channelsOf(shelves['80-MA'], '80/MA')[2];
  const { videos, part } = here.programmeAt(when);
  const at = scheduleAt(videos, (when - part.start) / 1000);
  assert.deepEqual([a.status, a.clips.length, a.clips[0].id, a.offset, a.total], [200, 8, videos[at.i].id, at.offset, videos.length]);
  assert.equal((await ask(`d=80&c=MA&n=3&from=${a.from}&part=${a.part}`, page, { when, limit: false })).clips[0].id, videos[(at.i + 8) % videos.length].id);
  // once that part of the day is over, what is on now
  const later = await ask(`d=80&c=MA&n=3&from=${a.from}&part=${a.part}`, page, { when: a.until, limit: false });
  assert.notEqual(later.part, a.part);
  assert.deepEqual([later.clips[0].id, later.offset], [here.programmeAt(a.until).videos[0].id, 0]);
  // the visitor's own clock: the same moment is another hour in Casablanca, Dubai and Los Angeles
  for (const tz of [60, 240, -480]) {
    const x = await ask(`d=80&c=MA&n=3&tz=${tz}`, page, { when, limit: false });
    const local = here.programmeAt(when + tz * MINUTE).part;
    assert.deepEqual([x.part, x.until], [local.id, local.end - tz * MINUTE]);
    for (const e of x.episodes) assert(Math.abs(e.start - when) < DAY);
  }
  const songs = await ask(`d=80&c=MA&n=3&off=${shelves['80-MA'].cats.map(c => c.id).filter(id => id !== 'songs')}`);
  assert(songs.clips.every(v => v.cats.includes('songs')));
  for (const [q, status] of [['d=80&c=XX&n=1', 404], ['d=80&c=MA&n=13', 404], ['d=80&c=MA', 404], ['d=../x&c=MA&n=1', 400], ['d=80&c=MA&n=1&from=-1', 400], ['d=80&c=MA&n=1&off=%2F', 400], ['d=80&c=MA&n=1&tz=9999', 400], ['d=80&c=MA&n=1&tz=x', 400]]) assert.equal((await ask(q)).status, status, q);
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
