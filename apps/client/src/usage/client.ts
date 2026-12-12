import { track, usage } from '../net/platform';
import { graphics } from '../scene/quality';
import { deviceClass, lastState, referrerHost, utm, type DeviceClass, type LastLook, type Moment, type Where } from './rules';

/**
 * The game's side of usage recording: where the player is in the page, the `visit` event, and what to say when the
 * tab closes. Everything goes through `track` in `net/platform.ts`, which does nothing on claude.ai and in a saved
 * copy. This build flag makes the same true here, so the artifact build carries none of it.
 */
const ON = import.meta.env.VITE_BACKEND === 'supabase';

/** What the sail says of itself when asked: see `aboard/usage.ts`. */
export type SailLook = Omit<LastLook, 'where' | 'device' | 'page'>;

let where: Where = 'boot';
let device: DeviceClass = 'desktop';
let sail: (() => SailLook) | null = null;
const opened = typeof performance === 'undefined' ? 0 : performance.now();

const ashoreOrAfloat: SailLook = { aboard: 0, metres: 0, keys: 0, aground: false, capsized: false, inIrons: false, racing: false, held: false, tender: false, diving: false, ashore: false, holed: false };

/** The page has opened. `gl` is false when the 3D view could not be made. */
export function visit(gl: boolean): void {
  if (!ON) return;
  try {
    device = deviceClass(navigator.userAgent, screen.width, screen.height, navigator.maxTouchPoints > 0);
    void usage().then((u) => {
      if (!u) return;
      u.track('visit', {
        ref: referrerHost(document.referrer, location.hostname), ...utm(location.search),
        dev: device, w: window.innerWidth, h: window.innerHeight, lang: (navigator.language || '').slice(0, 12), ret: u.returning, gl,
      });
      u.onEnd(() => {
        const s = sail?.() ?? ashoreOrAfloat;
        const page = Math.round((performance.now() - opened) / 1000);
        return { page, sail: Math.round(s.aboard), m: Math.round(s.metres), last: lastState({ ...s, where, device, page }) };
      });
    }).catch(() => {});
    // The picture stepped down by itself because frames ran long.
    graphics.watch((q) => { if (q === 'low' && graphics.choice === 'auto') moment('gfx-drop'); });
  } catch { /* recording never gets in the game's way */ }
}

/** The home screen or the way in has been shown. */
export function shown(screen: 'home' | 'join'): void {
  if (!ON) return;
  where = screen;
  track(screen);
}

/** She has cast off: what was chosen, and that a sail began. */
export function castOff(c: { water: string; boat: string; time: string; weather?: string; spot: string; tutorial: boolean }, resumed: boolean): void {
  if (!ON) return;
  where = 'sail';
  if (!resumed) track('choice', { w: c.water, b: c.boat, t: c.time, wx: c.weather ?? 'normal', spot: c.spot, les: c.tutorial });
  track('sail', { w: c.water, b: c.boat, res: resumed });
}

/** The sail under way, for the closing account. */
export function aboard(look: (() => SailLook) | null): void {
  sail = look;
}

/** Something worth a row of its own. */
export function moment(id: Moment, data?: Record<string, unknown>): void {
  if (!ON) return;
  track('moment', { id, ...data });
}

export function deviceNow(): DeviceClass {
  return device;
}
