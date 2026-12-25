// The admin panel and the review queue open with the owner's password only: the ADMIN_PASSWORD secret of the
// Cloudflare project. While it isn't set there is no panel at all.
const digest = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

export async function onRequest({ request, env, next }) {
  if (!env.ADMIN_PASSWORD) return new Response('Not found', { status: 404 });
  const [scheme, code] = (request.headers.get('Authorization') || '').split(' ');
  let given = '';
  try { given = scheme === 'Basic' ? new TextDecoder().decode(Uint8Array.from(atob(code), c => c.charCodeAt(0))) : ''; } catch {}
  // any user name will do; compared as digests, so the time it takes says nothing about the password
  const [a, b] = await Promise.all([digest(given.slice(given.indexOf(':') + 1)), digest(env.ADMIN_PASSWORD)]);
  if (a.reduce((d, x, i) => d | (x ^ b[i]), 0)) {
    return new Response('Password needed', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="Zaman TV", charset="UTF-8"', 'Cache-Control': 'no-store' } });
  }
  const page = await next();
  const r = new Response(page.body, page);
  r.headers.set('Cache-Control', 'private, no-store');
  r.headers.set('X-Robots-Tag', 'noindex');
  return r;
}
