/**
 * Which documented key a key press was. Usage recording counts only the keys in the Keys tab (`data/keys.ts`), by a
 * short id each, and never the key itself: a press that is not in this table is not recorded at all.
 *
 * The same key does different things in different places (F is the wind tunnel aboard, the speargun under water,
 * a seat ashore), so the id depends on where the player is. Pure, and tested against the Keys tab.
 */

/** Where the player is, as far as her keys go. */
export type KeyPlace = 'boat' | 'tender' | 'diving' | 'ashore';

export interface UsageKey {
  /** What is recorded. */
  id: string;
  /** The row of the Keys tab it stands for, by its name. */
  row: string;
  /** KeyboardEvent.code, with "Shift+" in front for the shifted key. */
  codes: string[];
  /** Where it counts. Aboard the boat unless said. */
  at?: KeyPlace[];
}

const EVERYWHERE: KeyPlace[] = ['boat', 'tender', 'diving', 'ashore'];

export const USAGE_KEYS: UsageKey[] = [
  { id: 'steer', row: 'Steer', codes: ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'] },
  { id: 'main', row: 'Mainsail', codes: ['KeyW', 'KeyS'] },
  { id: 'jib', row: 'Jib', codes: ['KeyQ', 'KeyE'] },
  { id: 'tack', row: 'Tack', codes: ['KeyT'] },
  { id: 'follow', row: 'Follow a boat', codes: ['Shift+KeyG'] },
  { id: 'stereo', row: 'Stereo', codes: ['Semicolon'], at: EVERYWHERE },
  { id: 'tape-next', row: 'Next tape', codes: ['Quote'], at: EVERYWHERE },
  { id: 'tape-prev', row: 'Previous tape', codes: ['Shift+Quote'], at: EVERYWHERE },
  { id: 'stereo-vol', row: 'Stereo volume', codes: ['Shift+Semicolon'], at: EVERYWHERE },
  { id: 'pilot', row: 'Autopilot', codes: ['KeyP'] },
  { id: 'pilot-mode', row: 'Autopilot mode', codes: ['Shift+KeyP'] },
  { id: 'spin', row: 'Spinnaker', codes: ['KeyN'] },
  { id: 'reef', row: 'Reef', codes: ['KeyJ', 'Shift+KeyJ'] },
  { id: 'fleet', row: 'Fleet and racing', codes: ['KeyR'] },
  { id: 'hail', row: 'Hail', codes: ['Enter'] },
  { id: 'radio', row: 'Radio', codes: ['KeyV'], at: ['boat', 'tender'] },
  { id: 'calls', row: 'Ferry and ship calls', codes: ['Shift+KeyV'], at: ['boat', 'tender'] },
  { id: 'radio-card', row: 'Radio card', codes: ['Tab'], at: ['boat', 'tender'] },
  { id: 'guide', row: 'Course guide', codes: ['KeyG'] },
  { id: 'stop', row: 'Stop here', codes: ['KeyX'] },
  { id: 'sleep', row: 'Sleep', codes: ['KeyZ'] },
  { id: 'go-ashore', row: 'Go ashore', codes: ['KeyO'], at: ['boat', 'tender', 'ashore'] },
  { id: 'paddle', row: 'Go ashore', codes: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], at: ['tender'] },
  { id: 'walk', row: 'Walk, ashore', codes: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], at: ['ashore'] },
  { id: 'sit', row: 'Sit, lean, dance', codes: ['KeyF'], at: ['ashore'] },
  { id: 'order', row: 'Order', codes: ['KeyG'], at: ['ashore'] },
  { id: 'emote', row: 'Wave and so on', codes: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'], at: ['ashore'] },
  { id: 'tell', row: 'Tell the fleet', codes: ['KeyT'], at: ['ashore'] },
  { id: 'tender-change', row: 'Change tender', codes: ['Shift+KeyO'] },
  { id: 'pot', row: 'Crab pot', codes: ['KeyK'] },
  { id: 'line', row: 'Fishing line', codes: ['KeyL'] },
  { id: 'fish-card', row: 'Fishing card', codes: ['Shift+KeyL'] },
  { id: 'dive', row: 'Go diving', codes: ['Digit5'], at: ['boat', 'tender', 'diving'] },
  { id: 'swim', row: 'Go diving', codes: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE'], at: ['diving'] },
  { id: 'spear', row: 'Speargun', codes: ['KeyF'], at: ['diving'] },
  { id: 'take', row: 'Take by hand', codes: ['KeyG'], at: ['diving'] },
  { id: 'lock', row: 'Lock on', codes: ['KeyQ', 'Shift+KeyQ'], at: ['diving'] },
  { id: 'dive-view', row: 'Mask or chase view', codes: ['Digit1', 'Digit2'], at: ['diving'] },
  { id: 'lobster', row: 'Lobster season practice', codes: ['Digit6'], at: ['boat', 'tender', 'diving'] },
  { id: 'camera', row: 'Camera', codes: ['Digit1', 'Digit2', 'Digit3', 'Digit4'] },
  { id: 'chart', row: 'Chart', codes: ['KeyM'] },
  { id: 'flow', row: 'Wind tunnel', codes: ['KeyF'] },
  { id: 'coach', row: 'Coaching', codes: ['KeyC'] },
  { id: 'awards', row: 'Award lines', codes: ['KeyY'] },
  { id: 'instruments', row: 'Instruments', codes: ['KeyH'], at: EVERYWHERE },
  { id: 'engine', row: 'Engine', codes: ['KeyI'] },
  { id: 'throttle-up', row: 'Throttle up', codes: ['Period'] },
  { id: 'throttle-down', row: 'Throttle down', codes: ['Comma'] },
  { id: 'tow', row: 'Tow', codes: ['KeyU'] },
  { id: 'pause', row: 'Pause', codes: ['Space'] },
  { id: 'strip', row: 'Key reminder', codes: ['Slash'], at: EVERYWHERE },
  { id: 'board', row: 'This board', codes: ['KeyB'], at: EVERYWHERE },
];

/**
 * Rows of the Keys tab that no key press is recorded for: the gestures (a part of the boat moved with the pointer is
 * counted as the control it moved, steer, main or jib), and the powerboat's throttle, which is the same two keys as
 * the engine's.
 */
export const NOT_COUNTED: string[] = ['Grab the boat', 'Look around', 'Faster time', 'A powerboat\'s throttle'];

const table = new Map<string, string>();
for (const k of USAGE_KEYS) for (const place of k.at ?? ['boat']) for (const code of k.codes) table.set(`${place}|${code}`, k.id);

/** The id of the documented key this press was, or null when it is not one. Nothing else about the press is kept. */
export function keyId(code: string, shift: boolean, place: KeyPlace): string | null {
  return (shift ? table.get(`${place}|Shift+${code}`) : undefined) ?? table.get(`${place}|${code}`) ?? null;
}

/** A part of the boat was worked, by key or by pointer: the id it counts as. */
export function controlId(control: string): string | null {
  if (control === 'rudder') return 'steer';
  if (control === 'mainsheet') return 'main';
  if (control.startsWith('jibsheet')) return 'jib';
  return null;
}

/** The keys that sail or drive the boat. A sail on which none of these was used was only watched. */
export const SAILING_KEYS: ReadonlySet<string> = new Set(['steer', 'main', 'jib', 'tack', 'pilot', 'spin', 'reef', 'engine', 'throttle-up', 'throttle-down']);

/** What each id is called, for the dashboard. */
export const KEY_NAMES: Record<string, string> = Object.fromEntries(USAGE_KEYS.map((k) => [k.id, k.id === 'paddle' ? 'Drive the tender' : k.id === 'swim' ? 'Swim' : k.row]));
