/**
 * The boat stereo's rules, with nothing of the browser in them: reading the list of tapes, finding a video's id in
 * whatever was pasted into the list, stepping through the tapes, and how loud it plays. Tested in `test/stereo.test.ts`.
 *
 * The stereo plays other people's recordings, so it never holds or copies one. A tape is only the id of a video,
 * and `stereoPlayer.ts` hands that id to the video site's own player, on the website only.
 */

export interface Tape {
  /** The video's id: eleven letters, digits, dashes and underscores. */
  id: string;
  title: string;
  artist: string;
}

const ID = /^[A-Za-z0-9_-]{11}$/;
/** The paths a video's id can sit in, after the host: `/embed/<id>`, `/shorts/<id>` and so on. */
const IN_PATH = new Set(['embed', 'shorts', 'live', 'v', 'e']);

/**
 * The video id in a line of the tape list: the bare id, or any of the addresses people copy
 * (`watch?v=`, the short `youtu.be/`, `/embed/`, `/shorts/`), with or without `https://`, with whatever else follows.
 * Null when there is none to be found, or the address is some other site's.
 */
export function videoId(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const raw = text.trim();
  if (ID.test(raw)) return raw;
  if (!raw || /\s/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  let found: string | null | undefined;
  if (host === 'youtu.be') found = parts[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (parts[0] === 'watch') found = url.searchParams.get('v');
    else if (parts.length >= 2 && IN_PATH.has(parts[0])) found = parts[1];
  } else return null;
  return found && ID.test(found) ? found : null;
}

const words = (v: unknown, most: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '');

/**
 * The tapes aboard, from `data/stereo.json`. A row is `{ id, title, artist }` where `id` is a video id or a whole
 * address (`url` is read too). Rows with no id to be found are left ashore, and so is a second copy of the same tape.
 */
export function readTapes(data: unknown): Tape[] {
  if (!Array.isArray(data)) return [];
  const out: Tape[] = [];
  for (const row of data) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const id = videoId(r.id) ?? videoId(r.url);
    if (!id || out.some((t) => t.id === id)) continue;
    out.push({ id, title: words(r.title, 80) || 'Untitled tape', artist: words(r.artist, 80) });
  }
  return out;
}

/**
 * The next tape from `from`, going `dir` (1 on, -1 back) round and round, passing over any that will not play.
 * -1 when there is nothing left to play. With one good tape it is that tape again.
 */
export function stepTape(from: number, count: number, dir: 1 | -1, bad: ReadonlySet<number> = new Set()): number {
  if (count <= 0) return -1;
  for (let k = 1; k <= count; k++) {
    const i = (((from + dir * k) % count) + count) % count;
    if (!bad.has(i)) return i;
  }
  return -1;
}

// ---- what is remembered ---------------------------------------------------------------------------

export const STEREO_KEY = 'regatta.stereo';
/** The volume knob's stops. Shift and the on key goes round them. */
export const VOLUMES = [0.25, 0.5, 0.75, 1] as const;

export interface StereoPrefs {
  /** She was playing when the player last left. It only earns a reminder: the stereo never starts by itself. */
  on: boolean;
  /** The id of the tape that was in. */
  track: string;
  /** 0 to 1. */
  volume: number;
}

export const STEREO_DEFAULTS: StereoPrefs = { on: false, track: '', volume: 0.75 };

/** What localStorage holds, made safe. Anything odd falls back to off, the first tape, the usual volume. */
export function readPrefs(raw: string | null | undefined): StereoPrefs {
  if (!raw) return { ...STEREO_DEFAULTS };
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    if (!v || typeof v !== 'object') return { ...STEREO_DEFAULTS };
    const volume = typeof v.volume === 'number' && Number.isFinite(v.volume) ? Math.min(1, Math.max(0, v.volume)) : STEREO_DEFAULTS.volume;
    return { on: v.on === true, track: typeof v.track === 'string' && ID.test(v.track) ? v.track : '', volume };
  } catch {
    return { ...STEREO_DEFAULTS };
  }
}

/** Where the remembered tape is in today's list: the first tape if it has gone ashore since. */
export function trackIndex(tapes: readonly Tape[], track: string): number {
  return Math.max(0, tapes.findIndex((t) => t.id === track));
}

/** The knob's next stop up from where it is, back to the quietest after the loudest. */
export function nextVolume(volume: number): number {
  return VOLUMES.find((v) => v > volume + 0.01) ?? VOLUMES[0];
}

// ---- how loud ---------------------------------------------------------------------------------------

/** What is left of the music while the radio has the air. */
export const DUCKED = 0.22;

export interface Air {
  /** The player is holding the radio's key. */
  key: boolean;
  /** This boat is transmitting. */
  tx: boolean;
  /** Other boats talking now. */
  rx: number;
  /** A ferry's, a ship's or the coast station's call is coming in. */
  call: boolean;
}

/** The music gives way to the radio: 1 when the air is clear, `DUCKED` while anybody is on it or the key is down. */
export function duck(air: Air): number {
  return air.key || air.tx || air.rx > 0 || air.call ? DUCKED : 1;
}

/**
 * What the player is told to play at, 0 to 100: the knob, times the game's own sound level, times the duck.
 * @param level the game's sound level, 0 to 1, or null where the game has none to follow
 */
export function playerVolume(knob: number, level: number | null, ducked: number): number {
  const v = knob * (level ?? 1) * ducked;
  return Math.round(100 * Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0)));
}
