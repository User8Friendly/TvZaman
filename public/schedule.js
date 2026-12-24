// When a series airs: every series has a home, one channel and one hour, and shows one episode a day there,
// in order, with the same episode again twelve hours later. After the last episode it starts over.
// Everything else on the channel stays a random mix (mix.js).
const HOUR = 3600000;
const EVERY = 3;                 // hours between two series on a channel
const TURNS = 12 / EVERY;        // homes per channel; the other half of the day repeats them
const PREMIERE = Date.UTC(2026, 11, 24) / HOUR; // the day every series began at its first episode
const UNKNOWN = 1500;            // seconds, for a clip whose length isn't known

function hash(s) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h ^ (h >>> 15)) >>> 0;
}

// Homes for the shows on n channels: homes[channel * TURNS + turn] = shows that take turns there, day by day.
// The place comes from the show's own name, so a new series hardly ever moves the others.
export function giveHomes(shows, n) {
  const homes = Array.from({ length: n * TURNS }, () => []);
  const order = shows.map(show => ({ show, h: hash(show.key) })).sort((a, b) => a.h - b.h || (a.show.key < b.show.key ? -1 : 1));
  order.forEach(({ show, h }, i) => {
    const room = Math.floor(i / homes.length); // a second series moves in only once every home has one
    let at = h % homes.length;
    while (homes[at].length > room) at = (at + 1) % homes.length;
    homes[at].push(show);
  });
  return homes;
}

// The series turn that channel k (from 0) is in at a moment. Neighbouring channels start an hour apart, so
// there is always something else on.
function turnAt(k, when) {
  const block = Math.floor((when / HOUR - PREMIERE - (k % EVERY)) / EVERY);
  return { block, start: (PREMIERE + (k % EVERY) + block * EVERY) * HOUR };
}

const mod = (a, b) => ((a % b) + b) % b;
function episodeOf(homes, k, block) {
  const list = homes[k * TURNS + mod(block, TURNS)];
  if (!list?.length) return null;
  const day = Math.floor(block / (2 * TURNS));
  const { episodes } = list[mod(day, list.length)];
  return episodes[mod(Math.floor(day / list.length), episodes.length)];
}

const seconds = v => Math.max(10, (v.secs || UNKNOWN) - (v.start || 0));

// The episode on channel k at a moment: its clips (more than one when it was uploaded in parts), which one
// is on and how far in, and an id that tells this showing from the next. null between two series.
export function episodeAt(homes, k, when, wanted) {
  const { block, start } = turnAt(k, when);
  const videos = episodeOf(homes, k, block);
  if (!videos || !videos.every(wanted)) return null;
  let t = (when - start) / 1000;
  for (let i = 0; i < videos.length; i++) {
    const len = seconds(videos[i]);
    // only the last seconds are left: too late to join
    if (t < len - (i === videos.length - 1 ? 15 : 0)) return { id: block, videos, i, offset: Math.floor(t) };
    t -= len;
  }
  return null;
}

// Seconds until the next episode starts on channel k, or Infinity when none is due next.
export function untilEpisode(homes, k, when, wanted) {
  const { block, start } = turnAt(k, when);
  const videos = episodeOf(homes, k, block + 1);
  return videos?.every(wanted) ? (start + EVERY * HOUR - when) / 1000 : Infinity;
}
