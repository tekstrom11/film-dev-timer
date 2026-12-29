import {
  BASE_DEV_SECONDS, PUSH, VOLUMES, WARN_SECONDS, buildSteps, capacityRolls, developerSeconds,
  formatRolls, formatTime, phaseAt, pushFactor, reuseFactor, rollEquivalents, warningsFor,
} from './process.js';
import { Run } from './timer.js';
import { audioReady, keepAwake, play, screenHeld, unlockAudio } from './audio.js';
import {
  freshChemistry, fromFileText, lastUsedOn, load, localDate, save, setUsedRolls, toFileText, usedRolls,
} from './storage.js';

const $ = (id) => document.getElementById(id);
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const plural = (n, word) => `${formatRolls(n)} ${word}${n === 1 ? '' : 's'}`;

function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

// ?speed=20 runs the clock fast, for trying the app out. A saved run remembers its
// speed, so a sped-up test can't be mistaken for a real batch after a reload.
const speed = Math.min(60, Math.max(1, Number(new URLSearchParams(location.search).get('speed')) || 1));
const now = () => Date.now() * speed;

const stored = load();
let { chem, settings } = stored;
let run = stored.run && stored.run.meta?.speed === speed ? new Run(stored.run) : null;
let missedCues = 0;
let storageFailed = false;
let screenHeldAt = Date.now();
let screenNoticeDismissed = false;

function persist() {
  storageFailed = !save({ chem, settings, run: run?.state ?? null });
}

// ---------- dialog ----------

/** Resolves to the chosen button's value, or null if dismissed. */
function ask(title, body, buttons) {
  const dialog = $('dialog');
  $('dialog-title').textContent = title;
  $('dialog-body').textContent = body;
  return new Promise((resolve) => {
    let answer = null;
    $('dialog-buttons').replaceChildren(...buttons.map(({ label, value, style = '' }) => {
      const b = make('button', `btn ${style}`, label);
      b.onclick = () => { answer = value; dialog.close(); };
      return b;
    }));
    dialog.addEventListener('close', () => resolve(answer), { once: true });
    dialog.showModal();
  });
}
const tell = (title, body) => ask(title, body, [{ label: 'OK', value: true, style: 'primary' }]);

// ---------- setup and chemistry ----------

const FIELDS = {
  rolls: { min: 1, max: 20 },
  exposures: { min: 1, max: 40 },
  rinseSeconds: { min: 30, max: 60 },
  pourLead: { min: 0, max: 30 },
  used: { min: 0, max: 500, decimal: true },
};

const readField = (id) => (id === 'used' ? usedRolls(chem) : settings[id]);

function writeField(id, value) {
  const { min, max, decimal } = FIELDS[id];
  if (Number.isFinite(value)) {
    const v = Math.min(max, Math.max(min, decimal ? Math.round(value * 100) / 100 : Math.round(value)));
    if (id === 'used') setUsedRolls(chem, v);
    else settings[id] = v;
    persist();
  }
  renderHome();
}

function renderSegmented(id, options, selected, choose) {
  $(id).replaceChildren(...options.map(({ value, label }) => {
    const b = make('button', '', label);
    b.setAttribute('aria-pressed', value === selected);
    b.onclick = () => { choose(value); persist(); renderHome(); $(id).children[options.findIndex((o) => o.value === value)].focus(); };
    return b;
  }));
}

function renderMeters(upcoming) {
  const used = usedRolls(chem);
  const capacity = capacityRolls(chem.volumeMl);
  const scale = 100 / Math.max(capacity, used + upcoming);
  for (const block of document.querySelectorAll('.meter-block')) {
    const part = (name) => block.querySelector(`[data-meter=${name}]`);
    part('used').textContent = formatRolls(used);
    part('capacity').textContent = `of ${plural(capacity, 'roll')} recommended`;
    block.querySelector('.used').style.width = `${used * scale}%`;
    Object.assign(block.querySelector('.next').style, { left: `${used * scale}%`, width: `${upcoming * scale}%` });
    const limit = block.querySelector('.limit');
    limit.hidden = used + upcoming <= capacity;
    limit.style.left = `${capacity * scale}%`;
    const left = capacity - used - upcoming;
    if (part('left')) {
      part('left').textContent = `This batch adds ${formatRolls(upcoming)}. After it, ${
        left >= 0 ? `${plural(left, 'roll')} left` : `${plural(-left, 'roll')} over the recommended capacity`}.`;
    }
  }
}

function renderHome() {
  const used = usedRolls(chem);
  const { volumeMl } = chem;
  $('dev-time').textContent = formatTime(developerSeconds({ push: settings.push, usedRolls: used, volumeMl }));
  const why = [];
  if (used > 0) why.push(`${formatRolls((reuseFactor(used, volumeMl) - 1) * 100)}% for ${plural(used, 'roll')} already processed`);
  if (settings.push) why.push(`×${pushFactor(settings.push)} for a ${settings.push}-stop push`);
  $('dev-why').textContent = why.length
    ? `${formatTime(BASE_DEV_SECONDS)} standard, plus ${why.join(', then ')}`.replace('plus ×', '×')
    : 'Standard time, fresh developer';

  $('warnings').replaceChildren(...warningsFor({
    settings, usedRolls: used, volumeMl, mixedOn: chem.mixedOn, lastUsedOn: lastUsedOn(chem), today: localDate(),
  }).map((w) => make('li', '', w)));

  for (const id of Object.keys(FIELDS)) $(id).value = formatRolls(readField(id));
  $('finalRinse').checked = settings.finalRinse;
  $('rinse-field').hidden = !settings.finalRinse;
  $('mixedOn').value = chem.mixedOn;
  renderSegmented('push', PUSH.map((p) => ({ value: p.stops, label: p.label })), settings.push, (v) => { settings.push = v; });
  renderSegmented('volume', VOLUMES.map((v) => ({ value: v, label: v < 1000 ? `${v} ml` : `${v / 1000} L` })), volumeMl, (v) => { chem.volumeMl = v; });
  renderMeters(rollEquivalents(settings.rolls, settings.exposures));

  $('history').replaceChildren(...(chem.batches.length ? [...chem.batches].reverse().map((b) => {
    const li = make('li');
    li.append(
      make('span', '', `${b.date}: ${plural(b.rolls, 'roll')}, ${b.exposures} exp.`),
      make('span', '', `${formatTime(b.devSeconds)}${b.push ? `, push +${b.push}` : ''}`),
    );
    return li;
  }) : [make('li', 'muted', 'No batches yet with this chemistry.')]));
}

function showTab(tab) {
  $('home').dataset.tab = tab;
  for (const b of document.querySelectorAll('[data-tab-button]')) b.setAttribute('aria-pressed', b.dataset.tabButton === tab);
}

async function saveFile() {
  const name = `cs2-chemistry-${localDate()}.json`;
  const file = new File([toFileText(chem)], name, { type: 'application/json' });
  // The share sheet is how iPhone and iPad save to Files or AirDrop.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  const a = make('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

async function loadFile(file) {
  let next;
  try {
    if (file.size > 1_000_000) throw new Error("This isn't a chemistry file from this app.");
    next = fromFileText(await file.text());
  } catch (err) {
    await tell("Couldn't load that file", `${err.message}\nYour current chemistry record hasn't changed.`);
    return;
  }
  const describe = (c) => `${plural(usedRolls(c), 'roll')} processed, ${c.volumeMl} ml, mixed ${c.mixedOn}`;
  const ok = await ask('Load this chemistry?', `From the file: ${describe(next)}.\n\nThis replaces: ${describe(chem)}.`, [
    { label: 'Load it', value: true, style: 'primary' },
    { label: 'Cancel', value: false },
  ]);
  if (!ok) return;
  chem = next;
  persist();
  renderHome();
}

for (const b of document.querySelectorAll('[data-tab-button]')) b.onclick = () => showTab(b.dataset.tabButton);
for (const b of document.querySelectorAll('[data-step]')) {
  const [id, by] = b.dataset.step.split(':');
  b.onclick = () => {
    // Exposures move between the lengths film is sold in: 12, 24, 36.
    const next = id === 'exposures'
      ? Math.min(36, Math.max(12, (by > 0 ? Math.floor(readField(id) / 12) + 1 : Math.ceil(readField(id) / 12) - 1) * 12))
      : readField(id) + Number(by);
    writeField(id, next);
  };
}
for (const id of Object.keys(FIELDS)) {
  $(id).onchange = (e) => writeField(id, e.target.value.trim() === '' ? NaN : Number(e.target.value.replace(',', '.')));
  $(id).onfocus = (e) => e.target.select();
}
$('finalRinse').onchange = (e) => { settings.finalRinse = e.target.checked; persist(); renderHome(); };
$('mixedOn').onchange = (e) => { if (e.target.value) { chem.mixedOn = e.target.value; persist(); } renderHome(); };
$('save-file').onclick = saveFile;
$('done-save').onclick = saveFile;
$('load-file').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const [file] = e.target.files;
  if (file) await loadFile(file);
  e.target.value = ''; // so the same file can be chosen again
};
$('new-chem').onclick = async () => {
  const ok = await ask('Start fresh chemistry?', `This clears the record of ${plural(usedRolls(chem), 'roll')} processed and sets the mixing date to today. Save the file first if you want to keep it.`, [
    { label: 'Start fresh', value: true, style: 'primary' },
    { label: 'Cancel', value: false },
  ]);
  if (ok) { chem = freshChemistry(chem.volumeMl); persist(); renderHome(); }
};
$('test-sound').onclick = async () => {
  await unlockAudio();
  play('warn');
  setTimeout(() => play('action'), 1000);
  if (!audioReady()) $('sound-note').textContent = "This browser didn't allow sound. Reload the page and try again.";
};
$('start').onclick = async () => {
  unlockAudio();
  const used = usedRolls(chem);
  const steps = buildSteps(settings, { usedRolls: used, volumeMl: chem.volumeMl });
  run = Run.create(steps, {
    speed,
    batch: {
      id: `${Date.now()}`, date: localDate(), rolls: settings.rolls, exposures: settings.exposures, push: settings.push,
      devSeconds: developerSeconds({ push: settings.push, usedRolls: used, volumeMl: chem.volumeMl }),
    },
  }, now());
  persist();
  openRun();
};

// ---------- running a batch ----------

const batchCounted = () => chem.batches.some((b) => b.id === run.state.meta.batch.id);

function openRun() {
  $('home').hidden = true;
  $('run').hidden = false;
  missedCues = 0;
  screenHeldAt = Date.now();
  keepAwake(true);
  buildTimeline();
  enterStep();
}

function closeRun() {
  run = null;
  persist();
  keepAwake(false);
  $('run').hidden = true;
  $('home').hidden = false;
  showTab('batch');
  renderHome();
  scrollTo(0, 0);
}

const SHORT = { prebath: 'Pre', developer: 'Dev', blix: 'Blix', wash: 'Wash', rinse: 'Rinse', dry: 'Dry' };

function buildTimeline() {
  $('timeline').replaceChildren(...run.state.steps.map((s) => {
    const el = make('div', { done: 'end-cap' }[s.kind] ?? s.kind);
    el.dataset.stepId = s.id;
    if (s.kind === 'change') return el;
    const bar = make('div', 'bar');
    bar.append(make('div', 'fill'));
    if (s.kind === 'timed') {
      el.style.flex = `${s.duration} 1 0`;
      for (const t of s.inversions) {
        const tick = make('i', 'tick');
        tick.style.left = `${(t / s.duration) * 100}%`;
        bar.append(tick);
      }
    }
    el.append(bar, make('span', 'name', SHORT[s.id]));
    return el;
  }));
  $('step-list').replaceChildren(...run.state.steps.filter((s) => s.kind !== 'change').map((s) => {
    const li = make('li');
    li.dataset.stepId = s.id;
    li.append(make('span', '', s.name), make('span', '', s.kind === 'timed' ? formatTime(s.duration) : s.kind === 'untimed' ? 'Untimed' : ''));
    return li;
  }));
}

/** Everything that changes only when the step does. */
function enterStep() {
  const { step } = run;
  const { index, steps } = run.state;
  $('run').dataset.stepId = step.id;
  $('step-name').textContent = step.name;
  $('step-temp').textContent = step.temp ?? '';
  const timed = step.kind === 'timed';
  $('confirm').hidden = timed;
  $('confirm').textContent = step.kind === 'done' ? 'Finish' : step.confirm ?? '';
  $('done-save').hidden = step.kind !== 'done';
  $('detail').hidden = $('next').hidden = !timed;
  $('clock').hidden = step.kind === 'done';
  $('lines').hidden = timed;
  $('pause').disabled = $('skip').disabled = !timed;
  $('controls').hidden = step.kind === 'done';

  const lines = [...(step.lines ?? [])];
  if (step.id === 'prebath') lines.push('No water bath? Warm the developer to 108ºF.');
  if (step.kind === 'done') {
    const nextDev = developerSeconds({ usedRolls: usedRolls(chem), volumeMl: chem.volumeMl });
    lines.push(`Chemistry used: ${formatRolls(usedRolls(chem))} of ${plural(capacityRolls(chem.volumeMl), 'roll')}.`,
      `Next batch, developer time without a push: ${formatTime(nextDev)}.`);
  }
  $('lines').replaceChildren(...lines.map((l) => make('li', '', l)));

  [...$('timeline').children].forEach((el, i) => {
    el.classList.toggle('past', i < index);
    el.classList.toggle('current', i === index);
    const fill = el.querySelector('.fill');
    if (fill) fill.style.width = i < index || step.kind === 'done' ? '100%' : '0%';
  });
  for (const li of $('step-list').children) {
    const i = steps.findIndex((s) => s.id === li.dataset.stepId);
    li.className = i < index ? 'past' : i === index ? 'current' : '';
  }
  renderMeters(batchCounted() ? 0 : rollEquivalents(run.state.meta.batch.rolls, run.state.meta.batch.exposures));
  renderRun();
}

function renderRun() {
  const { step, paused } = run;
  const t = run.elapsed(now());
  let kind = 'wait';
  let { title } = step;

  if (step.kind === 'timed') {
    const phase = phaseAt(step, t);
    ({ kind, title } = phase);
    let { detail } = phase;
    if (paused) {
      kind = 'paused';
      title = 'Paused';
      detail = 'The chemistry keeps working while the timer is stopped';
    }
    setText($('detail'), detail);
    setText($('clock'), formatTime(Math.ceil(step.duration - t)));
    setText($('next'), kind === 'ready' ? 'left in this step' : `${phase.nextLabel} in ${formatTime(Math.ceil(phase.nextIn))}`);
    $('timeline').children[run.state.index].querySelector('.fill').style.width = `${Math.min(100, (t / step.duration) * 100)}%`;
    setText($('live'), kind === 'ready' ? `${phase.nextLabel} in ${WARN_SECONDS} seconds` : title);
  } else {
    if (step.kind === 'done') kind = 'done';
    setText($('clock'), `${step.kind === 'untimed' ? 'Soaking for' : 'Waiting for'} ${formatTime(Math.floor(t))}`);
    setText($('live'), title);
  }
  setText($('title'), title);
  setText($('pause'), paused ? 'Resume' : 'Pause');
  if ($('stage').dataset.kind !== kind) $('stage').dataset.kind = kind;
  renderNotice();
}

function renderNotice() {
  if (screenHeld() || run.done) screenHeldAt = Date.now();
  let text = '';
  if (!run.done && !audioReady()) text = 'Sound is off. Tap here to turn it on.';
  else if (missedCues) text = `${missedCues} sound${missedCues === 1 ? '' : 's'} missed while the app was in the background. The time shown is correct. Tap to dismiss.`;
  else if (storageFailed) text = "This browser isn't saving your progress. Save the chemistry file when you finish.";
  else if (!screenNoticeDismissed && Date.now() - screenHeldAt > 3000) text = "Can't keep the screen on. In Settings, set Auto-Lock to Never and turn off Low Power Mode. Tap to dismiss.";
  $('notice').hidden = !text;
  setText($('notice'), text);
}

function flash(cue) {
  const el = $('flash');
  el.dataset.cue = cue;
  el.classList.remove('go');
  void el.offsetWidth; // restart the animation
  el.classList.add('go');
}

function tick() {
  if (!run) return;
  const before = run.state.index;
  const { cues, missed, advanced } = run.tick(now(), 1.5 * speed);
  missedCues += missed;
  if (cues.length) {
    const cue = cues.at(-1);
    play(cue);
    flash(cue);
  }
  if (cues.length || missed || advanced) persist();
  if (run.state.index !== before) enterStep();
  else renderRun();
}

$('confirm').onclick = () => {
  unlockAudio();
  if (run.done) { closeRun(); return; }
  if (run.step.id === 'prebath' && !batchCounted()) chem.batches.push(run.state.meta.batch);
  run.confirm(now());
  persist();
  enterStep();
};
$('pause').onclick = () => {
  if (run.paused) run.resume(now());
  else run.pause(now());
  persist();
  renderRun();
};
$('skip').onclick = async () => {
  const { index } = run.state;
  const ok = await ask(`Skip the rest of ${run.step.name.toLowerCase()}?`, 'The timer keeps running until you choose.', [
    { label: 'Skip it', value: true, style: 'danger' },
    { label: 'Keep going', value: false, style: 'primary' },
  ]);
  if (!ok || run?.state.index !== index) return; // the step may have ended by itself meanwhile
  run.skip(now());
  persist();
  enterStep();
};
$('end').onclick = async () => {
  const inDeveloper = run.step.id === 'developer';
  const counted = batchCounted();
  const keep = { label: 'Keep going', value: null, style: 'primary' };
  const answer = inDeveloper
    ? await ask('End this batch?', 'Did the developer touch film? If so, count it, so the next batch gets the right time.', [
      { label: 'End and count it', value: 'end', style: 'danger' },
      { label: "End, don't count it", value: 'discard', style: 'danger' },
      keep,
    ])
    : await ask('End this batch?', counted ? 'Its chemistry use has already been counted and will stay counted.' : 'Nothing has been counted against your chemistry yet.', [
      { label: 'End batch', value: 'end', style: 'danger' },
      keep,
    ]);
  if (!answer) return;
  if (answer === 'discard') chem.batches = chem.batches.filter((b) => b.id !== run.state.meta.batch.id);
  closeRun();
};
$('notice').onclick = () => {
  if (!audioReady()) unlockAudio();
  else if (missedCues) missedCues = 0;
  else screenNoticeDismissed = true;
  renderRun();
};

setInterval(tick, 100);
document.addEventListener('visibilitychange', () => {
  screenHeldAt = Date.now();
  if (document.visibilityState === 'visible') { if (audioReady() === false) unlockAudio(); tick(); }
});

// ---------- start up ----------

showTab('batch');
renderHome();
if (run) openRun();
else $('home').hidden = false;

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const offer = () => {
      if (!reg.waiting || !navigator.serviceWorker.controller) return;
      $('update').hidden = false;
      $('update').onclick = () => {
        navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
        reg.waiting.postMessage('activate');
      };
    };
    offer();
    reg.addEventListener('updatefound', () => {
      reg.installing?.addEventListener('statechange', offer);
    });
  }).catch(() => { /* works without it, just not offline */ });
}
