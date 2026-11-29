/* MeowMeow step sequencer: the pure logic in meowmeow/seq.js.
   Run from the repo root:  node --test tests/meowmeow.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const S = createRequire(import.meta.url)('../meowmeow/seq.js');

test('the default pattern is the standard two-step DnB beat', () => {
  const p = S.defaultPattern();
  const on = (t) => p[t].map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(on('kick'), [0, 10], 'kick on beat 1 and the "and" of beat 3');
  assert.deepEqual(on('snare'), [4, 12], 'snare on beats 2 and 4');
  assert.deepEqual(on('hat'), [0, 2, 4, 6, 8, 10, 12, 14], 'hats on every eighth');
  assert.deepEqual(on('bass'), []);
  assert.deepEqual(on('meow'), []);
  for (const t of S.TRACKS) assert.equal(p[t].length, S.STEPS);
});

test('tempo: 174 BPM by default, clamped to 80-200, junk falls back to the default', () => {
  assert.equal(S.BPM_DEFAULT, 174);
  assert.equal(S.clampBpm(10), 80);
  assert.equal(S.clampBpm(999), 200);
  assert.equal(S.clampBpm('150'), 150);
  assert.equal(S.clampBpm(150.4), 150);
  assert.equal(S.clampBpm('x'), 174);
  assert.equal(S.clampBpm(undefined), 174);
});

test('a step is a sixteenth note: 60 / bpm / 4 seconds', () => {
  assert.ok(Math.abs(S.stepDuration(120) - 0.125) < 1e-12);
  assert.ok(Math.abs(S.stepDuration(174) * 4 * 174 - 60) < 1e-9);
  assert.ok(Math.abs(S.stepDuration(1000) - S.stepDuration(200)) < 1e-12, 'clamped');
});

test('quantise snaps to the nearest grid line and wraps past the end of the bar', () => {
  assert.equal(S.quantiseStep(3.4, 1), 3);
  assert.equal(S.quantiseStep(3.6, 1), 4);
  assert.equal(S.quantiseStep(3.4, 2), 4);
  assert.equal(S.quantiseStep(2.9, 2), 2);
  assert.equal(S.quantiseStep(5.9, 4), 4);
  assert.equal(S.quantiseStep(6.1, 4), 8);
  assert.equal(S.quantiseStep(15.6, 1), 0, 'just before the downbeat lands on the downbeat');
  assert.equal(S.quantiseStep(15.4, 1), 15);
  assert.equal(S.quantiseStep(14.2, 4), 0, 'rounds up to the next bar on a quarter grid');
  assert.equal(S.quantiseStep(3.4, 3), 3, 'an unknown grid size falls back to sixteenths');
  assert.equal(S.quantiseStep(-0.2, 1), 0);
});

test('loop position wraps every bar and follows the tempo', () => {
  const bpm = 120, d = S.stepDuration(bpm);
  assert.equal(S.loopPosition(10, 10, bpm), 0);
  assert.ok(Math.abs(S.loopPosition(10 + 3 * d, 10, bpm) - 3) < 1e-9);
  assert.ok(Math.abs(S.loopPosition(10 + 16 * d + 2.5 * d, 10, bpm) - 2.5) < 1e-9);
  assert.ok(S.loopPosition(9, 10, bpm) >= 0, 'before the start is still in range');
});

test('the scheduler hands out each step once, in order, with exact times', () => {
  const bpm = 120, d = S.stepDuration(bpm);
  let cursor = { time: 1, step: 0 };
  const all = [];
  for (let now = 1; now < 1 + 40 * d; now += 0.05) {
    const r = S.collectSteps(cursor, now + 0.12, bpm);
    all.push(...r.events);
    cursor = r.cursor;
  }
  assert.ok(all.length >= 40);
  all.forEach((e, i) => {
    assert.equal(e.step, i % 16, `step ${i}`);
    assert.ok(Math.abs(e.time - (1 + i * d)) < 1e-9, `time ${i}`);
  });
  const times = all.map((e) => e.time);
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
});

test('the scheduler schedules nothing when nothing is due, and never floods', () => {
  assert.deepEqual(S.collectSteps({ time: 5, step: 3 }, 4, 174).events, []);
  const flood = S.collectSteps({ time: 0, step: 0 }, 1000, 174);
  assert.ok(flood.events.length <= S.STEPS * 4, 'a stalled tab cannot produce an avalanche');
});

test('toggling and setting cells; meow cells hold a sample and a pitch', () => {
  const p = S.emptyPattern();
  S.toggleCell(p, 'kick', 3);
  assert.equal(p.kick[3], true);
  S.toggleCell(p, 'kick', 3);
  assert.equal(p.kick[3], false);
  S.toggleCell(p, 'meow', 5, { slug: 'classic', st: 7 });
  assert.deepEqual(p.meow[5], { slug: 'classic', st: 7 });
  S.toggleCell(p, 'meow', 5);
  assert.equal(p.meow[5], null);
  S.setCell(p, 'bass', 15, true);
  assert.equal(p.bass[15], true);
  assert.doesNotThrow(() => { S.toggleCell(p, 'kick', 99); S.toggleCell(p, 'nope', 0); S.setCell(p, 'hat', -1, true); });
  assert.equal(p.hat.some(Boolean), false);
});

test('patterns copy deeply and resetting does not alias the default', () => {
  const a = S.defaultPattern();
  S.setCell(a, 'meow', 0, { slug: 'chirp', st: 2 });
  const b = S.clonePattern(a);
  b.meow[0].st = 9; b.kick[0] = false;
  assert.equal(a.meow[0].st, 2);
  assert.equal(a.kick[0], true);
  assert.notEqual(S.defaultPattern().kick, S.defaultPattern().kick);
});

test('the page loads the sequencer logic before the app, and ships its own files', () => {
  const html = fs.readFileSync('meowmeow/index.html', 'utf8');
  assert.ok(html.indexOf('src="seq.js"') > -1 && html.indexOf('src="seq.js"') < html.indexOf('src="app.js"'));
  for (const id of ['seqPlay', 'seqRec', 'seqBpm', 'seqQuant', 'seqReset', 'seqClear', 'seqGrid', 'seqBpmLabel']) {
    assert.ok(html.includes(`id="${id}"`), `#${id} exists`);
  }
  assert.ok(!/meowmoew/i.test(html + fs.readFileSync('meowmeow/app.js', 'utf8')), 'the typo stays fixed');
});
