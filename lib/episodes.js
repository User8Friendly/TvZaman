// Reads what an uploader's title says about an episode, puts every series in order, and finds clips that
// were uploaded twice. It works from the titles each time the page loads, so new clips fall into place by
// themselves, and nothing is deleted: a copy that isn't aired is still in the list.
import { episodeNumber } from '../public/titles.js';

const AR = '\\u0621-\\u064A';
const word = (list, flags = 'g') => new RegExp(`(?<![${AR}\\w])(?:${list})(?![${AR}\\w])`, flags); // \b does not know Arabic letters

const clean = title => String(title || '')
  .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\uFE0F\u064B-\u0652]/g, '')
  .replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660)
  .replace(/#[\p{L}\p{N}_]+/gu, ' ')
  .replace(/(?<=[\u0621-\u064A])(?=\d)|(?<=\d)(?=[\u0621-\u064A])/g, ' ')               // "عشر1985"
  .replace(/\p{Extended_Pictographic}/gu, m => (/\d/.test(m) ? m : ' '))
  .replace(/[׃﹕：]/g, ':').replace(/[״“”«»„]/g, '"').replace(/[׀‖ǀ│]/g, '|')
  .replace(/(?<=[\u0621-\u064A])ـ+(?=[\u0621-\u064A\d])/g, '').replace(/(?<=[\u0621-\u064A])ـ+(?=\s*\d)/g, '').replace(/ـ/g, ' - ');

// the same name however it is spelled: "الراية البيضاء" and "الرايه البيضا", "عبد الرحمن" and "عبدالرحمن"
const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u0653-\u0655]/g, '')
  .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/اء(?![\u0621-\u064A])/g, 'ا');
const squash = s => fold(s).replace(/[^\p{L}\p{N}]+/gu, '');

const ORDINAL = { الاول: 1, الاولي: 1, الثاني: 2, الثانيه: 2, الثالث: 3, الثالثه: 3, الرابع: 4, الرابعه: 4, الخامس: 5, الخامسه: 5, السادس: 6, السابع: 7, الثامن: 8, التاسع: 9, العاشر: 10 };
const count = w => (/^\d+$/.test(w) ? Number(w) : ORDINAL[fold(w)] || 0);
const NTH = `\\d{1,2}(?!\\d)|${'الأول|الاول|الأولى|الاولى|الثاني|الثانية|الثالث|الثالثة|الرابع|الرابعة|الخامس|الخامسة|السادس|السابع|الثامن|التاسع|العاشر'}`;
const SECTION = new RegExp(`(?<![${AR}])(?:ال)?(?:جزء|جزأ|جزة)\\s*:?\\s*\\(?(${NTH})\\)?|(?<![${AR}])ج\\s*(\\d{1,2})(?!\\d)`);
const SEASON = new RegExp(`(?<![${AR}])(?:ال)?موسم\\s*(${NTH})|\\b(?:saison|season)\\s*(\\d{1,2})\\b`, 'i');
const PART = new RegExp(`(?<![${AR}])(?:ال)?قسم\\s*(${NTH})|\\b(?:part|partie|pt)\\.?\\s*0*(\\d{1,2})\\b`, 'i');
const first = m => (m ? m.slice(1).find(Boolean) : '');

// words that say what kind of programme it is, not which one
const KIND = [
  word('(?:ال)?(?:مسلسل|مسلسلات|كرتون|كرتوون|كارتون|برنامج|[أا]?فلام|انمي|أنمي|رسوم متحركة|حلقات|سلسلة)(?: ?(?:ال)?كرتوني?)?'),
  word('(?:ال)?(?:مغربي|مصري|سوري|لبناني|عراقي|تونسي|جزائري|[أا]ردني|كويتي|خليجي|ع?ماني|قطري|بحريني|ليبي|سوداني|يمني|سعودي|عربي)[ةه]?'),
  word('(?:ال)?(?:نادر|قديم|كوميدي|بوليسي|درامي|مدبلج|تراثي|غموض|رعب)[ةه]?(?: جدا)?|بالفصح[ىي]|(?:و)?حصريا?|ل[أا]ول مرة|من (?:ال)?زمن (?:ال)?جميل|جودة \\S+(?: جدا)?|دقة عالية|كامل[ةه]?|شاهد|من'),
  /\bdessins? anim[ée]s?(?![\wà-ÿ])|\b(?:cartoon|full|hd|vf|fr|remastered|1080p|720p|vhs\s*rip)\b/gi,
];
const CREDITS = new RegExp(`(?<![${AR}])(?:بطول[ةه]|[إا]خراج|ت[أا]ليف|تقديم|[إا]نتاج|بنسخ[ةه]|صفح[ةه]|دراما|(?:سن[ةه]|عام) ?\\d{4})(?![${AR}]).*|(?:19|20)\\d\\d.*`);

function nameIn(text) {
  for (const piece of text.replace(SEASON, '|').replace(SECTION, '|').replace(PART, '|').split(/[|/"()[\]:،,.;~*]+|\s[-–—]+\s|\s[-–—]+|[-–—]+\s|\s{4,}/)) {
    let s = piece.replace(/^\s*0*\d{1,3}\s+(?=\p{L})/u, '');
    if ((s.match(/[\u0621-\u064A]/g) || []).length >= 4) s = s.replace(/[A-Za-z\u00C0-\u017F]+/g, ' '); // named in both languages
    s = s.replace(CREDITS, ' ');
    for (const re of KIND) s = s.replace(re, ' ');
    s = s.replace(/\s+/g, ' ').trim();
    if ((s.match(/\p{L}/gu) || []).length >= 3) return s;
  }
  return '';
}

// { name, season, episode, part } when the title numbers an episode, { name, part } for "part 2" of
// something longer, or null for a clip that stands alone. "The last episode" without a number is Infinity.
export function readEpisode(title) {
  const t = clean(title);
  let before, after, episode = 0;
  let season = Number(first(t.match(/\bS(\d{1,2})\s*E\d+/i))) || count(first(t.match(SEASON)) || '');
  const la = t.match(/\bS\d+\s*E0*(\d+)\b|\b[ée]pisodes?\.?\s*(?:n°)?\s*0*(\d+)\b|\bep\.?\s*0*(\d+)\b/i);
  // the first "episode" that has a number: "مسرحية الحلقة فيها وفيها" is a play called "the circle"
  for (const m of t.matchAll(new RegExp(`(?<![${AR}])(?:ال)?حلق[ةه](?=[\\s:(\\d]|ال)|(?<![${AR}])ح(?=\\s*\\d)`, 'g'))) {
    const rest = t.slice(m.index + m[0].length);
    const lead = rest.match(/^[\s:()]*/)[0].length;
    const chunk = rest.slice(lead).match(/^[^|\-–/[\]"]*/)[0].replace(/ألاخير/g, 'الأخير');
    const { label, used, words } = episodeNumber(chunk);
    if (!label) continue;
    episode = Number(label.match(/\d+/)?.[0]) || Infinity;
    let end = 0;
    for (const w of words.slice(0, used)) end = chunk.indexOf(w, end) + w.length;
    before = t.slice(0, m.index);
    after = rest.slice(lead + end);
    break;
  }
  if (!episode && la) {
    episode = Number(la[1] || la[2] || la[3]);
    before = t.slice(0, la.index);
    after = t.slice(la.index + la[0].length);
  }
  const section = count(first(t.match(SECTION)) || '');
  let part = count(first(t.match(PART)) || '');
  if (episode) {
    const name = nameIn(before) || nameIn(after);
    return name ? { name, season: season || section || 1, episode, part: part || 1 } : null;
  }
  part ||= section;
  if (!part) return null;
  return { name: t.replace(SECTION, ' ').replace(PART, ' '), part };
}

const length = v => Math.max(0, (v.secs || 0) - (v.start || 0));
const close = (a, b, share, least) => !a.secs || !b.secs || Math.abs(a.secs - b.secs) <= Math.max(least, share * Math.max(a.secs, b.secs));

// One letter apart, as uploaders misspell: "الزنكلوني" and "الزنكوني".
function oneOff(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
}

// "مغامرات سنان" is the same cartoon as "سنان"
const core = name => squash(name.replace(/^(?:مغامرات|حكايات|قصة|البطل)\s+(?=\S)/, '')).replace(/^ال/, '');

function sameShow(a, b) {
  if (a.key === b.key) return true;
  const [s, l] = a.key.length < b.key.length ? [a, b] : [b, a];
  if (s.key.length >= 7 && !/\d/.test(s.key + l.key) && oneOff(s.key, l.key)) return true;
  // the longer title goes on after the name: "الأحلام الذهبية" and "الأحلام الذهبية استيبان"
  const words = fold(l.name).split(' ');
  return s.key.length >= 7 && l.key.startsWith(s.key) && words.some((_, i) => core(words.slice(0, i + 1).join(' ')) === s.key);
}

const wordsOf = title => new Set(fold(clean(title)).match(/\p{L}{2,}|\d+/gu) || []);
const numbers = set => [...set].filter(w => /^\d+$/.test(w)).map(Number).sort((a, b) => a - b).join();

// A clip uploaded twice under nearly the same title: same length to the second or so, same numbers in it.
function findCopies(videos, copies) {
  const list = videos.filter(v => v.secs > 20).map((v, i) => ({ v, i, words: wordsOf(v.title) })).sort((a, b) => a.v.secs - b.v.secs);
  for (const x of list) x.numbers = numbers(x.words);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length && list[j].v.secs - list[i].v.secs <= 1; j++) {
      const [keep, drop] = list[i].i < list[j].i ? [list[i], list[j]] : [list[j], list[i]];
      if (copies.has(keep.v.id) || copies.has(drop.v.id) || keep.numbers !== drop.numbers) continue;
      const shared = [...keep.words].filter(w => drop.words.has(w)).length;
      // each title has a word the other lacks: two episodes of one programme, not the same one twice
      const [less, more] = [keep.words.size, drop.words.size].sort((a, b) => a - b);
      if (shared >= 2 && shared === less && shared / more >= 0.6) copies.set(drop.v.id, keep.v.id);
    }
  }
}

// Sorts one country and decade out:
//   shows  every series with two episodes or more: { key, name, episodes: [[clip, clip...], ...] }, in order
//          (an episode uploaded in parts is several clips)
//   sets   longer things in parts, such as a play: [[part 1, part 2], ...]
//   copies clips not to air because another upload of the same thing does: id -> id of the one that airs
export function organise(videos) {
  const groups = [];
  const byKey = new Map();
  const parts = new Map();
  const copies = new Map();
  const loose = [];
  for (const v of videos) {
    const e = readEpisode(v.title);
    if (!e) { loose.push(v); continue; }
    if (!e.episode) {
      const key = `${squash(e.name)}/${v.channel}`;
      (parts.get(key) || parts.set(key, []).get(key)).push({ v, part: e.part });
      continue;
    }
    const key = core(e.name);
    if (!byKey.has(key)) byKey.set(key, { key, name: e.name, clips: [] });
    byKey.get(key).clips.push({ v, ...e });
  }
  // shortest names first, so that the longer spellings join them; the order doesn't depend on the list's
  for (const g of [...byKey.values()].sort((a, b) => a.key.length - b.key.length || (a.key < b.key ? -1 : 1))) {
    const known = groups.find(x => sameShow(x, g));
    if (known) known.clips.push(...g.clips); else groups.push(g);
  }

  const shows = [];
  for (const g of groups) {
    const slots = new Map();
    const at = new Map(videos.map((v, i) => [v.id, i]));
    g.clips.sort((a, b) => a.season - b.season || a.episode - b.episode || a.part - b.part || at.get(a.v.id) - at.get(b.v.id));
    const usual = g.clips.map(c => length(c.v)).sort((a, b) => a - b)[g.clips.length >> 1];
    for (const c of g.clips) {
      if (length(c.v) < usual * 0.4 && c.part === 1 && c.v.secs) { loose.push(c.v); continue; } // a taste of an episode
      const id = `${c.season}/${c.episode}/${c.part}`;
      (slots.get(id) || slots.set(id, []).get(id)).push(c);
    }
    const episodes = new Map();
    for (const same of slots.values()) {
      // the whole episode airs, not an excerpt of it; between equals, the first in the list (the owner's picks lead it)
      const longest = Math.max(...same.map(c => length(c.v)));
      const best = same.find(c => length(c.v) >= longest * 0.85) || same[0];
      for (const c of same) {
        if (c === best) continue;
        if (close(c.v, best.v, 0.15, 60)) copies.set(c.v.id, best.v.id); else loose.push(c.v);
      }
      const n = `${best.season}/${best.episode}`;
      (episodes.get(n) || episodes.set(n, []).get(n)).push(best.v);
    }
    if (episodes.size >= 2) shows.push({ key: g.key, name: g.name, episodes: [...episodes.values()] });
    else loose.push(...[...episodes.values()].flat());
  }

  const sets = [];
  for (const list of parts.values()) {
    const set = [];
    for (const p of list.sort((a, b) => a.part - b.part)) {
      if (set.at(-1)?.part !== p.part) set.push(p);
      else if (close(p.v, set.at(-1).v, 0.05, 5)) copies.set(p.v.id, set.at(-1).v.id);
      else loose.push(p.v);
    }
    if (set.length > 1) sets.push(set.map(p => p.v)); else loose.push(set[0].v);
  }
  const order = new Map(videos.map((v, i) => [v.id, i]));
  findCopies(loose.sort((a, b) => order.get(a.id) - order.get(b.id)), copies);
  return { shows, sets, copies };
}
