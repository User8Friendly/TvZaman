// The room the set stands in, and the light its screen throws: on the wall, the furniture and the sloped
// inner sides of its own frame. The room is a picture for each decade, one by day and one with the lamp on,
// placed so that the set stands on its floor or sideboard. Countries of one region share their rooms.
// (How they were made: art/README.md.)
const $ = id => document.getElementById(id);
const REGION = Object.fromEntries(Object.entries({
  gulf: ['SA', 'KW', 'AE', 'QA', 'BH', 'OM', 'YE'],
  egypt: ['EG', 'SD'],
  levant: ['LB', 'SY', 'JO', 'PS', 'IQ'],
}).flatMap(([region, codes]) => codes.map(code => [code, region])));

export function createRoom() {
  const tv = $('tv'), scene = $('scene'), page = document.documentElement;

  // ---------- everything at once ----------
  // The page stays behind a dark curtain (style.css) until the pictures of the room, the set and the card are all
  // there, so that nothing pops in after the rest. The same when another decade, country or light needs new ones.
  const PATIENCE = 8000; // then it shows what there is
  const got = new Map(); // pictures asked for, kept so that the browser keeps them too: address -> { img, done, coming }
  function get(url, urgent = true) {
    if (!got.has(url)) {
      const img = new Image(), one = { img, done: false };
      if (!urgent) img.fetchPriority = 'low';
      img.src = url;
      // unpacking a room takes work and memory: only for what is about to show
      const here = urgent ? img.decode() : new Promise(r => { img.onload = img.onerror = r; });
      one.coming = here.catch(() => {}).then(() => { one.done = true; });
      got.set(url, one);
    }
    return got.get(url);
  }
  const urls = css => [...css.matchAll(/url\("?([^")]+)"?\)/g)].map(m => m[1]);
  function pictures() {
    const card = getComputedStyle(document.querySelector('.program'));
    return [getComputedStyle(scene).backgroundImage, getComputedStyle(tv).getPropertyValue('--set'), card.backgroundImage, card.borderImageSource]
      .flatMap(urls).map(u => new URL(u, document.baseURI).href);
  }
  const after = ms => new Promise(r => setTimeout(r, ms));
  let first = null, waiting = '', shown = false, opened;
  const isOpen = new Promise(r => (opened = r));
  function gather() {
    const need = pictures(), key = need.join();
    const coming = need.map(u => get(u)).filter(p => !p.done);
    if (!first || key === waiting || (shown && !coming.length && !waiting)) return; // first: what the first showing waits for besides
    waiting = key;
    page.classList.add('loading');
    Promise.race([Promise.all([first, ...coming.map(p => p.coming)]), after(PATIENCE)]).then(() => {
      if (key !== waiting) return; // the viewer has moved on to another room
      coming.forEach(p => { p.done = true; });
      // two frames, for the page to be drawn behind the curtain
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (key !== waiting) return;
        waiting = '';
        shown = true;
        page.classList.remove('loading');
        opened();
        setTimeout(ahead, 1500);
      }));
    });
  }
  // What the viewer may turn to next is fetched ahead, one by one: the other decades, the other light, the other regions.
  let fetching = false;
  async function ahead() {
    if (fetching || navigator.connection?.saveData) return;
    fetching = true;
    const [room, set] = pictures(), { light, region } = page.dataset, era = document.body.className.slice(-2);
    const other = light === 'day' ? 'night' : 'day', eras = ['70', '80', '90', '00'].filter(e => e !== era);
    const looks = [...eras.map(e => [region, e, light]), [region, era, other],
      ...['maghreb', 'egypt', 'levant', 'gulf'].filter(r => r !== region).map(r => [r, era, light])];
    const next = ['walnut', 'brushed', 'grain'].map(n => set.replace(/set-[\w-]+/, n)); // what the cards are made of
    for (const [r, e, l] of looks) next.push(set.replace(/set-\d+-(\w+)-\w+/, `set-${e}-$1-${l}`), room.replace(/room-\w+-\d+-\w+/, `room-${r}-${e}-${l}`));
    for (const url of next) {
      if (waiting) break; // what is wanted now goes first
      await get(url, false).coming;
    }
    fetching = false;
  }

  // Where the set stands in the picture is written beside each picture in style.css:
  // --span: the picture is this many sets wide; --mid and --feet: the set's middle and feet, across and down it.
  function place() {
    const css = getComputedStyle(scene);
    const [span, mid, feet, ratio] = ['span', 'mid', 'feet', 'ratio'].map(k => Number(css.getPropertyValue(`--${k}`)));
    let x = 0, y = 0;
    for (let e = tv; e; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; }
    const w = tv.offsetWidth, across = page.clientWidth;
    x += w / 2; y += tv.offsetHeight;
    // wide enough to reach both sides of the page, and tall enough to reach its top (the picture's top edge fades out)
    const width = Math.ceil(Math.max(w * span, x / mid, (across - x) / (1 - mid), y / (feet * ratio) * 1.12));
    scene.style.width = `${width}px`;
    scene.style.height = `${width * ratio}px`;
    scene.style.left = `${Math.round(x - width * mid)}px`;
    scene.style.top = `${Math.round(y - width * ratio * feet)}px`;
  }
  const watch = new ResizeObserver(() => { place(); gather(); }); // turning a phone can bring the other picture of the set
  watch.observe(tv);
  watch.observe(document.body);
  place();

  // the lamp is lit when it is dark where the viewer is, or when they switch the lights down themselves
  let dark = false;
  const clock = () => {
    const h = new Date().getHours();
    page.dataset.light = dark || h >= 19 || h < 7 ? 'night' : 'day';
    gather();
  };
  clock();
  setInterval(clock, 60000);

  // ---------- the light of the screen ----------
  // A page can't see the colours of a YouTube video. YouTube does publish three small stills of every clip,
  // from its beginning, middle and end: blown up and blurred they give the light its colours, and the
  // brightness wanders the way it does when a film cuts from one shot to the next.
  const lights = [$('spill'), $('glow')].map(box => ({ box, layers: [...box.querySelectorAll('i')] }));
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let front = 0, clip = null, shot = 0, turn = 0, timer;

  function paint(url) {
    front ^= 1;
    for (const { layers } of lights) {
      layers[front].style.backgroundImage = url ? `url("${url}")` : '';
      layers[front].classList.add('lit');
      layers[front ^ 1].classList.remove('lit');
    }
  }
  function nextStill() {
    const mine = ++turn;
    if (!clip) return paint('');
    const url = `https://i.ytimg.com/vi/${clip}/${(shot++ % 3) + 1}.jpg`;
    const img = new Image();
    img.onload = () => mine === turn && paint(url);
    img.src = url;
  }
  const level = v => { for (const { box } of lights) box.style.setProperty('--beam', v); };
  function flicker() {
    clearTimeout(timer);
    if (still.matches) return level(0.8);
    let left = 6;
    const cut = () => {
      if (!document.hidden) {
        level((0.55 + Math.random() * 0.45).toFixed(2));
        if (--left <= 0) { left = 5 + Math.random() * 6; nextStill(); }
      }
      timer = setTimeout(cut, 500 + Math.random() * 2600);
    };
    cut();
  }

  return {
    // the room of the country on the dial, for the decade the page is showing
    show(code) {
      page.dataset.region = REGION[code] || 'maghreb';
      place();
      gather();
    },
    // the page shows for the first time once this is done as well, and the lettering has come
    open(ready) {
      first = Promise.resolve(ready).then(() => {
        place(); // lays the page out, which is when the browser asks for the lettering it needs
        return document.fonts?.ready;
      });
      gather();
    },
    isOpen,
    // the viewer's own switch for watching at night: the room, the set and the card all go dim, never the picture
    dark(on) {
      dark = on;
      page.classList.toggle('dark', on);
      clock();
    },
    // what the screen shows: 'off', 'snow', 'card' or 'picture' (with the clip's id, when there is one)
    light(kind, id = null) {
      for (const { box } of lights) box.dataset.kind = kind;
      clearTimeout(timer);
      turn++;
      clip = kind === 'picture' ? id : null;
      if (kind === 'off') return level(0);
      if (kind !== 'picture') { paint(''); return level(0.6); }
      paint(''); nextStill(); flicker();
    },
  };
}
