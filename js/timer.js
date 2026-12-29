import { buildCues } from './process.js';

const REMIND_EVERY = 8; // seconds between reminders while a chemical change is waiting
const REMINDERS = 2; // with the end-of-step tone that makes three signals, then quiet

/**
 * One batch in progress. State is plain JSON holding timestamps rather than a
 * running count, so it can't drift and it survives a reload. Every method takes
 * the current time in ms.
 */
export class Run {
  constructor(state) {
    this.state = state;
  }

  static create(steps, meta, now) {
    return new Run({ steps, meta, index: 0, stepStart: now, pausedAt: null, heard: -1 });
  }

  get step() { return this.state.steps[this.state.index]; }
  get paused() { return this.state.pausedAt !== null; }
  get done() { return this.step.kind === 'done'; }

  elapsed(now) {
    return Math.max(0, ((this.state.pausedAt ?? now) - this.state.stepStart) / 1000);
  }

  #enter(index, at) {
    Object.assign(this.state, { index, stepStart: at, pausedAt: null, heard: -1 });
    // Pour-out has just been signalled, so the first reminder comes one interval later.
    if (this.step.kind === 'change') this.state.heard = 0;
  }

  /**
   * Move time forward. Returns the cues to sound now. Cues more than
   * `staleAfter` seconds old are counted as missed instead of played late.
   */
  tick(now, staleAfter = 1.5) {
    const result = { cues: [], missed: 0, advanced: false };
    if (this.paused || this.done || this.step.kind === 'untimed') return result;

    const elapsed = this.elapsed(now);

    if (this.step.kind === 'change') {
      const count = Math.min(REMINDERS, Math.floor(elapsed / REMIND_EVERY));
      if (count > this.state.heard) {
        this.state.heard = count;
        result.cues.push('remind');
      }
      return result;
    }

    for (const cue of buildCues(this.step)) {
      if (cue.t <= this.state.heard || cue.t > elapsed) continue;
      if (elapsed - cue.t > staleAfter) result.missed += 1;
      else result.cues.push(cue.type);
    }
    this.state.heard = elapsed;

    if (elapsed >= this.step.duration) {
      // The next step begins when this one was due to end, not when we noticed.
      this.#enter(this.state.index + 1, this.state.stepStart + this.step.duration * 1000);
      result.advanced = true;
    }
    return result;
  }

  /** The person says the pre-bath or chemical change is finished. */
  confirm(now) {
    if (this.step.kind === 'untimed' || this.step.kind === 'change') this.#enter(this.state.index + 1, now);
  }

  skip(now) {
    if (this.step.kind === 'timed') this.#enter(this.state.index + 1, now);
  }

  pause(now) {
    if (this.step.kind === 'timed' && !this.paused) this.state.pausedAt = now;
  }

  resume(now) {
    if (!this.paused) return;
    this.state.stepStart += now - this.state.pausedAt;
    this.state.pausedAt = null;
  }
}
