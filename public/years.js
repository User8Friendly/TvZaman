// The year a clip is from, as far as its title tells (or `year`, when somebody put it there), for the page and the
// server alike. Most clips don't say: those have null and go with any year.
const ascii = s => s.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660);
export function yearOf(v) {
  if (v.year) return v.year;
  const years = [...ascii(v.title).matchAll(/(?<!\d)(?:19[5-9]\d|20[0-2]\d)(?!\d)/g)].map(m => Number(m[0]));
  // "1994-1995" is a season; "1978-1991" says too little
  return years.length && Math.max(...years) - Math.min(...years) <= 1 ? years[0] : null;
}

// The year of a programme on a decade's TV ("80", "00"). A title with another decade's year speaks of something else: a
// race of 2000 metres, a cartoon's first year. Adverts keep theirs: one of 1993 has no place in the 70s.
export function programmeYear(v, decade) {
  const y = yearOf(v), from = (decade === '00' ? 2000 : 1900) + Number(decade);
  return y !== null && y >= from - 1 && y <= from + 10 ? y : null;
}

const NEAR = 2; // years an advert may be from the programmes around it
export const together = (a, b) => a === null || b === null || Math.abs(a - b) <= NEAR;
