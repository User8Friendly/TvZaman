// TvZaman: a retro TV for Arabic television, country by country.
// "Zaman" mode plays old TV from the 70s, 80s and 90s; "live" mode tunes into today's channels.
import { createSet } from './tv.js';

const $ = id => document.getElementById(id);
const video = $('video');
const screen = $('screen');
const canvas = $('static');
const osd = $('osd');

const STORE = 'tvzaman:v1';
// storage can be full, blocked (private windows) or hold something broken: the TV works without it
const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();
const state = {
  live: null,   // data/channels.json
  retro: null,  // data/retro.json, normalised to { 70: [countries], 80: [...], 90: [...] }
  mode: saved.mode === 'live' ? 'live' : 'retro',
  offCountries: new Set(saved.offCountries || []),
  offCategories: new Set(saved.offCategories || []),
  offLanguages: new Set(saved.offLanguages || []), // clip languages switched off: ar, fr, en
  badVideos: new Set(saved.v === 2 ? saved.badVideos || [] : []),
  country: 0,
  channel: 0,
  on: false,
  era: saved.era || '70',
  volume: saved.volume ?? 0.8,
  muted: false,
  autoMuted: false, // the browser refused sound: playing muted until the first tap
  bad: new Set(saved.bad || []), // stream URLs that failed recently in this browser
};

const toArabicDigits = n => String(n).padStart(2, '0');

// The countries (and their channels) the TV can tune to right now.
function fullLineup() {
  if (state.mode === 'live') return state.live?.countries || null;
  return state.retro?.[state.era] || null;
}

// The viewer's ticks in the settings panel: unticked countries and categories are skipped by the knobs.
// Stored as what is switched off, so countries and categories added later show up by default.
// Zaman channels the viewer ticked, holding only clips in the languages they ticked.
function retroChannels(channels, allCategories) {
  const out = allCategories ? channels : channels.filter(ch => !state.offCategories.has(ch.id));
  // no language ticked counts as every language
  if (!state.offLanguages.size || Object.keys(LANGUAGES).every(l => state.offLanguages.has(l))) return out;
  return out
    .map(ch => ({ ...ch, videos: ch.videos.filter(v => [].concat(v.lang || 'ar').some(l => !state.offLanguages.has(l))) }))
    .filter(ch => ch.videos.length);
}

function lineup() {
  const all = fullLineup();
  if (!all) return null;
  // a group with nothing ticked counts as all ticked, without touching the other groups
  const ticked = all.filter(c => !state.offCountries.has(c.code));
  const countries = ticked.length ? ticked : all;
  const allCategories = countries.every(c => c.channels.every(ch => state.offCategories.has(ch.id)));
  const out = countries
    .map(c => (c.channels[0]?.videos ? { ...c, channels: retroChannels(c.channels, allCategories) } : c))
    .filter(c => c.channels.length);
  return out.length ? out : all; // nothing ticked: show everything rather than a dead set
}

function persist() {
  const c = lineup()?.[state.country];
  const data = JSON.stringify({
    v: 2,
    mode: state.mode,
    offCountries: [...state.offCountries],
    offCategories: [...state.offCategories],
    offLanguages: [...state.offLanguages],
    badVideos: [...state.badVideos].slice(-500),
    era: state.era,
    volume: state.volume,
    country: c?.code,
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
function staticOn() {
  screen.classList.add('tuning');
  if (!staticRunning) { staticRunning = true; drawStatic(); }
  noise.start();
}
function staticOff() {
  screen.classList.remove('tuning');
  staticRunning = false;
  noise.stop();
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
  start() {
    if (!this.gain || state.muted) return;
    this.gain.gain.setTargetAtTime(0.12 * state.volume, this.ac.currentTime, 0.02);
  },
  stop() {
    if (!this.gain) return;
    this.gain.gain.setTargetAtTime(0, this.ac.currentTime, 0.05);
  },
};

// ---------- OSD ----------
let osdTimer;
function showOSD(sticky = false) {
  const c = lineup()[state.country];
  const ch = c.channels[state.channel];
  $('osdCh').textContent = `CH ${toArabicDigits(state.channel + 1)}`;
  $('osdName').textContent = ch.nameAr && ch.nameAr.length < 28 ? `${ch.name} · ${ch.nameAr}` : ch.name;
  $('osdCountry').textContent = state.mode === 'retro' ? `${c.ar} · ${eraLabel()}` : `${c.code} · ${c.ar}`;
  $('osdTitle').textContent = state.mode === 'retro' && nowPlaying ? nowPlaying.title : '';
  osd.classList.add('show');
  clearTimeout(osdTimer);
  if (!sticky) osdTimer = setTimeout(() => osd.classList.remove('show'), 4000);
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

const silent = () => state.muted || state.autoMuted;
const soundHint = Object.assign(document.createElement('button'), { id: 'soundHint', className: 'sound-hint', textContent: '🔇 اضغط للصوت', hidden: true });
screen.append(soundHint);
// The browser refused to start with sound: play muted, say so, and turn the sound on at the next tap.
function playMuted(play) {
  if (!state.muted) { state.autoMuted = true; soundHint.hidden = false; syncSet(); }
  play();
}
let unmutedAt = 0;
function unmuteAuto() {
  if (!state.autoMuted) return;
  state.autoMuted = false;
  unmutedAt = Date.now();
  soundHint.hidden = true;
  syncSet();
  if (state.muted) return;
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
          setTimeout(() => { if (!started && token === tuneToken && yt === e.target && stalled(yt)) playMuted(() => { yt.mute(); yt.playVideo(); }); }, 2500);
        },
        onStateChange: e => {
          if (e.data === YT.PlayerState.PLAYING && !started && token === tuneToken) {
            started = true; clearTimeout(timeout); resolve();
          }
        },
        onError: e => { clearTimeout(timeout); reject(new Error(`YouTube error ${e.data}`)); },
      },
    });
  }));
}

// ---------- Zaman mode: old TV from YouTube, broadcast-style ----------
// Each channel is a loop of old clips. Where the loop is "now" depends on the clock, so like a real
// broadcast you join a programme already in progress, and everyone sees the same thing at the same time.
let nowPlaying = null;
const eraLabel = () => ({ 70: 'السبعينات', 80: 'الثمانينات', 90: 'التسعينات' })[state.era];

// A clip's start (v.start) skips an uploader's intro: the loop only counts the part after it.
function scheduleAt(videos, when = Date.now()) {
  const lens = videos.map(v => Math.max(10, (v.secs || 300) - (v.start || 0)));
  const total = lens.reduce((a, b) => a + b, 0);
  let t = Math.floor(when / 1000) % total;
  let i = 0;
  while (t >= lens[i]) { t -= lens[i]; i++; }
  // only the last seconds are left: start the next one instead of flashing an ending
  if (lens[i] > 30 && lens[i] - t < 15) return { i: (i + 1) % videos.length, offset: 0 };
  return { i, offset: Math.max(0, t - 2) };
}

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
        },
      });
    }))]).catch(e => { retroReady = null; throw e; });
  }
  return retroReady;
}

function stopRetro() {
  if (session) { clearTimeout(session.watchdog); session = null; }
  nowPlaying = null;
  $('ytRetro').hidden = true;
  try { retroPlayer?.stopVideo(); } catch {}
}

function playRetro(ch, token) {
  let videos = ch.videos.filter(v => !state.badVideos.has(v.id));
  // every clip failed before: give them another chance rather than a channel that is dead for good
  if (!videos.length) { for (const v of ch.videos) state.badVideos.delete(v.id); videos = ch.videos; }
  if (!videos.length) return Promise.reject(new Error('no playable videos'));
  let { i, offset } = scheduleAt(videos);

  return ensureRetroPlayer().then(player => new Promise((resolve, reject) => {
    if (token !== tuneToken) return reject(new Error('stale'));
    let started = false;
    let failures = 0;
    let shown = false;  // the current clip's picture is up
    let loads = 0;      // tells a late event of the previous clip from the current one's
    const marked = [];  // clips given up on since something last played
    const s = session = { watchdog: 0 };
    const arm = (ms = 9000) => {
      clearTimeout(s.watchdog);
      s.watchdog = setTimeout(() => {
        if (session !== s) return;
        document.hidden ? arm(ms) : next(true); // stuck loading: skip, unless the page is in the background
      }, ms);
    };
    const load = (startSeconds) => {
      // keep YouTube's own screens (loading, errors, end cards) out of sight: snow until the picture runs
      $('ytRetro').hidden = true;
      staticOn();
      shown = false;
      loads++;
      nowPlaying = videos[i];
      player.setVolume(Math.round(state.volume * 100));
      silent() ? player.mute() : player.unMute();
      player.loadVideoById({ videoId: videos[i].id, startSeconds });
      arm();
    };
    const next = (failed, code) => {
      if (session !== s) return;
      if (failed) {
        console.warn(`[TvZaman] skipping ${videos[i].id}${code ? ` (YouTube error ${code})` : ' (stuck)'}`);
        // only remember videos that are gone or not embeddable, not passing network trouble
        if ([100, 101, 150].includes(code)) { state.badVideos.add(videos[i].id); marked.push(videos[i].id); }
        if (++failures >= Math.min(15, videos.length)) {
          clearTimeout(s.watchdog);
          // so many in a row is trouble with YouTube, not with the clips: don't hold it against them
          for (const id of marked) state.badVideos.delete(id);
          noise.stop();
          if (!started) reject(new Error('videos unavailable')); else $('nosignal').hidden = false;
          return;
        }
      }
      i = (i + 1) % videos.length; // the end of the playlist loops back to the start
      load(videos[i].start || 0);
    };
    s.onState = st => {
      if (session !== s) return;
      if (st === YT.PlayerState.PLAYING) {
        clearTimeout(s.watchdog);
        failures = 0;
        marked.length = 0;
        if (shown) return; // back after a pause or a slow moment: nothing to announce
        const load = loads;
        // keep the snow up a moment longer while YouTube's start-of-video title card shows
        setTimeout(() => {
          if (session !== s || load !== loads || retroPlayer.getPlayerState?.() !== YT.PlayerState.PLAYING) return;
          $('ytRetro').hidden = false;
          shown = true;
          if (!started) { started = true; resolve(); } else { staticOff(); showOSD(); }
        }, 1200);
      } else if (st === YT.PlayerState.ENDED) {
        next(false);
      } else if (st === YT.PlayerState.BUFFERING && shown) {
        arm(25000); // the picture froze: move on if it doesn't come back
      } else if (st === YT.PlayerState.PAUSED && shown) {
        // a TV has no pause: a call, headphones or the lock screen stopped it, so carry on
        clearTimeout(s.watchdog);
        if (Date.now() - unmutedAt < 2000) playMuted(() => { player.mute(); player.playVideo(); }); // sound refused again
        else setTimeout(() => session === s && resume(), 400);
      }
    };
    s.onError = code => next(true, code);
    load(offset + (videos[i].start || 0));
    // autoplay with sound refused: start muted so the picture still comes up
    setTimeout(() => {
      if (session === s && !started && stalled(player)) playMuted(() => { player.mute(); player.playVideo(); });
    }, 2500);
  }));
}

// Picks the picture up again after the phone or the browser paused it.
function resume() {
  if (!state.on || document.hidden) return;
  if (session && retroPlayer?.getPlayerState?.() === YT.PlayerState.PAUSED) retroPlayer.playVideo();
  if (yt?.getPlayerState?.() === YT.PlayerState.PAUSED) yt.playVideo();
  if (video.currentSrc && video.paused && video.readyState > 0) video.play().catch(() => {});
}
document.addEventListener('visibilitychange', resume);
// back online while showing "no signal": try again
window.addEventListener('online', () => { if (state.on && !$('nosignal').hidden) tune(); });

// Resolves when the stream starts playing, rejects if it fails or stalls.
function playStream(url, token) {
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

// The address follows the channel, so it can be shared. Zaman channels go by name: numbers change as clips are added.
function setAddress() {
  const c = lineup()[state.country];
  const where = state.mode === 'live' ? `live/${c.code}/${state.channel + 1}` : `${state.era}/${c.code}/${encodeURIComponent(c.channels[state.channel].id)}`;
  history.replaceState(null, '', `#${where}`);
}

// What is on air, to tell whether a change in the settings touches it.
let tuned = '';
const tuneKey = () => {
  const c = lineup()[state.country], ch = c.channels[state.channel];
  return [state.mode, state.mode === 'retro' && state.era, c.code, ch.id, ch.videos?.length].join();
};

async function tune() {
  if (!lineup()) return;
  if (!state.on) { renderGuide(); setAddress(); persist(); return; } // the dials turn with the set off too
  const token = ++tuneToken;
  tuned = tuneKey();
  const c = lineup()[state.country];
  const ch = c.channels[state.channel];
  clearTimeout(nosignalTimer);
  $('nosignal').hidden = true;
  stopPlayback();
  staticOn();
  showOSD(true);
  persist();
  setAddress();
  renderGuide();

  if (ch.videos) {
    try {
      await playRetro(ch, token);
      if (token !== tuneToken) return;
      staticOff();
      showOSD();
      persist();
    } catch (e) {
      if (token !== tuneToken) return;
      console.warn(`[TvZaman] ${ch.name}: ${e.message}`);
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
      console.warn(`[TvZaman] ${ch.name}: ${s.url || 'YouTube ' + s.videoId} failed (${e.message})`);
      if (s.url) state.bad.add(s.url);
      stopPlayback();
    }
  }
  // nothing worked: show "no signal" over the snow
  persist();
  renderGuide();
  $('nosignal').hidden = false;
  noise.stop();
  showOSD(true);
}

// ---------- controls ----------
// The TV set itself (tv.js) shows the state on its dials, preset buttons and display, and calls back
// when one of them is used.
const set = createSet({
  setChannel: i => setChannel(i),
  setCountry: i => setCountry(i),
  toggleGuide: () => toggleGuide(),
  clickSound: () => (state.on && !state.muted ? noise.ac : null),
});
function syncSet() {
  const countries = lineup() || [];
  set.update({
    countries, country: state.country, channel: state.channel,
    on: state.on, volume: state.volume, muted: state.muted || !!state.autoMuted,
  });
}

function changeChannel(delta) {
  if (!lineup()) return;
  const n = lineup()[state.country].channels.length;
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
  const { id } = here();
  state.country = i;
  state.channel = channelIndex(lineup()[i].channels, id); // same kind of channel in the new country
  $('countrySelect').value = String(i);
  syncSet();
  tune();
}

let powerTimer;
let poweredAt = 0;
let bootFailed = false;
function powerOn() {
  if (bootFailed) return location.reload();
  clearTimeout(powerTimer); // switched back on while still fading out
  poweredAt = Date.now();
  noise.init();
  noise.ac?.resume();
  state.on = true;
  screen.classList.remove('turning-off');
  screen.classList.add('on', 'turning-on');
  setTimeout(() => screen.classList.remove('turning-on'), 500);
  $('led').classList.add('on');
  syncSet();
  if (lineup()) tune(); else staticOn(); // still loading: boot() tunes in when the list is here
}

function powerOff() {
  state.on = false;
  syncSet();
  tuneToken++;
  clearTimeout(osdTimer);
  soundHint.hidden = true;
  state.autoMuted = false; // the next switch-on is a tap, so sound may be allowed again
  screen.classList.add('turning-off');
  powerTimer = setTimeout(() => {
    stopPlayback();
    staticOff();
    osd.classList.remove('show');
    $('nosignal').hidden = true;
    screen.classList.remove('on', 'turning-off');
    $('led').classList.remove('on');
  }, 450);
}

function setEra(era) {
  const place = here();
  state.era = era;
  document.body.className = `era-${era}`;
  document.querySelectorAll('.eras button').forEach(b => b.classList.toggle('active', b.dataset.era === era));
  if (state.mode === 'retro') relineup(place);
  persist();
}

function setMode(mode) {
  const place = here();
  state.mode = mode;
  document.querySelectorAll('.modes button').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  relineup(place);
  persist();
}

// After the decade, mode or settings change: rebuild the country dial, stay on the same country and channel if they exist.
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
  renderGuide();
  // a tick in the settings that doesn't touch what is on air shouldn't interrupt it
  if (!state.on || tuneKey() !== tuned) tune();
}

function fillCountries() {
  $('countrySelect').replaceChildren(...lineup().map((c, i) =>
    Object.assign(document.createElement('option'), { value: String(i), textContent: `${c.ar} (${c.channels.length})` })));
  $('countrySelect').value = String(state.country);
  syncSet();
}

function setVolume(v) {
  state.volume = Math.min(1, Math.max(0, Math.round(v * 20) / 20));
  video.volume = state.volume;
  yt?.setVolume?.(Math.round(state.volume * 100));
  retroPlayer?.setVolume?.(Math.round(state.volume * 100));
  if (state.muted) toggleMute(); // reaching for the volume means you want to hear it
  syncSet();
  set.showVolume();
  persist();
}

function toggleMute() {
  if (state.autoMuted) { unmuteAuto(); set.showVolume(); return; }
  state.muted = !state.muted;
  video.muted = state.muted;
  for (const p of [yt, retroPlayer]) if (p?.mute) state.muted ? p.mute() : p.unMute();
  if (state.muted) noise.stop();
  syncSet();
  set.showVolume();
}

function toggleGuide(force) {
  const g = $('guide');
  g.hidden = force === undefined ? !g.hidden : !force;
  if (!g.hidden) $('settings').hidden = true;
  if (!g.hidden) g.querySelector('.current')?.scrollIntoView({ block: 'center' });
}

function renderGuide() {
  if (!lineup()) return;
  const c = lineup()[state.country];
  $('guideTitle').textContent = `قنوات ${c.ar} (${c.channels.length})`;
  const ol = $('guideList');
  ol.replaceChildren(...c.channels.map((ch, i) => {
    const li = document.createElement('li');
    if (i === state.channel) li.className = 'current';
    if (ch.streams?.every(s => s.url && state.bad.has(s.url))) li.classList.add('bad');
    const b = document.createElement('button');
    const num = document.createElement('span');
    num.className = 'num'; num.textContent = toArabicDigits(i + 1);
    let logo;
    if (ch.logo) {
      logo = document.createElement('img');
      logo.src = ch.logo; logo.alt = ''; logo.loading = 'lazy'; logo.referrerPolicy = 'no-referrer';
      logo.onerror = () => logo.replaceWith(Object.assign(document.createElement('span'), { className: 'nologo' }));
    } else {
      logo = Object.assign(document.createElement('span'), { className: 'nologo' });
    }
    const names = document.createElement('span');
    names.className = 'names';
    const name = document.createElement('b'); name.textContent = ch.name;
    const sub = document.createElement('small');
    sub.textContent = ch.videos ? `${ch.videos.length} مقطع · ${eraLabel()}` : [ch.streams[0]?.type === 'youtube' && '▶ YouTube', ch.nameAr, ...ch.categories].filter(Boolean).join(' · ');
    names.append(name, sub);
    b.append(num, logo, names);
    b.onclick = () => {
      if (state.on) setChannel(i); else { state.channel = i; powerOn(); }
      if (matchMedia('(max-width: 720px)').matches) toggleGuide(false); // it covers the TV on a phone
    };
    li.append(b);
    return li;
  }));
}

// ---------- wiring ----------
$('powerBig').onclick = powerOn;
$('power').onclick = () => (state.on ? powerOff() : powerOn());
$('chUp').onclick = () => changeChannel(1);
$('chDown').onclick = () => changeChannel(-1);
$('countryNext').onclick = () => changeCountry(1);
$('countryPrev').onclick = () => changeCountry(-1);
$('countrySelect').onchange = e => { setCountry(Number(e.target.value)); if (byPointer) e.target.blur(); };
$('volUp').onclick = () => setVolume(state.volume + 0.1);
$('volDown').onclick = () => setVolume(state.volume - 0.1);
$('muteBtn').onclick = toggleMute;
$('volume').oninput = e => setVolume(Number(e.target.value));
// after a mouse or a finger, give the keyboard back to the TV
let byPointer = false;
addEventListener('pointerdown', () => (byPointer = true), true);
addEventListener('keydown', () => (byPointer = false), true);
$('volume').addEventListener('pointerup', e => e.target.blur());
// after the controls' own handlers, so a mute button sees the state the viewer saw
document.addEventListener('click', unmuteAuto);
$('guideBtn').onclick = () => toggleGuide();

// ⚙ settings: tick the countries and categories you want
function renderSettings() {
  const countries = new Map();
  const cats = new Map();
  for (const list of [...Object.values(state.retro || {}), state.live?.countries || []]) {
    for (const c of list) {
      countries.set(c.code, c.ar);
      if (c.channels[0]?.videos) for (const ch of c.channels) cats.set(ch.id, ch.name);
    }
  }
  const box = (name, key, label) => {
    const set = state[name];
    const l = document.createElement('label');
    const i = Object.assign(document.createElement('input'), { type: 'checkbox', value: key, checked: !set.has(key) });
    i.onchange = () => {
      const set = state[name];
      const place = here();
      i.checked ? set.delete(key) : set.add(key);
      persist();
      relineup(place);
      allButtons();
    };
    l.append(i, document.createTextNode(label));
    return l;
  };
  $('setCountries').replaceChildren(...[...countries].map(([code, ar]) => box('offCountries', code, ar)));
  $('setCategories').replaceChildren(...[...cats].map(([id, ar]) => box('offCategories', id, ar)));
  $('setLanguages').replaceChildren(...Object.entries(LANGUAGES).map(([id, name]) => box('offLanguages', id, name)));
  allButtons();
}
// each group's button ticks everything, or clears it when everything is ticked (to then pick just one or two)
const GROUPS = [['allCountries', 'offCountries', 'setCountries'], ['allCategories', 'offCategories', 'setCategories'], ['allLanguages', 'offLanguages', 'setLanguages']];
function allButtons() {
  for (const [btn, , box] of GROUPS) $(btn).textContent = $(box).querySelector('input:not(:checked)') ? 'الكل' : 'إلغاء الكل';
}
const LANGUAGES = { ar: 'العربية', fr: 'Français', en: 'English' };
$('settingsBtn').onclick = () => { renderSettings(); $('settings').hidden = !$('settings').hidden; toggleGuide(false); };
$('settingsClose').onclick = () => ($('settings').hidden = true);
for (const [btn, set, box] of GROUPS) {
  $(btn).onclick = () => {
    const place = here();
    const boxes = [...$(box).querySelectorAll('input')];
    const clear = boxes.every(i => i.checked);
    state[set] = new Set(clear ? boxes.map(i => i.value) : []);
    persist();
    renderSettings();
    relineup(place);
  };
}

// ＋ opens the "Add clips" form on GitHub, already filled in for what is on screen
const CHANNEL_LABELS = { ads: 'ads إعلانات زمان', series: 'series مسلسلات', songs: 'songs أغاني زمان', tv: 'tv من أرشيف التلفزيون', cartoons: 'cartoons رسوم متحركة', news: 'news أخبار', sports: 'sports رياضة', movies: 'movies أفلام', theater: 'theater مسرح' };
function addClips() {
  const q = new URLSearchParams({ template: 'add-clips.yml' });
  const c = state.mode === 'retro' ? lineup()?.[state.country] : null;
  if (c) {
    q.set('country', `${c.code} ${c.ar}`);
    q.set('decade', state.era);
    const id = c.channels[state.channel]?.id;
    if (CHANNEL_LABELS[id]) q.set('channel', CHANNEL_LABELS[id]);
  }
  window.open(`https://github.com/User8Friendly/TvZaman/issues/new?${q}`, '_blank', 'noopener');
}
for (const b of [$('addBtn'), $('addClips')]) if (b) b.onclick = addClips;
// ⚑ flags the clip on screen: it opens a "Flag clip" issue on GitHub, and the clip goes back to the
// top of the review panel (a clip the owner flags also stops airing until reviewed)
$('flagBtn').onclick = () => {
  const v = state.mode === 'retro' ? nowPlaying : null;
  if (!v) return say(state.mode !== 'retro' ? 'الإبلاغ متاح لمقاطع زمان فقط' : state.on ? 'انتظر حتى يبدأ المقطع ثم أبلغ عنه' : 'شغّل التلفزيون أولًا، ثم أبلغ عن المقطع الظاهر');
  const c = lineup()?.[state.country];
  const body = [
    'اكتب سبب الإبلاغ بعد reason ثم اضغط Create. Write why after reason:, then press Create.',
    '',
    'reason: ',
    '',
    `flag: ${v.id}`,
    `where: ${c?.code || ''} ${state.era} ${c?.channels[state.channel]?.id || ''}`,
    `title: ${v.title || ''}`,
    `uploader: ${(v.channel || '').replace(/\s+/g, ' ').trim()}`,
    `https://youtu.be/${v.id}`,
  ].join('\n');
  const q = new URLSearchParams({ title: `Flag clip: ${(v.title || v.id).slice(0, 80)}`, body });
  window.open(`https://github.com/User8Friendly/TvZaman/issues/new?${q}`, '_blank', 'noopener');
};
$('guideClose').onclick = () => toggleGuide(false);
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
document.querySelectorAll('.modes button').forEach(b => (b.onclick = () => setMode(b.dataset.mode)));
screen.addEventListener('dblclick', e => {
  // two quick taps on the power button are not a request for full screen
  if (state.on && Date.now() - poweredAt > 700 && !e.target.closest('button')) toggleFull();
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
  if (e.key === 'Escape') { toggleGuide(false); $('settings').hidden = true; fill(false); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return; // the browser's own shortcuts: find, print...
  if (e.target.matches('input, select, textarea')) return;
  // a button reached with Tab keeps Space for itself
  if (e.key === ' ' && e.target.matches('button:focus-visible, a:focus-visible')) return;
  // on an Arabic keyboard the same keys give Arabic letters: go by the key's place
  const k = /^Key/.test(e.code) && !/^[a-z]$/i.test(e.key) ? e.code[3].toLowerCase() : e.key.toLowerCase();
  if (e.repeat && !k.startsWith('arrow') && !k.startsWith('page')) return;
  if (state.autoMuted) { unmuteAuto(); if (k === 'm') return; }
  if (k === 'arrowup' || k === 'pageup') { e.preventDefault(); state.on ? changeChannel(1) : powerOn(); }
  else if (k === 'arrowdown' || k === 'pagedown') { e.preventDefault(); state.on ? changeChannel(-1) : powerOn(); }
  else if (k === 'arrowleft') { e.preventDefault(); changeCountry(1); }   // RTL: left moves forward
  else if (k === 'arrowright') { e.preventDefault(); changeCountry(-1); }
  else if (k === 'm') toggleMute();
  else if (k === 'g') toggleGuide();
  else if (k === 'f') toggleFull();
  else if (k === 'p' || k === ' ') { e.preventDefault(); state.on ? powerOff() : powerOn(); }
});

// ---------- boot ----------
function normaliseRetro(data) {
  const out = {};
  for (const [decade, countries] of Object.entries(data.decades || {})) {
    out[decade] = countries.map(c => ({
      code: c.code,
      ar: c.ar,
      channels: c.channels.map(ch => ({ id: ch.id, name: ch.ar, nameAr: '', categories: [], logo: '', videos: ch.videos })),
    }));
  }
  return out;
}

// The channel an address points at (#80/MA/songs, #80/MA/3 or #live/MA/3), when there is one.
function readAddress() {
  let parts;
  try { parts = decodeURIComponent(location.hash.slice(1)).split('/'); } catch { return {}; }
  if (parts[0] === 'live' && state.live) state.mode = 'live';
  else if (['70', '80', '90'].includes(parts[0]) && state.retro?.[parts[0]]?.length) { state.mode = 'retro'; state.era = parts[0]; }
  else return {};
  return { code: parts[1], channel: parts[2] };
}
function findChannel(channels, want) {
  const byId = channels.findIndex(ch => ch.id === want);
  if (byId >= 0) return byId;
  const n = Number(want) - 1;
  return n >= 0 && n < channels.length ? n : 0;
}
function markButtons() {
  document.body.className = `era-${state.era}`;
  document.querySelectorAll('.eras button').forEach(b => b.classList.toggle('active', b.dataset.era === state.era));
  document.querySelectorAll('.modes button').forEach(b => b.classList.toggle('active', b.dataset.mode === state.mode));
}
// a TvZaman link opened, or the address edited, while the page is already open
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
  const [live, retro] = await Promise.all([getJSON('data/channels.json'), getJSON('data/retro.json')]);
  state.live = live;
  state.retro = retro ? normaliseRetro(retro) : null;
  if (!state.retro) state.mode = 'live';

  // restore: the address wins over the last session
  const { code: hc, channel: hn } = readAddress();
  // a decade with nothing in it yet: start on one that has something
  if (state.mode === 'retro' && !state.retro[state.era]?.length) {
    state.era = ['70', '80', '90'].find(d => state.retro[d]?.length) || state.era;
  }
  if (!lineup()) {
    $('offscreen').querySelector('p').textContent = 'تعذّر تحميل قائمة القنوات. اضغط للمحاولة من جديد';
    bootFailed = true;
    if (state.on) powerOff();
    return;
  }
  markButtons();

  const countries = lineup();
  const ci = countries.findIndex(c => c.code === (hc || saved.country || 'MA')); // Morocco for a first visit
  if (ci >= 0) {
    state.country = ci;
    const chans = countries[ci].channels;
    state.channel = hc ? findChannel(chans, hn) : channelIndex(chans, saved.channel);
  }
  fillCountries();
  renderGuide();
  if (state.on) tune(); // switched on while the list was loading
  // get YouTube ready before the first channel is tuned
  if (state.retro) ensureRetroPlayer().catch(() => {});

  const d = new Date((state.mode === 'live' ? live : retro || live).generated);
  $('updated').textContent = `آخر تحديث: ${d.toLocaleDateString('ar', { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

boot();
