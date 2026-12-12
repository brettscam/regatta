import { describe, expect, it } from 'vitest';
import {
  AHEAD, CLOSE, HULL_CLEAR, LEG_CLEAR, LOOK, UNDER_KEEL, bearings, closestApproach, groupMotion, groups, headingFor, offLine, placeBeside, spotFault,
  startSpeed, type Mover, type PlaceInput,
} from '../src/company/placement';
import {
  arrivalLine, busiest, callName, companyLine, distanceText, followFrom, followPoint, listNames, nearest, nextToFollow, outLine, rangeTo, readSighting, tally,
  tallyKey, whereShort, whereText, HELLO_WITHIN, type Sighting,
} from '../src/company/sighting';
import { HUMAN, humanName } from '../src/company/human';
import { lobbyGap, LOBBY_SLOWEST, LOBBY_STEADY } from '../src/net/web/pacing';

const D = Math.PI / 180;
const KT = 0.514444;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const boat = (x: number, y: number, cogDeg = 0, kt = 5, length = 12): Mover => ({ x, y, cog: cogDeg * D, sog: kt * KT, length });

/** Open water 30 m deep, wind from the west, a 38-footer. */
const open = (over: Partial<PlaceInput> = {}): PlaceInput => ({
  players: [], others: [], windFrom: () => 270 * D, depth: () => 30, draft: 2, loa: 11.6, sails: true, startAreas: [], raceLegs: [], ...over,
});

describe('finding the group', () => {
  it('takes the largest group when boats are spread out', () => {
    const far = boat(9000, 9000);
    const three = [boat(0, 0), boat(300, 100), boat(500, 500)];
    const g = groups([far, ...three]);
    expect(g[0]).toEqual(three);
    expect(g[1]).toEqual([far]);
  });

  it('chains boats that are each near the next, and keeps the order given between groups of one size', () => {
    const a = [boat(0, 0), boat(500, 0), boat(1000, 0)];
    expect(groups(a)).toHaveLength(1);
    const two = groups([boat(5000, 0), boat(0, 0)]);
    expect(two[0][0].x).toBe(5000);
  });

  it('gives a group its middle, its course and its speed', () => {
    const m = groupMotion([boat(0, 0, 80, 6), boat(200, 0, 100, 6), boat(100, 300, 0, 0)]);
    expect(m.x).toBeCloseTo(100);
    expect(m.y).toBeCloseTo(100);
    expect(m.course! / D).toBeCloseTo(90, 0);
    expect(m.speed / KT).toBeCloseTo(6);
  });

  it('gives no course to boats at anchor or going opposite ways', () => {
    expect(groupMotion([boat(0, 0, 0, 0)]).course).toBeNull();
    expect(groupMotion([boat(0, 0, 0, 5), boat(100, 0, 180, 5)]).course).toBeNull();
  });
});

describe('starting beside the fleet', () => {
  it('puts her 250 to 400 m from the group, astern and to leeward, on their course at their speed', () => {
    // Three boats reaching north in a westerly: astern is south, leeward is east.
    const players = [boat(0, 0, 0, 6), boat(120, 60, 0, 6), boat(-80, 140, 0, 6)];
    const p = placeBeside(open({ players }))!;
    expect(p).not.toBeNull();
    expect(p.group).toBe(3);
    expect(p.range).toBeGreaterThanOrEqual(250);
    expect(p.range).toBeLessThanOrEqual(400);
    const c = groupMotion(players);
    expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeCloseTo(p.range, 3);
    // South-east of them: between astern (180) and leeward (090).
    expect(p.bearing / D).toBeCloseTo(135, 0);
    expect(p.heading / D).toBeCloseTo(0, 0);
    expect(p.speed / KT).toBeCloseTo(6);
    for (const b of players) expect(Math.hypot(p.x - b.x, p.y - b.y)).toBeGreaterThan(HULL_CLEAR);
  });

  it('is the same every time', () => {
    const players = [boat(0, 0, 40, 5), boat(90, -40, 55, 6)];
    expect(placeBeside(open({ players }))).toEqual(placeBeside(open({ players })));
  });

  it('never tries a spot ahead of a moving group', () => {
    for (let course = 0; course < 360; course += 15) {
      for (let wind = 0; wind < 360; wind += 45) {
        const list = bearings(course * D, wind * D);
        expect(list.length).toBeGreaterThan(3);
        for (const b of list) expect(Math.abs(wrap(b - course * D))).toBeGreaterThanOrEqual(AHEAD - 1e-9);
      }
    }
  });

  it('goes to leeward of boats at anchor and reaches away from them', () => {
    const players = [boat(0, 0, 0, 0), boat(60, 30, 0, 0)];
    const p = placeBeside(open({ players }))!;
    // Wind from the west: leeward is east of them.
    expect(p.x).toBeGreaterThan(250);
    expect(p.bearing / D).toBeCloseTo(90, 0);
    // A beam reach either way keeps her clear of them: neither takes her back upwind.
    expect(Math.abs(Math.abs(wrap(p.heading - 270 * D)) / D - 100)).toBeLessThan(1);
    expect(p.speed / KT).toBeCloseTo(5);
  });

  it('will not put her in water too shoal for her draught, where she is or along her first minute', () => {
    const players = [boat(0, 0, 0, 6)];
    // A bank to the south-east, where the first choice would be: everything east of x = 100 and south of y = -100.
    const depth = (x: number, y: number) => (x > 100 && y < -100 ? 1.2 : 30);
    const p = placeBeside(open({ players, depth }))!;
    expect(p).not.toBeNull();
    expect(depth(p.x, p.y)).toBe(30);
    expect(spotFault(open({ players, depth }), p.x, p.y, p.heading, p.speed)).toBe('');
    // Deep where she lies, but a bank across her bows 120 m on: refused.
    const bar = (_x: number, y: number) => (y > 0 && y < 60 ? 2 : 30);
    expect(spotFault(open({ depth: bar }), 0, -120, 0, 5 * KT)).toBe('shoal ahead');
    // A rock four boat lengths off the beam: no sea room.
    const rock = (x: number, y: number) => (Math.hypot(x - 46, y) < 6 ? 0 : 30);
    expect(spotFault(open({ depth: rock }), 0, 0, 180 * D, 5 * KT)).toBe('no sea room');
    // Needs her draught and a margin: 3 m is not enough for a boat drawing 2 m with 1.5 m to spare.
    expect(UNDER_KEEL).toBeGreaterThanOrEqual(1);
    expect(spotFault(open({ depth: () => 3 }), 0, 0, 0, 5 * KT)).toBe('shoal');
  });

  it('falls back when nowhere near them will float her', () => {
    expect(placeBeside(open({ players: [boat(0, 0)], depth: (x, y) => (Math.hypot(x, y) < 150 ? 30 : 1) }))).toBeNull();
    expect(placeBeside(open({ players: [] }))).toBeNull();
  });

  it('tries the next group when the largest is hemmed in', () => {
    const big = [boat(0, 0, 0, 5), boat(100, 0, 0, 5)];
    const lone = boat(8000, 0, 0, 5);
    const depth = (x: number, y: number) => (x < 4000 ? (Math.hypot(x, y) < 200 ? 30 : 1) : 30);
    const p = placeBeside(open({ players: [...big, lone], depth }))!;
    expect(p.group).toBe(1);
    expect(Math.hypot(p.x - 8000, p.y)).toBeLessThanOrEqual(400);
  });

  it('keeps 80 m from every hull, a boat that lives here included, now and as they sail on', () => {
    const players = [boat(0, 0, 0, 6)];
    const free = placeBeside(open({ players }))!;
    // A resident lying exactly where she would have gone.
    const resident = boat(free.x + 20, free.y, 0, 0);
    const p = placeBeside(open({ players, others: [resident] }))!;
    expect(Math.hypot(p.x - resident.x, p.y - resident.y)).toBeGreaterThanOrEqual(HULL_CLEAR);
    // A ferry that is 600 m off now but will meet her on her track within the look-ahead.
    const ferry: Mover = { x: free.x - 12 * 50, y: free.y + free.speed * 50, cog: 90 * D, sog: 12, length: 60 };
    expect(closestApproach({ x: free.x, y: free.y, cog: free.heading, sog: free.speed }, ferry, LOOK)).toBeLessThan(HULL_CLEAR);
    const q = placeBeside(open({ players, others: [ferry] }))!;
    expect(closestApproach({ x: q.x, y: q.y, cog: q.heading, sog: q.speed }, ferry, LOOK)).toBeGreaterThanOrEqual(HULL_CLEAR + (60 - 15) / 2);
    expect(spotFault(open({ players, others: [ferry] }), free.x, free.y, free.heading, free.speed)).toBe('too close to a vessel');
  });

  it('does not put her in the path of a player outside the group', () => {
    const players = [boat(0, 0, 0, 6)];
    const free = placeBeside(open({ players }))!;
    // Another player a long way off, heading straight for that spot.
    const other = boat(free.x + 250, free.y + 40, 270, 7);
    const p = placeBeside(open({ players: [...players, other] }))!;
    for (const b of [...players, other]) expect(closestApproach({ x: p.x, y: p.y, cog: p.heading, sog: p.speed }, b, LOOK)).toBeGreaterThanOrEqual(HULL_CLEAR);
  });

  it('stays out of a race start area and off a race leg', () => {
    const players = [boat(0, 0, 0, 6)];
    const free = placeBeside(open({ players }))!;
    const startAreas = [{ x: free.x, y: free.y + 100, r: 350 }];
    const p = placeBeside(open({ players, startAreas }))!;
    expect(spotFault(open({ players, startAreas }), free.x, free.y, free.heading, free.speed)).toBe('in a start area');
    expect(Math.hypot(p.x - startAreas[0].x, p.y - startAreas[0].y)).toBeGreaterThanOrEqual(350);
    const raceLegs = [{ ax: free.x - 2000, ay: free.y, bx: free.x + 2000, by: free.y }];
    const q = placeBeside(open({ players, raceLegs }))!;
    expect(offLine(q.x, q.y, raceLegs[0].ax, raceLegs[0].ay, raceLegs[0].bx, raceLegs[0].by)).toBeGreaterThanOrEqual(LEG_CLEAR);
  });

  it('does not point a sailing boat into the wind, and leaves a powerboat stopped', () => {
    // The group is motoring dead to windward.
    expect(Math.abs(wrap(headingFor(270 * D, 270 * D, true) - 270 * D))).toBeCloseTo(CLOSE);
    expect(Math.abs(wrap(headingFor(290 * D, 270 * D, true) - 270 * D))).toBeCloseTo(CLOSE);
    expect(headingFor(290 * D, 270 * D, true) / D).toBeCloseTo(320);
    expect(headingFor(270 * D, 270 * D, false) / D).toBeCloseTo(270);
    expect(headingFor(10 * D, 270 * D, true) / D).toBeCloseTo(10);
    expect(startSpeed(1, true) / KT).toBeCloseTo(3);
    expect(startSpeed(12, true) / KT).toBeCloseTo(7);
    expect(startSpeed(6, false)).toBe(0);
    const p = placeBeside(open({ players: [boat(0, 0, 0, 0)], sails: false }))!;
    expect(p.speed).toBe(0);
    // Stopped, she points at them.
    expect(wrap(p.heading - Math.atan2(-p.x, -p.y))).toBeCloseTo(0);
  });
});

const WATERS = ['sf-bay', 'bvi', 'catalina'];
const sight = (over: Partial<Sighting>): Sighting => ({ peer: 'p', water: 'bvi', x: 0, y: 0, cog: 0, sog: 0, seasonTime: 0, skipper: '', boat: '', held: false, fresh: false, racing: '', call: null, age: 0, ...over });

describe('what another page says of itself', () => {
  it('reads a boat report', () => {
    const s = readSighting('abc', { x: 120.5, y: -40, c: 1571, s: 310, t: 1234.5, cs: 'bvi', sk: 'Scott', nm: 'Windfall', hd: 1, rj: 'race-1', nw: 1 }, 2, WATERS)!;
    expect(s).toMatchObject({ peer: 'abc', water: 'bvi', x: 120.5, y: -40, sog: 3.1, skipper: 'Scott', boat: 'Windfall', held: true, fresh: true, racing: 'race-1', age: 2, seasonTime: 1234.5 });
    expect(s.cog).toBeCloseTo(1.571);
  });

  it('takes a page that names no water to be on the Bay', () => {
    expect(readSighting('a', { x: 1, y: 2 }, 0, WATERS)!.water).toBe('sf-bay');
  });

  it('refuses nonsense', () => {
    expect(readSighting('a', null, 0, WATERS)).toBeNull();
    expect(readSighting('a', 'boat', 0, WATERS)).toBeNull();
    expect(readSighting('a', [1, 2], 0, WATERS)).toBeNull();
    expect(readSighting('a', { x: '1', y: 2 }, 0, WATERS)).toBeNull();
    expect(readSighting('a', { x: NaN, y: 2 }, 0, WATERS)).toBeNull();
    expect(readSighting('a', { x: 1e9, y: 2 }, 0, WATERS)).toBeNull();
    expect(readSighting('a', { x: 1, y: 2, cs: 'atlantis' }, 0, WATERS)).toBeNull();
    expect(readSighting('a', { x: 1, y: 2, s: 99999 }, 0, WATERS)).toBeNull();
    expect(readSighting('a', { x: 1, y: 2, s: -5 }, 0, WATERS)).toBeNull();
    expect(readSighting('', { x: 1, y: 2 }, 0, WATERS)).toBeNull();
    expect(readSighting('x'.repeat(80), { x: 1, y: 2 }, 0, WATERS)).toBeNull();
  });

  it('cleans names and ignores the rest', () => {
    const s = readSighting('a', { x: 1, y: 2, sk: '<b>Scott</b>\n' + 'x'.repeat(60), nm: 42, t: 'late', hd: 'yes', rj: 7 }, -3, WATERS)!;
    expect(s.skipper).toBe('bScott/bxxxxxxxxxxxx');
    expect(s.skipper.length).toBeLessThanOrEqual(20);
    expect(s.boat).toBe('');
    expect(Number.isNaN(s.seasonTime)).toBe(true);
    expect(s.held).toBe(false);
    expect(s.racing).toBe('');
    expect(s.age).toBe(0);
  });
});

describe('who is out, in words', () => {
  const out = [sight({ peer: '1', water: 'bvi', skipper: 'Scott' }), sight({ peer: '2', water: 'bvi', boat: 'Windfall' }), sight({ peer: '3', water: 'bvi' }), sight({ peer: '4', water: 'sf-bay', skipper: 'Ana' })];

  it('counts each water, busiest first', () => {
    const t = tally(out, WATERS);
    expect(t.map((w) => [w.water, w.boats])).toEqual([['bvi', 3], ['sf-bay', 1]]);
    expect(busiest(out, WATERS)).toBe('bvi');
    expect(busiest([], WATERS)).toBeNull();
    expect(outLine(t[0], 'the British Virgin Islands')).toBe('3 boats out on the British Virgin Islands now: Scott, Windfall and 1 other');
    expect(outLine(t[1], 'San Francisco Bay')).toBe('1 boat out on San Francisco Bay now: Ana');
  });

  it('keeps the order of the waters when two are as busy as each other', () => {
    expect(busiest([sight({ water: 'bvi' }), sight({ water: 'sf-bay' })], WATERS)).toBe('sf-bay');
  });

  it('lists names', () => {
    expect(listNames([])).toBe('');
    expect(listNames(['Scott'])).toBe('Scott');
    expect(listNames(['Scott', 'Ana'])).toBe('Scott and Ana');
    expect(listNames(['Scott', 'Ana', 'Jo', 'Kim', 'Lee'])).toBe('Scott, Ana, Jo and 2 others');
    expect(callName({ skipper: '', boat: 'Windfall' })).toBe('Windfall');
    expect(callName({ skipper: '', boat: '' })).toBe('Another boat');
  });

  it('changes its key only when a count or a name does', () => {
    const moved = out.map((s) => ({ ...s, x: s.x + 500, age: 9 }));
    expect(tallyKey(moved, WATERS)).toBe(tallyKey(out, WATERS));
    expect(tallyKey(out.slice(1), WATERS)).not.toBe(tallyKey(out, WATERS));
  });

  it('says how far and which way', () => {
    const r = rangeTo({ x: 0, y: 0 }, { x: 1571, y: 1571 });
    expect(whereText(r)).toBe('1.2 nm to the north-east');
    expect(whereShort(r)).toBe('1.2 nm NE');
    expect(distanceText(318)).toBe('320 m');
    expect(whereText(rangeTo({ x: 0, y: 0 }, { x: -300, y: 0 }))).toBe('300 m to the west');
    expect(rangeTo({ x: 0, y: 0 }, { x: -1, y: 0 }).bearing).toBeCloseTo(270 * D);
    expect(nearest({ x: 0, y: 0 }, [{ x: 900, y: 0 }, { x: 0, y: -200 }])!.boat.y).toBe(-200);
    expect(nearest({ x: 0, y: 0 }, [])).toBeNull();
  });

  it('announces an arrival with a way to say hello', () => {
    const near = rangeTo({ x: 0, y: 0 }, { x: 0, y: 600 });
    expect(arrivalLine(near, true)).toBe('has cast off 0.3 nm to the north of you. Hold V to say hello on the radio; Shift+G leads you to her');
    expect(arrivalLine(near, false)).toContain('Press Enter to hail her');
    expect(arrivalLine(rangeTo({ x: 0, y: 0 }, { x: 0, y: HELLO_WITHIN + 500 }), true)).not.toContain('Hold V');
    expect(arrivalLine(rangeTo({ x: 0, y: 0 }, { x: 0, y: 60 }), true)).toContain('right beside you');
    expect(companyLine(['Scott'], { name: 'Scott', range: near })).toBe('Scott is out: 0.3 nm to the north');
    expect(companyLine(['Scott', 'Ana'], { name: 'Ana', range: near })).toBe('Scott and Ana are out: Ana is 0.3 nm to the north');
    expect(companyLine([], null)).toBe('');
  });
});

describe('following a boat', () => {
  it('steers for a point 150 m astern of her', () => {
    const p = followPoint({ x: 0, y: 0, heading: 0, cog: 90 * D, sog: 3 });
    expect(p.x).toBeCloseTo(-150);
    expect(p.y).toBeCloseTo(0);
    // Stopped, astern is off her stern as she lies.
    const q = followPoint({ x: 0, y: 0, heading: 0, cog: 90 * D, sog: 0 });
    expect(q.y).toBeCloseTo(-150);
  });

  it('goes round her, not through her, when coming from ahead', () => {
    const she = { x: 0, y: 0, heading: 0, cog: 0, sog: 3 };
    // Dead ahead of her and a little to starboard: the straight line to the point astern runs down her side.
    const p = followFrom({ x: 20, y: 600 }, she);
    expect(p.x).toBeCloseTo(150);
    expect(p.y).toBeCloseTo(0);
    expect(followFrom({ x: -20, y: 600 }, she).x).toBeCloseTo(-150);
    // From astern, or well off to one side, the point astern is steered for directly.
    expect(followFrom({ x: 0, y: -600 }, she)).toEqual(followPoint(she));
    expect(followFrom({ x: 500, y: 300 }, she)).toEqual(followPoint(she));
  });

  it('steps from the nearest boat outward, then stops', () => {
    const boats = [{ peer: 'far', x: 5000, y: 0 }, { peer: 'near', x: 100, y: 0 }, { peer: 'mid', x: 900, y: 0 }];
    const me = { x: 0, y: 0 };
    expect(nextToFollow(me, boats, null)).toBe('near');
    expect(nextToFollow(me, boats, 'near')).toBe('mid');
    expect(nextToFollow(me, boats, 'mid')).toBe('far');
    expect(nextToFollow(me, boats, 'far')).toBeNull();
    expect(nextToFollow(me, boats, 'gone')).toBe('near');
    expect(nextToFollow(me, [], null)).toBeNull();
  });
});

describe('the mark of a real player', () => {
  it('is one icon and one colour', () => {
    expect(HUMAN.icon).toBe('★');
    expect(HUMAN.colour).toMatch(/^#[0-9a-f]{6}$/);
    expect(humanName('Scott')).toBe('★ Scott');
  });
});

describe('the roll call of who is out, on the website', () => {
  /** Messages a second: each of the boats out re-reports once a gap, and each report goes to every other page. */
  const cost = (boats: number, pages: number) => (boats * pages * 1000) / lobbyGap(pages);

  it('is steady at a report every half minute for a small fleet', () => {
    expect(lobbyGap(1)).toBe(LOBBY_STEADY);
    expect(lobbyGap(6)).toBe(LOBBY_STEADY);
    // Four boats out and two people on the join screen: under one message a second for the whole project.
    expect(cost(4, 6)).toBeLessThan(1);
  });

  it('never costs the project more than two messages a second, however many are out', () => {
    for (const n of [8, 12, 20, 30]) expect(cost(n, n)).toBeLessThanOrEqual(2.0001);
    expect(lobbyGap(500)).toBe(LOBBY_SLOWEST);
  });
});

// ---- the pilot following a boat ---------------------------------------------------------------------

import { Sim, D2R as SIM_D2R, KT as SIM_KT, type BoatSpec, type Environment } from '@slack-tide/sim';
import boatJson from '../../../boats/sloop38.json';
import { Pilot, type FollowTarget } from '../src/input/pilot';
import type { Passage } from '../src/ui/passage';
import { FOLLOW_ASTERN } from '../src/company/sighting';

describe('the route pilot following a boat', () => {
  const spec = boatJson as unknown as BoatSpec;
  // Wind from the north, 12 knots, no stream.
  const env: Environment = { sample: () => ({ windDir: 0, windSpeed: 12 * SIM_KT, currentX: 0, currentY: 0 }) };
  const passage = { marks: [], nextIndex: 0, legOrigin: { x: 0, y: 0 } } as unknown as Passage;

  function chase(leaderKt: number, seconds: number) {
    // The leader reaches east from 400 m ahead and 150 m to one side.
    const leader = { x: 400, y: 150, heading: 90 * SIM_D2R, cog: 90 * SIM_D2R, sog: leaderKt * SIM_KT };
    const sim = new Sim(spec, env, { x: 0, y: 0, headingDeg: 90, speedKt: 5 });
    sim.trimForWind();
    sim.setHelm('wind');
    sim.setCrewTrim(true);
    const said: string[] = [];
    const follow = (): FollowTarget => ({ name: 'Scott', ...followPoint(leader), cog: leader.cog, sog: leader.sog });
    const pilot = new Pilot(sim, passage, { say: (t) => said.push(t), alarm: (t) => said.push(t), follow });
    expect(pilot.followNow()).toBe(true);
    expect(sim.state.helmMode).toBe('route');
    let closest = Infinity;
    const gap = () => Math.hypot(leader.x - sim.state.x, leader.y - sim.state.y);
    const start = gap();
    for (let t = 0; t < seconds; t += 0.5) {
      sim.advance(0.5);
      leader.x += Math.sin(leader.cog) * leader.sog * 0.5;
      leader.y += Math.cos(leader.cog) * leader.sog * 0.5;
      pilot.update();
      closest = Math.min(closest, gap());
    }
    return { sim, pilot, said, start, end: gap(), closest, leader };
  }

  it('closes on a slower boat and settles astern of her without running her down', () => {
    const r = chase(4, 900);
    expect(r.start).toBeGreaterThan(400);
    expect(r.end).toBeLessThan(r.start);
    expect(r.end).toBeLessThan(FOLLOW_ASTERN + 200);
    expect(r.closest).toBeGreaterThan(40);
    expect(r.pilot.engaged).toBe(true);
    expect(r.pilot.tag()).toMatch(/Scott/);
  });

  it('stops up with a boat that is lying stopped, and says so', () => {
    const r = chase(0, 600);
    expect(r.said.some((t) => /Up with Scott/.test(t))).toBe(true);
    expect(r.sim.state.helmMode).toBe('heading');
    expect(r.closest).toBeGreaterThan(40);
  });

  it('is set to follow when next engaged if the helm is in hand', () => {
    const sim = new Sim(spec, env, { x: 0, y: 0, headingDeg: 90, speedKt: 5 });
    sim.setHelm('hand', 0);
    const pilot = new Pilot(sim, passage, { say: () => {}, alarm: () => {}, follow: () => ({ name: 'Scott', x: 500, y: 0, cog: 0, sog: 2 }) });
    expect(pilot.followNow()).toBe(false);
    expect(pilot.mode).toBe('route');
    pilot.toggle();
    expect(sim.state.helmMode).toBe('route');
    expect(sim.state.routeX).toBe(500);
  });
});
