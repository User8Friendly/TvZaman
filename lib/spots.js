// Adverts and station jingles: short ones run between two programmes (mix.js). A string of old adverts in one
// video, as collectors put them online, is neither a programme nor a break: it stays off the air.
const LONG = 120;  // seconds; anything longer isn't an advert but a collection, a film or something else
const PAIR = 60;   // "adverts" in the title and longer than this: a collection

const MANY = /(?:اعلانات|إعلانات|أعلانات|إشهارات|اشهارات|الاشهارات|دعايات|وصلات? إشهاري|فاصل (?:اعلان|إعلان|إشهار|اشهار)|\bpubs\b|publicit[ée]s\b|publicits\b|des publicit|jingle pub|pub 2m|adverts\b|commercials\b|commercial break)/i;
// a recording of an evening, with its programmes, or somebody talking about adverts
const MORE = /برنامج|برامج|أخبار|اخبار|بدأت في|programme|[ée]mission/i;
const ONE = /^\W*(?:pub|publicit[ée]|spot publicitaire|إشهار|اشهار|jingle)(?![\p{L}])|\bjingle\b|فاصل برامجي|\bmaroc pub\b/iu;

const length = v => (v.secs || 0) - (v.start || 0);

// What a clip is, by its title, its length and the categories it was filed under: 'spot', 'collection' or null.
export function spotOrNot(v, cats) {
  const secs = length(v), ad = cats.includes('ads'), many = MANY.test(v.title);
  if (ad) return !v.secs || secs > LONG || (many && secs > PAIR) ? 'collection' : 'spot';
  if (many && secs > PAIR && !MORE.test(v.title)) return 'collection';
  return ONE.test(v.title) && secs <= LONG ? 'spot' : null;
}
