// The hours of the day on Arab television as it was: which kinds of programme are on when, by the visitor's own
// clock. After Moroccan newspaper listings of 1984-1998, a Saudi one of 1975 and Egypt's Friday programmes:
// the Quran at the start and the end, cartoons when school is out, the news in the evening, the Arabic series
// after it, then the film or the play. Stations were off the air at night and in the morning; here those hours
// have late films, songs and repeats, so that there is always something on.
//
// Weights: with cartoons 7 and kids 3, about seven channels in ten show cartoons. Adverts come on top (mix.js).
// Times are minutes after midnight. To move something, change it here: tests/schedule.mjs checks the rest.
const at = (h, m = 0) => h * 60 + m;

// The evening news, by region: 20:30 in the Moroccan listings, "nine o'clock" in Egypt, 21:30 in the Saudi one.
const NEWS = { egypt: at(21), gulf: at(21, 30) };
const NEWS_ELSEWHERE = at(20, 30);
const REGION = Object.fromEntries(Object.entries({ egypt: ['EG', 'SD'], gulf: ['SA', 'AE', 'QA', 'KW', 'BH', 'OM', 'YE'] })
  .flatMap(([region, codes]) => codes.map(code => [code, region])));
const newsAt = code => NEWS[REGION[code]] || NEWS_ELSEWHERE;

// The days off, 0 is Sunday: Saturday and Sunday in Morocco, Tunisia and Lebanon, Thursday and Friday elsewhere.
const SUNDAY_COUNTRIES = ['MA', 'TN', 'LB'];
const FRIDAY = 5;

const LATE = { movies: 4, theater: 3, songs: 3, series: 1 };
const NIGHT = { songs: 4, theater: 2, movies: 2, documentary: 1, tv: 1 };
const DAWN = { religious: 6, songs: 2, documentary: 2 };
const MORNING = { tv: 3, songs: 3, documentary: 2, cartoons: 2, comedy: 1 };
const REPEATS = { series: 4, tv: 3, movies: 2, quiz: 1, comedy: 1 };
const NOON = { cartoons: 3, series: 3, tv: 2, news: 1, songs: 1 };
const AFTERNOON = { series: 3, movies: 3, documentary: 3, songs: 1, tv: 1 };
const CHILDREN = { cartoons: 7, kids: 3 };
const PRAYER = { religious: 8, documentary: 2 };
const SPORT = { sports: 8, movies: 1, tv: 1 };
const EARLY_EVENING = { quiz: 3, tv: 3, comedy: 2, series: 2, sports: 2, songs: 1 };
const NEWSTIME = { news: 8, documentary: 1, tv: 1 };
const SERIES = { series: 7, comedy: 2, tv: 1 };
const FILM = { movies: 4, theater: 4, sports: 1, documentary: 1, songs: 1 };
const SHOW = { theater: 4, movies: 3, songs: 3, quiz: 2, comedy: 2 }; // the long evening before and on a day off
const CLOSE = { songs: 3, religious: 3, news: 1, documentary: 1 };

function dayOf(code, weekday) {
  const news = newsAt(code);
  const off = SUNDAY_COUNTRIES.includes(code) ? [6, 0] : [4, 5];
  const dayOff = off.includes(weekday);
  const day = weekday === FRIDAY
    ? dayOff ? [[at(8), CHILDREN], [at(12), PRAYER], [at(13, 30), AFTERNOON], [at(15), SPORT], [at(17, 30), CHILDREN]]
      : [[at(7), MORNING], [at(10), REPEATS], [at(12), PRAYER], [at(13, 30), AFTERNOON], [at(16, 30), CHILDREN]]
    : dayOff ? [[at(8), CHILDREN], [at(12), NOON], [at(13, 30), AFTERNOON], [at(15), SPORT], [at(17, 30), CHILDREN]]
      : [[at(7), MORNING], [at(10), REPEATS], [at(12), NOON], [at(13, 30), AFTERNOON], [at(16, 30), CHILDREN]];
  return [
    [at(0), LATE], [at(2), NIGHT], [at(6), DAWN],
    ...day,
    [at(19), EARLY_EVENING], [news, NEWSTIME], [news + 30, SERIES],
    [news + 100, dayOff ? SHOW : FILM], [at(23, 40), CLOSE],
  ];
}

const DAY = 86400000, MINUTE = 60000;
export const weekdayOf = day => (day + 4) % 7; // 1 January 1970 was a Thursday

// The part of the day at a moment of the visitor's clock: { id, day, start, end, weights }.
export function partOfDay(code, local) {
  const day = Math.floor(local / DAY);
  const parts = dayOf(code, weekdayOf(day));
  const minute = (local - day * DAY) / MINUTE;
  const i = parts.findLastIndex(([from]) => from <= minute);
  const end = parts[i + 1]?.[0] ?? 24 * 60;
  return { id: `${day}.${i}`, day, start: day * DAY + parts[i][0] * MINUTE, end: day * DAY + end * MINUTE, weights: parts[i][1] };
}

// The hours of the day at which a channel shows an episode of a series (schedule.js): first, and the repeat of the
// day before. Cartoons go when children watch, everything else around the evening news.
export const homesOf = code => {
  const news = newsAt(code);
  return {
    children: [[at(16, 30), at(7, 30)], [at(17, 15), at(8, 15)], [at(18), at(12, 15)]],
    grown: [[news + 35, at(10)], [news + 100, at(13, 45)], [news - 75, at(11)]],
  };
};
