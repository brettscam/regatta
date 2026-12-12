import type { ReplayWorld } from '@slack-tide/world';
import { residentsOf } from '../aboard/residentData';
import { Roster, blankState, seaOf } from '../aboard/residentRules';
import type { YardBoat } from '../boat/yard';
import { gunTime, nextEvent } from '../race/events';
import { readCall, type RaceCourse, type RaceMark } from '../race/race';
import type { TrafficVessel } from '../scene/traffic';
import { placeBeside, type Mover, type PlaceInput } from './placement';
import { callName, type Sighting } from './sighting';

/**
 * A start beside the boats already out: gathers what `placeBeside` needs from the world as it is, and asks it.
 * The rule itself is in `placement.ts`; this only reads.
 *
 * She takes up the fleet's time of day here, before she is placed, for two reasons: the ferries, ships and boats
 * that live on the water are where they are by that clock, not by the one the join screen was showing, and so are
 * the tide and the depth. `fleet.ts` would have moved her clock a few seconds after casting off anyway.
 */

const R2D = 180 / Math.PI;
const KT = 0.514444;
/** A report is run on along its course by no more than this: it is as far as `fleet.ts` runs a boat on when drawing her. */
const RUN_ON = 2.5;
/** A position from the seldom-renewed roll call older than this is not good enough to put a boat beside. */
const TOO_OLD = 10;
/** The radius kept clear round the start of a race. */
const START_AREA = 350;

export interface BesideStart {
  x: number;
  y: number;
  headingDeg: number;
  speedKt: number;
  /** Who she was put beside, for the line that says so. */
  names: string[];
  /** How far she is from the middle of them, metres. */
  range: number;
}

export interface BesideArgs {
  /** The real players out on this water, as the lookout has them. */
  sightings: readonly Sighting[];
  world: ReplayWorld;
  /** The water's ferries and ships. Asked for after the clock has been set to the fleet's. */
  traffic(): readonly TrafficVessel[];
  water: string;
  spec: YardBoat;
  races: readonly RaceCourse[];
}

/** The fleet's season clock, from the boats that have one to give: the furthest on, as `fleet.ts` has it. Null if none. */
export function fleetClock(sightings: readonly Sighting[], limit: number): number | null {
  let best: number | null = null;
  for (const s of sightings) {
    if (s.fresh || !Number.isFinite(s.seasonTime)) continue;
    const t = s.seasonTime + Math.min(s.age, 600);
    if (t >= 0 && t < limit && (best === null || t > best)) best = t;
  }
  return best;
}

/** Where to start her beside the boats out, or null if nobody is out or nowhere beside them will do. */
export function startBeside(args: BesideArgs): BesideStart | null {
  const { sightings, world, spec } = args;
  if (!sightings.length) return null;
  // Not knowing where a boat is to within a hull or two, nobody is put near her.
  if (sightings.some((s) => s.approx && s.age > TOO_OLD)) return null;
  const clock = fleetClock(sightings, world.seasonLength);
  if (clock !== null) world.startOffset = clock;
  const season = world.seasonTime(0);

  // Each boat run on from her last report, a little.
  const players: Mover[] = sightings.map((s) => {
    const run = Math.min(s.age, RUN_ON) * s.sog;
    return { x: s.x + Math.sin(s.cog) * run, y: s.y + Math.cos(s.cog) * run, cog: s.cog, sog: s.held ? 0 : s.sog, length: 12 };
  });

  const others: Mover[] = args.traffic().map((v) => ({ x: v.x, y: v.y, cog: v.heading, sog: v.sog, length: v.length }));
  // The boats that live here, where their timetable has them at this moment.
  try {
    const roster = new Roster(residentsOf(args.water), seaOf(world, args.races.flatMap((r) => r.marks)));
    const st = blankState();
    roster.boats.forEach((_, i) => {
      roster.state(i, season, st);
      if (st.mode !== 'away') others.push({ x: st.x, y: st.y, cog: st.heading, sog: st.sog, length: 12 });
    });
  } catch { /* a water whose residents cannot be read has none to keep clear of */ }

  // Races: any that a boat out has called, and one fixed for about now.
  const courses = new Map<string, RaceMark[]>();
  for (const s of sightings) {
    const call = readCall(s.call);
    if (call) courses.set(call.id, call.marks);
  }
  const event = nextEvent(args.water);
  const fixed = event && Math.abs(gunTime(event) - Date.now()) < 40 * 60e3 ? args.races.find((r) => r.id === event.course) : undefined;
  if (fixed && fixed.marks.length) courses.set(`fixed-${fixed.id}`, fixed.marks);
  const startAreas: Array<PlaceInput['startAreas'][number]> = [];
  const raceLegs: Array<PlaceInput['raceLegs'][number]> = [];
  for (const marks of courses.values()) {
    startAreas.push({ x: marks[0].x, y: marks[0].y, r: START_AREA });
    for (let i = 1; i < marks.length; i++) raceLegs.push({ ax: marks[i - 1].x, ay: marks[i - 1].y, bx: marks[i].x, by: marks[i].y });
  }

  const placed = placeBeside({
    players, others, startAreas, raceLegs,
    windFrom: (x, y) => world.wind(x, y, 0).dir,
    depth: (x, y) => world.depth(x, y, 0),
    draft: spec.dimensions.draft,
    loa: spec.dimensions.loa,
    sails: !spec.power,
  });
  if (!placed) return null;
  return { x: placed.x, y: placed.y, headingDeg: placed.heading * R2D, speedKt: placed.speed / KT, names: sightings.map(callName), range: placed.range };
}
