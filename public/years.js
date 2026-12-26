// The year a clip is from, as far as its title tells (or `year`, when somebody put it there), for the page and the
// server alike. Most clips don't say: those have null and go with any year.
const ascii = s => s.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660);
export function yearOf(v) {
  if (v.year) return v.year;
  const years = [...ascii(v.title).matchAll(/(?<!\d)(?:19[5-9]\d|20[0-2]\d)(?!\d)/g)].map(m => Number(m[0]));
  // "1994-1995" is a season; "1978-1991" says too little
  return years.length && Math.max(...years) - Math.min(...years) <= 1 ? years[0] : null;
}

const NEAR = 2; // years an advert may be from the programmes around it
export const together = (a, b) => a === null || b === null || Math.abs(a - b) <= NEAR;
