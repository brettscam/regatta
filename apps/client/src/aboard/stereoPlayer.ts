import type { TapeEvents, TapePlayer, TapeState } from './stereoDeck';

/**
 * The real player behind the stereo: YouTube's own IFrame Player, which is the only way the game plays these
 * recordings. Nothing is copied or kept; the video plays in YouTube's frame, on the stereo's screen, in full view.
 *
 * This module is only in the website's build (`stereo.ts` imports it behind `VITE_BACKEND`), and it is only fetched,
 * and the player's script only asked for, when the stereo is first switched on.
 */

const API = 'https://www.youtube.com/iframe_api';
/** The privacy-enhanced host: no cookies are set until the video plays. */
const HOST = 'https://www.youtube-nocookie.com';
/** Seconds to wait for the script, and then for the player, before calling it unreachable. */
const PATIENCE = 15;

interface YTPlayer {
  loadVideoById(id: string): void;
  playVideo(): void;
  stopVideo(): void;
  setVolume(v: number): void;
  unMute(): void;
  destroy(): void;
}
interface YTApi {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
}
type YTWindow = Window & { YT?: Partial<YTApi>; onYouTubeIframeAPIReady?: () => void };

const STATES: Record<number, TapeState> = { [-1]: 'unstarted', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'buffering', 5: 'cued' };

let api: Promise<YTApi> | null = null;

/** Fetch the player's script, once. A failure is forgotten, so the next press of the on key tries again. */
function loadApi(): Promise<YTApi> {
  api ??= new Promise<YTApi>((resolve, reject) => {
    const w = window as YTWindow;
    if (w.YT?.Player) {
      resolve(w.YT as YTApi);
      return;
    }
    if (navigator.onLine === false) {
      reject(new Error('offline'));
      return;
    }
    const script = document.createElement('script');
    const timer = setTimeout(() => fail('timeout'), PATIENCE * 1000);
    const fail = (why: string): void => {
      clearTimeout(timer);
      script.remove();
      reject(new Error(why));
    };
    const before = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      before?.();
      clearTimeout(timer);
      if (w.YT?.Player) resolve(w.YT as YTApi);
      else reject(new Error('no player'));
    };
    script.src = API;
    script.async = true;
    script.onerror = () => fail('blocked');
    document.head.appendChild(script);
  }).catch((e: unknown) => {
    api = null;
    throw e;
  });
  return api;
}

/**
 * A player on the stereo's screen with this tape in it, asked to play as soon as it is ready.
 * @param screen the element the frame goes into. It must be on the page, showing, and at least 200 px each way.
 */
export async function makePlayer(screen: HTMLElement, id: string, events: TapeEvents): Promise<TapePlayer> {
  const YT = await loadApi();
  // The player replaces the element it is given with its frame, so it gets one of its own.
  const slot = document.createElement('div');
  screen.replaceChildren(slot);
  return new Promise<TapePlayer>((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        yt.destroy();
      } catch { /* it never arrived */ }
      reject(new Error('timeout'));
    }, PATIENCE * 1000);
    const yt: YTPlayer = new YT.Player(slot, {
      width: '100%',
      height: '100%',
      videoId: id,
      host: HOST,
      playerVars: { autoplay: 1, playsinline: 1, controls: 1, rel: 0, fs: 0, disablekb: 1, origin: location.origin },
      events: {
        onReady: () => {
          clearTimeout(timer);
          const frame = screen.querySelector('iframe');
          frame?.setAttribute('title', 'The stereo: a YouTube video');
          yt.unMute();
          yt.playVideo();
          resolve({
            load: (next) => yt.loadVideoById(next),
            play: () => yt.playVideo(),
            stop: () => yt.stopVideo(),
            volume: (v) => yt.setVolume(v),
            destroy: () => {
              try {
                yt.destroy();
              } catch { /* already gone */ }
              screen.replaceChildren();
            },
          });
        },
        onStateChange: (e: { data: number }) => {
          const s = STATES[e.data];
          if (s) events.state(s);
        },
        onError: (e: { data: number }) => events.error(e.data),
      },
    });
  });
}
