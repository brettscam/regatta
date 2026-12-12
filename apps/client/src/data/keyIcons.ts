import type { IconId } from '../ui/icons';
import { ALL_KEYS, STRIPS, type KeyRow, type StripContext } from './keys';

/**
 * Which icon goes with which key. Kept apart from `keys.ts` so that a new key is still only a new row there: a row
 * this file has not heard of is given an icon by the words in its name, and failing that the plain key cap.
 * `test/icons.test.ts` lists the rows left on the key cap.
 */

/** The fallback: a key cap. */
export const ANY_KEY: IconId = 'key';

/** By the row's name in `keys.ts`. */
const BY_NAME: Record<string, IconId> = {
  'Steer': 'steer',
  'Mainsail': 'mainsail',
  'Jib': 'jib',
  'Tack': 'tack',
  'Autopilot': 'pilot',
  'Autopilot mode': 'compass',
  'Spinnaker': 'spinnaker',
  'Reef': 'reef',
  'Grab the boat': 'pointer',
  'Fleet and racing': 'race',
  'Hail': 'hail',
  'Radio': 'radio',
  'Ferry and ship calls': 'ship',
  'Course guide': 'guide',
  'Stop here': 'anchor',
  'Sleep': 'moon',
  'Go ashore': 'ashore',
  'Walk, ashore': 'walk',
  'Sit, lean, dance': 'seat',
  'Order': 'glass',
  'Wave and so on': 'wave',
  'Tell the fleet': 'pin',
  'Change tender': 'tender',
  'Crab pot': 'pot',
  'Fishing line': 'hook',
  'Fishing card': 'fish',
  'Go diving': 'dive',
  'Speargun': 'spear',
  'Take by hand': 'hand',
  'Lock on': 'target',
  'Mask or chase view': 'eye',
  'Lobster season practice': 'calendar',
  'Camera': 'camera',
  'Look around': 'eye',
  'Chart': 'chart',
  'Wind tunnel': 'wind',
  'Coaching': 'hint',
  'Award lines': 'star',
  'Instruments': 'hide',
  'Engine': 'engine',
  'Throttle up': 'throttleUp',
  'Throttle down': 'throttleDown',
  'A powerboat\'s throttle': 'throttle',
  'Tow': 'tow',
  'Pause': 'pause',
  'Faster time': 'clock',
  'Key reminder': 'keys',
  'This board': 'board',
};

/** For a row added since: the first of these found in its name decides. Order matters, the particular before the general. */
const BY_WORD: Array<[RegExp, IconId]> = [
  [/stereo|music|song|playlist|volume/i, 'stereo'],
  [/radio|channel|vhf/i, 'radio'],
  [/hail|chat|message|talk/i, 'hail'],
  [/crew|friend|invite/i, 'crew'],
  [/race|fleet|regatta|start line/i, 'race'],
  [/chart|map|route|waypoint/i, 'chart'],
  [/guide|mark|buoy/i, 'guide'],
  [/spinnaker|kite/i, 'spinnaker'],
  [/reef/i, 'reef'],
  [/tack|gybe|jibe/i, 'tack'],
  [/mainsail|sheet/i, 'mainsail'],
  [/jib|genoa/i, 'jib'],
  [/pilot/i, 'pilot'],
  [/steer|wheel|helm|rudder/i, 'steer'],
  [/throttle/i, 'throttle'],
  [/engine|motor/i, 'engine'],
  [/anchor|moor|dock|berth/i, 'anchor'],
  [/tender|kayak|dinghy/i, 'tender'],
  [/ashore|land|beach/i, 'ashore'],
  [/walk|jog/i, 'walk'],
  [/div(e|ing)|snorkel|swim/i, 'dive'],
  [/spear/i, 'spear'],
  [/pot|crab|lobster/i, 'pot'],
  [/fish|troll|lure|bait/i, 'fish'],
  [/tow|aground/i, 'tow'],
  [/wind|sail/i, 'wind'],
  [/camera|photo/i, 'camera'],
  [/view|look/i, 'eye'],
  [/instrument|hide/i, 'hide'],
  [/clock|time|pause/i, 'clock'],
  [/sleep|night/i, 'moon'],
  [/coach|hint|tip/i, 'hint'],
  [/board|roadmap|feedback|logbook/i, 'board'],
  [/key/i, 'keys'],
];

type Named = Pick<KeyRow, 'name'>;

/** The icon for a row of `keys.ts`, known or not. */
export function iconOf(row: Named): IconId {
  return BY_NAME[row.name] ?? BY_WORD.find(([words]) => words.test(row.name))?.[1] ?? ANY_KEY;
}

/** True when a row has no icon chosen for it here: it is drawn by a guess from its name, or as a key cap. */
export function isUnmapped(row: Named): boolean {
  return !(row.name in BY_NAME);
}

/** The icon over each group of the Keys tab, by the group's id. */
const BY_GROUP: Record<string, IconId> = { sailing: 'mainsail', racing: 'race', anchor: 'anchor', views: 'eye', power: 'engine', help: 'clock' };

export function groupIcon(id: string): IconId {
  return BY_GROUP[id] ?? ANY_KEY;
}

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((k, i) => k === b[i]);

/**
 * The icon for a bare list of key caps, as a tip card or the update card has them. The row with exactly those caps
 * if there is one, then the first row that begins with the same cap. Several things share a key (F is the wind
 * tunnel aboard and the speargun under water), and the first row listed is the one aboard.
 */
export function iconForCaps(caps: readonly string[], rows: readonly KeyRow[] = ALL_KEYS): IconId {
  if (!caps.length) return ANY_KEY;
  const row = rows.find((r) => same(r.keys, caps)) ?? rows.find((r) => r.keys[0] === caps[0] && r.keys.length === 1) ?? rows.find((r) => r.keys[0] === caps[0]);
  return row ? iconOf(row) : ANY_KEY;
}

/** The pop-up tips that are about one thing in particular, by id. The others go by their keys, then by their own drawing. */
const BY_TIP: Record<string, IconId> = {
  'welcome-steer': 'steer',
  'welcome-trim': 'mainIn',
  'welcome-power': 'throttle',
  'welcome-keys': 'keys',
  'welcome-company': 'boats',
  'news': 'board',
  'company-radio': 'radio',
  'company-hail': 'hail',
  'radio-call': 'ship',
  'radio-about': 'radio',
  'race-start': 'race',
  'race-done': 'star',
  'weather': 'wind',
  'points': 'star',
  'board': 'board',
  'walk': 'walk',
  'walk-do': 'seat',
  'walk-company': 'wave',
  'walk-tell': 'pin',
  'tender': 'tender',
  'tender-powered': 'tender',
  'tender-launch': 'tender',
  'catch': 'hook',
  'fish-troll': 'hook',
  'fish-fight': 'fish',
  'fish-card': 'fish',
  'fish-bait': 'fish',
  'fish-derby': 'fish',
  'engine': 'engine',
  'flow': 'wind',
};

/** The drawings the tip table names (`TipIcon` in `tipRules.ts`), in this family. */
const BY_TIP_DRAWING: Record<string, IconId> = {
  helm: 'wheel', sail: 'mainsail', keys: 'keys', boats: 'boats', radio: 'radio', flag: 'race', anchor: 'anchor', shore: 'ashore', moon: 'moon',
  fish: 'fish', engine: 'engine', tow: 'tow', chart: 'chart', wind: 'wind', star: 'star', news: 'board', kayak: 'tender',
};

/** The icon on a tip's card: the one for the key it is about, so the card, the strip and the Keys tab show the same drawing. */
export function iconForTip(tip: { id: string; keys: readonly string[]; icon?: string }): IconId {
  const known = BY_TIP[tip.id];
  if (known) return known;
  const byKey = iconForCaps(tip.keys);
  if (byKey !== ANY_KEY) return byKey;
  return (tip.icon && BY_TIP_DRAWING[tip.icon]) || ANY_KEY;
}

// ---- the strip of main keys ------------------------------------------------------------------------------

/** What a part of the strip is for. The strip draws a gap between one group and the next. */
export type StripGroup = 'steer' | 'sails' | 'do' | 'help';

export interface StripItem {
  /** Key caps, each lot with the icon that goes in front of it: W with the sail coming in, S with it going out. */
  parts: Array<{ icon: IconId; keys: string[] }>;
  /** Two words at most. */
  label: string;
  group: StripGroup;
  /** One of the two or three things to do first: drawn brighter. */
  first: boolean;
}

interface Dress {
  icon?: IconId;
  /** An icon for each cap in turn, where the two keys of a pair do opposite things. */
  each?: IconId[];
  label?: string;
  group?: StripGroup;
  first?: boolean;
}

const STEER: Dress = { icon: 'steer', label: 'steer', group: 'steer', first: true };
const ALL: Dress = { icon: 'board', label: 'all keys', group: 'help' };

/** How each row of `STRIPS` is dressed, by its key caps. A row not listed is given the icon of its keys and its own words. */
const DRESS: Record<StripContext, Record<string, Dress>> = {
  sailing: {
    'A D': STEER,
    'W S': { each: ['mainIn', 'mainOut'], label: 'mainsail', group: 'sails', first: true },
    'Q E': { each: ['jibIn', 'jibOut'], label: 'jib', group: 'sails' },
    'T': { icon: 'tack', label: 'tack', group: 'sails', first: true },
    'P': { icon: 'pilot', label: 'autopilot', group: 'help' },
    'R': { icon: 'race', label: 'race', group: 'help' },
    'B': ALL,
  },
  racing: {
    'A D': STEER,
    'T': { icon: 'tack', label: 'tack', group: 'sails', first: true },
    'N': { icon: 'spinnaker', label: 'spinnaker', group: 'sails' },
    'J': { icon: 'reef', label: 'reef', group: 'sails' },
    'G': { icon: 'guide', label: 'course guide', group: 'help', first: true },
    'R': { icon: 'race', label: 'race panel', group: 'help' },
    'V': { icon: 'radio', label: 'radio', group: 'help' },
  },
  held: {
    'X': { icon: 'anchor', label: 'set off', group: 'steer', first: true },
    'O': { icon: 'ashore', label: 'go ashore', group: 'do', first: true },
    '5': { icon: 'dive', label: 'dive', group: 'do' },
    'L K': { each: ['hook', 'pot'], label: 'fish, pots', group: 'do' },
    'Z': { icon: 'moon', label: 'sleep', group: 'do' },
    'I': { icon: 'engine', label: 'engine', group: 'help' },
    'B': ALL,
  },
  driving: {
    '. ,': { each: ['throttleUp', 'throttleDown'], label: 'throttle', group: 'steer', first: true },
    'A D': STEER,
    'I': { icon: 'engine', label: 'engine', group: 'do' },
    'P': { icon: 'pilot', label: 'autopilot', group: 'do' },
    'M': { icon: 'chart', label: 'chart', group: 'help' },
    'X': { icon: 'anchor', label: 'stop here', group: 'help' },
    'B': ALL,
  },
  tender: {
    'W S': { icon: 'tender', label: 'ahead, back', group: 'steer', first: true },
    'Shift': { icon: 'throttleUp', label: 'flat out', group: 'steer' },
    'A D': { icon: 'steer', label: 'turn', group: 'steer', first: true },
    'O': { icon: 'ashore', label: 'land, board', group: 'do', first: true },
    'B': ALL,
  },
  diving: {
    '↑': { icon: 'dive', label: 'kick, glide', group: 'steer', first: true },
    '← →': { icon: 'steer', label: 'turn', group: 'steer' },
    '↓ E': { icon: 'throttle', label: 'down, up', group: 'steer' },
    'F G': { each: ['spear', 'hand'], label: 'fire, grab', group: 'do', first: true },
    'Q': { icon: 'target', label: 'lock on', group: 'do' },
    '1 2': { icon: 'eye', label: 'view', group: 'help' },
    '5': { icon: 'ashore', label: 'surface', group: 'help', first: true },
  },
};

/** The strip for a situation, dressed: icons, short words, groups. Rows keep the order they have in `STRIPS`, group by group. */
export function stripItems(context: StripContext): StripItem[] {
  const items = STRIPS[context].map(([keys, what]): StripItem => {
    const d = DRESS[context][keys.join(' ')] ?? {};
    const parts = d.each && d.each.length === keys.length
      ? keys.map((k, i) => ({ icon: d.each![i], keys: [k] }))
      : [{ icon: d.icon ?? iconForCaps(keys), keys }];
    return { parts, label: d.label ?? what, group: d.group ?? 'do', first: d.first ?? false };
  });
  const order: StripGroup[] = ['steer', 'sails', 'do', 'help'];
  return order.flatMap((g) => items.filter((i) => i.group === g));
}
