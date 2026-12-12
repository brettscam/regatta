import { readSighting, tallyKey, type Sighting } from '../company/sighting';
import { platform, roll as askRoll, room as askRoom, type Roll, type Room } from './platform';

/**
 * Who is out, for the pages before a sail starts: the home screen, the way in, and the moment of casting off.
 *
 * It reads two things through the platform seam. The roll call says who is out on every water. The room of the
 * water being looked at says exactly where its boats are, several times a second, which is what a start beside
 * them needs. On claude.ai both are the page's one room. On the website the roll call is its own small channel and
 * only one water's room is open at a time, so `watch` says which.
 *
 * Only real players are ever listed: pace boats, the boats that live on a water and the ferries are not in any room.
 */

/** Where a boat on the roll is not vouched for by the server, she is dropped after this long without a change, seconds. */
const STALE = 20;

export class Lookout {
  private roll: Roll | null = null;
  private room: Room | null = null;
  private roomWater = '';
  private unroll: () => void = () => {};
  private unroom: () => void = () => {};
  private readonly handlers = new Set<() => void>();
  private key = '';
  private resting = false;
  private readonly timer: ReturnType<typeof setInterval>;
  /** True once the roll has had a moment to be heard: before that, "nobody is out" is not known. */
  heard = false;

  constructor(private readonly waters: readonly string[]) {
    void askRoll().then((roll) => {
      if (!roll || this.resting) return;
      this.roll = roll;
      this.unroll = roll.onChange(() => this.changed());
      // Give the boats already out a moment to be heard before saying nobody is.
      setTimeout(() => { this.heard = true; this.changed(true); }, 2500);
    }).catch(() => {});
    // Boats drop off by going quiet, which no event announces.
    this.timer = setInterval(() => this.changed(), 5000);
  }

  /** Look closely at one water: on the website, open its room so its boats are heard as they move. */
  watch(water: string): void {
    if (this.resting || platform() !== 'web' || water === this.roomWater) return;
    this.roomWater = water;
    this.unroom();
    this.unroom = () => {};
    this.room = null;
    void askRoom(water).then((room) => {
      if (!room || this.resting || this.roomWater !== water) return;
      this.room = room;
      this.unroom = room.onPeers(() => {}, () => {});
    }).catch(() => {});
  }

  /** Every real player's boat out now, on one water or on all of them. */
  sightings(water?: string): Sighting[] {
    const now = Date.now();
    const out: Sighting[] = [];
    // The water being watched, from its own room where that has heard anyone: fresher than the roll.
    const close: Sighting[] = [];
    if (this.room) {
      for (const p of this.room.peers()) {
        if (p.sameTab || p.kind !== 'viewer') continue;
        const s = readSighting(p.peer, p.presence, (now - p.updatedAt) / 1000, this.waters);
        if (s && s.water === this.roomWater) close.push(s);
      }
    }
    for (const e of this.roll?.boats() ?? []) {
      const s = readSighting(e.peer, e.presence, (now - e.updatedAt) / 1000, this.waters);
      if (!s || (!this.roll!.lasting && s.age > STALE)) continue;
      if (close.length && s.water === this.roomWater) continue;
      out.push(s);
    }
    out.push(...close);
    return water ? out.filter((s) => s.water === water) : out;
  }

  /** Called when who is out changes: a count or a name, not a position. */
  onChange(handler: () => void): () => void {
    this.handlers.add(handler);
    return () => { this.handlers.delete(handler); };
  }

  private changed(force = false): void {
    const key = tallyKey(this.sightings(), this.waters);
    if (key === this.key && !force) return;
    this.key = key;
    for (const handler of [...this.handlers]) handler();
  }

  /** The sail has started: stop listening. The fleet takes over the room. */
  rest(): void {
    this.resting = true;
    this.unroll();
    this.unroom();
    clearInterval(this.timer);
    this.handlers.clear();
  }
}
