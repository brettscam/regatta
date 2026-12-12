import { R2D } from '@slack-tide/sim';
import { icon, type IconId } from '../ui/icons';
import type { AboardContext, Feature } from './feature';
import { TIP_STORE } from './tipRules';

/** Where it is remembered that this device has had the card. */
export const PRIMER_STORE = 'regatta.primer';
/** Real seconds into the sail before the card comes up: long enough to have looked at the boat first. */
const WAIT = 4;
/** Real seconds it stays if nothing at all is pressed. */
const STAY = 150;
/** Real seconds it stays once all four have been done. */
const DONE_FOR = 3.5;

/** The four things on the card. */
export type PrimerStep = 'steer' | 'sheets' | 'tack' | 'pilot';
export const PRIMER_STEPS: PrimerStep[] = ['steer', 'sheets', 'tack', 'pilot'];

/** Which of the four a key does, by KeyboardEvent.code. Null for a key that is not on the card: pressing one of those closes it. */
export function primerStep(code: string): PrimerStep | null {
  if (code === 'KeyA' || code === 'KeyD' || code === 'ArrowLeft' || code === 'ArrowRight') return 'steer';
  if (code === 'KeyW' || code === 'KeyS' || code === 'KeyQ' || code === 'KeyE') return 'sheets';
  if (code === 'KeyT') return 'tack';
  if (code === 'KeyP') return 'pilot';
  return null;
}

/**
 * Whether the card is for this sail: a device that has never had it and never been given a tip, on its first sail,
 * in a boat with sails, without the lesson (which teaches the same four things one at a time) and not in a race.
 */
export function primerDue(c: { seen: boolean; tips: boolean; sails: number; power: boolean; lesson: boolean; racing: boolean }): boolean {
  return !c.seen && !c.tips && c.sails <= 1 && !c.power && !c.lesson && !c.racing;
}

function saved(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

const ROWS: Array<{ step: PrimerStep; name: string; what: string; keys: Array<{ icon?: IconId; cap: string }> }> = [
  { step: 'steer', name: 'Steer', what: 'left and right', keys: [{ icon: 'steer', cap: 'A' }, { cap: 'D' }] },
  { step: 'sheets', name: 'Mainsail', what: 'W pulls it in, S lets it out. Q and E do the jib', keys: [{ icon: 'mainIn', cap: 'W' }, { icon: 'mainOut', cap: 'S' }] },
  { step: 'tack', name: 'Tack', what: 'turn through the wind', keys: [{ icon: 'tack', cap: 'T' }] },
  { step: 'pilot', name: 'Autopilot', what: 'she sails herself', keys: [{ icon: 'pilot', cap: 'P' }] },
];

/** The boat from above, bow up, in the icons' own line. The wind, the boom and the jib are turned to match the real ones. */
const DIAGRAM = `<svg class="primer-boat" viewBox="4 8 142 156" width="146" height="160" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Your boat from above, with the wind and her two sails as they are now">
  <path class="f" d="M75 26c15 20 21 45 20 73l-5 41H60l-5-41c-1-28 5-53 20-73z"/>
  <g data-part="steer" class="f"><circle cx="75" cy="124" r="7"/><path d="M75 114v20M65 124h20"/></g>
  <g data-part="jib"><path d="M75 28c3 13 4 26 3 40"/></g>
  <g data-part="boom"><path d="M75 68v50"/></g>
  <circle cx="75" cy="68" r="2.2"/>
  <g data-part="wind" class="wind"><path d="M75 20v26M66.5 37.5l8.5 8.5 8.5-8.5"/></g>
</svg>`;

/**
 * "How she sails": one compact card on a brand-new device's first sail. The boat from above with the wind's arrow
 * and her sails as they really are, and the four things to press: steer, the sheets, tack, and P for the pilot.
 * Each is ticked as it is done. It goes when all four have been, at any other key, or at its Close button, and is
 * never shown again on the device. Nothing on it is a control: the keys are.
 *
 * It is the first thing of the first minute and keeps the rest back while it is up: the key strip waits for it
 * (`cheat.ts`), and so do the pop-up tips (`tips.ts`), whose first two it stands in for. Someone who takes the
 * lesson does not get it: the lesson teaches the same four, one at a time.
 */
export class Primer implements Feature {
  readonly id = 'primer';
  private el: HTMLElement | null = null;
  /** Not yet decided, or up now: the key strip waits while this is true. */
  private waiting = true;
  private clock = 0;
  private left = STAY;
  private readonly done = new Set<PrimerStep>();
  private parts: Record<string, SVGElement | null> = {};

  constructor(private readonly ctx: AboardContext) {
    // Decided once, before anything else this sail writes to the tips' memory.
    if (saved(PRIMER_STORE) || saved(TIP_STORE) || ctx.sim.boat.power) this.waiting = false;
  }

  /** True until the card has been and gone, or it is known that this sail gets none. */
  pending(): boolean {
    return this.waiting;
  }

  update(dt: number): void {
    if (!this.waiting) return;
    this.clock += dt;
    if (!this.el) {
      if (this.clock < WAIT) return;
      const race = this.ctx.race;
      const lesson = document.getElementById('coach');
      const due = primerDue({
        seen: false, tips: false, sails: this.ctx.logbook.totals.sails, power: !!this.ctx.sim.boat.power,
        lesson: !!lesson && !lesson.hidden, racing: !!race && race.call !== null,
      });
      // The lesson stands in for it for good. A first sail that begins in a race leaves it for the next.
      if (!due) return this.close(!!lesson && !lesson.hidden);
      this.open();
    }
    // A race has been joined: nothing in the way of the start.
    if (this.ctx.race && this.ctx.race.call !== null) return this.close(true);
    this.left -= dt;
    if (this.left <= 0) return this.close(true);
    this.turn();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, true);
    this.el?.remove();
    this.el = null;
  }

  private open(): void {
    const el = this.el = document.createElement('aside');
    el.id = 'primer';
    el.className = 'hud primer';
    el.setAttribute('aria-label', 'How she sails');
    const rows = ROWS.map((r) => `<li data-step="${r.step}"><span class="caps">${r.keys.map((k) => `${k.icon ? icon(k.icon, 20) : ''}<kbd>${k.cap}</kbd>`).join('')}</span><span class="what"><b>${r.name}</b>${r.what}</span><span class="tick" aria-hidden="true"></span></li>`).join('');
    el.innerHTML = `${DIAGRAM}<div class="primer-side"><header><b>How she sails</b><span>The gold arrow is the wind. Try each key.</span></header><ul>${rows}</ul><footer><span data-note>The wind cannot push her straight into it: sail across it, and tack to get upwind.</span><button type="button" data-act="close">Close</button></footer></div>`;
    for (const name of ['jib', 'boom', 'wind', 'steer']) this.parts[name] = el.querySelector<SVGElement>(`[data-part="${name}"]`);
    el.addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('button')) return;
      this.close(true);
      this.ctx.stage.canvas.focus();
    });
    // A click on the card is not a click on the sea.
    for (const type of ['pointerdown', 'mousedown', 'wheel', 'touchstart']) el.addEventListener(type, (e) => e.stopPropagation());
    document.body.appendChild(el);
    window.addEventListener('keydown', this.onKey, true);
    this.turn();
  }

  /** Take it down. `forGood` remembers on the device that it has been had. */
  private close(forGood: boolean): void {
    this.waiting = false;
    if (forGood) {
      try {
        localStorage.setItem(PRIMER_STORE, '1');
      } catch { /* not remembered: it is still not shown twice in one sail */ }
    }
    this.dispose();
  }

  /** The keys are only watched, never taken: A still steers. */
  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.el || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^(Shift|Control|Alt|Meta|CapsLock|Tab)/.test(e.code)) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? '')) return;
    const step = e.shiftKey ? null : primerStep(e.code);
    if (!step) return this.close(true);
    this.flash(step === 'steer' ? 'steer' : step === 'sheets' ? (e.code === 'KeyQ' || e.code === 'KeyE' ? 'jib' : 'boom') : '');
    if (this.done.has(step)) return;
    this.done.add(step);
    this.el.querySelector(`[data-step="${step}"]`)?.classList.add('done');
    if (this.done.size < PRIMER_STEPS.length) return;
    // Followed: a moment to see the last tick, then away.
    this.el.classList.add('done');
    const note = this.el.querySelector('[data-note]');
    if (note) note.textContent = 'That is the boat. Press / for the main keys, B for all of them.';
    this.left = Math.min(this.left, DONE_FOR);
  };

  /** Light the part of the drawing a key has just moved, so the line on the card is known for the sail on the boat. */
  private flash(part: string): void {
    const el = this.parts[part];
    if (!el) return;
    el.classList.add('lit');
    window.setTimeout(() => el.classList.remove('lit'), 1400);
  }

  /** Turn the wind's arrow and the two sails to where they really are. Bow up, so starboard is to the right. */
  private turn(): void {
    const { state: s, out: o } = this.ctx.sim;
    this.parts.wind?.setAttribute('transform', `rotate(${(o.twa * R2D).toFixed(1)} 75 86)`);
    // A sail out to starboard swings toward the right of the page: anticlockwise for a line that points aft.
    this.parts.boom?.setAttribute('transform', `rotate(${(-s.boomAngle * R2D).toFixed(1)} 75 68)`);
    this.parts.jib?.setAttribute('transform', `rotate(${(-s.jibAngle * R2D).toFixed(1)} 75 28)`);
  }
}
