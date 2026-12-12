import { describe, expect, it } from 'vitest';
import { ASK_AFTER, ASK_AGAIN, ASK_SETTLE, COMMENT_MOST, RatingAsk, mayAsk, quiet, readRating, tidyComment, writeRating, type RatingSnap } from '../src/aboard/ratingRules';

/** Ten minutes into a pleasant reach, nothing open. */
const snap = (over: Partial<RatingSnap> = {}): RatingSnap => ({
  aboard: 600, metres: 2400, speedKt: 6, racing: false, gunIn: null,
  aground: false, knocked: false, inIrons: false, away: false, typing: false, panel: false, ...over,
});

describe('the moment to ask', () => {
  it('is a while aboard and really sailing', () => {
    expect(quiet(snap())).toBe(true);
    expect(quiet(snap({ aboard: ASK_AFTER - 1 }))).toBe(false);
    expect(quiet(snap({ metres: 50 }))).toBe(false);
    expect(quiet(snap({ speedKt: 0.2 }))).toBe(false);
  });

  it('is never mid-race or within a minute of a gun, either side', () => {
    expect(quiet(snap({ racing: true }))).toBe(false);
    expect(quiet(snap({ gunIn: 45 }))).toBe(false);
    expect(quiet(snap({ gunIn: -30 }))).toBe(false);
    expect(quiet(snap({ gunIn: 600 }))).toBe(true);
  });

  it('is never while she is in trouble, off the boat, typing or looking at something else', () => {
    for (const k of ['aground', 'knocked', 'inIrons', 'away', 'typing', 'panel'] as const) expect(quiet(snap({ [k]: true })), k).toBe(false);
  });
});

describe('asking once', () => {
  const NOW = 1_800_000_000;

  it('waits for the moment to have lasted, asks once, and remembers the release', () => {
    const memory = readRating('');
    const ask = new RatingAsk(memory, 'v46', () => NOW);
    let asked = 0;
    for (let t = 0; t < ASK_SETTLE - 0.5; t += 0.5) if (ask.next(snap(), 0.5)) asked++;
    expect(asked).toBe(0);
    for (let t = 0; t < 60; t += 0.5) if (ask.next(snap(), 0.5)) asked++;
    expect(asked).toBe(1);
    expect(memory.shown).toBe('v46');
  });

  it('starts the wait again when the moment is broken', () => {
    const ask = new RatingAsk(readRating(''), 'v46', () => NOW);
    for (let t = 0; t < ASK_SETTLE - 1; t += 0.5) expect(ask.next(snap(), 0.5)).toBe(false);
    expect(ask.next(snap({ aground: true }), 0.5)).toBe(false);
    expect(ask.next(snap(), 0.5)).toBe(false);
  });

  it('does not ask again in the same release, answered or not', () => {
    const memory = readRating(writeRating({ shown: 'v46', answered: 0 }));
    expect(mayAsk(memory, 'v46', NOW)).toBe(false);
    const ask = new RatingAsk(memory, 'v46', () => NOW);
    for (let t = 0; t < 120; t += 0.5) expect(ask.next(snap(), 0.5)).toBe(false);
  });

  it('asks again at the next release if it went unanswered', () => {
    expect(mayAsk({ shown: 'v46', answered: 0 }, 'v47', NOW)).toBe(true);
  });

  it('after an answer, leaves her alone for thirty days whatever is released', () => {
    const memory = readRating('');
    const ask = new RatingAsk(memory, 'v46', () => NOW);
    for (let t = 0; t < 30; t += 0.5) ask.next(snap(), 0.5);
    ask.answered();
    expect(memory.answered).toBe(NOW);
    expect(mayAsk(memory, 'v47', NOW + ASK_AGAIN - 10)).toBe(false);
    expect(mayAsk(memory, 'v47', NOW + ASK_AGAIN + 10)).toBe(true);
    expect(mayAsk(memory, 'v46', NOW + ASK_AGAIN + 10)).toBe(false);
  });

  it('asks nothing where no release is known', () => {
    expect(mayAsk(readRating(''), '', NOW)).toBe(false);
  });
});

describe('what the device remembers', () => {
  it('survives a round trip', () => {
    expect(readRating(writeRating({ shown: 'v46', answered: 123 }))).toEqual({ shown: 'v46', answered: 123 });
  });

  it('makes whatever was saved safe', () => {
    for (const raw of ['not json', '[]', 'null', '{"shown": 5, "answered": "x"}', '{"shown": "<script>", "answered": -4}', undefined]) {
      expect(readRating(raw)).toEqual({ shown: '', answered: 0 });
    }
  });
});

describe('the comment', () => {
  it('is one line, trimmed and capped', () => {
    expect(tidyComment('  lovely \n game  ')).toBe('lovely game');
    expect(tidyComment('x'.repeat(1000)).length).toBe(COMMENT_MOST);
    expect(tidyComment('   ')).toBe('');
  });
});
