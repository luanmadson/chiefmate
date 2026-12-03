// Shared by the second round (bots, from the app's original line portraits): the signs a screen lights for each state,
// the heads' outlines and the role's accessories. The screen itself says the state: no mark covers the portrait.
import { colorOf, mix, n } from './common.mjs';

export const TILE = '#12161c';
export const SCREEN = '#05070a';
// 9 x 5 lights
export const SIGNS = {
  queued: ['', '', '.##...##.'],
  working: ['.#...#', '..#...#', '...#...#', '..#...#', '.#...#'],
  reviewing: ['..####', '..#..#', '..#..#', '..####', '......##'],
  thinking: ['', '', '##.##.##.', '##.##.##.'],
  planning: ['....#', '....#', '.#######.', '.#.....#.', '.#.....#.'],
  waiting: ['..##.##', '..##.##', '..##.##', '..##.##', '..##.##'],
  done: ['', '.#.....#.', '#.#...#.#'],
  failed: ['', '#.#...#.#', '.#.....#.', '#.#...#.#'],
  offline: ['', '', '#########'],
};
// The eyes at rest are the agent's own
export const EYES = {
  block: ['', '.##...##.', '.##...##.', '.##...##.'],
  tall: ['', '..#...#..', '..#...#..', '..#...#..'],
  slit: ['', '', '###...###', '###...###'],
  ring: ['', '###...###', '#.#...#.#', '###...###'],
  bar: ['', '#########', '.##...##.'],
};
export const TONES = { queued: '#8a93a0', waiting: '#f0883e', done: '#5bb383', failed: '#ff5c52', offline: '#5d6571' };
export const BUSY = new Set(['working', 'reviewing', 'thinking', 'planning']);
export const toneOf = (state, color) => TONES[state] ?? mix(color, '#ffffff', 0.42);
export const signOf = (state, eyes) => SIGNS[state] ?? EYES[eyes] ?? EYES.block;

/** Lights as one path: rows of # at (x, y), each cell c wide, with a gap. */
export function lights(rows, x, y, c, fill, gap = 0.12) {
  let d = '';
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] === '#') d += `M${n2(x + i * c)} ${n2(y + j * c)}h${n2(c * (1 - gap))}v${n2(c * (1 - gap))}h${n2(-c * (1 - gap))}Z`;
  });
  return `<path d="${d}" fill="${fill}"/>`;
}
const n2 = v => Math.round(v * 100) / 100;

// The heads, on the original's 64 x 64 grid, the jaw as the agent's look declares it; with nothing declared, neutral
export const HEADS = {
  strong: { octagon: 'M22 15H42L47 20V41L43.4 45H20.6L17 41V20Z', box: 'M19 15H45L47 17V41L43 45H21L17 41V17Z', dome: 'M17 28C17 19 23 14 32 14S47 19 47 28V40L43 45H21L17 40Z', wedge: 'M23 15H41L47 23V41L44 45H20L17 41V23Z' },
  soft: { octagon: 'M23 15H41L46 20V36L39.6 45H24.4L18 36V20Z', box: 'M20 15H44L46 17V36L40.6 45H23.4L18 36V17Z', dome: 'M18 28C18 19 24 14 32 14S46 19 46 28V36L39.6 45H24.4L18 36Z', wedge: 'M24 15H40L46 23V36L39.6 45H24.4L18 36V23Z' },
  neutral: { octagon: 'M23 15H41L46 20V38L40 45H24L18 38V20Z', box: 'M20 15H44L46 17V39L42 45H22L18 39V17Z', dome: 'M18 28C18 19 24 14 32 14S46 19 46 28V38L40.6 45H23.4L18 38Z', wedge: 'M24 15H40L46 23V39L42 45H22L18 39V23Z' },
};
export const SHOULDERS = {
  strong: 'M7 64V57L15 51L27 49H37L49 51L57 57V64', soft: 'M13 64V59L20 53L29 50H35L44 53L51 59V64', neutral: 'M10 64V58L18 52L28 49.5H36L46 52L54 58V64',
};
export const kindOf = agent => (['strong', 'soft'].includes(agent.look?.features) ? agent.look.features : 'neutral');
export const ROLE = { manager: 'cap', lead: 'comms', generalist: 'hardhat', writer: 'glasses', curator: 'lens', designer: 'beret', promoter: 'headset', assistant: 'tie' };
export const botOf = agent => ({ head: 'octagon', eyes: 'block', top: ROLE[agent.base ?? agent.id] ?? 'antenna', ...agent.bot, ...agent.look?.bot });

export { colorOf };
