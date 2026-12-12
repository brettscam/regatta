import list from '../data/stereo.json';
import type { AboardContext, Feature } from './feature';
import { Deck } from './stereoDeck';
import { STEREO_KEY, duck, playerVolume, readPrefs, readTapes, type StereoPrefs, type Tape } from './stereoRules';

/**
 * True in the website's build. Fixed when the page is built, so in the single-file build for claude.ai everything
 * behind it, the player and the reading of the tape list with it, is left out of the bundle: outside hosts are
 * blocked there, and the stereo only says where it does work.
 */
const WEB = import.meta.env.VITE_BACKEND === 'supabase';
const player = WEB ? () => import('./stereoPlayer') : null;
const SITE = 'bajaregatta.com';

interface RadioLike {
  onAir?(): { tx: boolean; rx: string[]; call: boolean };
}

/**
 * The boat's stereo. Off until asked for: ; switches it on and off, ' is the next tape and Shift+' the one before,
 * Shift+; turns the volume knob. The tapes are data (`data/stereo.json`).
 *
 * The music is other people's recordings, so it is played by YouTube's own player and never copied: while the stereo
 * is on, its screen is a small tile on the page with the video in it, always in view, and the title and artist under
 * it. Switched off, the video is stopped and the tile put away. The music gives way to the radio, follows the game's
 * sound level, and nobody else on the water hears it: nothing of it goes on the wire.
 */
export class Stereo implements Feature {
  readonly id = 'stereo';
  private readonly tapes: Tape[] = WEB ? readTapes(list) : [];
  private readonly deck: Deck | null = null;
  private readonly el = document.createElement('aside');
  private readonly screen = document.createElement('div');
  private readonly title = document.createElement('b');
  private readonly artist = document.createElement('span');
  private readonly foot = document.createElement('small');
  private shown = '';
  private volume = -1;
  /** Seconds until the reminder that she was playing last time. Negative once given, or when there is none to give. */
  private remind = -1;
  private readonly onBlur = (): void => {
    // A click on the video takes the keyboard into its frame, and the boat stops answering. Hand it back.
    setTimeout(() => {
      if (document.activeElement?.tagName !== 'IFRAME' || !this.el.contains(document.activeElement)) return;
      window.focus();
      this.ctx.stage.canvas.focus();
    }, 250);
  };

  constructor(private readonly ctx: AboardContext) {
    if (!player || this.tapes.length === 0) return;
    const make = player;
    const prefs = this.load();
    this.deck = new Deck(this.tapes, prefs, {
      make: async (id, events) => {
        // The screen is on the page and in view before the player is put in it.
        this.el.hidden = false;
        return (await make()).makePlayer(this.screen, id, events);
      },
      say: (text, seconds) => ctx.say(text, seconds),
      save: (p) => this.save(p),
    });
    if (prefs.on) this.remind = 8;

    this.el.className = 'stereo';
    this.el.setAttribute('aria-label', 'The stereo');
    this.el.hidden = true;
    this.screen.className = 'screen';
    const tape = document.createElement('div');
    tape.className = 'tape';
    tape.append(this.title, this.artist, this.foot);
    this.el.append(this.screen, tape);
    for (const type of ['pointerdown', 'mousedown', 'touchstart', 'wheel']) this.el.addEventListener(type, (e) => e.stopPropagation());
    document.body.appendChild(this.el);
    window.addEventListener('blur', this.onBlur);
  }

  key(code: string, shift: boolean): boolean {
    if (code !== 'Semicolon' && code !== 'Quote') return false;
    const deck = this.deck;
    if (!deck) {
      // No tapes is said first, wherever this is: the raw list is counted here, since it is only read on the website.
      if ((list as unknown[]).length === 0 || WEB) this.ctx.say('No tapes aboard', 3);
      else this.ctx.say(`The stereo works on the website, ${SITE}, not here`, 6);
      return true;
    }
    this.remind = -1;
    if (code === 'Semicolon') {
      if (shift) deck.turn();
      else deck.toggle();
    } else deck.skip(shift ? -1 : 1);
    this.draw();
    return true;
  }

  update(dt: number): void {
    const deck = this.deck;
    if (!deck) return;
    if (this.remind > 0 && (this.remind -= dt) <= 0) {
      this.remind = -1;
      if (!deck.on) this.ctx.say('The stereo was on when you last sailed. Press ; to play', 6);
    }
    // The knob, the game's own sound level where it has one, and the radio. Eased, so the music dips and comes back.
    const sound = this.ctx.sound;
    const to = playerVolume(deck.knob, sound.output() ? sound.level() : null, duck(this.air()));
    this.volume = this.volume < 0 ? to : this.volume + (to - this.volume) * Math.min(1, dt * 7);
    if (Math.abs(to - this.volume) < 0.5) this.volume = to;
    deck.update(dt, Math.round(this.volume));
    this.draw();
  }

  dispose(): void {
    window.removeEventListener('blur', this.onBlur);
    this.deck?.dispose();
    this.el.remove();
  }

  /** For play testing from the console. */
  debug(): Record<string, unknown> {
    return { tapes: this.tapes, deck: this.deck, volume: this.volume };
  }

  private air(): { key: boolean; tx: boolean; rx: number; call: boolean } {
    const key = this.ctx.held('KeyV');
    try {
      const on = (this.ctx.feature('radio') as unknown as RadioLike | undefined)?.onAir?.();
      return { key, tx: !!on?.tx, rx: Array.isArray(on?.rx) ? on.rx.length : 0, call: !!on?.call };
    } catch {
      return { key, tx: false, rx: 0, call: false };
    }
  }

  /** The tile: there while the stereo is on, with the tape's name under the screen. */
  private draw(): void {
    const deck = this.deck;
    if (!deck) return;
    if (this.el.hidden === deck.on) this.el.hidden = !deck.on;
    if (!deck.on) return;
    const t = deck.tape;
    const key = `${deck.index}|${deck.note}`;
    if (key === this.shown) return;
    this.shown = key;
    this.title.textContent = t?.title ?? '';
    this.artist.textContent = t?.artist ?? '';
    this.foot.textContent = deck.note || `Tape ${deck.index + 1} of ${this.tapes.length}`;
  }

  private load(): StereoPrefs {
    try {
      return readPrefs(localStorage.getItem(STEREO_KEY));
    } catch {
      return readPrefs(null);
    }
  }

  private save(prefs: StereoPrefs): void {
    try {
      localStorage.setItem(STEREO_KEY, JSON.stringify(prefs));
    } catch { /* no storage here: the stereo starts off next time */ }
  }
}
