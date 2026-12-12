import { describe, expect, it } from 'vitest';
import {
  CHECK_GAP, CHECK_HOLD, HAIL_MOST, HEARD_LEVEL, HailGate, MuteList, NAME_MOST,
  audienceLine, callName, channel, checkAnswer, cleanName, cleanText, hearGate, landmarkFor, meter, micHelp, micWhy, micWord,
  nameList, quickCalls, radioLine, reachLine, readMutes, sendGate, shortList, stepCall, wantsCheck, type Station,
} from '../src/aboard/radioRules';
import { readCall } from '../src/race/race';

describe('what another page may say', () => {
  it('is plain text on one line', () => {
    expect(cleanText('  hello\n\tthere   sailor ')).toBe('hello there sailor');
    expect(cleanText('a\u0000b\u0007c\u009fd')).toBe('abcd');
  });

  it('carries nothing invisible and nothing that turns the text round', () => {
    expect(cleanText('evil‮txt.exe')).toBe('eviltxt.exe');
    expect(cleanText('​zero‍﻿width⁦⁩')).toBe('zerowidth');
    expect(cleanText('​​')).toBe('');
  });

  it('is capped, by whole characters', () => {
    expect(cleanText('x'.repeat(5000)).length).toBe(HAIL_MOST);
    const boats = '⛵'.repeat(10) + '😀'.repeat(300);
    const out = cleanText(boats, 20);
    expect(Array.from(out).length).toBe(20);
    // No half of a pair left on the end.
    expect(out).not.toMatch(/[\uD800-\uDBFF]$/);
  });

  it('is nothing at all when it is not a string', () => {
    for (const v of [null, undefined, 7, {}, [], true, () => 'x']) expect(cleanText(v)).toBe('');
  });

  it('keeps markup characters in a message as the characters they are: they are shown as text', () => {
    expect(cleanText('wind > 20 kt <3 & rising')).toBe('wind > 20 kt <3 & rising');
  });

  it('gives names no angle brackets to write a tag with, and keeps an apostrophe', () => {
    expect(cleanName('<img src=x onerror=alert(1)>')).toBe('img src=x onerror=alert(');
    expect(cleanName('<svg onload=alert(1)>')).not.toMatch(/[<>]/);
    expect(cleanName("Dad's Dream")).toBe("Dad's Dream");
    expect(cleanName('  Ana\n ')).toBe('Ana');
    expect(cleanName('n'.repeat(99)).length).toBe(NAME_MOST);
    expect(cleanName(42)).toBe('');
  });

  it('cleans the names in a race another player calls, which the chart and the pilot show', () => {
    const call = readCall({ id: 'r1', name: '<b>Race</b>', gun: 100, host: '<i>Mallory</i>', marks: [{ name: '<svg onload=alert(1)>', x: 0, y: 0 }, { name: 'Alcatraz', x: 10, y: 10 }] })!;
    expect(call.name).toBe('bRace/b');
    expect(call.host).toBe('iMallory/i');
    expect(call.marks[0].name).not.toMatch(/[<>]/);
    expect(call.marks[1].name).toBe('Alcatraz');
    expect(readCall({ id: 'r1', name: 'Race', gun: 100, host: 7, marks: [{ name: 'A', x: 0, y: 0 }, { name: 'B', x: 1, y: 1 }] })!.host).toBe('Someone');
  });
});

describe('ready-made calls', () => {
  it('are the ones a new sailor wants, short enough to send', () => {
    const calls = quickCalls('Alcatraz');
    expect(calls).toContain('Race you to Alcatraz?');
    expect(calls).toContain('Which way is the wind?');
    expect(calls).toContain('Following you');
    expect(calls).toContain('Thanks, fair winds');
    expect(calls.length).toBeLessThanOrEqual(8);
    for (const c of calls) {
      expect(cleanText(c)).toBe(c);
      expect(c.length).toBeLessThan(40);
    }
  });

  it('name a place on this water, whatever it is called', () => {
    expect(quickCalls('')).toContain('Race you to the next point?');
    expect(quickCalls('<b>Jost</b> Van Dyke')[1]).toBe('Race you to bJost/b Van Dyke?');
  });

  it('race to somewhere worth racing to: not alongside, not over the horizon', () => {
    const places = [{ name: 'Here', x: 100, y: 0 }, { name: 'Angel Island', x: 3000, y: 1000 }, { name: 'Far', x: 60000, y: 0 }, { name: 'Sausalito', x: 0, y: 9000 }];
    expect(landmarkFor(places, 0, 0)).toBe('Angel Island');
    expect(landmarkFor([places[0], places[2]], 0, 0)).toBeNull();
    expect(landmarkFor([], 0, 0)).toBeNull();
  });

  it('are stepped through with the arrows, round and back to her own words', () => {
    expect(stepCall(-1, 1, 3)).toBe(0);
    expect(stepCall(2, 1, 3)).toBe(-1);
    expect(stepCall(-1, -1, 3)).toBe(2);
    expect(stepCall(0, -1, 3)).toBe(-1);
    expect(stepCall(-1, 1, 0)).toBe(-1);
  });
});

describe('how often a boat may send', () => {
  it('lets a few go, then holds the rest until the first are old', () => {
    const gate = new HailGate(3, 30, 1);
    expect(gate.allow(0)).toBe(true);
    expect(gate.allow(0.5)).toBe(false);
    expect(gate.wait(0.5)).toBeCloseTo(0.5);
    expect(gate.allow(1)).toBe(true);
    expect(gate.allow(2)).toBe(true);
    expect(gate.allow(3)).toBe(false);
    expect(gate.wait(3)).toBeCloseTo(27);
    expect(gate.allow(29.9)).toBe(false);
    expect(gate.allow(30)).toBe(true);
  });

  it('does not count a message that was refused', () => {
    const gate = new HailGate(2, 10, 0);
    gate.allow(0);
    gate.allow(0);
    for (let t = 1; t < 10; t++) expect(gate.allow(t)).toBe(false);
    expect(gate.allow(10)).toBe(true);
  });

  it('never takes more than fourteen a minute from one boat, however fast she sends', () => {
    const gate = hearGate();
    let taken = 0;
    for (let t = 0; t < 60; t += 0.05) if (gate.allow(t)) taken++;
    expect(taken).toBeLessThanOrEqual(14);
    expect(taken).toBeGreaterThanOrEqual(10);
  });

  it('always hears a boat that keeps to what she is allowed to send', () => {
    const send = sendGate();
    const hear = hearGate();
    for (let t = 0; t < 600; t += 0.25) if (send.allow(t)) expect(hear.allow(t + 0.2)).toBe(true);
  });
});

describe('muting', () => {
  it('mutes a signed-in skipper for good, by her id, whatever page she comes back on', () => {
    const list = new MuteList();
    expect(list.toggle('page-1', 'user-7', 'Mallory', 1000)).toBe(true);
    expect(list.dirty).toBe(true);
    expect(list.isMuted('page-1', 'user-7')).toBe(true);
    const later = new MuteList(readMutes(JSON.stringify(list.saved())));
    expect(later.isMuted('page-99', 'user-7')).toBe(true);
    expect(later.isMuted('page-99', 'user-8')).toBe(false);
    expect(later.isMuted('page-99', null)).toBe(false);
  });

  it('mutes a guest for the sail, and keeps nothing about her', () => {
    const list = new MuteList();
    expect(list.toggle('page-2', null, 'Guest', 1000)).toBe(true);
    expect(list.isMuted('page-2')).toBe(true);
    expect(list.dirty).toBe(false);
    expect(list.saved()).toEqual([]);
    expect(new MuteList(list.saved()).isMuted('page-2')).toBe(false);
  });

  it('is undone the same way', () => {
    const list = new MuteList([{ id: 'user-7', name: 'Mallory', at: 5 }]);
    expect(list.isMuted('page-3', 'user-7')).toBe(true);
    expect(list.toggle('page-3', 'user-7', 'Mallory', 2000)).toBe(false);
    expect(list.isMuted('page-3', 'user-7')).toBe(false);
    expect(list.saved()).toEqual([]);
    expect(list.dirty).toBe(true);
  });

  it('reads back only what is the right shape', () => {
    expect(readMutes('not json')).toEqual([]);
    expect(readMutes('{"a":1}')).toEqual([]);
    expect(readMutes(null)).toEqual([]);
    const read = readMutes([{ id: 'a', name: '<b>x</b>', at: 5.7 }, { id: '', name: 'no id' }, { id: 'a', name: 'twice' }, 7, null, { id: 'b' }, { id: 'x'.repeat(65), name: 'long' }]);
    expect(read).toEqual([{ id: 'a', name: 'bx/b', at: 5 }, { id: 'b', name: '', at: 0 }]);
    expect(readMutes(Array.from({ length: 1000 }, (_, i) => ({ id: `u${i}`, name: 'n', at: 1 }))).length).toBe(200);
  });

  it('keeps the newest when the list is full', () => {
    const list = new MuteList();
    for (let i = 0; i < 230; i++) list.toggle(`p${i}`, `u${i}`, 'n', i);
    expect(list.count).toBe(200);
    expect(list.isMuted('x', 'u229')).toBe(true);
    expect(list.isMuted('x', 'u0')).toBe(false);
  });
});

describe('who is on the channel', () => {
  const boats: Station[] = [
    { peer: 'c', name: 'Cy', boatName: 'Curlew', x: 5000, y: 0 },
    { peer: 'a', name: 'Ana', boatName: 'Kestrel', x: 300, y: 400, userId: 'u-ana' },
    { peer: 'b', name: '', boatName: 'Petrel', x: 0, y: 1000 },
    { peer: 'd', name: '', boatName: '', x: 9000, y: 0 },
  ];
  const none = () => false;

  it('lists every boat on the water, nearest first, by the skipper\'s name where she gave one', () => {
    const list = channel(boats, { x: 0, y: 0 }, none, none);
    expect(list.map((s) => s.name)).toEqual(['Ana', 'Petrel', 'Cy', 'A skipper']);
    expect(list[0].range).toBeCloseTo(500);
    expect(list[0].uid).toBe('u-ana');
    expect(list[1].uid).toBeNull();
  });

  it('marks who is talking, and never a muted boat', () => {
    const list = channel(boats, { x: 0, y: 0 }, (p) => p === 'a' || p === 'c', (p) => p === 'c');
    expect(list.find((s) => s.peer === 'a')!.talking).toBe(true);
    expect(list.find((s) => s.peer === 'c')).toMatchObject({ talking: false, muted: true });
  });

  it('cleans the names it is given', () => {
    expect(callName({ name: '<script>', boatName: 'x' })).toBe('script');
    expect(callName({ name: '‮', boatName: ' Petrel ' })).toBe('Petrel');
  });

  it('shows the few the light has room for: whoever is talking first, then the nearest', () => {
    const list = channel(boats, { x: 0, y: 0 }, (p) => p === 'c', none);
    const { shown, more } = shortList(list, 2);
    expect(shown.map((s) => s.name)).toEqual(['Cy', 'Ana']);
    expect(more).toBe(2);
    expect(shortList([], 3)).toEqual({ shown: [], more: 0 });
    expect(shortList(list, 9).more).toBe(0);
  });

  it('says who can hear the first time the key is held', () => {
    const list = channel(boats, { x: 0, y: 0 }, none, none);
    expect(audienceLine(list.slice(0, 2), true)).toContain('2 skippers can hear you');
    expect(audienceLine(list.slice(0, 2), true)).toContain('Ana and Petrel');
    expect(audienceLine(list.slice(0, 1), true)).toContain('1 skipper can hear you');
    expect(audienceLine(list, true)).toContain('Ana, Petrel and 2 more');
    expect(audienceLine([], true)).toContain('radio check');
    expect(audienceLine(list.slice(0, 2), false)).toBe('2 skippers can read you: Ana and Petrel');
    expect(nameList([])).toBe('');
  });

  it('says how many the voice has reached so far', () => {
    expect(reachLine(0, 3)).toBe('');
    expect(reachLine(2, 2)).toBe('2 skippers can hear you');
    expect(reachLine(1, 1)).toBe('1 skipper can hear you');
    expect(reachLine(1, 4)).toBe('1 of 4 skippers can hear you so far');
  });

  it('has a line for the screens before a sail, and nothing to say about an empty water', () => {
    expect(radioLine(0, 'San Francisco Bay')).toBe('');
    expect(radioLine(-3, 'San Francisco Bay')).toBe('');
    expect(radioLine(3, 'San Francisco Bay')).toBe('Radio is live: 3 skippers on channel 16 on San Francisco Bay. Hold V to talk');
    expect(radioLine(1, '', false)).toBe('Radio is live: 1 skipper on channel 16. Press Enter to send a message');
    expect(radioLine(2, '<b>Bay</b>')).not.toMatch(/[<>]/);
  });
});

describe('the microphone', () => {
  it('says why before the browser asks, and nothing when it will not ask', () => {
    expect(micWhy('prompt', 2)).toContain('2 skippers on this water can hear you');
    expect(micWhy('prompt', 2)).toContain('nothing is recorded');
    expect(micWhy('unknown', 0)).toContain('the other skippers');
    expect(micWhy('granted', 2)).toBe('');
    expect(micWhy('denied', 2)).toBe('');
  });

  it('says how to put a blocked or missing microphone right, and what still works', () => {
    expect(micHelp('refused')).toContain('address bar');
    expect(micHelp('refused')).toContain('reload');
    expect(micHelp('refused', true)).not.toContain('padlock');
    expect(micHelp('missing')).toContain('No microphone was found');
    for (const m of ['refused', 'missing'] as const) expect(micHelp(m)).toContain('Enter sends a written message');
  });

  it('has a word for the light', () => {
    expect(micWord('refused', false)).toBe('mic blocked');
    expect(micWord('missing', true)).toBe('no mic');
    expect(micWord('asking', true)).toBe('allow the mic');
    expect(micWord('asking', false)).toBe('');
    expect(micWord('live', true)).toBe('');
    expect(micWord('none', true)).toBe('');
  });

  it('shows quiet speech on the meter, and nothing for silence', () => {
    expect(meter(0)).toBe(0);
    expect(meter(NaN)).toBe(0);
    expect(meter(0.1)).toBeGreaterThan(0.3);
    expect(meter(1)).toBe(1);
    expect(meter(7)).toBe(1);
  });
});

describe('a radio check, alone on the water', () => {
  const ok = { company: 0, mic: 'live', held: 1.2, sinceLast: 1e9 };

  it('is answered when she has really tried the set', () => {
    expect(wantsCheck(ok)).toBe(true);
  });

  it('is left to the people when there are any', () => {
    expect(wantsCheck({ ...ok, company: 1 })).toBe(false);
  });

  it('is not answered without a working microphone, for a tap, or over and over', () => {
    expect(wantsCheck({ ...ok, mic: 'refused' })).toBe(false);
    expect(wantsCheck({ ...ok, mic: 'asking' })).toBe(false);
    expect(wantsCheck({ ...ok, held: CHECK_HOLD - 0.1 })).toBe(false);
    expect(wantsCheck({ ...ok, sinceLast: CHECK_GAP - 1 })).toBe(false);
  });

  it('tells her she was heard, by her boat\'s name, from a station with a made-up name', () => {
    const said = checkAnswer('Kestrel', 'Bay Coast Radio', 0.4);
    expect(said).toMatch(/^Kestrel, /);
    expect(said).toContain('Bay Coast Radio');
    expect(said).toMatch(/loud and clear|five by five/i);
    expect(new Set([0, 1, 2, 3, 4, 5].map((n) => checkAnswer('Kestrel', 'S', 0.4, n))).size).toBe(3);
  });

  it('tells her when the microphone heard nothing', () => {
    expect(checkAnswer('Kestrel', 'S', HEARD_LEVEL / 2)).toContain('no voice');
    expect(checkAnswer('', 'S', 0)).toMatch(/^Vessel calling, /);
  });
});
