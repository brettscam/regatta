import type { AboardContext } from './feature';
import type { ChannelView } from './radio';
import { meter, micWord, shortList } from './radioRules';

/** What the light reads from the radio (`radio.ts`). */
interface RadioLike {
  channel?(): ChannelView;
  toggleCard?(open?: boolean): void;
}

export interface VhfLightOptions {
  /** True where voice works: the website. */
  voice: boolean;
  /** True while a ferry's or ship's call is thought to be on the air. */
  calling(): boolean;
  /** The light was clicked and the radio has no card to open: say what the radio is. */
  explain(): void;
}

/** Where the radio remembers that the ferries' calls are switched off. */
const TRAFFIC_KEY = 'regatta.radio.traffic';

/**
 * The radio's light: a small "VHF 16" with a V key cap on it, bottom left above the roadmap link, there the whole
 * sail so nobody can miss that the boat has a radio.
 *
 * Where other people can be on the water it is a small live panel as well: a strip above the light says how many
 * skippers are on the channel and names the nearest few, each with a green dot: green is for people. (A strip of
 * its own, so the light stays narrow and clear of the line of text at the bottom of the screen.) The name of whoever is talking
 * lights up, and "You" lights red while V is held, with a bar that moves with the microphone, so the player can see
 * her voice is going out. When nobody else is on, it says so quietly. A ferry's or the coast station's call lights
 * the lamp amber and says "call", so the game's own cast is never mistaken for a person.
 *
 * Clicking it opens the radio card (the same as Tab). It never transmits: talking stays on the V key.
 * Where there is nothing to hear (no room, no voice, and a water with no ferries) it is not shown at all.
 */
export class VhfLight {
  private readonly el = document.createElement('button');
  private readonly state = document.createElement('span');
  private readonly who = document.createElement('button');
  private readonly bar = document.createElement('u');
  private key = '-';
  private clock = 1;
  private tx = false;

  constructor(private readonly ctx: AboardContext, private readonly opts: VhfLightOptions) {
    const el = this.el;
    el.type = 'button';
    el.className = 'hud vhf';
    const lamp = document.createElement('i');
    const name = document.createElement('b');
    name.textContent = 'VHF 16';
    this.state.className = 'state';
    this.who.type = 'button';
    this.who.className = 'hud vhfwho';
    this.who.hidden = true;
    this.bar.className = 'level';
    this.bar.append(document.createElement('u'));
    const cap = document.createElement('kbd');
    cap.textContent = 'V';
    el.append(lamp, name, this.state, cap);
    for (const b of [el, this.who]) {
      b.addEventListener('click', () => {
        const radio = this.radio();
        if (radio?.toggleCard) radio.toggleCard();
        else opts.explain();
        ctx.stage.canvas.focus();
      });
      for (const type of ['pointerdown', 'mousedown', 'touchstart']) b.addEventListener(type, (e) => e.stopPropagation());
    }
    el.hidden = true;
    document.body.append(el, this.who);
  }

  update(dt: number): void {
    // The microphone's bar moves every frame while she transmits. Everything else is looked at five times a second.
    if (this.tx) {
      const level = this.radio()?.channel?.().level ?? 0;
      (this.bar.firstChild as HTMLElement).style.width = `${Math.round(meter(level) * 100)}%`;
    }
    this.clock += dt;
    if (this.clock < 0.2) return;
    this.clock = 0;
    const air = this.read();
    const here = air.shared || air.voice || this.ctx.stage.traffic.spec.routes.length > 0;
    if (this.el.hidden === here) this.el.hidden = !here;
    this.strip(here && (air.shared || air.tx));
    if (!here) return;

    const talking = air.skippers.some((s) => s.talking);
    const kind = air.tx ? 'tx' : talking ? 'rx' : air.call ? 'call' : '';
    const mic = air.tx ? '' : micWord(air.mic, air.held);
    const reach = air.tx && air.skippers.length ? (air.linked >= air.skippers.length ? `${air.linked} hear you` : `reaching ${air.linked} of ${air.skippers.length}`) : '';
    const word = air.tx ? 'TX' : talking ? 'RX' : air.call ? 'call' : mic || (air.quiet && !air.shared ? 'calls off' : '');
    const { shown, more } = shortList(air.skippers, window.innerWidth < 560 ? 1 : 3);
    const key = JSON.stringify([kind, word, reach, air.shared, air.tx, mic, more, shown.map((s) => [s.peer, s.name, s.talking, s.muted])]);
    if (key === this.key) return;
    this.key = key;
    this.tx = air.tx;
    this.el.className = `hud vhf ${kind}${mic ? ' nomic' : ''}${air.skippers.length ? ' company' : ''}`.trim();
    this.state.textContent = word;

    // The roster. Names are other people's words: text, never markup.
    const parts: Array<HTMLElement | string> = [];
    if (air.tx) {
      const me = document.createElement('span');
      me.className = 'sk me talking';
      me.textContent = 'You';
      parts.push(me);
      if (reach) {
        const r = document.createElement('em');
        r.textContent = reach;
        parts.push(r);
      }
      parts.push(this.bar);
    } else if (air.shared) {
      if (!air.skippers.length) {
        const none = document.createElement('em');
        none.textContent = 'nobody else on';
        parts.push(none);
      } else {
        const count = document.createElement('em');
        count.textContent = `${air.skippers.length} on`;
        parts.push(count);
        for (const s of shown) {
          const name = document.createElement('span');
          name.className = `sk${s.talking ? ' talking' : ''}${s.muted ? ' muted' : ''}`;
          name.textContent = s.name;
          parts.push(name);
        }
        if (more > 0) {
          const rest = document.createElement('em');
          rest.textContent = `+${more}`;
          parts.push(rest);
        }
      }
    }
    this.who.replaceChildren(...parts);
    this.who.className = `hud vhfwho ${kind}${air.skippers.length ? ' company' : ''}`.trim();

    const names = air.skippers.map((s) => s.name).join(', ');
    this.el.title = air.shared || air.voice
      ? `The radio, channel 16. ${air.skippers.length ? `On the channel: ${names}. ` : air.shared ? 'Nobody else is on this water just now. ' : ''}${air.voice ? 'Hold V to talk to every boat on this water. ' : 'Enter sends a message. '}Tab or a click shows who is on and lets you mute anyone`
      : 'The radio, channel 16. Ferries and ships call here. Click to read about it';
    this.el.setAttribute('aria-label', `${this.el.title}${word ? `. Now: ${word}` : ''}`);
    this.who.title = this.el.title;
  }

  dispose(): void {
    this.strip(false);
    this.el.remove();
    this.who.remove();
  }

  /** Show or hide the strip of names. The hails and the radio card sit above it, so they are told how much room it takes. */
  private strip(on: boolean): void {
    if (this.who.hidden === !on) return;
    this.who.hidden = !on;
    if (on) document.body.style.setProperty('--vhf-who', '32px');
    else document.body.style.removeProperty('--vhf-who');
  }

  private radio(): RadioLike | undefined {
    return this.ctx.feature('radio') as unknown as RadioLike | undefined;
  }

  /** What is on the air, from the radio. Without one (it should not happen) there is only the ferries' calls to show. */
  private read(): ChannelView {
    try {
      const told = this.radio()?.channel?.();
      if (told) return told;
    } catch { /* the light must never stop the game */ }
    let quiet = false;
    try {
      quiet = localStorage.getItem(TRAFFIC_KEY) === '0';
    } catch { /* no storage: the calls are on */ }
    return { shared: false, voice: this.opts.voice, me: 'You', held: false, tx: false, level: 0, mic: 'none', skippers: [], linked: 0, call: this.opts.calling() && !quiet, quiet };
  }
}
