import { myAvatar } from '../boat/avatar';
import type { YardBoat } from '../boat/yard';
import { HUMAN } from '../company/human';
import { listNames, tally, type WaterTally } from '../company/sighting';
import type { Lookout } from '../net/lookout';
import { alone } from '../net/platform';
import { eventWater, inText, nextEvent, whenText } from '../race/events';
import type { CourseAbout } from '../world/loadCourse';
import { figurePreview } from './figurePreview';
import type { Choice, StartSpot } from './join';
import { PROFILE_CHANGED, adoptAvatar, savedSkipper } from './profile';

/**
 * The front page: the name, who you are, one button to go sailing, a line on who is out and any race fixed,
 * and small links to the board. It sits over the live water with the player's own boat sailing behind it.
 *
 * A second way to play goes in `modes`: each is drawn as a button under the main one, and picking it closes the
 * home screen and calls its `open`. Nothing else here knows what a mode is.
 */

/** Another way to play, offered beside going sailing. */
export interface HomeMode {
  id: string;
  /** On the button. */
  title: string;
  /** One line under the title. */
  say: string;
  /** Called once the home screen has closed. */
  open(): void;
}

export interface HomeOptions {
  /** The last choices, made whole, for the boat behind the page and for casting off straight away. */
  choice: Choice;
  /** True for someone who has cast off on this device before: the main button then takes them straight out. */
  returning: boolean;
  boats: Record<string, YardBoat>;
  waters: CourseAbout[];
  spots: StartSpot[];
  /** Put this choice on the water behind the page. */
  show(choice: Choice): void;
  /** Go through the way in: where, lesson, boat. */
  onSail(): void;
  /** Cast off now with these choices. */
  onCastOff(choice: Choice): void;
  /** Open a tab of the board. */
  onBoard(tab: 'roadmap' | 'news' | 'keys' | 'profile'): void;
  /** Who is out, on every water. */
  lookout: Lookout;
  /** True when the water and the start are already decided, by a link or by a race fixed for tonight: no other water is suggested then, and no start beside the fleet. */
  fixed: boolean;
  /** Cast off on another water, beside the boats out there. */
  onJoinFleet(water: string): void;
  /** Other ways to play. None today. */
  modes?: HomeMode[];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Show the home screen. Returns the way to close it without choosing anything. */
export function openHome(opts: HomeOptions): () => void {
  const el = document.createElement('section');
  el.id = 'home';
  el.className = 'home';
  el.setAttribute('aria-label', 'Regatta');
  document.body.appendChild(el);
  document.body.classList.add('at-home');

  let closed = false;
  const ids = opts.waters.map((w) => w.id);
  const waterName = (id: string): string => opts.waters.find((w) => w.id === id)?.name ?? 'the water';
  /** The other players out, water by water, busiest first. */
  const out = (): WaterTally[] => tally(opts.lookout.sightings(), ids);
  const who = (t: WaterTally): string => listNames(t.names, 3, t.boats);
  const boatsLine = (): string => {
    if (!opts.lookout.heard) return '';
    const here = out();
    if (!here.length) return alone() ? '' : `Nobody else is out on ${esc(waterName(opts.choice.water))} just now.`;
    return `${here.map((t) => `<b class="human" style="color:${HUMAN.colour}">${HUMAN.icon} ${t.boats} ${t.boats === 1 ? 'boat' : 'boats'}</b> out on ${esc(waterName(t.water))}${who(t) ? `: ${esc(who(t))}` : ''}`).join('. ')}.`;
  };
  const raceLine = (): string => {
    const event = alone() ? null : nextEvent(null);
    return event ? `<b>${esc(event.name)}</b> on ${esc(waterName(eventWater(event)))}: the gun goes at ${esc(whenText(event))}, ${esc(inText(event))}.` : '';
  };

  const render = (): void => {
    const c = opts.choice;
    const skipper = savedSkipper();
    const spec = opts.boats[c.boat];
    const spot = opts.spots.find((s) => s.id === c.spot);
    const portrait = figurePreview()?.portrait(myAvatar()) ?? '';
    const now = [boatsLine(), raceLine()].filter(Boolean).join(' ');
    // With other players out the main button takes her to them: beside them on her own water, or on the busiest
    // water if hers is empty. Her usual start is one link away. A race fixed for tonight, or a link, decides instead.
    const all = opts.fixed ? [] : out();
    const here = all.find((t) => t.water === c.water);
    const away = here ? undefined : all[0];
    const usual = `${esc(c.name)} from ${esc(spot?.name ?? 'the start')}, ${esc(waterName(c.water))}`;
    const other = '<button type="button" class="link" data-act="sail">Somewhere else, or another boat</button>';
    const go = !opts.returning
      ? `<button type="button" class="primary" data-act="sail">Go sailing</button>
        <p>Choose your water and your boat. A first lesson is there if you want one.${all.length ? ` ${esc(who(all[0]) || 'Someone')} ${all[0].boats === 1 ? 'is' : 'are'} out on ${esc(waterName(all[0].water))} now: you can start beside ${all[0].boats === 1 ? 'her' : 'them'}.` : ''}</p>`
      : here
        ? `<button type="button" class="primary fleet" data-act="fleet">${HUMAN.icon} Join the fleet</button>
        <p>${esc(c.name)} starts beside ${esc(who(here) || (here.boats === 1 ? 'the boat that is out' : 'the boats that are out'))} on ${esc(waterName(c.water))}. <button type="button" class="link" data-act="castoff">Start from ${esc(spot?.name ?? 'the usual place')} instead</button> · ${other}</p>`
        : away
          ? `<button type="button" class="primary fleet" data-act="fleet-away" data-water="${esc(away.water)}">${HUMAN.icon} Join the fleet on ${esc(waterName(away.water))}</button>
        <p>${esc(who(away) || (away.boats === 1 ? 'One boat' : `${away.boats} boats`))} ${away.boats === 1 ? 'is' : 'are'} out there now, and ${esc(c.name)} starts beside ${away.boats === 1 ? 'her' : 'them'}. <button type="button" class="link" data-act="castoff">Cast off alone: ${usual}</button> · ${other}</p>`
          : `<button type="button" class="primary" data-act="castoff">Cast off</button>
        <p>${usual}. ${other}</p>`;
    const modes = (opts.modes ?? []).map((m) => `<button type="button" class="home-mode" data-mode="${esc(m.id)}"><b>${esc(m.title)}</b><span>${esc(m.say)}</span></button>`).join('');
    el.innerHTML = `
      <header><h1>Regatta</h1><p>Sail a real day on real water. The wind and the tide are as they were, and anyone else out is out there with you.</p></header>
      <button type="button" class="home-me" data-act="profile" title="Your name and your figure">
        ${portrait ? `<img src="${portrait}" alt="" width="72" height="72">` : ''}
        <span><b>${esc(skipper || 'Skipper')}</b><span>${esc(c.name)} · ${esc(spec?.name ?? '')}</span><i>${skipper ? 'Change your figure' : 'Choose a name and build your figure'}</i></span>
      </button>
      <div class="home-go">
        ${go}
        ${modes}
      </div>
      ${now ? `<p class="home-now">${now}</p>` : ''}
      <nav class="home-links" aria-label="More"><button type="button" data-board="roadmap">Roadmap</button><button type="button" data-board="news">What's new</button><button type="button" data-board="keys">Keys</button></nav>`;
  };

  const close = (): void => {
    if (closed) return;
    closed = true;
    unwatch();
    clearInterval(tick);
    window.removeEventListener(PROFILE_CHANGED, render);
    window.removeEventListener('keydown', onKey);
    document.body.classList.remove('at-home');
    el.remove();
  };

  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.board) opts.onBoard(d.board as 'roadmap' | 'news' | 'keys');
    else if (d.act === 'profile') opts.onBoard('profile');
    else if (d.act === 'sail') {
      close();
      opts.onSail();
    } else if (d.act === 'castoff' || d.act === 'fleet') {
      close();
      opts.onCastOff({ ...opts.choice, fleet: d.act === 'fleet', skipper: savedSkipper() || opts.choice.skipper });
    } else if (d.act === 'fleet-away' && d.water) {
      close();
      opts.onJoinFleet(d.water);
    } else if (d.mode) {
      const mode = opts.modes?.find((m) => m.id === d.mode);
      if (!mode) return;
      close();
      mode.open();
    }
  });
  // Enter is the main button, unless something else has the keys.
  const onKey = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement;
    if (e.key !== 'Enter' || /^(INPUT|TEXTAREA|BUTTON)$/.test(t.tagName) || !document.getElementById('board')?.hidden) return;
    el.querySelector<HTMLButtonElement>('.home-go .primary')?.click();
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener(PROFILE_CHANGED, render);
  // The countdown to a race moves on.
  const tick = setInterval(render, 30000);

  // Who is out, on every water: the roll call through the lookout. On the website the room of the water showing
  // is opened as well, so that a start beside its boats knows exactly where they are.
  opts.lookout.watch(opts.choice.water);
  const unwatch = opts.lookout.onChange(render);

  opts.show(opts.choice);
  render();
  // Signed in on a new device: the figure made elsewhere comes too, and the card is drawn again when it does.
  void adoptAvatar();
  return close;
}
