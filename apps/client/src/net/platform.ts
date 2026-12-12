/**
 * Where this page is running, and the three things the game asks its host for. This is the only place that asks.
 *
 * - `room`: who else has the game open now, and what each of them says about their boat (shared water, hails, races)
 * - `roll`: who is out on every water, for the join screen. On claude.ai that is the room again; the website keeps a small one of its own
 * - `db`: a small document store with a row per person (votes, feedback, logbooks)
 * - `user`: who this person is, and other people's names
 *
 * On claude.ai the artifact runtime supplies all three as `window.claude.use(name)`.
 *
 * On the website the game brings its own, in `./web/` (Supabase), behind the same three shapes. That code is only in
 * builds made with the backend switched on (`VITE_BACKEND`, set in `vite.config.ts`): the single-file artifact build
 * switches it off, and the import below then disappears from the bundle. The website also has an `account`, for
 * signing in with an email address. On claude.ai there is none: the page already knows who is looking at it.
 *
 * Anywhere else (a saved file, the artifact build opened outside claude.ai) there is nothing behind them: each
 * resolves to null and the game is single-handed, with votes, feedback and shared logbooks switched off.
 */

export type Platform = 'claude' | 'web' | 'alone';

// ---- room: presence ------------------------------------------------------------------------------

export interface RoomPeer {
  peer: string;
  by: string | null;
  isMe: boolean;
  sameTab: boolean;
  kind: string;
  guest: boolean;
  presence: Readonly<Record<string, unknown>>;
  updatedAt: number;
}

export interface Room {
  presence(patch: Record<string, unknown>): Promise<void>;
  peers(): readonly RoomPeer[];
  onPeers(handler: (change: { peers: readonly RoomPeer[] }) => void, onError?: (e: { code: string }) => void): () => void;
  /**
   * True where each peer's `updatedAt` is this page's own clock at the moment that peer's report arrived,
   * and every change hands over everyone's last report again. A listener can then tell a new report from one
   * it has already heard. The website's room says so. A room that does not is taken as before.
   */
  readonly stamped?: boolean;
}

// ---- roll: who is out, on every water --------------------------------------------------------------

/** One boat on the roll call, as her page reported her. Another page's word: read it with `readSighting`. */
export interface RollEntry {
  peer: string;
  presence: Readonly<Record<string, unknown>>;
  /** This page's clock, in milliseconds, when she was last heard to change. */
  updatedAt: number;
}

/**
 * The roll call: every boat sailing now, whatever water she is on. The join screen reads it to say who is out
 * before a water is chosen, and a boat that is sailing reports to it.
 */
export interface Roll {
  /** The boats out now, this page's own left out. */
  boats(): readonly RollEntry[];
  /**
   * Say where this page's boat is, with the same short keys she sends on the water. Call it as often as you like:
   * the roll passes on only what it needs to, seldom. A page that stops calling is taken off the roll.
   */
  report(entry: Record<string, unknown>): void;
  /** Called when the roll may have changed. Returns the way to stop listening. */
  onChange(handler: () => void): () => void;
  /**
   * True where a boat is on the roll only while her page is there and sailing. Where it is false a boat that has
   * stopped reporting stays listed, and the reader has to judge her by how long ago she was heard.
   */
  readonly lasting: boolean;
}

// ---- voice: the radio, on the website only --------------------------------------------------------

/** What the radio needs from the game. */
export interface VoiceHost {
  /** The ids (`RoomPeer.peer`) of the other boats on this water now. */
  company(): readonly string[];
  /** Where received voices go, once the game's sound is running. */
  audio(): { ctx: AudioContext; input: AudioNode } | null;
  /** Another boat has keyed up, or let go. */
  talking(peer: string, on: boolean): void;
}

/** `unasked` until the player first keys up. `refused` when the browser was not allowed it, `missing` when there is none. */
export type Mic = 'unasked' | 'asking' | 'live' | 'refused' | 'missing';

export interface VoiceState {
  /** True once this boat's radio is switched on: she has keyed up, or heard that somebody else has. */
  on: boolean;
  /** True while this boat's microphone is going out. */
  transmitting: boolean;
  mic: Mic;
  /** Boats connected, and boats on the water still being raised. */
  linked: number;
  raising: number;
  /** True when there were more radios on this water than one boat can connect to. */
  crowded: boolean;
}

/**
 * Push-to-talk voice between the boats on one water, browser to browser. Nothing is recorded or stored, and the
 * voice goes nowhere but to the other boats.
 */
export interface Voice {
  /** Start listening for other boats' radios. Costs nothing until somebody keys up. */
  open(host: VoiceHost): void;
  /** Key down or up. The first key down asks the browser for the microphone. Resolves with how that went. */
  transmit(on: boolean): Promise<Mic>;
  state(): VoiceState;
  /** How loud the microphone is now, 0 to 1, while this boat transmits. 0 at any other time. */
  level?(): number;
  /** Stop hearing one boat, or hear her again. Her voice still arrives; it is not played, and she is not told. */
  mute?(peer: string, muted: boolean): void;
  /** Stop the microphone and drop every connection. */
  close(): void;
}

// ---- db: documents -------------------------------------------------------------------------------

export interface DocSnap { id: string; exists: boolean; data(): Record<string, unknown> | undefined }
export interface QuerySnap { docs: DocSnap[] }
export interface DocRef {
  get(): Promise<DocSnap>;
  set(data: Record<string, unknown>): Promise<void>;
  onSnapshot(next: (s: DocSnap) => void, error?: (e: { code: string }) => void): () => void;
}
export interface Db {
  doc(path: string): DocRef;
  collection(path: string): { onSnapshot(next: (s: QuerySnap) => void, error?: (e: { code: string }) => void): () => void };
}

// ---- user: who is here ---------------------------------------------------------------------------

export interface UserApi {
  /** This person's id, or null when they are not signed in. */
  id(): Promise<string | null>;
  /** Whether this person may do something, `data.write` for instance. Null when the platform has not said. */
  can(name: string): Promise<boolean | null>;
  /** Names for the ids given, as far as this person is allowed to see them. */
  profiles(ids: string[]): Promise<Record<string, { name: string }>>;
}

// ---- account: signing in, on the website only ----------------------------------------------------

/** How asking for a sign-in went. `reason` is a sentence for the player when it did not go well. */
export interface AccountResult { ok: boolean; reason?: string }

export interface Account {
  /** The address this person is signed in with, or null. Shown only to them. */
  email(): string | null;
  /** Email a sign-in link to this address. Opening it on this device signs them in. */
  send(email: string): Promise<AccountResult>;
  /** True once it is known that this site offers sign-in with a Google account. False until then, and where it does not. */
  google(): boolean;
  /** Go to Google to sign in. The page leaves and comes back signed in. */
  withGoogle(): Promise<AccountResult>;
  /** True where the email also carries a code that can be typed in instead of opening the link. */
  readonly codes: boolean;
  /** Sign in with the code from the email. */
  verify(email: string, code: string): Promise<AccountResult>;
  /** Whether this person has asked for email about scheduled races and updates. False when signed out. */
  updates(): Promise<boolean>;
  /** Say yes or no to that email. Resolves false when it could not be saved, or nobody is signed in. */
  setUpdates(on: boolean): Promise<boolean>;
  signOut(): Promise<void>;
  /** Called when this person signs in or out. Returns the way to stop listening. */
  onChange(handler: () => void): () => void;
  /** How this page was opened: from a sign-in link that worked, from one that had expired, or neither. */
  readonly arrival: 'signed-in' | 'expired' | null;
}

// ---- usage: what players do, on the website only -------------------------------------------------

/**
 * Anonymous usage recording. On the website events go to the site's own database a few times a minute. Everywhere
 * else there is none: `track` does nothing and `usage()` resolves to null. What may be recorded is in `usage/rules.ts`.
 */
export interface UsageApi {
  track(kind: string, data?: Record<string, unknown>): void;
  /** What to say about the visit when the tab is hidden or closed: asked for at that moment, and sent at once. */
  onEnd(fn: () => Record<string, unknown>): void;
  /** True when this device had been here before this page load. */
  readonly returning: boolean;
  /** The build: the newest release note's id. */
  readonly version: string;
  /** True when nothing is being recorded: the browser sends Do Not Track, or the player switched it off. */
  readonly optedOut: boolean;
  readonly browserSaysNo: boolean;
  setOptedOut(off: boolean): void;
  /** Send a rating of 1 to 5 stars with an optional line. Works signed out. Resolves false if it could not be sent. */
  rate(stars: number, comment: string): Promise<boolean>;
}

/** The owner's dashboard, on the website only. The database decides who is an admin and refuses everyone else. */
export interface AdminApi {
  is(): Promise<boolean>;
  /** Call one of the admin-only functions (`supabase/migrations`). Rejects when refused. */
  ask(fn: string, args?: Record<string, unknown>): Promise<unknown>;
}

// ---- asking --------------------------------------------------------------------------------------

type Use = (name: string) => Promise<unknown>;
const claudeUse = (): Use | null => {
  if (typeof window === 'undefined') return null;
  const claude = (window as unknown as { claude?: { use?: Use } }).claude;
  return claude?.use ? (name) => claude.use!(name) : null;
};

/**
 * The website's own backend, in builds that carry one. The flag is fixed when the page is built, so where it is off
 * the bundler drops this import and everything behind it: the artifact build has no Supabase code in it at all.
 */
const web = import.meta.env.VITE_BACKEND === 'supabase' ? () => import('./web/index').then((m) => m.backend()) : null;

/** Which platform this is. Looked up when asked, not when the module loads. */
export function platform(): Platform {
  return claudeUse() ? 'claude' : web ? 'web' : 'alone';
}

/** True on the website, where the game brings its own backend and its own sign-in. */
export function onWeb(): boolean {
  return platform() === 'web';
}

/** True where there is nothing behind the game at all: a saved file, or the artifact build opened outside claude.ai. */
export function alone(): boolean {
  return platform() === 'alone';
}

// Each of these resolves to null where there is nothing to give, and rejects if the platform refuses.
// Callers already treat both as "not here".

/** The shared water of one sailing area. claude.ai has one room for the page, whatever the area. */
export async function room(area = 'sf-bay'): Promise<Room | null> {
  const use = claudeUse();
  if (use) return (await use('room')) as Room | null;
  return web ? (await web()).room(area) : null;
}

/**
 * The roll call over claude.ai's one room: every boat is in it already, whatever her water, so there is nothing to
 * report and nothing more to connect. A boat is heard to change when her own clock moves on.
 */
function rollOver(room: Room): Roll {
  const seen = new Map<string, { t: unknown; at: number }>();
  const boats = (): RollEntry[] => {
    const now = Date.now();
    const out: RollEntry[] = [];
    const here = new Set<string>();
    for (const p of room.peers()) {
      if (p.sameTab || p.kind !== 'viewer' || typeof p.presence?.x !== 'number') continue;
      here.add(p.peer);
      const was = seen.get(p.peer);
      if (!was || was.t !== p.presence.t) seen.set(p.peer, { t: p.presence.t, at: now });
      out.push({ peer: p.peer, presence: p.presence, updatedAt: seen.get(p.peer)!.at });
    }
    for (const peer of seen.keys()) if (!here.has(peer)) seen.delete(peer);
    return out;
  };
  return { lasting: false, boats, report: () => {}, onChange: (handler) => room.onPeers(() => handler(), () => {}) };
}

let claudeRoll: Promise<Roll | null> | null = null;

/** Who is out on every water. Null where there is nothing behind the game. */
export async function roll(): Promise<Roll | null> {
  const use = claudeUse();
  if (use) return (claudeRoll ??= use('room').then((r) => (r ? rollOver(r as Room) : null)));
  return web ? (await web()).roll() : null;
}

export async function db(): Promise<Db | null> {
  const use = claudeUse();
  if (use) return (await use('db')) as Db | null;
  return web ? (await web()).db : null;
}

export async function user(): Promise<UserApi | null> {
  const use = claudeUse();
  if (use) return (await use('user')) as UserApi | null;
  return web ? (await web()).user : null;
}

/** The voice radio of one sailing area. Null on claude.ai and wherever there is no backend. */
export async function voice(area = 'sf-bay'): Promise<Voice | null> {
  if (claudeUse() || !web) return null;
  return (await web()).voice(area);
}

/** Signing in and out. Null on claude.ai and wherever there is no backend. */
export async function account(): Promise<Account | null> {
  if (claudeUse() || !web) return null;
  const backend = await web();
  await backend.ready;
  return backend.account;
}

/** Usage recording. Null on claude.ai, in tests and wherever there is no backend. */
export async function usage(): Promise<UsageApi | null> {
  if (claudeUse() || !web) return null;
  return (tracker ??= (await web()).usage);
}

let tracker: UsageApi | null = null;

/**
 * Record that something happened: a short kind and a few numbers and short ids. Does nothing on claude.ai, in tests
 * and in a saved copy. It never throws and never waits: a call from the game's frame costs a push onto a list.
 */
export function track(kind: string, data?: Record<string, unknown>): void {
  try {
    if (tracker) return tracker.track(kind, data);
    if (!web || claudeUse()) return;
    void usage().then((u) => u?.track(kind, data)).catch(() => {});
  } catch { /* recording never gets in the game's way */ }
}

/** The owner's dashboard. Null on claude.ai and wherever there is no backend. */
export async function admin(): Promise<AdminApi | null> {
  if (claudeUse() || !web) return null;
  return (await web()).admin;
}
