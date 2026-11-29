// MeowMeow step sequencer — pure logic (no Web Audio, no DOM), so it can be
// unit-tested in Node. The browser side lives in app.js.
//
// Grid: 16 steps = one bar of 4/4 in sixteenth notes. A step is therefore a
// quarter of a beat, and one step lasts 60 / bpm / 4 seconds.
//
// Tracks: kick, snare and hat are drum hits (true/false). bass is true/false
// (it plays the Bass pad). meow holds either null or { slug, st }: which meow
// sample to play, and how many semitones to shift it.
"use strict";

(function (root) {
  const STEPS = 16;
  const TRACKS = ["kick", "snare", "hat", "bass", "meow"];
  const BPM_MIN = 80;
  const BPM_MAX = 200;
  const BPM_DEFAULT = 174; // the usual centre of drum & bass (about 170-178)

  // Quantise grid sizes, in steps: 1 = every sixteenth, 2 = eighths, 4 = quarters.
  const QUANTISE_OPTIONS = [1, 2, 4];

  function emptyRow(track) {
    return new Array(STEPS).fill(track === "meow" ? null : false);
  }

  function emptyPattern() {
    const p = {};
    for (const t of TRACKS) p[t] = emptyRow(t);
    return p;
  }

  // The classic two-step DnB drum pattern. Step numbers are 0-based, four
  // steps to a beat: kick on beat 1 and on the "and" of beat 3 (step 10),
  // snare on beats 2 and 4 (steps 4 and 12), hats on every eighth note.
  // Bass and meow rows start empty; they are for the player.
  function defaultPattern() {
    const p = emptyPattern();
    for (const s of [0, 10]) p.kick[s] = true;
    for (const s of [4, 12]) p.snare[s] = true;
    for (let s = 0; s < STEPS; s += 2) p.hat[s] = true;
    return p;
  }

  function clonePattern(p) {
    const c = {};
    for (const t of TRACKS) c[t] = p[t].map((v) => (v && typeof v === "object" ? { ...v } : v));
    return c;
  }

  function clampBpm(v) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return BPM_DEFAULT;
    return Math.max(BPM_MIN, Math.min(BPM_MAX, n));
  }

  function stepDuration(bpm) {
    return 60 / clampBpm(bpm) / 4;
  }

  // Where are we in the loop, as a fractional step (0 <= result < steps)?
  // `startTime` is the audio-clock time at which step 0 of the first bar played.
  function loopPosition(now, startTime, bpm, steps = STEPS) {
    const pos = (now - startTime) / stepDuration(bpm);
    return ((pos % steps) + steps) % steps;
  }

  // Snap a fractional position to the nearest grid line. `grid` is in steps
  // (1, 2 or 4). Rounding past the end of the bar wraps to step 0, because
  // a hit just before the downbeat belongs on the downbeat.
  function quantiseStep(pos, grid = 1, steps = STEPS) {
    const g = QUANTISE_OPTIONS.includes(grid) ? grid : 1;
    const snapped = Math.round(pos / g) * g;
    return ((snapped % steps) + steps) % steps;
  }

  // Which steps start between the cursor and `until`? Returns them with their
  // audio-clock times, plus the advanced cursor. This is the heart of the
  // usual look-ahead scheduler: a short timer calls it with
  // until = audioCtx.currentTime + a little lookahead.
  function collectSteps(cursor, until, bpm, steps = STEPS) {
    const dur = stepDuration(bpm);
    const events = [];
    let { time, step } = cursor;
    // Safety valve: a long-suspended tab must not produce an avalanche.
    let guard = steps * 4;
    while (time < until && guard-- > 0) {
      events.push({ step, time });
      time += dur;
      step = (step + 1) % steps;
    }
    return { events, cursor: { time, step } };
  }

  function toggleCell(pattern, track, step, meowValue) {
    const row = pattern[track];
    if (!row || step < 0 || step >= row.length) return pattern;
    if (track === "meow") row[step] = row[step] ? null : meowValue || { slug: null, st: 0 };
    else row[step] = !row[step];
    return pattern;
  }

  function setCell(pattern, track, step, value) {
    const row = pattern[track];
    if (!row || step < 0 || step >= row.length) return pattern;
    row[step] = value;
    return pattern;
  }

  const api = {
    STEPS, TRACKS, BPM_MIN, BPM_MAX, BPM_DEFAULT, QUANTISE_OPTIONS,
    emptyPattern, defaultPattern, clonePattern, clampBpm, stepDuration,
    loopPosition, quantiseStep, collectSteps, toggleCell, setCell,
  };

  root.MeowSeq = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
