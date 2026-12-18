// TvZaman: a retro TV that tunes into live Arabic channels, country by country.
const $ = id => document.getElementById(id);
const video = $('video');
const screen = $('screen');
const canvas = $('static');
const osd = $('osd');

const STORE = 'tvzaman:v1';
const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
const state = {
  data: null,
  country: 0,
  channel: 0,
  on: false,
  era: saved.era || '70',
  volume: saved.volume ?? 0.8,
  muted: false,
  bad: new Set(saved.bad || []), // stream URLs that failed recently in this browser
};

const toArabicDigits = n => String(n).padStart(2, '0');

function persist() {
  const c = state.data?.countries[state.country];
  localStorage.setItem(STORE, JSON.stringify({
    era: state.era,
    volume: state.volume,
    country: c?.code,
    channel: c?.channels[state.channel]?.id,
    bad: [...state.bad].slice(-300),
  }));
}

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
  const c = state.data.countries[state.country];
  const ch = c.channels[state.channel];
  $('osdCh').textContent = `CH ${toArabicDigits(state.channel + 1)}`;
  $('osdName').textContent = ch.nameAr && ch.nameAr.length < 28 ? `${ch.name} · ${ch.nameAr}` : ch.name;
  $('osdCountry').textContent = `${c.code} · ${c.ar}`;
  osd.classList.add('show');
  clearTimeout(osdTimer);
  if (!sticky) osdTimer = setTimeout(() => osd.classList.remove('show'), 4000);
}

// ---------- playback ----------
let hls = null;
let tuneToken = 0;
let nosignalTimer;

function stopPlayback() {
  if (hls) { hls.destroy(); hls = null; }
  if (yt) { try { yt.destroy(); } catch {} yt = null; }
  $('yt').hidden = true;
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

// Plays a broadcaster's YouTube live stream: the video id found by the daily build, or
// failing that, whatever the channel is streaming live right now.
function playYouTube(stream, token, useChannel) {
  return loadYouTubeAPI().then(YT => new Promise((resolve, reject) => {
    if (token !== tuneToken) return reject(new Error('stale'));
    const host = $('yt');
    host.hidden = false;
    host.replaceChildren(Object.assign(document.createElement('div'), { id: 'ytPlayer' }));
    let started = false;
    const timeout = setTimeout(() => reject(new Error('timeout')), 10000);
    const playerVars = { autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, rel: 0, playsinline: 1, modestbranding: 1 };
    if (useChannel) playerVars.channel = stream.channelId;
    yt = new YT.Player('ytPlayer', {
      width: '100%', height: '100%',
      videoId: useChannel ? 'live_stream' : stream.videoId,
      playerVars,
      events: {
        onReady: e => {
          e.target.setVolume(Math.round(state.volume * 100));
          if (state.muted) e.target.mute();
          e.target.playVideo();
          // autoplay with sound refused: start muted so the picture still comes up
          setTimeout(() => { if (!started && token === tuneToken && yt === e.target) { e.target.mute(); e.target.playVideo(); } }, 2500);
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

// Resolves when the stream starts playing, rejects if it fails or stalls.
function playStream(url, token) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('timeout')), 8000);
    const done = fn => arg => { clearTimeout(timeout); video.onplaying = null; video.onerror = null; fn(arg); };
    const ok = done(resolve), fail = done(reject);
    video.onplaying = () => token === tuneToken && ok();
    video.onerror = () => token === tuneToken && fail(new Error('media error'));

    if (window.Hls && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, lowLatencyMode: false, manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 1 });
      hls.on(Hls.Events.ERROR, (_, data) => { if (data.fatal && token === tuneToken) fail(new Error(data.details)); });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url; // Safari plays HLS natively
    } else {
      fail(new Error('HLS not supported'));
      return;
    }
    video.volume = state.volume;
    video.muted = state.muted;
    video.play().catch(() => {
      // autoplay with sound refused: retry muted so the picture still comes up
      video.muted = true;
      video.play().catch(() => {});
    });
  });
}

async function tune() {
  if (!state.on || !state.data) return;
  const token = ++tuneToken;
  const c = state.data.countries[state.country];
  const ch = c.channels[state.channel];
  clearTimeout(nosignalTimer);
  $('nosignal').hidden = true;
  stopPlayback();
  staticOn();
  showOSD(true);
  persist();
  location.replace(`#${c.code}/${state.channel + 1}`);
  renderGuide();

  // try streams that haven't failed in this browser first
  const streams = [...ch.streams].sort((a, b) => state.bad.has(a.url) - state.bad.has(b.url));
  const minStatic = new Promise(r => setTimeout(r, 450)); // a moment of snow, for the feel
  for (const s of streams) {
    try {
      if (s.type === 'youtube') {
        if (s.videoId) {
          try { await playYouTube(s, token, false); }
          catch (e) { if (token !== tuneToken || !s.channelId) throw e; stopPlayback(); await playYouTube(s, token, true); }
        } else {
          await playYouTube(s, token, true);
        }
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
let knobAngles = { country: 0, channel: 0 };
function turnKnob(which, dir) {
  knobAngles[which] += dir * 30;
  $(which === 'country' ? 'countryKnob' : 'channelKnob').style.transform = `rotate(${knobAngles[which]}deg)`;
}

function changeChannel(delta) {
  if (!state.data) return;
  const n = state.data.countries[state.country].channels.length;
  state.channel = (state.channel + delta + n) % n;
  turnKnob('channel', delta);
  tune();
}

function setChannel(i) {
  state.channel = i;
  turnKnob('channel', 1);
  tune();
}

function changeCountry(delta) {
  if (!state.data) return;
  const n = state.data.countries.length;
  setCountry((state.country + delta + n) % n);
  turnKnob('country', delta);
}

function setCountry(i) {
  state.country = i;
  state.channel = 0;
  $('countrySelect').value = String(i);
  tune();
}

function powerOn() {
  noise.init();
  noise.ac?.resume();
  state.on = true;
  screen.classList.remove('turning-off');
  screen.classList.add('on', 'turning-on');
  setTimeout(() => screen.classList.remove('turning-on'), 500);
  $('led').classList.add('on');
  tune();
}

function powerOff() {
  state.on = false;
  tuneToken++;
  clearTimeout(osdTimer);
  screen.classList.add('turning-off');
  setTimeout(() => {
    stopPlayback();
    staticOff();
    osd.classList.remove('show');
    $('nosignal').hidden = true;
    screen.classList.remove('on', 'turning-off');
    $('led').classList.remove('on');
  }, 450);
}

function setEra(era) {
  state.era = era;
  document.body.className = `era-${era}`;
  document.querySelectorAll('.eras button').forEach(b => b.classList.toggle('active', b.dataset.era === era));
  persist();
}

function setVolume(v) {
  state.volume = v;
  video.volume = v;
  yt?.setVolume?.(Math.round(v * 100));
  persist();
}

function toggleMute() {
  state.muted = !state.muted;
  video.muted = state.muted;
  if (yt?.mute) state.muted ? yt.mute() : yt.unMute();
  if (state.muted) noise.stop();
}

function toggleGuide(force) {
  const g = $('guide');
  g.hidden = force === undefined ? !g.hidden : !force;
  if (!g.hidden) g.querySelector('.current')?.scrollIntoView({ block: 'center' });
}

function renderGuide() {
  if (!state.data) return;
  const c = state.data.countries[state.country];
  $('guideTitle').textContent = `قنوات ${c.ar} (${c.channels.length})`;
  const ol = $('guideList');
  ol.replaceChildren(...c.channels.map((ch, i) => {
    const li = document.createElement('li');
    if (i === state.channel) li.className = 'current';
    if (ch.streams.every(s => s.url && state.bad.has(s.url))) li.classList.add('bad');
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
    sub.textContent = [ch.streams[0]?.type === 'youtube' && '▶ YouTube', ch.nameAr, ...ch.categories].filter(Boolean).join(' · ');
    names.append(name, sub);
    b.append(num, logo, names);
    b.onclick = () => { if (!state.on) powerOn(); setChannel(i); };
    li.append(b);
    return li;
  }));
}

// ---------- wiring ----------
$('powerBig').onclick = powerOn;
$('power').onclick = () => (state.on ? powerOff() : powerOn());
$('chUp').onclick = () => changeChannel(1);
$('chDown').onclick = () => changeChannel(-1);
$('channelKnob').onclick = () => changeChannel(1);
$('countryKnob').onclick = () => changeCountry(1);
$('countrySelect').onchange = e => { turnKnob('country', 1); setCountry(Number(e.target.value)); };
$('volume').value = state.volume;
$('volume').oninput = e => setVolume(Number(e.target.value));
$('guideBtn').onclick = () => toggleGuide();
$('guideClose').onclick = () => toggleGuide(false);
$('fsBtn').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : screen.requestFullscreen?.());
document.querySelectorAll('.eras button').forEach(b => (b.onclick = () => setEra(b.dataset.era)));
screen.addEventListener('dblclick', () => $('fsBtn').click());

// wheel over the screen flips channels, like a remote
let wheelLock = 0;
screen.addEventListener('wheel', e => {
  if (!state.on) return;
  e.preventDefault();
  if (Date.now() - wheelLock < 400) return;
  wheelLock = Date.now();
  changeChannel(e.deltaY > 0 ? 1 : -1);
}, { passive: false });

document.addEventListener('keydown', e => {
  if (e.target.matches('input, select, textarea')) return;
  const k = e.key.toLowerCase();
  if (k === 'arrowup' || k === 'pageup') { e.preventDefault(); state.on ? changeChannel(1) : powerOn(); }
  else if (k === 'arrowdown' || k === 'pagedown') { e.preventDefault(); state.on ? changeChannel(-1) : powerOn(); }
  else if (k === 'arrowleft') { e.preventDefault(); changeCountry(1); }   // RTL: left moves forward
  else if (k === 'arrowright') { e.preventDefault(); changeCountry(-1); }
  else if (k === 'm') toggleMute();
  else if (k === 'g') toggleGuide();
  else if (k === 'f') $('fsBtn').click();
  else if (k === 'p' || k === ' ') { e.preventDefault(); state.on ? powerOff() : powerOn(); }
  else if (k === 'escape') toggleGuide(false);
});

// ---------- boot ----------
async function boot() {
  setEra(state.era);
  try {
    const res = await fetch('data/channels.json', { cache: 'no-cache' });
    state.data = await res.json();
  } catch (e) {
    $('offscreen').querySelector('p').textContent = 'تعذّر تحميل قائمة القنوات';
    return;
  }
  const countries = state.data.countries;
  $('countrySelect').replaceChildren(...countries.map((c, i) =>
    Object.assign(document.createElement('option'), { value: String(i), textContent: `${c.ar} (${c.channels.length})` })));

  // restore: URL hash (#MA/3) wins over the last session
  const [hc, hn] = decodeURIComponent(location.hash.slice(1)).split('/');
  const ci = countries.findIndex(c => c.code === (hc || saved.country));
  if (ci >= 0) {
    state.country = ci;
    const chans = countries[ci].channels;
    const byNum = Number(hn) - 1;
    const byId = chans.findIndex(ch => ch.id === saved.channel);
    state.channel = hc && byNum >= 0 && byNum < chans.length ? byNum : Math.max(0, byId);
  }
  $('countrySelect').value = String(state.country);
  renderGuide();

  const d = new Date(state.data.generated);
  $('updated').textContent = `آخر تحديث: ${d.toLocaleDateString('ar', { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

boot();
