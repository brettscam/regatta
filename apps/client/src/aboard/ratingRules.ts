/**
 * When to ask "How is it so far?", and what this device remembers about having asked. Pure, so it can be tested
 * without a browser, in the manner of `tipRules.ts`. `rating.ts` draws the card.
 *
 * The card is asked once a release on each device until it is answered, and after an answer not again for thirty
 * days. It waits for a quiet moment: a while aboard and really sailing, nowhere near a start gun, not racing, not
 * aground or laid over, not diving, ashore or in the tender, nothing open, and nobody typing.
 */

/** A small picture of the sail, as far as asking for a rating goes. */
export interface RatingSnap {
  /** Real seconds aboard on this sail, and metres sailed. */
  aboard: number;
  metres: number;
  speedKt: number;
  /** In a race that has started and is not finished. */
  racing: boolean;
  /** Seconds to the gun of a race she is in or has been offered, negative after it. Null when there is none. */
  gunIn: number | null;
  aground: boolean;
  /** Laid over, or coming back up. */
  knocked: boolean;
  /** Stopped head to wind. */
  inIrons: boolean;
  /** Off the boat: under water, on foot or in the tender. */
  away: boolean;
  /** A text field has the caret. */
  typing: boolean;
  /** The chart, the board, the race panel or the lesson is open, or a tip is showing, or the game is paused. */
  panel: boolean;
}

/** Eight minutes aboard before it is asked. */
export const ASK_AFTER = 480;
/** And she has to have gone somewhere, and be going now. */
export const ASK_METRES = 400;
export const ASK_SPEED = 1;
/** Not within a minute of a gun, either side. */
export const GUN_CLEAR = 60;
/** The moment has to have been quiet for this long. */
export const ASK_SETTLE = 6;
/** It goes by itself after this long, unless she has started to answer. */
export const CARD_SECONDS = 40;
/** After an answer, not again for thirty days. */
export const ASK_AGAIN = 30 * 86400;
export const COMMENT_MOST = 280;

/** True when this is a moment the card may go up, leaving aside whether this device has been asked. */
export function quiet(s: RatingSnap): boolean {
  if (s.aboard < ASK_AFTER || s.metres < ASK_METRES || s.speedKt < ASK_SPEED) return false;
  if (s.racing || (s.gunIn !== null && Math.abs(s.gunIn) < GUN_CLEAR)) return false;
  return !(s.aground || s.knocked || s.inIrons || s.away || s.typing || s.panel);
}

// ---- memory on the device -------------------------------------------------------------------------

export const RATING_STORE = 'regatta.rating';
/** Set when someone who is not signed in asked to hear about races: the sign-in form then starts with its box ticked. */
export const WANT_UPDATES = 'regatta.updates.want';

export interface RatingMemory {
  /** The release (`releases.json` id) the card was last shown for. */
  shown: string;
  /** When it was last answered, in seconds since 1970. 0 for never. */
  answered: number;
}

export function readRating(raw: unknown): RatingMemory {
  const m: RatingMemory = { shown: '', answered: 0 };
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return m;
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return m;
  const r = raw as Record<string, unknown>;
  if (typeof r.shown === 'string' && /^[a-z0-9.-]{1,16}$/i.test(r.shown)) m.shown = r.shown;
  if (typeof r.answered === 'number' && Number.isFinite(r.answered) && r.answered > 0) m.answered = Math.floor(r.answered);
  return m;
}

export function writeRating(m: RatingMemory): string {
  return JSON.stringify({ v: 1, shown: m.shown, answered: m.answered });
}

/**
 * May this device be asked now?
 * @param release the newest release note's id
 * @param now seconds since 1970
 */
export function mayAsk(m: RatingMemory, release: string, now: number): boolean {
  if (!release || m.shown === release) return false;
  return !(m.answered > 0 && now - m.answered < ASK_AGAIN);
}

/**
 * Keeps how long the moment has been quiet and says when to put the card up. Once it has said so it says nothing
 * more on this sail.
 */
export class RatingAsk {
  private held = 0;
  private asked = false;

  constructor(private readonly memory: RatingMemory, private readonly release: string, private readonly now: () => number = () => Date.now() / 1000) {}

  /** Move on by `dt` seconds. True, once, when the card should go up. */
  next(s: RatingSnap, dt: number): boolean {
    if (this.asked || !mayAsk(this.memory, this.release, this.now())) return false;
    this.held = quiet(s) ? this.held + dt : 0;
    if (this.held < ASK_SETTLE) return false;
    this.asked = true;
    this.memory.shown = this.release;
    return true;
  }

  /** She answered. */
  answered(): void {
    this.memory.answered = Math.floor(this.now());
  }
}

/** The comment as it is sent: one line, trimmed, capped. */
export function tidyComment(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, COMMENT_MOST);
}
