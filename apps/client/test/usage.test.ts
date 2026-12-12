import { describe, expect, it } from 'vitest';
import { ALL_KEYS } from '../src/data/keys';
import { KEY_NAMES, NOT_COUNTED, SAILING_KEYS, USAGE_KEYS, controlId, keyId } from '../src/usage/keys';
import {
  AGO_MOST, Batcher, FLUSH_AGE, FLUSH_GAP, FLUSH_SIZE, FUNNEL, LAST_NAMES, QUEUE_MOST, SESSION_MOST, STUCK,
  deviceClass, errorData, funnelStep, lastState, optedOut, referrerHost, rows, tidy, utm, validKind, type LastLook,
} from '../src/usage/rules';
import { track, usage } from '../src/net/platform';

describe('what an event may carry', () => {
  it('keeps short words, finite numbers and lists of short words, and drops the rest', () => {
    const d = tidy({ w: 'sf-bay', s: 61.26, ok: true, k: ['steer', 'main', 7 as unknown as string], bad: { a: 1 }, nan: NaN, fn: () => 1, 'not a key': 1 });
    expect(d).toEqual({ w: 'sf-bay', s: 61.3, ok: 1, k: ['steer', 'main'] });
  });

  it('cuts a long word and a long list', () => {
    const d = tidy({ w: 'x'.repeat(500), k: Array.from({ length: 200 }, (_, i) => `key-${i}`) });
    expect((d.w as string).length).toBe(64);
    expect((d.k as string[]).length).toBe(48);
  });

  it('takes only short lower-case kinds', () => {
    expect(validKind('beat')).toBe(true);
    expect(validKind('race-join')).toBe(true);
    expect(validKind('Beat')).toBe(false);
    expect(validKind('')).toBe(false);
    expect(validKind('x'.repeat(30))).toBe(false);
  });

  it('keeps the host of a referrer and nothing else of the address', () => {
    expect(referrerHost('https://www.reddit.com/r/sailing/comments/abc/?utm=1', 'bajaregatta.com')).toBe('reddit.com');
    expect(referrerHost('https://www.linkedin.com/feed/', 'bajaregatta.com')).toBe('linkedin.com');
    expect(referrerHost('https://bajaregatta.com/?race=x', 'www.bajaregatta.com')).toBe('');
    expect(referrerHost('', 'bajaregatta.com')).toBe('');
    expect(referrerHost('not an address', 'bajaregatta.com')).toBe('');
  });

  it('reads campaign tags as short plain words', () => {
    expect(utm('?utm_source=Reddit&utm_medium=social&utm_campaign=launch%20week<script>')).toEqual({ us: 'reddit', um: 'social', uc: 'launchweekscript' });
    expect(utm('?course=bvi')).toEqual({});
  });

  it('cuts an error to a message and a file name with its line', () => {
    const e = errorData(`Cannot read\n properties ${'x'.repeat(400)}`, 'https://bajaregatta.com/assets/index-abc123.js?v=2', 4012);
    expect(e.msg.length).toBe(200);
    expect(e.msg).not.toMatch(/\n/);
    expect(e.at).toBe('index-abc123.js:4012');
    expect(errorData(undefined, undefined, undefined)).toEqual({ msg: '', at: '' });
  });

  it('tells a phone from a tablet from a desktop', () => {
    expect(deviceClass('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148', 390, 844, true)).toBe('phone');
    expect(deviceClass('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120 Mobile Safari/537.36', 412, 915, true)).toBe('phone');
    expect(deviceClass('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 820, 1180, true)).toBe('tablet');
    expect(deviceClass('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605', 1024, 1366, true)).toBe('tablet');
    expect(deviceClass('Mozilla/5.0 (Linux; Android 13; SM-X700) Chrome/120 Safari/537.36', 800, 1280, true)).toBe('tablet');
    expect(deviceClass('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120', 1512, 982, false)).toBe('desktop');
    expect(deviceClass('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120', 1920, 1080, true)).toBe('desktop');
  });

  it('honours Do Not Track and the game\'s own switch', () => {
    expect(optedOut('1', null)).toBe(true);
    expect(optedOut(null, '1')).toBe(true);
    expect(optedOut('0', null)).toBe(false);
    expect(optedOut(undefined, undefined)).toBe(false);
  });
});

describe('gathering events into a few inserts a minute', () => {
  it('waits for the oldest event to age, then hands everything over', () => {
    const b = new Batcher();
    b.add('visit', { dev: 'desktop' }, 1000);
    b.add('home', undefined, 2000);
    expect(b.due(1000 + FLUSH_AGE - 1)).toBe(false);
    expect(b.take(1000 + FLUSH_AGE - 1)).toEqual([]);
    expect(b.due(1000 + FLUSH_AGE)).toBe(true);
    const out = b.take(1000 + FLUSH_AGE);
    expect(out.map((e) => e.kind)).toEqual(['visit', 'home']);
    expect(b.waiting).toBe(0);
  });

  it('never sends more often than the gap, however much is waiting', () => {
    const b = new Batcher();
    b.add('visit', {}, 0);
    expect(b.take(FLUSH_AGE).length).toBe(1);
    for (let i = 0; i < FLUSH_SIZE + 5; i++) b.add('first', { id: `k${i}` }, FLUSH_AGE + 100 + i);
    expect(b.due(FLUSH_AGE + 5000)).toBe(false);
    expect(b.wait(FLUSH_AGE + 5000)).toBe(FLUSH_GAP - 5000);
    expect(b.due(FLUSH_AGE + FLUSH_GAP)).toBe(true);
    // Sailing for ten minutes with something always waiting: at most three inserts a minute.
    let sends = 0;
    for (let t = 0; t < 600000; t += 500) {
      b.add('first', { id: 'x' }, 100000 + t);
      if (b.take(100000 + t).length) sends++;
    }
    expect(sends).toBeLessThanOrEqual(31);
  });

  it('sends a full batch as soon as the gap allows, without waiting for it to age', () => {
    const b = new Batcher();
    for (let i = 0; i < FLUSH_SIZE; i++) b.add('first', { id: `k${i}` }, 50000);
    expect(b.due(50001)).toBe(true);
    expect(b.wait(50001)).toBe(0);
  });

  it('hands over everything at once when the page is closing', () => {
    const b = new Batcher();
    b.add('visit', {}, 0);
    b.take(FLUSH_AGE);
    b.add('end', { page: 20, last: 'on-home-screen' }, FLUSH_AGE + 10);
    expect(b.take(FLUSH_AGE + 20)).toEqual([]);
    expect(b.take(FLUSH_AGE + 20, true).map((e) => e.kind)).toEqual(['end']);
  });

  it('refuses a bad kind, a full queue and a page that has said too much', () => {
    const b = new Batcher();
    expect(b.add('Not A Kind', {}, 0)).toBe(false);
    for (let i = 0; i < QUEUE_MOST; i++) expect(b.add('beat', {}, i)).toBe(true);
    expect(b.add('beat', {}, 99)).toBe(false);
    expect(b.dropped).toBe(2);
    const all = new Batcher();
    let taken = 0;
    for (let i = 0; i < SESSION_MOST + 50; i++) {
      if (all.add('beat', {}, i * 1000)) taken++;
      all.take(i * 1000, true);
    }
    expect(taken).toBe(SESSION_MOST);
  });

  it('says how long ago each event happened, so the database\'s clock is the one that counts', () => {
    const b = new Batcher();
    b.add('home', undefined, 10000);
    b.add('join', undefined, 24000);
    b.add('beat', { s: 60 }, -5_000_000);
    const out = rows(b.take(0, true), { device: 'dev-12345678', session: 'ses-12345678', uid: null, v: 'v46' }, 30000);
    expect(out.map((r) => r.data._ago)).toEqual([20, 6, AGO_MOST]);
    expect(out[0]).toMatchObject({ device: 'dev-12345678', session: 'ses-12345678', uid: null, kind: 'home', v: 'v46' });
    expect(out[2].data.s).toBe(60);
  });

  it('long error messages are kept to 200 letters and other words to 64', () => {
    const b = new Batcher();
    b.add('error', { msg: 'e'.repeat(300) }, 0);
    b.add('visit', { ref: 'r'.repeat(300) }, 0);
    const [e, v] = b.take(0, true);
    expect((e.data.msg as string).length).toBe(200);
    expect((v.data.ref as string).length).toBe(64);
  });
});

describe('the funnel', () => {
  it('names the furthest step a visit reached', () => {
    expect(funnelStep({ home: false, join: false, sailed: false, aboard: 0 })).toBe('visit');
    expect(funnelStep({ home: true, join: false, sailed: false, aboard: 0 })).toBe('home');
    expect(funnelStep({ home: true, join: true, sailed: false, aboard: 0 })).toBe('join');
    expect(funnelStep({ home: true, join: false, sailed: true, aboard: 20 })).toBe('sail');
    expect(funnelStep({ home: true, join: true, sailed: true, aboard: 60 })).toBe('m1');
    expect(funnelStep({ home: true, join: true, sailed: true, aboard: 899 })).toBe('m5');
    expect(funnelStep({ home: true, join: true, sailed: true, aboard: 900 })).toBe('m15');
    expect(funnelStep({ home: false, join: false, sailed: true, aboard: 4000 })).toBe('m30');
  });

  it('has steps in order with unique ids', () => {
    expect(new Set(FUNNEL.map((f) => f.id)).size).toBe(FUNNEL.length);
    const minutes = FUNNEL.filter((f) => f.minutes !== undefined).map((f) => f.minutes!);
    expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
  });
});

describe('how a visit ended', () => {
  const look = (over: Partial<LastLook> = {}): LastLook => ({
    where: 'sail', device: 'desktop', page: 600, aboard: 500, metres: 900, keys: 12,
    aground: false, capsized: false, inIrons: false, racing: false, held: false, tender: false, diving: false, ashore: false, holed: false, ...over,
  });

  it('before the sail: a phone that left quickly, a glance, the home screen, the way in', () => {
    expect(lastState(look({ where: 'home', device: 'phone', page: 12 }))).toBe('phone-bounce');
    expect(lastState(look({ where: 'boot', device: 'desktop', page: 4 }))).toBe('left-at-once');
    expect(lastState(look({ where: 'home', page: 90 }))).toBe('on-home-screen');
    expect(lastState(look({ where: 'home', device: 'phone', page: 90 }))).toBe('on-home-screen');
    expect(lastState(look({ where: 'join', page: 90 }))).toBe('on-join-screen');
  });

  it('aboard: stuck states come before sailing', () => {
    expect(lastState(look())).toBe('sailing');
    expect(lastState(look({ keys: 0 }))).toBe('no-keys-pressed');
    expect(lastState(look({ metres: 5 }))).toBe('never-moved');
    expect(lastState(look({ inIrons: true }))).toBe('in-irons');
    expect(lastState(look({ aground: true, inIrons: true }))).toBe('aground');
    expect(lastState(look({ capsized: true, aground: true }))).toBe('capsized');
    expect(lastState(look({ holed: true, capsized: true }))).toBe('holed');
    expect(lastState(look({ racing: true }))).toBe('racing');
    expect(lastState(look({ racing: true, aground: true }))).toBe('aground');
    expect(lastState(look({ held: true, keys: 0 }))).toBe('anchored');
  });

  it('off the boat is its own state, whatever the yacht is doing', () => {
    expect(lastState(look({ tender: true, held: true }))).toBe('in-tender');
    expect(lastState(look({ diving: true, held: true }))).toBe('diving');
    expect(lastState(look({ ashore: true, held: true }))).toBe('ashore');
  });

  it('has words for every state, and the stuck ones are states', () => {
    for (const s of STUCK) expect(LAST_NAMES[s]).toBeTruthy();
    for (const name of Object.values(LAST_NAMES)) expect(name.length).toBeGreaterThan(4);
  });
});

describe('which documented key a press was', () => {
  it('stands for a row of the Keys tab, every one of them', () => {
    const rows = new Set(ALL_KEYS.map((k) => k.name));
    for (const k of USAGE_KEYS) expect(rows.has(k.row), `${k.id}: ${k.row}`).toBe(true);
    for (const row of NOT_COUNTED) expect(rows.has(row), row).toBe(true);
    const covered = new Set([...USAGE_KEYS.map((k) => k.row), ...NOT_COUNTED]);
    for (const row of rows) expect(covered.has(row), `no usage id for the "${row}" row`).toBe(true);
  });

  it('has unique short ids', () => {
    const ids = USAGE_KEYS.map((k) => k.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z][a-z-]{1,15}$/);
      expect(KEY_NAMES[id]).toBeTruthy();
    }
    for (const id of SAILING_KEYS) expect(ids).toContain(id);
  });

  it('reads a key by where the player is', () => {
    expect(keyId('KeyW', false, 'boat')).toBe('main');
    expect(keyId('KeyW', false, 'tender')).toBe('paddle');
    expect(keyId('KeyW', true, 'tender')).toBe('paddle');
    expect(keyId('KeyW', false, 'ashore')).toBe('walk');
    expect(keyId('KeyW', false, 'diving')).toBe('swim');
    expect(keyId('KeyF', false, 'boat')).toBe('flow');
    expect(keyId('KeyF', false, 'diving')).toBe('spear');
    expect(keyId('KeyF', false, 'ashore')).toBe('sit');
    expect(keyId('KeyP', true, 'boat')).toBe('pilot-mode');
    expect(keyId('KeyP', false, 'boat')).toBe('pilot');
    expect(keyId('ArrowLeft', false, 'boat')).toBe('steer');
    expect(keyId('KeyB', false, 'diving')).toBe('board');
  });

  it('records nothing for a key that is not in the Keys tab', () => {
    for (const code of ['F5', 'CapsLock', 'Backspace', 'ShiftLeft', 'KeyA7', 'Digit9', 'Backquote', 'F12', 'MetaLeft']) {
      for (const place of ['boat', 'tender', 'diving', 'ashore'] as const) expect(keyId(code, false, place)).toBeNull();
    }
    // Letters that mean nothing where she is are not kept either.
    expect(keyId('KeyX', false, 'diving')).toBeNull();
    expect(keyId('KeyN', false, 'ashore')).toBeNull();
  });

  it('counts a part of the boat moved by hand as the control it is', () => {
    expect(controlId('rudder')).toBe('steer');
    expect(controlId('mainsheet')).toBe('main');
    expect(controlId('jibsheet_port')).toBe('jib');
    expect(controlId('furler')).toBeNull();
  });
});

describe('where there is no backend', () => {
  it('track does nothing and does not throw, and there is no usage to ask', async () => {
    expect(() => track('visit', { dev: 'desktop' })).not.toThrow();
    expect(await usage()).toBeNull();
  });
});
