// MeowMeow (formerly MeowSynth) — a tiny browser sampler built from two
// human "meow" voice memos, plus one synthesised sub-bass layer.
// No frameworks, no build step. Everything below is one signal chain:
//
//   voice(source -> envelope gain) -> shared filter -> dry --------> master gain -> limiter -> speakers
//                                                    \-> reverb send -^
//
// The Bass pad (key 8) is its own small chain: the lowest meow sample
// ("grumble"), dropped further, plus a sine sub-oscillator, through a
// dedicated lowpass + soft-clip, with an optional wobble LFO on the
// filter cutoff — before joining the same shared filter/reverb/master.
//
"use strict";

// Relative, not absolute: the samples folder sits one level up from
// wherever this page is served (darklabs.dredarkroom.com/meowmeow/ today,
// previously dredarkroom.github.io/darklabs/meowsynth/) and a relative
// path resolves correctly regardless of the root it's served from.
const SAMPLES_URL = "../samples/manifest.json";

// Standard "typing piano" layout: lowercase = white keys, the row above = black keys.
// Semitone offset is just this array's index — 'a' is the recorded pitch of the sample,
// every key after it is one semitone higher.
const KEY_SEQUENCE = [
  { key: "a", black: false }, { key: "w", black: true },
  { key: "s", black: false }, { key: "e", black: true },
  { key: "d", black: false },
  { key: "f", black: false }, { key: "t", black: true },
  { key: "g", black: false }, { key: "y", black: true },
  { key: "h", black: false }, { key: "u", black: true },
  { key: "j", black: false },
  { key: "k", black: false }, { key: "o", black: true },
  { key: "l", black: false }, { key: "p", black: true },
  { key: ";", black: false },
  { key: "'", black: false },
];

// Keys 1–7 are sample mood pads (from the manifest); key 8 is the
// synthesised Bass pad, handled separately from padSlugs.
const PAD_KEYS = ["1", "2", "3", "4", "5", "6", "7"];
const BASS_KEY = "8";
const BASS_SLUG = "grumble";       // lowest, growliest recorded meow
const BASS_SEMITONES = -19;        // dropped well into sub-bass territory
const BASS_SUB_HZ = 42;            // sine sub-oscillator under it
const BASS_NOTE_SECONDS = 0.95;

let audioCtx = null;
let masterGain, filterNode, dryGain, reverbSend, convolver, wetGain, limiter;
let bassShaperCurve = null;
let buffers = {};       // slug -> AudioBuffer
let chromaticSlug = null;
let padSlugs = [];      // slugs in pad order, excluding the chromatic base
let manifest = [];

let octaveShift = 0;
const OCTAVE_MIN = -2, OCTAVE_MAX = 3;
const heldKeys = new Set();
let catMeowTimer = null;

// ---------- audio graph ----------

function buildGraph() {
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();

  // iOS Safari: play audio even with the silent (mute) switch on, and
  // keep it alive the same way a music/video app would.
  if ("audioSession" in navigator) {
    try { navigator.audioSession.type = "playback"; } catch (e) { /* older Safari: no-op */ }
  }

  masterGain = audioCtx.createGain();
  masterGain.gain.value = knobToVolume(getKnob("volumeKnob"));

  filterNode = audioCtx.createBiquadFilter();
  filterNode.type = "lowpass";
  filterNode.frequency.value = getKnob("filterKnob");
  filterNode.Q.value = 0.7;

  dryGain = audioCtx.createGain();
  dryGain.gain.value = 1;

  reverbSend = audioCtx.createGain();
  reverbSend.gain.value = getKnob("reverbKnob") / 100;

  convolver = audioCtx.createConvolver();
  convolver.buffer = makeImpulseResponse(audioCtx, 2.2, 2.6);

  wetGain = audioCtx.createGain();
  wetGain.gain.value = 0.8;

  limiter = audioCtx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 12;
  limiter.ratio.value = 6;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;

  filterNode.connect(dryGain).connect(masterGain);
  filterNode.connect(reverbSend).connect(convolver).connect(wetGain).connect(masterGain);
  masterGain.connect(limiter).connect(audioCtx.destination);

  bassShaperCurve = makeSoftClipCurve(6);
}

// Procedural reverb impulse: filtered exponential-decay noise. No IR file needed.
function makeImpulseResponse(ctx, seconds, decay) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return impulse;
}

// A simple tanh-style soft-clip curve for the Bass pad's grit.
function makeSoftClipCurve(drive) {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  return curve;
}

function getKnob(id) {
  return parseFloat(document.getElementById(id).value);
}

function knobToVolume(v) {
  return Math.pow(v / 100, 1.4) * 0.9;
}

// ---------- sample loading ----------

async function loadSamples() {
  const res = await fetch(SAMPLES_URL);
  manifest = await res.json();

  const results = await Promise.all(
    manifest.map(async (m) => {
      const r = await fetch(`../samples/${m.file}`);
      const arr = await r.arrayBuffer();
      const buf = await audioCtx.decodeAudioData(arr);
      return [m.slug, buf];
    })
  );
  buffers = Object.fromEntries(results);

  const base = manifest.find((m) => m.isChromaticBase);
  chromaticSlug = base ? base.slug : manifest[0].slug;
  padSlugs = manifest.filter((m) => !m.isChromaticBase).map((m) => m.slug);
}

// ---------- playback: meow samples ----------

function playSlug(slug, semitoneOffset = 0) {
  const buffer = buffers[slug];
  if (!buffer || !audioCtx) return;

  const now = audioCtx.currentTime;
  const rate = Math.pow(2, semitoneOffset / 12);

  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;

  const voiceGain = audioCtx.createGain();
  const ATTACK = 0.004;
  voiceGain.gain.setValueAtTime(0, now);
  voiceGain.gain.linearRampToValueAtTime(1, now + ATTACK);

  // Release knob decides how much of the sample's natural tail survives:
  // low = clipped, punchy "meep"; high = the full recorded meow, faded out cleanly.
  const releasePct = getKnob("releaseKnob") / 100;
  const naturalDur = buffer.duration / rate;
  const playDur = naturalDur * (0.18 + 0.82 * releasePct);
  const fadeDur = Math.min(0.3, Math.max(0.02, playDur * 0.35));
  const fadeStart = Math.max(now + ATTACK, now + playDur - fadeDur);
  voiceGain.gain.setValueAtTime(1, fadeStart);
  voiceGain.gain.linearRampToValueAtTime(0, fadeStart + fadeDur);

  source.connect(voiceGain).connect(filterNode);
  source.start(now);
  source.stop(fadeStart + fadeDur + 0.05);

  pulseCat();
}

// ---------- playback: Bass pad (key 8) ----------
//
// The grumble meow, dropped further, layered with a sine sub-oscillator,
// through its own lowpass + soft-clip. When Bass wobble is on, an LFO
// sweeps the lowpass cutoff for a DnB/neurofunk-style wobble.

function playBass() {
  const buffer = buffers[BASS_SLUG];
  if (!buffer || !audioCtx) return;

  const now = audioCtx.currentTime;
  const dur = BASS_NOTE_SECONDS;
  const wobbleOn = wobbleEnabled;

  const bassFilter = audioCtx.createBiquadFilter();
  bassFilter.type = "lowpass";
  bassFilter.Q.value = 4;
  const baseCutoff = 650;
  bassFilter.frequency.setValueAtTime(baseCutoff, now);

  const shaper = audioCtx.createWaveShaper();
  shaper.curve = bassShaperCurve;
  shaper.oversample = "2x";

  const bassOut = audioCtx.createGain();
  bassOut.gain.value = 0.9;

  bassFilter.connect(shaper).connect(bassOut).connect(filterNode);

  if (wobbleOn) {
    const lfoHz = 5.5; // fast, off-kilter wobble — not tempo-locked
    const lfo = audioCtx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = lfoHz;
    const lfoGain = audioCtx.createGain();
    lfoGain.gain.value = 420;
    lfo.connect(lfoGain).connect(bassFilter.frequency);
    lfo.start(now);
    lfo.stop(now + dur + 0.1);
    flashWobbleLed(dur);
  }

  // Recorded meow, pitched down into sub-bass range.
  const rate = Math.pow(2, BASS_SEMITONES / 12);
  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  const sourceGain = audioCtx.createGain();
  envelope(sourceGain.gain, now, dur, 0.9);
  source.connect(sourceGain).connect(bassFilter);
  source.start(now);
  source.stop(now + dur + 0.1);

  // Synthesised sub underneath, for weight phones and laptop speakers can
  // actually reproduce.
  const sub = audioCtx.createOscillator();
  sub.type = "sine";
  sub.frequency.value = BASS_SUB_HZ;
  const subGain = audioCtx.createGain();
  envelope(subGain.gain, now, dur, 0.8);
  sub.connect(subGain).connect(bassFilter);
  sub.start(now);
  sub.stop(now + dur + 0.1);

  pulseCat("bass");
}

// Short attack, hold, release envelope shared by the bass layers.
function envelope(param, now, dur, peak) {
  const attack = 0.006;
  const release = Math.min(0.4, dur * 0.4);
  param.setValueAtTime(0, now);
  param.linearRampToValueAtTime(peak, now + attack);
  param.setValueAtTime(peak, now + dur - release);
  param.linearRampToValueAtTime(0, now + dur);
}

function pulseCat(flavor) {
  const cat = document.getElementById("cat");
  cat.classList.remove("meow", "bass");
  cat.classList.add(flavor === "bass" ? "bass" : "meow");
  clearTimeout(catMeowTimer);
  catMeowTimer = setTimeout(() => cat.classList.remove("meow", "bass"), flavor === "bass" ? 220 : 130);
}

// ---------- UI: chromatic keyboard ----------

function buildKeyboardUI() {
  const el = document.getElementById("keyboard");
  el.innerHTML = "";
  KEY_SEQUENCE.forEach((k, i) => {
    const btn = document.createElement("div");
    btn.className = "key" + (k.black ? " black" : "");
    btn.dataset.key = k.key;
    btn.dataset.offset = i;
    btn.textContent = k.key.toUpperCase();
    el.appendChild(btn);

    const trigger = () => {
      const offset = i + octaveShift * 12;
      playSlug(chromaticSlug, offset);
      btn.classList.add("active");
    };
    const release = () => btn.classList.remove("active");

    btn.addEventListener("mousedown", trigger);
    btn.addEventListener("mouseup", release);
    btn.addEventListener("mouseleave", release);
    btn.addEventListener("touchstart", (e) => { e.preventDefault(); trigger(); }, { passive: false });
    btn.addEventListener("touchend", (e) => { e.preventDefault(); release(); }, { passive: false });
  });
}

// ---------- UI: mood pads (1–7 sample pads, 8 = Bass) ----------

function buildPadsUI() {
  const el = document.getElementById("pads");
  el.innerHTML = "";
  padSlugs.forEach((slug, i) => {
    const meta = manifest.find((m) => m.slug === slug);
    const num = PAD_KEYS[i];
    if (!num) return;

    const btn = document.createElement("div");
    btn.className = "pad";
    btn.dataset.key = num;
    btn.innerHTML = `<span class="num">${num}</span><span class="lbl">${meta.label}</span>`;
    el.appendChild(btn);

    const trigger = () => {
      playSlug(slug, 0);
      btn.classList.add("active");
      setTimeout(() => btn.classList.remove("active"), 140);
    };
    btn.addEventListener("mousedown", trigger);
    btn.addEventListener("touchstart", (e) => { e.preventDefault(); trigger(); }, { passive: false });
  });

  const bassBtn = document.createElement("div");
  bassBtn.className = "pad bass";
  bassBtn.dataset.key = BASS_KEY;
  bassBtn.innerHTML = `<span class="num">${BASS_KEY}</span><span class="lbl">Bass</span>`;
  el.appendChild(bassBtn);

  const triggerBass = () => {
    playBass();
    bassBtn.classList.add("active");
    setTimeout(() => bassBtn.classList.remove("active"), 220);
  };
  bassBtn.addEventListener("mousedown", triggerBass);
  bassBtn.addEventListener("touchstart", (e) => { e.preventDefault(); triggerBass(); }, { passive: false });
}

// ---------- physical keyboard ----------

function findKeyEl(char) {
  return document.querySelector(`.key[data-key="${cssEscape(char)}"]`);
}
function findPadEl(char) {
  return document.querySelector(`.pad[data-key="${cssEscape(char)}"]`);
}
function cssEscape(s) {
  return s.replace(/["'\\]/g, "\\$&");
}

function onKeyDown(e) {
  if (e.repeat) return;
  const char = e.key.length === 1 ? e.key.toLowerCase() : e.key;

  if (char === "z") { shiftOctave(-1); return; }
  if (char === "x") { shiftOctave(1); return; }

  if (heldKeys.has(char)) return;
  heldKeys.add(char);

  const keyDef = KEY_SEQUENCE.findIndex((k) => k.key === char);
  if (keyDef !== -1) {
    playSlug(chromaticSlug, keyDef + octaveShift * 12);
    const el = findKeyEl(char);
    if (el) el.classList.add("active");
    return;
  }

  if (char === BASS_KEY) {
    playBass();
    const el = findPadEl(char);
    if (el) { el.classList.add("active"); setTimeout(() => el.classList.remove("active"), 220); }
    return;
  }

  const padIdx = PAD_KEYS.indexOf(char);
  if (padIdx !== -1 && padSlugs[padIdx]) {
    playSlug(padSlugs[padIdx], 0);
    const el = findPadEl(char);
    if (el) { el.classList.add("active"); setTimeout(() => el.classList.remove("active"), 140); }
  }
}

function onKeyUp(e) {
  const char = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  heldKeys.delete(char);
  const el = findKeyEl(char);
  if (el) el.classList.remove("active");
}

function shiftOctave(dir) {
  octaveShift = Math.max(OCTAVE_MIN, Math.min(OCTAVE_MAX, octaveShift + dir));
  document.getElementById("octLabel").textContent = octaveShift > 0 ? `+${octaveShift}` : `${octaveShift}`;
}

// ---------- knob wiring ----------

function wireKnobs() {
  document.getElementById("filterKnob").addEventListener("input", (e) => {
    if (filterNode) filterNode.frequency.setTargetAtTime(parseFloat(e.target.value), audioCtx.currentTime, 0.01);
  });
  document.getElementById("reverbKnob").addEventListener("input", (e) => {
    if (reverbSend) reverbSend.gain.setTargetAtTime(parseFloat(e.target.value) / 100, audioCtx.currentTime, 0.01);
  });
  document.getElementById("volumeKnob").addEventListener("input", (e) => {
    if (masterGain) masterGain.gain.setTargetAtTime(knobToVolume(parseFloat(e.target.value)), audioCtx.currentTime, 0.01);
  });
  document.getElementById("octDown").addEventListener("click", () => shiftOctave(-1));
  document.getElementById("octUp").addEventListener("click", () => shiftOctave(1));
  wireWobbleSwitch();
}

// ---------- bass wobble switch ----------
//
// A real hardware-style toggle (button, not <input type="checkbox">), so it
// needs its own state and its own click wiring, plus a bit of visual
// feedback: the LED flickers in time with the wobble LFO for as long as a
// wobbling Bass note is actually sounding, so the effect is obvious even if
// you don't immediately hear the difference.

let wobbleEnabled = true;
let wobbleLedTimer = null;

function wireWobbleSwitch() {
  const btn = document.getElementById("wobbleToggle");
  btn.addEventListener("click", () => {
    wobbleEnabled = !wobbleEnabled;
    btn.setAttribute("aria-checked", String(wobbleEnabled));
    document.getElementById("wobbleState").textContent = wobbleEnabled ? "ON" : "OFF";
  });
}

function flashWobbleLed(durSeconds) {
  const btn = document.getElementById("wobbleToggle");
  btn.classList.add("wobbling");
  clearTimeout(wobbleLedTimer);
  wobbleLedTimer = setTimeout(() => btn.classList.remove("wobbling"), durSeconds * 1000);
}

// ---------- boot ----------

async function start() {
  const startBtn = document.getElementById("startBtn");
  startBtn.disabled = true;
  startBtn.textContent = "waking the cat…";

  buildGraph();
  if (audioCtx.state === "suspended") await audioCtx.resume();
  await loadSamples();

  buildKeyboardUI();
  buildPadsUI();
  wireKnobs();

  document.getElementById("startScreen").hidden = true;
  document.getElementById("panel").hidden = false;

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  // Give an audible hello.
  playSlug(chromaticSlug, 0);
}

document.getElementById("startBtn").addEventListener("click", start);

// Subtle parallax on the header — cat and title drift a few px against the
// cursor (or device tilt on mobile). Slow and small on purpose.
(function parallax() {
  const cat = document.getElementById("cat");
  const title = document.querySelector(".title");
  if (!cat || !title) return;
  let raf = null;
  function apply(nx, ny) {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      cat.style.transform = `translate(${nx * 6}px, ${ny * 4}px)`;
      title.style.transform = `translate(${nx * 3}px, ${ny * 2}px)`;
      raf = null;
    });
  }
  window.addEventListener("mousemove", (e) => {
    const nx = e.clientX / window.innerWidth - 0.5;
    const ny = e.clientY / window.innerHeight - 0.5;
    apply(nx, ny);
  });
  window.addEventListener("deviceorientation", (e) => {
    if (e.gamma == null || e.beta == null) return;
    apply(Math.max(-0.5, Math.min(0.5, e.gamma / 45)), Math.max(-0.5, Math.min(0.5, (e.beta - 45) / 45)));
  });
})();

// Fill in the repo link from the page's own location if it's a GitHub Pages URL.
(function setRepoLink() {
  const a = document.getElementById("repoLink");
  const host = location.hostname;
  if (host.endsWith("github.io")) {
    const user = host.split(".")[0];
    const repo = location.pathname.split("/").filter(Boolean)[0];
    if (user && repo) a.href = `https://github.com/${user}/${repo}`;
  } else {
    a.href = "https://github.com/DreDarkroom/darklabs";
  }
})();
