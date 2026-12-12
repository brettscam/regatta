import { KT } from '@slack-tide/sim';
import { track } from '../net/platform';
import { aboard, deviceNow, moment, type SailLook } from '../usage/client';
import { SAILING_KEYS, controlId, keyId, type KeyPlace } from '../usage/keys';
import { lastState } from '../usage/rules';
import type { AboardContext, Feature } from './feature';

/** How often the sail is looked at, real seconds. */
const TICK = 0.5;
/** A first report soon after casting off, then one a minute. */
const FIRST_BEAT = 15;
const BEAT = 60;

/**
 * Usage recording aboard, on the website only (`index.ts` leaves it out of every other build). It only reads the sim
 * and the session: a report a minute of how the sail stands, the first use of each documented key, and the moments
 * worth knowing about (aground, knocked down, a race joined). Nothing here changes the game, takes a key or shows
 * anything, and nothing a player types is ever read. See `usage/rules.ts` for what an event may carry.
 */
export class Usage implements Feature {
  readonly id = 'usage';
  private acc = 0;
  /** Real seconds aboard, metres sailed, and the fastest she has gone since the last report. */
  private seconds = 0;
  private metres = 0;
  private maxKt = 0;
  private nextBeat = FIRST_BEAT;
  private x: number;
  private y: number;
  private readonly since = new Set<string>();
  private readonly ever = new Set<string>();
  private sailingKeys = 0;

  private aground = false;
  private capsizes: number;
  private knockdowns: number;
  private raceId: string | null = null;
  private raceStarted = false;
  private raceFinished = false;
  private place: KeyPlace = 'boat';
  private tx = false;
  private radio = { n: 0, s: 0 };
  private last = performance.now();

  constructor(private readonly ctx: AboardContext) {
    const s = ctx.sim.state;
    this.x = s.x;
    this.y = s.y;
    this.capsizes = s.capsizes;
    this.knockdowns = s.knockdowns;
    window.addEventListener('keydown', this.onKey, true);
    aboard(() => this.look());
  }

  /** A part of the boat was worked, by a key or by the pointer on the wheel, the boom or a winch. */
  control(control: string): void {
    const id = controlId(control);
    if (id) this.used(id);
  }

  update(): void {
    // The wall clock, not the frame's: a slow machine's frames are counted short. A gap is a hidden tab.
    const now = performance.now();
    const dt = Math.min(5, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.seconds += dt;
    if (this.tx) this.radio.s += dt;
    this.acc += dt;
    if (this.acc < TICK) return;
    this.acc = 0;
    try {
      this.watch();
      if (this.seconds >= this.nextBeat) this.beat();
    } catch { /* recording never gets in the game's way */ }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, true);
    aboard(null);
  }

  // ---- keys --------------------------------------------------------------------------------------

  /** Which documented key was pressed. Typing is never looked at, and nor is anything while the board is open. */
  private readonly onKey = (e: KeyboardEvent): void => {
    try {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName ?? '') || t?.isContentEditable) return;
      if (e.code !== 'KeyB' && document.getElementById('board')?.hidden === false) return;
      const id = keyId(e.code, e.shiftKey, this.place);
      if (!id) return;
      this.used(id);
      if (id === 'tow' && this.ctx.sim.out.aground) moment('tow');
    } catch { /* never the game's trouble */ }
  };

  private used(id: string): void {
    this.since.add(id);
    if (SAILING_KEYS.has(id)) this.sailingKeys++;
    if (this.ever.has(id)) return;
    this.ever.add(id);
    track('first', { id, s: Math.round(this.seconds) });
  }

  // ---- the sail ----------------------------------------------------------------------------------

  private away(id: string): boolean {
    return !!this.ctx.feature(id)?.focus?.();
  }

  private watch(): void {
    const { sim, race } = this.ctx;
    const s = sim.state;
    const o = sim.out;

    // Metres over the ground. A tow, or being put on a start line, is not sailing.
    const d = Math.hypot(s.x - this.x, s.y - this.y);
    if (d < 150) this.metres += d;
    this.x = s.x;
    this.y = s.y;
    this.maxKt = Math.max(this.maxKt, o.sog / KT);

    if (o.aground && !this.aground) moment('aground', { s: Math.round(this.seconds) });
    this.aground = o.aground;
    if (s.capsizes > this.capsizes) moment('capsize', { s: Math.round(this.seconds) });
    else if (s.knockdowns > this.knockdowns) moment('knockdown', { s: Math.round(this.seconds), wind: Math.round(o.tws / KT) });
    this.capsizes = s.capsizes;
    this.knockdowns = s.knockdowns;

    const place: KeyPlace = this.away('dive') ? 'diving' : this.away('ashore') ? 'ashore' : this.away('kayak') ? 'tender' : 'boat';
    if (place !== this.place && place !== 'boat') moment(place === 'diving' ? 'dive' : place === 'ashore' ? 'ashore' : 'tender');
    this.place = place;

    const call = race?.call ?? null;
    if (race && call && call.id !== this.raceId) {
      this.raceId = call.id;
      this.raceStarted = race.started;
      this.raceFinished = race.finish !== null;
      moment('race-join', { late: race.started, co: this.ctx.company().length, pace: race.pacers.length });
    } else if (race && call) {
      if (race.started && !this.raceStarted) moment('race-start', { co: this.ctx.company().length });
      if (race.finish !== null && !this.raceFinished) moment('race-finish', { s: Math.round(race.finish) });
      this.raceStarted = race.started;
      this.raceFinished = race.finish !== null;
    } else if (this.raceId !== null) {
      if (!this.raceFinished) moment('race-abandon', { started: this.raceStarted });
      this.raceId = null;
    }

    // The radio: how often she keyed up and for how long. Never what was said.
    const tx = (this.ctx.feature('radio') as { onAir?: () => { tx: boolean } } | undefined)?.onAir?.().tx ?? false;
    if (tx && !this.tx) this.radio.n++;
    this.tx = tx;
  }

  private look(): SailLook {
    const { sim, race } = this.ctx;
    const s = sim.state;
    const o = sim.out;
    return {
      aboard: this.seconds, metres: this.metres, keys: this.sailingKeys,
      aground: o.aground, capsized: o.knockedDown || s.knock > 0.05, inIrons: o.inIrons, holed: s.damage >= 1,
      racing: !!race && race.call !== null && race.finish === null, held: s.hold !== 'none',
      tender: this.place === 'tender', diving: this.place === 'diving', ashore: this.place === 'ashore',
    };
  }

  private beat(): void {
    this.nextBeat = this.seconds < BEAT ? BEAT : this.seconds + BEAT;
    const { sim, stage } = this.ctx;
    const l = this.look();
    const level = sim.state.helmMode === 'hand' ? 0 : sim.state.crewTrim ? 2 : 1;
    track('beat', {
      s: Math.round(this.seconds), m: Math.round(this.metres), mx: this.maxKt, w: stage.course.id, b: sim.boat.id,
      st: lastState({ ...l, where: 'sail', device: deviceNow(), page: this.seconds }),
      ag: l.aground, hd: l.held, rc: l.racing, pl: level, en: sim.state.engineOn, td: l.tender, dv: l.diving, as: l.ashore,
      co: this.ctx.company().length, k: [...this.since],
    });
    this.since.clear();
    this.maxKt = 0;
    if (this.radio.n > 0) moment('radio', { n: this.radio.n, s: Math.round(this.radio.s) });
    this.radio = { n: 0, s: 0 };
  }
}
