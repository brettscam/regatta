import { KEY_NAMES } from './keys';
import { LAST_NAMES, type LastState } from './rules';

/**
 * What the database's `usage_report` function returns (supabase/migrations), and the Lessons panel of the owner's
 * dashboard: a pure function from those totals to a few plain sentences. A sentence is only written when the
 * numbers under it are enough to mean something, and says only what they show.
 */
export interface Report {
  totals: {
    visitors: number; sessions: number; sailed: number; signed_in: number; returning_devices: number; no_webgl: number;
    lessons: number; median_secs: number; devices_two_days: number; peak: number; peak_ever: number;
  };
  days: Array<{ day: string; visitors: number; sessions: number; sailed: number; peak: number }>;
  funnel: Record<'visit' | 'home' | 'join' | 'sail' | 'm1' | 'm5' | 'm15' | 'm30', number>;
  referrers: Array<{ ref: string; src: string; sessions: number; sailed: number; m5: number }>;
  devices: Array<{ dev: string; sessions: number; sailed: number; m5: number; no_webgl: number; median_secs: number }>;
  waters: Array<{ id: string; sessions: number; median_secs: number }>;
  boats: Array<{ id: string; sessions: number; median_secs: number }>;
  aboard: Array<{ id: string; sessions: number }>;
  last: Array<{ id: string; sailed: boolean; dev: string; sessions: number }>;
  keys: Array<{ id: string; sessions: number; median_s: number | null }>;
  moments: Array<{ id: string; sessions: number; n: number; times: number; secs: number }>;
  board: Array<{ tab: string | null; sessions: number }>;
  errors: Array<{ msg: string | null; loc: string | null; n: number; sessions: number; last_seen: string }>;
  ratings: { n: number; average: number; stars: number[] };
}

/** Fewer visits, or sails, than this and nothing is concluded from them. */
export const SAMPLE_FLOOR = 20;

export interface Lesson {
  /** `warn` is something to fix, `good` something that works, `info` neither. */
  tone: 'warn' | 'good' | 'info';
  text: string;
}

/** A share as a whole percentage. */
export function pct(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

const minutes = (secs: number): string => (secs < 90 ? `${Math.round(secs)} seconds` : `${Math.round(secs / 60)} minutes`);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** The steps of the funnel that every visit that goes on has to pass, in order. The way in is not one: a returning player casts off from the home screen. */
const STEPS: Array<[keyof Report['funnel'], string]> = [
  ['visit', 'opening the page'], ['home', 'the home screen'], ['sail', 'casting off'],
  ['m1', 'a minute aboard'], ['m5', '5 minutes aboard'], ['m15', '15 minutes aboard'], ['m30', '30 minutes aboard'],
];

/**
 * The lessons of a range of dates. Each claim has its own floor: one about visits needs `SAMPLE_FLOOR` visits, one
 * about sailing needs that many sails. With neither, the one thing said is that there is not enough yet.
 */
export function lessons(r: Report, floor = SAMPLE_FLOOR): Lesson[] {
  const out: Lesson[] = [];
  const visits = num(r.totals?.sessions);
  const sails = num(r.totals?.sailed);
  if (visits < floor) {
    return [{ tone: 'info', text: `Not enough data yet: ${visits} ${visits === 1 ? 'visit' : 'visits'} and ${sails} ${sails === 1 ? 'sail' : 'sails'} in this range. Lessons start at ${floor} visits.` }];
  }

  // ---- getting aboard ----
  const cast = pct(sails, visits);
  out.push({ tone: cast >= 50 ? 'good' : cast < 25 ? 'warn' : 'info', text: `${cast}% of visits cast off (${sails} of ${visits}).` });

  let worst: { from: string; to: string; lost: number; of: number } | null = null;
  // Up to five minutes aboard: people leaving after that is a sail ending, not a way in that failed.
  for (let i = 1; i < 5; i++) {
    const before = num(r.funnel?.[STEPS[i - 1][0]]);
    const after = num(r.funnel?.[STEPS[i][0]]);
    if (before < floor) break;
    const lost = pct(before - after, before);
    if (!worst || lost > worst.lost) worst = { from: STEPS[i - 1][1], to: STEPS[i][1], lost, of: before };
  }
  if (worst && worst.lost >= 20) out.push({ tone: worst.lost >= 50 ? 'warn' : 'info', text: `The biggest drop is between ${worst.from} and ${worst.to}: ${worst.lost}% of the ${worst.of} who got that far went no further.` });

  // ---- phones ----
  const phone = r.devices?.find((d) => d.dev === 'phone');
  const desk = r.devices?.find((d) => d.dev === 'desktop');
  if (phone && phone.sessions >= floor) {
    const share = pct(phone.sessions, visits);
    const reach = phone.sailed === 0 ? 'none reach a sail' : `${pct(phone.sailed, phone.sessions)}% reach a sail`;
    const beside = desk && desk.sessions >= floor ? ` (desktop: ${pct(desk.sailed, desk.sessions)}%)` : '';
    const stay = phone.sailed >= floor ? `, and ${pct(phone.m5, phone.sailed)}% of those stay 5 minutes` : '';
    out.push({ tone: pct(phone.sailed, phone.sessions) < 25 ? 'warn' : 'info', text: `Phones are ${share}% of visits and ${reach}${beside}${stay}.` });
  } else if (phone && phone.sessions > 0) {
    out.push({ tone: 'info', text: `Phones are ${pct(phone.sessions, visits)}% of visits (${phone.sessions}): not enough yet to say how they get on.` });
  }
  const noGl = num(r.totals.no_webgl);
  if (noGl > 0) out.push({ tone: 'warn', text: `The 3D view failed to start on ${noGl} ${noGl === 1 ? 'visit' : 'visits'} (${pct(noGl, visits)}%).` });

  // ---- sources ----
  const sources = (r.referrers ?? []).map((x) => ({ name: x.src || x.ref, sessions: x.sessions, sailed: x.sailed })).filter((x) => x.sessions >= floor);
  if (sources.length >= 2) {
    const by = [...sources].sort((a, b) => b.sailed / b.sessions - a.sailed / a.sessions);
    const best = by[0];
    const least = by[by.length - 1];
    if (pct(best.sailed, best.sessions) - pct(least.sailed, least.sessions) >= 10) {
      out.push({ tone: 'info', text: `Visitors from ${best.name} cast off ${pct(best.sailed, best.sessions)}% of the time, from ${least.name} ${pct(least.sailed, least.sessions)}%.` });
    }
  }

  // ---- aboard ----
  if (sails < floor) {
    out.push({ tone: 'info', text: `Only ${sails} ${sails === 1 ? 'sail' : 'sails'} in this range: not enough yet to say anything about keys or where sails end.` });
    return out;
  }

  out.push({ tone: 'info', text: `Half of sails last under ${minutes(num(r.totals.median_secs))}. ${pct(num(r.funnel?.m15), sails)}% last 15 minutes or more.` });

  const ended = new Map<string, number>();
  for (const l of r.last ?? []) if (l.sailed) ended.set(l.id, (ended.get(l.id) ?? 0) + l.sessions);
  const end = (id: LastState): number => pct(ended.get(id) ?? 0, sails);
  if (end('no-keys-pressed') >= 5) out.push({ tone: end('no-keys-pressed') >= 20 ? 'warn' : 'info', text: `${end('no-keys-pressed')}% of sails end without a sailing key being pressed or a sheet touched.` });
  const stuck: Array<[LastState, string]> = [['aground', 'aground'], ['in-irons', 'stopped head to wind'], ['capsized', 'knocked down or capsized'], ['never-moved', 'with the boat never having moved'], ['holed', 'holed']];
  for (const [id, words] of stuck) {
    // A handful of sails is not a pattern.
    if (end(id) < 5 || (ended.get(id) ?? 0) < 5) continue;
    const tow = id === 'aground' ? ` The tow key (U) was used on ${pct(key(r, 'tow'), sails)}% of sails.` : '';
    out.push({ tone: end(id) >= 15 ? 'warn' : 'info', text: `${end(id)}% of sails end ${words}.${tow}` });
  }

  // ---- keys ----
  const used = (id: string): number => pct(key(r, id), sails);
  const sheets = `the mainsheet (W, S) on ${used('main')}% of sails and the jib (Q, E) on ${used('jib')}%`;
  out.push({ tone: Math.max(used('main'), used('jib')) < 50 ? 'warn' : 'info', text: `The wheel (A, D) is used on ${used('steer')}% of sails, ${sheets}.` });
  const tack = r.keys?.find((k) => k.id === 'tack');
  out.push({ tone: used('tack') < 30 ? 'warn' : 'info', text: `Tack (T) is used on ${used('tack')}% of sails${tack && tack.sessions >= 5 && tack.median_s !== null ? `; half of those who do first press it within ${minutes(num(tack.median_s))}` : ''}.` });
  if (used('pilot') >= 40) out.push({ tone: 'info', text: `The autopilot (P) is used on ${used('pilot')}% of sails.` });
  const help = Math.max(used('board'), used('strip'));
  out.push({ tone: 'info', text: `${used('board')}% of sails open the board (B) and ${used('strip')}% the key reminder (/)${help < 15 ? ': few go looking for the keys' : ''}.` });
  const never = (r.keys ?? []).length ? Object.keys(KEY_NAMES).filter((id) => !r.keys.some((k) => k.id === id)) : [];
  if (never.length && never.length <= 12) out.push({ tone: 'info', text: `Never used in this range: ${never.map((id) => KEY_NAMES[id]).join(', ')}.` });

  // ---- what they thought ----
  if (num(r.ratings?.n) >= 5) out.push({ tone: r.ratings.average >= 4 ? 'good' : r.ratings.average < 3 ? 'warn' : 'info', text: `${r.ratings.n} ratings, ${Number(r.ratings.average).toFixed(1)} stars on average.` });
  const errors = (r.errors ?? []).reduce((n, e) => n + num(e.sessions), 0);
  if (errors > 0 && r.errors[0]) out.push({ tone: pct(errors, visits) >= 5 ? 'warn' : 'info', text: `Errors were recorded on about ${errors} visits. The commonest: "${(r.errors[0].msg ?? '').slice(0, 90)}".` });
  return out;
}

/** Sails on which a key was used. */
function key(r: Report, id: string): number {
  return num(r.keys?.find((k) => k.id === id)?.sessions);
}

/** A last state in plain words, whatever the database holds. */
export function lastName(id: string): string {
  return (LAST_NAMES as Record<string, string>)[id] ?? id;
}
