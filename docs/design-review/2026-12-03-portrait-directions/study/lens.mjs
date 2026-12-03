// Round 2, direction 4, the lens: no head at all. A machine's eye: the ring's pattern is the agent's own, after
// the function's, and in its middle the function's emblem at rest, or the state's sign.
import { makeBare, mix, n, p, s } from './common.mjs';
import { DEVICES } from './shoulder-board.mjs';
import { SCREEN, SIGNS, botOf, lights, toneOf } from './tech.mjs';

const DEVICE = { cap: 'helm', comms: 'compass', hardhat: 'nut', glasses: 'nib', lens: 'loupe', beret: 'square', headset: 'lamp', tie: 'key', antenna: 'nut' };
const RINGS = { cap: [8, 0.62], comms: [4, 0.8], hardhat: [6, 0.5], glasses: [2, 0.84], lens: [3, 0.7], beret: [5, 0.7], headset: [2, 0.5], tie: [3, 0.45], antenna: [4, 0.5] };
const arc = (r, a, b) => { const q = t => `${n(32 + Math.sin(t) * r)} ${n(32 - Math.cos(t) * r)}`; return `M${q(a)}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${q(b)}`; };

export const face = makeBare(({ agent, color, state, small }) => {
  const bot = botOf(agent);
  const off = state === 'offline';
  const c = off ? '#5d6571' : color;
  const [count, share] = RINGS[bot.top] ?? RINGS.antenna;
  let ring = '';
  for (let i = 0; i < count; i++) { const a = ((i - share / 2) * 2 * Math.PI) / count; ring += arc(26, a, a + (share * 2 * Math.PI) / count); }
  let ticks = '';
  if (!small) for (let i = 0; i < 48; i++) { const a = (i / 48) * 2 * Math.PI; ticks += `M${n(32 + Math.sin(a) * 20.4)} ${n(32 - Math.cos(a) * 20.4)}L${n(32 + Math.sin(a) * 22)} ${n(32 - Math.cos(a) * 22)}`; }
  const cell = small ? 3.9 : 3.1;
  const inner = `<rect width="64" height="64" fill="#0e1218"/>` + s(ring, c, small ? 5.6 : 5) + s(ticks, mix(c, '#0e1218', 0.4), 0.9) +
    `<circle cx="32" cy="32" r="${small ? 21 : 18.6}" fill="${SCREEN}" stroke="${mix(c, SCREEN, 0.4)}" stroke-width="1.4"/>` + (small ? '' : p('M20 22A17 17 0 0 1 32 15.6L30 20A13 13 0 0 0 23 25Z', '#ffffff', 'opacity="0.07"')) +
    (SIGNS[state] ? '' : `<g transform="translate(${small ? 19 : 21} ${small ? 19 : 21}) scale(${small ? 1.083 : 0.917})">${DEVICES[DEVICE[bot.top] ?? 'nut'](toneOf(state, color))}</g>`) +
    lights(SIGNS[state] ?? [], 32 - cell * 4.5 + 0.2, 32.3 - cell * 2.5, cell, toneOf(state, color), small ? 0.03 : 0.14);
  return { box: small ? [2, 2, 60] : [0, 0, 64], inner };
});
export const installPaints = () => {};
