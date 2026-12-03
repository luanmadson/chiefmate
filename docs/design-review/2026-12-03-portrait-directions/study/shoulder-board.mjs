// Direction 3, the officer's shoulder board: no figure. Two letters of the name in ship's lettering, the device of the
// function, and the stripes of the rank, on cloth of the function's color. The stripes light up with the state.
import { INK, makeFace, mix, n, p, s } from './common.mjs';

// Block letters with cut corners, on a 10 x 14 grid, drawn as one stroke
const LETTERS = {
  a: 'M0 14V3L3 0H7L10 3V14M0 8.6H10', b: 'M0 0H7L9.4 2.2V4.8L7.4 7L10 9.4V11.6L7.6 14H0ZM0 7H7.4', c: 'M10 4V3L7 0H3L0 3V11L3 14H7L10 11V10', d: 'M0 0H6.6L10 3.4V10.6L6.6 14H0Z',
  e: 'M10 0H0V14H10M0 7H8', f: 'M10 0H0V14M0 7H8', g: 'M10 4V3L7 0H3L0 3V11L3 14H7L10 11V7.6H6', h: 'M0 0V14M10 0V14M0 7H10', i: 'M5 0V14M2 0H8M2 14H8', j: 'M9 0V11L6 14H3L0 11V9.6',
  k: 'M0 0V14M10 0L2 7L10 14M0 7H2', l: 'M0 0V14H10', m: 'M0 14V0L5 6L10 0V14', n: 'M0 14V0L10 14V0', o: 'M3 0H7L10 3V11L7 14H3L0 11V3Z', p: 'M0 14V0H7L10 2.6V5.6L7 8.2H0', q: 'M3 0H7L10 3V11L7 14H3L0 11V3ZM6 10L10 14',
  r: 'M0 14V0H7L10 2.6V5.2L7 7.6H0M5 7.6L10 14', s: 'M10 3.4V2.4L7.6 0H2.4L0 2.4V4.6L2.4 7H7.6L10 9.4V11.6L7.6 14H2.4L0 11.6V10.6', t: 'M0 0H10M5 0V14', u: 'M0 0V11L3 14H7L10 11V0', v: 'M0 0V5L5 14L10 5V0',
  w: 'M0 0V14L5 8L10 14V0', x: 'M0 0L10 14M10 0L0 14', y: 'M0 0V3.6L5 7.4L10 3.6V0M5 7.4V14', z: 'M0 0H10L0 14H10',
};
// The devices of the functions, on a 24 x 24 grid
export const DEVICES = {
  helm: c => `<circle cx="12" cy="12" r="6.4" fill="none" stroke="${c}" stroke-width="2"/><circle cx="12" cy="12" r="1.9" fill="${c}"/>` + s('M12 0.6V23.4M0.6 12H23.4M4 4L20 20M20 4L4 20', c, 1.7),
  compass: c => p('M12 0L14.6 9.4L24 12L14.6 14.6L12 24L9.4 14.6L0 12L9.4 9.4Z', c) + s('M4.4 4.4L8 8M19.6 4.4L16 8M4.4 19.6L8 16M19.6 19.6L16 16', c, 1.5),
  loupe: c => `<circle cx="9.6" cy="9.6" r="7.4" fill="none" stroke="${c}" stroke-width="2.4"/>` + s('M15 15L23 23', c, 3.4) + s('M6 9.8L8.8 12.4L13.4 6.8', c, 1.7),
  key: c => `<circle cx="6.8" cy="12" r="5" fill="none" stroke="${c}" stroke-width="2.4"/>` + s('M11.8 12H24M18 12V17M22.6 12V16', c, 2.4),
  nib: c => p('M12 0L18.6 9.6L15 18H9L5.4 9.6Z', c) + s('M12 0V10', INK, 1.4) + `<circle cx="12" cy="11" r="1.6" fill="${INK}"/>` + p('M8.4 19.8H15.6V23.6H8.4Z', c),
  square: c => s('M2 1.6V22H22.4Z', c, 2.4) + s('M7 12.4V17H11.6Z', c, 1.6),
  lamp: c => p('M3 8H13V16H3ZM13 8L17 5V19L13 16Z', c) + s('M19.4 12H24M19 7.4L23 4.6M19 16.6L23 19.4', c, 1.7),
  nut: c => s('M6.6 2H17.4L23 12L17.4 22H6.6L1 12Z', c, 2.4) + `<circle cx="12" cy="12" r="4" fill="none" stroke="${c}" stroke-width="2.4"/>`,
};
const DEVICE_OF = { manager: 'helm', lead: 'compass', curator: 'loupe', writer: 'nib', designer: 'square', promoter: 'lamp', generalist: 'nut' };
const STRIPES = { junior: 1, mid: 2, senior: 3, lead: 4 };

function draw({ agent, color, state, small }) {
  const name = String(agent.name ?? agent.id ?? '?').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase() || 'x';
  const off = state === 'offline';
  const tint = off ? '#8a93a0' : color;
  const cloth = mix(tint, '#0a0e15', 0.8);
  const gold = off ? '#8a93a0' : '#d9b56a';
  const hot = mix(tint, '#fff6e0', 0.3);
  const manager = agent.id === 'manager';
  const stripes = manager || agent.id === 'lead' ? 4 : STRIPES[agent.rank] ?? 2;
  const device = DEVICES[agent.mark] ?? DEVICES[DEVICE_OF[agent.base ?? agent.id]] ?? DEVICES.nut;
  const letter = (ch, x, y, k, w, c) => `<g transform="translate(${n(x)} ${n(y)}) scale(${k})"><path d="${LETTERS[ch] ?? LETTERS.x}" fill="none" stroke="${c}" stroke-width="${n(w / k)}" stroke-linejoin="miter" stroke-miterlimit="3"/></g>`;
  let inner = `<rect width="120" height="120" fill="${cloth}"/>`;
  if (small) {
    inner += `<rect width="12" height="120" fill="${tint}"/>` + letter(name[0], 25, 16, 3.6, 11, hot) + letter(name[1] ?? name[0], 75, 16, 3.6, 11, hot);
    for (let i = 0; i < stripes; i++) inner += `<rect x="${24 + i * 23}" y="84" width="16" height="24" fill="${gold}"/>`;
  } else {
    let weave = '';
    for (let i = -120; i < 120; i += 5) weave += `M${i} 120L${i + 120} 0`;
    inner += s(weave, mix(cloth, '#ffffff', 0.06), 1) + `<rect width="7" height="120" fill="${tint}"/><rect x="113" width="7" height="120" fill="${tint}"/>` +
      letter(name[0], 19, 14, 2.6, 7.6, hot) + letter(name[1] ?? name[0], 56, 14, 2.6, 7.6, hot) + `<g transform="translate(90 14) scale(0.76)">${device(gold)}</g>`;
    for (let i = 0; i < stripes; i++) inner += `<rect x="7" y="${106 - i * 13}" width="106" height="7.6" fill="${gold}"/><rect x="7" y="${106 - i * 13 + 5.6}" width="106" height="2" fill="${mix(gold, INK, 0.45)}"/>`;
    if (manager) inner += `<g transform="translate(91 40) scale(0.72)">${p('M12 -1L15 6L22.6 6.6L16.8 11.4L18.6 19L12 15L5.4 19L7.2 11.4L1.4 6.6L9 6Z', INK)}${p('M12 1L14.4 7L20.8 7.4L15.8 11.4L17.4 17.6L12 14.2L6.6 17.6L8.2 11.4L3.2 7.4L9.6 7Z', gold)}</g>`;
  }
  return { box: [0, 0, 120], inner };
}

export const face = makeFace(draw);
export const installPaints = () => {};
