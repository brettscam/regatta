/**
 * How a real person's boat is told from everything else afloat: one icon and one colour, used over her boat on the
 * water, on the chart, on the race cards and in the standings line. Change them here and all four change together.
 *
 * A pace boat (a club skipper on the autopilot), a boat that lives on the water and a ferry never carry either.
 */
export const HUMAN = {
  /** A filled star. Plain text, so it works in a label, on a canvas and in a line of words alike. */
  icon: '★',
  /** A violet that nothing else on the water or the chart uses: marks are amber, traffic teal, the stream blue, the plan magenta, danger red. */
  colour: '#b79bff',
  /** The same violet, dark enough to read on the chart's pale paper. */
  ink: '#6a2fd6',
  /** What the chart's legend and a card's tooltip call her. */
  word: 'Player',
} as const;

/** A person's name with the icon before it: "★ Scott". */
export const humanName = (name: string): string => `${HUMAN.icon} ${name}`;
