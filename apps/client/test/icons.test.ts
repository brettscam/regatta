import { describe, expect, it } from 'vitest';
import { ALL_KEYS, KEY_GROUPS, STRIPS, type StripContext } from '../src/data/keys';
import { ANY_KEY, groupIcon, iconForCaps, iconForTip, iconOf, isUnmapped, stripItems } from '../src/data/keyIcons';
import { ICONS, ICON_IDS, icon } from '../src/ui/icons';
import { TIPS } from '../src/aboard/tipTable';

/** The rows of `keys.ts` that had an icon chosen for them when this was written. A row added since may go by a guess. */
const CHOSEN = ['Steer', 'Mainsail', 'Jib', 'Tack', 'Autopilot', 'Autopilot mode', 'Spinnaker', 'Reef', 'Grab the boat', 'Fleet and racing', 'Hail', 'Radio',
  'Ferry and ship calls', 'Course guide', 'Stop here', 'Sleep', 'Go ashore', 'Walk, ashore', 'Sit, lean, dance', 'Order', 'Wave and so on', 'Tell the fleet',
  'Change tender', 'Crab pot', 'Fishing line', 'Fishing card', 'Go diving', 'Speargun', 'Take by hand', 'Lock on', 'Mask or chase view', 'Lobster season practice',
  'Camera', 'Look around', 'Chart', 'Wind tunnel', 'Coaching', 'Award lines', 'Instruments', 'Engine', 'Throttle up', 'Throttle down', 'A powerboat\'s throttle',
  'Tow', 'Pause', 'Faster time', 'Key reminder', 'This board'];

describe('the icons', () => {
  it('are one family: a 24 grid, stroked in the text colour, nothing filled or coloured', () => {
    expect(ICON_IDS.length).toBeGreaterThan(40);
    for (const id of ICON_IDS) {
      const body = ICONS[id];
      expect(body, id).toMatch(/^(<(path|circle|rect)\b[^>]*\/>)+$/);
      expect(body, id).not.toMatch(/fill=|stroke=|style=|#[0-9a-f]{3}|href|<script|on[a-z]+=/i);
      // Nothing drawn outside the grid: every number in a path is small.
      for (const n of body.match(/\d+(\.\d+)?/g) ?? []) expect(Number(n), id).toBeLessThanOrEqual(24);
    }
  });

  it('are hidden from a screen reader beside words, and named when they stand alone', () => {
    expect(icon('tack')).toContain('aria-hidden="true"');
    expect(icon('tack')).not.toContain('<title>');
    const alone = icon('tack', 20, 'Tack <now>');
    expect(alone).toContain('role="img"');
    expect(alone).toContain('<title>Tack &#60;now&#62;</title>');
    expect(alone).not.toContain('aria-hidden');
  });
});

describe('icons for keys', () => {
  it('gives every key in the game an icon, and says which are left on the plain key cap', () => {
    const plain: string[] = [];
    const guessed: string[] = [];
    for (const row of ALL_KEYS) {
      const id = iconOf(row);
      expect(ICONS[id], row.name).toBeTruthy();
      if (id === ANY_KEY) plain.push(row.name);
      else if (isUnmapped(row)) guessed.push(`${row.name} -> ${id}`);
    }
    // For whoever adds a key: this is the list to look at. It does not fail the build.
    if (plain.length) console.info(`Keys drawn as a plain key cap (add them to data/keyIcons.ts): ${plain.join(', ')}`);
    if (guessed.length) console.info(`Keys given an icon by a guess from the name: ${guessed.join('; ')}`);
    // The rows that were chosen by hand stay chosen.
    for (const name of CHOSEN) {
      if (!ALL_KEYS.some((r) => r.name === name)) continue;
      expect(isUnmapped({ name }), name).toBe(false);
      expect(iconOf({ name }), name).not.toBe(ANY_KEY);
    }
  });

  it('gives each group of the Keys tab its own icon', () => {
    const icons = KEY_GROUPS.map((g) => groupIcon(g.id));
    expect(new Set(icons).size).toBe(icons.length);
    expect(groupIcon('something-new')).toBe(ANY_KEY);
  });

  it('guesses from the name for a key it has not heard of, and falls back to the key cap', () => {
    expect(iconOf({ name: 'Stereo' })).toBe('stereo');
    expect(iconOf({ name: 'Radio channel' })).toBe('radio');
    expect(iconOf({ name: 'Crew invite' })).toBe('crew');
    expect(iconOf({ name: 'Zzz' })).toBe(ANY_KEY);
    expect(isUnmapped({ name: 'Stereo' })).toBe(true);
  });

  it('finds the icon for a bare list of caps', () => {
    expect(iconForCaps(['J'])).toBe('reef');
    expect(iconForCaps(['A', 'D'])).toBe('steer');
    expect(iconForCaps(['I', '.', ','])).toBe('engine');
    expect(iconForCaps(['Q', '1', '2'])).toBe('target');
    expect(iconForCaps([])).toBe(ANY_KEY);
    expect(iconForCaps(['F13'])).toBe(ANY_KEY);
  });

  it('puts an icon on every tip, the one its key has elsewhere', () => {
    for (const tip of TIPS) expect(ICONS[iconForTip(tip)], tip.id).toBeTruthy();
    const of = (id: string) => iconForTip(TIPS.find((t) => t.id === id)!);
    expect(of('reef')).toBe('reef');
    expect(of('spinnaker')).toBe('spinnaker');
    expect(of('pilot')).toBe('pilot');
    expect(of('flow')).toBe('wind');
    expect(of('aground')).toBe('tow');
    // A tip nobody has listed, about no key, keeps the drawing its row names.
    expect(iconForTip({ id: 'new-one', keys: [], icon: 'anchor' })).toBe('anchor');
    expect(iconForTip({ id: 'new-two', keys: [] })).toBe(ANY_KEY);
  });
});

describe('the dressed key strip', () => {
  const contexts = Object.keys(STRIPS) as StripContext[];

  it('keeps every row and every cap of the strip in keys.ts', () => {
    for (const c of contexts) {
      const items = stripItems(c);
      expect(items.length, c).toBe(STRIPS[c].length);
      expect(items.flatMap((i) => i.parts.flatMap((p) => p.keys)).sort(), c).toEqual(STRIPS[c].flatMap(([keys]) => keys).sort());
    }
  });

  it('says each thing in two words at most, with an icon, and makes two or three of them the ones to do first', () => {
    for (const c of contexts) {
      const items = stripItems(c);
      for (const item of items) {
        expect(item.label.split(/\s+/).length, `${c}: ${item.label}`).toBeLessThanOrEqual(2);
        for (const part of item.parts) expect(ICONS[part.icon], `${c}: ${item.label}`).toBeTruthy();
      }
      const first = items.filter((i) => i.first).length;
      expect(first, c).toBeGreaterThanOrEqual(2);
      expect(first, c).toBeLessThanOrEqual(4);
    }
  });

  it('has no row left on the plain key cap', () => {
    const plain = contexts.flatMap((c) => stripItems(c).filter((i) => i.parts.some((p) => p.icon === ANY_KEY)).map((i) => `${c}: ${i.label}`));
    if (plain.length) console.info(`Strip rows drawn as a plain key cap: ${plain.join(', ')}`);
    expect(stripItems('sailing').every((i) => i.parts.every((p) => p.icon !== ANY_KEY))).toBe(true);
  });
});
