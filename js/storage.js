import { DEFAULT_SETTINGS, PUSH, VOLUMES, rollEquivalents } from './process.js';

const KEY = 'film-dev-timer';
const FILE_TYPE = 'cs2-chemistry';
const FILE_VERSION = 1;

export function localDate(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export const freshChemistry = (volumeMl = 1000, mixedOn = localDate()) =>
  ({ mixedOn, volumeMl, adjustment: 0, batches: [] });

/** `adjustment` holds manual corrections, so the batch history stays as recorded. */
export function usedRolls(chem) {
  const sum = chem.batches.reduce((n, b) => n + rollEquivalents(b.rolls, b.exposures), chem.adjustment);
  return Math.max(0, Math.round(sum * 1e6) / 1e6);
}

export function setUsedRolls(chem, target) {
  chem.adjustment = 0;
  const recorded = usedRolls(chem);
  chem.adjustment = target - recorded;
}

export const lastUsedOn = (chem) => chem.batches.at(-1)?.date ?? null;

// ---------- validation ----------

const isNumber = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const isDate = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
};

/** Returns a clean copy, or throws. Unknown fields are dropped. */
export function checkChemistry(raw) {
  const bad = (what) => { throw new Error(`The file has a missing or invalid ${what}.`); };
  if (!raw || typeof raw !== 'object') bad('chemistry record');
  if (!isDate(raw.mixedOn)) bad('mixing date');
  if (!VOLUMES.includes(raw.volumeMl)) bad('volume');
  if (!isNumber(raw.adjustment, -1000, 1000)) bad('usage correction');
  if (!Array.isArray(raw.batches) || raw.batches.length > 1000) bad('batch list');
  const batches = raw.batches.map((b, i) => {
    const ok = b && typeof b.id === 'string' && b.id.length <= 64 && isDate(b.date)
      && isInt(b.rolls, 1, 20) && isInt(b.exposures, 1, 40)
      && PUSH.some((p) => p.stops === b.push) && isInt(b.devSeconds, 1, 36000);
    if (!ok) bad(`entry for batch ${i + 1}`);
    const { id, date, rolls, exposures, push, devSeconds } = b;
    return { id, date, rolls, exposures, push, devSeconds };
  });
  return { mixedOn: raw.mixedOn, volumeMl: raw.volumeMl, adjustment: raw.adjustment, batches };
}

export function checkSettings(raw) {
  const s = { ...DEFAULT_SETTINGS, ...raw };
  const ok = isInt(s.rolls, 1, 20) && isInt(s.exposures, 1, 40) && PUSH.some((p) => p.stops === s.push)
    && typeof s.finalRinse === 'boolean' && isInt(s.rinseSeconds, 30, 60) && isInt(s.pourLead, 0, 30);
  return ok ? s : { ...DEFAULT_SETTINGS };
}

// ---------- save file ----------

export function toFileText(chem) {
  return JSON.stringify({ type: FILE_TYPE, version: FILE_VERSION, savedAt: new Date().toISOString(), chemistry: chem }, null, 2);
}

export function fromFileText(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("This file is damaged or isn't a chemistry file.");
  }
  if (raw?.type !== FILE_TYPE) throw new Error("This isn't a chemistry file from this app.");
  if (raw.version !== FILE_VERSION) throw new Error('This file was made by a different version of the app.');
  return checkChemistry(raw.chemistry);
}

// ---------- autosave ----------

export function load(store = globalThis.localStorage) {
  let raw = {};
  try {
    raw = JSON.parse(store.getItem(KEY)) ?? {};
  } catch { /* unreadable or blocked storage: start fresh */ }
  let chem;
  try {
    chem = checkChemistry(raw.chem);
  } catch {
    chem = freshChemistry();
  }
  const run = raw.run && Array.isArray(raw.run.steps) && raw.run.steps[raw.run.index] ? raw.run : null;
  return { chem, settings: checkSettings(raw.settings), run };
}

/** Returns false if the browser refused to store it. */
export function save(data, store = globalThis.localStorage) {
  try {
    store.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
