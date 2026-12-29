import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkSettings, freshChemistry, fromFileText, load, save, setUsedRolls, toFileText, usedRolls,
} from '../js/storage.js';
import { DEFAULT_SETTINGS } from '../js/process.js';

const used = () => {
  const chem = freshChemistry(1000, '2026-01-01');
  chem.batches.push(
    { id: 'a', date: '2026-01-02', rolls: 2, exposures: 36, push: 0, devSeconds: 210 },
    { id: 'b', date: '2026-01-02', rolls: 3, exposures: 24, push: 1, devSeconds: 289 },
  );
  return chem;
};
const edited = (change) => {
  const file = JSON.parse(toFileText(used()));
  change(file);
  return JSON.stringify(file);
};

test('usage adds up in 36-exposure rolls and can be corrected', () => {
  const chem = used();
  assert.equal(usedRolls(chem), 4);
  setUsedRolls(chem, 5.5);
  assert.equal(usedRolls(chem), 5.5);
  setUsedRolls(chem, 0);
  assert.equal(usedRolls(chem), 0);
});

test('save file round trip', () => {
  assert.deepEqual(fromFileText(toFileText(used())), used());
});

test('damaged or foreign files are rejected', () => {
  assert.throws(() => fromFileText('not json'), /damaged/);
  assert.throws(() => fromFileText('null'), /isn't a chemistry file/);
  assert.throws(() => fromFileText('{"type":"other"}'), /isn't a chemistry file/);
  assert.throws(() => fromFileText(edited((f) => { f.version = 99; })), /different version/);
  assert.throws(() => fromFileText(edited((f) => { f.chemistry.volumeMl = 0; })), /volume/);
  assert.throws(() => fromFileText(edited((f) => { f.chemistry.mixedOn = '2026-02-31'; })), /mixing date/);
  assert.throws(() => fromFileText(edited((f) => { f.chemistry.batches[1].rolls = '3'; })), /batch 2/);
  assert.throws(() => fromFileText(edited((f) => { delete f.chemistry.batches; })), /batch list/);
});

test('autosave restores everything and copes with junk or blocked storage', () => {
  const data = {};
  const store = { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
  assert.ok(save({ chem: used(), settings: { ...DEFAULT_SETTINGS, rolls: 4 }, run: null }, store));
  assert.deepEqual(load(store).chem, used());
  assert.equal(load(store).settings.rolls, 4);

  const junk = { getItem: () => '{oops', setItem() { throw new Error('full'); } };
  assert.equal(usedRolls(load(junk).chem), 0);
  assert.equal(save({}, junk), false);
  assert.deepEqual(checkSettings({ rolls: -1 }), DEFAULT_SETTINGS);
});
