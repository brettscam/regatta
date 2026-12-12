import { describe, expect, it } from 'vitest';
import { SAMPLE_FLOOR, lessons, pct, type Report } from '../src/usage/report';

/** A hundred visits, sixty sails, most of them short. */
function report(over: Partial<Report> = {}): Report {
  return {
    totals: { visitors: 90, sessions: 100, sailed: 60, signed_in: 4, returning_devices: 10, no_webgl: 0, lessons: 30, median_secs: 240, devices_two_days: 5, peak: 6, peak_ever: 9 },
    days: [{ day: '2026-12-10', visitors: 90, sessions: 100, sailed: 60, peak: 6 }],
    funnel: { visit: 100, home: 95, join: 70, sail: 60, m1: 50, m5: 28, m15: 12, m30: 5 },
    referrers: [{ ref: 'reddit.com', src: '', sessions: 60, sailed: 45, m5: 20 }, { ref: 'linkedin.com', src: '', sessions: 30, sailed: 9, m5: 4 }, { ref: 'direct', src: '', sessions: 10, sailed: 6, m5: 4 }],
    devices: [{ dev: 'desktop', sessions: 62, sailed: 60, m5: 28, no_webgl: 0, median_secs: 240 }, { dev: 'phone', sessions: 38, sailed: 0, m5: 0, no_webgl: 0, median_secs: 0 }],
    waters: [{ id: 'sf-bay', sessions: 50, median_secs: 240 }, { id: 'bvi', sessions: 10, median_secs: 400 }],
    boats: [{ id: 'cruiser38', sessions: 60, median_secs: 240 }],
    aboard: [{ id: 'under-1', sessions: 10 }, { id: '1-5', sessions: 22 }, { id: '5-15', sessions: 16 }, { id: '15-30', sessions: 7 }, { id: '30-60', sessions: 4 }, { id: 'over-60', sessions: 1 }],
    last: [
      { id: 'phone-bounce', sailed: false, dev: 'phone', sessions: 30 }, { id: 'on-home-screen', sailed: false, dev: 'phone', sessions: 10 },
      { id: 'no-keys-pressed', sailed: true, dev: 'desktop', sessions: 25 }, { id: 'aground', sailed: true, dev: 'desktop', sessions: 12 },
      { id: 'sailing', sailed: true, dev: 'desktop', sessions: 20 }, { id: 'in-irons', sailed: true, dev: 'desktop', sessions: 3 },
    ],
    keys: [{ id: 'steer', sessions: 33, median_s: 20 }, { id: 'main', sessions: 14, median_s: 95 }, { id: 'jib', sessions: 9, median_s: 140 }, { id: 'tack', sessions: 12, median_s: 200 }, { id: 'tow', sessions: 3, median_s: 300 }, { id: 'board', sessions: 6, median_s: 60 }],
    moments: [{ id: 'aground', sessions: 15, n: 22, times: 0, secs: 0 }],
    board: [{ tab: 'keys', sessions: 5 }],
    errors: [],
    ratings: { n: 0, average: 0, stars: [0, 0, 0, 0, 0] },
    ...over,
  };
}

const text = (r: Report): string => lessons(r).map((l) => l.text).join('\n');

describe('the lessons panel', () => {
  it('says only that there is not enough yet, under the floor', () => {
    const r = report();
    r.totals.sessions = SAMPLE_FLOOR - 1;
    r.totals.sailed = 7;
    const out = lessons(r);
    expect(out).toHaveLength(1);
    expect(out[0].text).toMatch(/^Not enough data yet: 19 visits and 7 sails/);
  });

  it('says nothing about keys when few have sailed, and says why', () => {
    const r = report();
    r.totals.sailed = 6;
    const out = text(r);
    expect(out).toMatch(/Only 6 sails in this range: not enough yet/);
    expect(out).not.toMatch(/mainsheet|Tack|end aground/);
  });

  it('reports what the numbers show, as they are', () => {
    const out = text(report());
    expect(out).toContain('60% of visits cast off (60 of 100).');
    expect(out).toContain('Phones are 38% of visits and none reach a sail (desktop: 97%).');
    expect(out).toContain('42% of sails end without a sailing key being pressed');
    expect(out).toContain('20% of sails end aground. The tow key (U) was used on 5% of sails.');
    expect(out).toContain('the mainsheet (W, S) on 23% of sails and the jib (Q, E) on 15%');
    expect(out).toContain('Tack (T) is used on 20% of sails');
    expect(out).toContain('Half of sails last under 4 minutes. 20% last 15 minutes or more.');
    expect(out).toContain('Visitors from reddit.com cast off 75% of the time, from linkedin.com 30%.');
  });

  it('names the biggest drop between steps everyone must pass', () => {
    const out = text(report());
    expect(out).toContain('The biggest drop is between a minute aboard and 5 minutes aboard: 44% of the 50 who got that far went no further.');
  });

  it('does not make a claim about a small group: 3 of 60 in irons is not a lesson, and 10 direct visits are not compared', () => {
    const out = text(report());
    expect(out).not.toMatch(/head to wind/);
    expect(out).not.toMatch(/from direct/);
  });

  it('says how phones get on only once enough phones have come', () => {
    const r = report();
    r.devices = [{ dev: 'desktop', sessions: 92, sailed: 60, m5: 28, no_webgl: 0, median_secs: 240 }, { dev: 'phone', sessions: 8, sailed: 0, m5: 0, no_webgl: 0, median_secs: 0 }];
    const out = text(r);
    expect(out).toContain('Phones are 8% of visits (8): not enough yet to say how they get on.');
    expect(out).not.toMatch(/none reach a sail/);
  });

  it('mentions ratings from five, errors when there are any, and a 3D view that would not start', () => {
    const r = report({ ratings: { n: 6, average: 4.33, stars: [0, 0, 1, 2, 3] }, errors: [{ msg: 'x is undefined', loc: 'index.js:10', n: 9, sessions: 7, last_seen: '2026-12-10T10:00:00Z' }] });
    r.totals.no_webgl = 4;
    const out = text(r);
    expect(out).toContain('6 ratings, 4.3 stars on average.');
    expect(out).toContain('Errors were recorded on about 7 visits. The commonest: "x is undefined".');
    expect(out).toContain('The 3D view failed to start on 4 visits (4%).');
    expect(text(report({ ratings: { n: 4, average: 5, stars: [0, 0, 0, 0, 4] } }))).not.toMatch(/ratings/);
  });

  it('survives a report with pieces missing or wrong', () => {
    const broken = { totals: { sessions: 50, sailed: 30 } } as unknown as Report;
    expect(() => lessons(broken)).not.toThrow();
    expect(() => lessons({} as Report)).not.toThrow();
    expect(lessons({} as Report)[0].text).toMatch(/Not enough data yet/);
  });

  it('works out a share without dividing by nothing', () => {
    expect(pct(1, 3)).toBe(33);
    expect(pct(5, 0)).toBe(0);
  });
});
