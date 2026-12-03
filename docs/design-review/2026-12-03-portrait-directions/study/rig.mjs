// Round 3: the original line bust as a bot that moves. One rig (head, eyes, lids, brows, mouth, accessory, hand, sign)
// and three skins over it: line (the original brought to life), shell (enamel and a glass face), machine (steel and lenses).
// Grid of 96; the head is centered on x = 48 and the eyes on y = 44. Movement is CSS over data-s (the state): see rig-css.mjs.

export const STATES = ['idle', 'still', 'queued', 'working', 'reviewing', 'thinking', 'planning', 'waiting', 'done', 'failed', 'offline'];
export const SKINS = ['line', 'shell', 'machine'];

// Every mouth has the same commands, so one turns into another (CSS transition of d; a browser without it just swaps)
const MOUTH = {
  idle: 'M-6 -1C-3 1.5 3 1.5 6 -1C3 2 -3 2 -6 -1Z',
  queued: 'M-4.4 0C-2 .3 2 .3 4.4 0C2 .6 -2 .6 -4.4 0Z',
  working: 'M-4.6 0C-2 -.2 2 -.2 4.6 0C2 .4 -2 .4 -4.6 0Z',
  reviewing: 'M-5 1.2C-2 1.4 2 .8 5.4 -2C2.4 1.4 -2 2 -5 1.2Z',
  thinking: 'M1 -.2C1.4 -2.4 5 -2.4 5.4 -.2C5 2.2 1.4 2.2 1 -.2Z',
  planning: 'M-4.6 -.8C-2 -1.4 2 -1.4 4.6 -.8C3 2.4 -3 2.4 -4.6 -.8Z',
  waiting: 'M-3.6 -2.2C-2.6 -3.6 2.6 -3.6 3.6 -2.2C4.4 5 -4.4 5 -3.6 -2.2Z',
  done: 'M-7.6 -2.8C-3.4 -1.6 3.4 -1.6 7.6 -2.8C6.2 6 -6.2 6 -7.6 -2.8Z',
  failed: 'M-5.6 1.4C-3 -3.2 3 -3.2 5.6 1.4C3 -2 -3 -2 -5.6 1.4Z',
  offline: 'M-4 .6C-2 .6 2 .6 4 .6C2 .9 -2 .9 -4 .6Z',
};
MOUTH.still = MOUTH.idle;
export const mouthOf = s => MOUTH[s] ?? MOUTH.idle;

// Head shapes: half widths at the top, the middle, the jaw and the chin. The declared features only change jaw, neck, shoulders, brows and lids.
const HEADS = {
  square: { top: 22, mid: 43, chin: 67, w: 21.6, wTop: 17, wJaw: 21, wChin: 9 },
  broad: { top: 22, mid: 44, chin: 67, w: 22.4, wTop: 15, wJaw: 19.5, wChin: 7 },
  long: { top: 19, mid: 42, chin: 69, w: 19.2, wTop: 15, wJaw: 17.5, wChin: 8 },
  oval: { top: 22, mid: 42, chin: 68, w: 20, wTop: 15, wJaw: 11, wChin: 3 },
  round: { top: 23, mid: 43, chin: 67, w: 21.6, wTop: 15, wJaw: 13.5, wChin: 3 },
  even: { top: 22, mid: 44, chin: 67, w: 21.4, wTop: 14.5, wJaw: 15, wChin: 5 },
};
// The light eyes of the shell have a shape of their own: half width, half height, corner
const EYES = { square: [5, 4.8, 2], broad: [4.9, 5.2, 3.2], long: [4, 5.8, 3.6], oval: [4.5, 6.2, 4.5], round: [5.3, 5.3, 5.3], even: [4.7, 5.4, 3.8] };
const BODY = {
  strong: { shade: 'M48 74.5H63C79 77 90 83 90 97H48Z', shoulders: 'M6 97C6 83 17 77 33 74.5H63C79 77 90 83 90 97Z', neck: [39, 18], brow: 3.4 },
  soft: { shade: 'M48 77H57C70 80 78 86 78 97H48Z', shoulders: 'M18 97C18 86 26 80 39 77H57C70 80 78 86 78 97Z', neck: [42.4, 11.2], brow: 2.1 },
  neutral: { shade: 'M48 75.5H60C75 78 84 84 84 97H48Z', shoulders: 'M12 97C12 84 21 78 36 75.5H60C75 78 84 84 84 97Z', neck: [41, 14], brow: 2.7 },
};
const n = v => Math.round(v * 100) / 100;
/** The head's outline, shrunk by `i`; `half` is only its right half (the shadow side), `from` the part under that height. */
function outline(h, i = 0, half = false) {
  const c = 48, top = h.top + i, chin = h.chin - i, w = h.w - i, wt = h.wTop - i * 0.6, wj = h.wJaw - i, wc = Math.max(1, h.wChin - i * 0.5), m = h.mid;
  const right = `C${n(c + wt)} ${n(top)} ${n(c + w)} ${n(top + (m - top) * 0.42)} ${n(c + w)} ${m}C${n(c + w)} ${n(m + (chin - m) * 0.42)} ${n(c + wj)} ${n(chin)} ${n(c + wc)} ${n(chin)}`;
  if (half) return `M${c} ${n(top)}${right}H${c}Z`;
  return `M${c} ${n(top)}${right}H${n(c - wc)}C${n(c - wj)} ${n(chin)} ${n(c - w)} ${n(m + (chin - m) * 0.42)} ${n(c - w)} ${m}C${n(c - w)} ${n(top + (m - top) * 0.42)} ${n(c - wt)} ${n(top)} ${c} ${n(top)}Z`;
}
/** The lower part of the face: what a jaw or beard plate covers. */
function jaw(h, y, i = 0) {
  const c = 48, w = h.w - i, chin = h.chin - i, wj = h.wJaw - i, wc = Math.max(1, h.wChin - i * 0.5), t = (y - h.mid) / (h.chin - h.mid), x = w - (w - wj * 0.86) * t * t * 0.7;
  return `M${n(c - x)} ${y}Q${c} ${y + 3} ${n(c + x)} ${y}C${n(c + x * 0.97)} ${n(y + (chin - y) * 0.55)} ${n(c + wj)} ${n(chin)} ${n(c + wc)} ${n(chin)}H${n(c - wc)}C${n(c - wj)} ${n(chin)} ${n(c - x * 0.97)} ${n(y + (chin - y) * 0.55)} ${n(c - x)} ${y}Z`;
}

// What each skin paints with. The tones of the color come from CSS (color-mix), so a color has no table of its own.
function paint(skin, small) {
  if (skin === 'line') return { fill: 'var(--rf-in)', dark: 'var(--rf-in)', light: 'var(--rf-in)', line: 'var(--c)', sw: small ? 3.4 : 2.7, ink: 'var(--rf-ink)', lid: 'var(--rf-in)' };
  if (skin === 'shell') return { fill: 'var(--c)', dark: 'var(--c-d)', light: 'var(--c-l)', line: 'var(--c-x)', sw: small ? 1.6 : 1.1, ink: 'var(--c-i)', lid: '#080b0f' };
  return { fill: 'var(--st-m)', dark: 'var(--st-d)', light: 'var(--st-h)', line: '#090c10', sw: small ? 1.5 : 0.9, ink: 'var(--c-i)', lid: 'var(--st)' };
}
const P = (d, fill, stroke = 'none', sw = 0, more = '') => `<path d="${d}" fill="${fill}"${sw ? ` stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"` : ''}${more}/>`;
const C = (x, y, r, fill, stroke = 'none', sw = 0, more = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${sw ? ` stroke="${stroke}" stroke-width="${sw}"` : ''}${more}/>`;
const G = (cls, inner) => `<g class="${cls}">${inner}</g>`;
// The app's color in the accents: the line skin draws with it, the machine paints only some pieces with it
const tint = (skin, p) => (skin === 'machine' ? 'var(--c)' : p.fill);

const KIT = {
  // The officer's cap: it tips, slips and is thrown up a little
  cap: (p, skin) => ({ front: G('acc-cap', P('M30 22C21 19 21 11 34 8.4Q48 5 62 8.4C75 11 75 19 66 22Z', tint(skin, p), p.line, p.sw) + (skin === 'line' ? '' : P('M48 6.7Q55 6.7 62 8.4C75 11 75 19 66 22H48Z', skin === 'machine' ? 'var(--c-d)' : p.dark)) + P('M29 21.4H67L68.4 27.6H27.6Z', skin === 'line' ? p.fill : '#1c2430', p.line, p.sw) + P('M27.6 27.6H68.4C65 34 31 34 27.6 27.6Z', 'var(--c)', p.line, skin === 'line' ? 0.1 : p.sw) + P('M48 11.2L51.4 15.2L48 19.2L44.6 15.2Z', skin === 'line' ? 'var(--c)' : '#f6e2b0')),
    body: P('M12 82.5L24 78.6M15 87.5L27 83.4M84 82.5L72 78.6M81 87.5L69 83.4', 'none', skin === 'line' ? 'var(--c)' : '#e8c77a', 2.2) }),
  // A headset with a boom that swings to the mouth, and a swept shell around the head
  comms: (p, skin) => ({ back: P('M48 16C25 16 20 32 21 49C21.6 60 25 67 32 69L36 46V30H60V46L64 69C71 67 74.4 60 75 49C76 32 71 16 48 16Z', skin === 'machine' ? 'var(--c-d)' : p.dark, p.line, p.sw) + P('M21.6 53.4L34 56M22.6 60.6L33 62.4M74.4 53.4L62 56M73.4 60.6L63 62.4', 'none', p.line, 1.2) + P('M24.6 46.6L28 46M24.4 50L28 49.4', 'none', skin === 'line' ? 'var(--c)' : 'var(--c-l)', 1.2, ' opacity=".7"'),
    front: P('M25.8 40C25 25 36 17.6 48 17.6S71 25 70.2 40C67 32 60 27.4 51 26C45 32 34 33.6 25.8 40Z', tint(skin, p), p.line, p.sw) + P('M51 26L53.4 17.8M33.6 33.6L30.4 27', 'none', p.line, skin === 'line' ? 1.2 : 1) + (skin === 'line' ? '' : P('M33 26C37 21.6 43 20 49 20', 'none', skin === 'machine' ? 'var(--c-l)' : p.light, 1.4)) + G('acc-antenna', P('M73 41V22', 'none', skin === 'line' ? 'var(--c)' : p.light, 2) + C(73, 20, 2.6, 'var(--rf-sign)')) + G('acc-boom', P('M72.4 49C72 60 66 64.4 57 63.6', 'none', skin === 'line' ? 'var(--c)' : p.light, 2) + C(56, 63.4, 2.4, skin === 'line' ? 'var(--c)' : '#f1f3f6')) + C(72.6, 46.5, 5.2, skin === 'line' ? p.fill : '#1b222c', skin === 'line' ? 'var(--c)' : p.light, 1.8) }),
  // A loupe on an arm: parked on the forehead, it comes down over the eye to review. A round sensor on top
  loupe: (p, skin) => ({ back: C(48, 14.6, 7.4, skin === 'machine' ? 'var(--c-d)' : p.dark, p.line, p.sw) + P('M41 12Q48 16 55 12', 'none', skin === 'line' ? 'var(--c)' : 'var(--c-l)', 1.2, ' opacity=".7"') + G('acc-sensor', C(48, 13.8, 2.6, '#05070a', skin === 'line' ? 'var(--c)' : 'var(--c-l)', 1.4) + C(48, 13.8, 1.2, 'var(--rf-sign)')),
    front: P('M28.2 36C30 26 38 21.4 48 21.4S66 26 67.8 36C62 29.6 55 27.6 48 27.6S34 29.6 28.2 36Z', tint(skin, p), p.line, p.sw) + P('M48 21.4V27.6M37.6 24.6L39.6 29', 'none', p.line, 1.2) + G('acc-loupe', P('M70.6 37L64 41', 'none', skin === 'line' ? 'var(--c)' : '#d8dee6', 2.6) + C(57.4, 44, 9, 'rgba(255,255,255,.07)', skin === 'line' ? 'var(--c)' : '#e6ebf2', 2.4) + P('M52.4 40.4A7 7 0 0 1 56.6 37.6', 'none', '#fff', 1.3, ' opacity=".8"')) + C(70.6, 37, 2.6, skin === 'line' ? 'var(--c)' : '#e6ebf2') }),
  // Bow tie, moustache plate and a desk bell that rings
  butler: (p, skin) => ({ back: G('acc-bell', P('M40.6 16.6A7.4 7.4 0 0 1 55.4 16.6Z', tint(skin, p), p.line, p.sw) + P('M39 17.8H57', 'none', skin === 'line' ? 'var(--c)' : '#e6ebf2', 2) + C(48, 7.4, 2, skin === 'line' ? 'var(--c)' : '#e6ebf2')),
    face: G('acc-stache', P('M48 52.2C44.4 50 38.4 52 35 58C40.4 58.6 45.4 57.8 48 55.4C50.6 57.8 55.6 58.6 61 58C57.6 52 51.6 50 48 52.2Z', skin === 'line' ? 'var(--c)' : skin === 'machine' ? 'color-mix(in srgb,var(--c) 22%,#e6ebf2)' : '#e8eef6', p.line, skin === 'line' ? 0.1 : 0.7) + (skin === 'machine' && p.sw < 1 ? P('M48 55.4V52.6M44 56.6L41.4 53.6M52 56.6L54.6 53.6', 'none', 'var(--st-d)', 0.7) : '')),
    body: G('acc-bow', P('M48 82L37 75.4V88.6ZM48 82L59 75.4V88.6Z', skin === 'line' ? p.fill : skin === 'machine' ? 'var(--c)' : '#10141a', skin === 'line' ? 'var(--c)' : 'var(--c-l)', skin === 'line' ? p.sw : 1.2) + C(48, 82, 2.8, skin === 'line' ? 'var(--c)' : 'var(--c-l)')) }),
  // Square glasses that slide, a swept crest, a jaw plate, and the pen behind the ear, which comes out to write
  pen: (p, skin, h) => ({ back: G('acc-fins', [[34, 17.4], [44.8, 14.6], [55.6, 17.4]].map(([x, y]) => P(`M${x} 30V${y}H${x + 6.4}V30Z`, skin === 'line' ? p.fill : skin === 'machine' ? 'var(--c-d)' : p.dark, p.line, p.sw)).join('')),
    front: P('M27 37C26 27 34 21.4 48 21.4S70 27 69 37C63 31.6 56 30 48 30S33 31.6 27 37Z', tint(skin, p), p.line, p.sw) + (skin === 'line' ? '' : P('M31.4 29.4C34.4 25.6 39.6 23.8 45 23.4', 'none', skin === 'machine' ? 'var(--c-l)' : p.light, 1.4)) + P('M41 30.6L39.8 23M55 30.6L56.2 23', 'none', p.line, 1.2),
    jaw: P(jaw(h, 53.6, skin === 'line' ? 1 : 0.4), skin === 'line' ? 'var(--c-t)' : skin === 'machine' ? 'var(--c-d)' : p.dark, skin === 'line' ? 'none' : p.line, skin === 'line' ? 0 : p.sw),
    face: G('acc-glasses', `<g fill="none" stroke="${skin === 'line' ? 'var(--c)' : skin === 'machine' ? '#dfe5ee' : 'var(--c-l)'}" stroke-width="1.9"><rect x="30.2" y="36.6" width="16" height="13.6" rx="1.6"/><rect x="49.8" y="36.6" width="16" height="13.6" rx="1.6"/><path d="M46.2 41h3.6M30.2 41l-4-1M65.8 41l4-1"/></g>`),
    front2: G('acc-pen', P('M69.2 46L80 20L83.4 21.4L72.6 47.4L69.6 50Z', skin === 'line' ? 'var(--rf-in)' : '#e6ebf2', skin === 'line' ? 'var(--c)' : '#10141a', 1.6) + P('M69.2 46L72.6 47.4L69.6 50Z', 'var(--c)') + P('M79 22.6L82.6 24', 'none', 'var(--c)', 1.6)) }),
  hardhat: (p, skin) => ({ front: G('acc-cap', P('M27.4 29C26 10 70 10 68.6 29Z', tint(skin, p), p.line, p.sw) + P('M23 29.4H73', 'none', skin === 'line' ? 'var(--c)' : p.light, 3.4) + P('M48 14.8V24', 'none', skin === 'line' ? 'var(--c)' : p.light, 3)) }),
  beret: (p, skin) => ({ front: G('acc-cap', P('M25 30C22 16 58 8 72 22C68 30 38 32 25 30Z', tint(skin, p), p.line, p.sw) + P('M60 13L63 8.6', 'none', skin === 'line' ? 'var(--c)' : p.light, 2.4)) }),
  phones: (p, skin) => ({ front: P('M25.4 44C25.4 12 70.6 12 70.6 44', 'none', skin === 'line' ? 'var(--c)' : p.light, 3) + P('M21.4 39H27.4V52H21.4ZM68.6 39H74.6V52H68.6Z', skin === 'line' ? p.fill : 'var(--c)', p.line, 1.8) + G('acc-boom', P('M24 51C25 61 32 64.4 40 63.4', 'none', skin === 'line' ? 'var(--c)' : p.light, 2)) }),
};

/** One eye. The lids are plates of the face's own color, cut by the small window of the eye: no clip and no id. */
function eye(skin, side, b, p, small, kind) {
  const s = side === 'l' ? -1 : 1;
  const [rx, ry, rr] = skin === 'shell' ? (EYES[kind] ?? EYES.even).map(v => n(v * (small ? 1.18 : 1))) : [0, skin === 'line' ? 6.2 : 6.8, 0];
  const [wx, wy] = skin === 'shell' ? [rx + 2, ry + 2] : skin === 'line' ? [b === 'soft' ? 8.4 : 7.4, 8.6] : [7.8, 7.8]; // the window of the eye: lids are cut by it
  const lr = skin === 'shell' ? rx + 3.4 : 9.4;
  let ball;
  if (skin === 'line') ball = `<ellipse rx="5.6" ry="6.2" fill="var(--rf-ink)"/>` + G('gz', G('gl', C(0, 0.2, small ? 3.2 : 3.6, small ? '#07090c' : 'var(--c-d)') + (small ? '' : C(0, 0.2, 2.9, 'none', 'var(--c)', 1) + C(0, 0.2, 1.9, '#07090c') + C(-1.3, -1.3, 1.1, '#fff'))));
  else if (skin === 'shell') ball = G('gz', G('gl', (small ? '' : `<rect x="${-rx - 1.7}" y="${-ry - 1.7}" width="${2 * rx + 3.4}" height="${2 * ry + 3.4}" rx="${rr + 1.7}" fill="var(--c-e)" opacity=".2"/>`) + `<rect x="${-rx}" y="${-ry}" width="${2 * rx}" height="${2 * ry}" rx="${rr}" fill="var(--c-e)"/>` + G('core', `<rect x="${-rx * 0.5}" y="${-ry * 0.56}" width="${rx}" height="${ry * 1.12}" rx="${Math.min(rr, rx * 0.5)}" fill="${small ? '#fff' : '#fff'}" opacity="${small ? 0.9 : 0.92}"/>`)));
  else ball = C(0, 0, 7.4, '#05070a') + G('gz', G('gl', G('iris', C(0, 0, small ? 5.4 : 5, small ? 'var(--c-e)' : 'var(--c-d)') + (small ? '' : C(0, 0, 4.3, 'none', 'var(--c)', 1.3) + `<circle r="3.1" fill="none" stroke="var(--c-e)" stroke-width="1.5" stroke-dasharray=".9 .72"/>`) + C(0, 0, 2.2, '#05070a')) + C(-1.7, -1.9, small ? 1.4 : 1.2, '#fff')));
  const edge = skin === 'line' ? 'var(--c)' : skin === 'machine' ? '#10151b' : 'none';
  const lash = b === 'soft' && edge !== 'none' ? `M${-7.4 * s} ${n(0.2 - ry)}Q0 ${n(-2 - ry)} ${6.6 * s} ${n(0.6 - ry)}L${8.8 * s} ${n(-1.8 - ry)}` : `M-8 ${n(-ry)}Q0 ${n(-1.6 - ry)} 8 ${n(-ry)}`;
  const up = `<path d="M-14 -26H14V${n(0.2 - ry)}Q0 ${n(-1.4 - ry)} -14 ${n(0.2 - ry)}Z" fill="${p.lid}"/>` + (edge === 'none' ? (b !== 'soft' ? `<path d="M${n(-rx - 1)} ${n(-ry)}H${n(rx + 1)}" stroke="var(--c-d)" stroke-width="1.5"/>` : `<path d="M${-rx * s} ${n(-ry + 1)}Q0 ${n(-ry - 1.6)} ${rx * s} ${n(-ry + 0.8)}L${8.4 * s} ${n(-ry - 1.4)}" fill="none" stroke="var(--c-e)" stroke-width="1.6" stroke-linecap="round"/>`) : `<path d="${lash}" fill="none" stroke="${edge}" stroke-width="${skin === 'line' ? (b === 'soft' ? 2.4 : 2) : 1.2}" stroke-linecap="round"/>`);
  const low = `<ellipse cy="${n(ry + 12.6)}" rx="${n(lr)}" ry="10" fill="${p.lid}"/>` + (edge === 'none' ? '' : `<ellipse cy="${n(ry + 12.6)}" rx="${n(lr)}" ry="10" fill="none" stroke="${edge}" stroke-width="1.2"/>`);
  const ring = skin === 'machine' ? C(0, 0, 8, 'none', '#12171e', small ? 2 : 1.6) + (small ? '' : C(0, 0, 8.9, 'none', 'var(--st-h)', 0.6, ' opacity=".8"') + P('M-5.2 -4.6A7 7 0 0 1 -1.6 -6.8', 'none', '#fff', 0.8, ' opacity=".5"')) : '';
  return `<g transform="translate(${48 + (kind === 'long' ? 9.2 : 9.8) * s} 44)">` + G(`eye eye-${side}`, `<svg x="${-wx}" y="${-wy}" width="${2 * wx}" height="${2 * wy}" viewBox="${-wx} ${-wy} ${2 * wx} ${2 * wy}" overflow="hidden">${G('flick', ball)}${G('lo', low)}${G('up', G('upb', up))}</svg>${ring}`) + '</g>';
}
function brow(skin, side, b, p, small) {
  const s = side === 'l' ? -1 : 1;
  const w = BODY[b].brow + (small ? 0.8 : 0);
  let d;
  if (skin === 'line') d = b === 'soft' ? `<path d="M${6 * s} 1.6Q${1.5 * s} -2.6 ${-5 * s} .4" fill="none" stroke="var(--c)" stroke-width="${w}" stroke-linecap="round"/>` : `<path d="M${6.4 * s} .9L${-5.6 * s} -.3" stroke="var(--c)" stroke-width="${w}" stroke-linecap="butt"/>`;
  else {
    const fill = skin === 'machine' ? 'var(--c)' : 'var(--c-l)';
    d = b === 'soft' ? P(`M${7.4 * s} 2.4Q${2 * s} -3.8 ${-6 * s} -.8L${-5.6 * s} 1.2Q${2 * s} -.8 ${7.4 * s} 2.4Z`, fill, small ? fill : p.line, small ? 1 : 0.5) : P(`M${7.6 * s} -1.2L${-6.4 * s} -2.6L${-5.8 * s} ${b === 'strong' ? 1.8 : 1}L${7 * s} ${b === 'strong' ? 2.2 : 1.2}Z`, fill, p.line, 0.6);
  }
  return `<g transform="translate(${48 + 9.8 * s} 33.6)">` + G(`brow brow-${side}`, d) + '</g>';
}
function mouth(skin, state, y, small) {
  const d = MOUTH[state] ?? MOUTH.idle;
  const w = small ? 2.6 : 1.9;
  const ink = skin === 'line' ? 'var(--rf-ink)' : 'var(--c-i)';
  return `<g transform="translate(48 ${y})">` + G('mouth', G('ml', (skin === 'machine' ? `<path class="md" d="${d}" fill="none" stroke="#0a0d11" stroke-width="${n(w + (small ? 1.6 : 1.1))}" stroke-linejoin="round"/>` : skin === 'shell' && !small ? `<path class="md" d="${d}" fill="none" stroke="var(--c-i)" stroke-width="${w + 3}" stroke-linejoin="round" opacity=".16"/>` : '') +
    `<path class="md mi" d="${d}" stroke="${ink}" stroke-width="${w}" stroke-linejoin="round"/>`)) + '</g>';
}
/** The state's sign, in the corner: each one moves its own way. */
function signs(small) {
  const at = small ? 'translate(23 64.4) scale(.9)' : 'translate(81 13.6)';
  const S = 'stroke="var(--rf-sign)" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"';
  return `<g transform="${at}">` + G('signs', (small ? '<rect class="sg-back" x="-8" y="-8" width="16" height="16" fill="var(--rf-tile)"/>' : '') +
    G('sg sg-queued', `<circle r="6" ${S} stroke-width="2"/><path class="hand2" d="M0 0V-3.8" ${S} stroke-width="2"/>`) +
    G('sg sg-working', '<rect x="-7" y="-2" width="3.6" height="7" fill="var(--rf-sign)"/><rect x="-1.8" y="-2" width="3.6" height="7" fill="var(--rf-sign)"/><rect x="3.4" y="-2" width="3.6" height="7" fill="var(--rf-sign)"/>') +
    G('sg sg-reviewing', `<circle cx="-1" cy="-1" r="4.4" ${S} stroke-width="2.2"/><path d="M2.4 2.4L6 6" ${S}/>`) +
    G('sg sg-thinking', '<circle cx="-5" cy="5" r="1.7" fill="var(--rf-sign)"/><circle cx="-1" cy="1" r="2.4" fill="var(--rf-sign)"/><circle cx="4.4" cy="-4" r="3.6" fill="var(--rf-sign)"/>') +
    G('sg sg-planning', `<path pathLength="20" class="tree" d="M0 -3V1M-5 4V1H5V4" ${S} stroke-width="1.8"/><rect x="-2" y="-7" width="4" height="4" fill="var(--rf-sign)"/><rect x="-7" y="3.6" width="4" height="4" fill="var(--rf-sign)"/><rect x="3" y="3.6" width="4" height="4" fill="var(--rf-sign)"/>`) +
    G('sg sg-waiting', '<path d="M-2.2 -7H2.2L1.2 2H-1.2Z" fill="var(--rf-sign)"/><circle cy="5.4" r="2.1" fill="var(--rf-sign)"/>') +
    G('sg sg-done', `<path pathLength="20" class="check" d="M-6 0L-1.6 4.6L6.4 -5" ${S} stroke-width="3.2"/>`) +
    G('sg sg-failed', `<path d="M-5 -5L5 5M5 -5L-5 5" ${S} stroke-width="3.2"/>`) +
    G('sg sg-offline', `<path d="M-3.6 -3.6A5.4 5.4 0 1 0 3.6 -3.6M0 -7V-1" ${S} stroke-width="2"/>`)) + '</g>';
}
function hand(skin, p) {
  const f = skin === 'machine' ? 'var(--st-l)' : skin === 'shell' ? 'var(--c-l)' : 'var(--rf-in)';
  const s = skin === 'line' ? 'var(--c)' : '#0a0d11';
  const w = skin === 'line' ? 2.2 : skin === 'machine' ? 1 : 1.4;
  const finger = (x, y, h) => `<rect x="${x}" y="${y}" width="4" height="${h}" rx="1.9" fill="${f}" stroke="${s}" stroke-width="${w}"/>`;
  return G('hand', G('wave', P('M72.6 76H81.4L80.4 100H73.6Z', skin === 'line' ? f : p.dark, s, w) + finger(70.4, 55.6, 12) + finger(75, 53.4, 14) + finger(79.6, 55.6, 12) + P('M70 63.4H84V71.6Q84 76.4 79.4 76.4H74.6Q70 76.4 70 71.6Z', f, s, w) + P('M70 69.4L65.6 65.4', 'none', s, 4.6) + P('M70 69.4L65.6 65.4', 'none', f === 'var(--rf-in)' ? 'var(--c)' : f, 2.6)));
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const hash = s => [...String(s)].reduce((x, c) => (x * 31 + c.charCodeAt(0)) % 997, 7);

/** The portrait of an agent ({ id, color, look: { features, bot: { head, kit } } }) in a state, at a size in pixels. */
export function portrait(skin, agent, state = 'idle', size = 48, label = '') {
  const st = STATES.includes(state) ? state : 'idle';
  const b = BODY[agent?.look?.features] ? agent.look.features : 'neutral';
  const bot = agent?.look?.bot ?? {};
  const h = HEADS[bot.head] ?? HEADS.even;
  const small = size < 44;
  const p = paint(skin, small);
  const kit = KIT[bot.kit]?.(p, skin, h) ?? {};
  const [nx, nw] = BODY[b].neck;
  const color = /^#[0-9a-f]{6}$/i.test(agent?.color ?? '') ? agent.color : '#8a93a0';
  const mouthY = bot.kit === 'butler' ? 62.2 : 59.6;
  let body, neck, head;
  if (skin === 'line') {
    body = P(BODY[b].shoulders, p.fill, p.line, p.sw) + (small ? '' : P('M37 77L48 88L59 77M48 88V97', 'none', 'var(--c)', 1.1, ' opacity=".6"') + P(b === 'soft' ? 'M27 97V90M69 97V90' : 'M22 97V88M74 97V88', 'none', 'var(--c)', 1.1, ' opacity=".6"') + `<rect class="led" x="52" y="90" width="7" height="2.2" fill="var(--rf-sign)"/>`);
    neck = P(`M${nx} 62V77M${nx + nw} 62V77`, 'none', 'var(--c)', p.sw) + (small ? '' : P(`M${nx + 1} 69.6H${nx + nw - 1}M${nx + 1} 72.8H${nx + nw - 1}`, 'none', 'var(--c)', 1.1, ' opacity=".6"'));
    head = P(outline(h), p.fill, p.line, p.sw) + (small ? '' : P(`M${n(48 - h.w + 1)} 49.6L34 53.4V59L38.4 ${h.chin - 2}M${n(48 + h.w - 1)} 49.6L62 53.4V59L57.6 ${h.chin - 2}`, 'none', 'var(--c)', 1.1, ' opacity=".6"') + C(29.6, 47, 0.9, 'var(--c)') + C(66.4, 47, 0.9, 'var(--c)'));
  } else if (skin === 'shell') {
    body = P(BODY[b].shoulders, 'var(--c-d)', p.line, p.sw) + P(BODY[b].shade, 'rgba(4,6,9,.34)') + P('M36 77L48 90L60 77', 'none', 'var(--c-l)', 1.6) + (small ? '' : P(b === 'strong' ? 'M9.6 93C10.4 84.6 19 79.4 33 76.6' : 'M20.6 93C21.4 86.4 28 81 39 78.8', 'none', 'var(--c-l)', 1.4, ' opacity=".6"') + P(b === 'soft' ? 'M27 97V91M69 97V91' : 'M22 97V89M74 97V89', 'none', 'var(--c-x)', 1.4) + `<rect class="led" x="54" y="89.6" width="7" height="2.4" fill="var(--rf-sign)"/>`) + (small ? '' : P('M48 90V97', 'none', p.line, 1.2));
    neck = P(`M${nx} 60H${nx + nw}V78H${nx}Z`, '#151a21', p.line, p.sw) + (small ? '' : P(`M${nx} 69.8H${nx + nw}M${nx} 73H${nx + nw}`, 'none', '#39434f', 1.2));
    head = P(outline(h), p.fill, p.line, p.sw) + P(outline(h, 0, true), 'var(--c-d)', 'none', 0, ' opacity=".62"') + (small ? '' : P(`M${n(48 - h.w + 2)} 41C${n(48 - h.w + 3)} 31 ${n(48 - h.wTop + 4)} ${h.top + 2} 46 ${h.top + 2}`, 'none', 'var(--c-l)', 1.8, ' opacity=".85"')) +
      P(outline({ ...h, top: h.top + 7.4, chin: h.chin - 3.4, w: h.w - 3.4, wTop: h.wTop + 1, wJaw: h.wJaw - 2 }), '#080b0f', 'var(--c-x)', 1.4) + (small ? '' : P('M33 37C35 33.6 39 32 43 31.4L34.6 47C33 44 32.6 40 33 37Z', '#fff', 'none', 0, ' opacity=".06"'));
  } else {
    const w = h.w, crest = bot.kit && bot.kit !== 'butler'; // headgear covers the top of the skull
    const collar = bot.kit === 'butler' ? '' : P('M37.4 77.6L48 89L58.6 77.6', 'none', 'var(--c)', small ? 2.4 : 1.8);
    body = P(BODY[b].shoulders, 'var(--st-b)', p.line, p.sw) + P(BODY[b].shade, 'rgba(4,6,9,.3)') + collar + (small ? '' : P(b === 'soft' ? 'M21 92C22.4 86.4 29 81.6 39.6 79.6' : b === 'strong' ? 'M10 92C11.4 84.6 20 79.6 33 77.4' : 'M15.4 92C16.6 85.6 24 80.6 36 78.2', 'none', 'var(--st-h)', 0.9, ' opacity=".55"') +
      P(b === 'soft' ? 'M28 97V91.4Q28 89.6 30 89.4M68 97V91.4Q68 89.6 66 89.4' : 'M23 97V90.4Q23 88.6 25 88.4M73 97V90.4Q73 88.6 71 88.4', 'none', 'var(--st-d)', 0.9) + P('M48 90.4V97', 'none', 'var(--st-d)', 0.9) + `<rect class="led" x="53.4" y="90.6" width="6.6" height="1.8" fill="var(--rf-sign)"/>`);
    neck = G('piston', P(`M${nx + 0.6} 60V77M${nx + nw - 0.6} 60V77`, 'none', p.line, 3.6) + P(`M${nx + 0.6} 60V77M${nx + nw - 0.6} 60V77`, 'none', 'var(--st-h)', 2.2)) + P(`M${nx + 2.6} 60H${nx + nw - 2.6}V78H${nx + 2.6}Z`, '#141a22', p.line, small ? 1 : 0.7) + (small ? '' : P(`M${nx + 3.6} 69.4H${nx + nw - 3.6}M${nx + 3.6} 71.8H${nx + nw - 3.6}M${nx + 3.6} 74.2H${nx + nw - 3.6}`, 'none', 'var(--st-d)', 1)) + P(`M${nx - 1.4} 76.4H${nx + nw + 1.4}`, 'none', p.line, 3.4) + P(`M${nx - 1.2} 76.4H${nx + nw + 1.2}`, 'none', 'var(--st-d)', 1.8);
    const skull = `M${n(48 - w + 0.5)} 39C${n(48 - w + 1.6)} 27 ${n(48 - h.wTop)} ${h.top + 0.5} 48 ${h.top + 0.5}S${n(48 + w - 1.6)} 27 ${n(48 + w - 0.5)} 39C${n(48 + w - 7)} 32.6 57 31 48 31S${n(48 - w + 7)} 32.6 ${n(48 - w + 0.5)} 39Z`;
    const dim = `M${n(48 + w * 0.46)} ${h.top + 3}C${n(48 + w * 0.9)} ${h.top + 6} ${48 + w - 0.5} ${n(h.top + (h.mid - h.top) * 0.6)} ${48 + w - 0.5} ${h.mid}C${48 + w - 0.5} ${n(h.mid + (h.chin - h.mid) * 0.42)} ${48 + h.wJaw - 0.5} ${h.chin - 0.5} ${48 + h.wChin - 0.5} ${h.chin - 0.5}C${n(48 + w * 0.6)} ${h.chin - 8} ${n(48 + w * 0.86)} ${h.mid + 4} ${n(48 + w * 0.46)} ${h.top + 3}Z`;
    head = P(outline(h), 'var(--st)', p.line, p.sw) + (crest ? '' : P(skull, 'var(--st-l)', p.line, small ? 0 : 0.7) + (small ? '' : P(`M${n(48 - w + 4.4)} 33C${n(48 - w + 6)} 27 ${n(48 - h.wTop + 5)} ${h.top + 3} 45 ${h.top + 2.6}`, 'none', 'var(--st-h)', 1.1)) + P(`M48 ${h.top + 1.2}V30.4`, 'none', 'var(--c)', small ? 3 : 2)) +
      G('jawp', P(jaw(h, 53.8, 0.3), 'var(--st-j)', p.line, small ? 0.8 : 0.8) + (small ? '' : P(`M${n(48 - w + 5)} 56.4Q48 59.2 ${n(48 + w - 5)} 56.4`, 'none', 'var(--st-h)', 0.7, ' opacity=".5"') + C(n(48 - w * 0.66), 60.6, 0.8, 'var(--st-d)') + C(n(48 + w * 0.66), 60.6, 0.8, 'var(--st-d)'))) + P(dim, '#05070a', 'none', 0, ' opacity=".2"') + (small ? '' : P('M48 47.4V52.4M45.8 50V52.4M50.2 50V52.4', 'none', 'var(--st-d)', 0.8));
  }
  const ear = s => { const x = 48 + s * (h.w + 1.4); return skin === 'line' ? P(`M${x - 2} 40H${x + 2}V50H${x - 2}Z`, p.fill, 'var(--c)', 1.8) : P(`M${x - 2.6} 38.6H${x + 2.6}V51H${x - 2.6}Z`, skin === 'machine' ? 'var(--st-d)' : 'var(--c-d)', p.line, skin === 'machine' ? 0.8 : 1) + `<rect class="led" x="${x - 1}" y="41.4" width="2" height="6.8" fill="var(--rf-sign)"/>`; };
  const ears = bot.kit === 'comms' || bot.kit === 'phones' ? '' : ear(-1) + ear(1);
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"';
  return `<svg class="rf rf-${skin}${small ? ' rf-small' : ''}" data-s="${st}" viewBox="${small ? '15 6 66 66' : '0 0 96 96'}" width="${size}" height="${size}" style="--c:${color};--d:${-(hash(agent?.id ?? color) % 60) / 10}s" ${a11y}>` +
    `<rect class="rf-tile" x="${small ? 15 : 0}" y="${small ? 6 : 0}" width="${small ? 66 : 96}" height="${small ? 66 : 96}"/>` +
    G('lean', G('breath', (skin === 'machine' ? G('neck', neck) + body + (kit.body ?? '') : body + (kit.body ?? '') + G('neck', neck)) + G('head', G('hl', (kit.back ?? '') + ears + G('hm', head + (kit.jaw ?? '') +
      G('feat', eye(skin, 'l', b, p, small, bot.head) + eye(skin, 'r', b, p, small, bot.head) + (kit.face ?? '') + brow(skin, 'l', b, p, small) + brow(skin, 'r', b, p, small) + mouth(skin, st, mouthY, small)) + G('scan', P('M33 0H63', 'none', 'var(--rf-sign)', 2)) + (kit.front ?? '')) + (kit.front2 ?? ''))) + hand(skin, p))) +
    signs(small) +
    `<rect class="rf-frame" x="${small ? 16 : 0.75}" y="${small ? 7 : 0.75}" width="${small ? 64 : 94.5}" height="${small ? 64 : 94.5}"/></svg>`;
}
/** Changes the state of a portrait already on the page, so the passage is seen. */
export function setState(svg, state) {
  if (svg.dataset.s === state) return;
  svg.dataset.s = state;
  for (const m of svg.querySelectorAll('.md')) m.setAttribute('d', mouthOf(state));
  svg.classList.remove('swap'); void svg.getBoundingClientRect(); svg.classList.add('swap');
}
