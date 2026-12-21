// TvZaman admin panel: review the clips the hourly search suggests. Keep or skip each one and put it in
// categories (each category is a channel on the TV). A clip can go to several countries, decades and
// categories at once: it airs in every combination. Decisions are kept in this browser until saved; saving
// opens a filled-in "Review clips" issue on GitHub, which .github/workflows/review-clips.yml applies.
const REPO = 'User8Friendly/TvZaman';
const STORE = 'tvzaman:review:v1';
const URL_LIMIT = 7000; // GitHub refuses very long "new issue" links
const $ = id => document.getElementById(id);

const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
const st = {
  data: null,
  pending: saved.pending || {}, // id -> { keep: true, countries, decades, channels } | { keep: false }
  sent: saved.sent || {},       // same, plus at: when the issue was opened; dropped once the site has it
  air: saved.air ?? null,       // a change to "air unreviewed" not saved yet
  extraCats: saved.extraCats || {},
  filters: saved.filters || { fCountry: 'MA' }, // Morocco first
  tab: 'queue',
  list: [],
  index: 0,
  cur: null,        // the clip on the card
  choice: null,     // { countries, decades, channels }: Sets of what is ticked on the card
  history: [],      // ids decided in this session, for undo
};
const persist = () => localStorage.setItem(STORE, JSON.stringify({ pending: st.pending, sent: st.sent, air: st.air, extraCats: st.extraCats, filters: st.filters }));
const FILTERS = ['fCountry', 'fDecade', 'fCategory', 'fAi'];

const fmt = s => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');
const catName = id => st.data.categories[id] || st.extraCats[id] || id.replace(/-/g, ' ');
const countryName = c => (c === 'XX' ? 'All countries' : st.data.countries[c] || c);
// What a clip is filed under. A kept clip has lists of its own (older ones a single value); a suggestion has
// the research (ai) when there is some, else just the search's guess.
const lists = v => {
  const a = v.ai || {};
  return {
    countries: v.countries || (a.c?.length ? a.c : v.country ? [v.country] : []),
    decades: v.decades || (a.d?.length ? a.d : v.decade ? [v.decade] : []),
    channels: v.channels || (a.k?.length ? a.k : v.channel ? [v.channel] : []),
  };
};
const describe = l => `${l.countries.join(', ')} · ${l.decades.map(d => `${d}s`).join(', ')} · ${l.channels.map(catName).join(', ')}`;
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
  st.data = await r.json();
  // decisions the site already has are not "sent" any more
  for (const [id, d] of Object.entries(st.sent)) if (d.at < Date.parse(st.data.generated)) delete st.sent[id];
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

function filtered() {
  const c = $('fCountry').value, d = $('fDecade').value, cat = $('fCategory').value, q = $('fText').value.trim().toLowerCase();
  const research = $('fAi').value;
  const src = st.tab === 'queue'
    ? st.data.queue.filter(v => !decided(v.id))
    : [
      ...Object.entries(st.pending).filter(([, p]) => p.keep).map(([id, p]) => ({ id, ...p })),
      ...st.data.kept.filter(v => !st.pending[v.id]),
    ];
  return src.filter(v => {
    const l = lists(v);
    const ai = research === 'none' ? !v.ai : research === 'done' ? !!v.ai : research === 'skip' ? v.ai?.skip : true;
    return ai && (!c || l.countries.includes(c)) && (!d || l.decades.includes(d)) && (!cat || l.channels.includes(cat)) &&
      (!q || `${v.title} ${v.uploader} ${v.via || ''}`.toLowerCase().includes(q));
  });
}

function stats() {
  const p = Object.values(st.pending);
  const waiting = st.data.queue.filter(v => !decided(v.id)).length;
  const keptN = st.data.kept.length + p.filter(x => x.keep && !st.data.kept.some(k => k.id === x.id)).length;
  $('stats').textContent = `${waiting} to review · ${keptN} kept · ${st.data.skipped + p.filter(x => !x.keep).length} skipped`;
  const n = p.length + (st.air !== null ? 1 : 0);
  $('save').disabled = !n;
  $('save').textContent = n ? `Save ${p.length || ''}`.trim() : 'Save';
  $('save').title = 'Opens a filled-in issue on GitHub: press Create there';
  $('air').checked = st.air ?? st.data.airUnreviewed;
}

function refresh(keepIndex) {
  st.list = filtered();
  if (!keepIndex) st.index = 0;
  st.index = Math.min(st.index, Math.max(0, st.list.length - 1));
  stats();
  show(st.list[st.index]);
}

function show(v) {
  st.cur = v || null;
  $('card').hidden = !v;
  $('empty').hidden = !!v;
  $('nextTitle').textContent = st.tab === 'queue' ? 'Up next' : 'Kept clips';
  renderStrip();
  if (!v) return;
  const l = lists(v);
  if (st.tab === 'queue' && !v.ai) l.channels = [learned(v.uploader) || v.channel];
  showResearch(v);
  st.choice = { countries: new Set(l.countries), decades: new Set(l.decades), channels: new Set(l.channels) };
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
  if (!a) {
    el.classList.add('none');
    el.append('No research on this one yet · ', search);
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
  for (const b of $('decades').children) {
    b.classList.toggle('on', c.decades.has(b.dataset.d));
    b.onclick = () => { toggle(c.decades, b.dataset.d); renderChoice(); };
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
  const items = st.list.slice(st.tab === 'queue' ? st.index + 1 : 0, (st.tab === 'queue' ? st.index + 1 : 0) + (st.tab === 'queue' ? 18 : 120));
  $('strip').replaceChildren(...items.map(v => {
    const el = document.createElement('div');
    el.className = 'item';
    const img = Object.assign(document.createElement('img'), { src: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, loading: 'lazy', alt: '' });
    const t = Object.assign(document.createElement('div'), { textContent: v.title, dir: 'auto' });
    const tag = Object.assign(document.createElement('div'), { className: 'tag', textContent: describe(lists(v)) });
    el.append(img, t, tag);
    el.onclick = () => { st.index = st.list.indexOf(v); show(v); scrollTo({ top: 0, behavior: 'smooth' }); };
    return el;
  }));
}

function play() {
  if (!st.cur || $('player').querySelector('iframe')) return;
  const f = document.createElement('iframe');
  f.src = `https://www.youtube-nocookie.com/embed/${st.cur.id}?autoplay=1&rel=0`;
  f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  f.allowFullscreen = true;
  $('player').replaceChildren(f);
}

function decide(keep) {
  const v = st.cur;
  if (!v) return;
  const c = st.choice;
  const order = (set, all) => [...set].sort((a, b) => all.indexOf(a) - all.indexOf(b));
  const l = {
    countries: order(c.countries, ['XX', ...Object.keys(st.data.countries)]),
    decades: order(c.decades, ['70', '80', '90']),
    channels: order(c.channels, Object.keys(allCategories())),
  };
  if (keep && (!l.countries.length || !l.decades.length || !l.channels.length)) return toast('Tick at least one country, decade and category');
  st.pending[v.id] = keep
    ? { keep: true, ...l, title: v.title, secs: v.secs, uploader: v.uploader }
    : { keep: false };
  st.history.push(v.id);
  persist();
  if (st.tab === 'queue') refresh(true); else refresh(true);
  toast(keep ? `Kept: ${describe(l)}` : 'Skipped');
}

function undo() {
  const id = st.history.pop();
  if (!id) return toast('Nothing to undo');
  delete st.pending[id];
  persist();
  refresh(true);
  const i = st.list.findIndex(v => v.id === id);
  if (i >= 0) { st.index = i; show(st.list[i]); }
}

// Groups decisions into the lines review-clips.yml reads, and opens as many as fit in one issue link.
function save() {
  const entries = Object.entries(st.pending);
  const lines = [];
  if (st.air !== null) lines.push(`air-unreviewed: ${st.air ? 'on' : 'off'}`);
  const groups = new Map();
  for (const [id, p] of entries) {
    const l = lists(p);
    const key = p.keep ? `keep ${l.countries.join(',')} ${l.decades.join(',')} ${l.channels.join(',')}` : 'skip';
    (groups.get(key) || groups.set(key, []).get(key)).push(id);
  }
  const head = 'Saved from the TvZaman admin panel. Press Create to apply these decisions; nothing else is needed.\n\n';
  const url = body => `https://github.com/${REPO}/issues/new?${new URLSearchParams({ title: `Review clips (${new Date().toISOString().slice(0, 10)})`, body })}`;
  const included = [];
  let body = head + lines.join('\n');
  outer: for (const [key, ids] of groups) {
    let line = '';
    for (const id of ids) {
      const next = line ? `${line} ${id}` : `${key}: ${id}`;
      if (url(`${body}\n${next}`).length > URL_LIMIT) { if (line) body += `\n${line}`; break outer; }
      line = next;
      included.push(id);
    }
    body += `\n${line}`;
  }
  window.open(url(body.trim()), '_blank', 'noopener');
  const at = Date.now();
  for (const id of included) { st.sent[id] = { ...st.pending[id], at }; delete st.pending[id]; }
  st.air = null;
  persist();
  refresh(true);
  const left = Object.keys(st.pending).length;
  toast(left ? `Opened an issue with ${included.length}. Press Create on GitHub, then Save again for the other ${left}.` : `Opened an issue with ${included.length} decisions. Press Create on GitHub.`);
}

// ---------- controls ----------
$('keep').onclick = () => decide(true);
$('skip').onclick = () => decide(false);
$('later').onclick = () => { if (st.index < st.list.length - 1) { st.index++; show(st.list[st.index]); } };
$('undo').onclick = undo;
$('save').onclick = save;
$('player').onclick = play;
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
  refresh();
}));
document.addEventListener('keydown', e => {
  if (e.target.matches('input, select, textarea') || e.ctrlKey || e.metaKey || !st.cur) return;
  const k = e.key.toLowerCase();
  if (e.altKey && ['7', '8', '9'].includes(k)) { $('decades').children[Number(k) - 7].click(); e.preventDefault(); return; }
  if (e.altKey) return;
  if (k === 'k' || k === 'enter') decide(true);
  else if (k === 's' || k === 'x') decide(false);
  else if (k === 'arrowright' || k === 'arrowleft' && document.dir === 'rtl') $('later').click();
  else if (k === 'z') undo();
  else if (k === ' ') { play(); }
  else if (/^[1-9]$/.test(k)) { const b = $('cats').children[Number(k) - 1]; if (b) b.click(); }
  else return;
  e.preventDefault();
});

load().catch(err => { $('stats').textContent = `Could not load the review queue: ${err.message}`; });
