# TvZaman · تلفزيون زمان

A retro TV set in the browser that tunes into **live Arabic TV channels, country by country**.
Turn the country knob to pick Morocco, Egypt, Lebanon, Iraq and the rest of the Arab world; flip channels
with the channel knob, the arrow keys or the mouse wheel. Between channels you get snow and hiss, like the old days.

## Controls

| Key | Action |
| --- | --- |
| ▲ / ▼ (or mouse wheel on the screen) | Next / previous channel |
| ◀ / ▶ | Next / previous country |
| G | Channel guide |
| M | Mute |
| F (or double-click the screen) | Fullscreen |
| P or Space | Power |

The URL keeps your place (`#MA/3` is Morocco, channel 3), so a channel can be shared as a link.
Three cabinet styles are available: 70s wood, 80s black, 90s silver.

## Where the channels come from

There is no hand-made playlist. The channel list is built from the open
[iptv-org](https://github.com/iptv-org/iptv) project, which tracks publicly available live streams
for every country, together with its [channel database](https://github.com/iptv-org/database)
(names, Arabic names, languages, logos).

`scripts/build-playlists.mjs` turns that into `public/data/channels.json`:

1. Keeps channels based in the 22 Arab League countries (unless their feed is explicitly in another language),
   plus Arabic-language channels based elsewhere (BBC Arabic, France 24 Arabic, DW Arabic, ...) under
   **عربي دولي / International Arabic**.
2. Drops streams a browser can't play from an `https` page: plain `http` streams and streams that need a
   fake `Referer` header. Also drops re-streams through personal proxies or bare IP addresses, keeping to
   the broadcasters' own feeds.
3. With `--check` (used in CI), requests every stream and drops the ones that are certainly broken for
   everyone: no HLS playlist, no CORS header (the browser would refuse it), 404/410 or connection errors.
   Geo-blocked or slow streams are kept, because the check runs from a server outside the region.
4. Orders each channel's streams best first. The player tries them in order and falls back to the next one
   if a stream fails, and remembers broken streams in the browser.

The GitHub Action in `.github/workflows/deploy.yml` rebuilds the list **every day** and deploys the site
to GitHub Pages, so dead streams drop out and new ones appear without anyone curating anything.

## Run it locally

```sh
git clone --depth 1 https://github.com/iptv-org/database vendor/database
git clone --depth 1 https://github.com/iptv-org/iptv vendor/iptv
node scripts/build-playlists.mjs --check   # optional: refresh public/data/channels.json
cd public && python3 -m http.server 8000   # then open http://localhost:8000
```

No build step and no dependencies: plain HTML, CSS and JavaScript, with [hls.js](https://github.com/video-dev/hls.js)
vendored in `public/vendor/`.

## Hosting on GitHub Pages

In the repository settings, open **Pages** and set **Source** to **GitHub Actions**.
Pages is free for public repositories; a private repository needs a paid GitHub plan.

## Notes

- Streams belong to their broadcasters and come from their own public servers. Some only work inside their
  country, and some are not on air 24/7.
- To hide a channel or add one that is missing, contribute to [iptv-org](https://github.com/iptv-org/iptv),
  and it will reach TvZaman with the next daily build.
