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

## Admin panel: review clips before they air

`admin.html` (also linked at the bottom of the ⚙ panel) is where the owner judges what the hourly search found.
Each suggestion shows with its guessed country, decade and category. Tick as many countries, decades and categories as you
like (the clip airs in every combination), then press **Keep** (K) or **Skip** (S). Tick a
category with 1–9 or type a new one (a new category becomes a new TV channel). The **Kept** tab lets you move or
remove clips you kept earlier.

The site is static, so the panel saves through GitHub: **Save** opens a filled-in “Review clips” issue,
and `.github/workflows/review-clips.yml` applies it (only for issues opened by the repository owner), writes
`data/reviews.json` and rebuilds the TV within a couple of minutes.
**Copy** puts the same decisions on the clipboard as text, to hand to Claude when signing in to GitHub isn't possible.

Untick **Air clips I haven't reviewed yet** to put only kept clips, your YouTube playlists and hand-picked clips on
the TV. Skipped clips never air either way.

### Languages, several clips at once, and intros

- **Language.** Each clip has a language (Arabic, French or English), guessed from its title and fixed on the panel
  with the عربي / FR / EN chips. The panel can filter by language, and viewers can untick languages under ⚙ on
  the TV.
- **Several at once.** Tick clips in the list under the card, or press "Tick all shown by the filters", set the
  ticks on the card, then Keep or Skip them all together. Undo takes back the whole batch.
- **Intros.** Many uploaders put their own channel intro at the start of every clip. Play one clip on the panel,
  press ⏱ Now where the real programme starts and tick "all from …": every clip from that uploader then starts
  past its intro on the TV, including clips found later. A single clip can have its own start too. Nothing can
  find intros automatically, because a script can't watch the videos.

### How clips are found

`scripts/retro-search.mjs` runs hourly on one runner, slowly, in small batches:

- searches by country, decade and category (`اعلانات مغربية قديمة الثمانينات`, `اعلان مغربي 1985`, ...);
- searches by name from `data/search-terms.json`: singers, series, plays, films, shows and dubbed cartoons, each with
  its country, decade and category. Edit that file freely to add names;
- the uploads of archive channels (official ones in `data/archive-channels.json`, plus channels the searches keep
  finding with dated old clips).

Commentary, reactions and top-10 videos are dropped by title before they reach the queue, and the panel learns
your category for an uploader from what you kept before.

### Which country is it? (research on each clip)

The search only guesses a clip's country from what it searched for, so a Lebanese series can turn up under
Morocco. `data/ai-suggestions.json` holds the real answer for each clip it covers: the country (or countries)
the content belongs to, its decade, its category, how sure that is, and a one-line reason ("Egyptian series
starring محمد صبحي"). On the panel that shows above the ticks, which start out ticked the way the research says,
with a link to search the title yourself. A clip the research says is not old Arab TV shows "Suggests skipping".
The filter next to the search box finds researched, not-yet-researched and suggested-skip clips.

Clips with that answer also air in the right country's channels, and a clip suggested for skipping with high
confidence stays off the air until you keep it. Research is never applied to what you kept or skipped yourself.

New clips are researched automatically if the repository has an `ANTHROPIC_API_KEY` secret (an Anthropic API key,
created at console.anthropic.com): the hourly job sends up to 150 new clips, Moroccan focus first, to Claude and
saves the answers. Without the key, ask Claude in the project thread to research the queue; it writes the same file.

**Optional upgrade:** add a YouTube Data API key as the repository secret `YT_API_KEY`
(Google Cloud console → APIs & Services → enable *YouTube Data API v3* → Credentials → API key). The
hourly job then also drops videos that need an age confirmation or are spoken in English (songs and themes
excepted), and moves videos that probably carry ads to the end of the review queue. If YouTube refuses the search
pages, the run goes on through the API. The key stays inside the free daily quota.

## Flagging a clip

The ⚑ button on the TV flags the clip on screen. It opens a "Flag clip" issue on GitHub (a GitHub
account is needed), with the clip filled in and a line for the reason. The `Flag clip` workflow
(`scripts/apply-flags.mjs`) saves it in `flagged` in `data/reviews.json`, and the clip goes back to the
top of the review panel with the reason, even if it was kept (pick "⚑ Flagged" in the research filter to
see only those). A visitor's flag leaves the clip on the air; a clip the owner flags stops airing until
it is kept or skipped again on the panel, which settles the flag.

For the focus countries, every clip found goes to the review queue (only the best 40 of each channel air
unreviewed), and long archive channels are read past their newest 100 videos (`--upload-pages`, default 6).

Clips the research marks "skip" with high confidence (modern news, interviews, covers and the like) are
left out of the review queue as well as off the air. Lower-confidence skip suggestions still show.
