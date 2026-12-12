/**
 * Who is out, as far as a page can tell before and after it casts off. Pure: no room, no clock, no drawing.
 *
 * A sighting is one real player's boat as she last reported herself: which water, where, which way and how fast.
 * Everything here starts from another page's word, so `readSighting` is the only way in and it trusts nothing.
 * Pace boats, the boats that live on a water and the ferries are never sightings: they are not in the room at all.
 */

export interface Sighting {
  /** Her id in the room she was heard in. */
  peer: string;
  /** The water she is on: a course id this page knows. */
  water: string;
  x: number;
  y: number;
  /** Course over the ground, compass radians, and speed over it, m/s. */
  cog: number;
  sog: number;
  /** Seconds into her season, as she said it. */
  seasonTime: number;
  /** What her skipper is called and the name on her transom, either of which may be empty. */
  skipper: string;
  boat: string;
  /** True while she is at anchor, on a mooring or alongside. */
  held: boolean;
  /** True while she has only just arrived and has not taken up the fleet's clock. */
  fresh: boolean;
  /** The race she is in, or ''. And a race she has called, exactly as sent: read it with `readCall`. */
  racing: string;
  call: unknown;
  /** Seconds since she was heard. */
  age: number;
  /**
   * True when this came from a roll call that is renewed seldom (the website's): good for saying who is out, not
   * for knowing where she is to within a boat length once it is more than a few seconds old.
   */
  approx?: boolean;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A name as another page sent it: one line, no control characters, no longer than a label can carry. */
export const cleanName = (v: unknown, most = 20): string =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, most) : '';

/** No water is 100 km across, and no boat here does 80 knots. */
const FAR = 100000;
const FASTEST = 41;

/**
 * One boat's report as another page sent it, or null if it is not a boat on a water this page knows.
 * @param presence the report: the same short keys a boat sends on the water (`x`, `y`, `c`, `s`, `t`, `cs`, `sk`, `nm`, `hd`, `rj`, `rc`, `nw`)
 * @param age seconds since it was heard
 * @param waters the course ids this page knows
 */
export function readSighting(peer: string, presence: unknown, age: number, waters: readonly string[]): Sighting | null {
  if (!presence || typeof presence !== 'object' || Array.isArray(presence)) return null;
  const v = presence as Record<string, unknown>;
  if (typeof peer !== 'string' || !peer || peer.length > 64) return null;
  if (!finite(v.x) || !finite(v.y) || Math.abs(v.x) > FAR || Math.abs(v.y) > FAR) return null;
  // A page that does not say is on San Francisco Bay: the first copies of the game knew no other water.
  const water = typeof v.cs === 'string' ? v.cs : 'sf-bay';
  if (!waters.includes(water)) return null;
  const sog = finite(v.s) ? v.s / 100 : 0;
  const cog = finite(v.c) ? v.c / 1000 : 0;
  if (sog < 0 || sog > FASTEST || Math.abs(cog) > 50) return null;
  return {
    peer, water, x: v.x, y: v.y, cog, sog,
    seasonTime: finite(v.t) && v.t >= 0 && v.t < 1e7 ? v.t : NaN,
    skipper: cleanName(v.sk), boat: cleanName(v.nm, 24),
    held: v.hd === 1 || v.hd === 2,
    fresh: v.nw === 1,
    racing: typeof v.rj === 'string' ? v.rj.slice(0, 32) : '',
    call: v.rc ?? null,
    age: finite(age) && age > 0 ? age : 0,
  };
}

/** What a boat is called when spoken of: her skipper, else her name, else just that. */
export const callName = (s: { skipper: string; boat: string }): string => s.skipper || s.boat || 'Another boat';

/** "Scott", "Scott and Ana", "Scott, Ana and 2 others". */
export function listNames(names: readonly string[], most = 3, total = names.length): string {
  const known = names.filter(Boolean);
  const shown = known.slice(0, most);
  const rest = Math.max(total, known.length) - shown.length;
  if (!shown.length) return '';
  const tail = rest > 0 ? `${rest} ${rest === 1 ? 'other' : 'others'}` : '';
  const all = tail ? [...shown, tail] : shown;
  return all.length === 1 ? all[0] : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`;
}

export interface WaterTally { water: string; boats: number; names: string[] }

/** How many are out on each water, busiest first. Waters with nobody are left out. Ties keep the order of `waters`. */
export function tally(sightings: readonly Sighting[], waters: readonly string[]): WaterTally[] {
  const out: WaterTally[] = [];
  for (const water of waters) {
    const here = sightings.filter((s) => s.water === water);
    if (here.length) out.push({ water, boats: here.length, names: here.map((s) => s.skipper || s.boat).filter(Boolean) });
  }
  return out.sort((a, b) => b.boats - a.boats);
}

/** The water with the most boats out, or null when nobody is out anywhere. */
export const busiest = (sightings: readonly Sighting[], waters: readonly string[]): string | null => tally(sightings, waters)[0]?.water ?? null;

/** "3 boats out on San Francisco Bay now: Scott, Ana and Windfall." Plain text. */
export function outLine(t: WaterTally, waterName: string): string {
  const who = listNames(t.names, 3, t.boats);
  return `${t.boats} ${t.boats === 1 ? 'boat' : 'boats'} out on ${waterName} now${who ? `: ${who}` : ''}`;
}

/** Something that changes only when the picture a join screen draws would: counts and names, not positions. */
export const tallyKey = (sightings: readonly Sighting[], waters: readonly string[]): string =>
  tally(sightings, waters).map((t) => `${t.water}=${t.boats}:${t.names.join(',')}`).join('|');

// ---- bearing and distance --------------------------------------------------------------------------

const NM = 1852;
const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const SHORT = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const point = (rad: number): number => ((Math.round(rad / (Math.PI / 4)) % 8) + 8) % 8;

export interface Range { distance: number; bearing: number }

/** How far and which way from one point to another: metres, and compass radians 0 to 2π. */
export function rangeTo(from: { x: number; y: number }, to: { x: number; y: number }): Range {
  const b = Math.atan2(to.x - from.x, to.y - from.y);
  return { distance: Math.hypot(to.x - from.x, to.y - from.y), bearing: b < 0 ? b + Math.PI * 2 : b };
}

/** "350 m" close to, "1.2 nm" further off. */
export const distanceText = (m: number): string => (m < 0.25 * NM ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / NM).toFixed(1)} nm`);

/** "1.2 nm to the north-east". */
export const whereText = (r: Range): string => `${distanceText(r.distance)} to the ${POINTS[point(r.bearing)]}`;
/** "1.2 nm NE", for a line with little room. */
export const whereShort = (r: Range): string => `${distanceText(r.distance)} ${SHORT[point(r.bearing)]}`;

/** The nearest of some boats, with how far and which way, or null when there are none. */
export function nearest<T extends { x: number; y: number }>(me: { x: number; y: number }, boats: readonly T[]): { boat: T; range: Range } | null {
  let best: { boat: T; range: Range } | null = null;
  for (const boat of boats) {
    const range = rangeTo(me, boat);
    if (!best || range.distance < best.range.distance) best = { boat, range };
  }
  return best;
}

/** Inside this, an arrival is worth saying hello to. Beyond it she is told of and no more. */
export const HELLO_WITHIN = 3 * NM;
/** Inside this the readout keeps saying where the nearest player is. */
export const IN_SIGHT = 6 * NM;

/**
 * What a boat already out is told when another arrives, as a line among the hails spoken for the newcomer.
 * @param voice true where the voice radio works (the website): otherwise she is pointed at the typed hail
 */
export function arrivalLine(r: Range, voice: boolean): string {
  const where = r.distance < 150 ? 'has cast off right beside you' : `has cast off ${whereText(r)} of you`;
  if (r.distance > HELLO_WITHIN) return `${where}. Shift+G leads you to her`;
  return `${where}. ${voice ? 'Hold V to say hello on the radio' : 'Press Enter to hail her'}; Shift+G leads you to her`;
}

/** What a boat is told as she casts off among others. */
export function companyLine(names: readonly string[], near: { name: string; range: Range } | null): string {
  if (!names.length || !near) return '';
  const who = names.length === 1 ? `${near.name} is out` : `${listNames(names)} are out`;
  return `${who}: ${names.length === 1 ? '' : `${near.name} is `}${whereText(near.range)}`;
}

// ---- following a boat ------------------------------------------------------------------------------

/** How far astern of a boat the pilot keeps her when following. */
export const FOLLOW_ASTERN = 150;

/** The point the route pilot steers for when following a boat: a little astern of her, on her course. */
export function followPoint(she: { x: number; y: number; heading: number; sog: number; cog: number }, astern = FOLLOW_ASTERN): { x: number; y: number } {
  // Under way, astern is back along her track. Stopped, it is off her stern as she lies.
  const dir = she.sog > 0.5 ? she.cog : she.heading;
  return { x: she.x - Math.sin(dir) * astern, y: she.y - Math.cos(dir) * astern };
}

/**
 * The point to steer for from where she is. It is the point astern of the boat followed, unless the straight line
 * there would take her across that boat (she is coming from ahead of her): then it is a point off to one side, the
 * side she is already on, so that she rounds up astern instead of sailing through her.
 */
export function followFrom(me: { x: number; y: number }, she: { x: number; y: number; heading: number; sog: number; cog: number }, astern = FOLLOW_ASTERN): { x: number; y: number } {
  const p = followPoint(she, astern);
  const dx = p.x - me.x;
  const dy = p.y - me.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1) return p;
  const k = ((she.x - me.x) * dx + (she.y - me.y) * dy) / l2;
  if (k <= 0 || k >= 1) return p;
  const off = Math.hypot(she.x - me.x - dx * k, she.y - me.y - dy * k);
  if (off > 80) return p;
  // Which side of her track she is on: positive to starboard of the boat followed.
  const dir = she.sog > 0.5 ? she.cog : she.heading;
  const side = (me.x - she.x) * Math.cos(dir) - (me.y - she.y) * Math.sin(dir) >= 0 ? 1 : -1;
  return { x: she.x + Math.cos(dir) * side * astern, y: she.y - Math.sin(dir) * side * astern };
}

/**
 * Who to follow next when the player asks: the nearest first, then each further boat in turn, then nobody.
 * @param following the peer followed now, or null
 * @returns the next peer, or null to stop
 */
export function nextToFollow(me: { x: number; y: number }, boats: ReadonlyArray<{ peer: string; x: number; y: number }>, following: string | null): string | null {
  const order = [...boats].sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
  if (!order.length) return null;
  const at = following === null ? -1 : order.findIndex((b) => b.peer === following);
  if (following !== null && at < 0) return order[0].peer;
  return order[at + 1]?.peer ?? null;
}
