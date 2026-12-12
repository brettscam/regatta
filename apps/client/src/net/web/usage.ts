import releasesJson from '../../data/releases.json';
import { Batcher, ERRORS_MOST, errorData, optedOut, rows, type Queued } from '../../usage/rules';
import type { UsageApi } from '../platform';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

/**
 * The website's usage recording: events gathered by `usage/rules.ts` and put in the `events` table a few times a
 * minute, straight to the database's REST address so the last batch can go with `keepalive` as the tab closes.
 *
 * Who an event is from: a random id kept on this device (`regatta.device`), a random id for this page load, and the
 * signed-in person's id when there is one. No address, no name, nothing typed. A browser that sends Do Not Track,
 * or where the player has switched recording off (`regatta.notrack`), sends nothing at all.
 *
 * Nothing here may throw into the game or hold a frame up: every send is fire-and-forget, a batch that fails is
 * tried once more and then dropped, and offline a batch is dropped without being tried.
 */

const DEVICE = 'regatta.device';
const OFF = 'regatta.notrack';
const RETRY_AFTER = 5000;
/** The build: the newest release note's id. */
const VERSION = (releasesJson as { notes: Array<{ id: string }> }).notes[0]?.id ?? '';

const newId = (): string => {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  }
};

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export class WebUsage implements UsageApi {
  readonly session = newId();
  readonly version = VERSION;
  /** True when this device had been here before this page load. */
  readonly returning: boolean;
  private device: string;
  private off: boolean;
  private readonly batch = new Batcher();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private end: (() => Record<string, unknown>) | null = null;
  private endedAt = 0;
  private errors = 0;

  constructor(private readonly uid: () => string | null, private readonly token: () => string | null) {
    this.off = optedOut(navigator.doNotTrack, read(OFF));
    const kept = read(DEVICE);
    this.returning = !!kept;
    this.device = kept && /^[\w-]{8,40}$/.test(kept) ? kept : newId();
    if (!this.off && kept !== this.device) this.keepDevice();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.closing(); });
    window.addEventListener('pagehide', () => this.closing());
    window.addEventListener('error', (e) => this.error(e.message, e.filename, e.lineno));
    window.addEventListener('unhandledrejection', (e) => {
      const r = e.reason as { message?: unknown; stack?: unknown } | null;
      const where = typeof r?.stack === 'string' ? /([\w.-]+\.js):(\d+)/.exec(r.stack) : null;
      this.error(r?.message ?? r, where?.[1], where ? Number(where[2]) : undefined);
    });
  }

  private keepDevice(): void {
    try {
      localStorage.setItem(DEVICE, this.device);
    } catch { /* a private window: a new device every visit */ }
  }

  // ---- what the game sees ------------------------------------------------------------------------

  track(kind: string, data?: Record<string, unknown>): void {
    try {
      if (this.off) return;
      if (this.batch.add(kind, data, Date.now())) this.plan();
    } catch { /* recording never gets in the game's way */ }
  }

  onEnd(fn: () => Record<string, unknown>): void {
    this.end = fn;
  }

  get optedOut(): boolean {
    return this.off;
  }

  /** True when the browser itself asks not to be tracked: the game's own switch cannot turn recording on then. */
  get browserSaysNo(): boolean {
    return navigator.doNotTrack === '1';
  }

  setOptedOut(off: boolean): void {
    try {
      if (off) {
        localStorage.setItem(OFF, '1');
        localStorage.removeItem(DEVICE);
      } else localStorage.removeItem(OFF);
    } catch { /* it lasts for this visit */ }
    this.off = off || this.browserSaysNo;
    if (this.off) {
      // What was waiting is thrown away, and the device forgets who it was.
      this.batch.take(Date.now(), true);
      this.device = newId();
    } else this.keepDevice();
  }

  async rate(stars: number, comment: string): Promise<boolean> {
    const n = Math.round(stars);
    if (!(n >= 1 && n <= 5)) return false;
    const row = { device: this.off ? 'none' : this.device, session: this.session, uid: this.token() ? this.uid() : null, stars: n, comment: comment.trim().slice(0, 280), v: VERSION };
    this.track('rating', { stars: n });
    try {
      let r = await this.post('ratings', row, false, true);
      if (r === 401) r = await this.post('ratings', { ...row, uid: null }, false, false);
      return r === 0;
    } catch {
      return false;
    }
  }

  // ---- sending -----------------------------------------------------------------------------------

  private error(message: unknown, file: unknown, line: unknown): void {
    if (this.errors >= ERRORS_MOST) return;
    this.errors++;
    this.track('error', errorData(message, file, line));
  }

  /** The tab is hidden or closing: say how the visit stands, and send everything now. */
  private closing(): void {
    try {
      const now = Date.now();
      if (this.off || now - this.endedAt < 2000) return;
      this.endedAt = now;
      if (this.end) this.batch.add('end', this.end(), now);
      this.flush(true);
    } catch { /* closing anyway */ }
  }

  private plan(): void {
    if (this.timer !== null) return;
    const wait = this.batch.wait(Date.now());
    if (wait === null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush(false);
      this.plan();
    }, wait + 50);
  }

  private flush(closing: boolean): void {
    const now = Date.now();
    const batch = this.batch.take(now, closing);
    if (!batch.length) return;
    // Offline costs nothing: the batch is let go.
    if (navigator.onLine === false) return;
    void this.send(batch, closing, true);
  }

  private async send(batch: Queued[], closing: boolean, first: boolean): Promise<void> {
    let status: number;
    const signed = !!this.token();
    try {
      status = await this.post('events', rows(batch, { device: this.device, session: this.session, uid: signed ? this.uid() : null, v: VERSION }, Date.now()), closing, signed);
    } catch {
      status = -1;
    }
    if (status === 0 || !first || closing) return;
    // Once more, and then it is dropped. A sign-in that has run out goes again without one.
    const anon = status === 401;
    setTimeout(() => {
      if (navigator.onLine === false) return;
      if (anon) void this.post('events', rows(batch, { device: this.device, session: this.session, uid: null, v: VERSION }, Date.now()), false, false).catch(() => {});
      else void this.send(batch, false, false);
    }, RETRY_AFTER);
  }

  /** @returns 0 when it was taken, else the status it was refused with */
  private async post(table: string, body: unknown, keepalive: boolean, signed: boolean): Promise<number> {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
      method: 'POST',
      keepalive,
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${(signed && this.token()) || SUPABASE_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(body),
    });
    return r.ok ? 0 : r.status;
  }
}
