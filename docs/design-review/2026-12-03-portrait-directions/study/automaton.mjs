// Round 2, direction 3, the automaton: the same bot as solid machinery, plates of dark steel lit from the left, the
// agent's color on the shell, and a wide lit visor.
import { makeBare, mix, p, s } from './common.mjs';
import { SCREEN, SHOULDERS, botOf, kindOf, lights, signOf, toneOf } from './tech.mjs';

const SHELL = {
  strong: ['M32 13H21L14 20V40L20 47H32Z', 'M32 13H43L50 20V40L44 47H32Z'],
  soft: ['M32 13H22L15 20V36L23 47H32Z', 'M32 13H42L49 20V36L41 47H32Z'],
  neutral: ['M32 13H22L15 20V38L22 47H32Z', 'M32 13H42L49 20V38L42 47H32Z'],
};
const TOPS = {
  cap: (a, b, m) => p('M32 3H22L11.6 8.6L17 16.6H32Z', a) + p('M32 3H42L52.4 8.6L47 16.6H32Z', b) + p('M16 15H48V19H16Z', m) + p('M17 19H47L43 22.6H21Z', '#0b0f15') + p('M32 5L35 8.6L32 12.2L29 8.6Z', m),
  hardhat: (a, b, m) => p('M32 6H24L15 14V20H32Z', a) + p('M32 6H40L49 14V20H32Z', b) + p('M11 19.4H53V22.6H11ZM29.4 4.6H34.6V14H29.4Z', m),
  beret: (a, b, m) => p('M32 5L18 9L13 18L32 20Z', a) + p('M32 5L48 7L52 14L48 19L32 20Z', b) + p('M37 2H40V7H37Z', m),
  headset: (a, b, m) => s('M14 28V15L22 8H42L50 15V28', m, 2.8) + p('M8.6 23H15V38H8.6Z', a) + p('M49 23H55.4V38H49Z', b) + s('M12 38V44.4H22', m, 1.8),
  glasses: (a, b, m) => s('M13 23.6H30V35.4H13ZM34 23.6H51V35.4H34ZM30 28H34', m, 2.2),
  lens: (a, b, m) => s('M38 19.6H48L53 25V34L48 39.4H38L33 34V25Z', m, 2.2) + s('M51 38L56 44', m, 2.8),
  comms: (a, b, m) => p('M49.4 20V4H52.4V20Z', m) + p('M48 3H53.8V7.6H48ZM47.6 18H55V38H51V21.6H47.6Z', m) + p('M26 19.4L32 15L38 19.4V21.6H36L32 18.4L28 21.6H26Z', m),
  antenna: (a, b, m) => p('M30.6 3H33.4V13H30.6Z', m),
  tie: (a, b, m) => p('M32 54L23 49V59ZM32 54L41 49V59Z', m) + p('M24 13L27 8.6H37L40 13Z', m),
};

export const face = makeBare(({ agent, color, state, small }) => {
  const bot = botOf(agent);
  const kind = kindOf(agent);
  const off = state === 'offline';
  const c = off ? '#6b7380' : color;
  const a = mix(c, '#1a212b', 0.42), b = mix(c, '#0c1016', 0.74), steel = '#3b4654', dark = '#1b222c', metal = mix(c, '#fff4dc', 0.3);
  const [left, right] = SHELL[kind];
  const cell = small ? 3.5 : 3.1;
  const over = bot.top === 'lens' || bot.top === 'glasses'; // worn over the visor: the lights show through them
  const inner = `<rect width="64" height="64" fill="#0d1117"/>` + p('M0 0H34L14 64H0Z', '#141a22') +
    p(`${SHOULDERS[kind]}Z`, dark) + p(SHOULDERS[kind].split('H')[0].replace(/ ?64V/, ' 64V') + 'H32V64Z', steel) + p('M10 58L18 53L20 56L11 61Z', a) + p('M54 58L46 53L44 56L53 61Z', b) +
    p('M26 45H32V53H26Z', steel) + p('M32 45H38V53H32Z', dark) +
    p(left, a) + p(right, b) + p(kind === 'soft' ? 'M18 38H46L40 47H24Z' : 'M18 39H46L44 47H20Z', steel) + p(kind === 'soft' ? 'M32 38H46L40 47H32Z' : 'M32 39H46L44 47H32Z', dark) +
    (kind === 'soft' ? p('M29 42H35V43.4H29Z', SCREEN) : p('M27 41H28.6V45H27ZM31.2 41H32.8V45H31.2ZM35.4 41H37V45H35.4Z', SCREEN)) +
    p('M13 21.6H51V37H13Z', SCREEN) + s('M13 21.6H51V37H13Z', mix(c, SCREEN, 0.55), 1) + p('M14 22.6H30L22 36H14Z', '#ffffff', 'opacity="0.05"') +
    (over ? TOPS[bot.top](a, b, mix(metal, SCREEN, 0.2)) : '') + lights(signOf(state, bot.eyes), 32 - cell * 4.5 + 0.1, 29.3 - cell * 2.5, cell, toneOf(state, color), small ? 0.03 : 0.14) +
    (over ? '' : TOPS[bot.top](a, b, metal));
  return { box: small ? [8, 2, 48] : [0, 0, 64], inner };
});
export const installPaints = () => {};
