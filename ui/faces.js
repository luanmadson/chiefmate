// The portraits of the crew: a precision machine, a steel bust with lens eyes, lids, brows and a mouth, on a dark tile.
// Who it is comes from the agent's look (ui/looks.js): the head, the kit it wears, its color and, only when declared, its
// features. The pose and the sign in the corner follow what the agent is doing; the movement is CSS over data-s (the
// state), in ui/style.css ("Portraits"). Grid of 96; the head is centered on x = 48 and the eyes on y = 44.
import { lookOf } from './looks.js';

export const STATES = ['idle', 'still', 'queued', 'working', 'reviewing', 'thinking', 'planning', 'waiting', 'done', 'failed', 'offline'];
const SMALL = 44; // below it, a closer crop with fewer details

// Every mouth has the same commands, so one turns into another (CSS transition of d; a browser without it just swaps).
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

// Head shapes: the top, the middle and the chin, and the half widths at the middle, the top, the jaw and the chin.
const HEADS = {
  square: { top: 22, mid: 43, chin: 67, w: 21.6, wTop: 17, wJaw: 21, wChin: 9 },
  broad: { top: 22, mid: 44, chin: 67, w: 22.4, wTop: 15, wJaw: 19.5, wChin: 7 },
  long: { top: 19, mid: 42, chin: 69, w: 19.2, wTop: 15, wJaw: 17.5, wChin: 8 },
  oval: { top: 22, mid: 42, chin: 68, w: 20, wTop: 15, wJaw: 11, wChin: 3 },
  round: { top: 23, mid: 43, chin: 67, w: 21.6, wTop: 15, wJaw: 13.5, wChin: 3 },
  even: { top: 22, mid: 44, chin: 67, w: 21.4, wTop: 14.5, wJaw: 15, wChin: 5 },
};
// The declared features change only the shoulders, the neck, the brows and the corner of the lids; neutral is between.
const BODY = {
  strong: { shade: 'M48 74.5H63C79 77 90 83 90 97H48Z', shoulders: 'M6 97C6 83 17 77 33 74.5H63C79 77 90 83 90 97Z', neck: [39, 18], brow: 3.4, glint: 'M10 92C11.4 84.6 20 79.6 33 77.4', seam: 'M23 97V90.4Q23 88.6 25 88.4M73 97V90.4Q73 88.6 71 88.4' },
  soft: { shade: 'M48 77H57C70 80 78 86 78 97H48Z', shoulders: 'M18 97C18 86 26 80 39 77H57C70 80 78 86 78 97Z', neck: [42.4, 11.2], brow: 2.1, glint: 'M21 92C22.4 86.4 29 81.6 39.6 79.6', seam: 'M28 97V91.4Q28 89.6 30 89.4M68 97V91.4Q68 89.6 66 89.4' },
  neutral: { shade: 'M48 75.5H60C75 78 84 84 84 97H48Z', shoulders: 'M12 97C12 84 21 78 36 75.5H60C75 78 84 84 84 97Z', neck: [41, 14], brow: 2.7, glint: 'M15.4 92C16.6 85.6 24 80.6 36 78.2', seam: 'M23 97V90.4Q23 88.6 25 88.4M73 97V90.4Q73 88.6 71 88.4' },
};
// The kits that cover the top of the head, and those whose own ear pieces take the ears' place.
const HATS = new Set(['cap', 'comms', 'loupe', 'pen', 'hardhat', 'beret', 'phones', 'bowler']);
const EARLESS = new Set(['comms', 'phones', 'headphones']);

const n = v => Math.round(v * 100) / 100;
// Declared soft features: a swept shell that frames the head down to the jaw, and its fringe where no hat covers it
const SHELL = 'M48 16C25 16 20 32 21 49C21.6 60 25 67 32 69L36 46V30H60V46L64 69C71 67 74.4 60 75 49C76 32 71 16 48 16Z';
const FRINGE = 'M25.8 40C25 25 36 17.6 48 17.6S71 25 70.2 40C67 32 60 27.4 51 26C45 32 34 33.6 25.8 40Z';
const LINE = '#090c10';
const P = (d, fill, stroke = 'none', sw = 0, more = '') => `<path d="${d}" fill="${fill}"${sw ? ` stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"` : ''}${more}/>`;
const C = (x, y, r, fill, stroke = 'none', sw = 0, more = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${sw ? ` stroke="${stroke}" stroke-width="${sw}"` : ''}${more}/>`;
const G = (cls, inner) => `<g class="${cls}">${inner}</g>`;

/** The head's outline. */
function outline(h) {
  const c = 48, { top, chin, w, wTop: wt, wJaw: wj, mid: m } = h, wc = Math.max(1, h.wChin);
  return `M${c} ${n(top)}C${n(c + wt)} ${n(top)} ${n(c + w)} ${n(top + (m - top) * 0.42)} ${n(c + w)} ${m}C${n(c + w)} ${n(m + (chin - m) * 0.42)} ${n(c + wj)} ${n(chin)} ${n(c + wc)} ${n(chin)}` +
    `H${n(c - wc)}C${n(c - wj)} ${n(chin)} ${n(c - w)} ${n(m + (chin - m) * 0.42)} ${n(c - w)} ${m}C${n(c - w)} ${n(top + (m - top) * 0.42)} ${n(c - wt)} ${n(top)} ${c} ${n(top)}Z`;
}
/** The lower part of the face from the height y: the jaw plate, or a beard plate. */
function jaw(h, y, i = 0) {
  const c = 48, w = h.w - i, chin = h.chin - i, wj = h.wJaw - i, wc = Math.max(1, h.wChin - i * 0.5), t = (y - h.mid) / (h.chin - h.mid), x = w - (w - wj * 0.86) * t * t * 0.7;
  return `M${n(c - x)} ${y}Q${c} ${y + 3} ${n(c + x)} ${y}C${n(c + x * 0.97)} ${n(y + (chin - y) * 0.55)} ${n(c + wj)} ${n(chin)} ${n(c + wc)} ${n(chin)}H${n(c - wc)}C${n(c - wj)} ${n(chin)} ${n(c - x * 0.97)} ${n(y + (chin - y) * 0.55)} ${n(c - x)} ${y}Z`;
}

// What each kit adds, by layer: back (behind the head), jaw, face (over the features), front (over the head), front2
// (over everything) and body (on the chest). Pieces that move have an "acc-" class (ui/style.css).
const SW = small => (small ? 1.5 : 0.9);
const KIT = {
  // The officer's cap: it tips, slips and is thrown up a little
  cap: s => ({ front: G('acc-cap', P('M30 22C21 19 21 11 34 8.4Q48 5 62 8.4C75 11 75 19 66 22Z', 'var(--c)', LINE, SW(s)) + P('M48 6.7Q55 6.7 62 8.4C75 11 75 19 66 22H48Z', 'var(--c-d)') + P('M29 21.4H67L68.4 27.6H27.6Z', '#1c2430', LINE, SW(s)) + P('M27.6 27.6H68.4C65 34 31 34 27.6 27.6Z', 'var(--c)', LINE, SW(s)) + P('M48 11.2L51.4 15.2L48 19.2L44.6 15.2Z', '#f6e2b0')),
    body: P('M12 82.5L24 78.6M15 87.5L27 83.4M84 82.5L72 78.6M81 87.5L69 83.4', 'none', '#e8c77a', 2.2) }),
  // A headset with a boom that swings to the mouth, and a swept shell around the head
  comms: s => ({ back: P(SHELL, 'var(--c-d)', LINE, SW(s)) + P('M21.6 53.4L34 56M22.6 60.6L33 62.4M74.4 53.4L62 56M73.4 60.6L63 62.4', 'none', LINE, 1.2) + P('M24.6 46.6L28 46M24.4 50L28 49.4', 'none', 'var(--c-l)', 1.2, ' opacity=".7"'),
    front: P(FRINGE, 'var(--c)', LINE, SW(s)) + P('M51 26L53.4 17.8M33.6 33.6L30.4 27', 'none', LINE, 1) + P('M33 26C37 21.6 43 20 49 20', 'none', 'var(--c-l)', 1.4) + G('acc-antenna', P('M73 41V22', 'none', 'var(--st-h)', 2) + C(73, 20, 2.6, 'var(--f-sign)')) + G('acc-boom', P('M72.4 49C72 60 66 64.4 57 63.6', 'none', 'var(--st-h)', 2) + C(56, 63.4, 2.4, '#f1f3f6')) + C(72.6, 46.5, 5.2, '#1b222c', 'var(--st-h)', 1.8) }),
  // A loupe on an arm: parked on the forehead, it comes down over the eye to review. A round sensor on top
  loupe: s => ({ back: C(48, 14.6, 7.4, 'var(--c-d)', LINE, SW(s)) + P('M41 12Q48 16 55 12', 'none', 'var(--c-l)', 1.2, ' opacity=".7"') + G('acc-sensor', C(48, 13.8, 2.6, '#05070a', 'var(--c-l)', 1.4) + C(48, 13.8, 1.2, 'var(--f-sign)')),
    front: P('M28.2 36C30 26 38 21.4 48 21.4S66 26 67.8 36C62 29.6 55 27.6 48 27.6S34 29.6 28.2 36Z', 'var(--c)', LINE, SW(s)) + P('M48 21.4V27.6M37.6 24.6L39.6 29', 'none', LINE, 1.2) + G('acc-loupe', P('M70.6 37L64 41', 'none', '#d8dee6', 2.6) + C(57.4, 44, 9, 'rgba(255,255,255,.07)', '#e6ebf2', 2.4) + P('M52.4 40.4A7 7 0 0 1 56.6 37.6', 'none', '#fff', 1.3, ' opacity=".8"')) + C(70.6, 37, 2.6, '#e6ebf2') }),
  // Bow tie, moustache plate and a desk bell that rings
  butler: s => ({ back: G('acc-bell', P('M40.6 16.6A7.4 7.4 0 0 1 55.4 16.6Z', 'var(--c)', LINE, SW(s)) + P('M39 17.8H57', 'none', '#e6ebf2', 2) + C(48, 7.4, 2, '#e6ebf2')),
    face: G('acc-stache', P('M48 52.2C44.4 50 38.4 52 35 58C40.4 58.6 45.4 57.8 48 55.4C50.6 57.8 55.6 58.6 61 58C57.6 52 51.6 50 48 52.2Z', 'color-mix(in srgb,var(--c) 22%,#e6ebf2)', LINE, 0.7) + (s ? '' : P('M48 55.4V52.6M44 56.6L41.4 53.6M52 56.6L54.6 53.6', 'none', 'var(--st-d)', 0.7))),
    body: G('acc-bow', P('M48 82L37 75.4V88.6ZM48 82L59 75.4V88.6Z', 'var(--c)', 'var(--c-l)', 1.2) + C(48, 82, 2.8, 'var(--c-l)')) }),
  // Square glasses that slide, a swept crest, a jaw plate, and the pen behind the ear, which comes out to write
  pen: (s, h) => ({ back: G('acc-fins', [[34, 17.4], [44.8, 14.6], [55.6, 17.4]].map(([x, y]) => P(`M${x} 30V${y}H${x + 6.4}V30Z`, 'var(--c-d)', LINE, SW(s))).join('')),
    front: P('M27 37C26 27 34 21.4 48 21.4S70 27 69 37C63 31.6 56 30 48 30S33 31.6 27 37Z', 'var(--c)', LINE, SW(s)) + P('M31.4 29.4C34.4 25.6 39.6 23.8 45 23.4', 'none', 'var(--c-l)', 1.4) + P('M41 30.6L39.8 23M55 30.6L56.2 23', 'none', LINE, 1.2),
    jaw: P(jaw(h, 53.6, 0.4), 'var(--c-d)', LINE, SW(s)),
    face: G('acc-glasses', '<g fill="none" stroke="#dfe5ee" stroke-width="1.9"><rect x="30.2" y="36.6" width="16" height="13.6" rx="1.6"/><rect x="49.8" y="36.6" width="16" height="13.6" rx="1.6"/><path d="M46.2 41h3.6M30.2 41l-4-1M65.8 41l4-1"/></g>'),
    front2: G('acc-pen', P('M69.2 46L80 20L83.4 21.4L72.6 47.4L69.6 50Z', '#e6ebf2', '#10141a', 1.6) + P('M69.2 46L72.6 47.4L69.6 50Z', 'var(--c)') + P('M79 22.6L82.6 24', 'none', 'var(--c)', 1.6)) }),
  hardhat: s => ({ front: G('acc-cap', P('M27.4 29C26 10 70 10 68.6 29Z', 'var(--c)', LINE, SW(s)) + P('M23 29.4H73', 'none', 'var(--st-h)', 3.4) + P('M48 14.8V24', 'none', 'var(--st-h)', 3)) }),
  beret: s => ({ front: G('acc-cap', P('M25 30C22 16 58 8 72 22C68 30 38 32 25 30Z', 'var(--c)', LINE, SW(s)) + P('M60 13L63 8.6', 'none', 'var(--st-h)', 2.4)) }),
  // A headset with a mic boom
  phones: () => ({ front: P('M25.4 44C25.4 12 70.6 12 70.6 44', 'none', 'var(--st-h)', 3) + P('M21.4 39H27.4V52H21.4ZM68.6 39H74.6V52H68.6Z', 'var(--c)', LINE, 1.8) + G('acc-boom', P('M24 51C25 61 32 64.4 40 63.4', 'none', 'var(--st-h)', 2)) }),
  // Work goggles on a band, up on the forehead; they come down over the eyes to work
  goggles: s => ({ front: P('M26.4 30.4Q48 24.6 69.6 30.4', 'none', LINE, 4.2) + P('M26.4 30.4Q48 24.6 69.6 30.4', 'none', 'var(--c-d)', 2.6) + G('acc-goggles', [38.2, 57.8].map(x => C(x, 27, 6.4, '#1b222c', LINE, SW(s)) + C(x, 27, 4.6, 'color-mix(in srgb,var(--c-e) 30%,transparent)', 'var(--c)', 1.6) + (s ? '' : P(`M${x - 2.8} 25.2A3.4 3.4 0 0 1 ${x - 0.4} 23.4`, 'none', '#fff', 0.9, ' opacity=".7"'))).join('') + P('M44.6 27H51.4', 'none', 'var(--c)', 2)) }),
  // An eyeshade: a band and a tinted brim over the brows, that tips up to think
  visor: s => ({ front: G('acc-visor', P('M26.6 30.6Q48 25.4 69.4 30.6', 'none', 'var(--c-d)', 2.8) + P('M24.4 31.4Q48 24.8 71.6 31.4L67.4 37.2Q48 32.4 28.6 37.2Z', 'color-mix(in srgb,var(--c) 62%,transparent)', LINE, SW(s)) + P('M30 35.4Q48 31 66 35.4', 'none', 'var(--c-l)', 0.9, ' opacity=".7"')) }),
  // A monocle over the right eye, on a chain to the collar; it drops when things go wrong
  monocle: () => ({ face: G('acc-monocle', C(57.8, 44, 10, 'rgba(255,255,255,.05)', '#e6ebf2', 1.8) + P('M64.8 51.2Q70 60 64 74', 'none', 'var(--c-l)', 1, ' stroke-dasharray="1.6 1.2"')) }),
  // A scarf wound at the neck, its end on the chest
  scarf: s => ({ body: G('acc-scarf', P('M34.6 75.4Q48 85 61.4 75.4L63.6 80.8Q48 91 32.4 80.8Z', 'var(--c)', LINE, SW(s)) + P('M53 84.6L58.6 97H66L59.4 83.4Z', 'var(--c-d)', LINE, SW(s)) + (s ? '' : P('M36.6 79.6Q48 86.6 59.4 79.6', 'none', 'var(--c-l)', 0.9, ' opacity=".6"'))) }),
  // Big closed headphones
  headphones: s => ({ front: P('M24.4 42C23.4 10 72.6 10 71.6 42', 'none', LINE, 5) + P('M24.4 42C23.4 10 72.6 10 71.6 42', 'none', 'var(--st-h)', 3) + G('acc-cups', `<rect x="18.4" y="35.4" width="10" height="19" rx="3.6" fill="var(--c)" stroke="${LINE}" stroke-width="${SW(s)}"/><rect x="67.6" y="35.4" width="10" height="19" rx="3.6" fill="var(--c)" stroke="${LINE}" stroke-width="${SW(s)}"/>` + (s ? '' : P('M21.4 39.4V50.4M74.6 39.4V50.4', 'none', 'var(--c-l)', 1, ' opacity=".7"'))) }),
  // A necktie and a pin on the lapel
  tie: s => ({ body: G('acc-tie', P('M45 77.2H51L50.2 81.8H45.8Z', 'var(--c)', LINE, SW(s)) + P('M45.8 81.8H50.2L52.8 93.2L48 97.4L43.2 93.2Z', 'var(--c)', LINE, SW(s)) + (s ? '' : P('M46.4 86L51 84.4M45.4 90.6L51.8 88.4', 'none', 'var(--c-d)', 0.9))) + C(66, 84.4, s ? 2.2 : 1.6, 'var(--c-l)', LINE, 0.6) }),
  // Round reading glasses low on the face, and a beard plate at the chin
  scholar: (s, h) => ({ jaw: P(jaw(h, 58.4, 0.4), 'var(--c-d)', LINE, SW(s)) + (s ? '' : P('M42 63V66M48 63.6V67M54 63V66', 'none', 'var(--st-d)', 0.8)),
    face: G('acc-glasses', '<g fill="none" stroke="#dfe5ee" stroke-width="1.6"><path d="M29.4 44.6A8.8 8.8 0 0 0 47 44.6M49 44.6A8.8 8.8 0 0 0 66.6 44.6"/><path d="M29.4 44.6H47M49 44.6H66.6" stroke-width="1"/><path d="M47 44.2Q48 42.8 49 44.2M29.4 44.6l-3-2.2M66.6 44.6l3-2.2"/></g>') }),
  // A bowler hat with a band in the agent's color
  bowler: s => ({ front: G('acc-cap', P('M32.6 25C31.6 8.4 64.4 8.4 63.4 25Z', '#1a2029', LINE, SW(s)) + P('M32.8 21.4H63.2V25H32.8Z', 'var(--c)', LINE, SW(s) * 0.7) + P('M23.6 26.4Q48 20.4 72.4 26.4Q74 29.6 70 29.2Q48 24.6 26 29.2Q22 29.6 23.6 26.4Z', '#1a2029', LINE, SW(s)) + (s ? '' : P('M38 12.6Q43 10.4 48 10.4', 'none', 'var(--st-h)', 1, ' opacity=".6"'))) }),
};

/** One eye. The lids are plates of the face's own color, cut by the small window of the eye: no clip and no id. */
function eye(side, b, small, kind) {
  const s = side === 'l' ? -1 : 1;
  const ry = 6.8, w = 7.8, lr = 9.4;
  const ball = C(0, 0, 7.4, '#05070a') + G('gz', G('gl', G('iris', C(0, 0, small ? 5.4 : 5, small ? 'var(--c-e)' : 'var(--c-d)') + (small ? '' : C(0, 0, 4.3, 'none', 'var(--c)', 1.3) + '<circle r="3.1" fill="none" stroke="var(--c-e)" stroke-width="1.5" stroke-dasharray=".9 .72"/>') + C(0, 0, 2.2, '#05070a')) + C(-1.7, -1.9, small ? 1.4 : 1.2, '#fff')));
  const edge = '#10151b';
  const lash = b === 'soft' ? `M${-7.4 * s} ${n(0.2 - ry)}Q0 ${n(-2 - ry)} ${6.6 * s} ${n(0.6 - ry)}L${8.8 * s} ${n(-1.8 - ry)}` : `M-8 ${n(-ry)}Q0 ${n(-1.6 - ry)} 8 ${n(-ry)}`;
  const up = `<path d="M-14 -26H14V${n(0.2 - ry)}Q0 ${n(-1.4 - ry)} -14 ${n(0.2 - ry)}Z" fill="var(--st)"/><path d="${lash}" fill="none" stroke="${edge}" stroke-width="${b === 'soft' ? 1.8 : 1.2}" stroke-linecap="round"/>`;
  const low = `<ellipse cy="${n(ry + 12.6)}" rx="${lr}" ry="10" fill="var(--st)"/><ellipse cy="${n(ry + 12.6)}" rx="${lr}" ry="10" fill="none" stroke="${edge}" stroke-width="1.2"/>`;
  const ring = C(0, 0, 8, 'none', '#12171e', small ? 2 : 1.6) + (small ? '' : C(0, 0, 8.9, 'none', 'var(--st-h)', 0.6, ' opacity=".8"') + P('M-5.2 -4.6A7 7 0 0 1 -1.6 -6.8', 'none', '#fff', 0.8, ' opacity=".5"'));
  // Declared soft features: lashes at the outer corner of the rim
  const lashes = b === 'soft' ? P(`M${5.4 * s} -6.2L${9.6 * s} -9.6M${7.4 * s} -4L${11.4 * s} -6.2`, 'none', LINE, small ? 2.2 : 1.5) : '';
  return `<g transform="translate(${48 + (kind === 'long' ? 9.2 : 9.8) * s} 44)">` + G(`eye eye-${side}`, `<svg x="${-w}" y="${-w}" width="${2 * w}" height="${2 * w}" viewBox="${-w} ${-w} ${2 * w} ${2 * w}" overflow="hidden">${G('flick', ball)}${G('lo', low)}${G('up', G('upb', up))}</svg>${ring}${lashes}`) + '</g>';
}
function brow(side, b, small) {
  const s = side === 'l' ? -1 : 1;
  const d = b === 'soft'
    ? P(`M${7.4 * s} 2.4Q${2 * s} -3.8 ${-6 * s} -.8L${-5.6 * s} 1.2Q${2 * s} -.8 ${7.4 * s} 2.4Z`, 'var(--c)', small ? 'var(--c)' : LINE, small ? 1 : 0.5)
    : P(`M${7.6 * s} -1.2L${-6.4 * s} -2.6L${-5.8 * s} ${b === 'strong' ? 1.8 : 1}L${7 * s} ${b === 'strong' ? 2.2 : 1.2}Z`, 'var(--c)', LINE, 0.6);
  return `<g transform="translate(${48 + 9.8 * s} 33.6)">` + G(`brow brow-${side}`, d) + '</g>';
}
function mouth(state, y, small, b) {
  const d = MOUTH[state];
  const w = small ? 2.6 : 1.9;
  return `<g transform="translate(48 ${y})">` + G('mouth', G('ml', `<path class="md" d="${d}" fill="none" stroke="#0a0d11" stroke-width="${n(w + (small ? 1.6 : 1.1))}" stroke-linejoin="round"/>` +
    `<path class="md mi" d="${d}" stroke="${b === 'soft' ? 'var(--c-l)' : 'var(--c-i)'}" stroke-width="${w}" stroke-linejoin="round"/>`)) + '</g>';
}
/** The state's sign, in the corner: each one moves its own way. */
function signs(small) {
  const at = small ? 'translate(23 64.4) scale(.9)' : 'translate(81 13.6)';
  const S = 'stroke="var(--f-sign)" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"';
  const R = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="var(--f-sign)"/>`;
  return `<g transform="${at}">` + G('signs', (small ? '<rect class="sg-back" x="-8" y="-8" width="16" height="16" fill="var(--f-tile)"/>' : '') +
    G('sg sg-queued', `<circle r="6" ${S} stroke-width="2"/><path class="hand2" d="M0 0V-3.8" ${S} stroke-width="2"/>`) +
    G('sg sg-working', R(-7, -2, 3.6, 7) + R(-1.8, -2, 3.6, 7) + R(3.4, -2, 3.6, 7)) +
    G('sg sg-reviewing', `<circle cx="-1" cy="-1" r="4.4" ${S} stroke-width="2.2"/><path d="M2.4 2.4L6 6" ${S}/>`) +
    G('sg sg-thinking', C(-5, 5, 1.7, 'var(--f-sign)') + C(-1, 1, 2.4, 'var(--f-sign)') + C(4.4, -4, 3.6, 'var(--f-sign)')) +
    G('sg sg-planning', `<path d="M0 -3V1M-5 4V1H5V4" ${S} stroke-width="1.8"/>` + R(-2, -7, 4, 4) + R(-7, 3.6, 4, 4) + R(3, 3.6, 4, 4)) +
    G('sg sg-waiting', '<path d="M-2.2 -7H2.2L1.2 2H-1.2Z" fill="var(--f-sign)"/>' + C(0, 5.4, 2.1, 'var(--f-sign)')) +
    G('sg sg-done', `<path pathLength="20" class="check" d="M-6 0L-1.6 4.6L6.4 -5" ${S} stroke-width="3.2"/>`) +
    G('sg sg-failed', `<path d="M-5 -5L5 5M5 -5L-5 5" ${S} stroke-width="3.2"/>`) +
    G('sg sg-offline', `<path d="M-3.6 -3.6A5.4 5.4 0 1 0 3.6 -3.6M0 -7V-1" ${S} stroke-width="2"/>`)) + '</g>';
}
/** The raised hand of an agent waiting for the owner. */
function hand() {
  const f = 'var(--st-l)', s = '#0a0d11', w = 1;
  const finger = (x, y, h) => `<rect x="${x}" y="${y}" width="4" height="${h}" rx="1.9" fill="${f}" stroke="${s}" stroke-width="${w}"/>`;
  return G('hand', G('wave', P('M72.6 76H81.4L80.4 100H73.6Z', 'var(--st-d)', s, w) + finger(70.4, 55.6, 12) + finger(75, 53.4, 14) + finger(79.6, 55.6, 12) + P('M70 63.4H84V71.6Q84 76.4 79.4 76.4H74.6Q70 76.4 70 71.6Z', f, s, w) + P('M70 69.4L65.6 65.4', 'none', s, 4.6) + P('M70 69.4L65.6 65.4', 'none', f, 2.6)));
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const textOf = v => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const hash = s => [...String(s)].reduce((x, c) => (x * 31 + c.charCodeAt(0)) % 997, 7);

// The drawing of a look, without the state: the state only changes data-s, the mouth and what CSS does with them.
function drawing(look, small) {
  const b = look.features;
  const h = HEADS[look.head];
  const kit = KIT[look.kit]?.(small, h) ?? {};
  const [nx, nw] = BODY[b].neck;
  const w = h.w;
  const sw = SW(small);
  const body = P(BODY[b].shoulders, 'var(--st-b)', LINE, sw) + P(BODY[b].shade, 'rgba(4,6,9,.3)') + (look.kit === 'butler' ? '' : P('M37.4 77.6L48 89L58.6 77.6', 'none', 'var(--c)', small ? 2.4 : 1.8)) +
    (small ? '' : P(BODY[b].glint, 'none', 'var(--st-h)', 0.9, ' opacity=".55"') + P(BODY[b].seam, 'none', 'var(--st-d)', 0.9) + P('M48 90.4V97', 'none', 'var(--st-d)', 0.9) + '<rect class="led" x="53.4" y="90.6" width="6.6" height="1.8" fill="var(--f-sign)"/>');
  const neck = G('piston', P(`M${nx + 0.6} 60V77M${nx + nw - 0.6} 60V77`, 'none', LINE, 3.6) + P(`M${nx + 0.6} 60V77M${nx + nw - 0.6} 60V77`, 'none', 'var(--st-h)', 2.2)) + P(`M${nx + 2.6} 60H${nx + nw - 2.6}V78H${nx + 2.6}Z`, '#141a22', LINE, small ? 1 : 0.7) +
    (small ? '' : P(`M${nx + 3.6} 69.4H${nx + nw - 3.6}M${nx + 3.6} 71.8H${nx + nw - 3.6}M${nx + 3.6} 74.2H${nx + nw - 3.6}`, 'none', 'var(--st-d)', 1)) + P(`M${nx - 1.4} 76.4H${nx + nw + 1.4}`, 'none', LINE, 3.4) + P(`M${nx - 1.2} 76.4H${nx + nw + 1.2}`, 'none', 'var(--st-d)', 1.8);
  const skull = `M${n(48 - w + 0.5)} 39C${n(48 - w + 1.6)} 27 ${n(48 - h.wTop)} ${h.top + 0.5} 48 ${h.top + 0.5}S${n(48 + w - 1.6)} 27 ${n(48 + w - 0.5)} 39C${n(48 + w - 7)} 32.6 57 31 48 31S${n(48 - w + 7)} 32.6 ${n(48 - w + 0.5)} 39Z`;
  const dim = `M${n(48 + w * 0.46)} ${h.top + 3}C${n(48 + w * 0.9)} ${h.top + 6} ${48 + w - 0.5} ${n(h.top + (h.mid - h.top) * 0.6)} ${48 + w - 0.5} ${h.mid}C${48 + w - 0.5} ${n(h.mid + (h.chin - h.mid) * 0.42)} ${48 + h.wJaw - 0.5} ${h.chin - 0.5} ${48 + h.wChin - 0.5} ${h.chin - 0.5}C${n(48 + w * 0.6)} ${h.chin - 8} ${n(48 + w * 0.86)} ${h.mid + 4} ${n(48 + w * 0.46)} ${h.top + 3}Z`;
  const head = P(outline(h), 'var(--st)', LINE, sw) +
    (HATS.has(look.kit) ? '' : P(skull, 'var(--st-l)', LINE, small ? 0 : 0.7) + (small ? '' : P(`M${n(48 - w + 4.4)} 33C${n(48 - w + 6)} 27 ${n(48 - h.wTop + 5)} ${h.top + 3} 45 ${h.top + 2.6}`, 'none', 'var(--st-h)', 1.1)) + P(`M48 ${h.top + 1.2}V30.4`, 'none', 'var(--c)', small ? 3 : 2)) +
    G('jawp', P(jaw(h, 53.8, 0.3), 'var(--st-j)', LINE, 0.8) + (small ? '' : P(`M${n(48 - w + 5)} 56.4Q48 59.2 ${n(48 + w - 5)} 56.4`, 'none', 'var(--st-h)', 0.7, ' opacity=".5"') + C(n(48 - w * 0.66), 60.6, 0.8, 'var(--st-d)') + C(n(48 + w * 0.66), 60.6, 0.8, 'var(--st-d)'))) +
    P(dim, '#05070a', 'none', 0, ' opacity=".2"') + (small ? '' : P('M48 47.4V52.4M45.8 50V52.4M50.2 50V52.4', 'none', 'var(--st-d)', 0.8));
  const ear = s => { const x = 48 + s * (w + 1.4); return P(`M${x - 2.6} 38.6H${x + 2.6}V51H${x - 2.6}Z`, 'var(--st-d)', LINE, 0.8) + `<rect class="led" x="${x - 1}" y="41.4" width="2" height="6.8" fill="var(--f-sign)"/>`; };
  // Declared soft features wear a drop of light under each ear, the comms' shell or the headphones
  const drop = s => { const x = 48 + s * (look.kit === 'comms' ? w + 4.6 : w + 1.4); return P(`M${x} 52.4V55`, 'none', 'var(--st-h)', 0.9) + C(x, 57.2, small ? 2.6 : 2.1, 'var(--c-l)', LINE, small ? 0.9 : 0.7); };
  const ears = (EARLESS.has(look.kit) ? '' : ear(-1) + ear(1)) + (b === 'soft' && look.kit !== 'phones' && look.kit !== 'headphones' ? drop(-1) + drop(1) : '');
  const mouthY = look.kit === 'butler' ? 62.2 : 59.6;
  const shell = b === 'soft' && look.kit !== 'comms';
  const back = (shell ? P(SHELL, 'var(--c-d)', LINE, sw) + (small ? '' : P('M24.6 46.6L28 46M24.4 50L28 49.4M71.4 46L68 46.6M71.6 49.4L68 50', 'none', 'var(--c-l)', 1, ' opacity=".6"')) : '') + (kit.back ?? '');
  const fringe = shell && !HATS.has(look.kit) ? P(FRINGE, 'var(--c)', LINE, sw) + (small ? '' : P('M33 26C37 21.6 43 20 49 20', 'none', 'var(--c-l)', 1.4)) : '';
  return { mouthY, layers: [G('neck', neck) + body + (kit.body ?? ''), back + ears, head + (kit.jaw ?? ''),
    eye('l', b, small, look.head) + eye('r', b, small, look.head) + (kit.face ?? '') + brow('l', b, small) + brow('r', b, small),
    G('scan', P('M33 0H63', 'none', 'var(--f-sign)', 2)) + fringe + (kit.front ?? ''), (kit.front2 ?? '')] };
}

const cache = new Map();
/** The look the portrait of an agent ({ id, key or seed, look, color, face }) is drawn from, and its key. */
function lookFor(agent) {
  const seed = textOf(agent?.seed ?? agent?.key ?? agent?.id ?? agent?.name);
  return { seed, look: lookOf(agent?.look, seed, textOf(agent?.face), textOf(agent?.color)) };
}

/** The color an agent's portrait is drawn in: its look's, its own, or one from its id. */
export const faceColor = agent => lookFor(agent).look.color;

/** The SVG portrait of an agent ({ id, key or seed, look, color }) in a state, at a size in pixels. */
export function face(agent, state = 'idle', size = 48, label = '') {
  const st = STATES.includes(state) ? state : 'idle';
  const px = Number(size) > 0 ? Number(size) : 48;
  const small = px < SMALL;
  const { seed, look } = lookFor(agent);
  const key = [seed, small, JSON.stringify(look)].join('|');
  let made = cache.get(key);
  if (!made) {
    if (cache.size > 400) cache.clear();
    made = drawing(look, small);
    cache.set(key, made);
  }
  const [chest, back, head, feat, front, front2] = made.layers;
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"';
  // data-k: the same agent at the same size, so a redrawn list keeps each portrait's movement (keepFaces)
  return `<svg class="face${small ? ' face-small' : ''}" data-s="${st}" data-k="${esc(seed)}|${px}" viewBox="${small ? '15 6 66 66' : '0 0 96 96'}" width="${px}" height="${px}" style="--c:${look.color};--d:${-(hash(seed) % 60) / 10}s" ${a11y}>` +
    `<rect class="f-tile" x="${small ? 15 : 0}" y="${small ? 6 : 0}" width="${small ? 66 : 96}" height="${small ? 66 : 96}"/>` +
    G('lean', G('breath', chest + G('head', G('hl', back + G('hm', head + G('feat', feat + mouth(st, made.mouthY, small, look.features)) + front) + front2)) + hand())) +
    signs(small) +
    `<rect class="f-frame" x="${small ? 16 : 0.75}" y="${small ? 7 : 0.75}" width="${small ? 64 : 94.5}" height="${small ? 64 : 94.5}"/></svg>`;
}

/** Changes the state of a portrait already on the page, so the passage from one state to the next is seen. */
export function setState(svg, state) {
  const st = STATES.includes(state) ? state : 'idle';
  if (svg.dataset.s === st) return;
  svg.dataset.s = st;
  for (const m of svg.querySelectorAll('.md')) m.setAttribute('d', MOUTH[st]);
  svg.classList.remove('swap');
  void svg.getBoundingClientRect();
  svg.classList.add('swap');
}

/** The states of the portraits in a box, by key (data-k), in order: read before the box is drawn again. */
export function faceStates(box) {
  const seen = new Map();
  for (const svg of box.querySelectorAll('svg.face[data-k]')) seen.set(svg.dataset.k, [...(seen.get(svg.dataset.k) ?? []), svg.dataset.s]);
  return seen;
}

/**
 * After a box is drawn again: each portrait keeps its movement where it was (its loops run on the page's clock, --t),
 * and one whose state changed shows the passage from the state it had (`before`, from faceStates) to the new one.
 */
export function keepFaces(box, before, now = globalThis.document?.timeline?.currentTime ?? 0) {
  const at = `${n((Number(now) || 0) / 1000)}s`;
  const taken = new Map();
  const changed = [];
  for (const svg of box.querySelectorAll('svg.face[data-k]')) {
    svg.style.setProperty('--t', at);
    const i = taken.get(svg.dataset.k) ?? 0;
    taken.set(svg.dataset.k, i + 1);
    const was = before?.get(svg.dataset.k)?.[i];
    if (!was || was === svg.dataset.s) continue;
    changed.push([svg, svg.dataset.s]);
    svg.dataset.s = was;
    for (const m of svg.querySelectorAll('.md')) m.setAttribute('d', MOUTH[was] ?? MOUTH.idle);
  }
  if (changed.length) requestAnimationFrame(() => requestAnimationFrame(() => { for (const [svg, st] of changed) setState(svg, st); }));
}
