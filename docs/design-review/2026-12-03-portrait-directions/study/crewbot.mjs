// Round 2, direction 1, the crew's bot: the original line bust with cut corners, a visor where the eyes were, and the
// same accessory of the role.
import { makeBare, mix, p, s } from './common.mjs';
import { HEADS, SCREEN, SHOULDERS, TILE, botOf, kindOf, lights, signOf, toneOf } from './tech.mjs';

const BODY = '#191f28';
export const TOPS = {
  cap: (c, f, w) => p('M19 19.6L14.6 10.4L23 6H41L49.4 10.4L45 19.6Z', f, `stroke="${c}" stroke-width="${w}"`) + s('M18 19.6H46', c, w * 1.7) + p('M22 21H42L38.6 24.4H25.4Z', c) + p('M32 9L35 12.2L32 15.4L29 12.2Z', c),
  hardhat: (c, f, w) => p('M17.6 22V17L23 10.6H41L46.4 17V22Z', f, `stroke="${c}" stroke-width="${w}"`) + s('M13.6 22.4H50.4', c, w * 1.4) + s('M28.6 10.6V17.6H35.4V10.6', c, w),
  beret: (c, f, w) => p('M15.6 20L18 12.6L30 9L46 10.4L49.6 16L45 20.4Z', f, `stroke="${c}" stroke-width="${w}"`) + s('M36 9.4L39 5', c, w * 1.2),
  headset: (c, f, w) => s('M17 29V17L23 10H41L47 17V29', c, w) + p('M12.6 25H18.6V37H12.6ZM45.4 25H51.4V37H45.4Z', f, `stroke="${c}" stroke-width="${w}"`) + s('M15.6 37V42.6H24', c, w * 0.8),
  glasses: (c, f, w) => s('M19 24H30V35H19ZM34 24H45V35H34ZM30 28H34M19 27L15.6 26M45 27L48.4 26', c, w * 0.9),
  lens: (c, f, w) => s('M37 22.4H44L47.4 26V33L44 36.6H37L33.6 33V26ZM46.4 35.4L51 41', c, w * 0.95),
  comms: (c, f, w) => s('M47.6 26V6', c, w) + p('M45.4 3.4H49.8V8H45.4ZM45 23H50.4V35H45Z', c) + s('M27 20.6L32 17L37 20.6', c, w * 0.8),
  antenna: (c, f, w) => s('M32 15V8', c, w) + p('M29.8 4.4H34.2V8.6H29.8Z', c),
  tie: (c, f, w) => p('M32 51.6L25 47.8V56ZM32 51.6L39 47.8V56Z', c) + p('M30.2 49.8H33.8V53.4H30.2Z', f, `stroke="${c}" stroke-width="1"`) + s('M22 15L26.4 11H37.6L42 15', c, w),
};

export const face = makeBare(({ agent, color, state, small }) => {
  const bot = botOf(agent);
  const kind = kindOf(agent);
  const off = state === 'offline';
  const c = off ? '#5d6571' : color;
  const w = small ? 2.8 : 2.1;
  const tone = toneOf(state, color);
  const head = HEADS[kind][bot.head];
  const glasses = bot.top === 'glasses' || bot.top === 'lens';
  const cell = small ? 2.5 : 2.2;
  const inner = `<rect width="64" height="64" fill="${TILE}"/>` +
    p(SHOULDERS[kind], BODY, `stroke="${c}" stroke-width="${w}"`) + (small ? '' : s('M22 53V64M42 53V64', mix(c, TILE, 0.55), 1.2) + p('M45 57H50V59H45ZM45 60.4H50V62.4H45Z', mix(c, TILE, 0.2))) +
    p('M27.6 44H36.4V50.6H27.6Z', BODY, `stroke="${c}" stroke-width="${w * 0.8}"`) +
    (bot.top === 'headset' || small ? '' : p('M14 26H17V36H14ZM47 26H50V36H47Z', mix(c, TILE, 0.45))) +
    p(head, BODY, `stroke="${c}" stroke-width="${w}" stroke-linejoin="miter"`) +
    p('M19.6 22.6H44.4V36.4H19.6Z', SCREEN, `stroke="${mix(c, TILE, 0.5)}" stroke-width="${small ? 1 : 0.9}"`) + (glasses ? TOPS[bot.top](mix(c, SCREEN, 0.25), BODY, w) : '') + lights(signOf(state, bot.eyes), 32 - cell * 4.5 + 0.1, 29.6 - cell * 2.5, cell, tone, small ? 0.04 : 0.14) +
    (kind === 'soft' ? s('M29 40.6H35', c, 1.4) : s('M28 39.4V42.4M32 39.4V42.4M36 39.4V42.4', c, 1.3)) + (glasses ? '' : TOPS[bot.top](c, BODY, w));
  return { box: small ? [10, 2, 46] : [0, 0, 64], inner };
});
export const installPaints = () => {};
