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
  const tv = $('tv'), scene = $('scene');

  // Where the set stands in the picture is written beside each picture in style.css:
  // --span: the picture is this many sets wide; --mid and --feet: the set's middle and feet, across and down it.
  function place() {
    const css = getComputedStyle(scene);
    const [span, mid, feet, ratio] = ['span', 'mid', 'feet', 'ratio'].map(k => Number(css.getPropertyValue(`--${k}`)));
    let x = 0, y = 0;
    for (let e = tv; e; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; }
    const w = tv.offsetWidth, page = document.documentElement.clientWidth;
    x += w / 2; y += tv.offsetHeight;
    // wide enough to reach both sides of the page, and tall enough to reach its top (the picture's top edge fades out)
    const width = Math.ceil(Math.max(w * span, x / mid, (page - x) / (1 - mid), y / (feet * ratio) * 1.12));
    scene.style.width = `${width}px`;
    scene.style.height = `${width * ratio}px`;
    scene.style.left = `${Math.round(x - width * mid)}px`;
    scene.style.top = `${Math.round(y - width * ratio * feet)}px`;
  }
  const watch = new ResizeObserver(place);
  watch.observe(tv);
  watch.observe(document.body);
  place();

  // the lamp is lit when it is dark where the viewer is, or when they switch the lights down themselves
  let dark = false;
  const clock = () => {
    const h = new Date().getHours();
    document.documentElement.dataset.light = dark || h >= 19 || h < 7 ? 'night' : 'day';
  };
  clock();
  setInterval(clock, 60000);

  // the other decades' sets are fetched ahead, or the set would be missing for a moment when the decade changes
  addEventListener('load', () => setTimeout(() => {
    const now = getComputedStyle(tv).getPropertyValue('--set').match(/set-\d+-(\w+-\w+)\.webp/)?.[1];
    if (now) for (const era of [70, 80, 90]) new Image().src = `img/set-${era}-${now}.webp`;
  }, 1500));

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
      document.documentElement.dataset.region = REGION[code] || 'maghreb';
      place();
    },
    // the viewer's own switch for watching at night: the room, the set and the card all go dim, never the picture
    dark(on) {
      dark = on;
      document.documentElement.classList.toggle('dark', on);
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
