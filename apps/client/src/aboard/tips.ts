import { KT, R2D, wrapPi } from '@slack-tide/sim';
import releasesJson from '../data/releases.json';
import { iconForCaps, iconForTip } from '../data/keyIcons';
import { ALL_KEYS } from '../data/keys';
import { alone, onWeb } from '../net/platform';
import { icon } from '../ui/icons';
import { rankOf } from '../xp/score';
import type { AboardContext, Feature } from './feature';
import { TIP_SECONDS, TIP_STORE, TipPicker, busy, emptySnap, readMemory, tipText, tipTitle, unread, whatsNew, writeMemory, type Snap, type Tip } from './tipRules';
import { TIPS } from './tipTable';
import { VhfLight } from './vhfLight';

/** Release notes, newest first. */
const notes = (releasesJson as { notes: Array<{ id: string; title: string }> }).notes;
/** Where the board keeps the newest release note this person has read. */
const SEEN_NOTE = 'regatta.seen';
/** How often the game is looked at, real seconds. */
const TICK = 0.5;

function saved(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

/**
 * Pop-up tips: one small card at a time that says what a key does at the moment it is useful. Another boat turns
 * up, and the card says to hold V. It blows hard, and the card says J reefs. The tips are rows in `tipTable.ts`
 * and the choosing is `tipRules.ts`; this class looks at the game twice a second, draws the card, and remembers on
 * the device what has been shown and what the player has already done.
 *
 * The card has two buttons, "Got it" and "Don't show tips". Neither is a sailing control. It is hidden with the
 * instruments (H), goes away by itself, and goes away at once when the player presses the key it is about.
 * It also keeps the radio's light, bottom left (`vhfLight.ts`): clicking that explains the radio.
 *
 * From the console: `regatta.features.find((f) => f.id === 'tips').show('reef')` puts any tip up.
 */
export class Tips implements Feature {
  readonly id = 'tips';
  private readonly el = document.createElement('aside');
  private readonly picker: TipPicker;
  private readonly light: VhfLight;
  private readonly voice = onWeb();
  private readonly shared = !alone();
  private snap: Snap = emptySnap();
  private acc = 0;
  /** Real seconds sailed, not counting time paused. */
  private clock = 0;
  private lastSimT: number;
  private showing: Tip | null = null;
  private left = 0;
  private upFor = 0;
  /** A tip put up by hand (the radio light, the console) is not counted or remembered. */
  private byHand = false;

  private readonly xpAtStart: number;
  private readonly knockAtStart: number;
  private lessonSeen = false;
  private news: number;
  private trafficCalls = 0;
  private callAt = -1e9;
  private callFor = 0;
  private raceDone = 0;
  private wasFinished = false;
  private stuck = 0;
  private heldFor = 0;
  private damage: number;
  private hitAt = -1e9;
  private night = false;
  private nightAt = -1e9;
  /** The other players' boats seen so far, and the one that arrived last. */
  private readonly known = new Set<string>();
  private newest = '';

  constructor(private readonly ctx: AboardContext) {
    this.picker = new TipPicker(TIPS, readMemory(saved(TIP_STORE)));
    this.lastSimT = ctx.sim.state.t;
    this.xpAtStart = ctx.logbook.totals.xp;
    this.knockAtStart = ctx.sim.state.knockdowns;
    this.damage = ctx.sim.state.damage;
    // Someone back after an update, who has not read the notes and has not had this card for them.
    this.news = notes.length && this.picker.memory.news !== notes[0].id ? unread(notes, saved(SEEN_NOTE)).length : 0;

    this.el.className = 'hud tip';
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    this.el.hidden = true;
    this.el.addEventListener('click', this.onClick);
    // A click on the card is not a click on the sea.
    for (const type of ['pointerdown', 'mousedown', 'wheel', 'touchstart']) this.el.addEventListener(type, (e) => e.stopPropagation());
    document.body.appendChild(this.el);
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('regatta:tips', this.onSwitch);

    // The radio's words come through `heard`. Listening in here is how a ferry's call is noticed, without the radio knowing.
    const heard = ctx.heard;
    ctx.heard = (from, text, kind) => {
      heard(from, text, kind);
      if (!ctx.stage.traffic.vessels.some((v) => v.name === from)) return;
      this.trafficCalls++;
      this.callAt = performance.now();
      // About as long as the words take to say.
      this.callFor = 3000 + text.length * 70;
    };
    this.light = new VhfLight(ctx, {
      voice: this.voice,
      calling: () => performance.now() - this.callAt < this.callFor,
      explain: () => this.show('radio-about'),
    });
  }

  /** Put a tip up now, whatever the pacing says. Nothing is remembered about it. For the radio light, and for play testing. */
  show(id: string, snap: Partial<Snap> = {}): boolean {
    const tip = TIPS.find((t) => t.id === id);
    if (!tip) return false;
    if (this.showing) this.take(false);
    this.snap = { ...this.look(), ...snap };
    this.put(tip, true);
    return true;
  }

  /** What the picker sees, and what it remembers, for the console. */
  debug(): { snap: Snap; picker: TipPicker; showing: string | null } {
    return { snap: this.snap, picker: this.picker, showing: this.showing?.id ?? null };
  }

  update(dt: number): void {
    this.light.update(dt);
    if (this.showing) {
      this.left -= dt;
      this.upFor += dt;
    }
    this.acc += dt;
    if (this.acc < TICK) return;
    const step = Math.min(this.acc, 2);
    this.acc = 0;
    const s = this.snap = this.look(step);
    // In the water with a mask on she has her own panel, and no hand free for a card about the boat.
    const due = this.ctx.feature('dive')?.focus?.() ? null : this.picker.next(s, step, this.showing !== null);
    const now = this.showing;
    if (now) {
      // Done, timed out, or something more pressing is going on.
      if (!this.byHand && this.picker.memory.done[now.id]) this.take(true);
      else if (this.left <= 0) this.take(true);
      else if (busy(s)) this.take(this.upFor >= 4 || this.byHand);
    } else if (due) this.put(due, false);
    this.save();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('regatta:tips', this.onSwitch);
    this.light.dispose();
    this.el.remove();
  }

  // ---- the card --------------------------------------------------------------------------------

  private put(tip: Tip, byHand: boolean): void {
    this.showing = tip;
    this.byHand = byHand;
    this.left = tip.secs ?? TIP_SECONDS;
    this.upFor = 0;
    this.draw(tip);
    this.place();
    if (!byHand) {
      this.picker.showed(tip);
      if (tip.list === 'news' && notes.length) {
        this.picker.memory.news = notes[0].id;
        this.news = 0;
      }
      this.save();
    }
    this.el.hidden = false;
  }

  /** Take the card down. `seen` is false when it was up too briefly to have been read. */
  private take(seen: boolean): void {
    const tip = this.showing;
    if (!tip) return;
    this.showing = null;
    this.el.hidden = true;
    if (this.byHand) return;
    if (seen) this.picker.ended(this.snap);
    else this.picker.withdrew(tip);
    this.save();
  }

  /**
   * On a phone the card goes straight under the instruments, however tall they are just now (the engine's and the
   * damage's rows come and go). On a wide screen the stylesheet puts it on the right, under the clock.
   */
  private place(): void {
    const readout = document.getElementById('readout');
    const narrow = window.innerWidth <= 760;
    this.el.style.top = narrow && readout ? `${Math.round(readout.getBoundingClientRect().bottom + 10)}px` : '';
  }

  private draw(tip: Tip): void {
    const head = document.createElement('header');
    // The drawing its key has on the strip and the Keys tab. Beside the title, so hidden from a screen reader.
    head.insertAdjacentHTML('beforeend', icon(iconForTip(tip), 26));
    const title = document.createElement('b');
    // A title can carry another skipper's name: text, never markup.
    title.textContent = tipTitle(tip, this.snap);
    head.append(title);
    if (tip.keys.length) head.append(caps(tip.keys));

    // Other boats' names are other people's words: text, never markup.
    const text = document.createElement('p');
    text.textContent = tipText(tip, this.snap);
    const parts: HTMLElement[] = [head, text];

    if (tip.list === 'news') {
      const list = document.createElement('ul');
      for (const line of whatsNew(notes, saved(SEEN_NOTE), ALL_KEYS)) {
        const li = document.createElement('li');
        li.insertAdjacentHTML('beforeend', icon(line.keys.length ? iconForCaps(line.keys) : 'board', 18));
        const what = document.createElement('span');
        what.textContent = line.title;
        li.append(what);
        if (line.keys.length) li.append(caps(line.keys));
        list.append(li);
      }
      if (list.children.length) parts.push(list);
    }

    const foot = document.createElement('footer');
    const button = (act: string, label: string, cls = ''): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.act = act;
      b.className = cls;
      b.textContent = label;
      foot.append(b);
      return b;
    };
    button('got', 'Got it', 'primary');
    if (tip.list === 'news') button('news', 'See what changed');
    button('off', 'Don\'t show tips', 'quiet').title = 'No more of these. The Keys tab of the board (B) turns them back on';
    parts.push(foot);
    this.el.replaceChildren(...parts);
  }

  private readonly onClick = (e: MouseEvent): void => {
    const act = (e.target as HTMLElement).closest('button')?.dataset.act;
    if (!act) return;
    const tip = this.showing;
    if (act === 'off') {
      this.picker.setOff(true);
      this.take(true);
      this.ctx.say('No more tips. The Keys tab of the board (B) turns them back on', 6);
    } else if (tip) {
      if (!this.byHand) this.picker.dismiss(tip);
      this.take(true);
      if (act === 'news') window.dispatchEvent(new CustomEvent('regatta:board', { detail: 'news' }));
    }
    this.save();
    // Back to the boat, so the keys go on working.
    this.ctx.stage.canvas.focus();
  };

  /** Every key the player presses, to notice when she does the thing a tip is about. Typing a hail does not count. */
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? '')) return;
    const hit = this.picker.pressed(e.code, e.shiftKey, this.byHand ? null : this.showing);
    if (hit) this.take(true);
    this.save();
  };

  /** The board's Keys tab has switched tips on or off. */
  private readonly onSwitch = (e: Event): void => {
    const off = (e as CustomEvent<{ off?: boolean }>).detail?.off === true;
    this.picker.setOff(off);
    if (off && this.showing) this.take(true);
    this.save();
  };

  private save(): void {
    if (!this.picker.dirty) return;
    this.picker.dirty = false;
    try {
      localStorage.setItem(TIP_STORE, writeMemory(this.picker.memory));
    } catch { /* nothing kept, then: the tips still pace themselves within a sail */ }
  }

  // ---- looking at the game ---------------------------------------------------------------------

  /** Take the snapshot. `dt` is the real seconds since the last one. */
  private look(dt = 0): Snap {
    const ctx = this.ctx;
    const sim = ctx.sim;
    const s = sim.state;
    const o = sim.out;
    const totals = ctx.logbook.totals;
    const paused = dt > 0 && s.t === this.lastSimT;
    this.lastSimT = s.t;
    if (!paused) this.clock += dt;

    const visible = (id: string): boolean => {
      const el = document.getElementById(id);
      return !!el && !el.hidden;
    };
    const lesson = visible('coach');
    if (lesson) this.lessonSeen = true;
    const hiddenHud = document.getElementById('readout')?.classList.contains('hidden') ?? false;
    const panel = paused || lesson || visible('primer') || hiddenHud || visible('chart') || visible('board') || visible('fleetpanel') || visible('hail') || visible('ratecard');

    const boats = ctx.company();
    let nearBoat = Infinity;
    let boatName = '';
    // Whoever came on the water last is the one to say hello to.
    for (const peer of this.known) if (!boats.some((b) => b.peer === peer)) this.known.delete(peer);
    for (const b of boats) {
      if (this.known.has(b.peer)) continue;
      this.known.add(b.peer);
      this.newest = b.peer;
    }
    const newcomer = boats.find((b) => b.peer === this.newest) ?? boats[0];
    const skipper = newcomer ? (newcomer.name || newcomer.boatName || '').slice(0, 24) : '';
    for (const b of boats) {
      const d = Math.hypot(b.x - s.x, b.y - s.y);
      if (d < nearBoat) {
        nearBoat = d;
        boatName = (b.boatName || b.name || '').slice(0, 24);
      }
    }

    const race = ctx.race;
    const racing = !!race && race.call !== null && race.finish === null;
    const finished = !!race && race.call !== null && race.finish !== null;
    if (finished && !this.wasFinished) this.raceDone++;
    this.wasFinished = finished;

    const windKt = o.tws / KT;
    const speedKt = Math.abs(s.speed) / KT;
    const held = s.hold !== 'none';
    const becalmed = o.inIrons || (windKt < 3 && speedKt < 1);
    this.stuck = becalmed && !held && !s.engineOn && !o.aground ? this.stuck + dt : 0;
    this.heldFor = held ? this.heldFor + dt : 0;
    if (s.damage > this.damage + 0.001) this.hitAt = this.clock;
    this.damage = s.damage;
    const twa = Math.abs(o.twa) * R2D;
    const loose = (sail: { luff: number; stall: number; flogging: boolean }): boolean => sail.flogging || sail.luff > 0.4 || sail.stall > 0.35;
    const mistrim = !s.crewTrim && !o.underPower && !held && twa > 36 && (loose(o.main) || (s.furl > 0.1 && o.jib.backed === 0 && loose(o.jib)));

    // The hour moves slowly: asked for every twenty seconds.
    if (this.clock - this.nightAt > 20) {
      this.nightAt = this.clock;
      const hour = Number(ctx.world.dateAt(s.t).toLocaleTimeString('en-GB', { timeZone: ctx.stage.course.timeZone, hour: '2-digit', hour12: false }).slice(0, 2));
      this.night = Number.isFinite(hour) && (hour >= 21 || hour < 5);
    }

    let berth: Snap['berth'] = null;
    let ashore: Snap['ashore'] = null;
    for (const p of ctx.places) {
      const d = Math.hypot(p.x - s.x, p.y - s.y);
      if (p.kind && (!berth || d < berth.d)) berth = { name: p.name, kind: p.kind, d };
      if (p.ashore && (!ashore || d < ashore.d)) ashore = { name: p.name, where: p.ashore.name, d, dock: p.kind === 'dock' && s.hold === 'mooring' && d < 200 };
    }

    const passage = ctx.passage;
    const next = passage.marks[passage.nextIndex] ?? null;
    let mark: Snap['mark'] = null;
    if (next) {
      const off = Math.abs(wrapPi(o.twd - Math.atan2(next.x - s.x, next.y - s.y))) * R2D;
      mark = { d: Math.hypot(next.x - s.x, next.y - s.y), upwind: off < 40 };
    }

    return {
      t: this.clock,
      voice: this.voice, shared: this.shared,
      sails: totals.sails, hours: totals.hours, races: totals.races, rank: rankOf(totals.xp).index, xpGained: totals.xp - this.xpAtStart,
      lesson: this.lessonSeen, news: this.news,
      company: boats.length, nearBoat, boatName, skipper, trafficCalls: this.trafficCalls,
      racing, raceOffered: !!race && race.call === null && race.offers.size > 0, countdown: racing ? race.countdown : null, raceDone: this.raceDone,
      power: !!sim.boat.power, windKt, twaDeg: twa, heelDeg: Math.abs(s.heel) * R2D, speedKt,
      reef: s.reef, reefs: Math.max(0, ctx.spec.sails.main.reefs.length - 1), hasSpin: !!ctx.spec.sails.spinnaker, spin: s.spin,
      hasEngine: !!sim.boat.engine, engine: s.engineOn,
      hand: s.helmMode === 'hand', mistrim, aground: o.aground, stuck: this.stuck, knockdowns: s.knockdowns - this.knockAtStart,
      manoeuvre: s.maneuver !== null, knocked: o.knockedDown || s.knock > 0.05, hitAgo: this.clock - this.hitAt, panel,
      hold: s.hold, heldFor: this.heldFor, berth, ashore,
      tender: !!ctx.feature('kayak')?.focus?.(), night: this.night,
      walking: (ctx.feature('ashore') as { snap?: () => Snap['walking'] } | undefined)?.snap?.() ?? null, // ashore
      // The tender she carries, and what Shift+O would give instead (`aboard/kayak.ts`).
      tenderName: (ctx.feature('kayak') as { tenderName?: () => string } | undefined)?.tenderName?.() ?? 'Kayak',
      tenderOthers: (ctx.feature('kayak') as { tenderOthers?: () => string[] } | undefined)?.tenderOthers?.() ?? [],
      depth: o.underKeel === null ? 99 : o.underKeel + ctx.spec.dimensions.draft,
      marks: passage.marks.length - passage.nextIndex, mark,
      // Fishing, where the water has its own (`aboard/angling.ts`).
      fishing: (ctx.feature('fishing') as { tipState?: () => Snap['fishing'] } | undefined)?.tipState?.(),
    };
  }
}

/** Key caps for a card. "+" joins two. */
function caps(keys: string[]): HTMLElement {
  const row = document.createElement('span');
  row.className = 'caps';
  for (const k of keys) {
    const cap = document.createElement(k === '+' ? 'i' : 'kbd');
    cap.textContent = k;
    row.append(cap);
  }
  return row;
}
