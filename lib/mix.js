// What the TV plays in Zaman mode: the ticked categories of one country and decade, spread over a dozen channels.
// What a channel shows follows the hours of the day (grid.js), so far as the ticks and the clips allow.
import { giveHomes, episodesAt } from './schedule.js';
import { partOfDay, homesOf } from './grid.js';
import { airtime, BETWEEN } from '../public/airing.js';
import { yearOf, together } from '../public/years.js';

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

// From one item of a channel to its next: past those of the other channels, and so that it comes to every item
// before any comes back.
function stepFor(size, n) {
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  let step = n;
  while (gcd(step, size) > 1) step++;
  return step;
}

// How often each category comes up on a channel in a part of the day of so many seconds. Shares are of time, not of
// clips, since a goal is over sooner than a film. Thin categories don't repeat to fill their share: what the hour
// calls for goes first, and the rest of what is ticked makes up for what is missing.
function turnsFor(pools, weights, length) {
  const share = (list, weigh, seconds) => {
    const sum = list.reduce((a, p) => a + weigh(p), 0);
    return list.map(p => [p, Math.min(p.items.length, Math.max(1, Math.round(seconds * weigh(p) / sum / p.usual)))]);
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

const HOUR = 3600000;
const long = item => item.reduce((a, v) => a + airtime(v), 0);

const yearOfItem = item => item.map(yearOf).find(y => y !== null) ?? null;

// The clips of one category for a part of the day, dealt out to the channels: those of a known year to the channel
// that is nearest to it, the rest wherever there is room. targets: the year of each channel. No channel gets one twice.
function deal(items, turns, targets, years) {
  const hands = targets.map(() => []);
  const give = (item, far) => {
    let best = -1, least = Infinity;
    hands.forEach((hand, k) => {
      if (hand.length >= turns || hand.includes(item)) return;
      const cost = far(k) * 1000 + hand.length;
      if (cost < least) { least = cost; best = k; }
    });
    if (best >= 0) hands[best].push(item);
  };
  const dated = items.filter(x => years.get(x) !== null).sort((a, b) => years.get(a) - years.get(b));
  for (const x of dated) give(x, k => Math.abs(years.get(x) - targets[k]));
  for (const x of items) if (years.get(x) === null) give(x, () => 0);
  // those around the channel's own year first, then other known years, in order, then the rest
  return hands.map((hand, k) => {
    const place = x => { const y = years.get(x); return y === null ? 1e6 : (together(y, targets[k]) ? 0 : 1e4) + y; };
    return hand.sort((a, b) => place(a) - place(b));
  });
}

// Programmes, whole, with breaks after them. Where there are few adverts, the breaks are shorter and further apart.
// The adverts are from around the year of the programmes before them; when there are none, others of no known year.
function withBreaks(items, ads, first, target, years) {
  const spots = ads.items.length * TWICE;
  const total = items.reduce((a, x) => a + long(x), 0);
  const between = Math.max(BETWEEN, total / spots);
  const most = Math.min(BREAK, ads.items.length, Math.max(1, Math.floor(spots / (total / between))));
  const order = ads.items.map((_, i) => ads.items[(first + i * ads.step) % ads.items.length]).map(item => ({ item, year: years.get(item), used: 0 }));
  // the least shown first, then the nearest year
  const pick = (year, taken) => {
    let best = null, least = Infinity;
    for (const x of order) {
      if (x.used >= TWICE || taken.includes(x) || !together(x.year, year)) continue;
      const cost = x.used * 100 + (x.year === null ? 50 : Math.abs(x.year - year));
      if (cost < least) { least = cost; best = x; }
    }
    return best;
  };
  const out = [];
  let since = 0, year = target;
  for (const item of items) {
    out.push(...item);
    year = years.get(item) ?? year;
    since += long(item);
    if (since < between) continue;
    const taken = [];
    for (let length = 0; taken.length < most && length < BREAK_LENGTH;) {
      const spot = pick(year, taken);
      if (!spot) break;
      taken.push(spot);
      spot.used++;
      out.push(...spot.item);
      length += long(spot.item);
    }
    if (taken.length) since = 0;
  }
  return out;
}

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
  const pools = cats.map(c => ({ id: c.id, items: shuffled(c.id === 'ads' ? c.videos.filter(v => !plan.copies.has(v.id)).map(v => [v]) : items(c.videos), `${seed}/${c.id}`) })).filter(c => c.items.length)
    .map(c => ({ ...c, usual: c.items.flat().reduce((a, v) => a + airtime(v), 0) / c.items.length, step: stepFor(c.items.length, n) }));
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

  // Every channel has a year for the day, and what it shows is from around it as far as the years are known. Between
  // them the channels cover the decade, by how many clips each year has; the next day each has another.
  const years = new Map(pools.flatMap(c => c.items).map(x => [x, yearOfItem(x)]));
  const known = [...new Set(programmes.flatMap(c => c.items))].map(x => years.get(x)).filter(y => y !== null).sort((a, b) => a - b);
  const targetsOn = day => channels.map(k => known[Math.floor(((k + day * 5) % n + 0.5) / n * known.length)] ?? 0);

  // The clips of every channel in a part of the day, in order from its start. Every day deals out others.
  const kept = new Map();
  function programme(k, part) {
    if (kept.has(part.id)) return kept.get(part.id)[k];
    const targets = targetsOn(part.day);
    const slots = channels.map(() => []);
    const ads = programmes.length ? pools.find(c => c.id === 'ads') : null;
    turnsFor(programmes.length ? programmes : pools, part.weights, (part.end - part.start) / 1000).forEach(([cat, turns], ci) => {
      const drawn = channels.flatMap(j => Array.from({ length: turns }, (_, t) => cat.items[(j + (part.day * turns + t) * cat.step) % cat.items.length]));
      deal(drawn, turns, targets, years).forEach((hand, j) => hand.forEach((item, t) => {
        slots[j].push({ at: (t + ((ci * 7 + j * 5) % 16) / 16) / hand.length, item });
      }));
    });
    const lists = slots.map((mine, j) => {
      const items = mine.sort((a, b) => a.at - b.at).map(s => s.item).filter((x, i, all) => x !== all[i - 1]);
      return ads ? withBreaks(items, ads, j + Math.floor(part.start / HOUR) * 17 * ads.step, targets[j], years) : items.flat();
    });
    if (kept.size > 20) kept.clear();
    kept.set(part.id, lists);
    return lists[k];
  }

  const homes = giveHomes(plan.shows, n, homesOf(code)); // of every series, ticked or not: the ticks must not move the hours
  return channels.map(k => ({
    id: String(k + 1),
    programmeAt: local => { const part = partOfDay(code, local); return { part, videos: programme(k, part) }; },
    episodesAt: local => episodesAt(homes, k, local, wanted),
  }));
}
