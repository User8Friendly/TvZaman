// When a series airs: every series has a home, one channel and one hour of the visitor's clock (grid.js), and shows
// one episode a day there, in order. The next day it comes again at an earlier hour, as a repeat. After the last
// episode it starts over. Everything else on the channel is a mix that follows the hours of the day (mix.js).
const DAY = 86400000, MINUTE = 60000;
const PREMIERE = Date.UTC(2026, 11, 24) / DAY; // the day every series began at its first episode
const APART = 10; // minutes between one channel and the next, so that they don't all begin at once

function hash(s) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h ^ (h >>> 15)) >>> 0;
}

const forChildren = show => show.episodes[0][0].cats.some(id => id === 'cartoons' || id === 'kids');

// Homes for the shows on n channels: { k, first, repeat, shows }, where shows take turns there, day by day.
// The place comes from the show's own name, so a new series hardly ever moves the others.
export function giveHomes(shows, n, hours) {
  return [[hours.children, forChildren], [hours.grown, s => !forChildren(s)]].flatMap(([times, fits]) => {
    const homes = times.flatMap(([first, repeat]) => Array.from({ length: n }, (_, k) => {
      const later = (k % 3) * APART;
      return { k, first: first + later, repeat: repeat + later, shows: [] };
    }));
    const order = shows.filter(fits).map(show => ({ show, h: hash(show.key) })).sort((a, b) => a.h - b.h || (a.show.key < b.show.key ? -1 : 1));
    order.forEach(({ show, h }, i) => {
      const room = Math.floor(i / homes.length); // a second series moves in only once every home has one
      let at = h % homes.length;
      while (homes[at].shows.length > room) at = (at + 1) % homes.length;
      homes[at].shows.push(show);
    });
    return homes.filter(home => home.shows.length);
  });
}

const mod = (a, b) => ((a % b) + b) % b;
function episodeOf({ shows }, day) {
  const { episodes } = shows[mod(day, shows.length)];
  return episodes[mod(Math.floor(day / shows.length), episodes.length)];
}

// The episodes on channel k around a moment of the visitor's clock: the latest that has begun and the next two,
// { id, start, videos }, only those all of whose clips are wanted. next: when to ask again.
export function episodesAt(homes, k, local, wanted) {
  const today = Math.floor(local / DAY);
  const all = homes.filter(home => home.k === k).flatMap(home => [-1, 0, 1].flatMap(d => {
    const day = today + d;
    return [[home.first, day], [home.repeat, day - 1]].map(([minute, shown]) => ({ start: day * DAY + minute * MINUTE, videos: episodeOf(home, shown - PREMIERE) }));
  })).filter(e => e.videos.every(wanted)).sort((a, b) => a.start - b.start);
  const i = all.findLastIndex(e => e.start <= local);
  const episodes = all.slice(Math.max(0, i), i + 3).map(e => ({ id: `${k}/${e.start}`, ...e }));
  return { episodes, next: all[i + 2]?.start ?? null };
}
