// Now and then the picture loses its hold and rolls, and a slap on the set puts it right, as everybody knew.
// It is rare on purpose, and it passes by itself: it must never get in the way of watching.
const MINUTE = 60000;
const FIRST = [18, 35], THEN = [30, 60]; // minutes of the set being on
const PASSES = 7000;
const $ = id => document.getElementById(id);

export function createReception({ steady, start, stop, thump, hint }) {
  const screen = $('screen'), tv = $('tv');
  let next, pass, fixedAt = 0, seen = false;

  const plan = ([a, b]) => { clearTimeout(next); next = setTimeout(trouble, (a + Math.random() * (b - a)) * MINUTE); };
  function trouble() {
    if (!steady()) return plan([1, 2]); // not now: between clips, in full screen, or nobody is looking
    screen.classList.add('trouble');
    start();
    if (!seen) hint();
    seen = true;
    pass = setTimeout(clear, PASSES);
    plan(THEN);
  }
  function clear() {
    clearTimeout(pass);
    if (!screen.classList.contains('trouble')) return false;
    screen.classList.remove('trouble');
    stop();
    return true;
  }
  tv.addEventListener('click', e => {
    if (e.target.closest('button, input, .dial') || !clear()) return;
    fixedAt = Date.now();
    thump();
    tv.classList.remove('slapped');
    void tv.offsetWidth; // so that a second slap shakes it again
    tv.classList.add('slapped');
    setTimeout(() => tv.classList.remove('slapped'), 300);
  });
  return {
    clear,
    on: () => plan(FIRST),
    off: () => { clearTimeout(next); clear(); },
    justFixed: () => Date.now() - fixedAt < 700, // two quick slaps are not a request for full screen
  };
}
