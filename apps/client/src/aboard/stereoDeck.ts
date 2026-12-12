import { nextVolume, stepTape, trackIndex, type StereoPrefs, type Tape } from './stereoRules';

/**
 * The tape deck: what the stereo does, with the screen and the video player left out so that it can be tested with
 * a player made of nothing (`test/stereo.test.ts`). `stereo.ts` gives it the real ones.
 *
 * It keeps no clocks of its own. Time comes in through `update(dt)`.
 */

/** What the deck asks of a player. `stereoPlayer.ts` is the real one. */
export interface TapePlayer {
  /** Put this tape in and play it. */
  load(id: string): void;
  play(): void;
  stop(): void;
  /** 0 to 100. */
  volume(v: number): void;
  destroy(): void;
}

export type TapeState = 'unstarted' | 'ended' | 'playing' | 'paused' | 'buffering' | 'cued';

/** What a player tells the deck. */
export interface TapeEvents {
  state(s: TapeState): void;
  /** The tape will not play: the player's own error number. */
  error(code: number): void;
}

/** Make a player with this tape in it, starting to play. Rejects when the player cannot be fetched: offline, or blocked. */
export type MakePlayer = (id: string, events: TapeEvents) => Promise<TapePlayer>;

export interface DeckHost {
  make: MakePlayer;
  say(text: string, seconds?: number): void;
  /** Keep the choice for next time. */
  save(prefs: StereoPrefs): void;
}

/** Seconds a tape may sit without starting before the deck takes it that the browser is holding it back. */
const HELD_BACK = 5;

export class Deck {
  /** Switched on: the screen is showing. */
  on = false;
  /** The tape that is in. */
  index: number;
  knob: number;
  /** A word for the screen's caption while nothing is playing. Empty while it plays. */
  note = '';
  private player: TapePlayer | null = null;
  private making = false;
  private state: TapeState = 'unstarted';
  private readonly bad = new Set<number>();
  private waited = 0;
  private toldSkip = false;
  private toldHeld = false;
  private sent = -1;
  private gone = false;

  constructor(private readonly tapes: readonly Tape[], prefs: StereoPrefs, private readonly host: DeckHost) {
    this.index = trackIndex(tapes, prefs.track);
    this.knob = prefs.volume;
  }

  get tape(): Tape | undefined {
    return this.tapes[this.index];
  }

  /** True while music is, or is about to be, coming out. */
  get playing(): boolean {
    return this.on && (this.state === 'playing' || this.state === 'buffering');
  }

  /** The on key. Called from the key press itself, which is what lets a browser start the sound. */
  toggle(): void {
    if (this.tapes.length === 0) return;
    if (this.on) {
      this.on = false;
      this.note = '';
      this.player?.stop();
      this.host.say('Stereo off', 2);
    } else {
      if (stepTape(this.index - 1, this.tapes.length, 1, this.bad) < 0) {
        this.host.say('None of the tapes aboard will play here', 5);
        return;
      }
      this.on = true;
      if (this.bad.has(this.index)) this.index = stepTape(this.index, this.tapes.length, 1, this.bad);
      this.start();
      this.announce();
    }
    this.keep();
  }

  /** The next tape, or the one before. Switches the stereo on if it was off. */
  skip(dir: 1 | -1): void {
    if (this.tapes.length === 0) return;
    if (!this.on) {
      this.toggle();
      return;
    }
    const to = stepTape(this.index, this.tapes.length, dir, this.bad);
    if (to < 0) return;
    this.index = to;
    this.start();
    this.announce();
    this.keep();
  }

  /** The volume knob, one stop round. */
  turn(): void {
    this.knob = nextVolume(this.knob);
    this.host.say(`Stereo volume ${Math.round(this.knob * 100)}%`, 2);
    this.keep();
  }

  /**
   * Once a frame. `volume` is what the player should be at, 0 to 100, already worked out from the knob, the game's
   * sound level and the radio.
   */
  update(dt: number, volume: number): void {
    if (this.player && volume !== this.sent) {
      this.sent = volume;
      this.player.volume(volume);
    }
    if (!this.on || !this.player || this.state === 'playing' || this.state === 'paused' || this.toldHeld) return;
    this.waited += dt;
    if (this.waited < HELD_BACK || this.state === 'buffering') return;
    // Ready, asked to play, and still not started: the browser wants a press or a click first.
    this.toldHeld = true;
    this.note = 'Click the screen to play';
    this.host.say('The browser is holding the music back. Click the stereo\'s screen, or press \' for the next tape', 7);
  }

  dispose(): void {
    this.on = false;
    this.gone = true;
    this.player?.destroy();
    this.player = null;
  }

  private announce(): void {
    const t = this.tape;
    if (t) this.host.say(t.artist ? `Stereo: ${t.title}, ${t.artist}` : `Stereo: ${t.title}`, 4);
  }

  private keep(): void {
    this.host.save({ on: this.on, track: this.tape?.id ?? '', volume: this.knob });
  }

  /** Play the tape that is in: with the player there is, or by fetching one. */
  private start(): void {
    const tape = this.tape;
    if (!tape) return;
    this.waited = 0;
    this.state = 'unstarted';
    if (this.player) {
      this.note = '';
      this.player.load(tape.id);
      return;
    }
    if (this.making) return;
    this.making = true;
    this.note = 'Warming up';
    const made = this.index;
    this.host.make(tape.id, { state: (s) => this.heard(s), error: (code) => this.failed(code) }).then((player) => {
      this.making = false;
      if (this.gone) {
        player.destroy();
        return;
      }
      this.player = player;
      this.sent = -1;
      this.waited = 0;
      this.note = '';
      if (!this.on) player.stop();
      // She moved on to another tape while the player was on its way.
      else if (this.index !== made && this.tape) player.load(this.tape.id);
    }, () => {
      this.making = false;
      const was = this.on;
      this.on = false;
      this.note = '';
      if (was) this.host.say('The stereo cannot reach YouTube. Are you offline? Press ; to try again', 7);
    });
  }

  private heard(s: TapeState): void {
    if (!this.on) return;
    this.state = s;
    if (s === 'playing') {
      this.note = '';
      this.toldHeld = false;
      this.waited = 0;
    } else if (s === 'ended') {
      // The end of the tape: the next one, or the same again when it is the only one that plays.
      const to = stepTape(this.index, this.tapes.length, 1, this.bad);
      if (to < 0) return;
      this.index = to;
      this.start();
      this.keep();
    }
  }

  /** A tape that is gone, private, or not allowed to play anywhere but on its own site. */
  private failed(_code: number): void {
    if (!this.on) return;
    const tape = this.tape;
    this.bad.add(this.index);
    const to = stepTape(this.index, this.tapes.length, 1, this.bad);
    if (to < 0) {
      this.on = false;
      this.note = '';
      this.player?.stop();
      this.host.say('None of the tapes aboard will play here', 6);
      return;
    }
    if (!this.toldSkip) {
      this.toldSkip = true;
      this.host.say(`${tape ? `"${tape.title}"` : 'That tape'} will not play here, so the stereo skips it`, 6);
    }
    this.index = to;
    this.start();
    this.keep();
  }
}
