import { HUMAN, humanName } from '../company/human';
import { FOLLOW_ASTERN, IN_SIGHT, arrivalLine, companyLine, distanceText, followFrom, nearest, nextToFollow, rangeTo, whereShort } from '../company/sighting';
import type { RemoteBoat } from '../net/fleet';
import { onWeb } from '../net/platform';
import type { AboardContext, Feature } from './feature';

/** Seconds after casting off before an arrival is announced: the boats heard before then were out already. */
const SETTLED = 8;
/** A boat that drops out and comes straight back (a tab hidden for a moment) is not announced again inside this, seconds. */
const REMEMBER = 300;

const nameOf = (b: RemoteBoat): string => b.name || b.boatName || 'Another boat';

/**
 * Finding the other people on the water. Three things, all read from the fleet and nothing sent:
 *
 * - arrivals: when another player casts off on this water, a line among the hails says who, how far and which way,
 *   and how to say hello. A boat that has just cast off herself is told who is out instead.
 * - the readout: while another player is within a few miles, the instrument line carries the nearest one's name,
 *   range and bearing.
 * - following: Shift+G picks a boat to follow, the nearest first, then the next, then nobody. The course guide
 *   (`guide.ts`) then draws its beacon over her and its line of arrowheads to her, and the route pilot steers to keep
 *   `FOLLOW_ASTERN` metres astern of her (`input/pilot.ts`). A boat started beside the fleet follows the nearest
 *   without being asked, guide and all, until she says otherwise. A race puts all of it aside.
 *
 * Only real players: `ctx.company()` never holds a pace boat or a boat that lives here.
 */
export class Company implements Feature {
  readonly id = 'company';
  private age = 0;
  private greeted = false;
  /** Everyone heard of, and when last (seconds on `age`). */
  private readonly known = new Map<string, number>();
  private following: string | null = null;
  /** True for a boat started beside the fleet, until she has someone to follow or chooses for herself. */
  private leading = false;
  /** True once she has been given a boat to follow without asking: the greeting then says so. */
  private led = false;

  constructor(private readonly ctx: AboardContext) {}

  /** Follow the nearest player as soon as one is heard. For a boat that has just been started beside them. */
  lead(): void {
    this.leading = true;
  }

  private racing(): boolean {
    return !!this.ctx.race?.call;
  }

  private boat(): RemoteBoat | null {
    if (this.following === null) return null;
    return this.ctx.company().find((b) => b.peer === this.following) ?? null;
  }

  /** The boat being followed, for the guide to point at. Null in a race, and when nobody is followed. */
  target(): { name: string; x: number; y: number } | null {
    const b = this.racing() ? null : this.boat();
    return b ? { name: humanName(nameOf(b)), x: b.x, y: b.y } : null;
  }

  /** Where the route pilot steers when following: a point astern of her, with her course and speed. */
  pilotTarget(): { name: string; x: number; y: number; cog: number; sog: number } | null {
    const b = this.racing() ? null : this.boat();
    if (!b) return null;
    const p = followFrom(this.ctx.sim.state, b);
    return { name: nameOf(b), x: p.x, y: p.y, cog: b.sog > 0.5 ? b.cog : b.heading, sog: b.sog };
  }

  key(code: string, shift: boolean): boolean {
    if (code !== 'KeyG' || !shift) return false;
    const { ctx } = this;
    this.leading = false;
    if (this.racing()) {
      ctx.say('In a race the guide and the pilot follow the course. Following a boat waits until it is over', 5);
      return true;
    }
    const boats = ctx.company();
    if (!boats.length) {
      this.following = null;
      ctx.say('Nobody else is out on this water to follow. R shows who is here', 5);
      return true;
    }
    this.following = nextToFollow(ctx.sim.state, boats, this.following);
    const b = this.boat();
    if (!b) {
      ctx.say('Following nobody. Shift+G follows the nearest boat again', 4);
      return true;
    }
    const steering = ctx.routePilot();
    // Show the way even if the guide had been turned off.
    ctx.feature<Feature & { show(): void }>('guide')?.show();
    ctx.say(`Following ${nameOf(b)}, ${whereShort(rangeTo(ctx.sim.state, b))}: the line on the water leads to her. ${steering ? `The pilot is steering to keep ${FOLLOW_ASTERN} m astern of her` : `P and the pilot steers to keep ${FOLLOW_ASTERN} m astern of her`}. Shift+G for the next boat`, 9);
    return true;
  }

  /** For the instrument line: the nearest player, how far and which way. Empty when nobody is within a few miles. */
  line(): string {
    const near = nearest(this.ctx.sim.state, this.ctx.company());
    if (!near || near.range.distance > IN_SIGHT) return '';
    const followed = this.following === near.boat.peer && !this.racing();
    return `${HUMAN.icon} ${followed ? 'following ' : ''}${nameOf(near.boat)} ${near.range.distance < 60 ? 'alongside' : whereShort(near.range)}`;
  }

  update(dt: number): void {
    const { ctx } = this;
    this.age += dt;
    const boats = ctx.company();
    const me = ctx.sim.state;
    for (const b of boats) {
      const before = this.known.get(b.peer);
      this.known.set(b.peer, this.age);
      // New, and not one of the boats that were out when she cast off: say so, as a hail spoken for the newcomer.
      if (before === undefined && this.greeted) {
        const line = arrivalLine(rangeTo(me, b), onWeb());
        ctx.heard(humanName(nameOf(b)), line);
        ctx.say(`${humanName(nameOf(b))} ${line}`, 9);
      }
    }
    for (const [peer, at] of this.known) if (this.age - at > REMEMBER) this.known.delete(peer);

    // Once, a few seconds after casting off: who is out already.
    if (!this.greeted && this.age > SETTLED) {
      this.greeted = true;
      const near = nearest(me, boats);
      if (near) {
        const line = companyLine(boats.map(nameOf), { name: nameOf(near.boat), range: near.range });
        ctx.say(`${HUMAN.icon} ${line}. ${this.led ? `The pilot is following ${nameOf(near.boat)}: take the wheel (A, D) whenever you like. Shift+G changes who; ` : 'Shift+G leads you to her; '}${onWeb() ? 'hold V to talk' : 'Enter to hail'}`, 10);
      }
    }

    // Started beside the fleet: follow the nearest as soon as she is heard.
    if (this.leading && this.following === null && boats.length && !this.racing()) {
      this.following = nextToFollow(me, boats, null);
      this.leading = false;
      // The pilot, which has had the helm since she cast off, steers for her. A hand on the wheel takes it back.
      this.led = ctx.routePilot();
    }
    // The boat followed has gone.
    if (this.following !== null && !this.boat()) {
      this.following = null;
      if (this.greeted) ctx.say('The boat you were following has left the water', 5);
    }
  }

  /** How far the followed boat is, for anything that wants to say so. */
  rangeText(): string {
    const b = this.boat();
    return b ? distanceText(rangeTo(this.ctx.sim.state, b).distance) : '';
  }
}
