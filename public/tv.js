// The TV set: what its dials, buttons and displays show, and what happens when you use them. Only what a real
// set had is on it: power, channel and volume. Everything about the site is on the card beside it.
// It holds no state of its own about what is playing. app.js calls update() with that.
//
// 70s: two rotary dials, channel and volume. Turn the knob, or press a number printed around it.
// 80s: a numbered button for every channel, a red LED number and a sliding volume control.
// 90s: plain +/- buttons and the green on-screen volume bar.
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};

export function createSet({ setChannel, setVolume, clickSound }) {
  const pageStart = (index, size) => Math.floor(index / size) * size;

  // the clunk of a switch: a few milliseconds of filtered noise
  function clunk() {
    const ac = clickSound();
    if (!ac) return;
    const buf = ac.createBuffer(1, ac.sampleRate * 0.05, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ac.sampleRate * 0.006));
    const src = ac.createBufferSource();
    const low = ac.createBiquadFilter();
    const gain = ac.createGain();
    src.buffer = buf; low.type = 'lowpass'; low.frequency.value = 1400; gain.gain.value = 0.5;
    src.connect(low).connect(gain).connect(ac.destination);
    src.start();
  }

  // ---------- rotary dial ----------
  // The numbers are printed on the set and the knob's pointer turns to them. A dial has 12, 16 or 20
  // positions; a longer list is shown a page at a time, and the page follows the pointer. A volume dial
  // stops at both ends (`stops`) and works while it turns, not when let go.
  function createDial(root, { label, commit, stops }) {
    const knob = root.querySelector('.knob');
    let count = 0, index = 0, angle = 0, printed = '', textOf = String;
    const wrap = i => (stops ? Math.min(count - 1, Math.max(0, i)) : ((i % count) + count) % count);
    const slots = () => (count <= 12 ? 12 : count <= 16 || count > 20 ? 16 : 20);

    const place = k => (stops ? (k - (count - 1) / 2) * 30 : (k * 360) / slots());
    function point(i) {
      const target = place(i % slots());
      angle = stops ? target : angle + ((target - angle) % 360 + 540) % 360 - 180; // the short way round
      knob.style.setProperty('--turn', `${angle}deg`);
    }
    function print(i) {
      const n = slots();
      const start = pageStart(i, n);
      const texts = Array.from({ length: Math.min(n, count - start) }, (_, k) => textOf(start + k));
      const key = `${n}|${start}|${texts}`;
      if (key !== printed) {
        printed = key;
        root.classList.toggle('dense', n > 16);
        root.querySelectorAll('.mark').forEach(m => m.remove());
        root.append(...texts.map((text, k) => {
          const mark = el('button', { className: 'mark', textContent: text, tabIndex: -1 });
          mark.style.setProperty('--at', `${place(k)}deg`);
          mark.setAttribute('aria-label', `${label} ${text}`);
          mark.onclick = () => go(start + k);
          return mark;
        }));
      }
      root.querySelectorAll('.mark').forEach((m, k) => m.classList.toggle('current', start + k === i));
    }
    const show = i => { print(i); point(i); };
    function go(i) {
      if (!count) return;
      const next = wrap(i);
      clunk();
      show(next);
      commit(next);
    }

    // turning: follow the finger, click into each position, and tune when it lets go
    let drag = null;
    const angleOf = e => {
      const r = root.getBoundingClientRect();
      return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI;
    };
    root.addEventListener('pointerdown', e => {
      if (e.button || !count) return;
      drag = { id: e.pointerId, last: angleOf(e), turned: 0, from: index, at: index, moved: false };
    });
    addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const a = angleOf(e);
      drag.turned += ((a - drag.last + 540) % 360) - 180;
      drag.last = a;
      if (Math.abs(drag.turned) > 9) drag.moved = true;
      const steps = Math.round(drag.turned / (360 / slots()));
      const at = wrap(drag.from + steps);
      if (at !== drag.at) { drag.at = at; clunk(); show(at); if (stops) commit(at); }
    });
    const release = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const { moved, at } = drag;
      drag = null;
      if (!moved) return; // a plain press: the click handlers take it
      root.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => root.removeEventListener('click', stop, { capture: true }), 0);
      if (e.type === 'pointerup' && at !== index) commit(at); else show(index);
    };
    const stop = e => { e.stopPropagation(); e.preventDefault(); };
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
    knob.onclick = () => go(index + 1);
    let wheelAt = 0;
    root.addEventListener('wheel', e => {
      e.preventDefault();
      if (Date.now() - wheelAt < 200) return;
      wheelAt = Date.now();
      go(index + (e.deltaY > 0 ? 1 : -1));
    }, { passive: false });

    return {
      update(n, i, text) {
        count = n; index = i; textOf = text;
        if (!drag) show(i);
      },
    };
  }

  const channelDial = createDial($('channelDial'), { label: 'القناة', commit: setChannel });
  const volumeDial = createDial($('volumeDial'), { label: 'الصوت', commit: i => setVolume(i / 10), stops: true });

  // ---------- 80s preset buttons ----------
  const PRESETS = 12;
  let presetKey = '';
  function updatePresets(channels, channel) {
    const start = pageStart(channel, PRESETS);
    const page = channels.slice(start, start + PRESETS);
    const key = `${start}|${page.length}`;
    if (key !== presetKey) {
      presetKey = key;
      $('presets').replaceChildren(...page.map((_, k) => {
        const b = el('button', { textContent: start + k + 1 });
        b.setAttribute('aria-label', `القناة ${start + k + 1}`);
        b.onclick = () => {
          clunk();
          if (!last.on) $('power').click(); // a preset wakes a sleeping set
          setChannel(start + k);
        };
        return b;
      }));
    }
    [...$('presets').children].forEach((b, k) => {
      const current = start + k === channel;
      b.classList.toggle('current', current);
      b.setAttribute('aria-pressed', String(current));
    });
  }

  // ---------- 80s seven-segment display ----------
  const SEGMENTS = ['M4 2h12l-2 3H6z', 'M17 3v14l-3-2V6z', 'M17 19v14l-3-3v-9z', 'M4 34h12l-2-3H6z', 'M3 19v14l3-3v-9z', 'M3 3v14l3-2V6z', 'M5 18l2-1.6h6l2 1.6-2 1.6H7z'];
  const DIGITS = [0b0111111, 0b0000110, 0b1011011, 0b1001111, 0b1100110, 0b1101101, 0b1111101, 0b0000111, 0b1111111, 0b1101111];
  function updateDisplay(on, number) {
    const digits = on ? String(number).padStart(2, '0').slice(-2) : '  ';
    $('display').innerHTML = [...digits].map(d => `<svg viewBox="0 0 20 36">${SEGMENTS.map((p, s) =>
      `<path d="${p}"${d !== ' ' && DIGITS[d] >> s & 1 ? ' class="lit"' : ''}/>`).join('')}</svg>`).join('');
  }

  // ---------- on-screen volume bar ----------
  let volTimer;
  function showVolume() {
    if (!last.on) return;
    const bar = $('volbar');
    const lit = Math.round(last.volume * 20);
    bar.replaceChildren(
      el('span', { textContent: last.silent ? 'MUTE' : 'VOLUME' }),
      el('div', {}, ...Array.from({ length: 20 }, (_, i) => el('i', { className: !last.silent && i < lit ? 'lit' : '' }))),
    );
    bar.classList.add('show');
    clearTimeout(volTimer);
    volTimer = setTimeout(() => bar.classList.remove('show'), 1800);
  }

  let last = { channels: [], channel: 0, on: false, volume: 0, silent: false };

  function update(s) {
    last = s;
    const { channels } = s;
    const volume = s.silent ? 0 : s.volume;
    channelDial.update(channels.length, s.channel, i => String(i + 1));
    volumeDial.update(11, Math.round(volume * 10), String);
    updatePresets(channels, s.channel);
    updateDisplay(s.on && channels.length > 0, s.channel + 1);
    $('volume').value = volume;
    $('muteBtn').setAttribute('aria-pressed', String(s.silent));
    $('tv').classList.toggle('many', channels.length > PRESETS); // too many for the buttons: +/- appear too
    $('tv').classList.toggle('is-on', s.on);
  }

  return { update, showVolume };
}
