// Answers "what is on this channel?" with a handful of clips, so that the whole list never leaves the server.
// Runs on Cloudflare (functions/api/channel.js) and in the local server (scripts/serve.mjs).
import { buildChannels } from './mix.js';
import { unshelve } from './shelf.js';
import { choose } from '../public/ticks.js';
import { airtime } from '../public/airing.js';

const HAND = 8;      // clips in one answer
const SHORT = 25;    // a channel with fewer clips than this also gets a few of the others', in case its own don't play
const KEPT = 60;     // lineups kept ready in memory

// Where a list of clips that goes round and round is after some seconds.
export function scheduleAt(videos, seconds) {
  const lens = videos.map(airtime);
  const total = lens.reduce((a, b) => a + b, 0);
  let t = Math.floor(seconds) % total;
  let i = 0;
  while (t >= lens[i]) { t -= lens[i]; i++; }
  // only the last seconds are left: start the next one instead of flashing an ending
  if (lens[i] > 30 && lens[i] - t < 15) return { i: (i + 1) % videos.length, offset: 0 };
  return { i, offset: Math.max(0, t - 2) };
}

// All the channels of a shelf for some ticks.
export function channelsOf(shelf, key, off = new Set(), offLanguages = new Set()) {
  const { cats, wants } = choose(shelf, off, offLanguages);
  const chosen = shelf.cats.filter(c => cats.has(c.id))
    .map(c => ({ id: c.id, videos: shelf.clips.filter(v => v.cats.includes(c.id) && wants(v)) }))
    .filter(c => c.videos.length);
  return buildChannels(chosen, key, unshelve(shelf));
}

// tz: how many minutes the visitor's clock is ahead of UTC. from: carry on from that place in the part of the day
// called `part`; without it, or once that part is over, from what is on now.
export function whatIsOn(channels, k, when, { tz = 0, from, part } = {}) {
  const local = when + tz * 60000;
  const real = t => t - tz * 60000;
  const channel = channels[k];
  const now = channel.inOrder ? { part: { id: 'series', start: 0, end: null }, videos: channel.videos } : channel.programmeAt(local);
  const { videos } = now;
  const n = videos.length;
  const { i, offset } = !n ? { i: 0, offset: 0 } : from === undefined || part !== now.part.id ? scheduleAt(videos, (local - now.part.start) / 1000) : { i: from % n, offset: 0 };
  const size = Math.min(HAND, n);
  const more = [];
  if (n < SHORT) {
    const others = channels.filter((_, j) => j !== k).map(c => c.videos || c.programmeAt(local).videos);
    for (let r = 0; r < 2; r++) for (const list of others) if (list[r]) more.push(list[r]);
  }
  const { episodes, next } = channel.episodesAt?.(local) || { episodes: [], next: null };
  return {
    now: when, total: n, offset, inOrder: !!channel.inOrder,
    part: now.part.id, until: now.part.end && real(now.part.end),
    clips: Array.from({ length: size }, (_, j) => videos[(i + j) % n]),
    from: n ? (i + size) % n : 0,
    more: [...new Set(more)].slice(0, 12),
    episodes: episodes.map(e => ({ ...e, start: real(e.start) })), next: next && real(next),
  };
}

// A steady viewer asks once in a while and somebody flipping channels a few times in a row. Copying the
// list means asking thousands of times. Counted per visitor, in this server's memory only.
const BURST = 40, PER_SECOND = 0.5;
const visitors = new Map();
function tooMany(who, now) {
  const v = visitors.get(who) || { left: BURST, at: now };
  v.left = Math.min(BURST, v.left + (now - v.at) / 1000 * PER_SECOND);
  v.at = now;
  if (visitors.size > 5000) visitors.clear();
  visitors.set(who, v);
  if (v.left < 1) return true;
  v.left--;
  return false;
}

// Only the site's own page may ask, not another site's.
function fromOurPage(request) {
  const site = request.headers.get('Sec-Fetch-Site');
  if (site) return site === 'same-origin';
  try { return new URL(request.headers.get('Referer')).host === new URL(request.url).host; } catch { return false; } // older Safari
}

const lineups = new Map();
async function lineup(place, off, offLanguages, readShelf) {
  const key = [place, off, offLanguages].join('|');
  if (!lineups.has(key)) {
    const shelf = await readShelf(place);
    if (!shelf) return null;
    const known = list => new Set(list.split(',').filter(Boolean));
    if (lineups.size >= KEPT) lineups.delete(lineups.keys().next().value);
    lineups.set(key, channelsOf(shelf, place.replace('-', '/'), known(off), known(offLanguages)));
  }
  return lineups.get(key);
}

// readShelf(place) gives a shelf such as "80-MA", or null.
export async function answer(request, readShelf, { when = Date.now(), limit = true } = {}) {
  const say = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  if (!fromOurPage(request)) return say(403, {});
  if (limit && tooMany(request.headers.get('CF-Connecting-IP') || '', Date.now())) return say(429, {});
  const q = new URL(request.url).searchParams;
  const place = `${q.get('d')}-${q.get('c')}`;
  const [off, offLanguages] = ['off', 'nolang'].map(name => q.get(name) || '');
  const from = q.has('from') ? Number(q.get('from')) : undefined;
  const tz = Number(q.get('tz') || 0);
  if (!/^\d0-[A-Z]{2}$/.test(place) || !/^[\w,-]{0,600}$/.test(off) || !/^[\w,]{0,40}$/.test(offLanguages) || (from !== undefined && !(Number.isInteger(from) && from >= 0)) || !Number.isInteger(tz) || Math.abs(tz) > 900) return say(400, {});
  const channels = await lineup(place, off, offLanguages, readShelf);
  const k = Number(q.get('n')) - 1;
  if (!channels?.[k]) return say(404, {});
  return say(200, whatIsOn(channels, k, when, { tz, from, part: q.get('part') }));
}
