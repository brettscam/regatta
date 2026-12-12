import * as THREE from 'three';
import { Sim, type BoatSpec, type Environment } from '@slack-tide/sim';
import { BoatView, packSpin, unpackSpin, type BoatPose } from '../boat/boatView';
import type { YardBoat } from '../boat/yard';
import type { Wave } from '../scene/waves';
import { waveHeight } from '../scene/waves';
import { myAvatarCode, readAvatar } from '../boat/avatar';
import { mySailStyleCode, readSailStyle } from '../boat/sailStyle';
import { readDamage } from '../aboard/contactRules';
import { readTender, type TenderReport } from '../aboard/tenders'; // tender
import { readDive } from '../aboard/diveRules'; // dive
import { cleanName, cleanText, hearGate } from '../aboard/radioRules'; // radio
import { HUMAN } from '../company/human';
import { distanceText } from '../company/sighting';
import { roll as askRoll, room as askRoom, user as askUser, type Roll, type Room, type RoomPeer, type UserApi } from './platform';

/**
 * Shared water. Everyone who has the page open at the same time sees everyone else's boat.
 *
 * Each page runs its own boat and tells the room where she is a few times a second. Nothing is stored:
 * leave, and your boat is gone from the others' water. All boats sail in one clock, so they share one wind and tide:
 * whoever is furthest on in the season sets the time and the rest move up to it.
 *
 * The room comes from `platform.ts`: today the claude.ai artifact runtime's. Anywhere else (the website, a local build,
 * a saved file) there is no room yet and the game is simply single-handed.
 */

/** What one boat tells the others. Short keys: this goes out many times a second. */
interface Wire {
  x: number; y: number;
  /** heading, heel, rudder, boom, jib: radians x 1000 */
  h: number; l: number; r: number; b: number; j: number;
  /** apparent wind angle (rad x 1000) and speed (m/s x 10) */
  a: number; w: number;
  /** speed over ground (m/s x 100) and course over ground (rad x 1000) */
  s: number; c: number;
  /** main and jib luff, 0..100, and whether each is flogging */
  ml: number; jl: number; mf: number; jf: number;
  furl: number; reef: number;
  /** her spinnaker, packed by `packSpin`: 0 or missing when it is not up */
  sp?: number;
  /** seconds into the season */
  t: number;
  /** This viewer's id from the platform, where it gives one, for looking up a name. */
  id?: string;
  /** Which boat she is, her topsides colour and the name on her transom. */
  boat?: string;
  col?: string;
  nm?: string;
  /** The skipper's own name for themselves. */
  sk?: string;
  /** The last thing she hailed, and when by her own clock. */
  msg?: string;
  mt?: number;
}

export interface RemoteBoat {
  peer: string;
  name: string;
  x: number;
  y: number;
  heading: number;
  cog: number;
  sog: number;
  /** Seconds into the season on that boat's clock, run forward to now. */
  seasonTime: number;
  guest: boolean;
  /** Length overall, beam and mast height, metres. */
  length: number;
  beam: number;
  mast: number;
  /** True while she says she is at anchor, on a mooring or alongside: her sails are stowed. */
  held: boolean;
  /** Hull damage as she tells it, whole percent, 0 sound to 100 holed. */
  damage: number;
  /** The name on her transom. */
  boatName: string;
  /** Her topsides colour as she sent it ('' if she sent none or nonsense), and her skipper's avatar code, to be read with `readAvatar`. */
  readonly colour: string;
  readonly avatar: string;
  /** What she says she is doing: at anchor, ashore at Sam's, fishing. Another page's word. */
  status: string;
  /** A race she has called, if any, exactly as she sent it. Check it before use. */
  /** How hard her wind is blowing against the record: 1 is the day as it was. */
  windBoost: number;
  raceCall: unknown;
  /** A race fixed for a set time that she knows of, exactly as she sent it. Check it before use. */
  raceEvent: unknown;
  /** The race she is in, how many marks she has rounded, metres to her next one, and her time if she has finished. */
  raceId: string;
  raceLeg: number;
  raceToGo: number;
  raceFinish: number;
  // ---- tender: her tender when it is away from her (`oc`, checked by `readTender`), and when that was heard (ms).
  // `aboard/tenderFleet.ts` draws it in her colour with her skipper in it.
  tender: TenderReport | null;
  tenderAt: number;
  // ---- fishing: a tournament she has called (`fc`), the one she is in (`fj`) and her fish (`fe`), exactly as she sent
  // them. Nothing here is checked: `readDerby` and `readEntry` in `fishing/derby.ts` do that.
  fishWire: { fc: unknown; fj: unknown; fe: unknown } | null;
  // ---- dive: where her dive flag is while her skipper is in the water (`dv`, checked by `readDive`). `aboard/dive.ts` draws it.
  diver: { x: number; y: number } | null;
  // ---- ashore: what she says of herself on foot (`as`), exactly as she sent it, to be read with `readAshore`
  // (`ashore/wire.ts`), and when it was heard (ms). Her last hail and when that was heard, for the bubble over her head.
  ashore: unknown;
  ashoreAt: number;
  hail: string;
  hailAt: number;
  /** radio: this person's id from the platform, where she sent one. Muting her for good goes by it. */
  readonly userId?: string;
}

const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const HEX = /^#[0-9a-f]{6}$/i;
/** What a boat tells the others about herself. */
export interface Identity {
  boat: string;
  colour: string;
  name: string;
  skipper?: string;
}

class Remote implements RemoteBoat {
  readonly view: BoatView;
  readonly label = document.createElement('div');
  /** A sim used only as a holder for the state the view reads. It is never stepped. */
  private readonly holder: Sim;
  name = '';
  boatName = '';
  /** True once the platform has supplied this person's name, which then wins over what the page says. */
  platformName = false;
  onHail: (text: string) => void = () => {};
  /** radio: what a hail from her is taken as. Cleaned to plain text; '' when she is muted or sending too fast. */
  accept: (raw: string) => string = (raw) => cleanText(raw);
  private hailStamp = -1;
  /** The skipper's avatar as she last sent it. */
  private av = '';
  // ---- tender
  tender: TenderReport | null = null;
  tenderAt = 0;
  diver: { x: number; y: number } | null = null; // dive
  // ---- ashore
  ashore: unknown = null;
  ashoreAt = 0;
  hail = '';
  hailAt = 0;
  /** Her sails as she sent them, a code to be read with `readSailStyle`. */
  private sl = '';
  readonly colour: string;
  get avatar(): string {
    return this.av;
  }
  x = 0; y = 0; heading = 0; cog = 0; sog = 0; seasonTime = 0; guest = false;
  /** True while she has only just arrived and has not yet taken up the fleet's clock. */
  fresh = false;
  damage = 0;
  fishWire: { fc: unknown; fj: unknown; fe: unknown } | null = null;
  status = ''; raceCall: unknown = null; raceEvent: unknown = null; windBoost = 1; raceId = ''; raceLeg = 0; raceToGo = 0; raceFinish = 0;
  private wire: Wire | null = null;
  private heardAt = 0;
  private placed = false;
  /** How she says she is held, and to what point, so she is drawn with her sails stowed and her line out. */
  private hold: { kind: 'none' | 'anchor' | 'mooring'; x: number; y: number } = { kind: 'none', x: 0, y: 0 };
  private readonly pos = new THREE.Vector3();
  private readonly motion = { heave: 0, pitch: 0 };
  private heel = 0;

  /** Which boat, colour and name this view was built for. A change means building her again. */
  readonly identity: string;
  readonly length: number;
  readonly beam: number;
  readonly mast: number;

  get held(): boolean {
    return this.hold.kind !== 'none';
  }

  constructor(readonly peer: string, spec: BoatSpec, who: Identity, env: Environment, scene: THREE.Scene) {
    this.identity = `${who.boat}|${who.colour}|${who.name}`;
    this.colour = HEX.test(who.colour) ? who.colour : '';
    this.length = spec.dimensions.loa;
    this.beam = spec.dimensions.beam;
    this.mast = spec.dimensions.mastHeight;
    this.holder = new Sim(spec, env, {});
    // She arrives in her own colours with her own name on the transom.
    this.view = new BoatView(spec, { topsides: HEX.test(who.colour) ? who.colour : undefined, name: who.name || undefined });
    this.boatName = who.name;
    scene.add(this.view.root);
    // A real person's boat is marked as one: the star and the colour that mean a player everywhere (`company/human.ts`).
    this.label.className = 'boat-label human-label';
    this.label.style.setProperty('--human', HUMAN.colour);
    document.body.appendChild(this.label);
  }

  hear(p: RoomPeer, now: number): void {
    const v = p.presence;
    if (typeof v.x !== 'number' || typeof v.y !== 'number') return;
    this.wire = {
      x: num(v.x), y: num(v.y), h: num(v.h), l: num(v.l), r: num(v.r), b: num(v.b), j: num(v.j), a: num(v.a), w: num(v.w),
      s: num(v.s), c: num(v.c), ml: num(v.ml), jl: num(v.jl), mf: num(v.mf), jf: num(v.jf), furl: num(v.furl, 1), reef: num(v.reef), sp: num(v.sp), t: num(v.t),
      id: typeof v.id === 'string' ? v.id : undefined,
    };
    this.heardAt = now;
    this.guest = p.guest;
    if (typeof v.sk === 'string' && !this.platformName) this.name = cleanName(v.sk, 20);
    this.fresh = v.nw === 1;
    if (typeof v.av === 'string' && v.av !== this.av) this.view.setAvatar(readAvatar((this.av = v.av.slice(0, 120))));
    if (typeof v.sl === 'string' && v.sl !== this.sl) this.view.setSailStyle(readSailStyle((this.sl = v.sl.slice(0, 60))));
    this.status = typeof v.st === 'string' ? v.st.slice(0, 48) : '';
    this.hold = { kind: v.hd === 1 ? 'anchor' : v.hd === 2 ? 'mooring' : 'none', x: num(v.hx, this.x), y: num(v.hy, this.y) };
    this.damage = readDamage(v.dm);
    this.tender = readTender(v.oc); // tender
    this.diver = readDive(v.dv); // dive
    this.tenderAt = now;
    this.ashore = v.as ?? null; // ashore
    this.ashoreAt = now;
    this.raceCall = v.rc ?? null;
    this.raceEvent = v.ev ?? null;
    this.fishWire = v.fc || v.fj || v.fe ? { fc: v.fc, fj: v.fj, fe: v.fe } : null; // fishing tournaments: read by `fishing/derby.ts`
    this.windBoost = Math.min(2, Math.max(1, num(v.wb, 1)));
    this.raceId = typeof v.rj === 'string' ? v.rj.slice(0, 32) : '';
    this.raceLeg = num(v.rp);
    this.raceToGo = num(v.rd);
    this.raceFinish = num(v.rf);
    // A hail is new when its stamp changes. The first one seen on arrival is old news.
    const mt = typeof v.mt === 'number' ? v.mt : 0;
    if (mt !== this.hailStamp) {
      const first = this.hailStamp === -1;
      this.hailStamp = mt;
      const said = !first && mt && typeof v.msg === 'string' ? this.accept(v.msg) : '';
      if (said) {
        this.onHail(said);
        // ashore
        this.hail = said;
        this.hailAt = now;
      }
    }
  }

  get userId(): string | undefined {
    return this.wire?.id;
  }

  /** Seconds since this boat last said anything. */
  silence(now: number): number {
    return (now - this.heardAt) / 1000;
  }

  update(now: number, seaTime: number, waves: Wave[], dt: number, camera: THREE.Camera, width: number, height: number): void {
    const w = this.wire;
    if (!w) {
      this.view.root.visible = false;
      this.label.style.display = 'none';
      return;
    }
    // Run her on from her last report along her course, for a couple of seconds at most.
    const age = Math.min(2.5, (now - this.heardAt) / 1000);
    this.sog = w.s / 100;
    this.cog = w.c / 1000;
    const tx = w.x + Math.sin(this.cog) * this.sog * age;
    const ty = w.y + Math.cos(this.cog) * this.sog * age;
    const k = this.placed ? Math.min(1, dt * 6) : 1;
    this.placed = true;
    this.x += (tx - this.x) * k;
    this.y += (ty - this.y) * k;
    const turn = (to: number, from: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;
    this.heading = turn(w.h / 1000, this.heading);
    this.heel += (w.l / 1000 - this.heel) * k;
    this.seasonTime = w.t + (now - this.heardAt) / 1000;

    const s = this.holder.state;
    const o = this.holder.out;
    s.x = this.x; s.y = this.y; s.heading = this.heading; s.heel = this.heel;
    s.rudder = w.r / 1000; s.boomAngle = w.b / 1000; s.jibAngle = w.j / 1000;
    s.furl = w.furl; s.reef = Math.max(0, Math.min(2, Math.round(w.reef)));
    s.speed = this.sog; s.mainSide = Math.sign(s.boomAngle) || 1;
    s.hold = this.hold.kind; s.holdX = this.hold.x; s.holdY = this.hold.y;
    o.awa = w.a / 1000; o.aws = w.w / 10; o.sog = this.sog; o.cog = this.cog;
    o.twa = o.awa; o.tws = o.aws;
    o.main.luff = w.ml / 100; o.main.flogging = w.mf > 0; o.main.stall = 0;
    o.jib.luff = w.jl / 100; o.jib.flogging = w.jf > 0; o.jib.stall = 0; o.jib.backed = 0;
    unpackSpin(w.sp ?? 0, s, o);

    const z = -this.y;
    const fx = Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const bow = waveHeight(waves, this.x + fx * 4.2, z + fz * 4.2, seaTime);
    const stern = waveHeight(waves, this.x - fx * 4.2, z - fz * 4.2, seaTime);
    this.motion.heave += ((bow + stern) / 2 - this.motion.heave) * Math.min(1, dt * 5);
    this.motion.pitch += (Math.atan2(bow - stern, 8.4) * 0.8 - this.motion.pitch) * Math.min(1, dt * 5);
    const pose: BoatPose = {
      x: this.x, z, heading: this.heading, heel: this.heel, pitch: this.motion.pitch, heave: this.motion.heave - 0.03,
      rudder: s.rudder, boom: s.boomAngle, jib: s.jibAngle,
    };
    this.view.root.visible = true;
    this.view.update(pose, s, o, seaTime, dt);

    // Her name above the masthead.
    this.pos.set(this.x, 19, z).project(camera);
    const shown = this.pos.z < 1 && Math.abs(this.pos.x) < 1.1 && Math.abs(this.pos.y) < 1.1;
    this.label.style.display = shown ? 'block' : 'none';
    if (shown) {
      // The star, then the person's name where there is one, and the boat's. Close to, the name alone, small, so the
      // marker does not sit across the boat; a long way off, how far she is instead of her speed.
      const range = camera.position.distanceTo(this.pos.set(this.x, 0, z));
      const who = [this.name, this.boatName].filter(Boolean).join(' · ') || 'Another boat';
      const text = range < 90 ? `${HUMAN.icon} ${this.name || this.boatName || 'Another boat'}`
        : `${HUMAN.icon} ${who} · ${range > 900 ? distanceText(range) : `${(this.sog / 0.514444).toFixed(1)} kt`}`;
      if (this.label.textContent !== text) this.label.textContent = text;
      this.label.classList.toggle('near', range < 90);
      this.pos.set(this.x, 19, z).project(camera);
      this.label.style.transform = `translate(-50%, -100%) translate(${Math.round(((this.pos.x + 1) / 2) * width)}px, ${Math.round(((1 - this.pos.y) / 2) * height)}px)`;
    }
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.view.root);
    this.label.remove();
  }
}

export class Fleet {
  /** The other boats here now. */
  readonly boats: RemoteBoat[] = [];
  private room: Room | null = null;
  /** The roll call of who is out on every water, for the join screens of people yet to cast off. */
  private roll: Roll | null = null;
  private user: UserApi | null = null;
  private myId: string | null = null;
  private readonly remotes = new Map<string, Remote>();
  private sendClock = 0;
  private nameClock = 0;
  /** Season time past which another boat's clock is not followed: there is no weather out there. */
  clockLimit = Infinity;
  /**
   * A boat that has just arrived takes up the clock of the boats already out, earlier or later than her own,
   * so a race that has been called keeps its countdown when someone joins. While she is settling in she tells
   * the others so, and they do not follow her clock. Seconds left of that spell:
   */
  private settle = 6;
  /** The fleet's season time for this boat to take up, set once on arrival. The session reads it and clears it. */
  adoptClock: number | null = null;

  constructor(private readonly yard: Record<string, YardBoat>, private readonly me: Identity, private readonly env: Environment, private readonly scene: THREE.Scene) {}

  /** More to tell the room with each position: what she is doing, and any race. Merged into what is sent. */
  extra: () => Record<string, unknown> = () => ({});

  /** The course this boat is sailing, which the session also sends as `cs`. Boats on another water are not shown. */
  water = 'sf-bay';

  /** Called when another boat hails. */
  onHail: (from: string, text: string) => void = () => {};
  /** radio: true for a boat this player has muted (`aboard/radio.ts` sets it). Nothing she writes is shown. */
  muted: (peer: string, userId: string | undefined) => boolean = () => false;
  private hailed: { text: string; at: number } | null = null;

  /** Hail every boat here. It rides along with this boat's position, so anyone who can see her can hear her. */
  hail(text: string): boolean {
    if (!this.room) return false;
    this.hailed = { text: cleanText(text), at: Date.now() };
    this.sendClock = 0;
    return true;
  }

  /** Join the room if this page is somewhere that has one. Resolves either way. */
  async connect(): Promise<void> {
    try {
      // One room per water: on the website that is its own channel, on claude.ai boats of another water are filtered out below.
      const room = await askRoom(this.water);
      if (!room) return;
      this.room = room;
      room.onPeers((change) => this.hear(change.peers), () => { this.room = null; this.clear(); });
      this.roll = await askRoll().catch(() => null);
      this.user = await askUser();
      this.myId = (await this.user?.id()) ?? null;
    } catch {
      this.room = null;
    }
  }

  get connected(): boolean {
    return this.room !== null;
  }

  private hear(peers: readonly RoomPeer[]): void {
    const now = Date.now();
    const seen = new Set<string>();
    for (const p of peers) {
      // This tab's own boat is already on screen. A second tab of the same person is a second boat.
      if (p.sameTab || p.kind !== 'viewer') continue;
      if (typeof p.presence?.x !== 'number') continue;
      // A boat on another water is not in this one. A page that does not say is on San Francisco Bay.
      if ((typeof p.presence.cs === 'string' ? p.presence.cs : 'sf-bay') !== this.water) continue;
      seen.add(p.peer);
      // What she says she is. All of it is another page's word, so check it before using it.
      const v = p.presence;
      const boat = typeof v.boat === 'string' && this.yard[v.boat] ? v.boat : this.me.boat;
      const who: Identity = { boat, colour: typeof v.col === 'string' ? v.col : '', name: cleanName(v.nm) };
      let r = this.remotes.get(p.peer);
      if (r && r.identity !== `${who.boat}|${who.colour}|${who.name}`) {
        r.dispose(this.scene);
        this.remotes.delete(p.peer);
        r = undefined;
      }
      if (!r) {
        if (this.remotes.size >= 8) continue;
        r = new Remote(p.peer, this.yard[who.boat], who, this.env, this.scene);
        const made = r;
        r.onHail = (text) => this.onHail(made.name || made.boatName || 'Another boat', text);
        // radio: no more from one boat than an honest one sends, and nothing from one that is muted.
        const gate = hearGate();
        r.accept = (raw) => (this.muted(made.peer, made.userId) || !gate.allow(Date.now() / 1000) ? '' : cleanText(raw));
        this.remotes.set(p.peer, r);
        this.nameClock = 0;
      }
      // Where the room stamps each report as it arrives, a report handed over again counts as heard when it was.
      r.hear(p, this.room?.stamped ? p.updatedAt : now);
    }
    for (const [peer, r] of this.remotes) {
      if (!seen.has(peer)) {
        r.dispose(this.scene);
        this.remotes.delete(peer);
      }
    }
    this.boats.length = 0;
    this.boats.push(...this.remotes.values());
  }

  private clear(): void {
    for (const r of this.remotes.values()) r.dispose(this.scene);
    this.remotes.clear();
    this.boats.length = 0;
  }

  /**
   * Tell the room where this boat is, draw the others, and report how far ahead the furthest-on clock is.
   * @returns seconds this boat's season clock is behind the furthest-on boat (0 if none is ahead)
   */
  update(sim: Sim, seasonTime: number, seaTime: number, waves: Wave[], dt: number, camera: THREE.Camera, width: number, height: number): number {
    if (!this.room) return 0;
    const now = Date.now();
    this.sendClock -= dt;
    if (this.sendClock <= 0) {
      this.sendClock = 0.15;
      const s = sim.state;
      const o = sim.out;
      const k = (v: number) => Math.round(v * 1000);
      const wire: Wire = {
        x: Math.round(s.x * 10) / 10, y: Math.round(s.y * 10) / 10,
        h: k(s.heading), l: k(s.heel), r: k(s.rudder), b: k(s.boomAngle), j: k(s.jibAngle),
        a: k(o.awa), w: Math.round(o.aws * 10), s: Math.round(o.sog * 100), c: k(o.cog),
        ml: Math.round(o.main.luff * 100), jl: Math.round(o.jib.luff * 100), mf: o.main.flogging ? 1 : 0, jf: o.jib.flogging ? 1 : 0,
        furl: Math.round(s.furl * 100) / 100, reef: s.reef, sp: packSpin(s, o), t: Math.round(seasonTime * 10) / 10,
      };
      (wire as unknown as Record<string, unknown>).nw = this.settle > 0 ? 1 : 0;
      if (this.myId) wire.id = this.myId;
      wire.boat = this.me.boat;
      wire.col = this.me.colour;
      wire.nm = this.me.name;
      if (this.me.skipper) wire.sk = this.me.skipper;
      (wire as unknown as Record<string, unknown>).av = myAvatarCode();
      (wire as unknown as Record<string, unknown>).sl = mySailStyleCode();
      if (this.hailed) {
        wire.msg = this.hailed.text;
        wire.mt = this.hailed.at;
      }
      const report = { ...this.extra(), ...(wire as unknown as Record<string, unknown>) };
      this.room.presence(report).catch(() => {});
      // The roll call takes a few of the same fields, with her id in this room, and passes them on seldom.
      this.roll?.report({ p: this.room.peers().find((p) => p.sameTab)?.peer, cs: report.cs, x: Math.round(wire.x), y: Math.round(wire.y), c: wire.c, s: wire.s, t: Math.round(wire.t), sk: wire.sk, nm: wire.nm, hd: report.hd, rj: report.rj });
    }

    let ahead = 0;
    for (const r of this.remotes.values()) {
      r.update(now, seaTime, waves, dt, camera, width, height);
      // A boat that has gone quiet (a hidden tab) does not hold the clock.
      if (r.silence(now) < 5 && r.seasonTime < this.clockLimit && !r.fresh) ahead = Math.max(ahead, r.seasonTime - seasonTime);
    }
    if (this.settle > 0) {
      this.settle -= dt;
      let fleetClock = -Infinity;
      for (const r of this.remotes.values()) {
        if (!r.fresh && r.silence(now) < 5 && r.seasonTime < this.clockLimit) fleetClock = Math.max(fleetClock, r.seasonTime);
      }
      if (fleetClock > -Infinity) {
        this.adoptClock = fleetClock;
        this.settle = 0;
      }
      // Until she has settled she follows nobody: two boats arriving together sort it out when the spell ends.
      ahead = 0;
    }

    // Names come from the platform, as this viewer is allowed to see them.
    this.nameClock -= dt;
    if (this.nameClock <= 0 && this.user && this.remotes.size) {
      this.nameClock = 20;
      const ids = [...this.remotes.values()].map((r) => r.userId).filter((id): id is string => !!id);
      if (ids.length) {
        this.user.profiles(ids).then((ps) => {
          for (const r of this.remotes.values()) {
            const n = r.userId ? ps[r.userId]?.name : '';
            if (n) {
              r.name = cleanName(n.split(' ')[0]);
              r.platformName = true;
            }
          }
        }).catch(() => {});
      }
    }
    return ahead;
  }
}
