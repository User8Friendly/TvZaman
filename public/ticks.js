// What the ticks beside the TV leave of a country and decade. The page and the server (lib/onair.js) both go by
// it, so that they agree on how many channels there are.
export const LANGUAGES = { ar: 'العربية', ber: 'Amazigh', fr: 'Français', en: 'English' };
export const langsOf = v => [].concat(v.lang || 'ar');

// The ticked part of a group. A group with nothing ticked counts as all ticked, not as a dead TV.
export function ticked(ids, off) {
  const on = ids.filter(id => !off.has(id));
  return new Set(on.length ? on : ids);
}
export const languagesOf = c => Object.keys(LANGUAGES).filter(l => c.mix.some(m => m.langs.includes(l)));

// c.cats: its categories. c.mix: how many clips it has of each sort, [{ cats, langs, n }].
export function choose(c, offCategories, offLanguages) {
  const cats = ticked(c.cats.map(x => x.id), offCategories);
  const langs = ticked(languagesOf(c), offLanguages);
  const inCats = c.mix.filter(m => m.cats.some(id => cats.has(id)));
  const inBoth = inCats.filter(m => m.langs.some(l => langs.has(l)));
  const anyLanguage = !inBoth.length; // nothing in that language: better the wrong language than nothing
  return {
    cats,
    clips: (anyLanguage ? inCats : inBoth).reduce((n, m) => n + m.n, 0),
    wants: v => v.cats.some(id => cats.has(id)) && (anyLanguage || langsOf(v).some(l => langs.has(l))),
  };
}
