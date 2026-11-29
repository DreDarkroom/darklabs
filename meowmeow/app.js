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
let masterGain, filterNode, dryGain, reverbSend, convolver, wetGain, limiter, drumBus, noiseBuffer;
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

  // Sequencer drums skip the shared filter and reverb (so turning the Filter
  // knob down for a meow doesn't also muffle the kick) but still go through
  // the master volume and the limiter.
  drumBus = audioCtx.createGain();
  drumBus.gain.value = 0.9;
  drumBus.connect(masterGain);

  // One second of white noise, reused by the snare and hats.
  noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
  const nd = noiseBuffer.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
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

function playSlug(slug, semitoneOffset = 0, when) {
  const buffer = buffers[slug];
  if (!buffer || !audioCtx) return;

  const now = when === undefined ? audioCtx.currentTime : when;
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

  visualAt(now, () => pulseCat());
}

// Run a visual effect when a (possibly scheduled) sound actually starts.
function visualAt(when, fn) {
  const ms = Math.max(0, (when - audioCtx.currentTime) * 1000);
  if (ms < 5) fn(); else setTimeout(fn, ms);
}

// ---------- playback: Bass pad (key 8) ----------
//
// The grumble meow, dropped further, layered with a sine sub-oscillator,
// through its own lowpass + soft-clip. When Bass wobble is on, an LFO
// sweeps the lowpass cutoff for a DnB/neurofunk-style wobble.

function playBass(when) {
  const buffer = buffers[BASS_SLUG];
  if (!buffer || !audioCtx) return;

  const now = when === undefined ? audioCtx.currentTime : when;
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
    visualAt(now, () => flashWobbleLed(dur));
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

  visualAt(now, () => pulseCat("bass"));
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
      recordHit({ slug: chromaticSlug, st: offset });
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
      recordHit({ slug, st: 0 });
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
    recordHit("bass");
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
    recordHit({ slug: chromaticSlug, st: keyDef + octaveShift * 12 });
    const el = findKeyEl(char);
    if (el) el.classList.add("active");
    return;
  }

  if (char === BASS_KEY) {
    playBass();
    recordHit("bass");
    const el = findPadEl(char);
    if (el) { el.classList.add("active"); setTimeout(() => el.classList.remove("active"), 220); }
    return;
  }

  const padIdx = PAD_KEYS.indexOf(char);
  if (padIdx !== -1 && padSlugs[padIdx]) {
    playSlug(padSlugs[padIdx], 0);
    recordHit({ slug: padSlugs[padIdx], st: 0 });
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

// ---------- step sequencer ----------
//
// Pure logic (pattern, tempo, quantise, step timing) is in seq.js. This part
// owns the audio and the DOM: synthesised drums, a look-ahead scheduler, the
// grid, and recording live hits into it.
//
// Scheduling: a 25 ms timer asks seq.js which steps start in the next 120 ms
// and gives each one an exact start time on the audio clock. Timing is
// therefore decided by the audio hardware's clock, not by the (jittery) timer.

const SEQ_TICK_MS = 25;
const SEQ_LOOKAHEAD = 0.12;
const SEQ_LABELS = { kick: "Kick", snare: "Snare", hat: "Hat", bass: "Bass", meow: "Meow" };

let seqPattern = MeowSeq.defaultPattern();
let seqBpm = MeowSeq.BPM_DEFAULT;
let seqGrid = 1;            // quantise grid, in steps (1 = sixteenths)
let seqPlaying = false;
let seqRecArmed = false;
let seqCursor = null;       // { time, step } of the next step to schedule
let seqTimer = null;
let seqRecent = [];         // last few scheduled { step, time }, for recording
let seqLastMeow = null;     // last meow the player triggered, used to fill empty cells
let seqCells = {};          // track -> array of cell elements

// --- synthesised drums (no samples to download) ---

function drumKick(t) {
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(165, t);
  osc.frequency.exponentialRampToValueAtTime(46, t + 0.11);
  g.gain.setValueAtTime(1, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
  osc.connect(g).connect(drumBus);
  osc.start(t);
  osc.stop(t + 0.36);
}

function drumNoise(t, dur, highpassHz, peak) {
  const src = audioCtx.createBufferSource();
  src.buffer = noiseBuffer;
  const hp = audioCtx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = highpassHz;
  const g = audioCtx.createGain();
  g.gain.setValueAtTime(peak, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(hp).connect(g).connect(drumBus);
  src.start(t);
  src.stop(t + dur + 0.02);
}

function drumSnare(t) {
  drumNoise(t, 0.2, 1400, 0.7);
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(210, t);
  osc.frequency.exponentialRampToValueAtTime(150, t + 0.08);
  g.gain.setValueAtTime(0.55, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  osc.connect(g).connect(drumBus);
  osc.start(t);
  osc.stop(t + 0.14);
}

function drumHat(t) {
  drumNoise(t, 0.05, 7500, 0.32);
}

// --- scheduler ---

function seqScheduleStep(step, time) {
  const p = seqPattern;
  if (p.kick[step]) drumKick(time);
  if (p.snare[step]) drumSnare(time);
  if (p.hat[step]) drumHat(time);
  if (p.bass[step]) playBass(time);
  const m = p.meow[step];
  if (m && m.slug) playSlug(m.slug, m.st, time);

  seqRecent.push({ step, time });
  if (seqRecent.length > 8) seqRecent.shift();
  visualAt(time, () => { if (seqPlaying) seqShowPlayhead(step); }); // not after Stop
}

function seqTick() {
  if (!seqPlaying) return;
  const now = audioCtx.currentTime;
  // A throttled background tab can fall far behind. Skip ahead rather than
  // fire a burst of stale steps (the loop keeps its place in the bar).
  if (seqCursor.time < now - 0.25) seqCursor.time = now + 0.05;
  const { events, cursor } = MeowSeq.collectSteps(seqCursor, now + SEQ_LOOKAHEAD, seqBpm);
  for (const e of events) seqScheduleStep(e.step, e.time);
  seqCursor = cursor;
}

async function seqPlay() {
  if (seqPlaying || !audioCtx) return;
  if (audioCtx.state === "suspended") await audioCtx.resume();
  seqPlaying = true;
  seqRecent = [];
  seqCursor = { time: audioCtx.currentTime + 0.06, step: 0 };
  seqTick();
  seqTimer = setInterval(seqTick, SEQ_TICK_MS);
  seqSyncTransport();
}

function seqStop() {
  seqPlaying = false;
  clearInterval(seqTimer);
  seqTimer = null;
  seqShowPlayhead(-1);
  seqSyncTransport();
}

// Where in the bar are we right now, as a fractional step? Built from the
// steps actually scheduled, so it stays right even if the tempo is changed
// while playing.
function seqPositionNow() {
  const now = audioCtx.currentTime;
  let last = null;
  for (const r of seqRecent) if (r.time <= now) last = r;
  if (!last) return 0;
  return last.step + (now - last.time) / MeowSeq.stepDuration(seqBpm);
}

// A live hit from the keyboard, pads or on-screen keys. `hit` is "bass" or
// { slug, st } for a meow. Always remembers the last meow; only writes into
// the pattern while playing with REC armed, snapped to the quantise grid.
function recordHit(hit) {
  if (hit && typeof hit === "object") seqLastMeow = { slug: hit.slug, st: hit.st };
  if (!seqPlaying || !seqRecArmed || !audioCtx) return;
  const step = MeowSeq.quantiseStep(seqPositionNow(), seqGrid);
  if (hit === "bass") MeowSeq.setCell(seqPattern, "bass", step, true);
  else MeowSeq.setCell(seqPattern, "meow", step, { slug: hit.slug, st: hit.st });
  seqRenderCell("bass", step);
  seqRenderCell("meow", step);
}

// --- sequencer UI ---

function seqRenderCell(track, step) {
  const el = seqCells[track] && seqCells[track][step];
  if (!el) return;
  const v = seqPattern[track][step];
  const on = !!v;
  el.classList.toggle("on", on);
  el.setAttribute("aria-pressed", String(on));
  const where = `${SEQ_LABELS[track]}, step ${step + 1}`;
  if (track === "meow" && v && v.slug) {
    el.title = `${where}: ${v.slug}${v.st ? ` ${v.st > 0 ? "+" : ""}${v.st}` : ""}`;
    el.textContent = "♪";
  } else {
    el.title = where;
    el.textContent = "";
  }
}

function seqRenderAll() {
  for (const t of MeowSeq.TRACKS) for (let i = 0; i < MeowSeq.STEPS; i++) seqRenderCell(t, i);
}

function seqShowPlayhead(step) {
  for (const t of MeowSeq.TRACKS) {
    (seqCells[t] || []).forEach((el, i) => el.classList.toggle("now", i === step));
  }
}

function seqSyncTransport() {
  const play = document.getElementById("seqPlay");
  play.textContent = seqPlaying ? "■ Stop" : "▶ Play";
  play.setAttribute("aria-pressed", String(seqPlaying));
  const rec = document.getElementById("seqRec");
  rec.setAttribute("aria-pressed", String(seqRecArmed));
  rec.classList.toggle("armed", seqRecArmed);
  document.getElementById("seqBpmLabel").textContent = `${seqBpm} BPM`;
}

function buildSequencerUI() {
  const grid = document.getElementById("seqGrid");
  grid.innerHTML = "";
  seqCells = {};
  for (const track of MeowSeq.TRACKS) {
    const row = document.createElement("div");
    row.className = `seq-track seq-${track}`;
    const label = document.createElement("span");
    label.className = "seq-name";
    label.textContent = SEQ_LABELS[track];
    row.appendChild(label);
    seqCells[track] = [];
    for (let i = 0; i < MeowSeq.STEPS; i++) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "seq-cell" + (i % 4 === 0 ? " beat" : "");
      cell.addEventListener("click", () => {
        let fill;
        if (track === "meow") fill = seqLastMeow || { slug: chromaticSlug, st: 0 };
        MeowSeq.toggleCell(seqPattern, track, i, fill);
        seqRenderCell(track, i);
        // Tapping a cell on gives a quick preview, so you hear what you placed.
        if (seqPattern[track][i] && audioCtx) {
          const t = audioCtx.currentTime;
          if (track === "kick") drumKick(t);
          else if (track === "snare") drumSnare(t);
          else if (track === "hat") drumHat(t);
          else if (track === "bass") playBass();
          else if (seqPattern.meow[i].slug) playSlug(seqPattern.meow[i].slug, seqPattern.meow[i].st);
        }
      });
      row.appendChild(cell);
      seqCells[track].push(cell);
    }
    grid.appendChild(row);
  }

  document.getElementById("seqPlay").addEventListener("click", () => (seqPlaying ? seqStop() : seqPlay()));
  document.getElementById("seqRec").addEventListener("click", () => { seqRecArmed = !seqRecArmed; seqSyncTransport(); });
  document.getElementById("seqBpm").addEventListener("input", (e) => { seqBpm = MeowSeq.clampBpm(e.target.value); seqSyncTransport(); });
  document.getElementById("seqQuant").addEventListener("change", (e) => { seqGrid = parseInt(e.target.value, 10) || 1; });
  document.getElementById("seqReset").addEventListener("click", () => { seqPattern = MeowSeq.defaultPattern(); seqRenderAll(); });
  document.getElementById("seqClear").addEventListener("click", () => { seqPattern = MeowSeq.emptyPattern(); seqRenderAll(); });

  const bpm = document.getElementById("seqBpm");
  bpm.min = MeowSeq.BPM_MIN; bpm.max = MeowSeq.BPM_MAX; bpm.value = seqBpm;
  seqRenderAll();
  seqSyncTransport();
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
  buildSequencerUI();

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
