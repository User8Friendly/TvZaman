// How long clips and episodes are on, for the page and the server (lib/onair.js) alike.

// A clip's start (v.start) skips an uploader's intro: the loop only counts the part after it.
// On the clock a long clip counts for no more than SLOT seconds. Otherwise nearly every channel would be
// showing the middle of a film or an episode at any moment, and hardly ever an advert or a song.
const SLOT = 480;
// Seconds of programmes, at least, between two breaks for adverts.
export const BETWEEN = 360;
export const airtime = v => Math.min(SLOT, Math.max(10, (v.secs || 300) - (v.start || 0)));

const UNKNOWN = 1500; // seconds, for an episode whose length isn't known
const seconds = v => Math.max(10, (v.secs || UNKNOWN) - (v.start || 0));

// Which clip of an episode (more than one when it was uploaded in parts) is on at a moment, and how far in.
// null before it starts and once it is over.
export function partAt({ start, videos }, when) {
  let t = (when - start) / 1000;
  if (t < 0) return null;
  for (let i = 0; i < videos.length; i++) {
    const len = seconds(videos[i]);
    // only the last seconds are left: too late to join
    if (t < len - (i === videos.length - 1 ? 15 : 0)) return { i, offset: Math.floor(t) };
    t -= len;
  }
  return null;
}
