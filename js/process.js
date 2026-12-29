// The rules of the CineStill Cs2 two-bath process. No DOM, no clock: everything
// here is a plain function of its inputs so it can be tested against the sheet.

export const BASE_DEV_SECONDS = 210; // 3:30 at 106ºF
export const BLIX_SECONDS = 360;
export const WASH_SECONDS = 180;

export const WARN_SECONDS = 5;
const CONTINUOUS_SECONDS = 10; // agitation at the start of developer and blix
const INVERT_EVERY = 30;
const INVERT_SECONDS = 10; // how long "INVERT ×4" stays up; also the quiet zone before pour-out
const RINSE_AGITATE_SECONDS = 15;

export const PUSH = [
  { stops: 0, factor: 1, label: 'Normal' },
  { stops: 1, factor: 1.3, label: '+1' },
  { stops: 2, factor: 1.75, label: '+2' },
  { stops: 3, factor: 2.5, label: '+3' },
];

export const VOLUMES = [500, 1000, 2000];

export const DEFAULT_SETTINGS = {
  rolls: 2,
  exposures: 36,
  push: 0,
  finalRinse: false,
  rinseSeconds: 60,
  pourLead: 0,
};

/** Usage in 36-exposure rolls. The capacity chart is a constant 288 exposures per liter. */
export const rollEquivalents = (rolls, exposures) => (rolls * exposures) / 36;

export const capacityRolls = (volumeMl) => (8 * volumeMl) / 1000;

export const pushFactor = (stops) => PUSH.find((p) => p.stops === stops).factor;

/** 3% per roll already processed in 1 L, so 6% in 500 ml and 1.5% in 2 L. */
export const reuseFactor = (usedRolls, volumeMl) => 1 + 0.03 * usedRolls * (1000 / volumeMl);

export function developerSeconds({ push = 0, usedRolls = 0, volumeMl = 1000 }) {
  return Math.round(BASE_DEV_SECONDS * pushFactor(push) * reuseFactor(usedRolls, volumeMl));
}

/** Inversions fall on every 30 s mark, except one that would run into the end of the step. */
export function inversionTimes(duration) {
  const times = [];
  for (let t = INVERT_EVERY; t <= duration - INVERT_SECONDS; t += INVERT_EVERY) times.push(t);
  return times;
}

export function buildSteps(settings, { usedRolls, volumeMl }) {
  const devFull = developerSeconds({ push: settings.push, usedRolls, volumeMl });
  const lead = settings.pourLead;

  const bath = (id, name, temp, full) => ({
    id, name, temp, kind: 'timed',
    fullDuration: full,
    duration: full - lead,
    agitateFor: CONTINUOUS_SECONDS,
    inversions: inversionTimes(full - lead),
    endLabel: 'Pour out',
  });

  const steps = [
    {
      id: 'prebath', name: 'Pre-bath', temp: '106ºF', kind: 'untimed',
      title: 'Pre-bath',
      lines: [
        'Soak the film in 106ºF water. The sheet suggests 1 minute.',
        'Then pour out the water and pour in the developer.',
      ],
      confirm: 'Developer is in. Start',
    },
    bath('developer', 'Developer', '106ºF', devFull),
    {
      id: 'to-blix', name: 'Change to blix', kind: 'change', to: 'blix',
      title: 'Pour out developer',
      lines: ['Save the developer for reuse.', 'Pour in the blix (90–104ºF).'],
      confirm: 'Blix is in. Start',
    },
    bath('blix', 'Blix', '90–104ºF', BLIX_SECONDS),
    {
      id: 'to-wash', name: 'Change to wash', kind: 'change', to: 'wash',
      title: 'Pour out blix',
      lines: ['Save the blix for reuse. The tank lid can come off now.', 'Start the wash water (75–105ºF).'],
      confirm: 'Water is running. Start',
    },
    {
      id: 'wash', name: 'Wash', temp: '75–105ºF', kind: 'timed',
      fullDuration: WASH_SECONDS, duration: WASH_SECONDS, agitateFor: 0, inversions: [],
      restTitle: 'Wash',
      restDetail: 'Running water, or fill and empty the tank 7 times',
      endLabel: 'Wash ends',
    },
  ];

  if (settings.finalRinse) {
    steps.push(
      {
        id: 'to-rinse', name: 'Change to final rinse', kind: 'change', to: 'rinse',
        title: 'Pour out wash',
        lines: ['Pour in the final rinse (room temperature).'],
        confirm: 'Rinse is in. Start',
      },
      {
        id: 'rinse', name: 'Final rinse', temp: 'Room temp', kind: 'timed',
        fullDuration: settings.rinseSeconds, duration: settings.rinseSeconds,
        agitateFor: RINSE_AGITATE_SECONDS, inversions: [],
        endLabel: 'Rinse ends',
      },
    );
  }

  steps.push({
    id: 'dry', name: 'Dry', temp: 'Below 140ºF', kind: 'done',
    title: 'Hang to dry',
    lines: ['Keep the drying temperature below 140ºF.'],
  });
  return steps;
}

/** Every sound a timed step makes, in order. */
export function buildCues(step) {
  const cues = [{ t: 0, type: 'action' }];
  if (step.agitateFor) cues.push({ t: step.agitateFor, type: 'stop' });
  for (const t of step.inversions) {
    cues.push({ t: t - WARN_SECONDS, type: 'warn' }, { t, type: 'action' });
  }
  cues.push({ t: step.duration - WARN_SECONDS, type: 'warn' }, { t: step.duration, type: 'end' });
  return cues.sort((a, b) => a.t - b.t);
}

/** What the person should be doing `t` seconds into a timed step. */
export function phaseAt(step, t) {
  const inversion = step.inversions.find((i) => i > t);
  const next = inversion !== undefined
    ? { at: inversion, label: 'Invert' }
    : { at: step.duration, label: step.endLabel };
  const nextIn = Math.max(0, next.at - t);
  const base = { nextLabel: next.label, nextIn };

  if (nextIn <= WARN_SECONDS) {
    return { ...base, kind: 'ready', title: `${next.label} in ${Math.max(1, Math.ceil(nextIn))}`, detail: 'Get ready' };
  }
  if (t < step.agitateFor) {
    return { ...base, kind: 'act', title: 'Agitate', detail: `Keep going for the first ${step.agitateFor} seconds` };
  }
  if (step.inversions.some((i) => t >= i && t < i + INVERT_SECONDS)) {
    return { ...base, kind: 'act', title: 'Invert ×4', detail: '4 back-and-forth cycles' };
  }
  return {
    ...base,
    kind: 'rest',
    title: step.restTitle ?? 'Let it rest',
    detail: step.restDetail ?? 'No agitation',
  };
}

const dayNumber = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};

export const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);

/** Advice only. Nothing here ever blocks a batch. */
export function warningsFor({ settings, usedRolls, volumeMl, mixedOn, lastUsedOn, today }) {
  const out = [];
  const capacity = capacityRolls(volumeMl);
  const after = usedRolls + rollEquivalents(settings.rolls, settings.exposures);
  if (after > capacity + 1e-9) {
    const over = Math.round((after / capacity - 1) * 100);
    out.push(over <= 50
      ? `This batch goes ${over}% past the recommended capacity. The sheet says 25–50% extra, or even more, is possible within a few days of mixing. Results fade gradually.`
      : `This batch goes ${over}% past the recommended capacity. Test with a small piece of film before risking pictures you care about.`);
  }
  if (settings.push > 0 && usedRolls > 0) {
    out.push('The sheet advises against push processing with reused developer.');
  }
  const age = daysBetween(mixedOn, today);
  if (age > 42) {
    out.push(`The developer was mixed ${age} days ago. The sheet's storage limit is 2–6 weeks. Test it before using it.`);
  } else if (age > 14) {
    out.push(`The developer was mixed ${age} days ago. The sheet gives a storage life of 2–6 weeks.`);
  }
  if (usedRolls > 0 && lastUsedOn && daysBetween(lastUsedOn, today) >= 7) {
    out.push(`This used chemistry has sat for ${daysBetween(lastUsedOn, today)} days. It may have weakened a lot, so try a test strip first.`);
  }
  return out;
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const formatRolls = (n) => String(Math.round(n * 100) / 100);
