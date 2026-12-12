import { R2D, type Sim } from '@slack-tide/sim';
import type { Passage } from '../ui/passage';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export type PilotMode = 'heading' | 'wind' | 'route';

const MODE_NAME: Record<PilotMode, string> = { heading: 'heading', wind: 'wind angle', route: 'route' };
const ORDER: PilotMode[] = ['heading', 'wind', 'route'];
/** The same for a boat with no sails. */
const POWER_ORDER: PilotMode[] = ['heading', 'route'];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const deg3 = (rad: number) => String(Math.round(((rad * R2D) % 360 + 360) % 360) % 360).padStart(3, '0');

export interface PilotHooks {
  /** A passing remark: the pilot did something the player asked for. */
  say(text: string): void;
  /** Something that needs the player. */
  alarm(text: string): void;
  /** The race she is racing now, after the gun and before her finish, or null. Full pilot is rationed in a race. */
  racing?(): string | null;
  /**
   * A boat being followed (`aboard/company.ts`): the point to steer for, a little astern of her, with her name, course
   * and speed. While there is one, route mode steers for it instead of the next mark on the chart.
   */
  follow?(): FollowTarget | null;
}

export interface FollowTarget { name: string; x: number; y: number; cog: number; sog: number }

/** The followed point has to move this far before the pilot is given it again: each time resets its steering. */
const FOLLOW_SLACK = 40;
/** Inside this of the point astern of a moving boat, the pilot stops chasing the point and holds her course instead. */
const ON_STATION = 60;
/** And goes back to steering for the point when it has drifted this far off. */
const OFF_STATION = 200;
/** Or when she has run this far ahead of it: she is the faster boat, and turns back rather than sail up the other's stern. */
const OVERRUN = 50;
/** Up with a stopped boat inside this: the pilot stops there. */
const ARRIVED = 90;

/** Seconds of full pilot, steering and trimming, a boat may use in one race from the gun. Steering alone is unlimited. */
export const FULL_PILOT_IN_RACE = 180;

/**
 * Two levels of autopilot. Partial: it steers and the sheets are hers, so a badly trimmed boat stays slow. Full: it steers
 * and the crew trims, the boat sailing herself. P steps off, partial, full, off. In a race, full is rationed from the gun.
 */
export type PilotLevel = 'partial' | 'full';

/**
 * The autopilot as the player meets it: engage or release, pick what it holds, and hear what it is doing.
 * The steering itself lives in the sim. With the pilot on, the crew trims the sails, so the boat sails herself.
 */
export class Pilot {
  /** What the pilot will hold when engaged. */
  mode: PilotMode = 'wind';
  private wasEngaged = false;
  private turns = 0;
  private trips = 0;
  /** Full pilot used in the race now being sailed, and which race that is. */
  private raceId: string | null = null;
  private used = 0;
  private lastT = 0;
  /** True while following a boat and close enough astern of her to hold her course, not steer for a point. */
  private station = false;

  constructor(private readonly sim: Sim, private readonly passage: Passage, private readonly hooks: PilotHooks) {
    // With no sails there is no wind angle to hold. She is steered for her next mark, or on a heading when she has none.
    if (sim.boat.power) this.mode = 'route';
    this.turns = sim.state.routeTurns;
    this.trips = sim.state.pilotTrips;
    this.wasEngaged = this.engaged;
    this.lastT = sim.state.t;
    if (this.engaged) {
      this.mode = sim.state.helmMode as PilotMode;
      sim.setCrewTrim(true);
    }
  }

  /** Which level is on: full when the crew is trimming, partial when she steers and the sheets are the player's. */
  get level(): PilotLevel | null {
    if (!this.engaged) return null;
    return this.sim.state.crewTrim ? 'full' : 'partial';
  }

  /** Seconds of full pilot left in this race, or null outside a race. */
  fullLeft(): number | null {
    const id = this.hooks.racing?.() ?? null;
    if (!id) return null;
    return Math.max(0, FULL_PILOT_IN_RACE - (id === this.raceId ? this.used : 0));
  }

  /** Whether full pilot may be used now. Says why not, when asked to speak. */
  private fullAllowed(speak: boolean): boolean {
    const left = this.fullLeft();
    if (left === null || left > 0) return true;
    if (speak) this.hooks.say('Full pilot is used up for this race. The pilot steers; the sheets are yours');
    return false;
  }

  get engaged(): boolean {
    return this.sim.state.helmMode !== 'hand';
  }

  /**
   * True aboard a boat with no sails (`boat.power`). Her pilot has one level, because there is nothing for a crew to
   * trim, and two things it can hold, a heading or a route: a wind angle means nothing to her.
   */
  private get sailless(): boolean {
    return !!this.sim.boat.power;
  }

  /** What the pilot can hold in this boat, in the order Shift+P steps through them. */
  private get order(): PilotMode[] {
    return this.sailless ? POWER_ORDER : ORDER;
  }

  private following(): FollowTarget | null {
    return this.hooks.follow?.() ?? null;
  }

  private nextMark(): { name: string; x: number; y: number } | null {
    return this.following() ?? this.passage.marks[this.passage.nextIndex] ?? null;
  }

  /** At anchor or made fast there is nothing to steer. Says so, and returns true, rather than pretend to engage. */
  private heldFast(): boolean {
    const hold = this.sim.state.hold;
    if (hold === 'none') return false;
    this.hooks.say(hold === 'anchor'
      ? 'She is at anchor, so there is nothing for the pilot to steer. X weighs anchor'
      : 'She is made fast, so there is nothing for the pilot to steer. X lets her go');
    return true;
  }

  /** P: off, then steering only, then steering and trimming, then off. */
  toggle(): void {
    if (this.heldFast()) return;
    if (!this.engaged) {
      this.engage(this.mode, true, 'partial');
    } else if (!this.sailless && this.level === 'partial' && this.fullAllowed(true)) {
      this.sim.setCrewTrim(true);
      const left = this.fullLeft();
      this.hooks.say(`Full pilot: ${this.describe()}, and the crew has the sheets${left !== null ? `. ${clock(left)} of full pilot left this race` : ''}`);
    } else {
      // Leave the rudder where it is: the wheel holds where it is left.
      this.sim.setControl('rudder', this.sim.state.rudder);
      this.sim.setCrewTrim(false);
      this.wasEngaged = false;
      this.hooks.say(this.sailless ? 'Pilot off. You have the helm' : 'Pilot off. You have the helm and the sheets');
    }
  }

  /** Step to the next thing the pilot can hold. If it is steering, it changes over at once. */
  cycle(): void {
    if (this.heldFast()) return;
    const order = this.order;
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    if (this.engaged) this.engage(this.mode, true);
    else this.hooks.say(`Pilot set to hold ${MODE_NAME[this.mode]}. P engages it`);
  }

  /**
   * A boat has been picked to follow. If the pilot is steering it changes over to her now, at the level it is at;
   * if not, it is set to do so when it is next engaged.
   * @returns true when the pilot is now steering for her
   */
  followNow(): boolean {
    if (!this.engaged || this.sim.state.hold !== 'none') {
      this.mode = 'route';
      return false;
    }
    this.engage('route', false);
    return this.sim.state.helmMode === 'route';
  }

  private engage(mode: PilotMode, speak: boolean, level: PilotLevel = this.level ?? 'partial'): void {
    const sim = this.sim;
    this.station = false;
    if (this.sailless && mode === 'wind') mode = 'heading';
    const full = level === 'full' && this.fullAllowed(false);
    if (mode === 'route') {
      const next = this.nextMark();
      if (!next) {
        this.mode = 'heading';
        sim.setHelm('heading');
        if (speak) this.hooks.say('No mark to steer for. Holding this heading. Drop a waypoint on the chart (M)');
        sim.setCrewTrim(full);
        this.wasEngaged = true;
        return;
      }
      sim.setRoute(next, this.following() ? undefined : this.passage.legOrigin);
    } else {
      sim.setHelm(mode);
    }
    this.mode = mode;
    sim.setCrewTrim(full);
    this.wasEngaged = true;
    if (speak) this.hooks.say(this.sailless ? `Pilot steering: ${this.describe()}. The throttle is yours` : full ? `Full pilot: ${this.describe()}, and the crew has the sheets` : `Pilot steering: ${this.describe()}. The sheets are yours; P again and the crew trims too`);
  }

  /** The player has picked up a sheet, so the crew leaves the trimming alone. */
  sheetsInHand(): void {
    if (this.sim.state.crewTrim) this.sim.setCrewTrim(false);
  }

  /** Keep the pilot's target, the crew and the player informed. Call once a frame after the sim has stepped. */
  update(): void {
    const s = this.sim.state;
    // Count full pilot used in a race, from the gun to her finish. A new race starts a new allowance.
    const dt = Math.max(0, Math.min(5, s.t - this.lastT));
    this.lastT = s.t;
    const id = this.hooks.racing?.() ?? null;
    if (id !== this.raceId && id !== null) { this.raceId = id; this.used = 0; }
    if (id !== null && this.level === 'full') {
      this.used += dt;
      if (this.used >= FULL_PILOT_IN_RACE) {
        this.sim.setCrewTrim(false);
        this.hooks.alarm('Full pilot used up for this race. The pilot keeps steering: trim the sails yourself');
      }
    }
    if (s.pilotTrips !== this.trips) {
      this.trips = s.pilotTrips;
      this.sim.setCrewTrim(false);
      this.hooks.alarm('Autopilot overpowered. You have the helm');
    }
    if (!this.engaged) {
      // A hand on the wheel takes the boat back, sheets and all.
      if (this.wasEngaged) this.sim.setCrewTrim(false);
      this.wasEngaged = false;
      this.station = false;
      return;
    }
    this.wasEngaged = true;
    const follow = this.following();
    if (this.station) {
      // Close astern of the boat she follows: hold that boat's course until the gap opens, or the helm is taken for something else.
      const d = follow ? Math.hypot(follow.x - s.x, follow.y - s.y) : Infinity;
      if (!follow || s.helmMode !== 'heading') this.station = false;
      else if (d > OFF_STATION || this.ahead(follow) > OVERRUN || follow.sog < 0.5 || !this.canLie(follow.cog)) {
        this.station = false;
        this.sim.setRoute(follow);
      } else if (Math.abs(Math.atan2(Math.sin(follow.cog - s.helmTarget), Math.cos(follow.cog - s.helmTarget))) > 0.09) this.sim.setHelm('heading', follow.cog);
      if (this.station) return;
    }
    if (!s.maneuver) this.mode = s.helmMode as PilotMode;
    if (s.routeTurns !== this.turns) {
      this.turns = s.routeTurns;
      const whom = follow ? follow.name : 'the mark';
      this.hooks.say(Math.abs(this.sim.out.twa) < Math.PI / 2 ? `Pilot: tacking for ${whom}` : `Pilot: gybing for ${whom}`);
    }
    if (s.helmMode === 'route' && !s.maneuver && follow) {
      const d = Math.hypot(follow.x - s.x, follow.y - s.y);
      if (follow.sog < 0.5 && d < ARRIVED) {
        this.sim.setHelm('heading');
        this.hooks.alarm(`Up with ${follow.name}. Pilot holding ${deg3(s.heading)}°`);
      } else if (follow.sog >= 0.5 && d < ON_STATION && this.ahead(follow) < 0 && this.canLie(follow.cog)) {
        this.station = true;
        this.sim.setHelm('heading', follow.cog);
      } else if (Math.hypot(follow.x - s.routeX, follow.y - s.routeY) > FOLLOW_SLACK) this.sim.setRoute(follow);
    } else if (s.helmMode === 'route' && !s.maneuver) {
      const next = this.nextMark();
      if (!next) {
        this.sim.setHelm('heading');
        this.hooks.alarm(`Route complete. Pilot holding ${deg3(s.heading)}°`);
      } else if (next.x !== s.routeX || next.y !== s.routeY) {
        this.sim.setRoute(next, this.passage.legOrigin);
      }
    }
  }

  /** How far she is ahead of the point she follows, along the followed boat's course. Negative astern of it. */
  private ahead(f: FollowTarget): number {
    const s = this.sim.state;
    return (s.x - f.x) * Math.sin(f.cog) + (s.y - f.y) * Math.cos(f.cog);
  }

  /** Whether she can sail a course: a boat with sails cannot hold one closer than about 45° to the wind. */
  private canLie(course: number): boolean {
    if (this.sailless) return true;
    const off = course - this.sim.out.twd;
    return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > 0.8;
  }

  /** The big figure on the pilot's screen. */
  label(): string {
    const s = this.sim.state;
    let mode = this.engaged && !s.maneuver && !this.station ? (s.helmMode as PilotMode) : this.mode;
    if (this.sailless && mode === 'wind') mode = 'heading';
    if (mode === 'heading') return `${deg3(this.engaged ? s.helmTarget : s.heading)}°`;
    if (mode === 'wind') {
      const a = this.engaged && s.helmMode === 'wind' ? s.helmTarget : this.sim.out.twa;
      return `${Math.round(Math.abs(a) * R2D)}° ${a >= 0 ? 'S' : 'P'}`;
    }
    return this.nextMark()?.name ?? 'No mark';
  }

  private describe(): string {
    if (this.mode === 'heading') return `holding ${this.label()}`;
    if (this.mode === 'wind') return `holding the wind at ${this.label()}`;
    if (this.following()) return this.station ? `astern of ${this.label()}, on her course` : this.sim.out.pilotBeating ? `beating up to ${this.label()}` : `following ${this.label()}`;
    return this.sim.out.pilotBeating ? `beating up to ${this.label()}` : `steering for ${this.label()}`;
  }

  /** For the tag at the pointer. */
  tag(): string {
    return this.engaged ? this.describe() : `standby, set to ${MODE_NAME[this.sailless && this.mode === 'wind' ? 'heading' : this.mode]}`;
  }

  /** One line for the instrument readout, as markup. The mark's name may be another player's word (a race she called), so it is escaped. */
  line(): string {
    if (this.sailless) {
      const set = this.mode === 'wind' ? 'heading' : this.mode;
      return this.engaged ? `Pilot steering <b class="on">${esc(this.describe())}</b> · the throttle is yours` : `Helm <b>in hand</b> · pilot set to ${MODE_NAME[set]}`;
    }
    const crew = this.sim.state.crewTrim ? 'crew trimming' : 'you trim';
    if (!this.engaged) return `Helm <b>in hand</b> · ${crew} · pilot set to ${MODE_NAME[this.mode]}`;
    const left = this.fullLeft();
    const ration = left === null ? '' : ` · full pilot ${clock(left)} left`;
    return `${this.level === 'full' ? 'Full pilot' : 'Pilot steering'} <b class="on">${esc(this.describe())}</b> · ${crew}${ration}`;
  }

  /** For the race bar: what is left of the full pilot, once any has been used or while it is on. */
  raceNote(): string {
    const left = this.fullLeft();
    if (left === null) return '';
    if (this.level === 'full') return `full pilot ${clock(left)}`;
    return left < FULL_PILOT_IN_RACE ? `full pilot ${left > 0 ? clock(left) + ' left' : 'used up'}` : '';
  }
}
