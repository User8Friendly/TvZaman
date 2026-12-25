// The clips a channel has in hand. The site gives only a few at a time: this asks for what is on now, and for
// more before they run out.
import { partAt } from './airing.js';

const LOW = 3;    // clips the visitor hasn't watched yet, at least, before asking for more
const PAGES = 5;  // answers in a row, at most, for a visitor who has watched nearly everything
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
// added(clips): called with clips that came after the first answer.
export function createFeed(query, { isNew, live, added = () => {} }) {
  const had = new Set();
  let from, served = 0, ahead = 0, busy = null;
  const feed = {
    clips: [], offset: 0, inOrder: false, more: [], episodes: [], next: null,
    all: false, // every clip of the channel has been handed over
    // the time by the site's clock, which the programme follows
    now: () => Date.now() + ahead,
    // the episode that is on: { id, videos, i, offset }
    episodeNow() {
      for (const e of feed.episodes) { const at = partAt(e, feed.now()); if (at) return { ...e, ...at }; }
      return null;
    },
    untilEpisode: () => Math.min(Infinity, ...feed.episodes.map(e => (e.start - feed.now()) / 1000).filter(s => s > 0)),
    async open() {
      const first = await page();
      feed.offset = first.offset;
      feed.inOrder = first.inOrder;
      await fill().catch(() => {}); // there is something to show already
      return feed;
    },
    // Asks for more when it is time to; the picture doesn't wait for it.
    stock: () => (busy ||= fill().catch(() => {}).finally(() => (busy = null))),
  };
  async function page() {
    const q = new URLSearchParams(query);
    if (from !== undefined) q.set('from', from);
    const a = await ask(q, live);
    ahead = a.now - Date.now();
    ({ from } = a);
    served += a.clips.length;
    feed.all = served >= a.total;
    Object.assign(feed, { episodes: a.episodes, next: a.next, more: a.more });
    const fresh = a.clips.filter(v => !had.has(v.id) && had.add(v.id));
    feed.clips.push(...fresh);
    return { ...a, fresh };
  }
  async function fill() {
    const late = () => feed.next !== null && feed.now() >= feed.next; // the episodes in hand are over
    for (let n = 0; n < PAGES && (late() || (!feed.all && feed.clips.filter(isNew).length < LOW)); n++) added((await page()).fresh);
  }
  return feed;
}
