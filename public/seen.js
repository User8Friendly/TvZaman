// Which clips this visitor has already watched, so that the mix shows something new. It is kept in their own
// browser and sent nowhere. Series are not part of it: they keep their order and their hour (schedule.js).
const KEY = 'tvzaman:seen';
const MOST = 5000;             // clips remembered; the oldest are forgotten first
const JUST_NOW = 15 * 60000;   // flipping back to a channel shows the clip that was on, not another

export function createSeen(storage) {
  const read = () => { try { return JSON.parse(storage().getItem(KEY)) || []; } catch { return []; } };
  let seen = new Map(); // clip id -> when, oldest first
  try { seen = new Map(read()); } catch {}
  const save = () => { try { storage().setItem(KEY, JSON.stringify([...seen])); } catch {} };

  return {
    has: id => seen.has(id),
    add(id, now = Date.now()) {
      // the TV may be open in another tab too: keep what was watched there
      try {
        const there = read().filter(([other, when]) => !(seen.get(other) >= when));
        if (there.length) seen = new Map([...seen, ...there].sort((a, b) => a[1] - b[1]));
      } catch {}
      seen.delete(id);
      seen.set(id, now);
      while (seen.size > MOST) seen.delete(seen.keys().next().value);
      save();
    },
    // The first clip from position i on that wasn't watched yet and passes `fits`, else the first unwatched one.
    // back: the viewer is coming to the channel, so what they watched a moment ago may still be on.
    // Once every clip was watched, the one watched longest ago comes round again.
    // skip: clips that just failed to play. A watched clip is better than one of those.
    pick(videos, i, { fits = () => true, skip = () => false, back = false, now = Date.now() } = {}) {
      const fresh = v => !seen.has(v.id) || (back && now - seen.get(v.id) < JUST_NOW);
      const all = videos.map((_, k) => (i + k) % videos.length);
      const good = all.filter(k => !skip(videos[k]));
      const order = good.length ? good : all;
      const open = order.filter(k => fresh(videos[k]));
      if (!open.length) {
        const oldest = list => list.reduce((a, b) => (seen.get(videos[b].id) < seen.get(videos[a].id) ? b : a));
        const fitting = order.filter(k => fits(videos[k]));
        return oldest(fitting.length ? fitting : order);
      }
      return open.find(k => fits(videos[k])) ?? open[0];
    },
  };
}
