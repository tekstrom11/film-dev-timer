import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, buildCues, buildSteps } from '../js/process.js';
import { Run } from '../js/timer.js';

const newRun = (settings = {}) =>
  Run.create(buildSteps({ ...DEFAULT_SETTINGS, ...settings }, { usedRolls: 0, volumeMl: 1000 }), {}, 0);

/** Tick every 100 ms, as the app does. */
function play(run, from, to) {
  const heard = [];
  let missed = 0;
  for (let t = from; t <= to; t += 100) {
    const r = run.tick(t);
    r.cues.forEach((type) => heard.push({ t: t / 1000, type }));
    missed += r.missed;
  }
  return { heard, missed };
}

test('pre-bath waits as long as it takes', () => {
  const run = newRun();
  assert.deepEqual(play(run, 0, 600_000).heard, []);
  assert.equal(run.step.id, 'prebath');
});

test('a full batch stops at each chemical change until confirmed', () => {
  const run = newRun({ finalRinse: true });
  let now = 5000;
  for (const [timed, change] of [['developer', 'to-blix'], ['blix', 'to-wash'], ['wash', 'to-rinse'], ['rinse', 'dry']]) {
    run.confirm(now);
    assert.equal(run.step.id, timed);
    const { step } = run;
    const { heard, missed } = play(run, now, now + step.duration * 1000);
    assert.equal(missed, 0);
    assert.deepEqual(heard.map((h) => h.type), buildCues(step).map((c) => c.type));
    assert.equal(run.step.id, change);
    now += step.duration * 1000 + 60_000;
    run.tick(now);
    assert.equal(run.step.id, change); // a minute later, still waiting
  }
  assert.ok(run.done);
});

test('two reminders follow the end tone, then the change waits quietly', () => {
  const run = newRun();
  run.confirm(0);
  play(run, 0, 210_000);
  const { heard } = play(run, 210_100, 600_000);
  assert.deepEqual(heard, [{ t: 218, type: 'remind' }, { t: 226, type: 'remind' }]);
  assert.equal(run.step.id, 'to-blix');
});

test('pausing freezes the step and resuming loses no cues', () => {
  const run = newRun();
  run.confirm(0);
  play(run, 0, 20_000);
  run.pause(20_000);
  assert.deepEqual(play(run, 20_100, 90_000).heard, []);
  assert.equal(run.elapsed(90_000), 20);
  run.resume(90_000);
  assert.deepEqual(play(run, 90_000, 100_000).heard, [{ t: 95, type: 'warn' }, { t: 100, type: 'action' }]);
});

test('after time away the clock is right and old cues are not replayed', () => {
  const run = newRun();
  run.confirm(0);
  play(run, 0, 1000);
  const r = run.tick(100_000);
  assert.deepEqual(r.cues, []);
  assert.equal(r.missed, 7); // stop, then warn + action at 30, 60 and 90
  assert.equal(run.elapsed(100_000), 100);
});

test('coming back after the end shows how long the change has been waiting', () => {
  const run = newRun();
  run.confirm(0);
  run.tick(240_000);
  assert.equal(run.step.id, 'to-blix');
  assert.equal(run.elapsed(240_000), 30);
});

test('a run survives being saved and reloaded', () => {
  const run = newRun();
  run.confirm(0);
  play(run, 0, 28_000);
  const again = new Run(JSON.parse(JSON.stringify(run.state)));
  assert.equal(again.elapsed(29_000), 29);
  assert.deepEqual(play(again, 29_000, 30_000).heard, [{ t: 30, type: 'action' }]);
});
