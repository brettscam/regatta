import { describe, expect, it } from 'vitest';
import { PRIMER_STEPS, primerDue, primerStep } from '../src/aboard/primer';

const fresh = { seen: false, tips: false, sails: 1, power: false, lesson: false, racing: false };

describe('the first sail\'s card', () => {
  it('is for a brand-new device on its first sail, and nobody else', () => {
    expect(primerDue(fresh)).toBe(true);
    expect(primerDue({ ...fresh, sails: 0 })).toBe(true);
    expect(primerDue({ ...fresh, seen: true })).toBe(false);
    expect(primerDue({ ...fresh, tips: true })).toBe(false);
    expect(primerDue({ ...fresh, sails: 2 })).toBe(false);
  });

  it('is never shown in a race, with the lesson, or aboard a boat with no sails', () => {
    expect(primerDue({ ...fresh, racing: true })).toBe(false);
    expect(primerDue({ ...fresh, lesson: true })).toBe(false);
    expect(primerDue({ ...fresh, power: true })).toBe(false);
  });

  it('ticks its four things by their keys, and any other key closes it', () => {
    expect(primerStep('KeyA')).toBe('steer');
    expect(primerStep('ArrowRight')).toBe('steer');
    expect(primerStep('KeyW')).toBe('sheets');
    expect(primerStep('KeyE')).toBe('sheets');
    expect(primerStep('KeyT')).toBe('tack');
    expect(primerStep('KeyP')).toBe('pilot');
    for (const code of ['Escape', 'Space', 'Enter', 'KeyB', 'Slash', 'KeyM']) expect(primerStep(code)).toBeNull();
    const reached = new Set(['KeyA', 'KeyW', 'KeyT', 'KeyP'].map(primerStep));
    expect([...reached].sort()).toEqual([...PRIMER_STEPS].sort());
  });
});
