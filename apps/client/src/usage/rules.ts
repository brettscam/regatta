/**
 * The rules of usage recording, all pure so they can be tested without a browser: what an event may carry, how
 * events are gathered into a few inserts a minute, which documented key a key press was, and how a visit is
 * summed up when it ends. `net/web/usage.ts` sends what these produce, and `aboard/usage.ts` watches the sail.
 *
 * What is never recorded: an IP address, an email address, a skipper or boat name, anything the player typed, a key
 * that is not in the Keys tab (`data/keys.ts`), or any key pressed while a text field has the caret.
 */

// ---- events ---------------------------------------------------------------------------------------

/** The kinds of event. The database takes any short lower-case word, so adding one is adding it here. */
export type EventKind = 'visit' | 'home' | 'join' | 'choice' | 'sail' | 'beat' | 'first' | 'moment' | 'error' | 'rating' | 'end';

/** The moments worth a row of their own: `data.id` of a `moment` event. */
export type Moment =
  | 'aground' | 'capsize' | 'knockdown' | 'tow'
  | 'race-join' | 'race-start' | 'race-finish' | 'race-abandon'
  | 'hail' | 'radio' | 'tender' | 'dive' | 'ashore'
  | 'board' | 'feedback' | 'signin-start' | 'signin-done' | 'gfx-drop';

export type Value = string | number | boolean | string[];
export type EventData = Record<string, Value>;

/** One event waiting to be sent. `t` is this page's clock when it happened, in milliseconds. */
export interface Queued { kind: string; data: EventData; t: number }

const KIND = /^[a-z][a-z0-9-]{0,23}$/;
const WORD = 64;
const LIST = 48;
const FIELDS = 24;

/**
 * An event's data made safe to send: short words, finite numbers, lists of short words, and nothing else.
 * Numbers are rounded to one decimal. Anything that is not the right shape is left out, not sent as it is.
 */
export function tidy(data: Record<string, unknown> | undefined, word = WORD): EventData {
  const out: EventData = {};
  if (!data) return out;
  let n = 0;
  for (const [key, v] of Object.entries(data)) {
    if (n >= FIELDS || !/^[a-z][a-z0-9_]{0,11}$/i.test(key)) continue;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) continue;
      out[key] = Math.round(v * 10) / 10;
    } else if (typeof v === 'boolean') out[key] = v ? 1 : 0;
    else if (typeof v === 'string') out[key] = v.slice(0, word);
    else if (Array.isArray(v)) out[key] = v.filter((x): x is string => typeof x === 'string').slice(0, LIST).map((x) => x.slice(0, 16));
    else continue;
    n++;
  }
  return out;
}

export function validKind(kind: string): boolean {
  return KIND.test(kind);
}

// ---- batching -------------------------------------------------------------------------------------

/** Never more inserts than one in this many milliseconds: three a minute. */
export const FLUSH_GAP = 20000;
/** An event waits at most this long once the gap allows. */
export const FLUSH_AGE = 15000;
/** This many waiting go at once, the gap allowing. */
export const FLUSH_SIZE = 20;
/** More than this waiting and the newest are dropped: the page is offline, or something is looping. */
export const QUEUE_MOST = 60;
/** Events one page load may send in all. */
export const SESSION_MOST = 1500;
/** The database's clock is used for when an event happened: each row says how many seconds ago it was, up to this. */
export const AGO_MOST = 900;

/** A row as the database takes it. `_ago` in the data is seconds before the insert that it happened. */
export interface Row { device: string; session: string; uid: string | null; kind: string; data: EventData; v: string }

/**
 * Gathers events and says when to send them. It knows nothing of the network: `take` hands over what is due, and
 * the caller sends it. A batch that fails is handed back once with `retry`; failing again, it is dropped.
 */
export class Batcher {
  private queue: Queued[] = [];
  private lastFlush = -Infinity;
  private total = 0;
  /** Events refused because the queue or the session was full. For measuring. */
  dropped = 0;

  add(kind: string, data: Record<string, unknown> | undefined, now: number): boolean {
    if (!validKind(kind) || this.total >= SESSION_MOST || this.queue.length >= QUEUE_MOST) {
      this.dropped++;
      return false;
    }
    this.total++;
    this.queue.push({ kind, data: tidy(data, kind === 'error' ? 200 : WORD), t: now });
    return true;
  }

  get waiting(): number {
    return this.queue.length;
  }

  /** True when there is something to send and it is time. */
  due(now: number): boolean {
    if (!this.queue.length || now - this.lastFlush < FLUSH_GAP) return false;
    return this.queue.length >= FLUSH_SIZE || now - this.queue[0].t >= FLUSH_AGE;
  }

  /** Milliseconds until something will be due, or null with nothing waiting. */
  wait(now: number): number | null {
    if (!this.queue.length) return null;
    const gap = this.lastFlush + FLUSH_GAP - now;
    const age = this.queue.length >= FLUSH_SIZE ? 0 : this.queue[0].t + FLUSH_AGE - now;
    return Math.max(0, gap, age);
  }

  /** Everything waiting, to be sent now. `force` is for the page closing: the gap does not apply. */
  take(now: number, force = false): Queued[] {
    if (!force && !this.due(now)) return [];
    const out = this.queue;
    this.queue = [];
    if (out.length) this.lastFlush = now;
    return out;
  }
}

/** The rows of a batch, each saying how long ago it happened. */
export function rows(batch: readonly Queued[], who: { device: string; session: string; uid: string | null; v: string }, now: number): Row[] {
  return batch.map((e) => ({
    device: who.device, session: who.session, uid: who.uid, kind: e.kind, v: who.v,
    data: { ...e.data, _ago: Math.max(0, Math.min(AGO_MOST, Math.round((now - e.t) / 1000))) },
  }));
}

/** True when this browser has asked not to be recorded: Do Not Track, or the game's own switch. */
export function optedOut(doNotTrack: string | null | undefined, stored: string | null | undefined): boolean {
  return doNotTrack === '1' || stored === '1';
}

// ---- the visit ------------------------------------------------------------------------------------

export type DeviceClass = 'desktop' | 'phone' | 'tablet';

/** Phone, tablet or desktop, from what the browser says of itself and the size of its screen. */
export function deviceClass(ua: string, width: number, height: number, touch: boolean): DeviceClass {
  const short = Math.min(width, height);
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
  if (/iPhone|iPod|Mobile|Windows Phone/i.test(ua)) return short >= 600 ? 'tablet' : 'phone';
  // An iPad says it is a Mac. A Mac has no touch screen.
  if (touch && /Macintosh/i.test(ua)) return 'tablet';
  if (touch && short < 500) return 'phone';
  return 'desktop';
}

/** The host a visitor came from, and nothing else of the address: no path, no query. Empty for none, or for this site. */
export function referrerHost(referrer: string, own: string): string {
  try {
    if (!referrer) return '';
    const host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, '');
    return host === own.toLowerCase().replace(/^www\./, '') ? '' : host.slice(0, 60);
  } catch {
    return '';
  }
}

const tag = (v: string | null): string => (v ?? '').toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 40);

/** The campaign tags of a link: utm_source, utm_medium, utm_campaign, each cut to a short plain word. */
export function utm(search: string): { us?: string; um?: string; uc?: string } {
  const q = new URLSearchParams(search);
  const out: { us?: string; um?: string; uc?: string } = {};
  const us = tag(q.get('utm_source'));
  const um = tag(q.get('utm_medium'));
  const uc = tag(q.get('utm_campaign'));
  if (us) out.us = us;
  if (um) out.um = um;
  if (uc) out.uc = uc;
  return out;
}

/** An error's message and where it was thrown, cut short. The file is its name only, never a whole address. */
export function errorData(message: unknown, file: unknown, line: unknown): { msg: string; at: string } {
  const msg = String(message ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const name = typeof file === 'string' ? file.split(/[?#]/)[0].split('/').pop() ?? '' : '';
  return { msg, at: `${name.slice(0, 60)}${typeof line === 'number' && line > 0 ? `:${line}` : ''}` };
}

/** Errors recorded from one page load at most. */
export const ERRORS_MOST = 5;

// ---- the funnel -----------------------------------------------------------------------------------

/** The steps from arriving to half an hour aboard, in order. The dashboard and the database use the same ids. */
export const FUNNEL: ReadonlyArray<{ id: string; name: string; minutes?: number }> = [
  { id: 'visit', name: 'Opened the page' },
  { id: 'home', name: 'Saw the home screen' },
  { id: 'join', name: 'Opened the way in' },
  { id: 'sail', name: 'Cast off' },
  { id: 'm1', name: '1 minute aboard', minutes: 1 },
  { id: 'm5', name: '5 minutes aboard', minutes: 5 },
  { id: 'm15', name: '15 minutes aboard', minutes: 15 },
  { id: 'm30', name: '30 minutes aboard', minutes: 30 },
];

/**
 * The furthest step a visit reached. `join` is passed over by a returning player, who casts off from the home
 * screen, so a visit that sailed is past it whether or not it was shown.
 */
export function funnelStep(v: { home: boolean; join: boolean; sailed: boolean; aboard: number }): string {
  if (v.sailed) {
    for (let i = FUNNEL.length - 1; i >= 0; i--) {
      const m = FUNNEL[i].minutes;
      if (m !== undefined && v.aboard >= m * 60) return FUNNEL[i].id;
    }
    return 'sail';
  }
  return v.join ? 'join' : v.home ? 'home' : 'visit';
}

// ---- how a visit ended ----------------------------------------------------------------------------

/** Where the player is in the page. */
export type Where = 'boot' | 'home' | 'join' | 'sail';

export interface LastLook {
  where: Where;
  device: DeviceClass;
  /** Seconds the page has been open, and seconds aboard. */
  page: number;
  aboard: number;
  /** Metres sailed, and how many times a sailing key or a part of the boat was used. */
  metres: number;
  keys: number;
  aground: boolean;
  capsized: boolean;
  inIrons: boolean;
  racing: boolean;
  held: boolean;
  tender: boolean;
  diving: boolean;
  ashore: boolean;
  holed: boolean;
}

export type LastState =
  | 'phone-bounce' | 'left-at-once' | 'on-home-screen' | 'on-join-screen'
  | 'never-moved' | 'no-keys-pressed' | 'aground' | 'in-irons' | 'capsized' | 'holed'
  | 'sailing' | 'racing' | 'anchored' | 'in-tender' | 'diving' | 'ashore';

/** In plain words, for the dashboard. */
export const LAST_NAMES: Record<LastState, string> = {
  'phone-bounce': 'Left within half a minute, on a phone',
  'left-at-once': 'Left within ten seconds',
  'on-home-screen': 'On the home screen',
  'on-join-screen': 'On the way in, choosing',
  'never-moved': 'Aboard, but the boat never moved',
  'no-keys-pressed': 'Aboard, without pressing a sailing key',
  aground: 'Aground',
  'in-irons': 'Stopped head to wind',
  capsized: 'Knocked down or capsized',
  holed: 'Holed',
  sailing: 'Sailing',
  racing: 'In a race',
  anchored: 'At anchor or tied up',
  'in-tender': 'Out in the tender',
  diving: 'Diving',
  ashore: 'Ashore on foot',
};

/** The boat has not really gone anywhere under this many metres. */
export const MOVED = 30;

/**
 * What the player was doing when last seen. Trouble comes before everything else aboard, since that is the question:
 * did she leave because she was stuck?
 */
export function lastState(l: LastLook): LastState {
  if (l.where !== 'sail') {
    if (l.device === 'phone' && l.page < 30) return 'phone-bounce';
    if (l.page < 10) return 'left-at-once';
    return l.where === 'join' ? 'on-join-screen' : 'on-home-screen';
  }
  if (l.diving) return 'diving';
  if (l.ashore) return 'ashore';
  if (l.tender) return 'in-tender';
  if (l.holed) return 'holed';
  if (l.capsized) return 'capsized';
  if (l.aground) return 'aground';
  if (l.racing) return 'racing';
  if (l.held) return 'anchored';
  if (l.keys === 0) return 'no-keys-pressed';
  if (l.metres < MOVED) return 'never-moved';
  if (l.inIrons) return 'in-irons';
  return 'sailing';
}

/** The states that mean the player was stuck, or never got going. */
export const STUCK: readonly LastState[] = ['never-moved', 'no-keys-pressed', 'aground', 'in-irons', 'capsized', 'holed'];
