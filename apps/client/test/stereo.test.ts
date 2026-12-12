import { describe, expect, it } from 'vitest';
import shipped from '../src/data/stereo.json';
import { Deck, type TapeEvents, type TapePlayer } from '../src/aboard/stereoDeck';
import {
  DUCKED, STEREO_DEFAULTS, VOLUMES, duck, nextVolume, playerVolume, readPrefs, readTapes, stepTape, trackIndex, videoId,
  type StereoPrefs, type Tape,
} from '../src/aboard/stereoRules';
import { ALL_KEYS } from '../src/data/keys';

const ID = 'dQw4w9WgXcQ';

describe('finding the video in what was pasted into the tape list', () => {
  it('takes a bare id', () => {
    expect(videoId(ID)).toBe(ID);
    expect(videoId(`  ${ID}\n`)).toBe(ID);
  });
  it('reads the addresses people copy', () => {
    expect(videoId(`https://www.youtube.com/watch?v=${ID}`)).toBe(ID);
    expect(videoId(`https://youtu.be/${ID}`)).toBe(ID);
    expect(videoId(`https://www.youtube.com/embed/${ID}`)).toBe(ID);
    expect(videoId(`https://www.youtube-nocookie.com/embed/${ID}`)).toBe(ID);
    expect(videoId(`https://www.youtube.com/shorts/${ID}`)).toBe(ID);
    expect(videoId(`https://m.youtube.com/watch?v=${ID}`)).toBe(ID);
    expect(videoId(`https://music.youtube.com/watch?v=${ID}`)).toBe(ID);
    expect(videoId(`http://youtube.com/v/${ID}`)).toBe(ID);
  });
  it('reads them with everything else that comes along', () => {
    expect(videoId(`https://www.youtube.com/watch?list=PL123&v=${ID}&t=42s&index=3`)).toBe(ID);
    expect(videoId(`https://www.youtube.com/watch?feature=shared&v=${ID}#t=10`)).toBe(ID);
    expect(videoId(`https://youtu.be/${ID}?si=AbCdEfGh&t=17`)).toBe(ID);
    expect(videoId(`https://www.youtube.com/embed/${ID}?autoplay=1&rel=0`)).toBe(ID);
    expect(videoId(`youtu.be/${ID}?t=5`)).toBe(ID);
    expect(videoId(`www.youtube.com/watch?v=${ID}`)).toBe(ID);
  });
  it('refuses what is not a video', () => {
    for (const bad of ['', 'short', 'twelve_chars', `https://example.com/watch?v=${ID}`, `https://notyoutube.com/embed/${ID}`,
      `https://youtube.com.evil.example/watch?v=${ID}`, 'https://www.youtube.com/watch?v=tooshort', 'https://www.youtube.com/',
      'https://www.youtube.com/channel/UCabcdefghijk', `javascript://youtu.be/${ID}`, `two words ${ID}`, null, undefined, 42, {}]) {
      expect(videoId(bad)).toBeNull();
    }
  });
});

describe('the tapes aboard', () => {
  it('ships with none', () => {
    expect(readTapes(shipped)).toEqual([]);
  });
  it('reads ids and whole addresses, and leaves out what it cannot read and second copies', () => {
    const tapes = readTapes([
      { id: 'aaaaaaaaaaa', title: ' One ', artist: 'A' },
      { id: 'https://youtu.be/bbbbbbbbbbb?t=3', title: 'Two', artist: 'B' },
      { url: 'https://www.youtube.com/watch?v=ccccccccccc', title: 'Three' },
      { id: 'nope', title: 'Bad' },
      { id: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', title: 'One again' },
      null, 'aaaaaaaaaaa', { id: 'ddddddddddd' },
    ]);
    expect(tapes).toEqual([
      { id: 'aaaaaaaaaaa', title: 'One', artist: 'A' },
      { id: 'bbbbbbbbbbb', title: 'Two', artist: 'B' },
      { id: 'ccccccccccc', title: 'Three', artist: '' },
      { id: 'ddddddddddd', title: 'Untitled tape', artist: '' },
    ]);
    expect(readTapes(null)).toEqual([]);
    expect(readTapes({ id: ID })).toEqual([]);
  });
  it('steps round and round, both ways, past the ones that will not play', () => {
    expect(stepTape(0, 3, 1)).toBe(1);
    expect(stepTape(2, 3, 1)).toBe(0);
    expect(stepTape(0, 3, -1)).toBe(2);
    expect(stepTape(0, 3, 1, new Set([1]))).toBe(2);
    expect(stepTape(2, 3, -1, new Set([1]))).toBe(0);
    expect(stepTape(0, 1, 1)).toBe(0);
    expect(stepTape(0, 3, 1, new Set([1, 2]))).toBe(0);
    expect(stepTape(0, 3, 1, new Set([0, 1, 2]))).toBe(-1);
    expect(stepTape(0, 0, 1)).toBe(-1);
  });
});

describe('what the stereo remembers', () => {
  it('is off until asked for', () => {
    expect(STEREO_DEFAULTS.on).toBe(false);
    expect(readPrefs(null)).toEqual(STEREO_DEFAULTS);
    expect(readPrefs('not json')).toEqual(STEREO_DEFAULTS);
    expect(readPrefs('null')).toEqual(STEREO_DEFAULTS);
    expect(readPrefs('{"on":"yes","track":7,"volume":"loud"}')).toEqual(STEREO_DEFAULTS);
  });
  it('reads back what it wrote, within bounds', () => {
    const p: StereoPrefs = { on: true, track: ID, volume: 0.5 };
    expect(readPrefs(JSON.stringify(p))).toEqual(p);
    expect(readPrefs('{"volume":9}').volume).toBe(1);
    expect(readPrefs('{"volume":-1}').volume).toBe(0);
    expect(readPrefs('{"track":"<script>"}').track).toBe('');
  });
  it('finds the remembered tape, or starts at the first', () => {
    const tapes: Tape[] = [{ id: 'aaaaaaaaaaa', title: 'a', artist: '' }, { id: 'bbbbbbbbbbb', title: 'b', artist: '' }];
    expect(trackIndex(tapes, 'bbbbbbbbbbb')).toBe(1);
    expect(trackIndex(tapes, 'zzzzzzzzzzz')).toBe(0);
    expect(trackIndex([], '')).toBe(0);
  });
  it('turns the knob round its stops', () => {
    expect(nextVolume(0.75)).toBe(1);
    expect(nextVolume(1)).toBe(VOLUMES[0]);
    expect(nextVolume(0.3)).toBe(0.5);
  });
});

describe('how loud', () => {
  const clear = { key: false, tx: false, rx: 0, call: false };
  it('gives way to the radio', () => {
    expect(duck(clear)).toBe(1);
    expect(duck({ ...clear, key: true })).toBe(DUCKED);
    expect(duck({ ...clear, tx: true })).toBe(DUCKED);
    expect(duck({ ...clear, rx: 2 })).toBe(DUCKED);
    expect(duck({ ...clear, call: true })).toBe(DUCKED);
    expect(DUCKED).toBeLessThan(0.5);
  });
  it('follows the knob and the game\'s sound level', () => {
    expect(playerVolume(1, 1, 1)).toBe(100);
    expect(playerVolume(0.5, 1, 1)).toBe(50);
    expect(playerVolume(1, 0.5, 1)).toBe(50);
    expect(playerVolume(1, 0, 1)).toBe(0);
    expect(playerVolume(0.75, null, 1)).toBe(75);
    expect(playerVolume(1, 1, DUCKED)).toBe(22);
    expect(playerVolume(4, 1, 1)).toBe(100);
    expect(playerVolume(NaN, 1, 1)).toBe(0);
  });
});

// ---- the deck, with a player made of nothing ---------------------------------------------------------

const TAPES: Tape[] = [
  { id: 'aaaaaaaaaaa', title: 'One', artist: 'A' },
  { id: 'bbbbbbbbbbb', title: 'Two', artist: 'B' },
  { id: 'ccccccccccc', title: 'Three', artist: 'C' },
];

function rig(tapes = TAPES, prefs: StereoPrefs = { ...STEREO_DEFAULTS }, offline = false) {
  const log: string[] = [];
  const said: string[] = [];
  const saved: StereoPrefs[] = [];
  let events: TapeEvents | null = null;
  let made = 0;
  const player: TapePlayer = {
    load: (id) => log.push(`load ${id}`),
    play: () => log.push('play'),
    stop: () => log.push('stop'),
    volume: (v) => log.push(`vol ${v}`),
    destroy: () => log.push('destroy'),
  };
  const deck = new Deck(tapes, prefs, {
    make: (id, e) => {
      made++;
      events = e;
      log.push(`make ${id}`);
      return offline ? Promise.reject(new Error('offline')) : Promise.resolve(player);
    },
    say: (t) => said.push(t),
    save: (p) => saved.push(p),
  });
  const settle = () => new Promise<void>((r) => setTimeout(r, 0));
  return { deck, log, said, saved, settle, events: () => events!, made: () => made };
}

describe('the tape deck', () => {
  it('does nothing until it is switched on', () => {
    const r = rig();
    r.deck.update(1, 75);
    expect(r.deck.on).toBe(false);
    expect(r.made()).toBe(0);
    expect(r.log).toEqual([]);
  });

  it('with no tapes, does nothing at all', () => {
    const r = rig([]);
    r.deck.toggle();
    r.deck.skip(1);
    expect(r.deck.on).toBe(false);
    expect(r.made()).toBe(0);
    expect(r.saved).toEqual([]);
  });

  it('fetches the player on the first press, once, and remembers the choice', async () => {
    const r = rig();
    r.deck.toggle();
    expect(r.deck.on).toBe(true);
    expect(r.log).toEqual(['make aaaaaaaaaaa']);
    expect(r.saved.at(-1)).toEqual({ on: true, track: 'aaaaaaaaaaa', volume: 0.75 });
    expect(r.said.at(-1)).toBe('Stereo: One, A');
    await r.settle();
    r.events().state('playing');
    expect(r.deck.playing).toBe(true);
    r.deck.toggle();
    expect(r.deck.on).toBe(false);
    expect(r.log.at(-1)).toBe('stop');
    expect(r.saved.at(-1)?.on).toBe(false);
    r.deck.toggle();
    expect(r.made()).toBe(1);
    expect(r.log.at(-1)).toBe('load aaaaaaaaaaa');
  });

  it('steps on and back, and starts where it left off', async () => {
    const r = rig(TAPES, { on: false, track: 'bbbbbbbbbbb', volume: 0.5 });
    expect(r.deck.index).toBe(1);
    r.deck.skip(1); // off: this only switches it on
    expect(r.deck.index).toBe(1);
    await r.settle();
    r.deck.skip(1);
    expect(r.log.at(-1)).toBe('load ccccccccccc');
    r.deck.skip(1);
    expect(r.log.at(-1)).toBe('load aaaaaaaaaaa');
    r.deck.skip(-1);
    expect(r.log.at(-1)).toBe('load ccccccccccc');
    expect(r.saved.at(-1)).toEqual({ on: true, track: 'ccccccccccc', volume: 0.5 });
  });

  it('plays the tape she moved to while the player was on its way', async () => {
    const r = rig();
    r.deck.toggle();
    r.deck.skip(1);
    expect(r.made()).toBe(1);
    await r.settle();
    expect(r.log.at(-1)).toBe('load bbbbbbbbbbb');
  });

  it('stays quiet if it was switched off while the player was on its way', async () => {
    const r = rig();
    r.deck.toggle();
    r.deck.toggle();
    await r.settle();
    expect(r.log.at(-1)).toBe('stop');
    expect(r.deck.on).toBe(false);
  });

  it('goes on to the next tape at the end of one', async () => {
    const r = rig();
    r.deck.toggle();
    await r.settle();
    r.events().state('playing');
    r.events().state('ended');
    expect(r.deck.index).toBe(1);
    expect(r.log.at(-1)).toBe('load bbbbbbbbbbb');
  });

  it('skips a tape that will not play, and says so once', async () => {
    const r = rig();
    r.deck.toggle();
    await r.settle();
    r.events().error(150);
    expect(r.deck.index).toBe(1);
    expect(r.log.at(-1)).toBe('load bbbbbbbbbbb');
    const told = r.said.filter((s) => s.includes('will not play here, so'));
    expect(told).toEqual(['"One" will not play here, so the stereo skips it']);
    r.events().error(100);
    expect(r.deck.index).toBe(2);
    expect(r.said.filter((s) => s.includes('will not play here, so'))).toHaveLength(1);
    // The bad ones are passed over from now on.
    r.deck.skip(1);
    expect(r.deck.index).toBe(2);
    r.events().error(101);
    expect(r.deck.on).toBe(false);
    expect(r.said.at(-1)).toBe('None of the tapes aboard will play here');
    r.deck.toggle();
    expect(r.deck.on).toBe(false);
  });

  it('says so when the player cannot be fetched, and tries again on the next press', async () => {
    const r = rig(TAPES, { ...STEREO_DEFAULTS }, true);
    r.deck.toggle();
    await r.settle();
    expect(r.deck.on).toBe(false);
    expect(r.said.at(-1)).toMatch(/offline/);
    r.deck.toggle();
    expect(r.made()).toBe(2);
  });

  it('notices when the browser will not start the music, once', async () => {
    const r = rig();
    r.deck.toggle();
    await r.settle();
    for (let i = 0; i < 400; i++) r.deck.update(1 / 60, 75);
    const held = r.said.filter((s) => s.includes('holding the music back'));
    expect(held).toHaveLength(1);
    expect(r.deck.note).toBe('Click the screen to play');
    for (let i = 0; i < 400; i++) r.deck.update(1 / 60, 75);
    expect(r.said.filter((s) => s.includes('holding the music back'))).toHaveLength(1);
    r.events().state('playing');
    expect(r.deck.note).toBe('');
  });

  it('does not cry wolf while a tape is playing or has been paused on the screen', async () => {
    const r = rig();
    r.deck.toggle();
    await r.settle();
    r.events().state('playing');
    for (let i = 0; i < 600; i++) r.deck.update(1 / 60, 75);
    r.events().state('paused');
    for (let i = 0; i < 600; i++) r.deck.update(1 / 60, 75);
    expect(r.said.some((s) => s.includes('holding'))).toBe(false);
  });

  it('sends the volume only when it changes', async () => {
    const r = rig();
    r.deck.toggle();
    await r.settle();
    r.deck.update(0.016, 75);
    r.deck.update(0.016, 75);
    r.deck.update(0.016, 17);
    expect(r.log.filter((l) => l.startsWith('vol'))).toEqual(['vol 75', 'vol 17']);
    r.deck.turn();
    expect(r.deck.knob).toBe(1);
    expect(r.saved.at(-1)?.volume).toBe(1);
  });

  it('takes the player down with the boat', async () => {
    const r = rig();
    r.deck.toggle();
    await r.settle();
    r.deck.dispose();
    expect(r.log.at(-1)).toBe('destroy');
  });
});

describe('the keys', () => {
  it('are in the table', () => {
    const caps = ALL_KEYS.map((k) => k.keys.join(''));
    for (const c of [';', '\'', 'Shift+\'', 'Shift+;']) expect(caps).toContain(c);
  });
});
