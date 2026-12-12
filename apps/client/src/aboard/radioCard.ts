import type { AboardContext } from './feature';
import type { ChannelView } from './radio';
import { micHelp } from './radioRules';

export interface RadioCardHooks {
  /** Mute or unmute the skipper with this page id. */
  mute(peer: string): void;
  close(): void;
}

const SITE = 'bajaregatta.com';
const nm = (m: number): string => (m < 185 ? `${Math.round(m / 10) * 10} m` : `${(m / 1852).toFixed(m < 18520 ? 1 : 0)} nm`);

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/**
 * The radio card (Tab, or a click on the VHF light): everybody on channel 16, and what the radio can do.
 *
 * Each skipper on the channel has a number. Pressing it, or clicking her row, mutes or unmutes her: voice and
 * writing both. The card also says how the microphone stands and how to put it right, and tells people from the
 * game's own cast (ferries, ships, the coast station, the boats that live here), who are listed apart.
 *
 * Nothing here is a sailing control. Every name is another page's word and goes in as text.
 */
export class RadioCard {
  private readonly el = el('aside', 'hud radiocard');
  private key = '';

  constructor(private readonly ctx: AboardContext, hooks: RadioCardHooks) {
    this.el.hidden = true;
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'The radio, channel 16');
    for (const type of ['pointerdown', 'mousedown', 'wheel', 'touchstart']) this.el.addEventListener(type, (e) => e.stopPropagation());
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      if (b.dataset.peer) hooks.mute(b.dataset.peer);
      else if (b.dataset.act === 'close') hooks.close();
      // Back to the boat, so the keys go on working.
      ctx.stage.canvas.focus();
    });
    document.body.appendChild(this.el);
  }

  draw(view: ChannelView): void {
    const cast = this.ctx.stage.traffic.spec.routes.length > 0 || !!this.ctx.feature('residents');
    const key = JSON.stringify([view.voice, view.shared, view.mic, view.tx, view.quiet, cast, view.skippers.map((s) => [s.peer, s.name, s.boat, Math.round(s.range / 50), s.talking, s.muted])]);
    if (key !== this.key) {
      this.key = key;
      this.build(view, cast);
    }
    if (this.el.hidden) this.el.hidden = false;
    // The hails sit above the card while it is open.
    document.body.style.setProperty('--radio-card', `${this.el.offsetHeight + 8}px`);
  }

  hide(): void {
    this.el.hidden = true;
    document.body.style.removeProperty('--radio-card');
  }

  dispose(): void {
    this.hide();
    this.el.remove();
  }

  private build(view: ChannelView, cast: boolean): void {
    const head = el('header');
    head.append(el('b', '', 'Channel 16'), el('span', '', this.ctx.stage.course.name));
    const shut = el('button', 'quiet', 'Close');
    shut.type = 'button';
    shut.dataset.act = 'close';
    head.append(shut);

    const parts: HTMLElement[] = [head];
    const n = view.skippers.length;

    // ---- people ----
    parts.push(el('h3', 'people', n ? `${n} ${n === 1 ? 'skipper' : 'skippers'} on the channel` : 'Skippers on the channel'));
    if (n) {
      const list = el('ol');
      view.skippers.slice(0, 9).forEach((s, i) => {
        const row = el('button', `sk${s.talking ? ' talking' : ''}${s.muted ? ' muted' : ''}`);
        row.type = 'button';
        row.dataset.peer = s.peer;
        row.title = s.muted ? 'Muted. Click, or press the number, to hear them again' : 'Click, or press the number, to mute: no voice and no messages from them';
        row.append(el('kbd', '', String(i + 1)), el('i'), el('b', '', s.name));
        if (s.boat && s.boat !== s.name) row.append(el('span', '', s.boat));
        row.append(el('span', 'range', nm(s.range)), el('em', '', s.muted ? 'muted' : s.talking ? 'talking' : ''));
        const li = el('li');
        li.append(row);
        list.append(li);
      });
      parts.push(list);
    } else {
      parts.push(el('p', 'empty', !view.shared
        ? `Nobody: this copy of the game is not connected to anyone. Other skippers are on the website, ${SITE}.`
        : view.voice
          ? 'Nobody else is on this water just now. Their names show here, and by the VHF light, the moment someone comes out. Hold V, say "radio check" and let go: the coast station answers, so you know your set works.'
          : 'Nobody else is on this water just now. Their names show here, and by the VHF light, the moment someone comes out.'));
    }

    // ---- this boat's own set ----
    const mine = el('p', `mine ${view.mic}`);
    if (!view.voice) {
      mine.textContent = view.shared
        ? `Here the radio carries writing: Enter, then your words (the up arrow has ready-made calls). Voice between boats works on the website, ${SITE}.`
        : `Voice between boats works on the website, ${SITE}.`;
    } else if (view.mic === 'refused' || view.mic === 'missing') {
      mine.textContent = micHelp(view.mic);
    } else if (view.mic === 'live') {
      mine.textContent = view.tx
        ? `You are on the air${n ? `: ${view.linked >= n ? `all ${n === 1 ? 'of them hears' : `${n} hear`} you` : `${view.linked} of ${n} can hear you so far`}` : ''}.`
        : 'Microphone ready. Hold V and talk, let go to listen. It is off whenever V is up, and nothing is recorded.';
    } else {
      mine.textContent = 'Hold V and talk, let go to listen. The first time, your browser asks for the microphone, so the others can hear you. It is off whenever V is up, and nothing is recorded.';
    }
    parts.push(mine);

    // ---- the cast ----
    if (cast) {
      parts.push(el('h3', 'cast', 'Also on 16, part of the game'));
      parts.push(el('p', 'cast', `Ferries, ships, the coast station and the boats that live here. They are not people: their lines are marked VHF. ${view.quiet ? 'Their spoken calls are off; Shift+V turns them on.' : 'Shift+V turns their spoken calls off.'}`));
    }

    const foot = el('footer');
    const cap = (keys: string[], what: string): void => {
      const span = el('span');
      for (const k of keys) span.append(el('kbd', '', k));
      span.append(what);
      foot.append(span);
    };
    if (view.voice) cap(['V'], 'hold to talk');
    if (view.shared) cap(['Enter'], 'write, ↑ ready-made');
    if (n) cap([n === 1 ? '1' : `1–${Math.min(9, n)}`], 'mute');
    cap(['Tab'], 'close');
    parts.push(foot);
    this.el.replaceChildren(...parts);
  }
}
