// Receives the report form of the TV page and keeps it in a Cloudflare D1 table (binding DB). Nothing is emailed.
// The site is static, so this is the only part that can receive anything. Read the reports with
// `npx wrangler d1 execute zamantv-reports --remote --command "SELECT * FROM reports ORDER BY id DESC LIMIT 50"`.
// Set up: see "Reporting a clip" in the README.

const SITES = ['https://zamantv.pages.dev', 'https://zamantv.com', 'https://www.zamantv.com'];
export const REASONS = {
  broken: 'Does not play',
  wrong: 'Wrong country, decade or category',
  modern: 'Not old TV: a recent video or commentary',
  offensive: 'Offensive',
  rights: 'Rights holder asks for removal',
  other: 'Something else',
};

// one line, no control characters: safe in a subject line
const line = (v, max) => String(v ?? '').replace(/[\s\p{Cc}]+/gu, ' ').trim().slice(0, max);

export default {
  // mail to abuse@zamantv.com: kept in the database, forwarded to no one
  async email(message, env) {
    const raw = await new Response(message.raw).text();
    await env.DB.prepare('INSERT INTO mail (at, from_addr, to_addr, subject, raw) VALUES (?, ?, ?, ?, ?)')
      .bind(new Date().toISOString(), line(message.from, 200), line(message.to, 200), line(message.headers.get('subject'), 300), raw.slice(0, 50000))
      .run();
  },

  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const headers = { 'Access-Control-Allow-Origin': SITES.includes(origin) ? origin : SITES[0], Vary: 'Origin' };
    const answer = (status, ok) => Response.json({ ok }, { status, headers });
    if (!SITES.includes(origin)) return answer(403, false);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
    }
    if (request.method !== 'POST') return answer(405, false);

    // a few reports a minute from one visitor is plenty
    const visitor = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (env.LIMIT && !(await env.LIMIT.limit({ key: visitor })).success) return answer(429, false);

    const text = await request.text();
    if (text.length > 5000) return answer(413, false);
    let form;
    try { form = JSON.parse(text); } catch { return answer(400, false); }
    if (!form || typeof form !== 'object') return answer(400, false);
    if (form.website) return answer(200, true); // a field people can't see: only a robot fills it in
    if (!/^[\w-]{11}$/.test(form.clip) || !Object.hasOwn(REASONS, form.reason)) return answer(400, false);

    const r = {
      clip: form.clip,
      reason: REASONS[form.reason],
      where: line(form.where, 40),
      title: line(form.title, 200),
      uploader: line(form.uploader, 100),
      note: String(form.note ?? '').replace(/\r/g, '').trim().slice(0, 1000),
      email: line(form.email, 200),
    };
    try {
      await env.DB.prepare('INSERT INTO reports (at, clip, reason, where_on, title, uploader, note, email) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(new Date().toISOString(), r.clip, r.reason, r.where, r.title, r.uploader, r.note, r.email)
        .run();
    } catch (e) {
      console.error('report not saved', e?.message);
      return answer(502, false);
    }
    return answer(200, true);
  },
};
