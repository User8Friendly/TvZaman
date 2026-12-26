# Zaman TV · تلفزيون زمان

A retro TV set in the browser that tunes into **live Arabic TV channels, country by country**.
Turn the country knob to pick Morocco, Egypt, Lebanon, Iraq and the rest of the Arab world; flip channels
with the channel knob, the arrow keys or the mouse wheel. Between channels you get snow and hiss, like the old days.

## Controls

| Key | Action |
| --- | --- |
| ▲ / ▼ (or mouse wheel on the screen) | Next / previous channel |
| ◀ / ▶ | Next / previous country |
| M | Mute |
| F (or double-click the screen) | Fullscreen |
| P or Space | Power |

The URL keeps your place (`#80/MA/3` is the 80s, Morocco, channel 3; `00` is the 2000s), so a channel can be shared as a link.

**The first country** (`public/visitor.js`): a link that names a country wins, then the country the visitor last picked.
Otherwise it follows the browser's time zone, with nothing sent to an outside service. Outside the TV's countries it is
the Arab country with the most migrants there, by the UN's 2024 figures (`public/abroad.js`, one line per country, easy
to correct), or Morocco when there are no figures.

The decade buttons swap the whole set, and each set is worked the way it was then (`public/tv.css`, `public/tv.js`).
Only controls a real set had are on it: power, channel and volume.

- **70s**, walnut on legs: two rotary dials, channel and volume. Turn a knob, or press a number printed around it.
- **80s**, black plastic: twelve numbered channel buttons, a red LED channel number and a sliding volume control.
- **90s**, silver stereo: + and − buttons under the screen and a green on-screen volume bar.
- **2000s**, pearl silver with a flat screen: small keys between two speakers, and a satellite receiver on top with the
  channel number in green.

Everything else is on the card beside the set: the country, the categories (all ticked at first, untick what you
don't want) and the clip languages. In live mode the card lists the country's stations instead.

**What the channels play** (`lib/grid.js`, `lib/mix.js`): programmes come at the hours Arab television had them, by
the visitor's own clock. On a school day: the Quran at dawn, repeats in the morning, cartoons from 16:30, quizzes and
variety from 19:00, the news at 20:30 (21:00 in Egypt and Sudan, 21:30 in the Gulf), then the series, the film or the
play, and songs and the Quran towards midnight. On days off children's programmes come in the morning and sport at
15:00; those days are Saturday and Sunday in Morocco, Tunisia and Lebanon, Thursday and Friday elsewhere. Friday noon is
for religious programmes. The hours come from newspaper listings of 1975 to 1998. Each part of the day gives every
category a share of the time, spread over 12 channels, so most channels follow the hour and a few show something else. The
ticks come first: with only cartoons ticked, there are cartoons at any hour. The order is the same for everyone in the
same time zone, except that each visitor skips what they have already seen.

**Series** (`lib/episodes.js`, `lib/schedule.js`): the season and episode are read from each clip's title. A series
with two episodes or more leaves the mix and gets a home, one channel and one hour, where it shows an episode a day
in order: cartoons late in the afternoon, the others around the evening news. Each episode is repeated the next day,
earlier. Changing to that channel lands partway through, as with any programme. When
only series are ticked they air one after another, still in order. Second uploads of the same thing are not aired: the
same episode at about the same length, or nearly the same title and the same length. Nothing is deleted: all of this is worked out from
`public/data/retro.json` when the site is built and when a channel is asked for, so new clips find their place by themselves. `node tests/schedule.mjs` checks it.

**Adverts and jingles** (`lib/spots.js`): up to three short ones come between two programmes, never in the middle of one.
Anything over two minutes, or a string of adverts in one video, stays off the air, also when it was filed under another
category. This is decided from the title and the length when the site is built, so new clips follow the same rule.

**The end of a clip** (`public/app.js`): the picture fades out over the last 5 seconds, not the sound, except for adverts. Links to
other videos that an uploader laid over the end fade with it; ones that come up earlier are seen until then.

**No repeats** (`public/seen.js`): the visitor's own browser remembers the clips they watched for half a minute or to
the end, and the mix skips those. When a channel has nothing new left, the clips watched longest ago come round again.
Series keep their hour and order whatever was watched.

**The feel of the set**

- The tube warms up slowly in the 70s and quickly in the 90s. Switched off, the picture shrinks to a white dot.
- Every set has its own sounds: a clunk, a click or a beep (`public/sounds.js`). The mute button silences them too.
- It stands in a Moroccan living room of its decade, with the lamp lit from 7 pm to 7 am by the visitor's clock. The
  screen lights the room and the sloped inner sides of its frame. The colours come from the clip's three small stills on
  YouTube, since a page can't see the picture itself (`public/room.js`).
- About once in 18 to 60 minutes the picture rolls. A tap on the set fixes it, and it passes by itself after 7 seconds.
  Never in full screen or in live mode (`public/reception.js`).
- Between two programmes the station's card shows for a second or two. Adverts follow one another without it.

The textures and rooms in `public/img` were generated by scripts, not taken from photos (`art/`).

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

This happens every time the site is built, which is at least a few times a day, whenever the hourly search saves
new clips. If the check goes wrong, the site keeps the list in the repository.

## Run it locally

```sh
node scripts/build-site.mjs   # builds dist/
node scripts/serve.mjs 8000   # then open http://localhost:8000 (the panel is at /admin/, without a password here)
```

No dependencies: plain HTML, CSS and JavaScript, with [hls.js](https://github.com/video-dev/hls.js)
vendored in `public/vendor/`. `node tests/schedule.mjs` and `node tests/ui.mjs` check it.

## Hosting on Cloudflare Pages

The Cloudflare Pages project `zamantv` builds every push to `main` with `node scripts/build-site.mjs` and publishes
`dist/`. The repository can be private. Set "fail open" off in the project (it is), so that nothing is served
unprotected if the free daily allowance of 100,000 answers runs out.

**The clip list stays on the server.** The page loads `data/guide.json`: countries, categories and how many clips
there are, but no clips. For the channel that is on, it asks `/api/channel` (`functions/api/channel.js`,
`lib/onair.js`) and gets eight clips and the series episodes that are on now and next, then more as they run out
(`public/feed.js`). The clips are in files of the site under a random folder name that changes with every build and
that only the function knows. The function answers the site's own page only, and slows down a visitor who asks more
than about 30 times a minute. This makes copying the list slow, not impossible. For a stricter limit, add a rate
limiting rule for `/api/channel` in Cloudflare once the domain is connected.

**The admin panel** is at `/admin/` and asks for a password: the `ADMIN_PASSWORD` secret of the Pages project
(Settings → Variables and secrets). Any user name will do. Without the secret there is no panel.

## Notes

- Streams belong to their broadcasters and come from their own public servers. Some only work inside their
  country, and some are not on air 24/7.
- To hide a channel or add one that is missing, contribute to [iptv-org](https://github.com/iptv-org/iptv),
  and it will reach Zaman TV with the next daily build.

## Admin panel: review clips before they air

`/admin/` (not linked from the public page) is where the owner judges what the hourly search found.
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
  with the عربي / FR / EN chips. The panel can filter by language, and viewers can untick languages on the card beside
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

A year from the 2000s in a title is often only the day of a home video, so an unreviewed clip of the 2000s waits off the
air until it has been researched or kept. In the data, and in the panel's text commands, the decade is `00`.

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

A visitor presses "report this clip" under the TV and fills in a short form. `worker/report.js`, a small
Cloudflare Worker, checks it and saves it to the `reports` table of the Cloudflare D1 database `zamantv-reports`
(schema in `worker/schema.sql`). Nothing is emailed. The owner reads them in the Cloudflare dashboard
(Storage & Databases → D1 → zamantv-reports → Console: `SELECT * FROM reports ORDER BY id DESC LIMIT 50`), and
flags a clip with the `Flag clip` workflow (`scripts/apply-flags.mjs`), which stops it airing and puts it at the top
of the review panel until it is kept or skipped again.

To set the worker up: in the Cloudflare dashboard create a worker named `zamantv-report` with the code of
`worker/report.js`, add a D1 binding named `DB` to the database `zamantv-reports`, and deploy. (Or run `npx wrangler deploy`
in `worker/`.) Put the worker's address in `REPORT_URL` in `public/report.js`. While that is empty, the report button is hidden.

For the focus countries, every clip found goes to the review queue (only the best 40 of each channel air
unreviewed), and long archive channels are read past their newest 100 videos (`--upload-pages`, default 6).

Clips the research marks "skip" with high confidence (modern news, interviews, covers and the like) are
left out of the review queue as well as off the air. Lower-confidence skip suggestions still show.
