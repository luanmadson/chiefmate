// The portraits of the crew: a bust in layers (backdrop, hair, clothes, skin, features), lit from the upper left.
// Who it is comes from the agent's look (ui/looks.js); the expression follows what the agent is doing right now.
import { KINDS, lookOf } from './looks.js';

const EXPRESSIONS = {
  idle: { eyes: 'open', mouth: 'smile' },
  still: { eyes: 'open', mouth: 'smile' }, // like idle, without blinking: for lists and the chat history
  queued: { eyes: 'open', mouth: 'flat' },
  working: { eyes: 'open', gaze: [-1.6, 1], mouth: 'flat', brow: 'focus', busy: true },
  reviewing: { eyes: 'open', gaze: [1.6, 0.9], mouth: 'flat', brow: 'raise', busy: true },
  thinking: { eyes: 'open', gaze: [1.6, -1.2], mouth: 'small', brow: 'raise', busy: true },
  planning: { eyes: 'open', gaze: [-1.6, -1.2], mouth: 'small', brow: 'focus', busy: true }, // a team lead splitting a request into tasks
  waiting: { eyes: 'half', mouth: 'flat' },
  done: { eyes: 'happy', mouth: 'grin', brow: 'raise' },
  failed: { eyes: 'open', mouth: 'frown', brow: 'worry' },
  offline: { eyes: 'closed', mouth: 'flat' },
};

const SMALL = 44; // below it, a closer crop with fewer details

// ---------- Colors and shapes ----------

const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, k) => `#${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * Math.min(1, Math.max(0, k))).toString(16).padStart(2, '0')).join('')}`;
const light = c => rgb(c).reduce((sum, v, i) => sum + v * [0.3, 0.59, 0.11][i], 0) / 255;
const darker = (c, k) => mix(c, '#0a0605', k);
const lighter = (c, k) => mix(c, '#fff4e4', k);
const n = v => Math.round(v * 10) / 10;

const path = (d, fill, more = '') => `<path d="${d}" fill="${fill}"${more ? ` ${more}` : ''}/>`;
const line = (d, color, width, more = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${more ? ` ${more}` : ''}/>`;
const mirror = x => `<g transform="matrix(-1 0 0 1 120 0)">${x}</g>`;
const both = x => x + mirror(x); // the left side, and the same on the right
const shaded = (d, fill, paint) => path(d, fill) + path(d, `url(#face-${paint})`);

// Paints shared by every portrait on the page: light and shadow only, over each one's own colors.
const stops = list => list.map(([at, color, opacity]) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${opacity}"/>`).join('');
const PAINTS =
  `<linearGradient id="face-side" x1="0" y1="0.2" x2="1" y2="0.45">${stops([[0, '#2a0c06', 0.14], [0.14, '#2a0c06', 0], [0.5, '#2a0c06', 0.02], [0.78, '#2a0c06', 0.26], [1, '#2a0c06', 0.5]])}</linearGradient>` +
  `<radialGradient id="face-glow" cx="0.36" cy="0.32" r="0.5">${stops([[0, '#fff1dc', 0.42], [0.6, '#fff1dc', 0.1], [1, '#fff1dc', 0]])}</radialGradient>` +
  `<linearGradient id="face-under" x1="0" y1="0" x2="0" y2="1">${stops([[0.55, '#2a0c06', 0], [1, '#2a0c06', 0.26]])}</linearGradient>` +
  `<linearGradient id="face-neck" x1="0" y1="0" x2="0.25" y2="1">${stops([[0, '#1c0703', 0.68], [0.5, '#1c0703', 0.36], [1, '#1c0703', 0.06]])}</linearGradient>` +
  `<linearGradient id="face-hair" x1="0.1" y1="0" x2="0.85" y2="1">${stops([[0, '#ffffff', 0.08], [0.2, '#fff4e0', 0.26], [0.42, '#ffffff', 0], [0.62, '#000000', 0.12], [1, '#000000', 0.5]])}</linearGradient>` +
  `<linearGradient id="face-cloth" x1="0" y1="0" x2="1" y2="0.9">${stops([[0, '#ffffff', 0.16], [0.35, '#ffffff', 0.02], [0.65, '#000000', 0.16], [1, '#000000', 0.5]])}</linearGradient>` +
  `<radialGradient id="face-back" cx="0.28" cy="0.3" r="0.95">${stops([[0, '#fff2d8', 0.34], [0.4, '#fff2d8', 0.04], [0.7, '#000000', 0.22], [1, '#000000', 0.6]])}</radialGradient>` +
  `<radialGradient id="face-cheek" cx="0.5" cy="0.5" r="0.5">${stops([[0, '#c8402c', 0.3], [1, '#c8402c', 0]])}</radialGradient>` +
  `<radialGradient id="face-socket" cx="0.5" cy="0.5" r="0.5">${stops([[0, '#2a0c06', 0.4], [0.5, '#2a0c06', 0.24], [1, '#2a0c06', 0]])}</radialGradient>`;

/** The shared paints, put once in the page. Out of sight, but drawn: paints inside display: none may not work. */
export function installPaints(doc = globalThis.document) {
  if (!doc?.body || doc.getElementById('face-paints')) return;
  doc.body.insertAdjacentHTML('beforeend', `<svg id="face-paints" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${PAINTS}</defs></svg>`);
}
installPaints();

// Half widths of the forehead, cheeks, jaw and chin, and where the chin ends. The face is centered on x = 60.
const SHAPES = {
  oval: { f: 17.6, c: 19, j: 15.2, k: 4.5, b: 81 },
  round: { f: 18.4, c: 20.6, j: 17.6, k: 5.5, b: 79 },
  square: { f: 18.2, c: 19.4, j: 18, k: 8.5, b: 81 },
  long: { f: 17, c: 18, j: 14.6, k: 5, b: 84.5 },
  heart: { f: 18.6, c: 19.2, j: 13.6, k: 3.2, b: 80.5 },
  angular: { f: 17.4, c: 19.8, j: 15.4, k: 6.5, b: 82 },
};

function headPath({ f, c, j, k, b }) {
  return `M60 22C${n(60 + f * 0.62)} 22 ${n(60 + f)} 29 ${n(60 + f)} 38C${n(60 + f + 0.4)} 44 ${n(60 + c)} 48 ${n(60 + c)} 54C${n(60 + c)} 61 ${n(60 + j + 1.6)} 66 ${n(60 + j)} 71C${n(60 + j - 2)} ${b - 5} ${n(60 + k + 3.5)} ${b} ${n(60 + k)} ${b}` +
    `H${n(60 - k)}C${n(60 - k - 3.5)} ${b} ${n(60 - j + 2)} ${b - 5} ${n(60 - j)} 71C${n(60 - j - 1.6)} 66 ${n(60 - c)} 61 ${n(60 - c)} 54C${n(60 - c)} 48 ${n(60 - f - 0.4)} 44 ${n(60 - f)} 38C${n(60 - f)} 29 ${n(60 - f * 0.62)} 22 60 22Z`;
}

// ---------- Hair ----------

// The hairlines, from the right temple to the left one.
function hairline(kind, r, l) {
  switch (kind) {
    case 'part': return `C${n(r - 0.4)} 39 ${n(r - 5)} 37.5 ${n(r - 11)} 34C60 31 52 30 48.5 28C47 33 ${n(l + 1.6)} 36 ${n(l)} 45`;
    case 'swept': return `C${n(r)} 37 ${n(r - 2.5)} 32 ${n(r - 8)} 30.2C64 29 62 30 60 31.4C58 30 56 29 ${n(l + 8)} 30.2C${n(l + 2.5)} 32 ${n(l)} 37 ${n(l)} 45`;
    case 'receding': return `C${n(r)} 38 ${n(r - 0.6)} 30 ${n(r - 6)} 25.6C${n(r - 9)} 27 65 28.6 60 29.4C55 28.6 ${n(l + 9)} 27 ${n(l + 6)} 25.6C${n(l + 0.6)} 30 ${n(l)} 38 ${n(l)} 45`;
    case 'fringe': return `C${n(r)} 42 ${n(r - 1)} 40.5 ${n(r - 3)} 40L${n(r - 6)} 43L${n(r - 9)} 39.4L63 43L58 39.2L53 42.6L${n(l + 7)} 39.4L${n(l + 4)} 42.4C${n(l + 1)} 41 ${n(l)} 42 ${n(l)} 45`;
    case 'bangs': return `C${n(r)} 44.5 ${n(r - 0.6)} 43.4 ${n(r - 2)} 43C${n(r - 8)} 41 52 41 ${n(l + 2)} 43C${n(l + 0.6)} 43.4 ${n(l)} 44.5 ${n(l)} 45`;
    case 'center': return `C${n(r + 0.4)} 41 ${n(r - 2)} 36 ${n(r - 7)} 32.5C65 30 62 28.6 60 26C58 28.6 55 30 ${n(l + 7)} 32.5C${n(l + 2)} 36 ${n(l - 0.4)} 41 ${n(l)} 45`;
    default: return `C${n(r)} 38 ${n(r - 1.4)} 34.6 ${n(r - 6)} 33.4C66 32 54 32 ${n(l + 6)} 33.4C${n(l + 1.4)} 34.6 ${n(l)} 38 ${n(l)} 45`;
  }
}

// The hair over the head: how high it goes, how far it stands out at the sides, where the sideburns end, the hairline.
function cap(g, { top = 18, side = 1.6, burn = 55, kind = 'straight', lift = 0 }) {
  const [L, R] = [60 - g.c, 60 + g.c];
  return `M${n(L + 1.2)} ${burn}C${n(L - side)} 47 ${n(60 - g.f - side)} ${n(top + 14)} ${n(60 - g.f + 1.5)} ${n(top + 7)}C${n(60 - g.f + 6)} ${n(top + 1 + lift)} 54 ${n(top)} 60 ${n(top - lift)}` +
    `C67 ${n(top - lift * 1.6)} ${n(60 + g.f - 5)} ${n(top + 1 - lift)} ${n(60 + g.f - 1)} ${n(top + 7)}C${n(60 + g.f + side)} ${n(top + 14)} ${n(R + side)} 47 ${n(R - 1.2)} ${burn}` +
    `L${n(60 + g.f - 1.4)} 45${hairline(kind, 60 + g.f - 1.4, 60 - g.f + 1.4)}Z`;
}

// Round locks along an arc around the head: curls.
function locks(color, { r, x = 60, y = 41, rx, ry, from, to, count }) {
  let out = '';
  for (let i = 0; i < count; i++) {
    const a = (from + ((to - from) * i) / (count - 1)) * (Math.PI / 180);
    const [px, py] = [n(x + Math.cos(a) * rx), n(y + Math.sin(a) * ry)];
    out += `<circle cx="${px}" cy="${py}" r="${r}" fill="${mix(color, '#000000', 0.1 + 0.28 * ((px - 30) / 60))}"/>` +
      line(`M${n(px - r * 0.55)} ${n(py - r * 0.1)}q${n(r * 0.2)} ${n(-r * 0.55)} ${n(r * 0.8)} ${n(-r * 0.45)}`, lighter(color, 0.3), 0.9, 'opacity="0.7"');
  }
  return out;
}

// { behind: behind the body, over: over the clothes and behind the head, front: over the head }
function hair(look, g, small) {
  const c = look.hairColor;
  const [L, R] = [60 - g.c, 60 + g.c];
  const F = 60 - g.f + 1.4;
  const top = d => shaded(d, c, 'hair');
  const hi = lighter(c, light(c) > 0.55 ? 0.5 : 0.28);
  const lo = darker(c, 0.5);
  const strands = list => (small ? '' : list.map(([d, dark]) => line(d, dark ? lo : hi, 0.8, 'opacity="0.5"')).join(''));
  // The hair's own shadow on the forehead: the same cap, a little lower
  const shadow = o => `<g transform="translate(0.6 2.2)" opacity="0.22">${path(cap(g, { ...o, top: 24, side: -1.5, burn: 48 }), '#2a0c06')}</g>`;
  const front = (kind, o, more = '') => shadow({ kind }) + top(cap(g, { kind, ...o })) + more;
  const bare = '<ellipse cx="52.5" cy="28.8" rx="7.5" ry="3.6" fill="#fff6e8" opacity="0.28" transform="rotate(-16 52.5 28.8)"/>';
  switch (look.hair) {
    case 'bald':
      return { front: bare };
    case 'shaved':
      return { front: `<g opacity="0.72">${path(cap(g, { top: 21.4, side: 0.2, burn: 53 }), mix(c, look.skin, 0.28))}</g>${path(cap(g, { top: 21.4, side: 0.2, burn: 53 }), 'url(#face-hair)')}` };
    case 'crew':
      return { front: front('straight', { top: 18, side: 0.8 }, strands([['M47 24q2-3 4-4'], ['M54 22q1-3 3-4'], ['M62 22q1-2 4-3'], ['M68 25q1-3 1-4', 1]])) };
    case 'side':
      return { front: front('part', { top: 16.6, side: 1.4, lift: 1 }, line('M48.5 28C49 24 50 21 52 18.6', lo, 1, 'opacity="0.7"') + strands([['M52 27C58 22 66 23 73 30'], ['M54 29C61 27 68 29 74 35', 1], ['M53 23C60 19 68 21 75 28']])) };
    case 'swept':
      return { front: front('swept', { top: 16.4, side: 1.6 }, strands([['M50 29C51 24 54 20 58 18'], ['M55 30C56 25 58 21 61 18'], ['M64 29.5C65 25 65 21 64 18', 1], ['M70 30C71 26 70 22 68 19', 1], ['M45 33C45 28 48 23 51 21']])) };
    case 'quiff':
      return { front: front('swept', { top: 15.6, side: 0.4, lift: 3.4, burn: 53 }, strands([['M50 29C53 20 60 15 68 14.5'], ['M56 30C58 22 64 17 71 17'], ['M64 30C66 24 70 20 74 20', 1]])) };
    case 'receding':
      return { front: front('receding', { top: 18.4, side: 1.4 }, strands([['M53 27C54 23 57 20 60 19'], ['M61 28C61 24 63 21 65 20', 1]])) };
    case 'horseshoe': {
      const sides = `M${n(L + 1.2)} 56C${n(L - 3.4)} 49 ${n(L - 3.4)} 39 ${n(60 - g.f - 0.4)} 33C${n(60 - g.f + 1.4)} 37 ${n(60 - g.f + 1)} 42 ${n(60 - g.f + 1.6)} 46Z`;
      return { front: bare + top(sides) + mirror(path(sides, darker(c, 0.3))) };
    }
    case 'curly':
      return {
        over: locks(darker(c, 0.2), { r: 5.4, rx: g.c + 1.6, ry: 21, from: 178, to: 362, count: 11 }),
        front: shadow({}) + top(cap(g, { top: 18, side: 0.6, burn: 54 })) + locks(c, { r: 4.8, rx: g.f - 1, ry: 15, y: 41, from: 196, to: 344, count: 8 }) + locks(c, { r: 4.6, rx: g.f - 8, ry: 18.6, y: 41, from: 205, to: 335, count: 4 }),
      };
    case 'afro': {
      const round = 'M60 6C84 6 93 24 91 40C90 54 84 60 78 61L42 61C36 60 30 54 29 40C27 24 36 6 60 6Z';
      return {
        over: top(round) + (small ? '' : locks(c, { r: 4.6, rx: 27, ry: 29, y: 38, from: 172, to: 368, count: 15 })),
        front: shadow({}) + path(cap(g, { top: 15, side: 1.2, burn: 52 }), mix(c, '#000000', 0.06)) + (small ? '' : locks(c, { r: 2.6, rx: g.f - 2, ry: 8, y: 41, from: 200, to: 340, count: 11 })),
      };
    }
    case 'shaggy':
      return {
        over: both(path(`M${n(L + 4)} 40C${n(L - 6)} 48 ${n(L - 5)} 64 ${n(L - 3)} 74C${n(L - 4)} 82 ${n(L - 6)} 88 ${n(L - 2)} 94L${n(L + 2)} 88L${n(L + 5)} 95L${n(L + 9)} 84L${n(L + 7)} 66Z`, darker(c, 0.18))),
        front: front('fringe', { top: 15.4, side: 3, burn: 62 }, strands([['M46 36C48 28 53 22 60 19'], ['M57 36C59 29 63 24 69 21'], ['M69 37C71 31 73 27 75 25', 1]])),
      };
    case 'bob':
      return {
        over: top(`M60 15C80 15 ${n(R + 7)} 28 ${n(R + 6.4)} 50C${n(R + 6.4)} 62 ${n(R + 5)} 72 ${n(R + 3)} 79C${n(R - 3)} 82 ${n(R - 8)} 81 ${n(R - 9)} 78L${n(L + 9)} 78C${n(L + 8)} 81 ${n(L + 3)} 82 ${n(L - 3)} 79C${n(L - 5)} 72 ${n(L - 6.4)} 62 ${n(L - 6.4)} 50C${n(L - 7)} 28 40 15 60 15Z`),
        front: front('part', { top: 15.6, side: 4.4, burn: 64, lift: 0.8 }, both(path(`M${n(F + 0.6)} 40C${n(L + 0.6)} 46 ${n(L + 2.4)} 62 ${n(L + 4)} 73C${n(L - 1)} 78 ${n(L - 5)} 76 ${n(L - 4)} 70C${n(L - 5)} 56 ${n(L - 4)} 44 ${n(F + 0.6)} 40Z`, darker(c, 0.1))) + strands([['M52 27C60 22 69 24 75 33'], ['M50 24C58 18 70 20 77 30'], ['M40 50C38 60 39 68 41 74'], ['M80 50C82 60 81 68 79 74', 1]])),
      };
    case 'bangs':
      return {
        behind: top(`M60 14C82 14 ${n(R + 6)} 30 ${n(R + 6)} 50C${n(R + 7)} 72 ${n(R + 6)} 88 ${n(R + 4)} 98L${n(R - 8)} 92L${n(L + 8)} 92L${n(L - 4)} 98C${n(L - 6)} 88 ${n(L - 7)} 72 ${n(L - 6)} 50C${n(L - 6)} 30 38 14 60 14Z`),
        front: front('bangs', { top: 15.4, side: 3.4, burn: 66 }, strands([['M48 40C48 30 52 22 58 18'], ['M56 40C56 30 58 24 62 18'], ['M65 40C66 30 66 24 66 19', 1], ['M72 41C74 32 73 26 71 21', 1]])),
      };
    case 'long':
      return {
        behind: path(`M60 15C82 15 ${n(R + 5)} 30 ${n(R + 5)} 50L${n(R + 8)} 106L${n(L - 8)} 106L${n(L - 5)} 50C${n(L - 5)} 30 38 15 60 15Z`, darker(c, 0.45)),
        over: both(shaded(`M${n(L + 6)} 34C${n(L - 6)} 42 ${n(L - 5)} 66 ${n(L - 8)} 108C${n(L - 2)} 113 ${n(L + 5)} 112 ${n(L + 8)} 107C${n(L + 9)} 92 ${n(L + 5)} 80 ${n(L + 4)} 70Z`, c, 'hair') + strands([[`M${n(L)} 56C${n(L - 2)} 76 ${n(L - 1)} 92 ${n(L - 2)} 106`], [`M${n(L + 3)} 70C${n(L + 4)} 84 ${n(L + 5)} 94 ${n(L + 4)} 106`, 1]])),
        front: front('center', { top: 15.4, side: 3.6, burn: 66 }, strands([['M58 27C52 31 46 36 43 44'], ['M62 27C69 31 74 36 77 44', 1], ['M57 22C49 24 43 31 41 40'], ['M63 22C71 24 77 31 79 40', 1]]) + line('M60 26V16.5', lo, 1, 'opacity="0.6"')),
      };
    case 'wavy':
      return {
        behind: path(`M60 14C84 14 ${n(R + 9)} 32 ${n(R + 8)} 52L${n(R + 10)} 98L${n(L - 10)} 98L${n(L - 8)} 52C${n(L - 9)} 32 36 14 60 14Z`, darker(c, 0.45)),
        over: both(shaded(`M${n(L + 6)} 32C${n(L - 9)} 38 ${n(L - 3)} 52 ${n(L - 8)} 60C${n(L - 13)} 70 ${n(L - 5)} 76 ${n(L - 10)} 86C${n(L - 13)} 95 ${n(L - 5)} 101 ${n(L + 3)} 98C${n(L + 10)} 95 ${n(L + 3)} 87 ${n(L + 6)} 80C${n(L + 9)} 73 ${n(L + 3)} 70 ${n(L + 4)} 64Z`, c, 'hair') + strands([[`M${n(L - 2)} 46C${n(L - 5)} 58 ${n(L - 2)} 66 ${n(L - 5)} 76C${n(L - 7)} 86 ${n(L - 1)} 90 ${n(L - 4)} 97`], [`M${n(L + 2)} 66C${n(L + 4)} 76 ${n(L)} 84 ${n(L + 2)} 94`, 1]])),
        front: front('part', { top: 14.4, side: 5, burn: 62, lift: 1.4 }, line('M48.5 28C49 24 50 20 52 16.6', lo, 1, 'opacity="0.6"') + strands([['M52 27C60 21 70 23 77 35'], ['M50 22C60 16 73 20 79 33'], ['M46 30C42 34 40 40 40 46']])),
      };
    case 'bun':
      return {
        over: `<circle cx="61" cy="13.5" r="9" fill="${darker(c, 0.15)}"/><circle cx="61" cy="13.5" r="9" fill="url(#face-hair)"/>${strands([['M55 12C58 7 64 7 67 10'], ['M55 16C59 12 65 12 68 15', 1]])}`,
        front: front('center', { top: 17.4, side: 1.2, burn: 53 }, strands([['M58 27C51 30 46 35 43 42'], ['M57 22C52 24 47 28 45 33'], ['M62 27C69 30 73 35 76 42', 1], ['M64 22C69 24 73 28 75 33', 1]])),
      };
    case 'ponytail':
      return {
        behind: shaded(`M${n(R - 8)} 26C${n(R + 12)} 26 ${n(R + 16)} 46 ${n(R + 11)} 62C${n(R + 8)} 76 ${n(R + 13)} 86 ${n(R + 8)} 98C${n(R + 4)} 92 ${n(R)} 84 ${n(R)} 70Z`, c, 'hair') + strands([[`M${n(R + 4)} 36C${n(R + 10)} 50 ${n(R + 4)} 66 ${n(R + 6)} 86`]]),
        front: front('swept', { top: 16.4, side: 1.2, burn: 53 }, strands([['M47 31C50 24 55 20 60 18'], ['M54 30C57 25 61 21 66 19'], ['M63 30C66 26 69 24 73 24', 1], ['M44 40C44 33 46 29 48 26']])),
      };
    default: return {};
  }
}

// ---------- Features ----------

function eye(x, look, kind, [dx, dy], small, right) {
  const skin = look.skin;
  const ink = '#1a0d08';
  const soft = look.features === 'soft';
  const lash = soft ? 1.9 : 1.5;
  const y = 51;
  const out = right ? 1 : -1; // toward the temple
  const l = n(x - 5.2);
  const r = n(x + 5.2);
  const socket = `<ellipse cx="${x}" cy="${y - 0.6}" rx="7" ry="5" fill="url(#face-socket)"/>`;
  const crease = small ? '' : line(`M${n(x - 4.6)} ${y - 4}Q${x} ${y - 6.6} ${n(x + 4.6)} ${y - 3.8}`, darker(skin, 0.45), 0.8, 'opacity="0.75"');
  const wing = soft ? line(`M${n(x + out * 4.6)} ${y - 0.6}l${n(out * 1.6)} -1.5`, ink, 1.2) : '';
  if (kind === 'closed') return `${socket}${crease}<g class="face-eyes">${line(`M${n(x - 4.6)} ${y}Q${x} ${y + 2.6} ${n(x + 4.6)} ${y}`, ink, lash)}${wing}</g>`;
  if (kind === 'happy') {
    return `${socket}<g class="face-eyes">${line(`M${n(x - 4.6)} ${y + 1.2}Q${x} ${y - 3.6} ${n(x + 4.6)} ${y + 1.2}`, ink, n(lash + 0.3))}${wing}</g>` +
      (small ? '' : line(`M${n(x - 3.6)} ${y + 3.6}Q${x} ${y + 4.8} ${n(x + 3.6)} ${y + 3.4}`, darker(skin, 0.4), 0.8, 'opacity="0.6"'));
  }
  const k = small ? 1.12 : 1;
  const half = kind === 'half';
  const arch = half ? n(y - 0.2) : n(y - 2.5 * k - 0.8);
  const lid = `M${l} ${y + 0.5}C${n(x - 3)} ${arch} ${n(x + 3)} ${arch} ${r} ${y + 0.5}`;
  // The iris, cut by the lids: a nested svg crops it without an id
  const from = half ? n(y + 0.2) : n(y - 2 * k);
  const tall = n(y + 2.4 * k - from);
  const ix = n(x + dx);
  const iris = `<svg x="${n(x - 5)}" y="${from}" width="10" height="${tall}" viewBox="${n(x - 5)} ${from} 10 ${tall}">` +
    `<circle cx="${ix}" cy="${n(y - 0.2 + dy)}" r="${n(2.95 * k)}" fill="${darker(look.eyes, 0.35)}"/><circle cx="${ix}" cy="${n(y + 0.2 + dy)}" r="${n(2.2 * k)}" fill="${look.eyes}"/>` +
    `<circle cx="${ix}" cy="${n(y - 0.1 + dy)}" r="${n(1.25 * k)}" fill="#0c0705"/></svg>`;
  return `${socket}${crease}<g class="face-eyes">` +
    path(`${lid}C${n(x + 3)} ${n(y + 3.1 * k)} ${n(x - 3)} ${n(y + 3.1 * k)} ${l} ${y + 0.5}Z`, right ? '#d9d0c6' : '#efe8df') + iris +
    (half ? '' : `<circle cx="${n(x + dx - 0.9)}" cy="${n(y - 1 + dy * 0.6)}" r="0.75" fill="#ffffff"/>`) +
    line(lid, ink, lash) + wing + line(`M${n(x - 4)} ${n(y + 2.2)}Q${x} ${n(y + 3.4)} ${n(x + 4.2)} ${n(y + 2)}`, darker(skin, 0.62), 0.6, 'opacity="0.55"') + '</g>';
}

function brow(look, mood, left, small) {
  const c = light(look.hairColor) > 0.6 ? darker(look.hairColor, 0.35) : darker(look.hairColor, 0.28);
  const [inner, peak, outer] = { straight: [43.8, 42, 44], arched: [44.4, 40.4, 44.2], thick: [44, 41.4, 44], thin: [43.8, 41, 44] }[look.brows];
  const w = { straight: 1.7, arched: 1.6, thick: 2.6, thin: 1.05 }[look.brows] * (small ? 1.15 : 1);
  const [di, dp, o] = { focus: [1.7, 0.7, 0], raise: [-1.6, -1.8, -0.8], worry: [-2.2, -0.2, 1.4] }[mood] ?? [0, 0, 0];
  const raised = mood === 'raise' && !left ? 1 : 0; // the raised one stands out
  const [yi, yp, yo] = [inner + di - raised, peak + dp - raised, outer + o];
  const x = path(`M55.6 ${n(yi + w * 0.5)}L55.8 ${n(yi - w * 0.6)}C52 ${n(yp - w * 0.5)} 49 ${n(yp - w * 0.4)} 44.4 ${n(yo)}C49 ${n(yp + w * 0.9)} 52 ${n(yp + w)} 55.6 ${n(yi + w * 0.5)}Z`, c);
  return left ? x : mirror(x);
}

function nose(look, small) {
  const s = darker(look.skin, 0.5);
  const hi = lighter(look.skin, 0.55);
  const [w, tip] = { straight: [4.6, 62.4], broad: [6.2, 62], aquiline: [4.8, 63.6], small: [3.9, 61.4] }[look.nose];
  const bump = look.nose === 'aquiline' ? 1.4 : 0;
  return path(`M61.4 47C${n(62.6 + bump)} 52 ${n(62.4 + bump)} 56 ${n(60 + w)} ${n(tip - 1.6)}C${n(60 + w + 1)} ${tip} ${n(60 + w)} ${n(tip + 1.4)} ${n(60 + w - 1.6)} ${n(tip + 1.2)}C62 ${n(tip + 2.6)} 60.6 ${n(tip + 0.4)} 61 ${n(tip - 3)}C61.6 56 60.6 51 61.4 47Z`, s, 'opacity="0.42"') +
    line(`M59.2 48C58.8 53 58.8 56 59 ${n(tip - 4)}`, hi, small ? 1.3 : 1.5, 'opacity="0.42"') +
    `<ellipse cx="59.2" cy="${n(tip - 1.8)}" rx="1.7" ry="1.3" fill="${hi}" opacity="0.5"/>` +
    line(`M${n(60 - w)} ${tip}Q${n(60 - w - 0.2)} ${n(tip + 1.4)} ${n(60 - w + 1.6)} ${n(tip + 1.2)}Q60 ${n(tip + 2.8)} ${n(60 + w - 1.6)} ${n(tip + 1.2)}Q${n(60 + w + 0.2)} ${n(tip + 1.4)} ${n(60 + w)} ${tip}`, s, small ? 1.1 : 0.9, 'opacity="0.8"') +
    (small ? '' : both(`<ellipse cx="${n(60 - w * 0.48)}" cy="${n(tip + 1.1)}" rx="1.1" ry="0.6" fill="${darker(look.skin, 0.8)}" opacity="0.7"/>`));
}

function mouth(look, kind, b) {
  const y = b - 10.6;
  const soft = look.features === 'soft';
  const lip = mix(look.skin, soft ? '#a52c3a' : '#8c3a34', soft ? 0.5 : 0.34);
  const ink = darker(mix(look.skin, '#5a1414', 0.6), 0.45);
  const full = soft ? 1.25 : 0.95;
  const Y = d => n(y + d);
  const upper = (w, dy, c) => path(`M${n(60 - w)} ${Y(dy)}C${n(63 - w)} ${Y(c - 1.4 * full)} 58.4 ${Y(-2.5 * full)} 60 ${Y(-1.4 * full)}C61.6 ${Y(-2.5 * full)} ${n(57 + w)} ${Y(c - 1.4 * full)} ${n(60 + w)} ${Y(dy)}Q60 ${Y(c)} ${n(60 - w)} ${Y(dy)}Z`, darker(lip, 0.16));
  const lower = (w, dy, c, h) => path(`M${n(60 - w)} ${Y(dy)}Q60 ${Y(c)} ${n(60 + w)} ${Y(dy)}C${n(57 + w)} ${Y(h * full)} ${n(63 - w)} ${Y(h * full)} ${n(60 - w)} ${Y(dy)}Z`, lip);
  const shine = `<ellipse cx="59" cy="${Y(2.2)}" rx="2.6" ry="0.7" fill="#fff4ec" opacity="0.28"/>`;
  const under = `<ellipse cx="60.6" cy="${Y(5.4)}" rx="4.6" ry="1.3" fill="#2a0c06" opacity="0.22"/>`;
  switch (kind) {
    case 'grin':
      return under + path(`M52.6 ${Y(-1)}Q60 ${Y(1)} 67.4 ${Y(-1)}Q65.4 ${Y(5.6)} 60 ${Y(5.8)}Q54.6 ${Y(5.6)} 52.6 ${Y(-1)}Z`, ink) +
        path(`M53.4 ${Y(-0.5)}Q60 ${Y(1.2)} 66.6 ${Y(-0.5)}L65.4 ${Y(2)}Q60 ${Y(3.2)} 54.6 ${Y(2)}Z`, '#f4efe8') +
        line(`M52.2 ${Y(-1.4)}Q60 ${Y(0.6)} 67.8 ${Y(-1.4)}`, darker(lip, 0.1), 1.5) + line(`M54.4 ${Y(3.8)}Q60 ${Y(7.6)} 65.6 ${Y(3.8)}`, lip, 1.7);
    case 'flat':
      return under + upper(6.6, 0, 0.2) + lower(6.6, 0, 0.2, 4.4) + line(`M53.4 ${Y(0)}Q60 ${Y(0.4)} 66.6 ${Y(0)}`, ink, 1.1) + shine;
    case 'small':
      return under + upper(5, 0, 0) + lower(5, 0.2, 1.4, 5) + `<ellipse cx="60" cy="${Y(0.6)}" rx="2.9" ry="1.2" fill="${ink}"/>`;
    case 'frown':
      return under + upper(6.4, 1.8, -0.6) + lower(6.4, 1.8, -0.6, 4.6) + line(`M53.2 ${Y(2.2)}Q60 ${Y(-1.4)} 66.8 ${Y(2.2)}`, ink, 1.2);
    default:
      return under + upper(7, -1, 1) + lower(7, -1, 1.4, 4.8) + line(`M52.6 ${Y(-1.4)}Q60 ${Y(2.4)} 67.4 ${Y(-1.4)}`, ink, 1.1) + shine;
  }
}

// The marks of age: folds beside the mouth, then under the eyes, at their corners and across the forehead.
function marks(look, b, small) {
  const level = KINDS.age.indexOf(look.age);
  if (level < 1) return '';
  const c = darker(look.skin, 0.5);
  const o = [0, 0.22, 0.5, 0.75][level] * (small ? 0.75 : 1);
  const at = (d, w = 0.9, k = 1) => line(d, c, w, `opacity="${Math.round(o * k * 100) / 100}"`);
  return both(at(`M54.4 63.4C51.6 66 50.6 ${n(b - 12)} 51 ${n(b - 8.6)}`, 1)) +
    (level > 1 ? both(at('M47 56.2Q51 58.6 55 56.8')) : '') +
    (level > 1 && !small ? both(at('M44.4 50.6L42.4 49.2M44.2 52L41.8 52', 0.7)) + at('M58.4 44.6L58.6 47M61.8 44.6L61.6 47', 0.7, 0.8) : '') +
    (level > 2 ? (small ? '' : at('M50 36.6Q60 35 70 36.6', 0.8, 0.8) + at('M52 33.2Q60 31.8 68 33.2', 0.8, 0.7)) + both(at(`M50 ${n(b - 6)}Q48.4 ${n(b - 4)} 49.6 ${n(b - 2.4)}`)) : '');
}

function beard(look, g, small) {
  if (look.beard === 'none') return '';
  const c = mix(look.hairColor, '#000000', 0.12);
  const y = g.b - 10.6;
  const Y = d => n(y + d);
  const [L, R] = [60 - g.c, 60 + g.c];
  const tache = `M60 ${Y(-4.2)}C56 ${Y(-5.2)} 51.6 ${Y(-3)} 50.4 ${Y(0.4)}C54 ${Y(0.2)} 57 ${Y(-1)} 60 ${Y(-1.2)}C63 ${Y(-1)} 66 ${Y(0.2)} 69.6 ${Y(0.4)}C68.4 ${Y(-3)} 64 ${Y(-5.2)} 60 ${Y(-4.2)}Z`;
  // Along the jaw, from sideburn to sideburn; "drop" is how far under the chin it goes, "high" where it meets the cheeks
  const jaw = (drop, high) => `M${n(L + 0.6)} 53C${n(L - 0.6)} 62 ${n(60 - g.j - 1.6 - drop * 0.2)} 68 ${n(60 - g.j - 0.6 - drop * 0.1)} 72C${n(60 - g.j + 1)} ${n(g.b - 2 + drop * 0.6)} ${n(60 - g.k - 5)} ${n(g.b + drop)} 60 ${n(g.b + 0.6 + drop)}` +
    `C${n(60 + g.k + 5)} ${n(g.b + drop)} ${n(60 + g.j - 1)} ${n(g.b - 2 + drop * 0.6)} ${n(60 + g.j + 0.6 + drop * 0.1)} 72C${n(60 + g.j + 1.6 + drop * 0.2)} 68 ${n(R + 0.6)} 62 ${n(R - 0.6)} 53` +
    `C${n(R - 3)} ${high} ${n(R - 5)} ${Y(-5)} 69.6 ${Y(-3)}C66 ${Y(-5.4)} 62 ${Y(-4.6)} 60 ${Y(-4.4)}C58 ${Y(-4.6)} 54 ${Y(-5.4)} 50.4 ${Y(-3)}C${n(L + 5)} ${Y(-5)} ${n(L + 3)} ${high} ${n(L + 0.6)} 53Z`;
  // The skin around the lips, seen through the beard
  const lips = `<ellipse cx="60" cy="${Y(0.7)}" rx="7.2" ry="3.4" fill="${mix(c, look.skin, 0.5)}"/>`;
  const hairs = list => (small ? '' : list.map(d => line(d, lighter(look.hairColor, 0.25), 0.7, 'opacity="0.45"')).join(''));
  const b = g.b;
  switch (look.beard) {
    case 'stubble': return `<g opacity="0.34">${path(jaw(0, 66), c)}</g>`;
    case 'moustache': return shaded(tache, c, 'hair');
    case 'goatee': return shaded(`M60 ${Y(-4.4)}C54 ${Y(-5.4)} 50 ${Y(-1)} 50.4 ${Y(3)}C50.6 ${n(b - 1)} 55 ${n(b + 2.4)} 60 ${n(b + 2.4)}C65 ${n(b + 2.4)} 69.4 ${n(b - 1)} 69.6 ${Y(3)}C70 ${Y(-1)} 66 ${Y(-5.4)} 60 ${Y(-4.4)}Z`, c, 'hair') + lips;
    case 'short': return `<g opacity="0.82">${path(jaw(0.6, 66), c)}</g>${path(jaw(0.6, 66), 'url(#face-hair)')}${lips}`;
    case 'full': return shaded(jaw(5, 63), c, 'hair') + lips + hairs([`M52 ${b - 2}q0 4 2 6`, `M57 ${b - 1}q0 4 1 6`, `M63 ${b - 1}q0 4 -1 6`, `M47 ${b - 8}q0 4 2 7`]);
    default: return shaded(jaw(17, 62), c, 'hair') + lips + hairs([`M51 ${b - 2}q0 8 3 14`, `M57 ${b}q0 8 2 14`, `M63 ${b}q0 8 -2 14`, `M69 ${b - 2}q0 8 -3 13`]);
  }
}

function glasses(look) {
  const c = '#15171b';
  const metal = '#b9a071';
  const lens = 'fill="#dfeaf0" fill-opacity="0.1"';
  const glint = '<path d="M46.4 53.4L49.6 47.6M70.4 53.4L73.6 47.6" stroke="#ffffff" stroke-width="1" opacity="0.35"/>';
  const arms = color => line('M44 49.4L41 48.6M76 49.4L79 48.6', color, 1.2);
  switch (look.glasses) {
    case 'round': return both(`<circle cx="51.4" cy="51" r="7" ${lens} stroke="${metal}" stroke-width="1.3"/>`) + line('M58.2 50Q60 48.6 61.8 50', metal, 1.3) + arms(metal) + glint;
    case 'square': return both(`<path d="M44.2 46.6H58.4L57.8 54.4Q57.4 56 55.6 56H47.4Q45.4 56 45 54.2Z" ${lens} stroke="${c}" stroke-width="1.9" stroke-linejoin="round"/>`) + line('M58.4 49Q60 48 61.6 49', c, 1.7) + arms(c) + glint;
    case 'browline': return both(`<path d="M44.6 48.4L45.4 54Q46 56.2 48.4 56.2H54.6Q57 56.2 57.6 54L58.2 48.4" ${lens} stroke="${metal}" stroke-width="0.9"/><path d="M43.8 46.2L58.6 46.8L58.2 49.4L44.8 49Z" fill="#3a2113"/>`) + line('M58.4 49Q60 48.2 61.6 49', metal, 1.2) + arms('#3a2113') + glint;
    case 'half': return both(`<path d="M45 53.6H58V55.4Q57.4 59 51.6 59Q45.8 59 45 55.4Z" fill="#dfeaf0" fill-opacity="0.16" stroke="${metal}" stroke-width="1.2"/>`) + line('M58 54.4Q60 53.2 62 54.4', metal, 1.2) + line('M45 54L41 50.6M75 54L79 50.6', metal, 1);
    default: return '';
  }
}

// ---------- Body ----------

function body(look, g, small) {
  const soft = look.features === 'soft';
  const s = look.skin;
  const c = look.clothesColor;
  const a = look.accent;
  const nw = soft ? 8.6 : 11;
  const edge = soft ? 13 : 7;
  const [nl, nr] = [n(60 - nw), n(60 + nw)];
  const shoulders = `M${edge} 120C${edge + 1} 107 ${edge + 10} 101.6 38 ${soft ? 97 : 95}C45 93 48.4 91.4 ${nl} 88H${nr}C71.6 91.4 75 93 82 ${soft ? 97 : 95}C${110 - edge} 101.6 ${119 - edge} 107 ${120 - edge} 120Z`;
  const neck = `M${nl} 66V85C${nl} 91 ${n(nl - 5)} 94 ${n(nl - 9)} 96L60 119L${n(nr + 9)} 96C${n(nr + 5)} 94 ${nr} 91 ${nr} 85V66Z`;
  const skin = path(neck, s) + path(neck, 'url(#face-side)') + path(`M${nl} 68H${nr}V${n(g.b + 4)}Q60 ${n(g.b + 13)} ${nl} ${n(g.b + 2)}Z`, 'url(#face-neck)') +
    (small ? '' : line('M52 96Q56 98.6 58.4 101M68 96Q64 98.6 61.6 101', darker(s, 0.45), 1, 'opacity="0.4"'));
  const cloth = shaded(shoulders, c, 'cloth');
  const dark = darker(c, 0.42);
  const pale = lighter(c, 0.16);
  const edged = color => `stroke="${color}" stroke-width="0.7"`;
  const open = d => path(d, s) + path(d, 'url(#face-neck)'); // the neck inside an open collar
  const fold = small ? '' : line('M24 120Q25 112 28 106M96 120Q95 112 92 106', dark, 1.2, 'opacity="0.6"');
  const shirt = (color, wide) => path(wide ? 'M45 91L52 120H68L75 91L66.4 86L60 106L53.6 86Z' : 'M45 91L52 120H68L75 91L67 86Q60 93 53 86Z', color) +
    both(path('M51.4 84.4L59.8 97.4L53.4 104.6L45.6 91Z', lighter(color, 0.35), edged(darker(color, 0.3))));
  const lapels = both(path('M46.4 90L39 95.6L42.4 105.4L39.4 107.6L55 120H58.4Z', pale, edged(dark)));
  const tie = path('M57 95.6H63L62 101.2H58ZM58 101.6H62L65 120H55Z', a) + (small ? '' : line('M57.4 108L63.4 104M56.6 114L64.4 109', lighter(a, 0.4), 0.8, 'opacity="0.6"'));
  switch (look.clothes) {
    case 'suit': return skin + cloth + shirt('#e6e4de') + tie + lapels + fold;
    case 'blazer': return skin + cloth + shirt(a, true) + open('M53.8 88L60 105L66.2 88L60 94Z') + lapels + fold;
    case 'vest': return skin + shaded(shoulders, '#d9d5cc', 'cloth') + shirt('#e6e4de') + tie + both(path('M45.4 91L36 96C36 106 37 113 38 120H58.6Z', c, edged(dark))) + fold;
    case 'shirt': return skin + cloth + both(path('M51 84L59.6 98L52.4 106L44.4 91Z', pale, edged(dark))) + open('M54 89L60 98.4L66 89L60 93Z') + line('M60 98V120', dark, 1) + (small ? '' : '<g fill="#efe9dc"><circle cx="60" cy="105" r="1"/><circle cx="60" cy="113" r="1"/></g>') + fold;
    case 'polo': return skin + cloth + open('M52.6 87L60 106L67.4 87Z') + both(path('M51 85L59.4 103L55 107.6L45 92Z', a, edged(darker(a, 0.4)))) + line('M60 106V116', dark, 1.2) + fold;
    case 'tee': return skin + cloth + open('M45 91.6Q60 108 75 91.6L70.4 87H49.6Z') + line('M45 91.6Q60 108 75 91.6', dark, 2.4) + fold;
    case 'turtleneck': return skin + cloth + shaded(`M${n(nl - 1)} 80Q60 88 ${n(nr + 1)} 80L${n(nr + 3.4)} 95Q60 103 ${n(nl - 3.4)} 95Z`, pale, 'cloth') + (small ? '' : [52, 56, 60, 64, 68].map(x => line(`M${x} 86v10`, dark, 0.7, 'opacity="0.45"')).join('')) + fold;
    case 'sweater': return skin + cloth + both(path('M51.4 84.4L59.8 96.4L54 101L45.6 91Z', a, edged(darker(a, 0.35)))) + line('M44.6 92.6Q60 111 75.4 92.6', dark, 2.6) + fold;
    case 'hoodie': return skin + shaded('M36 98C34 84 44 78 51 80L60 98L69 80C76 78 86 84 84 98L60 108Z', darker(c, 0.3), 'cloth') + shaded('M7 120C8 107 18 101.6 38 96L60 106L82 96C102 101.6 112 107 113 120Z', c, 'cloth') + both(path('M49 82C42 84 37 90 38 97L60 108L56 99C51 95 49 89 49 82Z', pale, edged(dark)) + line('M54 103L53 115', '#e8e2d4', 1.3)) + fold;
    case 'jacket': return skin + shaded(shoulders, a, 'cloth') + open('M48 90Q60 103 72 90L68 86H52Z') + both(shaded(`M${n(nl - 1)} 86C46 92 40 94 34 96.4C22 101 ${edge + 1} 107 ${edge} 120H54C53 110 51 98 ${n(nl - 1)} 86Z`, c, 'cloth') + path(`M${n(nl - 1)} 84L42 92L47 104L55 110Z`, pale, edged(dark))) + fold;
    case 'blouse': return skin + cloth + open('M47 89.6L60 112L73 89.6L69 86H51Z') + both(path('M49.4 86L60 112L56 117C48 110 43 100 43.4 92Z', pale, edged(dark))) + fold;
    default: // an officer's uniform
      return skin + cloth + shirt('#e6e4de') + tie + lapels + both(shaded('M14 106L34 97.6L38 101.6L17 111Z', '#b8934c', 'cloth') + (small ? '' : line('M17 107.6L35.6 99.6', '#5b4416', 0.7)) + '<circle cx="47" cy="112" r="1.7" fill="#c9a45d"/><circle cx="50" cy="118.6" r="1.7" fill="#c9a45d"/>') + fold;
  }
}

function accessory(look, g, small) {
  const a = look.accent;
  const [L, R] = [60 - g.c, 60 + g.c];
  const at = (x, y) => `${n(x)} ${y}`;
  switch (look.accessory) {
    case 'cap':
      return shaded(`M${at(L - 3, 31)}C${at(L - 13, 22)} ${at(L - 5, 9)} 60 8C${at(R + 5, 9)} ${at(R + 13, 22)} ${at(R + 3, 31)}Q60 24 ${at(L - 3, 31)}Z`, '#e9e6de', 'cloth') +
        shaded(`M${at(L - 1.6, 37.6)}C${at(L - 3, 34)} ${at(L - 3, 31)} ${at(L - 2.6, 29)}Q60 21.6 ${at(R + 2.6, 29)}C${at(R + 3, 31)} ${at(R + 3, 34)} ${at(R + 1.6, 37.6)}Q60 29.6 ${at(L - 1.6, 37.6)}Z`, '#17202d', 'cloth') +
        path(`M${at(L + 3, 41)}Q60 37.4 ${at(R - 3, 41)}L${at(R - 4, 44.6)}Q60 39 ${at(L + 4, 44.6)}Z`, '#1c0703', 'opacity="0.3"') +
        shaded(`M${at(L - 1, 37.6)}Q60 29.4 ${at(R + 1, 37.6)}C${at(R - 5, 43)} ${at(R - 11, 41.2)} 60 41C${at(L + 11, 41.2)} ${at(L + 5, 43)} ${at(L - 1, 37.6)}Z`, '#101318', 'hair') +
        line(`M${at(L - 0.4, 36.4)}Q60 28.4 ${at(R + 0.4, 36.4)}`, '#c9a45d', 1.5) + path('M60 20.6L63.6 24.6L60 29.6L56.4 24.6Z', '#c9a45d') + path('M52.6 23.4L56 24.4L55.6 27.6L51.8 26ZM67.4 23.4L64 24.4L64.4 27.6L68.2 26Z', '#a8823c');
    case 'beret':
      return shaded(`M${at(L - 2, 34)}C${at(L - 9, 24)} ${at(L - 1, 10)} 58 9.4C${at(R + 6, 8)} ${at(R + 12, 20)} ${at(R + 8, 28)}C${at(R + 3, 33.4)} ${at(R - 3, 31)} ${at(R - 6, 30)}C60 27.6 ${at(L + 8, 30)} ${at(L - 2, 34)}Z`, a, 'cloth') + line(`M${at(L - 1.6, 34.4)}C${at(L + 8, 30.4)} 60 28 ${at(R - 5, 30.6)}`, darker(a, 0.5), 1.8) + line('M62 9.6l1.6-3', darker(a, 0.3), 1.8);
    case 'hardhat':
      return shaded(`M${at(L - 2, 35)}C${at(L - 3, 18)} 46 9 60 9C74 9 ${at(R + 3, 18)} ${at(R + 2, 35)}Z`, a, 'cloth') + shaded('M55.6 8.4H64.4L66 34H54Z', lighter(a, 0.16), 'cloth') + shaded(`M${at(L - 6, 36.6)}C${at(L - 4, 32)} ${at(R + 4, 32)} ${at(R + 6, 36.6)}Q60 31.6 ${at(L - 6, 36.6)}Z`, darker(a, 0.2), 'cloth');
    case 'headset':
      return line(`M${at(L - 1, 50)}C${at(L - 4, 8)} ${at(R + 4, 8)} ${at(R + 1, 50)}`, '#23272e', 3.4) + line(`M${at(L - 1, 44)}C${at(L - 3, 11)} ${at(R + 3, 11)} ${at(R + 1, 44)}`, '#8d95a1', 0.8, 'opacity="0.7"') + both(`<rect x="${n(L - 4)}" y="46" width="6.6" height="14" fill="#23272e" stroke="#4b525c" stroke-width="0.8"/>`) + line(`M${at(L - 1, 60)}Q${at(L + 1, 70.6)} ${at(L + 10, n(g.b - 8.4))}`, '#23272e', 1.6) + `<rect x="${n(L + 8)}" y="${n(g.b - 10)}" width="5" height="3" fill="${a}"/>`;
    case 'earrings': return both(`<circle cx="${n(L - 1)}" cy="64.4" r="1.6" fill="#d8b566"/>${small ? '' : `<circle cx="${n(L - 1.4)}" cy="63.9" r="0.6" fill="#fff3cf"/>`}`);
    case 'pencil': return `<g transform="rotate(24 ${n(R)} 44)"><rect x="${n(R - 1)}" y="32" width="3" height="20" fill="#d09a3a"/><path d="M${n(R - 1)} 52h3l-1.5 4z" fill="#e8cfa4"/><rect x="${n(R - 1)}" y="30" width="3" height="3" fill="#a3463a"/></g>`;
    case 'scarf': return shaded('M44 88C50 98 70 98 76 88L82 96C74 108 46 108 38 96Z', a, 'cloth') + shaded('M64 100L76 98L80 120H68Z', darker(a, 0.14), 'cloth') + (small ? '' : line('M46 93Q60 103 74 93M42 98Q60 108 78 98', lighter(a, 0.4), 0.8, 'opacity="0.5"'));
    default: return '';
  }
}

// ---------- The portrait ----------

function portrait(look, mood, small) {
  const g = SHAPES[look.shape];
  const head = headPath(g);
  const h = hair(look, g, small);
  const gaze = mood.gaze ?? [0, 0];
  const e = d => n(60 - g.c + d);
  const ear = path(`M${e(1.4)} 48C${e(-4.4)} 45.6 ${e(-4)} 56 ${e(-1.4)} 61C${e(0)} 63.4 ${e(2)} 62 ${e(2)} 60Z`, look.skin) + line(`M${e(-0.6)} 49.6C${e(-3)} 51 ${e(-1.6)} 56 ${e(-0.2)} 58`, darker(look.skin, 0.45), 1, 'opacity="0.7"');
  const extra = accessory(look, g, small);
  const scarf = look.accessory === 'scarf';
  return (h.behind ?? '') + '<g transform="translate(0 -3.5)">' + body(look, g, small) + (scarf ? extra : '') + '</g>' + (h.over ?? '') +
    ear + mirror(ear) +
    path(head, look.skin) + path(head, 'url(#face-under)') + path(head, 'url(#face-side)') + path(head, 'url(#face-glow)') +
    (light(look.skin) > 0.3 ? '<ellipse cx="48" cy="61" rx="6.4" ry="4.4" fill="url(#face-cheek)"/><ellipse cx="72" cy="61" rx="6" ry="4.4" fill="url(#face-cheek)"/>' : '') +
    '<ellipse cx="47.6" cy="58" rx="5" ry="2.2" fill="#fff1dc" opacity="0.2" transform="rotate(-18 47.6 58)"/>' +
    marks(look, g.b, small) + beard(look, g, small) + nose(look, small) + mouth(look, mood.mouth, g.b) +
    eye(51.4, look, mood.eyes, gaze, small, false) + eye(68.6, look, mood.eyes, gaze, small, true) + brow(look, mood.brow, true, small) + brow(look, mood.brow, false, small) +
    (h.front ?? '') + glasses(look) + (scarf ? '' : extra);
}

const cache = new Map();
const escapeAttr = s => String(s).replace(/[&"<>]/g, c => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]);
const textOf = v => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

// What is inside the portrait's svg, and the part of the drawing it shows.
function drawing(agent, state, small) {
  const mood = EXPRESSIONS[state];
  const color = /^#[0-9a-f]{6}$/i.test(textOf(agent?.color)) ? agent.color : '#8a93a0';
  const seed = textOf(agent?.seed ?? agent?.key ?? agent?.id ?? agent?.name);
  const key = [state, small, color, seed, textOf(agent?.face), JSON.stringify(agent?.look ?? null)].join('|');
  const known = cache.get(key);
  if (known) return known;
  const look = lookOf(agent?.look, seed, agent?.face);
  const [x, y, w] = small ? [24, 9, 72] : [6, 4, 108];
  const u = w / 64; // the frame and the dots keep the same size in both crops
  const box = `x="${x}" y="${y}" width="${w}" height="${w}"`;
  const dot = dx => `<circle cx="${n(x + dx * u)}" cy="${n(y + 5.5 * u)}" r="${n(2 * u)}"/>`;
  const busy = mood.busy
    ? `<rect x="${n(x + 44 * u)}" y="${n(y + 1.5 * u)}" width="${n(18.5 * u)}" height="${n(8 * u)}" fill="#0b0d10" opacity="0.78"/><g class="face-busy" fill="${lighter(color, 0.2)}">${dot(48)}${dot(53.2)}${dot(58.4)}</g>`
    : '';
  const made = {
    viewBox: `${x} ${y} ${w} ${w}`,
    inner: `<rect ${box} fill="${look.backdrop}"/><rect ${box} fill="url(#face-back)"/>${portrait(look, mood, small)}${busy}` +
      `<rect class="face-frame" x="${n(x + u / 2)}" y="${n(y + u / 2)}" width="${n(w - u)}" height="${n(w - u)}" fill="none" stroke-width="${n(mood.busy ? u * 2 : u)}" stroke="${mood.busy ? color : 'var(--line-strong)'}"/>`,
  };
  if (cache.size > 800) cache.clear();
  cache.set(key, made);
  return made;
}

/** The SVG portrait of an agent ({ id, key or seed, look, color }) in a state, at a size in pixels. */
export function face(agent, state = 'idle', size = 48, label = '') {
  const name = Object.hasOwn(EXPRESSIONS, state) ? state : 'idle';
  const px = Number(size) || 48;
  const { viewBox, inner } = drawing(agent, name, px < SMALL);
  const a11y = label ? `role="img" aria-label="${escapeAttr(label)}"` : 'aria-hidden="true"';
  return `<svg class="face face-${name}" viewBox="${viewBox}" width="${px}" height="${px}" ${a11y}>${inner}</svg>`;
}
