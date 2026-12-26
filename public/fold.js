// The card beside the set folds up into its own top bar. It is open when a visitor lands, so that they see what is
// in it, and folds by itself a moment later, unless they are already using it. On a phone it starts folded.
const $ = id => document.getElementById(id);
const OPEN_FOR = 3000;
const PHONE = '(max-width: 720px), (pointer: coarse) and (max-height: 500px)'; // upright, or on its side

// shown: a promise, for the moment the page comes into sight
export function createFold(shown) {
  const card = $('program'), button = $('foldBtn');
  let timer, left = false; // left: the viewer has taken over
  function fold(on) {
    card.classList.toggle('folded', on);
    button.setAttribute('aria-expanded', !on);
  }
  function byItself() {
    if (card.matches(':hover')) timer = setTimeout(byItself, 1000); // being read
    else fold(true);
  }
  for (const kind of ['pointerdown', 'focusin']) card.addEventListener(kind, () => { left = true; clearTimeout(timer); });
  button.onclick = () => { left = true; clearTimeout(timer); fold(!card.classList.contains('folded')); };
  if (matchMedia(PHONE).matches) return fold(true); // the page isn't in sight yet
  shown.then(() => { if (!left) timer = setTimeout(byItself, OPEN_FOR); });
}
