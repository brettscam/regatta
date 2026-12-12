/**
 * The game's icons: one family of small line drawings, each on a 24 by 24 grid, drawn with one round-ended stroke in
 * the colour of the text around it. Nothing is filled, so they sit on the dark glass panels the way the words do.
 * They are labels beside a key cap and a word, never something to press: sailing is done on the boat's own parts or
 * with the keys.
 *
 * The sailing ones show what happens, not a thing: `mainIn` is the boat from above with her boom hauled to the
 * middle and an arrow pointing in; `tack` is her track swinging through the wind's arrow.
 * Parts drawn faint (`class="f"`) are the setting: the hull under a sail, the sail that is not the one meant.
 *
 * A new icon is a new line here. Which key gets which icon is `data/keyIcons.ts`.
 */

/** The boat from above, bow up: the setting for the four sheet icons. */
const HULL = '<path class="f" d="M12 2.5c2.5 3.2 3.5 7.4 3.3 12l-.9 6.5H9.6l-.9-6.5C8.5 9.9 9.5 5.7 12 2.5z"/>';
/** The boat from the side, bow to the left, with her mast. */
const SIDE = '<path d="M3 18.5h18l-2.2 3H5.5zM11 3v15.5"/>';
const WAVES = '<path d="M2 21c2-1.2 4-1.2 6 0s4 1.2 6 0 4-1.2 6 0l2 .6"/>';
const EYE = '<path d="M2.5 12c2.6-4.2 5.8-6.3 9.5-6.3s6.9 2.1 9.5 6.3c-2.6 4.2-5.8 6.3-9.5 6.3S5.1 16.2 2.5 12z"/>';

export const ICONS = {
  // ---- steering and sails -----------------------------------------------------------------------------
  /** The wheel, and both ways it turns. */
  steer: '<circle cx="12" cy="9" r="4.8"/><path d="M12 1.8v2.4M12 9v4.8M12 9 7.8 6.6M12 9l4.2-2.4M4.8 9H7.2M16.8 9h2.4M7.5 20.5h9M9.7 18.3l-2.2 2.2 2.2 2.2M14.3 18.3l2.2 2.2-2.2 2.2"/>',
  /** The wheel alone. */
  wheel: '<circle cx="12" cy="12" r="6.2"/><circle cx="12" cy="12" r="1.3"/><path d="M12 2.5v3.3M12 18.2v3.3M2.5 12h3.3M18.2 12h3.3M5.3 5.3l2.3 2.3M16.4 16.4l2.3 2.3M18.7 5.3l-2.3 2.3M7.6 16.4l-2.3 2.3"/>',
  /** Mainsail hauled in: the boom on the centreline, the arrow pointing in. */
  mainIn: `${HULL}<circle cx="12" cy="9" r=".8"/><path d="M12 9l.7 9.5M22 14h-5.3M19 11.7 16.7 14l2.3 2.3"/>`,
  /** Mainsail eased: the boom swung out over the side, the arrow pointing out. */
  mainOut: `${HULL}<circle cx="12" cy="9" r=".8"/><path d="M12 9l6 8.5M17.2 7.5h4.8M19.7 5.2 22 7.5l-2.3 2.3"/>`,
  /** Jib hauled in. */
  jibIn: `${HULL}<path d="M12 3c.9 2.7 1.2 5.6 1 8.7M22 8.5h-5.3M19 6.2l-2.3 2.3 2.3 2.3"/>`,
  /** Jib eased. */
  jibOut: `${HULL}<path d="M12 3c2.2 2.4 4.3 5.1 6.3 8.4M16.8 16h5.2M19.7 13.7 22 16l-2.3 2.3"/>`,
  /** The mainsail: the big one behind the mast. */
  mainsail: `${SIDE}<path d="M12.7 4.5c3.3 3.6 5.3 7.9 5.9 12.3h-5.9z"/><path class="f" d="M9.3 6.5c-2.2 3-3.6 6.4-4.1 10.3h4.1z"/>`,
  /** The jib: the one in front of the mast. */
  jib: `${SIDE}<path class="f" d="M12.7 4.5c3.3 3.6 5.3 7.9 5.9 12.3h-5.9z"/><path d="M9.3 6.5c-2.2 3-3.6 6.4-4.1 10.3h4.1z"/>`,
  /** Tacking: the wind blows down the page and her track swings up through it onto the other side. */
  tack: '<path d="M12 2v6.6M9.4 6l2.6 2.6L14.6 6M4.5 21.5c.4-5.6 3.3-8.8 7.5-8.8s7.1 3.2 7.5 8.8M17 18.9l2.5 2.6 2.4-2.8"/>',
  /** Reefing: the bottom of the mainsail tied down, less sail left up. */
  reef: '<path d="M6 2.5v19M6 3.5c3.4 2.6 6.2 5.7 8.3 9.3H6M6 17.3h11.5M20 4.5v6.8M17.6 9l2.4 2.4L22.4 9"/><path class="f" d="M14.3 12.8c.9 1.4 1.6 2.9 2.2 4.5M8.5 15v.1M11.5 15v.1M14.5 15v.1"/>',
  /** The spinnaker: the balloon of a sail out ahead of her. */
  spinnaker: `${SIDE}<path d="M11 3.5C5.6 4.6 2.6 9 3.6 15.6c2.5-1.4 5-2.1 7.4-2.2"/><path class="f" d="M12.7 4.5c3.3 3.6 5.3 7.9 5.9 12.3h-5.9z"/>`,
  /** The autopilot: the wheel turning by itself. */
  pilot: '<circle cx="12" cy="12" r="3.5"/><path d="M12 6.3v2.2M12 15.5v2.2M6.3 12h2.2M15.5 12h2.2M4 9.6a8.4 8.4 0 0 1 14.8-2.5M19.3 3.3v4h-4M20 14.4a8.4 8.4 0 0 1-14.8 2.5M4.7 20.7v-4h4"/>',
  /** What the pilot follows: a compass. */
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.6 8.4l-1.9 5.3-5.3 1.9 1.9-5.3zM12 3v1.6M12 19.4V21M3 12h1.6M19.4 12H21"/>',

  // ---- under power ------------------------------------------------------------------------------------
  /** The engine: a propeller. */
  engine: '<circle cx="12" cy="12" r="2"/><path d="M12 10c-2-3-1.5-6 1-7 2 2 1.5 5-1 7zM13.7 13c3.6-.2 5.9 1.7 5.5 4.4-2.7.7-5-1.2-5.5-4.4zM10.3 13c-1.6 3.2-4.4 4.3-6.5 2.6.7-2.7 3.5-3.7 6.5-2.6z"/>',
  /** Throttle forward. */
  throttleUp: '<path d="M4 20.5h11M9.5 20.5 12.6 9M20 16V6.5M17.4 9.1 20 6.5l2.6 2.6"/><circle cx="13.1" cy="7" r="2"/>',
  /** Throttle back. */
  throttleDown: '<path d="M4 20.5h11M9.5 20.5 6.4 9M20 6.5V16M17.4 13.4 20 16l2.6-2.6"/><circle cx="5.9" cy="7" r="2"/>',
  /** The throttle lever on its quadrant. */
  throttle: '<path d="M3.5 20.5h17M12 20.5V8.5"/><circle cx="12" cy="6.5" r="2"/><path class="f" d="M4.5 15a7.5 7.5 0 0 1 3.2-6.1M16.3 8.9a7.5 7.5 0 0 1 3.2 6.1"/>',

  // ---- stopping, the tender, going ashore -------------------------------------------------------------
  anchor: '<circle cx="12" cy="4.8" r="2"/><path d="M12 6.8V21M8 10.5h8M4 14c.5 4 3.5 7 8 7s7.5-3 8-7M4 14l-1.6 2.2M4 14l2.4 1.2M20 14l1.6 2.2M20 14l-2.4 1.2"/>',
  /** Sleeping the night away. */
  moon: '<path d="M19.5 14.5A8.2 8.2 0 0 1 9.5 4.5a8.2 8.2 0 1 0 10 10zM17 3.5v3.4M15.3 5.2h3.4"/>',
  /** The tender: a kayak and her paddle. */
  tender: `<path d="M2.5 12.5h15.5l-2.2 5.5H5.5zM18 12.5l2.5-1M19.8 10.3v6.2M19.8 16.5l1.5 1.8M7.5 12.5l4-4"/>${WAVES}`,
  /** Going ashore: over the water and onto the beach. */
  ashore: `<path d="M5 18c3.2-3.8 10.8-3.8 14 0M12.5 15V7.5M12.5 7.5c-1.6-2-3.6-2.3-5.5-.8M12.5 7.5c1.6-2 3.6-2.3 5.5-.8M12.5 7.5c-.4-1.7-1.4-2.9-3-3.5M12.5 7.5c.4-1.7 1.4-2.9 3-3.5"/>${WAVES}`,
  /** On foot. */
  walk: '<circle cx="13" cy="4.3" r="1.9"/><path d="M12.5 8.5l-1.3 5.5 3.3 3 .9 4.5M11.2 14l-1.7 3.7-3 2.3M12.5 8.5 9 10.5l-1 3.3M12.8 9l2.7 2.7 3 .6"/>',
  /** Somewhere to sit. */
  seat: '<path d="M7 3.5V21M7 13h10v8M7 8h3"/>',
  /** A drink at the bar. */
  glass: '<path d="M5.5 4h13l-1.3 7.5a5.3 5.3 0 0 1-10.4 0zM12 16v5M8.5 21h7M6.2 8h11.6"/>',
  /** A wave of the arm. */
  wave: '<circle cx="11" cy="6.5" r="2.2"/><path d="M11 9v7M11 11.5l5.5-5.3M11 12l-4 2.8M11 16l-3 5.5M11 16l3 5.5M19 3.5l1.5-1.3M20 7.2h2"/>',
  /** Here I am: a pin on the chart. */
  pin: '<path d="M12 21.5c-4.2-4.8-6.3-8.3-6.3-11.2a6.3 6.3 0 0 1 12.6 0c0 2.9-2.1 6.4-6.3 11.2z"/><circle cx="12" cy="10.3" r="2.3"/>',
  /** A crab pot on its buoy line. */
  pot: '<circle cx="12" cy="4.3" r="1.9"/><path d="M12 6.2V10M4 10h16v10H4zM4 15h16M9.3 10v10M14.7 10v10"/>',
  /** A line and a hook. */
  hook: '<circle cx="14" cy="3.8" r="1.3"/><path d="M14 5.1v9.4a4.5 4.5 0 0 1-9 0v-3.5M5 11l-2 2.6M5 11l2.3 2.3"/>',
  fish: '<path d="M3.5 12c3-4 7-5.5 11-4.5 2.5.6 4.5 2.3 6 4.5-1.5 2.2-3.5 3.9-6 4.5-4 1-8-.5-11-4.5zM3.5 12l-1.2-3.2M3.5 12l-1.2 3.2M16.2 11h.1"/>',
  /** Diving: a mask and a snorkel. */
  dive: '<path d="M2.5 9.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v3a3 3 0 0 1-3 3h-1.3L10 12.7 6.8 15.5H5.5a3 3 0 0 1-3-3zM21 3v12.5a3.5 3.5 0 0 1-3.5 3.5H13"/>',
  /** The speargun's shaft. */
  spear: '<path d="M3.5 20.5 20 4M20 4h-5M20 4v5M13.5 10.5l-2.2-2.2M6 18l2.8 2.8"/>',
  /** Taking something by hand. */
  hand: '<path d="M8 12.5V6.3a1.5 1.5 0 0 1 3 0V11M11 10.5V4.8a1.5 1.5 0 0 1 3 0v5.7M14 10.5V6.3a1.5 1.5 0 0 1 3 0V14c0 4.2-2.3 7.2-5.7 7.2-2.6 0-4.1-1.2-5.3-3.5l-1.8-3.5a1.4 1.4 0 0 1 2.4-1.4L8 14.8"/>',
  /** Locked on. */
  target: '<circle cx="12" cy="12" r="6.3"/><path d="M12 2.5v4.3M12 17.2v4.3M2.5 12h4.3M17.2 12h4.3M12 11.9v.2"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8.3 3v4M15.7 3v4M8 14.2h.1M12 14.2h.1M16 14.2h.1"/>',
  /** Aground and being pulled off. */
  tow: '<path d="M2.5 15h8.5l-1.6 4.5H4.2zM6.5 15V6.5l3.4 6H6.5M15.5 17h6M18.8 14.3l2.7 2.7-2.7 2.7"/><path class="f" d="M11.8 17h1.7"/>',

  // ---- other boats, the chart, the radio --------------------------------------------------------------
  /** A race: the flag. */
  race: '<path d="M5 21.5V3M5 4h14l-3.2 4.5L19 13H5"/>',
  /** The course guide: arrowheads on the water up to the mark. */
  guide: '<circle cx="12" cy="4.8" r="2.3"/><path d="M8.3 13.2 12 10l3.7 3.2M8.3 17.6l3.7-3.2 3.7 3.2M8.3 22l3.7-3.2 3.7 3.2"/>',
  chart: '<path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5zM9 4v13.5M15 6.5V20"/>',
  /** The handheld radio. */
  radio: '<rect x="6.5" y="8.5" width="10" height="13" rx="2"/><path d="M9 8.5V3M9.8 12.5h3.4M9.8 16h3.4M13.5 4.8c1.6.4 2.8 1.5 3.3 3M15 2c2.6.7 4.5 2.5 5.2 5"/>',
  /** A hail: words to the other boats. */
  hail: '<path d="M5.5 4.5h13a2 2 0 0 1 2 2V14a2 2 0 0 1-2 2H12l-4.5 4v-4h-2a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2zM8 9h8M8 12.3h5"/>',
  /** Ferries and ships. */
  ship: `<path d="M2.5 14.5h19l-2.5 4.5H5zM7 14.5v-4h8.5v4M10 10.5V7h3.5v3.5M11.7 7V4"/>${WAVES}`,
  /** Other boats on the water. */
  boats: '<path d="M7 4v9M7 4c2.5 2.5 4 5.5 4.5 9H7M3 16h9l-1.5 3h-6zM17 8v6M17 8c1.6 1.6 2.6 3.6 3 6h-3M13.5 16.5H21L20 19h-5.5z"/>',
  /** The crew. */
  crew: '<circle cx="8.5" cy="8" r="2.8"/><path d="M3 19.5c.4-3.4 2.5-5.5 5.5-5.5s5.1 2.1 5.5 5.5M15.3 6.3a2.5 2.5 0 1 1 1 4.8M17 14.3c2.4.5 3.8 2.3 4.2 5.2"/>',

  // ---- views and the screen ---------------------------------------------------------------------------
  camera: '<path d="M3.5 8.7a2 2 0 0 1 2-2h2.3l1.5-2.2h5.4l1.5 2.2h2.3a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.8" r="3.3"/>',
  /** Looking about. */
  eye: `${EYE}<circle cx="12" cy="12" r="2.8"/>`,
  /** Instruments hidden. */
  hide: `${EYE}<path d="M4.5 3.5l15 17"/>`,
  /** The wind, and the wind tunnel view. */
  wind: '<path d="M3 8h10a2.5 2.5 0 1 0-2.5-2.5M3 12h15a2.5 2.5 0 1 1-2.5 2.5M3 16h8a2.5 2.5 0 1 1-2.5 2.5"/>',
  /** Coaching: an idea. */
  hint: '<path d="M9.3 17.5h5.4M10.3 20.8h3.4M12 3a6 6 0 0 0-3.7 10.7c.7.6 1 1.2 1 2h5.4c0-.8.3-1.4 1-2A6 6 0 0 0 12 3z"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9 6.6 19.8l1.1-6.1L3.2 9.4l6.1-.8z"/>',
  /** Pointing at a part of the boat and moving it. */
  pointer: '<path d="M5 3.5l13.5 7.2-5.9 1.7-2.1 5.8zM15 16.5l3.5 4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6.8V12l3.6 2.2"/>',
  pause: '<circle cx="12" cy="12" r="9"/><path d="M9.5 8.3v7.4M14.5 8.3v7.4"/>',
  /** Music aboard. */
  stereo: '<path d="M9 17.5V5.8l10.5-2.3v12"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17" cy="15.5" r="2.5"/>',
  /** The key reminder: a keyboard. */
  keys: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.2 10h.6M10 10h.6M13.8 10h.6M17.5 10h.3M7.5 14h9"/>',
  /** The board: roadmap, notes, feedback. */
  board: '<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  /** Any key without a drawing of its own: a key cap. */
  key: '<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><rect x="7.2" y="6.5" width="9.6" height="8.8" rx="1.8"/>',
} as const;

export type IconId = keyof typeof ICONS;

export const ICON_IDS = Object.keys(ICONS) as IconId[];

const escape = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * One icon as markup. Beside words it is hidden from a screen reader, which reads the words. Given a `title` it
 * stands alone and is named by it.
 */
export function icon(id: IconId, size = 18, title = ''): string {
  const name = title ? `role="img" aria-label="${escape(title)}"><title>${escape(title)}</title>` : 'aria-hidden="true">';
  return `<svg class="ico" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" focusable="false" ${name}${ICONS[id] ?? ICONS.key}</svg>`;
}
