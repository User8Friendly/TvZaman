// The room the set stands in, and the light its screen throws: on the wall, the furniture and the sloped
// inner sides of its own frame. The room is a picture for each decade, one by day and one with the lamp on,
// placed so that the set stands on its floor or sideboard. (How they were made: art/room.py.)
const $ = id => document.getElementById(id);
const RATIO = 1450 / 2400;  // of the pictures
const FEET = 1000 / 1450;   // how far down the picture the set stands
const SPAN = 2.4;           // the picture is this many sets wide

export function createRoom() {
  const tv = $('tv'), scene = $('scene');

  function place() {
    let x = 0, y = 0;
    for (let e = tv; e; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; }
    const w = tv.offsetWidth, page = document.documentElement.clientWidth;
    x += w / 2; y += tv.offsetHeight;
    // wide enough to reach both sides of the page, and tall enough to reach its top (the picture's top edge fades out)
    const width = Math.ceil(Math.max(w * SPAN, 2 * Math.max(x, page - x), y / (FEET * RATIO) * 1.12));
    scene.style.width = `${width}px`;
    scene.style.height = `${width * RATIO}px`;
    scene.style.left = `${Math.round(x - width / 2)}px`;
    scene.style.top = `${Math.round(y - width * RATIO * FEET)}px`;
  }
  const watch = new ResizeObserver(place);
  watch.observe(tv);
  watch.observe(document.body);
  place();

  // the lamp is lit when it is dark where the viewer is
  const clock = () => {
    const h = new Date().getHours();
    document.documentElement.dataset.light = h >= 19 || h < 7 ? 'night' : 'day';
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
