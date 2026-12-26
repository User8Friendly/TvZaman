// Zaman TV: a retro TV for Arabic television, country by country.
// "Zaman" mode plays old TV from the 70s to the 2000s; "live" mode tunes into today's channels.
import { openReport, REPORT_URL } from './report.js';
import { firstCountry, USUAL } from './visitor.js';
import { createSet } from './tv.js';
import { createSounds } from './sounds.js';
import { createRoom } from './room.js';
import { createReception } from './reception.js';
import { LANGUAGES, languagesOf, ticked, choose } from './ticks.js';
import { airtime, BETWEEN } from './airing.js';
import { yearOf, programmeYear, together } from './years.js';
import { createFeed } from './feed.js';
import { createSeen } from './seen.js';
import { createFold } from './fold.js';

const $ = id => document.getElementById(id);

// iPhones before iOS 16.4 can't run the title rules: they get the uploader's title, not a broken page
let shortTitle = title => title || '';
import('./titles.js').then(m => (shortTitle = m.shortTitle)).catch(() => {});

const video = $('video');
const screen = $('screen');
const canvas = $('static');
const osd = $('osd');

const ERAS = ['70', '80', '90', '00']; // '00': the 2000s
const STORE = 'tvzaman:v1';
// storage can be full, blocked (private windows) or hold something broken: the TV works without it
const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();
const state = {
  live: null,   // data/channels.json
  retro: null,  // data/guide.json: { 70: [countries], 80: [...], 90: [...], '00': [...] }, with categories but no clips
  mode: saved.mode === 'live' ? 'live' : 'retro',
  // what the viewer unticked, so categories added later start out ticked (choices from before v3 meant something else)
  offCategories: new Set(saved.v === 3 ? saved.offCategories : []),
  offLanguages: new Set(saved.v === 3 ? saved.offLanguages : []), // clip languages: ar, ber (Amazigh), fr, en
  badVideos: new Set(saved.v >= 2 ? saved.badVideos || [] : []),
  country: 0,
  // the country the viewer chose, if any. Before this was kept, any country but the usual one was a choice
  picked: saved.picked !== undefined ? saved.picked : saved.country !== USUAL && saved.country || null,
  channel: 0,
  on: false,
  era: saved.era || '70',
  dark: saved.dark === true, // night mode, switched by the viewer
  volume: saved.volume >= 0.1 ? saved.volume : 0.8, // never start a visit silent
  muted: false,
  autoMuted: false, // the browser refused sound: playing muted until the first tap
  bad: new Set(saved.bad || []), // stream URLs that failed recently in this browser
};

const toArabicDigits = n => String(n).padStart(2, '0');

// The countries (and their channels) the TV can tune to right now.
function lineup() {
  if (state.mode === 'live') return state.live?.countries || null;
  return state.retro?.[state.era] || null;
}

// What the ticks leave of a Zaman country, worked out when asked for and kept until the ticks change.
const choices = new Map();
function choiceOf(c) {
  if (!choices.has(c)) choices.set(c, choose(c, state.offCategories, state.offLanguages));
  return choices.get(c);
}
// Its channels: only their numbers. What is on them is asked for when one is tuned in (feed.js).
const CHANNELS = 12;
const dials = Array.from({ length: CHANNELS + 1 }, (_, n) => Array.from({ length: n }, (_, k) => ({ id: String(k + 1), zaman: true })));
const channelsOf = c => dials[Math.min(CHANNELS, Math.max(1, choiceOf(c).clips))];

function persist() {
  const c = lineup()?.[state.country];
  const data = JSON.stringify({
    v: 3,
    mode: state.mode,
    offCategories: [...state.offCategories],
    offLanguages: [...state.offLanguages],
    badVideos: [...state.badVideos].slice(-500),
    era: state.era,
    volume: state.volume,
    dark: state.dark,
    country: c?.code,
    picked: state.picked,
    channel: c?.channels[state.channel]?.id,
    bad: [...state.bad].slice(-300),
  });
  try { localStorage.setItem(STORE, data); } catch {}
}

// Where the viewer is, by name rather than by number: numbers shift between decades and countries.
function here() {
  const c = lineup()?.[state.country];
  return { code: c?.code, id: c?.channels[state.channel]?.id };
}
const channelIndex = (channels, id) => Math.max(0, channels.findIndex(ch => ch.id === id));

const room = createRoom();
{ // the best guess until the list is here, so that the right pictures are already on their way
  const [era, code] = location.hash.slice(1).split('/');
  if (ERAS.includes(era)) state.era = era;
  markButtons();
  room.show(code || state.picked || firstCountry());
}
function setDark(on) {
  state.dark = on;
  room.dark(on);
  $('darkBtn').setAttribute('aria-pressed', on);
}
setDark(state.dark);
const toggleDark = () => { setDark(!state.dark); persist(); };

// ---------- static noise ----------
const ctx = canvas.getContext('2d');
canvas.width = 320; canvas.height = 240;
const img = ctx.createImageData(canvas.width, canvas.height);
let staticRunning = false;
function drawStatic() {
  if (!staticRunning) return;
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = (Math.random() * 255) | 0;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // a rolling darker band, like a badly tuned set
  const y = (performance.now() / 6) % (canvas.height + 60) - 60;
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.fillRect(0, y, canvas.width, 40);
  requestAnimationFrame(drawStatic);
}
function snow() { if (!staticRunning) { staticRunning = true; drawStatic(); } }
function staticOn(hiss = true) {
  reception.clear();
  screen.classList.add('tuning');
  snow();
  room.light($('between').hidden ? 'snow' : 'card');
  if (hiss) noise.start();
}
function staticOff() {
  screen.classList.remove('tuning');
  staticRunning = false;
  noise.stop();
  $('between').hidden = true;
  room.light(state.on ? 'picture' : 'off', nowPlaying?.id);
}

// ---------- static hiss (Web Audio) ----------
const noise = {
  ac: null, gain: null,
  init() {
    if (this.ac) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ac = new AC();
    const buf = this.ac.createBuffer(1, this.ac.sampleRate * 2, this.ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ac.createBufferSource();
    src.buffer = buf; src.loop = true;
    const filter = this.ac.createBiquadFilter();
    filter.type = 'bandpass'; filter.frequency.value = 3000; filter.Q.value = .6;
    this.gain = this.ac.createGain(); this.gain.gain.value = 0;
    src.connect(filter).connect(this.gain).connect(this.ac.destination);
    src.start();
  },
  // a short burst: the snow may have to wait for the picture, the hiss doesn't
  start() {
    if (!this.gain || state.muted || !state.volume) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.stop(), 500);
    this.gain.gain.setTargetAtTime(0.12 * state.volume, this.ac.currentTime, 0.02);
  },
  stop() {
    if (!this.gain) return;
    this.gain.gain.setTargetAtTime(0, this.ac.currentTime, 0.05);
  },
};

// ---------- the set's own sounds, and its moods ----------
const sounds = createSounds({
  era: () => state.era,
  context: () => { // nothing before the first tap or key: a browser would keep the sounds and play them all at once
    if (state.muted || navigator.userActivation?.hasBeenActive === false) return null;
    noise.init();
    noise.ac?.resume();
    return noise.ac;
  },
});
const reception = createReception({
  steady: () => state.on && state.mode === 'retro' && !document.hidden && !isFull() && !screen.classList.contains('tuning') && $('nosignal').hidden,
  start: snow,
  stop: () => { staticRunning = false; },
  thump: () => sounds.thump(),
  hint: () => say('الصورة تهرب؟ اضرب على التلفزيون'),
});

// ---------- OSD ----------
let osdTimer;
// Only the channel number and what is on: the country, decade and categories are on the card beside the TV.
function showOSD(sticky = false) {
  const ch = lineup()[state.country].channels[state.channel];
  $('osdCh').textContent = toArabicDigits(state.channel + 1);
  $('osdTitle').textContent = ch.zaman ? shortTitle(nowPlaying?.title) : ch.nameAr || ch.name;
  osd.classList.add('show');
  clearTimeout(osdTimer);
  if (!sticky) osdTimer = setTimeout(() => osd.classList.remove('show'), 4000);
}

// The category of the clip on screen: one of those ticked, when it has several.
function categoryNow() {
  const c = state.mode === 'retro' && nowPlaying && lineup()?.[state.country];
  if (!c) return null;
  const on = choiceOf(c).cats;
  return c.cats.find(x => x.id === (nowPlaying.cats.find(id => on.has(id)) || nowPlaying.cats[0]));
}

// ---------- messages and sound ----------
let sayTimer;
function say(text) {
  let t = $('say');
  if (!t) { t = Object.assign(document.createElement('div'), { id: 'say', className: 'say' }); t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = text;
  t.hidden = false;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => (t.hidden = true), 3500);
}

const silent = () => state.muted || state.autoMuted || !state.volume;
const soundHint = Object.assign(document.createElement('button'), { id: 'soundHint', className: 'sound-hint', textContent: '🔇 اضغط للصوت', hidden: true });
screen.append(soundHint);
// The browser refused to start with sound: play muted, say so, and turn the sound on at the next tap.
let soundRefused = false; // known for sure, not just a guess because nothing started
function playMuted(play) {
  if (!silent()) { state.autoMuted = true; soundHint.hidden = !soundRefused; syncSet(); }
  play();
}
// Muted on a guess, and the picture came: turn the sound on. A browser that does refuse it pauses the clip,
// and then it goes on muted, with the note.
function tryUnmute() {
  if (state.autoMuted && !soundRefused) unmuteAuto();
}
let unmutedAt = 0;
function unmuteAuto() {
  if (!state.autoMuted) return;
  state.autoMuted = false;
  unmutedAt = Date.now();
  soundHint.hidden = true;
  syncSet();
  if (silent()) return;
  video.muted = false;
  for (const p of [yt, retroPlayer]) p?.unMute?.();
}

// ---------- playback ----------
let hls = null;
let tuneToken = 0;
let nosignalTimer;

function stopPlayback() {
  if (hls) { hls.destroy(); hls = null; }
  if (yt) { try { yt.destroy(); } catch {} yt = null; }
  $('yt').hidden = true;
  stopRetro();
  video.removeAttribute('src');
  video.load();
}

// ---------- YouTube live streams ----------
let yt = null;
let ytReady = null;
function loadYouTubeAPI() {
  if (!ytReady) {
    ytReady = new Promise((resolve, reject) => {
      window.onYouTubeIframeAPIReady = () => resolve(window.YT);
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.onerror = () => { ytReady = null; reject(new Error('YouTube blocked')); };
      document.head.append(tag);
    });
  }
  return ytReady;
}

// Is the connection fine right now? Fetches a small picture from YouTube and times it.
async function internetFine(id) {
  if (!navigator.onLine) return false;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 1500);
  try {
    await fetch(`https://i.ytimg.com/vi/${id}/hqdefault.jpg?${Date.now()}`, { mode: 'no-cors', cache: 'no-store', signal: stop.signal });
    return true;
  } catch { return false; } finally { clearTimeout(timer); }
}

// Not playing and not loading either: the browser is refusing autoplay (a slow connection is still buffering)
const stalled = p => ![YT.PlayerState.PLAYING, YT.PlayerState.BUFFERING].includes(p.getPlayerState?.());

// Plays a broadcaster's YouTube live stream, by the video id the daily build found.
function playYouTube(stream, token, useChannel) {
  return loadYouTubeAPI().then(YT => new Promise((resolve, reject) => {
    if (token !== tuneToken) return reject(new Error('stale'));
    const host = $('yt');
    host.hidden = false;
    host.replaceChildren(Object.assign(document.createElement('div'), { id: 'ytPlayer' }));
    let started = false;
    const timeout = setTimeout(() => reject(new Error('timeout')), 10000);
    const playerVars = { autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, rel: 0, playsinline: 1, modestbranding: 1, origin: location.origin };
    if (useChannel) playerVars.channel = stream.channelId;
    yt = new YT.Player('ytPlayer', {
      width: '100%', height: '100%',
      videoId: useChannel ? 'live_stream' : stream.videoId,
      playerVars,
      events: {
        onReady: e => {
          e.target.setVolume(Math.round(state.volume * 100));
          if (silent()) e.target.mute();
          e.target.playVideo();
          // autoplay with sound refused: start muted so the picture still comes up
          setTimeout(() => { if (!started && token === tuneToken && yt === e.target && stalled(yt)) playMuted(() => { yt.mute(); yt.playVideo(); }); }, 4000);
        },
        onAutoplayBlocked: e => {
          if (silent() || token !== tuneToken) return;
          soundRefused = true;
          playMuted(() => { e.target.mute(); e.target.playVideo(); });
        },
        onStateChange: e => {
          if (e.data === YT.PlayerState.PAUSED && started && Date.now() - unmutedAt < 2000) {
            soundRefused = true;
            playMuted(() => { e.target.mute(); e.target.playVideo(); });
          }
          if (e.data === YT.PlayerState.PLAYING && !started && token === tuneToken) {
            started = true; clearTimeout(timeout); resolve(); tryUnmute();
          }
        },
        onError: e => { clearTimeout(timeout); reject(new Error(`YouTube error ${e.data}`)); },
      },
    });
  }));
}

// ---------- Zaman mode: old TV from YouTube, broadcast-style ----------
// Each channel is a loop of old clips. Where the loop is "now" depends on the clock, so like a real
// broadcast you join a programme already in progress. Everyone gets the same loop, but each viewer skips the
// clips they have already watched (seen.js).
const seen = createSeen(() => localStorage);
const WATCHED = 30000; // on screen this long, or to its end: the clip counts as watched
let nowPlaying = null;
const eraLabel = () => ({ 70: 'السبعينات', 80: 'الثمانينات', 90: 'التسعينات', '00': 'الألفينات' })[state.era];

// One YouTube player is created at page load and reused for every channel switch:
// loading a new video into a ready player is much faster than building a new player each time.
let retroPlayer = null;
let retroReady = null;
let session = null; // the channel currently tuned in Zaman mode

function ensureRetroPlayer() {
  if (!retroReady) {
    const slow = new Promise((_, reject) => setTimeout(() => reject(new Error('YouTube did not answer')), 20000));
    retroReady = Promise.race([slow, loadYouTubeAPI().then(YT => new Promise(resolve => {
      const host = $('ytRetro');
      host.replaceChildren(Object.assign(document.createElement('div'), { id: 'ytRetroPlayer' }));
      retroPlayer = new YT.Player('ytRetroPlayer', {
        width: '100%', height: '100%',
        playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, rel: 0, playsinline: 1, modestbranding: 1, origin: location.origin },
        events: {
          onReady: () => resolve(retroPlayer),
          onStateChange: e => session?.onState(e.data),
          onError: e => session?.onError(e.data),
          onAutoplayBlocked: () => session?.onBlocked(),
        },
      });
    }))]).catch(e => { retroReady = null; throw e; });
  }
  return retroReady;
}

function stopRetro() {
  if (session) { session.leave?.(); clearTimeout(session.watchdog); session = null; }
  nowPlaying = null;
  $('ytRetro').hidden = true;
  try { retroPlayer?.stopVideo(); } catch {}
}

// How long a clip may take to start before another one gets its place. Each skip in a row waits longer,
// so a slow connection still ends up with a picture.
// Two slow ones in a row and it isn't the clips (an advert before the video, a busy line): then it stays with
// the next one long enough for that to pass, instead of skipping until nothing is left.
const PATIENCE = [4000, 7000, 30000];
const failedNow = new Set(); // didn't start since the page was opened: other clips go first

const CARD = 1000; // the card between programmes stays at least this long, plus the time the next clip needs to start

const MOST_FAILURES = 25; // in a row, before the TV says there is no signal

const BREAK = 3; // adverts in a row, at most
const AWAY = 5 * 60000; // gone this long, the viewer comes back to what is on now
const isAd = v => !!v.cats?.includes('ads');
const usable = v => !state.badVideos.has(v.id);

// The clips of a channel as they are asked for, from what is on now.
function feedOf(ch, live, added, turned) {
  const c = lineup()[state.country];
  // only what this country has: the rest makes no difference to it
  const off = c.cats.map(x => x.id).filter(id => state.offCategories.has(id)).join();
  const nolang = languagesOf(c).filter(l => state.offLanguages.has(l)).join();
  const query = { d: state.era, c: c.code, n: ch.id, ...(off && { off }), ...(nolang && { nolang }) };
  // adverts come round again, so they say nothing about how much there is left to see, unless they are all there is
  const onlyAds = c.cats.every(x => x.id === 'ads' || state.offCategories.has(x.id));
  return createFeed(query, { live, added, turned, isNew: v => (onlyAds || !isAd(v)) && !seen.has(v.id) && usable(v) && !failedNow.has(v.id) });
}

let lastTuned = 0;
// What was on when the viewer left a channel. Flipping back within a quarter of an hour finds it again, as far on as it
// would be by then, also when it is a film that began long before.
const BACK = 15 * 60000;
const leftOn = new Map(); // channel -> { on, at, pos, secs, guests, episode }
const FADE = 5; // seconds a clip's picture takes to fade out
let faded = false;
function fade(level) {
  faded = level < 1;
  $('ytRetro').style.opacity = faded ? level : '';
}

async function playRetro(ch, token) {
  // flipping through the channels: only ask for the one it stops at
  const flipping = Date.now() - lastTuned < 350;
  lastTuned = Date.now();
  if (flipping) await new Promise(r => setTimeout(r, 200));
  if (token !== tuneToken) throw new Error('stale');

  let videos = [];
  let i = 0;
  const era = state.era;
  let leftover = null; // the clip of an earlier list that is still on: it doesn't come round again
  const guests = new Set(); // the clips of an episode that is on now
  // what is on screen, with the rest of its episode, and then other clips
  const turnTo = clips => {
    const rest = guests.has(videos[i]) ? videos.slice(i).filter(v => guests.has(v)) : [videos[i]];
    if (!guests.has(videos[i])) leftover = videos[i];
    videos = [...rest, ...clips.filter(v => usable(v) && !rest.some(r => r.id === v.id))];
    i = 0;
  };
  // get the next part of the day in while the last clip of this one is still on; not everybody at the same second
  const watchClock = f => f.until && setTimeout(async () => {
    if (token !== tuneToken || feed !== f) return;
    await f.stock();
    watchClock(f);
  }, Math.max(5000, f.until - f.now() + Math.random() * 20000));
  let feed = feedOf(ch, () => token === tuneToken, clips => videos.push(...clips.filter(usable)), turnTo);
  const retry = () => { nosignalTimer = setTimeout(() => token === tuneToken && state.on && tune(), 30000); }; // it may pass
  const [player] = await Promise.all([ensureRetroPlayer(), feed.open()]).catch(e => { if (token === tuneToken) retry(); throw e; });
  if (token !== tuneToken) throw new Error('stale');

  const first = feed.clips[0];
  videos = feed.clips.filter(usable);
  // every clip failed before: give them another chance rather than a channel that is dead for good
  if (!videos.length) { for (const v of feed.clips) state.badVideos.delete(v.id); videos = [...feed.clips]; }
  if (!videos.length) throw new Error('no playable videos');
  const quick = videos.filter(v => !failedNow.has(v.id));
  if (quick.length) videos = quick;
  // a channel of nothing but series keeps its order, so it repeats
  // It opens with a programme: whoever flips through the channels, or has seen a lot, would get one advert after another.
  i = feed.inOrder ? 0 : seen.pick(videos, 0, { back: true, skip: isAd });
  // as far into the other clip as the clock was into this one
  let offset = videos[i] === first ? feed.offset : Math.floor(feed.offset * airtime(videos[i]) / airtime(first));
  // An episode that is on now goes in front of the mix, and leaves the list again once it has been shown.
  let shownEpisode = null; // so that a late or broken episode isn't started over in the same turn
  const invite = () => {
    const e = feed.episodeNow();
    if (!e || e.id === shownEpisode || !e.videos.every(usable)) return null;
    shownEpisode = e.id;
    return e;
  };
  const place = tuned, left = leftOn.get(place);
  leftOn.delete(place);
  const gone = left && Date.now() - left.at, wanted = v => usable(v) && choiceOf(lineup()[state.country]).wants(v);
  const resumed = left && gone < BACK && wanted(left.on) && left.pos + gone / 1000 < left.secs - 15;
  const episode = !resumed && invite();
  if (resumed) {
    videos = [left.on, ...left.guests, ...videos.slice(i).filter(v => v.id !== left.on.id), ...videos.slice(0, i).filter(v => v.id !== left.on.id)];
    i = 0;
    offset = Math.floor(left.pos + gone / 1000) - (left.on.start || 0);
    shownEpisode = left.episode;
    if (left.episode) for (const v of [left.on, ...left.guests]) guests.add(v); else leftover = left.on;
  } else if (episode) {
    const rest = episode.videos.slice(episode.i);
    rest.forEach(v => guests.add(v));
    videos = [...videos.slice(0, i), ...rest, ...videos.slice(i)];
    offset = episode.offset;
  }

  return new Promise((resolve, reject) => {
    let started = false;
    let failures = 0;
    let shown = false;  // the current clip's picture is up
    let loads = 0;      // tells a late event of the previous clip from the current one's
    const marked = [];  // clips given up on since something last played
    const s = session = { watchdog: 0 };
    let aired = 0;      // seconds of programmes since the last adverts
    let adverts = 0;    // in a row
    let year = null;    // of the last programme, when it is known
    let slowRow = 0;    // clips skipped in a row for being slow
    let waits = 0;      // rounds the current clip was given
    let watch = 0;      // tells whether the wait a check belongs to is still on
    const disarm = () => { clearTimeout(s.watchdog); watch++; };
    // The clip isn't playing after a while: skip it if the connection is fine, else give it more time.
    const arm = (ms = PATIENCE[Math.min(slowRow, PATIENCE.length - 1)]) => {
      disarm();
      const mine = watch;
      s.watchdog = setTimeout(async () => {
        if (session !== s) return;
        if (document.hidden) return arm(ms);
        // nothing even began to load: perhaps the browser refuses sound without saying so
        if (!shown && !silent() && stalled(player)) {
          playMuted(() => { player.mute(); player.playVideo(); });
          return arm(1500);
        }
        const fine = await internetFine(videos[i].id);
        if (session !== s || mine !== watch) return; // it started, or moved on, while checking
        waits++;
        if (waits < 5 && (!fine || videos.length === 1)) {
          if (!fine && waits === 1) say('الإنترنت بطيء أو مقطوع، ننتظر الصورة');
          return arm(ms);
        }
        slowRow++;
        next(true);
      }, ms);
    };
    const load = (startSeconds, hiss) => {
      // keep YouTube's own screens (loading, errors, end cards) out of sight: snow until the picture runs
      $('ytRetro').hidden = true;
      staticOn(hiss);
      shown = false;
      waits = 0;
      loads++;
      nowPlaying = videos[i];
      fade(1);
      player.setVolume(Math.round(state.volume * 100));
      silent() ? player.mute() : player.unMute();
      player.loadVideoById({ videoId: videos[i].id, startSeconds });
      arm();
    };
    // Moves on to the next clip; true when it is the next part of the same episode.
    const advance = failed => {
      feed.stock();
      const wasAd = isAd(videos[i]);
      if (wasAd) { aired = 0; adverts++; } else { adverts = 0; year = programmeYear(videos[i], era) ?? year; if (!failed) aired += airtime(videos[i]); }
      if (guests.delete(videos[i]) || (videos[i] === leftover && videos.length > 1)) videos.splice(i, 1); else i++;
      leftover = null;
      i %= videos.length; // the end of the playlist loops back to the start
      if (guests.has(videos[i])) return true;
      const e = invite();
      if (e) {
        // it began while something else was finishing: show it from its beginning
        e.videos.forEach(v => guests.add(v));
        videos.splice(i, 0, ...e.videos);
        return false;
      }
      // an episode is due soon: prefer clips that end by then
      const left = feed.left();
      // Adverts come where the schedule has them, after enough of the programmes were shown. When programmes were passed
      // over, because they were watched before or don't play, the adverts after them are too. Nor are there any from
      // other years than the programme, such as after an episode.
      const noAds = !isAd(videos[i]) || !together(yearOf(videos[i]), year) || (wasAd ? adverts >= BREAK : aired < BETWEEN);
      if (!feed.inOrder) i = seen.pick(videos, i, { skip: v => failedNow.has(v.id) || (isAd(v) && (noAds || !together(yearOf(v), year))), fits: v => (v.secs || 0) - (v.start || 0) <= left + 300 });
      return false;
    };
    const watched = () => { if (!guests.has(videos[i]) && !isAd(videos[i])) seen.add(videos[i].id); };
    const next = async (failed, code) => {
      if (session !== s) return;
      const before = videos[i];
      if (failed) {
        console.warn(`[Zaman TV] skipping ${videos[i].id}${code ? ` (YouTube error ${code})` : ' (stuck)'}`);
        // only remember videos that are gone or not embeddable, not passing network trouble
        if ([100, 101, 150].includes(code)) { state.badVideos.add(videos[i].id); marked.push(videos[i].id); }
        failedNow.add(videos[i].id);
        failures++;
        const dry = () => videos.every(v => failedNow.has(v.id));
        if (failures < MOST_FAILURES && !guests.size && dry()) {
          if (!feed.all) {
            disarm();
            const load = loads;
            await feed.stock();
            if (session !== s || load !== loads) return;
          }
          // a short channel ran dry: carry on with what the other channels have
          if (dry()) videos.push(...feed.more.filter(v => usable(v) && !failedNow.has(v.id)));
        }
        if (failures >= MOST_FAILURES || videos.every(v => failedNow.has(v.id))) {
          disarm();
          // so many in a row is trouble with YouTube, not with the clips: don't hold it against them
          for (const id of marked) state.badVideos.delete(id);
          failedNow.clear();
          retry();
          noise.stop();
          $('between').hidden = true;
          if (!started) reject(new Error('videos unavailable')); else $('nosignal').hidden = false;
          return;
        }
      }
      if (feed.over() || (!guests.size && feed.dry())) {
        // another part of the day has begun, or only watched clips are in hand: wait for others, but not for long
        disarm();
        $('ytRetro').hidden = true;
        shown = false;
        if (!failed) { $('between').hidden = false; staticOn(false); }
        const load = loads;
        await Promise.race([feed.stock(), new Promise(r => setTimeout(r, 6000))]);
        if (session !== s || load !== loads) return;
      }
      const sameEpisode = advance(failed);
      if (failed || sameEpisode || (isAd(before) && isAd(videos[i]))) return load(videos[i].start || 0, !failed); // adverts follow one another
      // a programme is over: the station's card, long enough to be read, while the next one gets ready
      $('ytRetro').hidden = true;
      shown = false;
      $('between').hidden = false;
      staticOn(false);
      setTimeout(() => session === s && load(videos[i].start || 0, false), CARD);
    };
    s.onState = st => {
      if (session !== s) return;
      if (st === YT.PlayerState.PLAYING) {
        disarm();
        failures = 0;
        slowRow = 0;
        marked.length = 0;
        failedNow.delete(videos[i].id);
        if (shown) return; // back after a pause or a slow moment: nothing to announce
        const load = loads;
        // keep the snow up a moment longer while the first frames settle
        setTimeout(() => {
          if (session !== s || load !== loads || retroPlayer.getPlayerState?.() !== YT.PlayerState.PLAYING) return;
          $('ytRetro').hidden = false;
          shown = true;
          setTimeout(() => {
            if (session !== s || load !== loads) return;
            watched();
            feed.stock(); // the viewer is staying: have the next clips ready
          }, WATCHED);
          if (!started) { started = true; resolve(); } else { staticOff(); showOSD(); }
          tryUnmute();
        }, 450);
      } else if (st === YT.PlayerState.ENDED) {
        watched();
        next(false);
      } else if (st === YT.PlayerState.BUFFERING && shown) {
        arm(8000); // the picture froze: move on if it doesn't come back
      } else if (st === YT.PlayerState.PAUSED && shown) {
        // a TV has no pause: a call, headphones or the lock screen stopped it, so carry on
        disarm();
        if (Date.now() - unmutedAt < 2000) { // the browser does refuse sound
          soundRefused = true;
          playMuted(() => { player.mute(); player.playVideo(); });
        } else setTimeout(() => session === s && resume(), 400);
      }
    };
    s.over = () => feed.over();
    // the channel is being left: remember what is on
    s.leave = () => {
      const v = videos[i], secs = shown && !isAd(v) && player.getDuration?.();
      if (!secs) return;
      const own = guests.has(v);
      leftOn.set(place, { on: v, at: Date.now(), pos: player.getCurrentTime(), secs, guests: own ? videos.slice(i + 1).filter(x => guests.has(x)) : [], episode: own ? shownEpisode : null });
    };
    s.onError = code => next(true, code);
    // The picture fades out in the last seconds, not the sound, and with it the links to other videos that uploaders lay over the
    // end. It moves on just before the end, or the player would put up links of its own.
    const clock = setInterval(() => {
      if (session !== s) return clearInterval(clock);
      if (!shown || isAd(videos[i]) || player.getPlayerState() !== YT.PlayerState.PLAYING) return;
      const secs = player.getDuration?.();
      const left = secs >= FADE * 6 ? secs - player.getCurrentTime() : Infinity;
      if (left < 0.6) {
        watched();
        player.stopVideo();
        return next(false);
      }
      const level = Math.min(1, (left - 0.6) / (FADE - 0.6));
      if (level < 1 || faded) fade(level);
    }, 200);
    // the ticks changed but the clip on screen is still wanted: let it finish, then carry on with the new mix
    s.replace = async () => {
      const c = lineup()[state.country], choice = choiceOf(c);
      const wanted = () => session === s && token === tuneToken && choiceOf(c) === choice;
      const other = feedOf(lineup()[state.country].channels[state.channel], wanted, clips => { if (feed === other) videos.push(...clips.filter(usable)); }, clips => { if (feed === other) turnTo(clips); });
      try { await other.open(); } catch { if (wanted()) tune(); return; }
      if (!wanted()) return;
      // it ended meanwhile, and something the viewer no longer wants came after it
      if (!choice.wants(videos[i])) return tune();
      feed = other;
      turnTo(feed.clips);
      watchClock(feed);
    };
    load(offset + (videos[i].start || 0));
    watchClock(feed);
    s.onBlocked = () => {
      if (session !== s || silent()) return;
      soundRefused = true;
      playMuted(() => { player.mute(); player.playVideo(); });
      arm();
    };
  });
}

// Picks the picture up again after the phone or the browser paused it.
function resume() {
  if (!state.on || document.hidden) return;
  if (session && retroPlayer?.getPlayerState?.() === YT.PlayerState.PAUSED) retroPlayer.playVideo();
  if (yt?.getPlayerState?.() === YT.PlayerState.PAUSED) yt.playVideo();
  if (video.currentSrc && video.paused && video.readyState > 0) video.play().catch(() => {});
}
// A phone stops the page while it is out of sight, with the clip where it was. After a while away, in another part of
// the day, the TV shows what is on now instead of finishing the morning in the afternoon.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  const away = hiddenAt && Date.now() - hiddenAt;
  hiddenAt = 0;
  // a live channel that the phone stopped would go on from where it was, hours behind
  const stoppedLive = state.mode === 'live' && (yt ? yt.getPlayerState?.() === YT.PlayerState.PAUSED : video.paused);
  if (!state.on || !(away > AWAY) || !(session ? session.over?.() : stoppedLive)) return resume();
  tune(true);
});
// back online while showing "no signal": try again
window.addEventListener('online', () => { if (state.on && !$('nosignal').hidden) tune(); });

// What plays the live channels is large and old TV doesn't need it: it comes when they are asked for.
let hlsScript;
const needHls = () => (hlsScript ||= new Promise(done => {
  document.head.append(Object.assign(document.createElement('script'), { src: 'vendor/hls.min.js', onload: done, onerror: () => { hlsScript = null; done(); } }));
}));

// Resolves when the stream starts playing, rejects if it fails or stalls.
async function playStream(url, token) {
  if (!window.Hls) await needHls();
  if (token !== tuneToken) throw new Error('stale');
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('timeout')), 8000);
    let playing = false;
    const done = fn => arg => { clearTimeout(timeout); video.onplaying = null; video.onerror = null; fn(arg); };
    const ok = done(resolve), fail = done(reject);
    video.onplaying = () => { if (token === tuneToken) { playing = true; ok(); } };
    video.onerror = () => token === tuneToken && fail(new Error('media error'));

    if (window.Hls && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, lowLatencyMode: false, manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 1 });
      hls.on(Hls.Events.ERROR, (_, data) => { 
        if (!data.fatal || token !== tuneToken) return;
        if (!playing) return fail(new Error(data.details));
        state.bad.add(url); // it died while on air: try the channel's other streams
        tune();
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url; // Safari plays HLS natively
    } else {
      fail(new Error('HLS not supported'));
      return;
    }
    video.volume = state.volume;
    video.muted = silent();
    video.play().catch(e => {
      if (e.name !== 'NotAllowedError' || token !== tuneToken) return;
      // autoplay with sound refused: retry muted so the picture still comes up
      playMuted(() => { video.muted = true; video.play().catch(() => {}); });
    });
  });
}

// The address follows the channel, so it can be shared. 
function setAddress() {
  const c = lineup()[state.country];
  const where = `${state.mode === 'live' ? 'live' : state.era}/${c.code}/${state.channel + 1}`;
  history.replaceState(null, '', `#${where}`);
}

// What is on air, to tell whether a change of ticks touches it.
let tuned = '';
const tuneKey = () => {
  const c = lineup()[state.country], ch = c.channels[state.channel];
  return [state.mode, state.mode === 'retro' && state.era, c.code, ch.id].join();
};

// fresh: what is on now, not what was on when the viewer left.
async function tune(fresh = false) {
  if (!lineup()) return;
  if (!state.on) { renderProgram(); setAddress(); persist(); return; } // the dials turn with the set off too
  const token = ++tuneToken;
  tuned = tuneKey();
  const c = lineup()[state.country];
  const ch = c.channels[state.channel];
  clearTimeout(nosignalTimer);
  $('nosignal').hidden = true;
  stopPlayback();
  if (fresh) leftOn.clear();
  $('between').hidden = true;
  staticOn();
  showOSD(true);
  persist();
  setAddress();
  renderProgram();

  if (ch.zaman) {
    try {
      await playRetro(ch, token);
      if (token !== tuneToken) return;
      staticOff();
      showOSD();
      persist();
    } catch (e) {
      if (token !== tuneToken) return;
      console.warn(`[Zaman TV] ${ch.name}: ${e.message}`);
      $('nosignal').hidden = false;
      noise.stop();
      showOSD(true);
    }
    return;
  }

  // try streams that haven't failed in this browser first
  const streams = [...ch.streams].sort((a, b) => state.bad.has(a.url) - state.bad.has(b.url));
  const minStatic = new Promise(r => setTimeout(r, 450)); // a moment of snow, for the feel
  for (const s of streams) {
    try {
      if (s.type === 'youtube') {
        await playYouTube(s, token, false);
      } else {
        await playStream(s.url, token);
      }
      if (token !== tuneToken) return;
      if (s.url) state.bad.delete(s.url);
      await minStatic;
      if (token !== tuneToken) return;
      staticOff();
      showOSD();
      persist();
      return;
    } catch (e) {
      if (token !== tuneToken) return;
      console.warn(`[Zaman TV] ${ch.name}: ${s.url || 'YouTube ' + s.videoId} failed (${e.message})`);
      if (s.url) state.bad.add(s.url);
      stopPlayback();
    }
  }
  // nothing worked: show "no signal" over the snow
  persist();
  renderProgram();
  $('nosignal').hidden = false;
  noise.stop();
  showOSD(true);
}

// ---------- controls ----------
// The TV set itself (tv.js) shows the state on its dials, preset buttons and display, and calls back
// when one of them is used.
const set = createSet({
  setChannel: i => setChannel(i),
  setVolume: v => setVolume(v),
  press: () => sounds.press(),
});
function syncSet() {
  room.show(here().code);
  set.update({
    channels: lineup()?.[state.country]?.channels || [], channel: state.channel,
    on: state.on, volume: state.volume, silent: silent(),
  });
}

function changeChannel(delta) {
  if (!lineup()) return;
  const n = lineup()[state.country].channels.length;
  sounds.press();
  setChannel((state.channel + delta + n) % n);
}

function setChannel(i) {
  state.channel = i;
  syncSet();
  tune();
}

function changeCountry(delta) {
  if (!lineup()) return;
  const n = lineup().length;
  setCountry((state.country + delta + n) % n);
}

function setCountry(i) {
  state.country = i;
  state.picked = lineup()[i].code;
  state.channel = Math.min(state.channel, lineup()[i].channels.length - 1);
  $('countrySelect').value = String(i);
  renderTicks();
  syncSet();
  tune();
}

// How long the tube takes to warm up, and how long the white dot stays when it goes out (style.css has the same).
const WARM = { 70: 2000, 80: 900, 90: 500, '00': 400 };
const DOT = { 70: 1500, 80: 1000, 90: 650, '00': 500 };
const COLLAPSE = 450;
let powerTimers = [];
const later = (fn, ms) => powerTimers.push(setTimeout(fn, ms));
let poweredAt = 0;
let bootFailed = false;
function powerOn() {
  if (bootFailed) return location.reload();
  powerTimers.forEach(clearTimeout); // switched back on while still fading out
  powerTimers = [];
  poweredAt = Date.now();
  noise.init();
  noise.ac?.resume();
  sounds.on();
  reception.on();
  state.on = true;
  screen.classList.remove('turning-off');
  screen.classList.add('on', 'turning-on');
  later(() => screen.classList.remove('turning-on'), WARM[state.era]);
  $('led').classList.add('on');
  syncSet();
  if (lineup()) tune(); else staticOn(); // still loading: boot() tunes in when the list is here
}

function powerOff() {
  state.on = false;
  sounds.off();
  reception.off();
  syncSet();
  tuneToken++;
  powerTimers.forEach(clearTimeout);
  powerTimers = [];
  // the sound goes at once, the picture shrinks to a dot, and the dot fades
  video.muted = true;
  for (const p of [yt, retroPlayer]) p?.mute?.();
  noise.stop();
  room.light('off');
  clearTimeout(osdTimer);
  soundHint.hidden = true;
  soundRefused = false;
  state.autoMuted = false; // the next switch-on is a tap, so sound may be allowed again
  screen.classList.remove('turning-on');
  screen.classList.add('turning-off');
  later(() => {
    stopPlayback();
    staticOff();
    osd.classList.remove('show');
    $('nosignal').hidden = true;
  }, COLLAPSE);
  later(() => {
    screen.classList.remove('on', 'turning-off');
    $('led').classList.remove('on');
  }, DOT[state.era]);
}

function setEra(era) {
  const place = here();
  state.era = era;
  document.body.className = `era-${era}`;
  document.querySelectorAll('.eras button').forEach(b => b.classList.toggle('active', b.dataset.era === era));
  room.show(place.code);
  if (state.mode === 'retro') relineup(place);
  persist();
}

function setMode(mode) {
  const place = here();
  state.mode = mode;
  if (mode === 'live') needHls();
  document.querySelectorAll('.modes button').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  relineup(place);
  persist();
}

// After the decade, mode or ticks change: rebuild the country list, stay on the same country and channel if they exist.
function relineup({ code, id } = {}) {
  const countries = lineup();
  if (!countries?.length) {
    // nothing for this decade yet: an empty dial and snow
    tuned = '';
    tuneToken++;
    stopPlayback();
    $('countrySelect').replaceChildren();
    syncSet();
    if (state.on) { staticOn(); $('nosignal').hidden = false; }
    return;
  }
  const ci = countries.findIndex(c => c.code === code);
  state.country = Math.max(0, ci);
  state.channel = channelIndex(countries[state.country].channels, id);
  fillCountries();
  renderProgram();
  if (!state.on || tuneKey() !== tuned) return tune();
  if (state.mode !== 'retro') return;
  if (!nowPlaying || !session?.replace) return tune(); // it was still being looked up, for the ticks from before
  // same channel, other ticks: only change the clip when it is one the viewer no longer wants
  if (choiceOf(countries[state.country]).wants(nowPlaying)) session.replace();
  else tune();
}

function fillCountries() {
  $('countrySelect').replaceChildren(...lineup().map((c, i) =>
    Object.assign(document.createElement('option'), { value: String(i), textContent: c.ar })));
  $('countrySelect').value = String(state.country);
  renderTicks();
  syncSet();
}

function applySound() {
  video.volume = state.volume;
  video.muted = silent();
  for (const p of [yt, retroPlayer]) {
    p?.setVolume?.(Math.round(state.volume * 100));
    silent() ? p?.mute?.() : p?.unMute?.();
  }
  if (silent()) noise.stop();
  syncSet();
  set.showVolume();
}

// All the way down is silence, also on iPhones, where a page can mute a video but not turn it down.
function setVolume(v) {
  unmuteAuto();
  state.volume = Math.min(1, Math.max(0, Math.round(v * 20) / 20));
  state.muted = false; // reaching for the volume means you want to hear it
  applySound();
  persist();
}

function toggleMute() {
  if (state.autoMuted) unmuteAuto();
  else if (!state.volume && !state.muted) state.volume = 0.5;
  else state.muted = !state.muted;
  applySound();
}

// ---------- the programme card beside the TV ----------
// Zaman: tick what you want to watch. Live: the list of the country's stations.
function renderProgram() {
  const live = state.mode === 'live';
  $('ticks').hidden = live;
  $('stations').hidden = !live;
  $('flagBtn').hidden = live || !reportUrl;
  // the decades choose old clips; hidden in place, so the TV doesn't jump under the finger
  document.querySelector('.eras').style.visibility = live ? 'hidden' : '';
  if (!live || !lineup()) return $('stations').replaceChildren();
  const ol = $('stations');
  const scroll = ol.scrollTop;
  ol.replaceChildren(...lineup()[state.country].channels.map((ch, i) => {
    const li = document.createElement('li');
    if (i === state.channel) li.className = 'current';
    if (ch.streams.every(s => s.url && state.bad.has(s.url))) li.classList.add('bad');
    const b = document.createElement('button');
    const num = Object.assign(document.createElement('span'), { className: 'num', textContent: i + 1 });
    const name = Object.assign(document.createElement('b'), { textContent: ch.nameAr || ch.name });
    b.append(num, name);
    b.onclick = () => { if (state.on) setChannel(i); else { state.channel = i; powerOn(); } };
    li.append(b);
    return li;
  }));
  ol.scrollTop = scroll;
  const now = ol.querySelector('.current');
  if (now && (now.offsetTop < ol.scrollTop || now.offsetTop + now.offsetHeight > ol.scrollTop + ol.clientHeight)) ol.scrollTop = now.offsetTop - ol.clientHeight / 2;
}

// Every category there is, in one fixed order, whatever the country on the dial has.
let allCats = null;
function everyCategory() {
  if (!allCats) {
    const lists = Object.values(state.retro).flat().map(c => c.cats).sort((a, b) => b.length - a.length);
    allCats = [...new Map(lists.flat().map(x => [x.id, { id: x.id, name: x.name }])).values()];
  }
  return allCats;
}
const GROUPS = [
  { off: 'offCategories', box: 'setCategories', all: 'allCategories', items: c => everyCategory().map(x => ({ ...x, empty: !c.cats.some(y => y.id === x.id) })) },
  { off: 'offLanguages', box: 'setLanguages', all: 'allLanguages', items: c => languagesOf(c).map(id => ({ id, name: LANGUAGES[id] })) },
];
function renderTicks() {
  const c = state.mode === 'retro' && lineup()?.[state.country];
  if (!c) return;
  for (const g of GROUPS) {
    const items = g.items(c);
    $(g.box).replaceChildren(...items.map(({ id, name, empty }) => {
      const input = Object.assign(document.createElement('input'), { type: 'checkbox', value: id, checked: !empty && !state[g.off].has(id), disabled: !!empty });
      input.onchange = () => { input.checked ? state[g.off].delete(id) : state[g.off].add(id); ticksChanged(); };
      const label = document.createElement('label');
      label.append(input, Object.assign(document.createElement('span'), { textContent: name }));
      return label;
    }));
    $(g.box).closest('section').hidden = items.length < 2;
  }
  $('noClips').hidden = !everyCategory().some(x => !c.cats.some(y => y.id === x.id));
  $('noClips').textContent = `الفئات الباهتة: لا مقاطع لها بعد (${c.ar}، ${eraLabel()}).`;
  labelTicks();
}
function labelTicks() {
  for (const g of GROUPS) {
    const boxes = [...$(g.box).querySelectorAll('input:enabled')];
    $(g.all).textContent = boxes.every(i => i.checked) ? 'إلغاء الكل' : 'اختيار الكل';
    $(g.box).classList.toggle('none', !boxes.some(i => i.checked));
  }
}
function ticksChanged() {
  choices.clear();
  labelTicks();
  relineup(here());
  persist();
}

// ---------- wiring ----------
$('powerBig').onclick = powerOn;
$('power').onclick = () => (state.on ? powerOff() : powerOn());
$('chUp').onclick = () => changeChannel(1);
$('chDown').onclick = () => changeChannel(-1);
$('countrySelect').onchange = e => { setCountry(Number(e.target.value)); if (byPointer) e.target.blur(); };
$('volUp').onclick = () => { sounds.press(); setVolume(state.volume + 0.1); };
$('volDown').onclick = () => { sounds.press(); setVolume(state.volume - 0.1); };
$('muteBtn').onclick = () => { sounds.press(); toggleMute(); };
$('volume').oninput = e => setVolume(Number(e.target.value));
// after a mouse or a finger, give the keyboard back to the TV
let byPointer = false;
addEventListener('pointerdown', () => (byPointer = true), true);
addEventListener('keydown', () => (byPointer = false), true);
$('volume').addEventListener('pointerup', e => e.target.blur());
// after the controls' own handlers, so a mute button sees the state the viewer saw
document.addEventListener('click', () => { soundRefused = false; unmuteAuto(); });
for (const g of GROUPS) {
  // ticks everything, or clears it when everything is ticked (to then pick just one or two)
  $(g.all).onclick = () => {
    const boxes = [...$(g.box).querySelectorAll('input:enabled')];
    const clear = boxes.every(i => i.checked);
    for (const i of boxes) { i.checked = !clear; clear ? state[g.off].add(i.value) : state[g.off].delete(i.value); }
    ticksChanged();
  };
}

// The report form, for the clip on screen. window.REPORT_URL is for trying it out against a test address.
const reportUrl = window.REPORT_URL || REPORT_URL;
$('flagBtn').onclick = () => {
  const v = state.mode === 'retro' ? nowPlaying : null;
  if (!v) return say(state.on ? 'انتظر حتى يبدأ المقطع ثم أبلغ عنه' : 'شغّل التلفزيون أولًا، ثم أبلغ عن المقطع الظاهر');
  openReport({
    clip: v.id,
    where: `${lineup()?.[state.country]?.code || ''} ${state.era} ${categoryNow()?.id || ''}`,
    title: v.title || '',
    uploader: (v.channel || '').replace(/\s+/g, ' ').trim(),
  }, say, reportUrl);
};
// Full screen. iPhones only allow it for videos of their own, so there the screen fills the page instead.
const isFull = () => !!document.fullscreenElement || screen.classList.contains('fill');
function fill(on) {
  screen.classList.toggle('fill', on);
  document.documentElement.classList.toggle('filled', on);
}
function toggleFull() {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (screen.classList.contains('fill')) fill(false);
  else if (screen.requestFullscreen) screen.requestFullscreen().catch(() => fill(true));
  else fill(true);
}
const fullClose = Object.assign(document.createElement('button'), { className: 'full-close', textContent: '✕', onclick: toggleFull });
fullClose.setAttribute('aria-label', 'إغلاق ملء الشاشة');
screen.append(fullClose);
$('fsBtn').onclick = toggleFull;
// the buttons are out of reach in full screen: swipe up or down to change channel
let touchY = null;
screen.addEventListener('touchstart', e => (touchY = isFull() && e.touches.length === 1 ? e.touches[0].clientY : null), { passive: true });
screen.addEventListener('touchend', e => {
  if (touchY === null || !state.on) return;
  const dy = e.changedTouches[0].clientY - touchY;
  touchY = null;
  if (Math.abs(dy) > 60) changeChannel(dy < 0 ? 1 : -1);
});
document.querySelectorAll('.eras button').forEach(b => (b.onclick = () => setEra(b.dataset.era)));
$('darkBtn').onclick = toggleDark;
document.querySelectorAll('.modes button').forEach(b => (b.onclick = () => setMode(b.dataset.mode)));
screen.addEventListener('dblclick', e => {
  // two quick taps on the power button are not a request for full screen
  if (state.on && !reception.justFixed() && Date.now() - poweredAt > 700 && !e.target.closest('button')) toggleFull();
});

// wheel over the screen flips channels, like a remote
let wheelLock = 0;
let lastWheel = 0;
screen.addEventListener('wheel', e => {
  if (!state.on || e.ctrlKey || !e.deltaY) return;
  e.preventDefault();
  // one swipe on a touchpad keeps sending events for a second: that is one channel, not three
  const now = Date.now(), sameSwipe = now - lastWheel < 150;
  lastWheel = now;
  if (now - wheelLock < (sameSwipe ? 1200 : 400)) return;
  wheelLock = now;
  changeChannel(e.deltaY > 0 ? 1 : -1);
}, { passive: false });

document.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return; // typing in the report form
  if (e.key === 'Escape') { fill(false); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return; // the browser's own shortcuts: find, print...
  if (e.target.matches('input:not([type=checkbox]), select, textarea')) return;
  // a button reached with Tab keeps Space for itself
  if (e.key === ' ' && e.target.matches('button:focus-visible, a:focus-visible, input')) return;
  // on an Arabic keyboard the same keys give Arabic letters: go by the key's place
  const k = /^Key/.test(e.code) && !/^[a-z]$/i.test(e.key) ? e.code[3].toLowerCase() : e.key.toLowerCase();
  if (e.repeat && !k.startsWith('arrow') && !k.startsWith('page')) return;
  if (state.autoMuted) { unmuteAuto(); if (k === 'm') return; }
  if (k === 'arrowup' || k === 'pageup') { e.preventDefault(); state.on ? changeChannel(1) : powerOn(); }
  else if (k === 'arrowdown' || k === 'pagedown') { e.preventDefault(); state.on ? changeChannel(-1) : powerOn(); }
  else if (k === 'arrowleft') { e.preventDefault(); changeCountry(1); }   // RTL: left moves forward
  else if (k === 'arrowright') { e.preventDefault(); changeCountry(-1); }
  else if (k === 'm') toggleMute();
  else if (k === 'f') toggleFull();
  else if (k === 'n') toggleDark();
  else if (k === 'p' || k === ' ') { e.preventDefault(); state.on ? powerOff() : powerOn(); }
});

// ---------- boot ----------
function readGuide({ decades }) {
  for (const c of Object.values(decades).flat()) Object.defineProperty(c, 'channels', { get: () => channelsOf(c) });
  return decades;
}

// The channel an address points at (#80/MA/3 or #live/MA/3), when there is one.
function readAddress() {
  let parts;
  try { parts = decodeURIComponent(location.hash.slice(1)).split('/'); } catch { return {}; }
  if (parts[0] === 'live' && state.live) state.mode = 'live';
  else if (ERAS.includes(parts[0]) && state.retro?.[parts[0]]?.length) { state.mode = 'retro'; state.era = parts[0]; }
  else return {};
  return { code: parts[1], channel: parts[2] };
}
const findChannel = (channels, want) => Math.max(0, channels.findIndex((_, i) => String(i + 1) === want));
function markButtons() {
  document.body.className = `era-${state.era}`;
  document.querySelectorAll('.eras button').forEach(b => b.classList.toggle('active', b.dataset.era === state.era));
  document.querySelectorAll('.modes button').forEach(b => b.classList.toggle('active', b.dataset.mode === state.mode));
}
// a Zaman TV link opened, or the address edited, while the page is already open
addEventListener('hashchange', () => {
  const before = here();
  const { code = before.code, channel } = readAddress();
  if (!lineup()) return;
  markButtons();
  const c = lineup().find(x => x.code === code);
  relineup({ code, id: channel === undefined ? before.id : c && c.channels[findChannel(c.channels, channel)].id });
});

async function boot() {
  const getJSON = url => fetch(url, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const [live, retro] = await Promise.all([getJSON('data/channels.json'), getJSON('data/guide.json')]);
  state.live = live;
  state.retro = retro ? readGuide(retro) : null;
  if (!state.retro) state.mode = 'live';

  // restore: the address wins over the last session
  const { code: hc, channel: hn } = readAddress();
  // a decade with nothing in it yet: start on one that has something
  if (state.mode === 'retro' && !state.retro[state.era]?.length) {
    state.era = ERAS.find(d => state.retro[d]?.length) || state.era;
  }
  if (!lineup()) {
    $('offscreen').querySelector('p').textContent = 'تعذّر تحميل قائمة القنوات. اضغط للمحاولة من جديد';
    bootFailed = true;
    if (state.on) powerOff();
    return;
  }
  markButtons();

  const countries = lineup();
  // the address, then the viewer's own choice, then the country that fits where they are
  const ci = [hc, state.picked, firstCountry(), USUAL].map(code => countries.findIndex(c => c.code === code)).find(i => i >= 0) ?? -1;
  if (ci >= 0) {
    state.country = ci;
    const chans = countries[ci].channels;
    state.channel = hc ? findChannel(chans, hn) : channelIndex(chans, saved.channel);
  }
  fillCountries();
  renderProgram();
  if (state.on) tune(); // switched on while the list was loading
  // get YouTube ready before the first channel is tuned
  if (state.retro) room.isOpen.then(() => ensureRetroPlayer()).catch(() => {});
}

createFold(room.isOpen);
room.open(boot());
