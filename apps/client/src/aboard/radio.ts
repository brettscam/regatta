import { KT } from '@slack-tide/sim';
import { Vhf } from '../audio/vhf';
import { castAll, castVoice, describePool, rankVoices, type Caller, type Casting, type Role } from '../audio/voices';
import { alone, onWeb, platform, voice as askVoice, type Mic, type Voice, type VoiceHost } from '../net/platform';
import type { AboardContext, Feature } from './feature';
import { STATION, broadcasts, bulletin, checkCalls, due, passing, passingText, schedule, spoken, type Departure, type Outlook, type RadioCall } from './radioCalls';
import { compassWord, hasRadio, localHour, type Roster } from './residentRules';
import { RadioCard } from './radioCard';
import { MUTE_STORE, MuteList, audienceLine, callName, channel, checkAnswer, micHelp, micWhy, readMutes, wantsCheck, type MicLeave, type Skipper } from './radioRules';

/**
 * The VHF, on channel 16.
 *
 * - Hold V to talk to every boat on this water, let go to listen. Voice goes from browser to browser and is not
 *   recorded or stored (`net/web/voice.ts`). It is on the website only: on claude.ai, and in a copy of the game with
 *   nothing behind it, V says so and does nothing else. The microphone is asked for the first time V is pressed.
 * - Everybody else on the water is heard as well (`radioCalls.ts` has who and when): the ferries and ships, the coast
 *   station's broadcast, a yacht calling for a radio check, and the boats the player hails or sails close to
 *   (`residents.ts`, through `transmit`). The words are written out among the hails and spoken by the browser.
 *   Shift+V turns the speaking off, and the scheduled calls with it, and that is remembered.
 *
 * How a spoken call is made to sound like a radio. The browser's speech cannot be passed through the set's sound
 * (`audio/vhf.ts`): no browser lets a page route it into Web Audio. So everything round the words is done instead:
 * - each caller has a voice of her own, kept for good, picked from the best the browser has (`audio/voices.ts`),
 *   with her own pitch and pace
 * - the wind and the water are turned down while the call lasts
 * - the squelch clicks open as the first word starts, static and a faint carrier lie under the words until the last
 *   one ends, and the squelch tail follows. Start and end come from the speech's own events, with a clock behind them
 *   for browsers that never send them
 * - a caller far away is a little quieter and has more static under her
 * - how loud the words are follows the game's own volume
 * Where the browser has no voice to speak with, the words are still written and the squelch still opens and shuts.
 * One call at a time: a second waits its turn, a third is dropped, and all of them stop for a real voice.
 *
 * On screen the radio is the VHF light, bottom left (`vhfLight.ts`): it lists the skippers on the channel, lights the
 * name of whoever is talking, and shows the microphone's level while V is held. Tab opens the radio card
 * (`radioCard.ts`): everyone on the channel, with a number each to mute or unmute them, and the state of the microphone.
 *
 * Making it easy to start:
 * - the first time V is held, a line says who can hear; before the browser asks for the microphone, a line says why
 * - a microphone that is refused or missing is said plainly, with how to put it right, on the light and on the card
 * - alone on the water, letting go of V is answered by the coast station (a radio check), so the set can be tried
 * - a skipper who is muted is not heard and not read (`net/fleet.ts` asks `isMuted`); signed-in skippers stay muted
 *   on this device, guests until the sail ends. Pure rules for all of this are in `radioRules.ts`.
 */

/** What the VHF light and the radio card draw. */
export interface ChannelView {
  /** True where other people can be on the water at all, and where voice works. */
  shared: boolean;
  voice: boolean;
  /** This skipper's own name. */
  me: string;
  /** V is held; this boat's voice is going out; how loud the microphone is, 0 to 1. */
  held: boolean;
  tx: boolean;
  level: number;
  /** 'none' where there is no voice radio. */
  mic: Mic | 'none';
  /** The other skippers on the channel, nearest first, and how many of them the voice has reached so far. */
  skippers: Skipper[];
  linked: number;
  /** A ferry's, a ship's or the coast station's call is being spoken; the spoken calls are switched off. */
  call: boolean;
  quiet: boolean;
}

/** Words for channel 16 from somebody who is not a player. */
export interface Transmission {
  from: string;
  text: string;
  /** What her voice is cast from: her id. The same id is always the same voice. */
  voice: string;
  role: Role;
  /** A voice from this part of the world, if the browser has one: "en-GB". */
  accent?: string;
  /** Where she is, sim metres, for how well she comes through. Left out: a shore station, heard well everywhere. */
  x?: number;
  y?: number;
  /** Said to this boat by somebody close: it goes ahead of anything waiting, and is written out even with the calls switched off. */
  near?: boolean;
  /** What somebody else says straight after. */
  answer?: Transmission;
}

/** How long a spoken call is allowed before the set gives up waiting for the browser to say it has finished, ms. */
export function speechAllowance(text: string, rate: number): number {
  return 2500 + (text.length * 85) / Math.max(0.5, rate);
}

/** How well a caller comes through at a range, metres: how loud the words are and how much static is under them. */
export function reception(range: number | null): { volume: number; hiss: number } {
  if (range === null) return { volume: 0.92, hiss: 0.4 };
  const far = Math.max(0, Math.min(1, (range - 1500) / 9000));
  return { volume: 1 - 0.38 * far, hiss: 0.34 + 0.5 * far };
}

/** Break a call into sentences. Some browsers stop speaking part way through a long passage; none do on a sentence. */
export function sentences(text: string): string[] {
  const out = text.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? [text];
  return out.map((p) => p.trim()).filter(Boolean);
}

const TRAFFIC_KEY = 'regatta.radio.traffic';

/** What the browser says about the microphone without being asked for it: so the player can be told before it asks. */
async function micLeave(): Promise<MicLeave> {
  try {
    const status = await navigator.permissions?.query({ name: 'microphone' as PermissionName });
    return status?.state ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/** True on a phone or a tablet, where there is no address bar padlock to point at. */
function touchOnly(): boolean {
  try {
    return window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(pointer: fine)').matches;
  } catch {
    return false;
  }
}
const SITE = 'bajaregatta.com';

export class Radio implements Feature {
  readonly id = 'radio';
  private readonly web = onWeb();
  private readonly shared = !alone();
  private readonly mutes: MuteList;
  private readonly card: RadioCard;
  private cardOpen = false;
  private cardClock = 0;
  private voice: Voice | null = null;
  private raising: Promise<Voice | null> | null = null;
  private vhf: Vhf | null = null;
  /** True while V is held. */
  private down = false;
  private introduced = false;
  private toldMic = 0;
  private toldCrowded = false;
  private toldAudience = false;
  /** Seconds this boat's voice has been going out on this press, the loudest the microphone was, and the level now. */
  private txFor = 0;
  private peak = 0;
  private level = 0;
  private lastCheck = -1e9;
  private checks = 0;
  private checkTimer: ReturnType<typeof setTimeout> | null = null;
  private muteClock = 0;
  private wasTransmitting = false;
  private wasOpen = false;
  private wasLeaning = false;
  /** The boats talking now, by id. */
  private readonly talkers = new Set<string>();

  private calls: RadioCall[] | null = null;
  private trafficOn = true;
  private lastSeason: number;
  /** The call being spoken now, if any. `bed` is true once its static is on. */
  private speaking: { words: SpeechSynthesisUtterance[]; bed: boolean; hiss: number; then?: Transmission } | null = null;
  private speakTimer: ReturnType<typeof setTimeout> | null = null;
  private bedTimer: ReturnType<typeof setTimeout> | null = null;
  private nextTimer: ReturnType<typeof setTimeout> | null = null;
  /** Calls waiting for the channel. Never more than two. */
  private readonly waiting: Transmission[] = [];
  private pool: SpeechSynthesisVoice[] | null = null;
  private readonly casts = new Map<string, Casting<SpeechSynthesisVoice>>();
  private readonly onVoices = (): void => {
    this.pool = null;
    this.casts.clear();
  };
  private passClock = 0;
  private lastCallAt = -1e9;
  private readonly passed = new Map<string, number>();

  private readonly host: VoiceHost = {
    company: () => this.ctx.company().map((b) => b.peer),
    audio: () => {
      const vhf = this.set();
      return vhf ? { ctx: vhf.ctx, input: vhf.input } : null;
    },
    talking: (peer, on) => this.talking(peer, on),
  };

  constructor(private readonly ctx: AboardContext) {
    let saved = '';
    try {
      saved = localStorage.getItem(MUTE_STORE) ?? '';
    } catch { /* no storage here: nobody is muted yet */ }
    this.mutes = new MuteList(readMutes(saved));
    this.card = new RadioCard(ctx, { mute: (peer) => this.toggleMute(peer), close: () => this.toggleCard(false) });
    this.lastSeason = ctx.seasonNow();
    // The list of voices often arrives after the page has loaded, and can change when a voice is installed.
    try {
      window.speechSynthesis?.addEventListener?.('voiceschanged', this.onVoices);
    } catch { /* no speech here */ }
    try {
      this.trafficOn = localStorage.getItem(TRAFFIC_KEY) !== '0';
    } catch { /* no storage here: the calls stay on */ }
  }

  key(code: string, shift: boolean): boolean {
    if (code === 'Tab' && !shift) {
      this.toggleCard();
      return true;
    }
    if (code !== 'KeyV') return false;
    if (shift) {
      this.toggleTraffic();
      return true;
    }
    if (!this.web) {
      this.ctx.say(platform() === 'claude'
        ? `The voice radio works on the website, ${SITE}, not here. Press Enter to send the other boats a message instead: the up arrow has ready-made ones`
        : `No voice radio in this copy of the game. It works on the website, ${SITE}`, 7);
      return true;
    }
    this.down = true;
    this.txFor = 0;
    this.peak = 0;
    void this.press();
    return true;
  }

  /** While the radio card is open, the numbers mute and unmute the skippers on it, and Escape or Tab shuts it. */
  firstKey(code: string, shift: boolean): boolean {
    if (!this.cardOpen || shift) return false;
    if (code === 'Escape' || code === 'Tab') {
      this.toggleCard(false);
      return true;
    }
    const n = /^Digit([1-9])$/.exec(code);
    if (!n) return false;
    const who = this.skippers()[Number(n[1]) - 1];
    if (who) this.toggleMute(who.peer);
    return true;
  }

  /** Open or shut the radio card. The VHF light's click does the same as Tab. */
  toggleCard(open = !this.cardOpen): void {
    this.cardOpen = open;
    this.cardClock = 0;
    if (open) this.card.draw(this.channel());
    else this.card.hide();
  }

  /** True for a boat this player has muted. `net/fleet.ts` asks before showing anything she writes. */
  isMuted(peer: string, userId?: string | null): boolean {
    return this.mutes.isMuted(peer, userId);
  }

  /** The other skippers on the channel, nearest first. */
  skippers(): Skipper[] {
    const s = this.ctx.sim.state;
    return channel(this.ctx.company(), s, (peer) => this.talkers.has(peer), (peer, uid) => this.mutes.isMuted(peer, uid));
  }

  /** What the light and the card draw. */
  channel(): ChannelView {
    const state = this.voice?.state();
    return {
      shared: this.shared, voice: this.web, me: this.ctx.skipper || 'You',
      held: this.down, tx: state?.transmitting ?? false, level: this.level, mic: this.web ? state?.mic ?? 'unasked' : 'none',
      skippers: this.skippers(), linked: state?.linked ?? 0,
      call: this.speaking !== null, quiet: !this.trafficOn,
    };
  }

  private toggleMute(peer: string): void {
    const boat = this.ctx.company().find((b) => b.peer === peer);
    if (!boat) return;
    const name = callName(boat);
    const on = this.mutes.toggle(peer, boat.userId, name, Date.now() / 1000);
    this.voice?.mute?.(peer, on);
    if (on && this.talkers.delete(peer)) this.sync();
    if (this.mutes.dirty) {
      this.mutes.dirty = false;
      try {
        localStorage.setItem(MUTE_STORE, JSON.stringify(this.mutes.saved()));
      } catch { /* kept for this sail only, then */ }
    }
    this.ctx.say(on
      ? `${name} is muted: you will not hear or read them${boat.userId ? ', on this sail or later ones' : ' for the rest of this sail'}. They are not told. Tab and the same number undoes it`
      : `${name} is no longer muted`, 6);
    if (this.cardOpen) this.card.draw(this.channel());
  }

  update(dt: number): void {
    // The key hook only says when a key goes down. This is where its coming up is noticed.
    if (this.down && !this.ctx.held('KeyV')) {
      this.down = false;
      const mic = this.voice?.state().mic ?? 'unasked';
      void this.voice?.transmit(false);
      this.radioCheck(mic);
    }
    if (this.web && !this.raising && this.ctx.company().length > 0) void this.raise();

    const state = this.voice?.state();
    // The microphone's level while her voice goes out: for the tick on the light, and for the coast station's answer.
    this.level = state?.transmitting ? this.voice?.level?.() ?? 0 : 0;
    if (state?.transmitting) {
      this.txFor += dt;
      this.peak = Math.max(this.peak, this.level);
    }
    // A muted boat that has just come on, or a radio that has just been fetched: the voice side is told who not to play.
    this.muteClock -= dt;
    if (this.muteClock <= 0) {
      this.muteClock = 1;
      if (this.voice?.mute) for (const b of this.ctx.company()) if (this.mutes.isMuted(b.peer, b.userId)) this.voice.mute(b.peer, true);
    }
    if (this.cardOpen) {
      this.cardClock -= dt;
      if (this.cardClock <= 0) {
        this.cardClock = 0.5;
        this.card.draw(this.channel());
      }
    }
    this.sync();
    if (state?.crowded && !this.toldCrowded) {
      this.toldCrowded = true;
      this.ctx.say('This water is too crowded for voice to reach everyone: the radio carries 8 boats at most, so some will not hear you', 9);
    }
    this.traffic(dt);
  }

  /**
   * She has let go of the key with nobody on the water to answer: the coast station does, so a player alone can
   * find out that the radio and the microphone work. What it says depends on whether the microphone heard anything.
   */
  private radioCheck(mic: Mic): void {
    const now = performance.now() / 1000;
    if (!wantsCheck({ company: this.ctx.company().length, mic, held: this.txFor, sinceLast: now - this.lastCheck })) return;
    this.lastCheck = now;
    const peak = this.peak;
    const first = this.checks === 0;
    if (this.checkTimer !== null) clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => {
      this.checkTimer = null;
      // Somebody real has come on, or she is talking again: no need for the station.
      if (this.down || this.ctx.company().length) return;
      const station = this.station();
      this.air({ from: station, text: checkAnswer(this.ctx.livery.name ?? '', station, peak, this.checks++), voice: 'station', role: 'station', near: true });
      if (first) this.ctx.say('That was the coast station answering your radio check. When another skipper is on this water, their name shows by the VHF light and they hear you the same way', 9);
    }, 900);
  }

  /**
   * Make the set sound the way things stand: the click of this boat's key, and the squelch open while anything is on
   * the air, a voice or a ferry's call. Called when something changes as well as every frame, so the sound does not
   * wait on the picture.
   */
  private sync(): void {
    const transmitting = this.voice?.state().transmitting ?? false;
    if (transmitting !== this.wasTransmitting) {
      this.wasTransmitting = transmitting;
      const vhf = this.set();
      vhf?.click();
      vhf?.transmitting(transmitting);
      if (transmitting) this.hush();
    }
    const voices = this.talkers.size > 0;
    const open = voices || (this.speaking?.bed ?? false);
    if (open !== this.wasOpen) {
      this.wasOpen = open;
      if (open) this.set()?.open(voices ? 1 : this.speaking?.hiss ?? 0.4);
      else this.vhf?.close();
    }
    // The wind and the water give way to whoever is on the air, from the moment a call is on its way.
    const lean = open || this.speaking !== null;
    if (lean !== this.wasLeaning) {
      this.wasLeaning = lean;
      this.ctx.sound.duck(lean ? 0.38 : 1);
    }
  }

  dispose(): void {
    this.down = false;
    if (this.checkTimer !== null) clearTimeout(this.checkTimer);
    this.card.dispose();
    this.voice?.close();
    this.hush();
    try {
      window.speechSynthesis?.removeEventListener?.('voiceschanged', this.onVoices);
    } catch { /* nothing to remove */ }
    this.ctx.sound.duck(1);
  }

  /** Who is on the air now, for the VHF light: her own transmission, other voices, and a traffic call being spoken. */
  onAir(): { tx: boolean; rx: string[]; call: boolean; quiet: boolean } {
    return { tx: this.voice?.state().transmitting ?? false, rx: [...this.talkers], call: this.speaking !== null, quiet: !this.trafficOn };
  }

  /** The voice side, for looking at from the console while play testing. */
  debug(): Record<string, unknown> {
    return {
      voice: this.voice, calls: this.schedule(), talkers: [...this.talkers], vhf: this.vhf, pool: describePool(this.voices()),
      cast: (key: string, role: Role = 'skipper', accent?: string) => this.cast({ key, role, accent }),
      speaking: () => this.speaking !== null, bed: () => this.speaking?.bed ?? false, waiting: () => this.waiting.length,
      outlook: () => this.outlook(),
    };
  }

  // ---- voice -------------------------------------------------------------------------------------

  /** Fetch the radio and have it listen. Asked for once: when another boat first turns up, or when V is first pressed. */
  private raise(): Promise<Voice | null> {
    return (this.raising ??= askVoice(this.ctx.stage.course.id).then((v) => {
      v?.open(this.host);
      this.voice = v;
      return v;
    }).catch(() => null));
  }

  private async press(): Promise<void> {
    const v = await this.raise();
    if (!v) {
      this.ctx.say('The radio could not be switched on. Press Enter to send a written message instead', 6);
      return;
    }
    const first = !this.introduced;
    this.introduced = true;
    const before = v.state().mic;
    if (first && !this.down) {
      // A tap that was over before the radio was ready: say what holding it would do, and who would hear.
      this.ctx.say(`${audienceLine(this.skippers(), true)}. Hold V down while you talk`, 10);
      return;
    }
    if (!this.down) return;
    // Before the browser asks for the microphone, say why it is asking.
    let asked = false;
    if (before === 'unasked') {
      const why = micWhy(await micLeave(), this.ctx.company().length);
      if (why) {
        asked = true;
        this.ctx.say(why, 12);
      }
    }
    // Asked for even if the key has come up meanwhile, since the line above has just said it would be.
    const mic = await v.transmit(true);
    if (!this.down) void v.transmit(false);
    this.sync();
    if (mic === 'refused' || mic === 'missing') {
      // In full the first time, and a reminder after that, not more than every twenty seconds.
      const now = performance.now();
      if (!this.toldMic) this.ctx.say(micHelp(mic, touchOnly()), 14);
      else if (now - this.toldMic > 20000) this.ctx.say(mic === 'refused' ? 'The microphone is still blocked. Tab shows how to allow it. Enter sends a written message' : 'Still no microphone. Enter sends a written message', 6);
      else return;
      this.toldMic = now;
      return;
    }
    if (mic !== 'live') return;
    if (!this.down) {
      // The key came up while the browser was asking, as it usually does: the microphone is ready for the next press.
      if (asked) this.ctx.say('Microphone ready. Hold V and talk; let go to listen', 7);
      return;
    }
    if (!this.toldAudience) {
      this.toldAudience = true;
      this.ctx.say(audienceLine(this.skippers(), true), 9);
    }
  }

  private talking(peer: string, on: boolean): void {
    // A muted boat is not heard, and is not shown as talking either.
    if (on && this.mutes.isMuted(peer, this.ctx.company().find((b) => b.peer === peer)?.userId)) {
      this.voice?.mute?.(peer, true);
      return;
    }
    if (on) this.talkers.add(peer);
    else this.talkers.delete(peer);
    // A voice has the air: the ferry's call gives way to it.
    if (on) this.hush();
    this.sync();
    if (!on) return;
    if (!this.introduced) {
      this.introduced = true;
      this.ctx.say(`${this.nameOf(peer)} is calling on channel 16. Hold V to answer: every boat on this water hears you while V is held`, 9);
    }
  }

  private nameOf(peer: string): string {
    const boat = this.ctx.company().find((b) => b.peer === peer);
    return boat ? callName(boat) : 'Another boat';
  }

  /** The set's sound, once the game's own sound is running. */
  private set(): Vhf | null {
    if (this.vhf) return this.vhf;
    const out = this.ctx.sound.output();
    if (out) this.vhf = new Vhf(out.ctx, out.node);
    return this.vhf;
  }

  // ---- everybody who is not a player ------------------------------------------------------------

  private station(): string {
    return this.ctx.stage.traffic.spec.station ?? STATION;
  }

  /** The season's scheduled calls, worked out the first time they are wanted: by then the residents are aboard. */
  private schedule(): RadioCall[] {
    if (this.calls) return this.calls;
    const { ctx } = this;
    const { world, stage } = ctx;
    const station = this.station();
    const roster = ctx.feature<Feature & { roster: Roster }>('residents')?.roster;
    const leaving: Departure[] = [];
    for (const d of roster?.departures() ?? []) {
      const spec = roster!.boats[d.index].spec;
      // The small fry do not call in: a kayak has no radio, and a daysailer is out and back all afternoon.
      if (!hasRadio(spec.kind) || spec.kind === 'daysailer') continue;
      leaving.push({ t: d.t, id: spec.id, name: spec.name, sort: spec.kind === 'cruiser' ? 'sailing vessel' : spec.kind === 'fisher' ? 'fishing vessel' : 'motor vessel', from: d.from, to: d.to, accent: spec.accent });
    }
    const startHour = localHour(world.course.season.start, world.course.timeZone);
    this.calls = schedule(stage.traffic.spec, world.seasonLength, undefined, broadcasts(station, world.seasonLength, startHour), checkCalls(station, leaving));
    return this.calls;
  }

  private toggleTraffic(): void {
    this.trafficOn = !this.trafficOn;
    try {
      localStorage.setItem(TRAFFIC_KEY, this.trafficOn ? '1' : '0');
    } catch { /* not remembered, then */ }
    if (!this.trafficOn) this.hush();
    this.ctx.say(this.trafficOn ? 'Calls on the radio: on' : 'Calls on the radio: off. Boats you hail still answer in writing. Shift+V turns the radio calls back on', 5);
  }

  /** What the coast station's broadcast is made from: the wind over the water's named places now and in three hours, and the tide. */
  private outlook(): Outlook {
    const { ctx } = this;
    const { world, sim } = ctx;
    const t = sim.state.t;
    const spots = ctx.places.length ? ctx.places : [{ x: sim.state.x, y: sim.state.y }];
    const mean = (at: number, source: 'truth' | 'forecast'): { kt: number; from: string } => {
      let u = 0;
      let v = 0;
      let speed = 0;
      for (const p of spots) {
        const w = world.wind(p.x, p.y, at, source);
        u += Math.sin(w.dir) * w.speed;
        v += Math.cos(w.dir) * w.speed;
        speed += w.speed;
      }
      return { kt: speed / spots.length / KT, from: compassWord(Math.atan2(u, v)) };
    };
    const now = mean(t, 'truth');
    const later = mean(t + 3 * 3600, 'forecast');
    let gust = 0;
    for (const p of spots) gust += world.gust(p.x, p.y, t);
    let turn: Outlook['turn'] = null;
    const rising = world.tideRate(t) > 0;
    for (let m = 5; m <= 360; m += 5) {
      if (world.tideRate(t + m * 60) > 0 !== rising) {
        turn = { high: rising, minutes: m };
        break;
      }
    }
    return {
      station: this.station(), area: ctx.stage.course.name, hour: localHour(world.dateAt(t), ctx.stage.course.timeZone),
      windKt: now.kt, windFrom: now.from, gustKt: gust / spots.length / KT, laterKt: later.kt, laterFrom: later.from, turn,
    };
  }

  /** Where a caller is, if she is on the water: a ferry or a ship by her route's id, a resident by her own. */
  private whereIs(id: string): { x: number; y: number } | null {
    for (const v of this.ctx.stage.traffic.vessels) if (v.id === id) return v;
    const residents = this.ctx.feature<Feature & { vessels: Array<{ id: string; x: number; y: number }> }>('residents')?.vessels ?? [];
    for (const v of residents) if (v.id === `resident-${id}`) return v;
    return null;
  }

  private traffic(dt: number): void {
    const { sim, stage } = this.ctx;
    const now = this.ctx.seasonNow();
    const from = this.lastSeason;
    this.lastSeason = now;
    if (!this.trafficOn) return;
    const calls = this.schedule();
    // The timetable: whatever fell due since the last frame. A jump in the clock (a night slept through, joining
    // another boat's time of day) is not played back.
    if (now - from > 0 && now - from < 20) {
      const fallen = due(calls, from, now);
      const c = fallen[fallen.length - 1];
      if (c) {
        const at = this.whereIs(c.vessel);
        const text = c.kind === 'bulletin' ? bulletin(this.outlook(), Math.floor(c.t / 3600)) : c.text;
        this.air({
          from: c.from, text, voice: c.vessel, role: c.role, accent: c.accent, x: at?.x, y: at?.y,
          answer: c.answer ? { from: c.answer.from, text: c.answer.text, voice: c.answer.vessel, role: c.answer.role } : undefined,
        });
      }
    }
    // A ferry or a ship about to pass close calls this boat by name. Looked at every couple of seconds.
    this.passClock -= dt;
    if (this.passClock > 0) return;
    this.passClock = 2;
    const t = sim.state.t;
    if (sim.state.hold !== 'none' || t - this.lastCallAt < 60) return;
    const near = passing({ x: sim.state.x, y: sim.state.y, heading: sim.state.heading, cog: sim.out.cog, sog: sim.out.sog }, stage.traffic.vessels);
    if (!near || t - (this.passed.get(near.vessel.id) ?? -1e9) < 600) return;
    this.passed.set(near.vessel.id, t);
    const n = (this.passed.size + Math.floor(t / 600)) % 3;
    this.air({ from: near.vessel.name, text: passingText(near, this.ctx.livery.name ?? '', n / 3 + 0.01), voice: near.vessel.id, role: near.vessel.kind === 'ship' ? 'pilot' : 'master', x: near.vessel.x, y: near.vessel.y, near: true });
  }

  /**
   * Put somebody's words on channel 16: one of the boats that live here answering a hail, say. Written among the
   * hails, and spoken if the browser can and the channel is clear.
   */
  transmit(tx: Transmission): void {
    this.air(tx);
  }

  // ---- voices --------------------------------------------------------------------------------------

  /** The voices worth using, best first. Looked up again whenever the browser's list changes. */
  private voices(): SpeechSynthesisVoice[] {
    if (this.pool) return this.pool;
    let all: SpeechSynthesisVoice[] = [];
    try {
      all = window.speechSynthesis?.getVoices() ?? [];
    } catch { /* no speech here */ }
    const pool = rankVoices(all);
    // An empty list may only mean the browser has not fetched it yet: ask again next time.
    if (!all.length) return pool;
    this.pool = pool;
    this.casts.clear();
    // The callers known beforehand are cast together, so the ship's pilot, the station and each ferry differ.
    const routes = this.ctx.stage.traffic.spec.routes.filter((r) => r.kind === 'ferry' || r.kind === 'ship');
    const known: Caller[] = [
      ...routes.filter((r) => r.kind === 'ship').map((r): Caller => ({ key: r.id, role: 'pilot' })),
      { key: 'station', role: 'station' },
      ...routes.filter((r) => r.kind === 'ferry').map((r): Caller => ({ key: r.id, role: 'master' })),
    ];
    for (const [key, cast] of castAll(pool, known)) this.casts.set(key, cast);
    return pool;
  }

  private cast(caller: Caller): Casting<SpeechSynthesisVoice> {
    const pool = this.voices();
    let cast = this.casts.get(caller.key);
    if (!cast) {
      // Never the coast station's voice for anybody else, while there is another: she answers them.
      const station = caller.key === 'station' ? null : this.casts.get('station')?.voice;
      cast = castVoice(pool, caller, station ? new Set([station]) : undefined);
      if (this.pool) this.casts.set(caller.key, cast);
    }
    return cast;
  }

  // ---- on the air ----------------------------------------------------------------------------------

  /** A call wants the channel. It goes out now if the channel is clear, waits if another call is being spoken, and is only written if a real voice has it. */
  private air(tx: Transmission): void {
    if (!this.trafficOn && !tx.near) return;
    this.lastCallAt = this.ctx.sim.state.t;
    if (this.speaking || this.nextTimer !== null) {
      // One may wait, two at the most. Words meant for this boat go first; a scheduled call that finds the queue full is let go.
      if (tx.near) this.waiting.unshift(tx);
      else if (this.waiting.length < 2) this.waiting.push(tx);
      if (this.waiting.length > 2) this.waiting.length = 2;
      return;
    }
    this.send(tx);
  }

  private send(tx: Transmission): void {
    const { ctx } = this;
    ctx.heard(tx.from, tx.text);
    const vhf = this.set();
    // No sound yet means the player has not touched the page, and then the browser will not speak either.
    // A real voice has the channel: the words are written and that is all.
    if (!vhf || !this.trafficOn || this.talkers.size || this.wasTransmitting) {
      this.follow(tx.answer);
      return;
    }
    const s = ctx.sim.state;
    const { volume, hiss } = reception(tx.x === undefined || tx.y === undefined ? null : Math.hypot(tx.x - s.x, tx.y - s.y));
    const loud = volume * ctx.sound.level();
    const synth = window.speechSynthesis;
    const cast = this.cast({ key: tx.voice, role: tx.role, accent: tx.accent });
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined' || !cast.voice || loud <= 0.01) {
      // Nothing to speak with: the set still opens and shuts, so the line among the hails is heard to arrive.
      this.speaking = { words: [], bed: true, hiss, then: tx.answer };
      this.sync();
      this.speakTimer = setTimeout(() => this.finish(), 700);
      return;
    }
    const parts = sentences(spoken(tx.text));
    const words = parts.map((part) => {
      const u = new SpeechSynthesisUtterance(part);
      u.voice = cast.voice;
      u.lang = cast.lang;
      u.pitch = cast.pitch;
      u.rate = cast.rate;
      u.volume = Math.min(1, loud);
      return u;
    });
    const call = { words, bed: false, hiss, then: tx.answer };
    this.speaking = call;
    const begin = (): void => {
      if (this.speaking !== call || call.bed) return;
      call.bed = true;
      this.sync();
    };
    const end = (): void => {
      if (this.speaking === call) this.finish();
    };
    words[0].onstart = begin;
    words[words.length - 1].onend = end;
    for (const u of words) u.onerror = end;
    // If the browser never says it has started, or never says it has finished, the set carries on by the clock.
    this.bedTimer = setTimeout(begin, 600);
    this.speakTimer = setTimeout(() => {
      if (this.speaking !== call) return;
      try {
        synth.cancel();
      } catch { /* nothing to stop */ }
      this.finish();
    }, words.reduce((ms, u) => ms + speechAllowance(u.text, cast.rate), 0));
    this.sync();
    try {
      // A browser left paused by another page says nothing until it is told to carry on.
      synth.resume();
      for (const u of words) synth.speak(u);
    } catch {
      this.finish();
    }
  }

  /** The call is over: the squelch shuts, and whoever is next has the channel after a breath. */
  private finish(): void {
    const call = this.speaking;
    this.clearTimers();
    this.speaking = null;
    this.sync();
    this.follow(call?.then);
  }

  private follow(answer?: Transmission): void {
    if (answer) this.waiting.unshift(answer);
    if (!this.waiting.length || this.nextTimer !== null) return;
    this.nextTimer = setTimeout(() => {
      this.nextTimer = null;
      const next = this.waiting.shift();
      if (next) this.send(next);
    }, 650);
  }

  private clearTimers(): void {
    if (this.speakTimer !== null) clearTimeout(this.speakTimer);
    if (this.bedTimer !== null) clearTimeout(this.bedTimer);
    this.speakTimer = null;
    this.bedTimer = null;
  }

  /** Stop a call that is being spoken, and let go of any that were waiting: a real voice has the channel. */
  private hush(): void {
    // What was waiting to be said is at least written down.
    for (const w of this.waiting) this.ctx.heard(w.from, w.text);
    this.waiting.length = 0;
    if (this.nextTimer !== null) clearTimeout(this.nextTimer);
    this.nextTimer = null;
    if (!this.speaking) return;
    const had = this.speaking.words.length > 0;
    this.speaking = null;
    this.clearTimers();
    if (had) {
      try {
        window.speechSynthesis?.cancel();
      } catch { /* nothing to stop */ }
    }
    this.sync();
  }
}
