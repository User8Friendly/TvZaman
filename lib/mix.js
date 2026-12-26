// What the TV plays in Zaman mode: the ticked categories of one country and decade, spread over a dozen channels.
// What a channel shows follows the hours of the day (grid.js), so far as the ticks and the clips allow.
import { giveHomes, episodesAt } from './schedule.js';
import { partOfDay, homesOf } from './grid.js';
import { airtime, BETWEEN } from '../public/airing.js';

export const CHANNELS = 12;

// Categories that mean the same thing to a viewer share one tick; names are short, as on a TV page.
const SAME = { music: 'songs', theatre: 'theater' };
const NAMES = { tv: 'برامج ومنوعات', ads: 'إعلانات', songs: 'أغاني', kids: 'برامج أطفال' };

// One entry per category, one object per clip even when it is filed under several categories.
export function readCategories(channels) {
  const cats = new Map();
  const clips = new Map();
  for (const ch of channels) {
    const id = SAME[ch.id] || ch.id;
    if (!cats.has(id)) cats.set(id, { id, name: NAMES[id] || ch.ar, videos: [] });
    for (const v of ch.videos) {
      if (!clips.has(v.id)) clips.set(v.id, { ...v, cats: [] });
      const clip = clips.get(v.id);
      if (clip.cats.includes(id)) continue;
      clip.cats.push(id);
      cats.get(id).videos.push(clip);
    }
  }
  return [...cats.values()];
}

// A shuffle that comes out the same for everyone, so a channel shows the same thing on every screen.
function shuffled(list, seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const next = () => {
    h = (h + 0x6D2B79F5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Adverts and jingles come between two programmes, a few short ones at a time, as they did.
const BREAK = 3;            // at most so many in a break
const BREAK_LENGTH = 75;    // seconds after which no other one follows
const TWICE = 2;            // the same one comes at most so often in a part of the day

// How often each category comes up on a channel in a part of the day of so many seconds. Shares are of time, not of
// clips, since a goal is over sooner than a film. Thin categories don't repeat to fill their share: what the hour
// calls for goes first, and the rest of what is ticked makes up for what is missing. Nor do they fill all n channels
// at once: a country with five clips of news would have the same one on several channels. The turns are an average
// over the channels, such as 0.5.
function turnsFor(pools, weights, length, n) {
  const share = (list, weigh, seconds) => {
    const sum = list.reduce((a, p) => a + weigh(p), 0);
    return list.map(p => [p, Math.min(p.items.length, p.items.length * length / p.usual * APART / n, Math.max(1, Math.round(seconds * weigh(p) / sum / p.usual)))]);
  };
  const called = pools.filter(p => weights[p.id]);
  const out = called.length ? share(called, p => weights[p.id], length) : share(pools, () => 1, length);
  const rest = pools.filter(p => called.length && !weights[p.id]);
  for (const own of [false, true]) {
    const filled = out.reduce((a, [p, turns]) => a + turns * p.usual, 0);
    const more = rest.filter(p => OWN_HOURS.includes(p.id) === own);
    if (filled < length / 2 && more.length) out.push(...share(more, () => 1, length / 2 - filled));
  }
  return out;
}

// What has an hour of its own stays there: it only fills up another hour when nothing else is left to show.
const OWN_HOURS = ['cartoons', 'kids', 'religious', 'news', 'sports'];

const APART = 0.6; // of a category's clips, at most, on the air at the same time

const DAY = 86400000;
const long = item => item.reduce((a, v) => a + airtime(v), 0);

// How the breaks go on a channel with so many seconds of programmes: where there are few adverts, they are shorter
// and further apart.
function breaksFor(ads, total) {
  const spots = ads.items.length * TWICE;
  const between = Math.max(BETWEEN, total / spots);
  return { between, most: Math.min(BREAK, ads.items.length, Math.max(1, Math.floor(spots / (total / between)))) };
}

// A category's items without end: all of them in one order, then all of them in another.
function deckOf(items, seed) {
  const rounds = new Map();
  return at => {
    const round = Math.floor(at / items.length);
    if (rounds.size > 20) rounds.clear();
    if (!rounds.has(round)) rounds.set(round, shuffled(items, `${seed}/${round}`));
    return rounds.get(round)[at - round * items.length];
  };
}

const LATE_BY = 15 * 60; // seconds a programme may run on into an hour it doesn't belong to
const whole = item => item.reduce((a, v) => a + (v.secs || 300) - (v.start || 0), 0);

// plan is what organise() found: series air at their own hours (schedule.js) instead of in the mix, the
// parts of a longer thing follow each other, and second copies don't air.
// Gives the channels: { id, programmeAt(local), episodesAt(local) }, by the visitor's clock, or { id, videos, inOrder }
// when there is nothing but series.
export function buildChannels(cats, seed, plan) {
  const code = seed.split('/')[1];
  const ids = new Set(cats.flatMap(c => c.videos.map(v => v.id)));
  const wanted = v => ids.has(v.id);
  const setOf = new Map(plan.sets.flatMap(set => set.map(v => [v.id, set])));
  const inShow = new Set(plan.shows.flatMap(s => s.episodes.flat().map(v => v.id)));
  // the mix deals out items: a clip, or all the parts of something
  const items = videos => [...new Set(videos.filter(v => !inShow.has(v.id) && !plan.copies.has(v.id)).map(v => setOf.get(v.id) || v))].map(x => [x].flat());
  const n = Math.min(CHANNELS, [...ids].filter(id => !plan.copies.has(id)).length);
  const pools = cats.map(c => ({ id: c.id, items: c.id === 'ads' ? c.videos.filter(v => !plan.copies.has(v.id)).map(v => [v]) : items(c.videos) })).filter(c => c.items.length)
    .map(c => ({ ...c, usual: c.items.reduce((a, x) => a + long(x), 0) / c.items.length, deck: deckOf(c.items, `${seed}/${c.id}`) }));
  const programmes = pools.filter(c => c.id !== 'ads');
  const channels = Array.from({ length: n }, (_, k) => k);

  const shows = plan.shows.map(s => ({ ...s, episodes: s.episodes.filter(e => e.every(wanted)) })).filter(s => s.episodes.length);
  // hardly anything ticked but series: there is no mix to put between them, so they air one after another
  if (shows.length && new Set(pools.flatMap(c => c.items)).size < n * 4) {
    const others = pools.flatMap(c => c.items);
    return channels.map(k => {
      const mine = shows.filter((_, i) => i % n === k);
      if (!mine.length) mine.push(shows[k % shows.length]);
      const videos = [];
      for (let e = 0; e < Math.max(...mine.map(s => s.episodes.length)); e++) {
        for (const s of mine) videos.push(...(s.episodes[e] || []));
        if (others.length) videos.push(...others[(k + e * n) % others.length]);
      }
      return { id: String(k + 1), videos, inOrder: true };
    });
  }

  const ads = programmes.length ? pools.find(c => c.id === 'ads') : null;
  const mixed = programmes.length ? programmes : pools;
  // which categories come up in a part of the day, and how many of each on all the channels together
  const shares = part => turnsFor(mixed, part.weights, (part.end - part.start) / 1000, n)
    .map(([cat, turns]) => ({ cat, turns, all: Math.max(1, Math.round(turns * n)) }));

  // How many of a category were dealt before a part of the day, so that every part goes on where the last one
  // stopped. The weeks are all alike: it is enough to add up one.
  let week;
  function dealtBefore(part) {
    if (!week) {
      week = { sums: new Map(), total: new Map() };
      for (let t = 0; t < 7 * DAY;) {
        const p = partOfDay(code, t);
        week.sums.set(p.start, new Map(week.total));
        for (const { cat, all } of shares(p)) week.total.set(cat, (week.total.get(cat) || 0) + all);
        t = p.end;
      }
    }
    const nth = Math.floor(part.start / (7 * DAY));
    const sums = week.sums.get(part.start - nth * 7 * DAY);
    return cat => nth * (week.total.get(cat) || 0) + (sums.get(cat) || 0);
  }

  // The clips of every channel in a part of the day, in order from its start. The channels are filled side by side,
  // the one that is free first gets the next item, so that no two of them show the same thing at the same time.
  const kept = new Map();
  function programmesOf(part) {
    if (kept.has(part.id)) return kept.get(part.id);
    const before = dealtBefore(part);
    const next = partOfDay(code, part.end).weights;
    const length = (part.end - part.start) / 1000;
    const tables = channels.map(() => []);
    const hands = new Map();
    shares(part).forEach(({ cat, turns, all }, ci) => {
      hands.set(cat, { at: before(cat), passed: [] });
      // every channel gets its share; what doesn't divide goes to other channels every day
      const least = Math.floor(all / n), extra = all - least * n;
      for (const k of channels) {
        const mine = least + ((k * 5 + ci * 7 + part.day) % n < extra ? 1 : 0);
        for (let t = 0; t < mine; t++) tables[k].push({ at: (t + ((ci * 7 + k * 5) % 16) / 16) / mine, cat });
      }
    });
    const lines = channels.map(k => ({
      k, slots: tables[k].sort((a, b) => a.at - b.at), clock: 0, since: 0, last: null, had: new Set(), videos: [],
      ...(ads && breaksFor(ads, tables[k].reduce((a, s) => a + s.cat.usual, 0))),
      ad: k + Math.floor(part.start / DAY * 24) * 17,
    }));

    // the next item of a category that suits a channel now, or null
    const draw = (cat, line) => {
      const hand = hands.get(cat);
      const onAir = new Set(lines.filter(x => x !== line && x.clock > line.clock).map(x => x.last));
      const belongs = item => line.clock + whole(item) <= length + LATE_BY || item[0].cats.some(id => next[id]);
      const suits = item => !line.had.has(item) && !onAir.has(item);
      const take = fits => {
        const i = hand.passed.findIndex(fits);
        if (i >= 0) return hand.passed.splice(i, 1)[0];
        for (let tries = 0; tries < cat.items.length; tries++) {
          const item = cat.deck(hand.at++);
          if (fits(item)) return item;
          if (!hand.passed.includes(item)) hand.passed.push(item);
        }
        return null;
      };
      return take(x => suits(x) && belongs(x));
    };
    const show = (line, item) => {
      line.videos.push(...item);
      line.last = item;
      line.had.add(item);
      line.clock += long(item);
      line.since += long(item);
      if (!ads || line.since < line.between) return;
      line.since = 0;
      for (let i = 0, secs = 0; i < line.most && secs < BREAK_LENGTH; i++) {
        const spot = ads.deck(line.ad++);
        if (line.videos.at(-1) === spot[0]) continue;
        line.videos.push(...spot);
        secs += long(spot);
        line.clock += long(spot);
      }
    };
    for (;;) {
      const line = lines.filter(x => x.slots.length).sort((a, b) => a.clock - b.clock || a.k - b.k)[0];
      if (!line) break;
      const item = draw(line.slots.shift().cat, line);
      if (item) show(line, item);
    }
    // a channel whose turns fell through: something of the hour that is free now, else of what else there is
    const ranks = [mixed.filter(c => part.weights[c.id]), ...[false, true].map(own => mixed.filter(c => !part.weights[c.id] && OWN_HOURS.includes(c.id) === own))];
    for (const cat of mixed) if (!hands.has(cat)) hands.set(cat, { at: before(cat), passed: [] });
    for (let short; (short = lines.filter(x => !x.full && x.clock < length / 2)).length;) {
      const line = short.sort((a, b) => a.clock - b.clock || a.k - b.k)[0];
      let item = null;
      for (const cats of ranks) for (let i = 0; i < cats.length && !item; i++) item = draw(cats[(i + line.k + line.videos.length) % cats.length], line);
      if (item) show(line, item); else line.full = true;
    }
    // so few clips that nothing was left for a channel: better the same as on another one than nothing
    for (const line of lines) if (!line.videos.length) show(line, mixed[line.k % mixed.length].deck(line.k + part.day));
    const out = lines.map(x => x.videos);
    if (kept.size > 20) kept.clear();
    kept.set(part.id, out);
    return out;
  }

  const homes = giveHomes(plan.shows, n, homesOf(code)); // of every series, ticked or not: the ticks must not move the hours
  return channels.map(k => ({
    id: String(k + 1),
    programmeAt: local => { const part = partOfDay(code, local); return { part, videos: programmesOf(part)[k] }; },
    episodesAt: local => episodesAt(homes, k, local, wanted),
  }));
}
