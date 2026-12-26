// The sounds of the set itself, made on the spot: the clunk of a 70s dial, the click of an 80s button,
// the beep of a 90s one, the soft key of a 2000s one, and the switch. `context` gives the audio context, or nothing when it must be silent.
export function createSounds({ context, era }) {
  // a burst of filtered noise: a click, a snap, a crackle
  function burst(ac, at, { type = 'lowpass', freq, q = 0.7, decay, gain }) {
    const n = Math.ceil(ac.sampleRate * decay * 6);
    const buf = ac.createBuffer(1, n, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ac.sampleRate * decay));
    const src = ac.createBufferSource(), filter = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = buf;
    filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(ac.destination);
    src.start(at);
  }
  // a note that swells to `gain` and dies away; `to` slides its pitch, as when something heavy is hit
  function tone(ac, at, { type = 'sine', freq, to = freq, attack = 0.002, length, gain, cut }) {
    const osc = ac.createOscillator(), g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    let from = osc;
    if (cut) { from = ac.createBiquadFilter(); from.type = 'lowpass'; from.frequency.value = cut; osc.connect(from); }
    from.connect(g).connect(ac.destination);
    osc.start(at); osc.stop(at + length + 0.02);
  }

  const press = {
    70(ac, t) { // a heavy switch falls into its slot
      tone(ac, t, { freq: 150, to: 52, length: 0.11, gain: 0.42 });
      burst(ac, t, { freq: 1500, decay: 0.006, gain: 0.45 });
      burst(ac, t + 0.032, { freq: 800, decay: 0.009, gain: 0.3 });
    },
    80(ac, t) { // plastic: down, and up again
      burst(ac, t, { type: 'bandpass', freq: 2600, decay: 0.0025, gain: 0.7 });
      tone(ac, t, { freq: 420, to: 240, length: 0.025, gain: 0.12 });
      burst(ac, t + 0.055, { type: 'bandpass', freq: 3600, decay: 0.002, gain: 0.35 });
    },
    90(ac, t) { tone(ac, t, { freq: 1050, attack: 0.008, length: 0.09, gain: 0.05 }); },
    '00'(ac, t) { // a small rubber key, hardly a sound
      burst(ac, t, { freq: 1900, decay: 0.003, gain: 0.32 });
      burst(ac, t + 0.07, { freq: 2600, decay: 0.002, gain: 0.14 });
    },
  };
  const start = {
    70(ac, t) { press[70](ac, t); tone(ac, t + 0.05, { type: 'triangle', freq: 100, attack: 0.9, length: 2.1, gain: 0.05, cut: 320 }); }, // the valves hum as they warm up
    80(ac, t) { press[80](ac, t); tone(ac, t + 0.03, { type: 'sawtooth', freq: 100, attack: 0.03, length: 0.4, gain: 0.035, cut: 500 }); },
    90(ac, t) { // a relay, and the "dunnng" of the coil that clears the tube
      burst(ac, t, { type: 'bandpass', freq: 1800, decay: 0.004, gain: 0.5 });
      tone(ac, t + 0.04, { type: 'sawtooth', freq: 100, attack: 0.02, length: 0.75, gain: 0.13, cut: 260 });
    },
    '00'(ac, t) { // the relay again, a shorter coil, and the two notes of the receiver on top
      burst(ac, t, { type: 'bandpass', freq: 2200, decay: 0.003, gain: 0.35 });
      tone(ac, t + 0.03, { type: 'sawtooth', freq: 100, attack: 0.02, length: 0.4, gain: 0.07, cut: 240 });
      tone(ac, t + 0.12, { freq: 1320, attack: 0.006, length: 0.08, gain: 0.03 });
    },
  };
  const play = sound => {
    const ac = context();
    if (ac) sound(ac, ac.currentTime + 0.005);
  };
  return {
    press: () => play(press[era()]),
    on: () => play(start[era()]),
    off: () => play((ac, t) => {
      press[era() === '90' ? 80 : era()](ac, t);
      burst(ac, t + 0.06, { type: 'highpass', freq: 5000, decay: 0.05, gain: 0.05 }); // the glass crackles
    }),
    // a hand on the cabinet
    thump: () => play((ac, t) => {
      tone(ac, t, { freq: 120, to: 48, length: 0.16, gain: 0.5 });
      burst(ac, t, { freq: 500, decay: 0.012, gain: 0.6 });
    }),
  };
}
