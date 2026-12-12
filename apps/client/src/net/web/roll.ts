import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { Roll, RollEntry } from '../platform';
import { lobbyGap } from './pacing';

/**
 * The website's roll call: who is out, on every water. One Supabase Realtime channel, `lobby`, for the whole site,
 * on the connection the page already has. It uses Realtime Presence and nothing else:
 *
 * - a boat that is sailing keeps a few fields there (her water, where she is, her course and speed, her names) and
 *   renews them every half minute, less often when many pages are here (`lobbyGap` in `pacing.ts`), and at once when
 *   she changes water;
 * - a page on the join screen keeps an empty entry, so that it is counted, and reads everyone else's;
 * - a page that closes or loses its connection is taken off by the server, and a boat whose game has stopped
 *   reporting (a hidden tab) takes herself off, so nobody is listed who is not there.
 *
 * Positions here are up to half a minute old and are only for saying who is out and roughly where. The shared
 * water itself (`room.ts`) is where boats are heard several times a second.
 *
 * What another page keeps here is that page's word: `readSighting` checks it.
 */

type Entry = Record<string, unknown>;

const HIDDEN_LEAVE = 30000;
/** A boat whose game has said nothing for this long is no longer sailing: her tab is hidden, or she has gone. */
const QUIET = 8000;
const MOST = 64;

const newId = (): string => {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
};

export class WebRoll implements Roll {
  readonly lasting = true;
  private readonly me = newId();
  private channel: RealtimeChannel | null = null;
  private joined = false;
  /** What this page's boat last said, and when. Null on the join screen. */
  private entry: Entry | null = null;
  private touched = 0;
  /** What is on the roll for this page now: 'boat', 'page' (the empty entry) or nothing yet. */
  private shown: 'boat' | 'page' | null = null;
  private sentAt = 0;
  private sentWater: unknown = undefined;
  private others = new Map<string, RollEntry & { raw: string }>();
  private pages = 1;
  private readonly handlers = new Set<() => void>();
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  /** For measuring: presence updates sent since the page opened. */
  readonly counts = { sent: 0 };

  constructor(private readonly client: SupabaseClient) {
    this.join();
    setInterval(() => this.tend(), 4000);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', () => this.leave());
    window.addEventListener('pageshow', () => { if (document.visibilityState !== 'hidden') this.join(); });
  }

  boats(): readonly RollEntry[] {
    return [...this.others.values()];
  }

  report(entry: Entry): void {
    this.entry = entry;
    this.touched = Date.now();
    this.tend();
  }

  onChange(handler: () => void): () => void {
    this.handlers.add(handler);
    return () => { this.handlers.delete(handler); };
  }

  private join(): void {
    if (this.channel) return;
    const ch = this.client.channel('lobby', { config: { presence: { key: this.me } } });
    this.channel = ch;
    ch.on('presence', { event: 'sync' }, () => this.read(ch));
    // This is called again every time the channel is rejoined after a lost connection.
    ch.subscribe((status) => {
      if (this.channel !== ch) return;
      this.joined = status === 'SUBSCRIBED';
      if (!this.joined) return;
      this.shown = null;
      this.tend();
    });
  }

  private leave(): void {
    const ch = this.channel;
    this.channel = null;
    this.joined = false;
    this.shown = null;
    if (ch) void this.client.removeChannel(ch).catch(() => {});
  }

  private readonly onVisibility = (): void => {
    if (this.hideTimer !== null) clearTimeout(this.hideTimer);
    this.hideTimer = null;
    if (document.visibilityState === 'hidden') this.hideTimer = setTimeout(() => this.leave(), HIDDEN_LEAVE);
    else this.join();
  };

  /** Keep this page's entry as it should be: the boat while she is sailing, renewed now and then; the empty one otherwise. */
  private tend(): void {
    const ch = this.channel;
    if (!ch || !this.joined) return;
    const now = Date.now();
    const sailing = this.entry !== null && now - this.touched < QUIET;
    if (!sailing) {
      if (this.shown !== 'page') this.show(ch, 'page', {});
      return;
    }
    const entry = this.entry!;
    // At once when she first appears or changes water; otherwise only when her turn has come round.
    if (this.shown === 'boat' && entry.cs === this.sentWater && now - this.sentAt < lobbyGap(this.pages)) return;
    this.sentWater = entry.cs;
    this.show(ch, 'boat', entry);
  }

  private show(ch: RealtimeChannel, as: 'boat' | 'page', entry: Entry): void {
    this.shown = as;
    this.sentAt = Date.now();
    this.counts.sent++;
    void ch.track(entry).catch(() => {});
  }

  /** Presence has changed: read everyone's entry again. */
  private read(ch: RealtimeChannel): void {
    if (this.channel !== ch) return;
    const state = ch.presenceState() as Record<string, Array<Record<string, unknown>>>;
    const keys = Object.keys(state);
    this.pages = Math.max(1, keys.length);
    const now = Date.now();
    const next = new Map<string, RollEntry & { raw: string }>();
    for (const key of keys) {
      if (key === this.me || key.length > 64 || next.size >= MOST) continue;
      const metas = state[key];
      const last = Array.isArray(metas) ? metas[metas.length - 1] : null;
      if (!last || typeof last !== 'object' || typeof last.x !== 'number') continue;
      const { presence_ref: _ref, ...presence } = last;
      let raw = '';
      try {
        raw = JSON.stringify(presence);
      } catch {
        continue;
      }
      if (raw.length > 2000) continue;
      const was = this.others.get(key);
      next.set(key, { peer: key, presence, updatedAt: was && was.raw === raw ? was.updatedAt : now, raw });
    }
    this.others = next;
    for (const handler of this.handlers) {
      try {
        handler();
      } catch { /* one listener's trouble is not the roll's */ }
    }
  }
}
