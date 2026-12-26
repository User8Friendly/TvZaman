// Zaman TV admin panel: review the clips the hourly search suggests. Keep or skip each one and put it in
// categories (each category is a channel on the TV). A clip can go to several countries, decades and
// categories at once: it airs in every combination. Decisions are kept in this browser until saved; saving
// opens a filled-in "Review clips" issue on GitHub, which .github/workflows/review-clips.yml applies.
// Several clips can be ticked in the list below the card and kept or skipped together with the card's ticks.
// A clip can start a few seconds in, past an uploader's intro, and an intro can be skipped for a whole uploader.
const REPO = 'User8Friendly/TvZaman';
const STORE = 'tvzaman:review:v1';
const URL_LIMIT = 7000; // GitHub refuses very long "new issue" links
const $ = id => document.getElementById(id);

const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();
const st = {
  data: null,
  pending: saved.pending || {}, // id -> { keep: true, countries, decades, channels } | { keep: false }
  sent: saved.sent || {},       // same, plus at: when the issue was opened; dropped once the site has it
  air: saved.air ?? null,       // a change to "air unreviewed" not saved yet
  extraCats: saved.extraCats || {},
  intros: saved.intros || {},   // uploader -> seconds, not saved yet
  sentMeta: saved.sentMeta || null, // { air, intros, at }: the same two, once their issue was opened
  selected: new Set(),          // clips ticked in the list, for keeping or skipping together
  yt: null,                     // the preview player
  filters: saved.filters || { fCountry: 'MA' }, // Morocco first
  tab: 'queue',
  list: [],
  index: 0,
  cur: null,        // the clip on the card
  choice: null,     // { countries, decades, channels }: Sets of what is ticked on the card
  history: [],      // what each decision of this session replaced, for undo
};
const persist = () => localStorage.setItem(STORE, JSON.stringify({ pending: st.pending, sent: st.sent, air: st.air, extraCats: st.extraCats, filters: st.filters, intros: st.intros, sentMeta: st.sentMeta }));
const LANGS = { ar: 'Arabic', ber: 'Amazigh', fr: 'French', en: 'English' };
const FILTERS = ['fCountry', 'fDecade', 'fCategory', 'fAi', 'fLang'];

const fmt = s => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');
const catName = id => st.data.categories[id] || st.extraCats[id] || id.replace(/-/g, ' ');
// a clip for all countries (a shared cartoon) shows under each of them
const inCountry = (l, c) => l.countries.includes(c) || l.countries.includes('XX');
const countryName = c => (c === 'XX' ? 'All countries' : st.data.countries[c] || c);
// What a clip is filed under. A kept clip has lists of its own (older ones a single value); a suggestion has
// the research (ai) when there is some, else just the search's guess.
const lists = v => {
  const a = v.ai || {};
  const w = v.was || {}; // a flagged clip you had kept: what you chose then
  return {
    countries: v.countries || w.countries || (a.c?.length ? a.c : v.country ? [v.country] : []),
    decades: v.decades || w.decades || (a.d?.length ? a.d : v.decade ? [v.decade] : []),
    channels: v.channels || w.channels || (a.k?.length ? a.k : v.channel ? [v.channel] : []),
    languages: v.languages || w.languages || [].concat(v.lang || []),
  };
};
const describe = l => [l.countries.join(', '), l.decades.map(d => (d === '00' ? '2000s' : `${d}s`)).join(', '), l.channels.map(catName).join(', '), l.languages.join(', ')].filter(Boolean).join(' · ');
const uploaderOf = v => (v.uploader || '').replace(/\s+/g, ' ').trim(); // one line: it goes into an issue line
// seconds to skip at the start: the clip's own, else its uploader's intro
const startOf = v => v.start ?? v.was?.start ?? st.intros[uploaderOf(v)] ?? st.sentMeta?.intros[uploaderOf(v)] ?? st.data.intros?.[uploaderOf(v)] ?? null;
const toast = msg => { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500); };
const decided = id => st.pending[id] || st.sent[id];

// What the owner chose before for clips from the same uploader: a better guess than the title alone.
function learned(uploader) {
  if (!uploader) return null;
  const counts = {};
  const all = [...Object.values(st.sent), ...Object.values(st.pending), ...(st.data.kept || [])];
  for (const d of all) if (d.keep !== false && d.uploader === uploader) for (const ch of lists(d).channels) counts[ch] = (counts[ch] || 0) + 1;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best?.[0] || null;
}

async function load() {
  const r = await fetch(`data/review.json?${Date.now()}`);
  if (!r.ok) throw new Error(`the site answered ${r.status}`);
  st.data = await r.json();
  // decisions the site already has are not "sent" any more; one the site still doesn't have after a
  // rebuild never arrived (the GitHub issue wasn't created), so it goes back to the decisions to save
  const keptIds = new Set(st.data.kept.map(k => k.id));
  const skippedIds = st.data.skippedIds ? new Set(st.data.skippedIds) : null;
  for (const [id, d] of Object.entries(st.sent)) {
    if (d.keep ? keptIds.has(id) : skippedIds?.has(id)) delete st.sent[id];
    else if (skippedIds && d.at < Date.parse(st.data.generated)) { const { at, ...p } = d; st.pending[id] ||= p; delete st.sent[id]; }
  }
  // decisions the site has got some other way (Claude applied a copied list, or another device saved them)
  const keptNow = new Map(st.data.kept.map(k => [k.id, k]));
  const filed = d => JSON.stringify([d.countries, d.decades, d.channels, d.languages].map(x => [...(x || [])].sort()).concat(d.start ?? null));
  for (const [id, d] of Object.entries(st.pending)) {
    if (d.keep ? keptNow.has(id) && filed(keptNow.get(id)) === filed(d) : skippedIds?.has(id)) delete st.pending[id];
  }
  // the same for uploader intros and the "air unreviewed" switch
  const m = st.sentMeta;
  if (m) {
    const lost = m.at < Date.parse(st.data.generated);
    for (const [who, secs] of Object.entries(m.intros)) {
      if ((st.data.intros?.[who] || 0) === secs) delete m.intros[who];
      else if (lost) { st.intros[who] ??= secs; delete m.intros[who]; }
    }
    if (m.air === st.data.airUnreviewed) m.air = null;
    else if (m.air !== null && lost) { st.air ??= m.air; m.air = null; }
    if (m.air === null && !Object.keys(m.intros).length) st.sentMeta = null;
  }
  persist();
  const cs = Object.entries(st.data.countries);
  $('fCountry').append(...[['XX', 'All countries (cartoons…)'], ...cs].map(([k, v]) => new Option(`${k} ${v}`, k)));
  fillCategoryFilter();
  for (const id of FILTERS) if (st.filters[id] != null) $(id).value = st.filters[id];
  refresh();
}

function allCategories() {
  return { ...st.data.categories, ...st.extraCats };
}
function fillCategoryFilter() {
  const keep = $('fCategory').value;
  $('fCategory').replaceChildren(new Option('All categories', ''), ...Object.keys(allCategories()).map(id => new Option(`${catName(id)} (${id})`, id)));
  $('fCategory').value = keep;
}

// the clips of the current tab, before filters
function sourceList() {
  return st.tab === 'queue'
    ? st.data.queue.filter(v => !decided(v.id))
    : keptList();
}
// kept clips as they stand after this browser's decisions, in a steady order: new ones first
function keptList() {
  const known = new Set(st.data.kept.map(v => v.id));
  const mine = { ...st.sent, ...st.pending };
  return [
    ...Object.entries(mine).filter(([id, p]) => p.keep && !known.has(id)).map(([id, p]) => ({ ...p, id })),
    ...st.data.kept.filter(v => mine[v.id]?.keep !== false).map(v => (mine[v.id] ? { ...v, ...mine[v.id], id: v.id } : v)),
  ];
}

function filtered() {
  const c = $('fCountry').value, d = $('fDecade').value, cat = $('fCategory').value, q = $('fText').value.trim().toLowerCase();
  const research = st.tab === 'kept' ? 'any' : $('fAi').value, lang = $('fLang').value;
  const src = sourceList();
  if (st.only) return src.filter(v => uploaderOf(v) === st.only); // one uploader's clips, every filter aside
  return src.filter(v => {
    const l = lists(v);
    const ai = research === '' ? (!!v.flag || (v.ai?.sure ?? (!!v.ai && !v.ai.skip && v.ai.conf === 'high'))) : research === 'unsure' ? (!!v.ai && v.ai.sure === false && !v.ai.skip) : research === 'any' ? true : research === 'none' ? !v.ai : research === 'done' ? !!v.ai : research === 'skip' ? v.ai?.skip : research === 'flag' ? !!v.flag : true;
    return ai && (!lang || l.languages.includes(lang)) && (!c || inCountry(l, c)) && (!d || l.decades.includes(d)) && (!cat || l.channels.includes(cat)) &&
      (!q || `${v.title} ${v.uploader} ${v.via || ''}`.toLowerCase().includes(q));
  });
}

function stats() {
  const p = Object.values(st.pending);
  const skippedIds = new Set(st.data.skippedIds || []);
  const mine = Object.entries({ ...st.sent, ...st.pending });
  const waiting = st.data.queue.filter(v => !decided(v.id)).length;
  const keptN = keptList().length;
  const skippedN = st.data.skipped + mine.filter(([id, x]) => !x.keep && !skippedIds.has(id)).length - mine.filter(([id, x]) => x.keep && skippedIds.has(id)).length;
  $('stats').textContent = `${waiting} to review · ${keptN} kept · ${skippedN} skipped`;
  const sentN = Object.keys(st.sent).length + (st.sentMeta ? Object.keys(st.sentMeta.intros).length + (st.sentMeta.air !== null ? 1 : 0) : 0);
  if (sentN) {
    const again = Object.assign(document.createElement('button'), { className: 'resend', textContent: `${sentN} sent, not on the site yet · send again`, title: 'If the GitHub issue was not created, this opens it again' });
    again.onclick = () => { for (const [id, d] of Object.entries(st.sent)) { const { at, ...p } = d; st.pending[id] ||= p; }
      if (st.sentMeta) { st.intros = { ...st.sentMeta.intros, ...st.intros }; st.air ??= st.sentMeta.air; }
      st.sent = {}; st.sentMeta = null; persist(); save();
    };
    $('stats').append(' · ', again);
  }
  const n = p.length + (st.air !== null ? 1 : 0) + Object.keys(st.intros).length;
  $('save').disabled = !n;
  $('copy').hidden = !n;
  $('save').textContent = n ? `Save ${n}` : 'Save';
  $('save').title = 'Opens a filled-in issue on GitHub: press Create there';
  $('air').checked = st.air ?? st.sentMeta?.air ?? st.data.airUnreviewed;
  $('fAi').hidden = st.tab === 'kept'; // kept clips carry no research
}

function refresh(keepIndex) {
  st.list = filtered();
  if (st.only && !st.list.length) { st.only = null; st.list = filtered(); } // that uploader is done
  if (!keepIndex) st.index = 0;
  // never leave clips ticked that the filters hide: a bulk Skip would take them along unseen
  if (st.selected.size) {
    const shown = new Set(st.list.map(v => v.id));
    const before = st.selected.size;
    for (const id of st.selected) if (!shown.has(id)) st.selected.delete(id);
    if (st.selected.size !== before) renderBulk();
  }
  st.index = Math.min(st.index, Math.max(0, st.list.length - 1));
  stats();
  show(st.list[st.index]);
}

function show(v) {
  st.cur = v || null;
  $('card').hidden = !v;
  $('empty').hidden = !!v;
  if (!v) {
    // say where the remaining clips are, so an empty page isn't a mystery
    const left = st.tab === 'queue' ? sourceList() : [];
    const by = {};
    for (const x of left) for (const c of lists(x).countries) by[c] = (by[c] || 0) + 1;
    const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, n]) => `${countryName(c)} ${n}`).join(', ');
    const here = left.filter(x => !$('fCountry').value || inCountry(lists(x), $('fCountry').value));
    const unsure = here.filter(x => x.ai?.sure === false && !x.ai.skip).length;
    const fresh = here.filter(x => !x.ai).length;
    $('empty').textContent = st.tab !== 'queue' ? 'No kept clips match these filters.'
      : $('fAi').value === '' && (unsure || fresh) ? `You've done every clip I'm 100% sure of.${unsure ? ` ${unsure} clips I'm not sure of are waiting: pick "Not sure yet" in the research filter to see them.` : ''}${fresh ? ` ${fresh} new clips still need research: ask Claude in the project to research them, or pick "Not researched" to see them now.` : ''}`
      : left.length ? `Nothing left with these filters. Still waiting in other countries: ${top}. New clips for your focus country arrive with the next search.`
      : 'Nothing to review. New clips arrive with the next search.';
  }
  $('nextTitle').textContent = st.only ? `All from ${st.only.slice(0, 30)} (${st.list.length})` : st.tab === 'queue' ? 'Up next' : `Kept clips (${st.list.length}${st.list.length > 120 ? ', showing 120' : ''})`;
  renderStrip();
  if (!v) return;
  const l = lists(v);
  if (st.tab === 'queue' && !v.ai && !v.was) l.channels = [learned(v.uploader) || v.channel];
  showResearch(v);
  st.choice = { countries: new Set(l.countries), decades: new Set(l.decades), channels: new Set(l.channels), languages: new Set(l.languages) };
  $('start').value = startOf(v) ?? '';
  $('startAll').checked = false;
  $('startWho').textContent = uploaderOf(v) ? `all from ${uploaderOf(v).slice(0, 24)}` : 'all from this uploader';
  try { st.yt?.destroy(); } catch {}
  st.yt = null;
  const p = $('player');
  p.replaceChildren();
  p.style.backgroundImage = `url(https://i.ytimg.com/vi/${v.id}/hqdefault.jpg)`;
  p.append(Object.assign(document.createElement('div'), { className: 'play', textContent: '▶' }));
  $('title').textContent = v.title;
  const meta = $('meta');
  meta.replaceChildren(
    [v.uploader?.trim(), fmt(v.secs)].filter(Boolean).join(' · '),
    v.via ? ` · found by searching “${v.via}”` : '',
  );
  // how many clips this uploader has here, and a tap to see only those (to check they share an intro)
  const who = uploaderOf(v);
  if (who) {
    const n = sourceList().filter(x => uploaderOf(x) === who).length;
    const all = Object.assign(document.createElement('button'), { className: 'link', textContent: st.only === who ? ' · show everyone again' : ` · ${n} clip${n === 1 ? '' : 's'} from this uploader${n > 1 ? ', show them all' : ''}` });
    all.onclick = () => { st.only = st.only === who ? null : who; refresh(); };
    if (n > 1 || st.only) meta.append(all);
  }
  const open = Object.assign(document.createElement('a'), { href: `https://www.youtube.com/watch?v=${v.id}`, target: '_blank', rel: 'noopener', textContent: ' · open on YouTube ↗' });
  meta.append(open);
  $('keep').textContent = st.tab === 'queue' ? 'Keep ' : 'Save changes ';
  $('keep').append(Object.assign(document.createElement('kbd'), { textContent: 'K' }));
  renderChoice();
}

// The research line: what the clip is and why, so you don't have to google the title.
function showResearch(v) {
  const el = $('ai');
  el.replaceChildren();
  el.className = 'ai';
  el.hidden = st.tab !== 'queue';
  const a = v.ai;
  const search = Object.assign(document.createElement('a'), {
    href: `https://www.google.com/search?q=${encodeURIComponent(v.title)}`, target: '_blank', rel: 'noopener', textContent: 'search the title ↗',
  });
  if (v.flag) {
    const f = v.flag;
    const who = f.owner ? 'You flagged this (off the air until you decide)' : `Flagged ${f.count > 1 ? `${f.count} times ` : ''}on the TV`;
    const flag = Object.assign(document.createElement('div'), { className: 'flag', textContent: `⚑ ${who}${f.reasons.length ? `: “${f.reasons.join('” · “')}”` : ''}${v.was ? ' · you had kept it' : ''}` });
    el.append(flag);
  }
  if (!a) {
    el.classList.add('none');
    el.append('Not researched yet: the country is only a guess from the search that found it · ', search);
    return;
  }
  el.classList.add(`conf-${a.conf}`, ...(a.skip ? ['skip'] : []));
  const where = a.c.length ? a.c.map(c => (c === 'XX' ? 'All countries' : `${c} ${st.data.countries[c] || ''}`.trim())).join(' + ') : 'country unclear';
  const head = Object.assign(document.createElement('b'), { textContent: a.skip ? '⚠ Suggests skipping' : `🔎 ${where}` });
  el.append(head, ` · ${a.conf} confidence · ${a.why} · `, search);
}

function renderChoice() {
  const c = st.choice;
  const toggle = (set, x) => (set.has(x) ? set.delete(x) : set.add(x));
  $('countries').replaceChildren(...[['XX', 'All countries'], ...Object.entries(st.data.countries)].map(([code, ar]) => {
    const b = document.createElement('button');
    b.textContent = code === 'XX' ? 'All countries' : `${code} ${ar}`;
    b.classList.toggle('on', c.countries.has(code));
    b.onclick = () => {
      toggle(c.countries, code);
      // "all countries" and single countries don't mix
      if (code === 'XX' && c.countries.has('XX')) { c.countries.clear(); c.countries.add('XX'); } else if (code !== 'XX') c.countries.delete('XX');
      renderChoice();
    };
    return b;
  }));
  for (const b of $('decades').querySelectorAll('[data-d]')) {
    b.classList.toggle('on', c.decades.has(b.dataset.d));
    b.onclick = () => { toggle(c.decades, b.dataset.d); renderChoice(); };
  }
  for (const b of $('decades').querySelectorAll('[data-l]')) {
    b.classList.toggle('on', c.languages.has(b.dataset.l));
    b.onclick = () => { toggle(c.languages, b.dataset.l); renderChoice(); };
  }
  const cats = allCategories();
  for (const ch of c.channels) if (!(ch in cats)) cats[ch] = catName(ch);
  $('cats').replaceChildren(...Object.keys(cats).map((id, i) => {
    const b = document.createElement('button');
    if (i < 9) b.append(Object.assign(document.createElement('small'), { textContent: i + 1 }));
    b.append(`${catName(id)}`);
    b.title = id;
    b.dataset.id = id;
    b.classList.toggle('on', c.channels.has(id));
    b.onclick = () => { toggle(c.channels, id); renderChoice(); };
    return b;
  }), Object.assign(document.createElement('button'), {
    textContent: '＋ New', className: 'add', onclick: () => { $('newCatRow').hidden = !$('newCatRow').hidden; if (!$('newCatRow').hidden) $('newCat').focus(); },
  }));
  // on a phone the rows scroll sideways: bring the first ticked chip into view
  for (const row of [$('countries'), $('cats')]) {
    const on = row.querySelector('.on');
    if (on && row.scrollWidth > row.clientWidth) row.scrollLeft += on.getBoundingClientRect().left - row.getBoundingClientRect().left - 8;
  }
}

function renderStrip() {
  const from = st.tab === 'queue' ? st.index + 1 : 0;
  // the clips ticked for bulk come first, so they stay in sight
  const rest = st.list.slice(from).filter(v => !st.selected.has(v.id));
  const picked = st.list.filter(v => st.selected.has(v.id));
  const items = [...picked, ...rest.slice(0, Math.max(0, (st.tab === 'queue' ? 18 : 120) - picked.length))];
  $('selectAll').textContent = `Select all ${st.list.length}`;
  $('selectAll').hidden = st.list.length < 2;
  $('strip').replaceChildren(...items.map(v => {
    const el = document.createElement('div');
    el.className = 'item';
    el.classList.toggle('picked', st.selected.has(v.id));
    const box = Object.assign(document.createElement('button'), { className: 'pick', textContent: st.selected.has(v.id) ? '✓' : '', title: 'Tick to keep or skip several at once' });
    box.onclick = e => { e.stopPropagation(); st.selected.has(v.id) ? st.selected.delete(v.id) : st.selected.add(v.id); renderStrip(); renderBulk(); };
    el.append(box);
    const img = Object.assign(document.createElement('img'), { src: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, loading: 'lazy', alt: '' });
    const t = Object.assign(document.createElement('div'), { textContent: v.title, dir: 'auto' });
    const tag = Object.assign(document.createElement('div'), { className: 'tag', textContent: describe(lists(v)) });
    el.append(img, t, tag);
    el.onclick = () => { st.index = st.list.indexOf(v); show(v); scrollTo({ top: 0, behavior: 'smooth' }); };
    return el;
  }));
}

// The preview uses YouTube's player API, so "⏱ Now" can read where the clip is.
let ytApi = null;
const loadYT = () => (ytApi ||= new Promise((resolve, reject) => {
  if (window.YT?.Player) return resolve(window.YT);
  window.onYouTubeIframeAPIReady = () => resolve(window.YT);
  const s = Object.assign(document.createElement('script'), { src: 'https://www.youtube.com/iframe_api' });
  s.onerror = () => { ytApi = null; reject(new Error('YouTube player API did not load')); };
  document.head.append(s);
}));
function play() {
  if (!st.cur || st.yt || $('player').querySelector('iframe')) return;
  const v = st.cur;
  const start = Number($('start').value) || 0;
  const host = document.createElement('div');
  $('player').replaceChildren(host);
  loadYT().then(YT => {
    if (st.cur !== v) return;
    st.yt = new YT.Player(host, {
      videoId: v.id, host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%',
      playerVars: { autoplay: 1, rel: 0, playsinline: 1, start },
    });
  }).catch(() => {
    // no player API: a plain embed still plays, starting where the clip will start on the TV
    const f = Object.assign(document.createElement('iframe'), { src: `https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&rel=0&start=${start}`, allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowFullscreen: true });
    $('player').replaceChildren(f);
  });
}
function startNow() {
  const t = st.yt?.getCurrentTime?.();
  if (t == null) return toast('Play the clip first, then press ⏱ Now where the real programme starts');
  $('start').value = Math.floor(t);
}

// What the card's ticks say, in a fixed order.
function ticks() {
  const c = st.choice;
  const order = (set, all) => [...set].sort((a, b) => all.indexOf(a) - all.indexOf(b));
  return {
    countries: order(c.countries, ['XX', ...Object.keys(st.data.countries)]),
    decades: order(c.decades, ['70', '80', '90', '00']),
    channels: order(c.channels, Object.keys(allCategories())),
    languages: order(c.languages, Object.keys(LANGS)),
  };
}
const findClip = id => (st.tab === 'kept' ? st.list.find(v => v.id === id) : null) || st.data.queue.find(v => v.id === id) || st.data.kept.find(v => v.id === id) || (decided(id) && { ...decided(id), id });
// call before changing decisions, so undo can put back exactly what was there
function remember(ids) {
  st.history.push({ ids, before: ids.map(id => [id, st.pending[id]]), intros: { ...st.intros } });
}

function renderBulk() {
  st.bulkSure = '';
  const n = st.selected.size;
  $('actions').classList.toggle('bulk-on', n > 0);
  $('bulk').hidden = !n;
  $('bulkN').textContent = `${n} ticked`;
  $('bulkKeep').textContent = st.tab === 'queue' ? `Keep ${n} as ticked` : `Save ${n} as ticked`;
  $('bulkAsIs').textContent = `Keep ${n} as suggested`;
  $('bulkAsIs').hidden = st.tab !== 'queue';
}
// keep: true = every clip gets the card's ticks; 'own' = each keeps its own suggestion (research, or
// what you had kept); false = skip
function bulk(keep) {
  const ids = [...st.selected];
  const l = ticks();
  if (keep === 'own') {
    let n = 0;
    remember(ids);
    for (const id of ids) {
      const v = findClip(id);
      const o = v && lists(v);
      if (!o || !o.countries.length || !o.decades.length || !o.channels.length) continue; // nothing to go by: left ticked
      st.pending[id] = { keep: true, ...o, title: v.title, secs: v.secs, uploader: v.uploader, ...(v.start != null ? { start: v.start } : {}) };
      st.selected.delete(id);
      n++;
    }
    if (!n) st.history.pop();
    persist();
    refresh(true);
    renderBulk();
    return toast(st.selected.size ? `Kept ${n} as suggested; ${st.selected.size} have no suggestion, still ticked` : `Kept ${n}, each as suggested`);
  }
  if (keep && (!l.countries.length || !l.decades.length || !l.channels.length)) return toast('Tick at least one country, decade and category on the card');
  // many clips are about to get the same boxes although the research files them elsewhere or says to skip them:
  // ask for a second tap (easy to hit by mistake after "Select all")
  if (keep && ids.length > 5 && st.tab === 'queue' && st.bulkSure !== ids.join()) {
    const other = ids.map(findClip).filter(v => v && (v.ai?.skip || !lists(v).channels.some(c => l.channels.includes(c)))).length;
    if (other) {
      const as = l.channels.map(catName).join(', ');
      st.bulkSure = ids.join();
      $('bulkKeep').textContent = `Tap again: all ${ids.length} as ${as}`;
      return toast(`${other} of these are not suggested as ${as}. Tap again to keep all ${ids.length} that way, or use "as suggested"`);
    }
  }
  remember(ids);
  for (const id of ids) {
    const v = findClip(id);
    if (!v) continue;
    st.pending[id] = keep ? { keep: true, ...l, title: v.title, secs: v.secs, uploader: v.uploader, ...(v.start != null ? { start: v.start } : {}) } : { keep: false };
  }
  st.selected.clear();
  persist();
  refresh(true);
  renderBulk();
  toast(keep ? `Kept ${ids.length}: ${describe(l)}` : `Skipped ${ids.length}`);
}

function decide(keep) {
  const v = st.cur;
  if (!v) return;
  const l = ticks();
  if (keep && (!l.countries.length || !l.decades.length || !l.channels.length)) return toast('Tick at least one country, decade and category');
  const raw = $('start').value.trim();
  const start = raw === '' ? null : Math.max(0, Math.min(3600, Math.floor(Number(raw)) || 0));
  remember([v.id]);
  if ($('startAll').checked && uploaderOf(v)) st.intros[uploaderOf(v)] = start || 0;
  const own = start != null && !$('startAll').checked && start !== (st.data.intros?.[uploaderOf(v)] ?? null);
  st.pending[v.id] = keep
    ? { keep: true, ...l, title: v.title, secs: v.secs, uploader: v.uploader, ...(own ? { start } : {}) }
    : { keep: false };
  persist();
  refresh(true);
  toast(keep ? `Kept: ${describe(l)}` : 'Skipped');
}

function undo() {
  const last = st.history.pop();
  if (!last) return toast('Nothing to undo. Saved clips can be changed in the Kept tab');
  const { ids } = last;
  for (const [id, p] of last.before) if (p) st.pending[id] = p; else delete st.pending[id];
  st.intros = last.intros;
  persist();
  refresh(true);
  const i = st.list.findIndex(v => v.id === ids[0]);
  if (i >= 0) { st.index = i; show(st.list[i]); }
}

// Groups decisions into the lines review-clips.yml reads, as many as fit.
function decisionLines(head, fits) {
  const entries = Object.entries(st.pending);
  const lines = [];
  if (st.air !== null) lines.push(`air-unreviewed: ${st.air ? 'on' : 'off'}`);
  for (const [who, secs] of Object.entries(st.intros)) lines.push(`intro ${secs}: ${who}`);
  const groups = new Map();
  for (const [id, p] of entries) {
    const l = lists(p);
    const lang = l.languages.length ? ` lang=${l.languages.join(',')}` : '';
    const key = p.keep ? `keep ${l.countries.join(',')} ${l.decades.join(',')} ${l.channels.join(',')}${lang}` : 'skip';
    (groups.get(key) || groups.set(key, []).get(key)).push(p.keep && p.start != null ? `${id}@${p.start}` : id);
  }
  const included = [];
  let body = head + lines.join('\n');
  outer: for (const [key, ids] of groups) {
    let line = '';
    for (const id of ids) {
      const next = line ? `${line} ${id}` : `${key}: ${id}`;
      if (!fits(`${body}\n${next}`)) { if (line) body += `\n${line}`; break outer; }
      line = next;
      included.push(id.split('@')[0]);
    }
    body += `\n${line}`;
  }
  return { body: body.trim(), included };
}

// Opens a filled-in issue on GitHub.
function save() {
  const url = body => `https://github.com/${REPO}/issues/new?${new URLSearchParams({ title: `Review clips (${new Date().toISOString().slice(0, 10)})`, body })}`;
  const { body, included } = decisionLines(
    'Saved from the Zaman TV admin panel. Press Create to apply these decisions; nothing else is needed.\n\n',
    text => url(text).length <= URL_LIMIT,
  );
  window.open(url(body), '_blank', 'noopener');
  const at = Date.now();
  for (const id of included) { st.sent[id] = { ...st.pending[id], at }; delete st.pending[id]; }
  if (st.air !== null || Object.keys(st.intros).length) {
    st.sentMeta = { air: st.air ?? st.sentMeta?.air ?? null, intros: { ...st.sentMeta?.intros, ...st.intros }, at };
  }
  st.air = null;
  st.intros = {};
  st.history = []; // undo can't reach what is on GitHub
  persist();
  refresh(true);
  const left = Object.keys(st.pending).length;
  toast(left ? `Opened an issue with ${included.length}. Press Create on GitHub, then Save again for the other ${left}.` : `Opened an issue with ${included.length} decisions. Press Create on GitHub.`);
}

// The same decisions as text, all of them, to paste to Claude when GitHub won't let you sign in.
// They stay here until the site has them.
async function copy() {
  const { body } = decisionLines('Please save these Zaman TV panel decisions:\n\n', () => true);
  try {
    await navigator.clipboard.writeText(body);
  } catch {
    const t = Object.assign(document.createElement('textarea'), { value: body });
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    if (!ok) return toast('This browser did not allow copying');
  }
  toast('Copied. Paste it to Claude in the project');
}

// ---------- controls ----------
$('keep').onclick = () => decide(true);
$('skip').onclick = () => decide(false);
function step(by) {
  const n = st.list.length;
  if (n < 2) return toast('This is the only clip with these filters');
  if (st.index + by >= n) toast('That was the last one: back to the first');
  st.index = (st.index + by + n) % n;
  show(st.list[st.index]);
}
$('later').onclick = () => step(1);
$('undo').onclick = undo;
$('save').onclick = save;
$('copy').onclick = copy;
$('player').onclick = play;
$('startNow').onclick = startNow;
$('bulkKeep').onclick = () => bulk(true);
$('bulkAsIs').onclick = () => bulk('own');
$('bulkSkip').onclick = () => bulk(false);
$('bulkClear').onclick = () => { st.selected.clear(); renderStrip(); renderBulk(); };
$('selectAll').onclick = () => { for (const v of st.list) st.selected.add(v.id); renderStrip(); renderBulk(); };
$('air').onchange = e => { st.air = e.target.checked === st.data.airUnreviewed ? null : e.target.checked; persist(); stats(); };
$('addCat').onclick = () => {
  const name = $('newCat').value.trim();
  const id = name.toLowerCase().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}-]/gu, '').slice(0, 30);
  if (id.length < 2) return toast('Category names need at least 2 letters');
  if (!(id in allCategories())) st.extraCats[id] = name;
  persist();
  st.choice.channels.add(id);
  $('newCat').value = '';
  $('newCatRow').hidden = true;
  fillCategoryFilter();
  renderChoice();
};
$('newCat').onkeydown = e => { if (e.key === 'Enter') $('addCat').click(); };
for (const id of FILTERS) $(id).onchange = () => { st.filters[id] = $(id).value; persist(); refresh(); };
$('fText').oninput = () => refresh();
document.querySelectorAll('.tabs button').forEach(b => (b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x === b));
  st.tab = b.dataset.tab;
  st.selected.clear();
  renderBulk();
  refresh();
}));
document.addEventListener('keydown', e => {
  if (e.target.matches('input, select, textarea') || e.ctrlKey || e.metaKey) return;
  // a button reached with Tab keeps Enter and Space for itself
  if ((e.key === ' ' || e.key === 'Enter') && e.target.matches('button:focus-visible, a:focus-visible')) return;
  // on an Arabic keyboard the same keys give Arabic letters: go by the key's place
  const k = /^Key/.test(e.code) && !/^[a-z]$/i.test(e.key) ? e.code[3].toLowerCase() : e.key.toLowerCase();
  if (k === 'z' && !e.altKey) { undo(); return e.preventDefault(); }
  if (!st.cur) return;
  if (st.selected.size && ['k', 'enter', 's', 'x'].includes(k)) return toast(`${st.selected.size} clips are ticked: use the buttons, or Clear first`);
  if (e.altKey && ['7', '8', '9', '0'].includes(k)) { $('decades').querySelector(`[data-d="${k}0"]`).click(); e.preventDefault(); return; }
  if (e.altKey) return;
  if (k === 'k' || k === 'enter') decide(true);
  else if (k === 's' || k === 'x') decide(false);
  else if (k === 'arrowright') step(1);
  else if (k === 'arrowleft') step(-1);
  else if (k === ' ') { play(); }
  else if (/^[1-9]$/.test(k)) { const b = $('cats').children[Number(k) - 1]; if (b) b.click(); }
  else return;
  e.preventDefault();
});

load().catch(err => { $('stats').textContent = `Could not load the review queue: ${err.message}`; });
