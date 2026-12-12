/**
 * The rules of the radio as people use it with each other: who is on the channel, what a message may be, how often
 * one may be sent, who is muted, and what the set says about the microphone. All of it is pure, so it can be tested
 * without a browser. `radio.ts` and `vhfLight.ts` do what these say; `net/fleet.ts` cleans what it receives with them.
 *
 * Everything that arrives from another page is that page's word. It is cleaned here before it is shown, and it is
 * only ever put on the screen as text.
 */

/** The longest message one boat may send another, in characters. */
export const HAIL_MOST = 160;
/** The longest name shown for a skipper or a boat. */
export const NAME_MOST = 24;

// Control characters, the marks that reverse the direction of text, and characters that take no room.
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿￹-￻]/g;

/**
 * A message as it may be shown: plain text on one line, nothing invisible in it, no longer than `most` characters.
 * Anything that is not a string is no message at all.
 */
export function cleanText(raw: unknown, most = HAIL_MOST): string {
  if (typeof raw !== 'string') return '';
  // Cut first, so a very long string costs nothing to clean.
  const text = raw.slice(0, most * 8).replace(/[\t\n\v\f\r]+/g, ' ').replace(UNSEEN, '').replace(/\s+/g, ' ').trim();
  // By whole characters: half of a pair is not left on the end.
  const chars = Array.from(text);
  return (chars.length > most ? chars.slice(0, most).join('') : text).trim();
}

/**
 * A name as it may be shown: cleaned like a message, shorter, and without the angle brackets a tag is written in.
 * An apostrophe stays ("Dad's Dream"), so a name is still escaped wherever it is put into markup.
 */
export function cleanName(raw: unknown, most = NAME_MOST): string {
  return cleanText(cleanText(raw, most * 2).replace(/[<>]/g, ''), most);
}

// ---- ready-made calls -----------------------------------------------------------------------------

/**
 * The calls a new sailor would want, to send without typing. `landmark` is a place on this water to race to.
 * They go out as ordinary hails, so a boat running an older copy of the game reads them too.
 */
export function quickCalls(landmark: string): string[] {
  const mark = cleanName(landmark, 28) || 'the next point';
  return [
    'Hello! Anyone sailing nearby?',
    `Race you to ${mark}?`,
    'Which way is the wind?',
    'Following you',
    'Wait for me',
    'Nice sailing!',
    'Thanks, fair winds',
  ];
}

/**
 * A place to race to: the nearest named place that is far enough off to be a race and near enough to be seen.
 * Null when the water has none in reach.
 */
export function landmarkFor(places: ReadonlyArray<{ name: string; x: number; y: number }>, x: number, y: number): string | null {
  let best: string | null = null;
  let score = Infinity;
  for (const p of places) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < 800 || d > 15000 || !p.name) continue;
    // About two miles is a good race.
    const s = Math.abs(d - 3500);
    if (s < score) {
      score = s;
      best = p.name;
    }
  }
  return best;
}

/** Step through the ready-made calls with the arrow keys. -1 is the player's own words. */
export function stepCall(at: number, by: number, count: number): number {
  if (count <= 0) return -1;
  const next = at + by;
  return next < -1 ? count - 1 : next >= count ? -1 : next;
}

// ---- how often -----------------------------------------------------------------------------------

/**
 * How often one boat may send, or be heard. A few messages may follow each other closely, and then no more until
 * some of them are `span` seconds old. Times are seconds on any clock that only goes forward.
 */
export class HailGate {
  private readonly sent: number[] = [];

  /**
   * @param most messages allowed in any `span` seconds
   * @param gap seconds between two messages at the least
   */
  constructor(private readonly most = 5, private readonly span = 30, private readonly gap = 1.5) {}

  /** Seconds until the next message may go. 0 when one may go now. */
  wait(now: number): number {
    while (this.sent.length && now - this.sent[0] >= this.span) this.sent.shift();
    const last = this.sent[this.sent.length - 1];
    const close = last === undefined ? 0 : Math.max(0, last + this.gap - now);
    const full = this.sent.length >= this.most ? Math.max(0, this.sent[0] + this.span - now) : 0;
    return Math.max(close, full);
  }

  /** True, and counted, when a message may go now. */
  allow(now: number): boolean {
    if (this.wait(now) > 0) return false;
    this.sent.push(now);
    return true;
  }
}

/** What this boat may send: five in half a minute. */
export const sendGate = (): HailGate => new HailGate(5, 30, 1.5);
/** What is taken from any one other boat: a little more than she is allowed to send, so an honest boat is never cut short. */
export const hearGate = (): HailGate => new HailGate(7, 30, 0.6);

// ---- muting --------------------------------------------------------------------------------------

export const MUTE_STORE = 'regatta.radio.mutes';
const MUTES_MOST = 200;

/** Somebody this device has muted for good: her id from the platform, the name she had then, and when (seconds since 1970). */
export interface Muted { id: string; name: string; at: number }

/** Whatever was saved, made safe. */
export function readMutes(raw: unknown): Muted[] {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const out: Muted[] = [];
  const seen = new Set<string>();
  for (const v of raw.slice(0, MUTES_MOST * 2)) {
    if (!v || typeof v !== 'object') continue;
    const { id, name, at } = v as Record<string, unknown>;
    if (typeof id !== 'string' || !id || id.length > 64 || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: cleanName(name), at: typeof at === 'number' && Number.isFinite(at) && at > 0 ? Math.floor(at) : 0 });
    if (out.length >= MUTES_MOST) break;
  }
  return out;
}

/**
 * Who this player does not want to hear, by voice or in writing.
 *
 * Someone the platform gives an id for (a signed-in player) is muted by that id, and that is kept on the device:
 * she stays muted on every later sail. Someone with no id (a guest) can only be told apart by the id of her page,
 * which is new every time she opens the game, so she is muted until this sail ends.
 * The caller saves `saved()` when `dirty` is set.
 */
export class MuteList {
  dirty = false;
  private readonly kept = new Map<string, Muted>();
  private readonly session = new Set<string>();

  constructor(saved: readonly Muted[] = []) {
    for (const m of saved) this.kept.set(m.id, m);
  }

  isMuted(peer: string, uid?: string | null): boolean {
    return this.session.has(peer) || (!!uid && this.kept.has(uid));
  }

  /** Mute her, or stop muting her. Returns true when she is muted afterwards. */
  toggle(peer: string, uid: string | null | undefined, name: string, now: number): boolean {
    const on = !this.isMuted(peer, uid);
    if (on) {
      this.session.add(peer);
      if (uid) {
        this.kept.set(uid, { id: uid, name: cleanName(name), at: Math.floor(now) });
        // The oldest go when the list is full.
        while (this.kept.size > MUTES_MOST) this.kept.delete(this.kept.keys().next().value as string);
        this.dirty = true;
      }
    } else {
      this.session.delete(peer);
      if (uid && this.kept.delete(uid)) this.dirty = true;
    }
    return on;
  }

  /** How many are muted for good. */
  get count(): number {
    return this.kept.size;
  }

  saved(): Muted[] {
    return [...this.kept.values()];
  }
}

// ---- who is on the channel -------------------------------------------------------------------------

/** Another player's boat, as far as the radio is concerned. */
export interface Station {
  peer: string;
  /** The skipper's name and the boat's, either of which may be empty. */
  name: string;
  boatName: string;
  x: number;
  y: number;
  userId?: string;
}

/** One skipper on the channel. */
export interface Skipper {
  peer: string;
  uid: string | null;
  /** What to call her: her own name, or her boat's, or "A skipper". */
  name: string;
  boat: string;
  /** Metres away. */
  range: number;
  talking: boolean;
  muted: boolean;
}

/** What to call another player. */
export function callName(b: { name: string; boatName: string }): string {
  return cleanName(b.name) || cleanName(b.boatName) || 'A skipper';
}

/**
 * The skippers on the channel, nearest first. Today the channel is the whole water: a hail and a voice both reach
 * every boat on it, however far off. A muted skipper is still listed (she can hear this boat), but never as talking.
 */
export function channel(boats: readonly Station[], me: { x: number; y: number }, talking: (peer: string) => boolean, muted: (peer: string, uid: string | null) => boolean): Skipper[] {
  return boats.map((b): Skipper => {
    const uid = b.userId || null;
    const off = muted(b.peer, uid);
    return { peer: b.peer, uid, name: callName(b), boat: cleanName(b.boatName), range: Math.hypot(b.x - me.x, b.y - me.y), talking: !off && talking(b.peer), muted: off };
  }).sort((a, b) => a.range - b.range || (a.peer < b.peer ? -1 : 1));
}

/** The few names the light has room for: whoever is talking first, then the nearest. `more` is how many are left out. */
export function shortList(skippers: readonly Skipper[], room = 3): { shown: Skipper[]; more: number } {
  const order = [...skippers.filter((s) => s.talking), ...skippers.filter((s) => !s.talking)];
  const shown = order.slice(0, Math.max(1, room));
  return { shown, more: skippers.length - shown.length };
}

const people = (n: number): string => `${n} ${n === 1 ? 'skipper' : 'skippers'}`;

/** "Ana", "Ana and Bo", "Ana, Bo and 2 more". */
export function nameList(names: readonly string[], most = 2): string {
  if (!names.length) return '';
  if (names.length === 1) return names[0];
  if (names.length <= most) return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${names.slice(0, most).join(', ')} and ${names.length - most} more`;
}

/**
 * The line for the first time the key is held: who hears this.
 * @param voice false where the radio carries writing only
 */
export function audienceLine(skippers: readonly Skipper[], voice: boolean): string {
  const n = skippers.length;
  if (!n) {
    return voice
      ? 'Radio on, channel 16. Nobody else is on this water just now. Say "radio check" and let go: the coast station will answer'
      : 'Nobody else is on this water just now. When somebody comes on, their name shows by the radio light';
  }
  const who = nameList(skippers.map((s) => s.name));
  return voice
    ? `Radio on, channel 16. ${people(n)} can hear you while V is held: ${who}. Let go to listen. Nothing is recorded`
    : `${people(n)} can read you: ${who}`;
}

/** The short version, once the connections are up: "2 skippers can hear you". */
export function reachLine(linked: number, onChannel: number): string {
  if (linked <= 0) return '';
  return linked >= onChannel ? `${people(linked)} can hear you` : `${linked} of ${people(onChannel)} can hear you so far`;
}

/**
 * The line for the home and join screens before a sail: "Radio is live: 3 skippers on channel 16 on the Bay".
 * Empty when nobody is out, so the caller shows nothing. `count` is the number of other people's boats on that water,
 * which is what `Fleet.boats.length` is aboard, and what a live count of boats per water is ashore.
 */
export function radioLine(count: number, water: string, voice = true): string {
  const n = Math.max(0, Math.floor(count));
  if (!n) return '';
  const where = cleanName(water, 40);
  return `Radio is live: ${people(n)} on channel 16${where ? ` on ${where}` : ''}. ${voice ? 'Hold V to talk' : 'Press Enter to send a message'}`;
}

// ---- the microphone --------------------------------------------------------------------------------

/** What the browser says about the microphone before it is asked for: allowed already, refused already, or it will ask. */
export type MicLeave = 'granted' | 'denied' | 'prompt' | 'unknown';

/** Said before the browser asks, so the player knows why it is asking. Empty when it will not ask. */
export function micWhy(leave: MicLeave, listeners: number): string {
  if (leave === 'granted' || leave === 'denied') return '';
  const who = listeners > 0 ? `${people(listeners)} on this water` : 'the other skippers';
  return `Your browser is about to ask for the microphone. Allow it so ${who} can hear you while V is held. It is off whenever V is up, and nothing is recorded`;
}

/** How to put a refused or missing microphone right, in a sentence or two. */
export function micHelp(mic: 'refused' | 'missing', touch = false): string {
  if (mic === 'missing') return 'No microphone was found. Plug one in, or use a headset, and hold V again. Until then you can listen, and Enter sends a written message';
  return touch
    ? 'The microphone is blocked for this site. In your browser\'s site settings allow the microphone, then reload. Until then you can listen, and Enter sends a written message'
    : 'The microphone is blocked for this site. Click the padlock or the slider icon at the left of the address bar, set Microphone to Allow, then reload. Until then you can listen, and Enter sends a written message';
}

/** The few words on the light about the microphone. Empty when there is nothing to say. */
export function micWord(mic: string, held: boolean): string {
  if (mic === 'refused') return 'mic blocked';
  if (mic === 'missing') return 'no mic';
  if (mic === 'asking' && held) return 'allow the mic';
  return '';
}

// ---- a radio check ---------------------------------------------------------------------------------

/** The loudest the microphone has to have been for the station to say it heard a voice. */
export const HEARD_LEVEL = 0.06;
/** A radio check is answered when the key was held this long at least, seconds, and not more often than every so many. */
export const CHECK_HOLD = 0.5;
export const CHECK_GAP = 40;

/**
 * True when letting go of the key should be answered by the coast station: nobody else is on the water to answer,
 * the microphone is working, the key was held long enough to have said something, and the last check was a while ago.
 */
export function wantsCheck(c: { company: number; mic: string; held: number; sinceLast: number }): boolean {
  return c.company === 0 && c.mic === 'live' && c.held >= CHECK_HOLD && c.sinceLast >= CHECK_GAP;
}

/**
 * What the coast station answers to a boat trying her radio alone.
 * @param peak the loudest the microphone was while the key was held, 0 to 1
 * @param n which of the answers, any whole number
 */
export function checkAnswer(boat: string, station: string, peak: number, n = 0): string {
  const name = cleanName(boat) || 'Vessel calling';
  if (peak < HEARD_LEVEL) return `${name}, ${station}. I have your carrier but no voice. Check your microphone and try again. Over.`;
  const said = [
    `${name}, ${station}. Loud and clear on one six. Out.`,
    `${name}, this is ${station}. Reading you five by five. Out.`,
    `${name}, ${station}. You are loud and clear. Have a good sail. Out.`,
  ];
  return said[Math.abs(Math.floor(n)) % said.length];
}

/** How far a level meter is filled, 0 to 1: quiet speech should already show, and shouting should not be needed to fill it. */
export function meter(level: number): number {
  if (!(level > 0)) return 0;
  return Math.min(1, Math.sqrt(Math.min(1, level) * 1.6));
}
