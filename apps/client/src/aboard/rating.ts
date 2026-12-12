import { KT } from '@slack-tide/sim';
import releasesJson from '../data/releases.json';
import { account as askAccount, usage as askUsage, type Account, type UsageApi } from '../net/platform';
import type { AboardContext, Feature } from './feature';
import { CARD_SECONDS, COMMENT_MOST, RATING_STORE, WANT_UPDATES, RatingAsk, readRating, tidyComment, writeRating, type RatingMemory, type RatingSnap } from './ratingRules';

const RELEASE = (releasesJson as { notes: Array<{ id: string }> }).notes[0]?.id ?? '';
const TICK = 0.5;

/**
 * "How is it so far?": a small card, once the player has been sailing a while, with one to five stars, room for a
 * line, and a box to be told about scheduled races. On the website only (`index.ts` leaves it out elsewhere).
 *
 * It does not stop the sail and takes none of the boat's keys: the stars are clicked, and only while the caret is
 * in its one text field do keys stay in the card. Escape or Close takes it down, and it goes by itself. When to ask
 * is `ratingRules.ts`. A rating is sent without a sign-in. Someone who ticks the box and is not signed in is offered
 * the sign-in form after the rating has gone, never before.
 *
 * From the console: `regatta.features.find((f) => f.id === 'rating').show()`.
 */
export class Rating implements Feature {
  readonly id = 'rating';
  private readonly el = document.createElement('aside');
  private readonly memory: RatingMemory;
  private readonly ask: RatingAsk;
  private usage: UsageApi | null = null;
  private account: Account | null = null;
  private acc = 0;
  private seconds = 0;
  private metres = 0;
  private x: number;
  private y: number;
  private up = false;
  private left = 0;
  private stars = 0;
  private touched = false;
  private sending = false;
  private last = performance.now();

  constructor(private readonly ctx: AboardContext) {
    this.memory = readRating(saved());
    this.ask = new RatingAsk(this.memory, RELEASE);
    this.x = ctx.sim.state.x;
    this.y = ctx.sim.state.y;
    this.el.id = 'ratecard';
    this.el.className = 'hud tip rate';
    this.el.setAttribute('role', 'group');
    this.el.setAttribute('aria-label', 'How is it so far?');
    this.el.hidden = true;
    this.el.addEventListener('click', this.onClick);
    this.el.addEventListener('input', () => { this.touched = true; });
    // Keys typed into the card are not sailing commands, and a click on it is not a click on the sea.
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.take();
      else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type === 'text') void this.send();
      e.stopPropagation();
    });
    for (const type of ['pointerdown', 'mousedown', 'wheel', 'touchstart']) this.el.addEventListener(type, (e) => e.stopPropagation());
    document.body.appendChild(this.el);
    window.addEventListener('keydown', this.onEscape);
    void askUsage().then((u) => { this.usage = u; }).catch(() => {});
    void askAccount().then((a) => { this.account = a; }).catch(() => {});
  }

  /** Put the card up now, whatever the rules say. For play testing. */
  show(): void {
    this.put();
  }

  update(): void {
    // The wall clock, as in `usage.ts`.
    const now = performance.now();
    const dt = Math.min(5, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.seconds += dt;
    if (this.up && !this.touched && !this.sending) {
      this.left -= dt;
      if (this.left <= 0) this.take();
    }
    this.acc += dt;
    if (this.acc < TICK) return;
    const step = Math.min(this.acc, 2);
    this.acc = 0;
    const s = this.ctx.sim.state;
    const d = Math.hypot(s.x - this.x, s.y - this.y);
    if (d < 150) this.metres += d;
    this.x = s.x;
    this.y = s.y;
    if (this.up || !this.usage) return;
    if (this.ask.next(this.look(), step)) {
      this.put();
      this.save();
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onEscape);
    this.el.remove();
  }

  private look(): RatingSnap {
    const { sim, race } = this.ctx;
    const s = sim.state;
    const o = sim.out;
    const visible = (id: string): boolean => {
      const el = document.getElementById(id);
      return !!el && !el.hidden;
    };
    const away = (id: string): boolean => !!this.ctx.feature(id)?.focus?.();
    const tip = document.querySelector('.tip:not(.rate):not([hidden])') !== null;
    // The nearest gun of a race she has been offered and not joined.
    const season = this.ctx.seasonNow();
    let offered: number | null = null;
    if (race && race.call === null) {
      for (const c of race.offers.values()) {
        const left = c.at ? (c.at - Date.now()) / 1000 : c.gun - season;
        if (offered === null || Math.abs(left) < Math.abs(offered)) offered = left;
      }
    }
    return {
      aboard: this.seconds, metres: this.metres, speedKt: o.sog / KT,
      racing: !!race && race.call !== null && race.started && race.finish === null,
      gunIn: race?.call ? race.countdown : offered,
      aground: o.aground, knocked: o.knockedDown || s.knock > 0.05, inIrons: o.inIrons,
      away: away('dive') || away('ashore') || away('kayak'),
      typing: /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? ''),
      panel: tip || visible('coach') || visible('chart') || visible('board') || visible('fleetpanel') || visible('hail') || (document.getElementById('readout')?.classList.contains('hidden') ?? false),
    };
  }

  // ---- the card --------------------------------------------------------------------------------

  private put(): void {
    this.up = true;
    this.left = CARD_SECONDS;
    this.stars = 0;
    this.touched = false;
    this.sending = false;
    const signedIn = !!this.account?.email();
    this.el.innerHTML = `
      <header><b>How is it so far?</b><button type="button" class="quiet" data-act="close" aria-label="Close">Close</button></header>
      <div class="stars" role="radiogroup" aria-label="Stars">${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" aria-checked="false" data-star="${n}" aria-label="${n} ${n === 1 ? 'star' : 'stars'}">★</button>`).join('')}</div>
      <input type="text" data-comment maxlength="${COMMENT_MOST}" placeholder="Anything to add? One line (optional)" autocomplete="off" aria-label="A line about it, if you like">
      <label class="tell"><input type="checkbox" data-tell><span>Tell me about scheduled races${signedIn ? '' : '<i> (by email, after a sign-in)</i>'}</span></label>
      <footer><button type="button" class="primary" data-act="send" disabled>Send</button><span class="quiet">It goes to the people building Regatta.</span></footer>`;
    this.el.hidden = false;
  }

  private take(): void {
    if (!this.up) return;
    this.up = false;
    this.el.hidden = true;
    this.el.replaceChildren();
    this.ctx.stage.canvas.focus();
  }

  private readonly onEscape = (e: KeyboardEvent): void => {
    if (this.up && e.code === 'Escape') this.take();
  };

  private readonly onClick = (e: MouseEvent): void => {
    const b = (e.target as HTMLElement).closest('button');
    this.touched = true;
    if (!b) return;
    const d = b.dataset;
    if (d.star) {
      this.stars = Number(d.star);
      for (const s of this.el.querySelectorAll<HTMLButtonElement>('[data-star]')) {
        const on = Number(s.dataset.star) <= this.stars;
        s.classList.toggle('on', on);
        s.setAttribute('aria-checked', String(Number(s.dataset.star) === this.stars));
      }
      const send = this.el.querySelector<HTMLButtonElement>('[data-act="send"]');
      if (send) send.disabled = false;
    } else if (d.act === 'close') this.take();
    else if (d.act === 'send') void this.send();
    else if (d.act === 'signin') {
      this.take();
      window.dispatchEvent(new CustomEvent('regatta:board', { detail: 'profile' }));
    }
  };

  private async send(): Promise<void> {
    if (!this.stars || this.sending || !this.usage) return;
    this.sending = true;
    const comment = tidyComment(this.el.querySelector<HTMLInputElement>('[data-comment]')?.value ?? '');
    const tell = this.el.querySelector<HTMLInputElement>('[data-tell]')?.checked ?? false;
    const send = this.el.querySelector<HTMLButtonElement>('[data-act="send"]');
    if (send) { send.disabled = true; send.textContent = 'Sending'; }
    const ok = await this.usage.rate(this.stars, comment);
    this.sending = false;
    if (!this.up) return;
    if (!ok) {
      this.touched = true;
      if (send) { send.disabled = false; send.textContent = 'Try again'; }
      return;
    }
    this.ask.answered();
    this.save();
    const signedIn = !!this.account?.email();
    let offer = false;
    if (tell && signedIn) void this.account?.setUpdates(true);
    else if (tell) {
      offer = true;
      try {
        localStorage.setItem(WANT_UPDATES, '1');
      } catch { /* the box on the sign-in form is there to tick */ }
    }
    // The thanks, and for someone not signed in who asked to be told, the way to the sign-in form.
    this.el.innerHTML = `<header><b>Thank you</b><button type="button" class="quiet" data-act="close" aria-label="Close">Close</button></header>
      <p>${offer ? 'Sent. To hear about scheduled races, sign in with your email address: nothing else is sent to it.' : tell ? 'Sent. You will get an email when a race is scheduled.' : 'Sent.'}</p>
      ${offer ? '<footer><button type="button" class="primary" data-act="signin">Sign in</button></footer>' : ''}`;
    this.touched = false;
    this.left = offer ? 20 : 5;
  }

  private save(): void {
    try {
      localStorage.setItem(RATING_STORE, writeRating(this.memory));
    } catch { /* asked again next visit, then */ }
  }
}

function saved(): string {
  try {
    return localStorage.getItem(RATING_STORE) ?? '';
  } catch {
    return '';
  }
}
