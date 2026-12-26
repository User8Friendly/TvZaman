// Uploaders write long titles: the name in two languages, the actors, the year, "HD", "rare", hashtags.
// The TV shows only what the clip is: "مسلسل إخوة التراب ـ الموسم الأول ـ الحلقة 7 السابعة كاملة ـ Ikhowat Al Torab"
// becomes "إخوة التراب · الحلقة 7".
const MAX = 46;
const AR = '\\u0621-\\u064A\\u0660-\\u0669';
const word = (list, flags = 'g') => new RegExp(`(?<![${AR}])(?:${list})(?![${AR}])`, flags); // \b does not know Arabic letters

const UNITS = { الاولى: 1, الاول: 1, الواحدة: 1, الحادية: 1, الثانية: 2, الثالثة: 3, الرابعة: 4, الخامسة: 5, السادسة: 6, السابعة: 7, الثامنة: 8, التاسعة: 9, العاشرة: 10 };
const TENS = { عشر: 10, عشرة: 10, العشر: 10, العشرة: 10, العشرون: 20, العشرين: 20, الثلاثون: 30, الثلاثين: 30, الاربعون: 40, الاربعين: 40, الخمسون: 50, الخمسين: 50 };
const plain = w => w.replace(/[أإآ]/g, 'ا').replace(/ه$/, 'ة').replace(/^و(?=ال)/, '');

// the words after "الحلقة": "7 السابعة", "الثالثة والعشرون", "رقم 5", "05 من 17", "الأخيرة"
export function episodeNumber(text) {
  const words = text.split(/[\s:()،,.]+/).filter(Boolean);
  let used = 0, n = 0, digits = 0, last = false;
  for (const raw of words) {
    const w = plain(raw);
    if (['رقم', 'ال', 'و'].includes(raw)) { used++; continue; }
    if (/^\d+$/.test(raw) && !digits && !n && Number(raw) < 1000) digits = Number(raw);
    else if (w in UNITS) n += UNITS[w];
    else if (w in TENS) n += TENS[w];
    else if (w === 'الاخيرة') last = true;
    else if (raw === 'من' && /^\d+$/.test(words[used + 1] || '')) { used += 2; break; }
    else break;
    used++;
  }
  return { label: digits || n ? `الحلقة ${digits || n}` : last ? 'الحلقة الأخيرة' : '', used, words };
}

const FILLER = [
  /\b(?:full\s*)?(?:hd|hq|4k|vhs\s*rip|vhs|dvd\s*rip|vff|vostfr|vf|remastered|remaster|\d{3,4}p|official|music\s+video|video\s*clip|exclusive|rare|version\s+fran[cç]aise|complete|full|compilation d'[ée]pisodes)\b/gi,
  /\b(?:dessins? anim[ée]s?|cartoon|series)\b/gi,
  word('(?:ب|ذات )?(?:جودة|دقة) عالية(?: جدا)?|كامل[ةه]?|حصريا?ً?|لأول مرة|لاول مرة|بدون (?:موسيقى|اعلانات|إعلانات)|(?:من )?(?:ال)?[أا]رشيف(?: (?:ال)?تلفزيون(?: المغربي)?)?|إسترجع الذكريات|استرجع الذكريات|مسلسلات (?:مغربية|مصرية|عربية)? ?قديمة|تكملة'),
  word('(?:حلقات )?(?:جد )?نا[دذ]ر[ةها]?(?: جدا)?|الناذر'),
  word('(?:في |من |أيام |ايام |سنوات |أواخر |اواخر |أوائل |اوائل |فترة |حقبة |خلال )*(?:ال)?(?:سبعينات|سبعينيات|ثمانينات|ثمانينيات|تسعينات|تسعينيات|[أا]لفينات|[أا]لفينيات)(?: القرن الماضي)?'),
  word('(?:على|في) (?:ال)?(?:تلفزة|تلفزيون|قناة) (?:ل?ا?لم?مغربي[ةه]?|المغربي[ةه]?|الأولى|الاولى)'),
];
const PARTS = 'الأول|الاول|الأولى|الاولى|الثاني|الثانية|الثالث|الثالثة|الرابع|الخامس|الأخير|الاخير|\\d+';
FILLER.push(
  word(`(?:ال)?جزء (?:${PARTS})|ج ?\\d`),
  word('(?:من )?(?:أيام |ايام )?(?:الزمن|زمن) (?:الجميل|الفن الجميل)|تاريخ المغرب|جيل(?= *$)'),
  word('(?:ال)?مسلسل (?:المغربي|المصري|السوري|اللبناني|العراقي|التونسي|الجزائري|الأردني|الكويتي|الخليجي|المكسيكي|العربي)(?: المدبلج)?'),
  // who presents, stars or sings along: the clip says that itself
  word('(?:من )?(?:و?[إا]قتراح|و?إعداد|و?اعداد|و?تقديم|بمشاركة|من إخراج|من اخراج|مع (?:ال)?[إا]علامي[ةه]?|مع الراحل|بطولة (?=[^ ]+ [^ ]+))(?! ?(?:كأس|كاس|العالم|أفريقيا|إفريقيا)) .*'),
);
const LEAD = [
  word('(?:ال)?فنان[ةه]? (?:المغربي[ةه]?|المصري[ةه]?|القدير[ةه]?|الكبير[ةه]?|الراحل[ةه]?)|(?:ال)?فنان[ةه]?|(?:ال)?مرحوم[ةه]?|شاهد|حمل|تحميل|ذكريات(?: من)?|مقطع(?: من)?|فيديو', '').source,
  word('(?:ال)?مسلسل (?:ال)?(?:كرتون[يى]?|كارتون)|مسلسل(?: مغربي| مصري| سوري| لبناني)?|كرتون|كارتون|برنامج|[أا]غني[ةه](?! (?:فيلم|المسلسل|البداي|النهاي|مسلسل|الرسوم|كرتون))', '').source,
].map(s => new RegExp(`^${s}\\s*[:\\-]?\\s*(?=\\S)`));

const arabic = s => (s.match(/[\u0621-\u064A]/g) || []).length;
const latin = s => (s.match(/[A-Za-zÀ-ÿ]/g) || []).length;
const tidy = s => s.replace(/\(\s*\)|\[\s*\]|"\s*"/g, ' ').replace(/\s+([,،.:!؟)])/g, '$1').replace(/\s{2,}/g, ' ')
  .replace(/^[\s\-–—|:.,،~*+=_/\\ـ•&]+|[\s\-–—|:,،~*+=_/\\ـ•&(\[]+$/g, '').replace(/\.{2,}$/, '').trim();

function strip(part) {
  let s = part;
  for (const re of FILLER) s = s.replace(re, ' ');
  s = s.replace(word('(?:يناير|فبراير|مارس|[أا]بريل|ماي|مايو|يونيو|يوليوز|يوليو|غشت|[أا]غسطس|شتنبر|سبتمبر|[أا]كتوبر|نونبر|نوفمبر|دجنبر|ديسمبر)\\s*(?:سنة\\s*)?(?:19|20)\\d\\d'), ' ');
  s = s.replace(/^\s*(?:19|20)\d\d\s+(?=[\u0621-\u064A]{3})/, '');
  // a year at the end is the uploader's note; one inside a sentence, or of a cup or an event, is part of the name
  if (!word('كأس|كاس|مونديال|بطولة|أفريقيا|إفريقيا|السنة|انتخابات|الانتخابات|دورة|مهرجان', '').test(s) && !/coupe|cup|mondial|can\b/i.test(s)) {
    s = s.replace(word('(?:في |من )?(?:سنة|عام|لسنة|لعام) ?(?:19|20)\\d\\d(?: ?م)?'), ' ');
    s = tidy(s).replace(/[.\s]+$/, '').replace(/(?:\s*[-–(،,]\s*|\s+)(?:(?:في |من )?(?:سنة|عام|لسنة|لعام|موسم)\s*|en\s+|in\s+)?\(?(?:19|20)\d\d(?:\s*[-/]\s*(?:19|20)?\d\d)?\)?\s*(?:م\b)?$/, '');
  }
  s = tidy(s);
  for (const re of LEAD) { const t = s.replace(re, ''); if (/[\p{L}]{2}/u.test(t)) s = t; }
  return tidy(s);
}

const DANGLING = /(?:\s+(?:مع|في|فى|من|على|علي|عن|إلى|الى|إلي|بين|بعد|قبل|و|أو|ملخص|خلال|حول|de|du|des|la|le|les|et|à|en|the|of|and|-))+$/i;

export function shortTitle(title) {
  let t = String(title || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[\u064B-\u0652]/g, '')                               // vowel marks
    .replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660)
    .replace(/\bvs\b/gi, '-')
    .replace(/#[\p{L}\p{N}_]+/gu, ' ')
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F]/gu, ' ')
    .replace(/[׃﹕：]/g, ':').replace(/[״“”«»„]/g, '"').replace(/׀|‖|ǀ/g, '|').replace(/(جـ?)\s*(\d+)\s*:/g, '|')
    .replace(/([\u0621-\u064A])ـ+(?=[\u0621-\u064A])/g, '$1');     // stretched letters
  // written in both languages: keep the Arabic, and names like 2M, unless only the other half names the song
  const halves = t.split(/\s*[|/]\s*|\s{3,}/);
  const inLatin = halves.filter(h => !arabic(h) && / - /.test(h));
  if (inLatin.length && !halves.some(h => arabic(h) && / [-ـ–] /.test(h)) && halves.length === 2) t = inLatin[0];
  else if (arabic(t) >= 6 && arabic(t) * 3 > latin(t)) {
    const quoted = [];
    t = t.replace(/"[^"]*"/g, m => (latin(m) ? `\u0001${quoted.push(m) - 1}\u0002` : m)); // a brand in quotes stays
    t = t.replace(/\b(?!\d*M\b)[A-Za-zÀ-ÿ][\wÀ-ÿ'’.]*(?:\s*[-&]?\s*[A-Za-zÀ-ÿ][\wÀ-ÿ'’.]*)*/g, m => (/^\d?M$/.test(m) ? m : ' '))
      .replace(/\u0001(\d+)\u0002/g, (_, i) => quoted[i]);
  }

  // the episode, wherever it is
  let episode = '';
  const ar = t.match(new RegExp(`(?<![${AR}])(?:ال)?حلق[ةه](?=[\\s:(\\d]|$|ال)|(?<![${AR}])ح(?=\\s*\\d)`));
  if (ar) {
    const rest = t.slice(ar.index + ar[0].length);
    const lead = rest.match(/^[\s:()]*/)[0].length;
    const chunk = rest.slice(lead).match(/^[^|ـ\-–/[\]"]*/)[0];
    const { label, used, words } = episodeNumber(chunk);
    if (label) {
      episode = label;
      let end = 0;
      for (const w of words.slice(0, used)) end = chunk.indexOf(w, end) + w.length;
      t = `${t.slice(0, ar.index)} | ${rest.slice(lead + end).replace(/^\s*\)/, '')}`;
    } else if (word('حلقة كاملة|الحلقة كاملة', '').test(t)) t = t.replace(ar[0], ' ');
  } else {
    const la = t.match(/\bS\d+\s*E0*(\d+)\b|\b(?:[ée]pisodes?|ep)\.?\s*0*(\d+)\b/i);
    if (la) { episode = `${arabic(t) ? 'الحلقة' : 'Épisode'} ${la[1] || la[2]}`; t = t.replace(la[0], ' | '); }
  }

  const parts = t.split(/\s*[|│]+\s*|\s+[-–—ـ/]+\s*|\s*[-–—ـ/]+\s+|\.{2,}|\s{3,}/).map(strip)
    .filter(p => /[\p{L}]{2}/u.test(p))
    .filter(p => !(episode && /^(?:ال)?(?:موسم|جزء)/.test(p)));
  let name = parts[0] || '';
  // "سميرة سعيد - أهلا بالشوق": a short first part is often the singer, and the song comes next
  if (!episode && parts[1] && parts[1] !== name && (name.length <= 22 || name.length + parts[1].length + 3 <= MAX)) name += ` - ${parts[1]}`;
  name = name.replace(/\s+و$/, '').replace(/^"?\s*(?:19|20)\d\d\s+(?=[\u0621-\u064A]{3})/, '');
  if (!name) name = episode ? '' : tidy(String(title || ''));
  const room = MAX - (episode ? episode.length + 3 : 0);
  if (name.length > room) {
    name = name.slice(0, room).replace(/\s+\S*$/, '').replace(DANGLING, '');
    name = `${tidy(name)}…`;
  }
  if ((name.match(/"/g) || []).length % 2) name = tidy(name.replace(/"/g, ''));
  if ((name.match(/\(/g) || []).length !== (name.match(/\)/g) || []).length) name = name.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  return [name, episode].filter(Boolean).join(' · ');
}
