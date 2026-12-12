/**
 * Where a boat that has just arrived is put when she asks to start beside the boats already out. Pure: positions in,
 * a position out, so it can be tested and so that it never depends on a clock or on chance.
 *
 * The rule, in order:
 *  1. Find the group: boats within `LINK` metres of one another, taking the largest such group when they are spread
 *     out (the first one given, when two are the same size).
 *  2. Stand off its centre by 250 to 400 m, to leeward of it and astern of it: the first choice is the bearing halfway
 *     between dead to leeward and dead astern, then astern, then to leeward, then each of those swung out a little at
 *     a time. Never ahead of the group: nothing within `AHEAD` of its course is tried.
 *  3. Point her the way the group is going (its mean course, weighted by speed), or on a reach if nobody is moving,
 *     and never closer to the wind than a boat with sails can lie. Give her the group's speed, within reason.
 *  4. Refuse a spot unless all of this holds: water for her draught with `UNDER_KEEL` to spare where she is, on two
 *     rings round her a few boat lengths out, and along and either side of the track she will sail in her first
 *     minute; `HULL_CLEAR` from every other hull, player or not, now and for as long as both hold their course
 *     (`LOOK` seconds), with more room for a ship; outside every race's start area and off every race's legs.
 *  5. If no spot by the largest group will do, try the next group. If none will do anywhere, say so (null): the
 *     caller starts her from the ordinary start spot.
 */

export interface Mover {
  x: number;
  y: number;
  /** Course over the ground, compass radians, and speed, m/s. */
  cog: number;
  sog: number;
  /** Length overall, metres. A long vessel is given more room. */
  length?: number;
}

export interface PlaceInput {
  /** The real players' boats on this water, as they are now. */
  players: readonly Mover[];
  /** Everything else that is solid: boats that live here, ferries and ships, pace boats. */
  others: readonly Mover[];
  /** The direction the wind blows from at a place, compass radians. */
  windFrom(x: number, y: number): number;
  /** Metres of water at a place now. 0 on land. */
  depth(x: number, y: number): number;
  draft: number;
  loa: number;
  /** False for a boat with no sails: she may point anywhere, and starts lying stopped. */
  sails: boolean;
  /** Circles to stay out of: the start of a race called or fixed. */
  startAreas: ReadonlyArray<{ x: number; y: number; r: number }>;
  /** The legs of races called: she is not put on one. */
  raceLegs: ReadonlyArray<{ ax: number; ay: number; bx: number; by: number }>;
}

export interface Placement {
  x: number;
  y: number;
  /** Compass radians. */
  heading: number;
  /** m/s. */
  speed: number;
  /** How far she is from the group's centre, and which way from it. */
  range: number;
  bearing: number;
  /** How many boats are in the group she was put beside. */
  group: number;
}

/** Two boats this close are one group. */
export const LINK = 600;
/** How far from the group's centre she is put, in the order tried. */
export const RANGES = [320, 380, 280, 400, 250];
/** Never this close to another hull, now or while both hold their course. */
export const HULL_CLEAR = 80;
/** Seconds ahead that hulls are checked against each other. */
export const LOOK = 90;
/** Seconds of her own track that must be in deep water. */
export const FIRST_MINUTE = 60;
/** Water under her keel, metres, everywhere she is checked. */
export const UNDER_KEEL = 1.5;
/** No spot within this of dead ahead of a moving group. */
export const AHEAD = (80 * Math.PI) / 180;
/** Either side of a race's leg that is kept clear. */
export const LEG_CLEAR = 150;
/** As close to the wind as she is pointed. */
export const CLOSE = (50 * Math.PI) / 180;
const KT = 0.514444;
const D2R = Math.PI / 180;
const TAU = Math.PI * 2;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const turn = (a: number): number => ((a % TAU) + TAU) % TAU;

/** The groups among some boats, largest first: boats joined by gaps of `LINK` or less. Same size keeps the order given. */
export function groups<T extends { x: number; y: number }>(boats: readonly T[], link = LINK): T[][] {
  const left = boats.map((_, i) => i);
  const out: T[][] = [];
  while (left.length) {
    const group = [left.shift()!];
    for (let k = 0; k < group.length; k++) {
      for (let j = left.length - 1; j >= 0; j--) {
        if (Math.hypot(boats[left[j]].x - boats[group[k]].x, boats[left[j]].y - boats[group[k]].y) <= link) group.push(left.splice(j, 1)[0]);
      }
    }
    out.push(group.sort((a, b) => a - b).map((i) => boats[i]));
  }
  // A stable sort: groups of the same size stay in the order their first boats were given.
  return out.map((g, i) => ({ g, i })).sort((a, b) => b.g.length - a.g.length || a.i - b.i).map((e) => e.g);
}

/** The middle of a group, the way it is going (null if nobody is moving) and how fast the moving ones go. */
export function groupMotion(group: readonly Mover[]): { x: number; y: number; course: number | null; speed: number } {
  let x = 0, y = 0, vx = 0, vy = 0, sum = 0, n = 0;
  for (const b of group) {
    x += b.x;
    y += b.y;
    if (b.sog > 0.5) {
      vx += Math.sin(b.cog) * b.sog;
      vy += Math.cos(b.cog) * b.sog;
      sum += b.sog;
      n++;
    }
  }
  // Boats going opposite ways have no course between them.
  const course = n > 0 && Math.hypot(vx, vy) > 0.3 * n ? turn(Math.atan2(vx, vy)) : null;
  return { x: x / group.length, y: y / group.length, course, speed: n ? sum / n : 0 };
}

/** The closest two vessels come in the next `seconds` if both hold course and speed. */
export function closestApproach(a: Mover, b: Mover, seconds: number): number {
  const px = b.x - a.x;
  const py = b.y - a.y;
  const wx = Math.sin(b.cog) * b.sog - Math.sin(a.cog) * a.sog;
  const wy = Math.cos(b.cog) * b.sog - Math.cos(a.cog) * a.sog;
  const w2 = wx * wx + wy * wy;
  const t = w2 < 1e-9 ? 0 : Math.max(0, Math.min(seconds, -(px * wx + py * wy) / w2));
  return Math.hypot(px + wx * t, py + wy * t);
}

/** How far a point is from a stretch of line. */
export function offLine(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const k = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
  return Math.hypot(x - ax - dx * k, y - ay - dy * k);
}

/** The way she is pointed: the group's course, bent off the wind if a boat with sails could not lie it. */
export function headingFor(course: number | null, windFrom: number, sails: boolean, awayFrom?: number): number {
  if (course === null) {
    // Nobody is moving: a beam reach, on whichever tack does not take her back toward the group.
    const a = turn(windFrom + 100 * D2R);
    const b = turn(windFrom - 100 * D2R);
    if (awayFrom === undefined) return a;
    return Math.abs(wrap(a - awayFrom)) >= Math.abs(wrap(b - awayFrom)) ? a : b;
  }
  if (!sails) return course;
  const off = wrap(course - windFrom);
  if (Math.abs(off) >= CLOSE) return course;
  return turn(windFrom + (off >= 0 ? CLOSE : -CLOSE));
}

/** The speed she starts with: the group's, kept between 3 and 7 knots. A boat with no sails lies stopped. */
export const startSpeed = (groupSpeed: number, sails: boolean): number => (sails ? Math.max(3 * KT, Math.min(7 * KT, groupSpeed || 5 * KT)) : 0);

/** The bearings from a group's centre that are tried, best first. */
export function bearings(course: number | null, windFrom: number): number[] {
  const lee = turn(windFrom + Math.PI);
  const out: number[] = [];
  const add = (b: number): void => {
    const t = turn(b);
    if (course !== null && Math.abs(wrap(t - course)) < AHEAD) return;
    if (!out.some((o) => Math.abs(wrap(o - t)) < 4 * D2R)) out.push(t);
  };
  if (course === null) {
    for (const off of [0, 30, -30, 60, -60, 90, -90]) add(lee + off * D2R);
    return out;
  }
  const astern = turn(course + Math.PI);
  // Halfway between the two, when they are not opposed: to leeward and astern at once.
  const gap = wrap(lee - astern);
  if (Math.abs(gap) < 150 * D2R) add(astern + gap / 2);
  add(astern);
  add(lee);
  for (const off of [25, 50, 75]) {
    add(astern + off * D2R);
    add(astern - off * D2R);
    add(lee + off * D2R);
    add(lee - off * D2R);
  }
  return out;
}

/** Why a spot will not do, or '' if it will. The words are for tests and the console. */
export function spotFault(input: PlaceInput, x: number, y: number, heading: number, speed: number): string {
  const { loa } = input;
  const need = input.draft + UNDER_KEEL;
  const fx = Math.sin(heading);
  const fy = Math.cos(heading);
  if (input.depth(x, y) < need) return 'shoal';
  // Sea room: two rings round her, two and four boat lengths out.
  for (const lengths of [2, 4]) {
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      if (input.depth(x + Math.sin(a) * loa * lengths, y + Math.cos(a) * loa * lengths) < need) return 'no sea room';
    }
  }
  // Her first minute's track, and a boat length either side of it. A boat lying stopped is checked as if she set off at 4 knots.
  const run = Math.max(speed, 4 * KT) * FIRST_MINUTE + loa * 2;
  for (let d = 20; d <= run; d += 20) {
    const px = x + fx * d;
    const py = y + fy * d;
    if (input.depth(px, py) < need || input.depth(px + fy * loa, py - fx * loa) < need || input.depth(px - fy * loa, py + fx * loa) < need) return 'shoal ahead';
  }
  const me: Mover = { x, y, cog: heading, sog: speed };
  for (const p of input.players) if (closestApproach(me, p, LOOK) < HULL_CLEAR + Math.max(0, (p.length ?? 12) - 15) / 2) return 'too close to a player';
  for (const o of input.others) if (closestApproach(me, o, LOOK) < HULL_CLEAR + Math.max(0, (o.length ?? 12) - 15) / 2) return 'too close to a vessel';
  const ex = x + fx * speed * FIRST_MINUTE;
  const ey = y + fy * speed * FIRST_MINUTE;
  for (const a of input.startAreas) if (offLine(a.x, a.y, x, y, ex, ey) < a.r) return 'in a start area';
  for (const l of input.raceLegs) {
    if (offLine(x, y, l.ax, l.ay, l.bx, l.by) < LEG_CLEAR || offLine(ex, ey, l.ax, l.ay, l.bx, l.by) < LEG_CLEAR) return 'on a race leg';
  }
  return '';
}

/** Where to put her beside the boats that are out, or null when nowhere near them will do. */
export function placeBeside(input: PlaceInput): Placement | null {
  for (const group of groups(input.players)) {
    const g = groupMotion(group);
    const wind = input.windFrom(g.x, g.y);
    const speed = startSpeed(g.speed, input.sails);
    for (const bearing of bearings(g.course, wind)) {
      // With nobody moving she reaches off away from the group. A boat with no sails points at them: she starts stopped.
      const heading = !input.sails && g.course === null ? turn(bearing + Math.PI) : headingFor(g.course, wind, input.sails, turn(bearing + Math.PI));
      for (const range of RANGES) {
        const x = g.x + Math.sin(bearing) * range;
        const y = g.y + Math.cos(bearing) * range;
        if (!spotFault(input, x, y, heading, speed)) return { x, y, heading, speed, range, bearing, group: group.length };
      }
    }
  }
  return null;
}
