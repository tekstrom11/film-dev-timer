import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS, buildCues, buildSteps, capacityRolls, developerSeconds, formatTime,
  inversionTimes, phaseAt, rollEquivalents, warningsFor,
} from '../js/process.js';

const dev = (o) => formatTime(developerSeconds(o));
const steps = (settings = {}, chem = {}) =>
  buildSteps({ ...DEFAULT_SETTINGS, ...settings }, { usedRolls: 0, volumeMl: 1000, ...chem });
const find = (list, id) => list.find((s) => s.id === id);

test("developer time matches the sheet's reuse examples", () => {
  assert.equal(dev({}), '3:30');
  assert.equal(dev({ usedRolls: 4 }), '3:55'); // sheet: 3.92 min
  assert.equal(dev({ usedRolls: 8 }), '4:20'); // sheet: 4:20
});

test("developer time matches the sheet's push table", () => {
  assert.equal(dev({ push: 1 }), '4:33'); // 4.55 min
  assert.equal(dev({ push: 2 }), '6:08'); // 6.13 min
  assert.equal(dev({ push: 3 }), '8:45'); // 8.75 min
});

test('reuse increase depends on volume: 6%, 3%, 1.5% per roll', () => {
  assert.equal(dev({ usedRolls: 2, volumeMl: 500 }), '3:55');
  assert.equal(dev({ usedRolls: 2, volumeMl: 1000 }), '3:43');
  assert.equal(dev({ usedRolls: 2, volumeMl: 2000 }), '3:36');
});

test('capacity chart: 12 rolls of 24 and 8 rolls of 36 both fill a liter', () => {
  assert.equal(rollEquivalents(12, 24), capacityRolls(1000));
  assert.equal(rollEquivalents(8, 36), capacityRolls(1000));
  assert.equal(capacityRolls(500), 4);
});

test('blix time never changes', () => {
  const list = steps({ push: 3 }, { usedRolls: 8, volumeMl: 500 });
  assert.equal(find(list, 'blix').duration, 360);
});

test('inversions fall every 30 s, skipping one too close to the end', () => {
  assert.deepEqual(inversionTimes(210), [30, 60, 90, 120, 150, 180]);
  assert.equal(inversionTimes(245).at(-1), 210); // 4:00 would leave 5 s
  assert.equal(inversionTimes(250).at(-1), 240); // exactly 10 s left is fine
});

test('every inversion and the step end have a warning exactly 5 s before', () => {
  for (const usedRolls of [0, 2, 4, 6, 8]) {
    const step = find(steps({}, { usedRolls }), 'developer');
    const cues = buildCues(step);
    const warns = cues.filter((c) => c.type === 'warn').map((c) => c.t);
    assert.deepEqual(warns, [...step.inversions, step.duration].map((t) => t - 5));
    assert.equal(cues.at(-1).type, 'end');
  }
});

test('pour lead ends developer and blix early, but not the wash', () => {
  const list = steps({ pourLead: 10 });
  assert.equal(find(list, 'developer').duration, 200);
  assert.equal(find(list, 'blix').duration, 350);
  assert.equal(find(list, 'wash').duration, 180);
});

test('final rinse is only included when asked for', () => {
  assert.equal(find(steps(), 'rinse'), undefined);
  assert.equal(find(steps({ finalRinse: true, rinseSeconds: 45 }), 'rinse').duration, 45);
});

test('on-screen instruction follows the schedule', () => {
  const step = find(steps(), 'developer');
  const title = (t) => phaseAt(step, t).title;
  assert.equal(title(0), 'Agitate');
  assert.equal(title(10), 'Let it rest');
  assert.equal(title(25), 'Invert in 5');
  assert.equal(title(29.9), 'Invert in 1');
  assert.equal(title(30), 'Invert ×4');
  assert.equal(title(40), 'Let it rest');
  assert.equal(title(205), 'Pour out in 5');
});

test('warnings cover capacity, push with reuse, age and long gaps', () => {
  const base = {
    settings: DEFAULT_SETTINGS, usedRolls: 0, volumeMl: 1000,
    mixedOn: '2026-01-01', lastUsedOn: null, today: '2026-01-02',
  };
  const count = (o) => warningsFor({ ...base, ...o }).length;
  assert.equal(count({}), 0);
  assert.equal(count({ usedRolls: 6 }), 0); // fills it exactly
  assert.equal(count({ usedRolls: 8 }), 1);
  assert.equal(count({ usedRolls: 2, settings: { ...DEFAULT_SETTINGS, push: 1 } }), 1);
  assert.equal(count({ today: '2026-01-15' }), 0); // 14 days
  assert.equal(count({ today: '2026-01-16' }), 1);
  assert.equal(count({ usedRolls: 2, lastUsedOn: '2026-01-02', today: '2026-01-09' }), 1);
});
