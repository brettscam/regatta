import type { Account, AdminApi, Db, Roll, Room, UsageApi, UserApi, Voice } from '../platform';
import { makeClient } from './client';
import { WebDb } from './db';
import { makeIdentity } from './identity';
import { WebRoll } from './roll';
import { WebRoom } from './room';
import { WebUsage } from './usage';
import { VoiceMesh } from './voice';

/**
 * The website's backend, on Supabase: `room` on Realtime, `db` on Postgres tables, `user` and `account` on Auth.
 * Only `platform.ts` imports this, and only in builds that carry a backend.
 */
export interface Backend {
  room(area: string): Room;
  /** Who is out on every water: one small channel for the whole site. */
  roll(): Roll;
  /** The voice radio of one sailing area. It does nothing until it is opened. */
  voice(area: string): Voice;
  db: Db;
  user: UserApi;
  account: Account;
  /** Usage recording: see `usage.ts`. */
  usage: UsageApi;
  /** The owner's dashboard: asks the database's admin-only functions. */
  admin: AdminApi;
  /** Settles once it is known whether this person is signed in. */
  ready: Promise<void>;
}

let made: Backend | null = null;

export function backend(): Backend {
  return (made ??= make());
}

function make(): Backend {
  // A sign-in link brings its result back in the address. Note it before the client reads it and tidies it away.
  const arrivedWith = location.hash;
  const client = makeClient();
  const identity = makeIdentity(client, arrivedWith);

  // One water at a time: asking for another area leaves the one before.
  let water: WebRoom | null = null;
  const room = (area: string): WebRoom => {
    if (water && water.area !== area) {
      water.close();
      water = null;
    }
    return (water ??= new WebRoom(client, area, identity.uid));
  };

  // One radio at a time as well. It goes by the same id as this page's boat, so that a voice can be given her name.
  let radio: { area: string; mesh: VoiceMesh } | null = null;
  const voice = (area: string): Voice => {
    if (radio && radio.area !== area) {
      radio.mesh.close();
      radio = null;
    }
    return (radio ??= { area, mesh: new VoiceMesh(client, area, room(area).me) }).mesh;
  };

  const usage = new WebUsage(identity.uid, identity.token);
  // Vercel's page-view count, on the deployed site only, and not for a browser that has asked not to be counted.
  if (import.meta.env.PROD && !usage.optedOut && !/^(localhost|127\.|\[::1\])/.test(location.hostname)) {
    void import('@vercel/analytics').then((m) => m.inject()).catch(() => {});
  }

  const admin: AdminApi = {
    is: async () => {
      await identity.ready;
      if (!identity.uid()) return false;
      const { data, error } = await client.rpc('is_admin');
      return !error && data === true;
    },
    ask: async (fn, args) => {
      const { data, error } = await client.rpc(fn, args ?? {});
      if (error) throw { code: error.code ?? 'unavailable', message: error.message };
      return data as unknown;
    },
  };

  // The roll call is made when first asked for and kept: it is the same one before and after casting off.
  let rollCall: WebRoll | null = null;
  const roll = (): WebRoll => (rollCall ??= new WebRoll(client));

  return { room, roll, voice, db: new WebDb(client), user: identity.user, account: identity.account, usage, admin, ready: identity.ready };
}
