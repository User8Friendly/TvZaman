// GET /api/channel: what is on a channel (lib/onair.js). The shelves are files of the site under a folder name
// that changes with every build and is known to this function alone (scripts/build-site.mjs).
import { answer } from '../../lib/onair.js';
import { FOLDER } from '../../lib/folder.gen.js';

export const onRequestGet = ({ request, env }) => answer(request, async place => {
  const r = await env.ASSETS.fetch(new URL(`/${FOLDER}/${place}.json`, request.url));
  return r.ok ? r.json() : null;
});
