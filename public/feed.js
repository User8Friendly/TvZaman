// The clips a channel has in hand. The site gives only a few at a time: this asks for what is on now, and for
// more before they run out.
import { partAt } from './airing.js';

const LOW = 3;    // clips the visitor hasn't watched yet, at least, before asking for more
const PAGES = 8;  // answers in a row, at most, for a visitor who has watched nearly everything
const WAITS = [0, 1500, 4000]; // before each try

const pause = ms => new Promise(r => setTimeout(r, ms));

async function ask(query, live) {
  let problem;
  for (const wait of WAITS) {
    if (wait) await pause(wait);
    if (!live()) throw new Error('stale');
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 10000);
    try {
      const r = await fetch(`api/channel?${query}`, { signal: stop.signal });
      if (r.ok) return await r.json();
      problem = new Error(`the site answered ${r.status}`);
    } catch (e) { problem = e; } finally { clearTimeout(timer); }
  }
  throw problem;
}

// query: which channel. isNew(clip): the visitor can still be shown it. live(): the channel is still wanted.
// added(clips): called with clips that came after the first answer. turned(clips): the same, when another part of the
// day has begun, with other programmes (lib/grid.js): these take the place of the clips in hand.
export function createFeed(query, { isNew, live, added = () => {}, turned = () => {} }) {
  const had = new Set();
  const tz = -new Date().getTimezoneOffset();
  let from, served = 0, ahead = 0, busy = null;
  const feed = {
    clips: [], offset: 0, inOrder: false, more: [], episodes: [], next: null, part: null, until: null,
    all: false, // every clip of the channel has been handed over
    // the time by the site's clock, which the programme follows
    now: () => Date.now() + ahead,
    // the episode that is on: { id, videos, i, offset }
    episodeNow() {
      for (const e of feed.episodes) { const at = partAt(e, feed.now()); if (at) return { ...e, ...at }; }
      return null;
    },
    // seconds until something else is due: an episode, or another part of the day
    left: () => Math.min(Infinity, ...[...feed.episodes.map(e => e.start), feed.until || Infinity].map(t => (t - feed.now()) / 1000).filter(s => s > 0)),
    over: () => !!feed.until && feed.now() >= feed.until,
    // nothing left in hand that the visitor hasn't watched, but there is more to ask for
    dry: () => !feed.all && !feed.inOrder && !feed.clips.some(isNew),
    async open() {
      const first = await page();
      feed.offset = first.offset;
      feed.inOrder = first.inOrder;
      // one new clip is enough to start with: whoever flips through the channels doesn't stay for the others
      await fill(1).catch(() => {}); // there is something to show already
      return feed;
    },
    // Asks for more when it is time to; the picture doesn't wait for it.
    stock: () => (busy ||= fill().catch(() => {}).finally(() => (busy = null))),
  };
  async function page() {
    const q = new URLSearchParams({ ...query, tz });
    if (from !== undefined) { q.set('from', from); q.set('part', feed.part); }
    const a = await ask(q, live);
    ahead = a.now - Date.now();
    ({ from } = a);
    const another = feed.part !== null && a.part !== feed.part;
    if (another) { had.clear(); served = 0; feed.clips.length = 0; }
    served += a.clips.length;
    feed.all = served >= a.total;
    Object.assign(feed, { episodes: a.episodes, next: a.next, more: a.more, part: a.part, until: a.until });
    const fresh = a.clips.filter(v => !had.has(v.id) && had.add(v.id));
    feed.clips.push(...fresh);
    return { ...a, fresh, another };
  }
  async function fill(low = LOW) {
    const late = () => feed.next !== null && feed.now() >= feed.next; // the episodes in hand are over
    for (let n = 0; n < PAGES && (late() || feed.over() || (!feed.all && feed.clips.filter(isNew).length < low)); n++) {
      const { fresh, another } = await page();
      (another ? turned : added)(fresh);
    }
  }
  return feed;
}
