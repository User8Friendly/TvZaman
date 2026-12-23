// What the TV plays in Zaman mode: the ticked categories of one country and decade, mixed together
// and spread over a dozen channels, so every channel is a bit of everything that is ticked.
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

// Every category gets its turn on every channel, whatever its size: thousands of cartoons must not
// drown thirty adverts. A small category comes round less often rather than repeating itself.
export function buildChannels(cats, seed) {
  const total = new Set(cats.flatMap(c => c.videos.map(v => v.id))).size;
  const n = Math.min(CHANNELS, total);
  const rounds = Math.ceil(Math.max(0, ...cats.map(c => c.videos.length)) / n);
  const pools = cats.filter(c => c.videos.length).map(c => ({ ...c, videos: shuffled(c.videos, `${seed}/${c.id}`) }));
  return Array.from({ length: n }, (_, k) => {
    const slots = [];
    pools.forEach((cat, ci) => {
      const size = cat.videos.length;
      const burst = cat.id === 'ads' ? 3 : 1; // adverts come in breaks
      const turns = Math.min(rounds, Math.ceil((size * 3) / (n * burst)));
      for (let t = 0; t < turns; t++) {
        const videos = Array.from({ length: burst }, (_, b) => cat.videos[(k + (t * burst + b) * n) % size]);
        slots.push({ at: (t + ((ci * 7 + k * 5) % 16) / 16) / turns, videos });
      }
    });
    slots.sort((a, b) => a.at - b.at);
    const videos = slots.flatMap(s => s.videos).filter((v, i, all) => v !== all[i - 1]);
    return { id: String(k + 1), videos };
  });
}
