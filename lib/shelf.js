// Turns the lineup (public/data/retro.json) into what the site needs, once, when it is built:
//   guide    what every visitor may see: the countries, their categories and how many clips, but no clips
//   shelves  one per decade and country: its clips and what their titles say about them (episodes.js).
//            Only the server reads these (onair.js).
import { readCategories } from './mix.js';
import { spotOrNot } from './spots.js';
import { organise } from './episodes.js';
import { langsOf } from '../public/ticks.js';

// The categories as they air: short adverts and jingles filed elsewhere join the adverts, collections of them go.
function sorted(channels) {
  const cats = readCategories(channels);
  const all = new Set(cats.flatMap(c => c.videos));
  const what = new Map([...all].map(v => [v, spotOrNot(v, v.cats)]));
  for (const v of all) if (what.get(v) === 'spot') v.cats = ['ads'];
  for (const c of cats) c.videos = c.videos.filter(v => what.get(v) !== 'collection' && v.cats.includes(c.id));
  const ads = cats.find(c => c.id === 'ads');
  if (ads) ads.videos = [...all].filter(v => what.get(v) === 'spot');
  return cats.filter(c => c.videos.length);
}

export function shelve(lineup) {
  const guide = { decades: {} };
  const shelves = {};
  for (const [decade, countries] of Object.entries(lineup.decades || {})) {
    guide.decades[decade] = countries.map(({ code, ar, channels }) => {
      const cats = sorted(channels);
      const clips = [...new Set(cats.flatMap(c => c.videos))];
      const plan = organise(clips);
      const at = new Map(clips.map((v, i) => [v.id, i]));
      const numbers = list => list.map(v => at.get(v.id));

      const sorts = new Map();
      for (const v of clips) {
        const sort = { cats: [...v.cats].sort(), langs: langsOf(v).sort(), n: 0 };
        const key = JSON.stringify(sort);
        if (!sorts.has(key)) sorts.set(key, sort);
        if (!plan.copies.has(v.id)) sorts.get(key).n++; // second copies don't air
      }
      const country = { cats: cats.map(({ id, name }) => ({ id, name })), mix: [...sorts.values()] };
      shelves[`${decade}-${code}`] = {
        ...country,
        clips,
        shows: plan.shows.map(s => ({ key: s.key, episodes: s.episodes.map(numbers) })),
        sets: plan.sets.map(numbers),
        copies: [...plan.copies.keys()],
      };
      return { code, ar, ...country };
    });
  }
  return { guide, shelves };
}

// A shelf as buildChannels() wants it.
export function unshelve({ clips, shows, sets, copies }) {
  const list = numbers => numbers.map(i => clips[i]);
  return {
    shows: shows.map(s => ({ key: s.key, episodes: s.episodes.map(list) })),
    sets: sets.map(list),
    copies: new Set(copies),
  };
}
