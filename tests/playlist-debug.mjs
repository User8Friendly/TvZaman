// Prints how YouTube's playlist page describes its videos, to keep the parser in step with it.
const id = process.argv[2] || 'UUolf1L4k9OVGwzuwNkzEOLg';
const r = await fetch(`https://www.youtube.com/playlist?list=${id}`, { headers: { 'Accept-Language': 'ar,en', Cookie: 'CONSENT=YES+cb; SOCS=CAI', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' } });
const html = await r.text();
console.log('status', r.status, 'len', html.length);
const m = /var ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s.exec(html);
console.log('initialData', !!m);
const data = JSON.parse(m[1]);
const counts = {};
const walk = (o, path) => { if (!o || typeof o !== 'object') return; for (const [k, v] of Object.entries(o)) { if (/Renderer$|ViewModel$/.test(k)) counts[k] = (counts[k] || 0) + 1; walk(v, k); } };
walk(data);
console.log(counts);
let first = null;
const find = o => { if (first || !o || typeof o !== 'object') return; if (o.lockupViewModel) { first = o.lockupViewModel; return; } for (const v of Object.values(o)) find(v); };
find(data);
for (const line of JSON.stringify(first, null, 1).split('\n').slice(0, 400)) console.log(line);
