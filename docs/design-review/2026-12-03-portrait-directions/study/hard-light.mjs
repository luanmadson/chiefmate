// Direction 1, hard light: a frontal bust in flat cut planes, lit from the left as in a film poster. The shadow side falls
// into a deep tone with a lit triangle on the cheek; the eyes and brows follow the state.
import { INK, light, makeFace, mix, n, p, s } from './common.mjs';
import { lookOf } from '../../../../ui/looks.js';

const G = {
  strong: { f: 18.2, c: 19.8, j: 17.6, k: 8, b: 84, neck: 13.5 },
  soft: { f: 17.2, c: 18.4, j: 14.2, k: 4.8, b: 81.5, neck: 9 },
};
const TUNE = { oval: [0, 0, 0], round: [1, 1.2, -1], square: [0, 1.6, 0], long: [-0.6, -0.6, 2.4], heart: [0.4, -1.2, 0], angular: [0.4, -0.6, 1.4] };
const EYES = {
  open: {}, working: { gaze: [-1, 1], brow: 1.2 }, reviewing: { gaze: [1.4, 0.6], brow: 0.6 }, thinking: { gaze: [1.4, -1.2], brow: -0.8 },
  planning: { gaze: [-1.2, -1.2], brow: 0.6 }, waiting: { lid: 1.6 }, done: { brow: -1, mouth: 1.6 }, failed: { brow: -0.6, worry: 2, mouth: -1.6 }, offline: { closed: true },
};

const leftEdge = g => `H${n(60 - g.k)}C${n(60 - g.k - 3.5)} ${g.b} ${n(60 - g.j + 2)} ${n(g.b - 5)} ${n(60 - g.j)} 71C${n(60 - g.j - 1.6)} 66 ${n(60 - g.c)} 61 ${n(60 - g.c)} 54C${n(60 - g.c)} 48 ${n(60 - g.f - 0.4)} 44 ${n(60 - g.f)} 38C${n(60 - g.f)} 29 ${n(60 - g.f * 0.62)} 22 60 22Z`;
const headPath = g => `M60 22C${n(60 + g.f * 0.62)} 22 ${n(60 + g.f)} 29 ${n(60 + g.f)} 38C${n(60 + g.f + 0.4)} 44 ${n(60 + g.c)} 48 ${n(60 + g.c)} 54C${n(60 + g.c)} 61 ${n(60 + g.j + 1.6)} 66 ${n(60 + g.j)} 71C${n(60 + g.j - 2)} ${n(g.b - 5)} ${n(60 + g.k + 3.5)} ${g.b} ${n(60 + g.k)} ${g.b}${leftEdge(g)}`;
// The lit side: its right edge is the shadow's line down the forehead, brow, nose, lips and chin
const litPath = g => `M60 22C66 23 70 28 70 36L67.5 45L62.8 49.4L62 53L66.4 63.6L63.4 66.4L62 69.4L65 71.6L64 75.4L61.8 77.6L63.6 ${n(g.b - 3)}L61 ${g.b}${leftEdge(g)}`;

function hairline(kind, r, l) {
  switch (kind) {
    case 'part': return `C${n(r - 0.4)} 39 ${n(r - 5)} 37.5 ${n(r - 11)} 34C60 31 52 30 48.5 28C47 33 ${n(l + 1.6)} 36 ${n(l)} 45`;
    case 'swept': return `C${n(r)} 37 ${n(r - 2.5)} 32 ${n(r - 8)} 30.2C64 29 56 29 ${n(l + 8)} 30.2C${n(l + 2.5)} 32 ${n(l)} 37 ${n(l)} 45`;
    case 'receding': return `C${n(r)} 38 ${n(r - 0.6)} 30 ${n(r - 6)} 25.6C${n(r - 9)} 27 65 28.6 60 29.4C55 28.6 ${n(l + 9)} 27 ${n(l + 6)} 25.6C${n(l + 0.6)} 30 ${n(l)} 38 ${n(l)} 45`;
    case 'sweep': return `C${n(r + 0.4)} 42 ${n(r - 1)} 38 ${n(r - 4)} 34.6C64 32 54 28 50 25.6C48 33 ${n(l + 3)} 39 ${n(l)} 46`;
    case 'bangs': return `C${n(r)} 45 ${n(r - 0.6)} 43 ${n(r - 2)} 42.4C${n(r - 8)} 40 52 40 ${n(l + 2)} 42.4C${n(l + 0.6)} 43 ${n(l)} 45 ${n(l)} 45`;
    case 'center': return `C${n(r + 0.4)} 41 ${n(r - 2)} 36 ${n(r - 7)} 32.5C65 30 62 28.6 60 25C58 28.6 55 30 ${n(l + 7)} 32.5C${n(l + 2)} 36 ${n(l - 0.4)} 41 ${n(l)} 45`;
    default: return `C${n(r)} 38 ${n(r - 1.4)} 33.4 ${n(r - 6)} 32.4C66 31 54 31 ${n(l + 6)} 32.4C${n(l + 1.4)} 33.4 ${n(l)} 38 ${n(l)} 45`;
  }
}
function cap(g, { top = 17, side = 1.6, burn = 55, kind = 'straight', lift = 0 }) {
  const [L, R] = [60 - g.c, 60 + g.c];
  return `M${n(L + 1.2)} ${burn}C${n(L - side)} 47 ${n(60 - g.f - side)} ${n(top + 14)} ${n(60 - g.f + 1.5)} ${n(top + 7)}C${n(60 - g.f + 6)} ${n(top + 1 + lift)} 54 ${n(top)} 60 ${n(top - lift)}` +
    `C67 ${n(top - lift * 1.6)} ${n(60 + g.f - 5)} ${n(top + 1 - lift)} ${n(60 + g.f - 1)} ${n(top + 7)}C${n(60 + g.f + side)} ${n(top + 14)} ${n(R + side)} 47 ${n(R - 1.2)} ${burn}` +
    `L${n(60 + g.f - 1.4)} 45${hairline(kind, 60 + g.f - 1.4, 60 - g.f + 1.4)}Z`;
}

// { behind, front }: the hair in its deep tone, with cut highlights on the lit side
function hair(look, g) {
  const c = look.hairColor;
  const deep = mix(c, INK, 0.62);
  const hi = light(c) < 0.2 ? mix(c, '#8d9aa8', 0.34) : c;
  const cuts = list => list.map(d => p(d, hi)).join('');
  const capped = (o, list) => p(cap(g, o), deep) + cuts(list);
  const L = 60 - g.c;
  switch (look.hair) {
    case 'bald': return { front: '' };
    case 'horseshoe': return { front: p(`M${n(L + 1)} 57C${n(L - 3.4)} 49 ${n(L - 3)} 39 ${n(L + 1)} 33C${n(L + 4)} 38 ${n(L + 3)} 43 ${n(L + 3.4)} 47Z`, hi) + p(`M${n(120 - L - 1)} 57C${n(120 - L + 3.4)} 49 ${n(120 - L + 3)} 39 ${n(120 - L - 1)} 33C${n(120 - L - 4)} 38 ${n(120 - L - 3)} 43 ${n(120 - L - 3.4)} 47Z`, deep) };
    case 'shaved': return { front: p(cap(g, { top: 20.8, side: 0.2, burn: 52 }), mix(deep, look.skin, 0.12)) };
    case 'receding': return { front: capped({ top: 18, kind: 'receding' }, [`M44 27C47 22 53 19.6 58 19.6L50 24L46.6 28Z`, `M${n(L + 0.2)} 50L${n(L)} 42L${n(L + 3)} 34L${n(L + 3.4)} 46Z`]) };
    case 'side': return { front: capped({ top: 15.6, kind: 'part', lift: 1 }, ['M49.6 27C50 22 54 18.4 60 17.6L54 22.6L52 28Z', 'M55 29C57 22.6 62 19.4 70 20L61 24L58 30Z', 'M62 31C64 26.6 69 24.6 75 27L69 29L66 33Z', `M${n(L + 1)} 46L${n(L + 1.4)} 36L44 26L46.6 31L${n(L + 4)} 42Z`]) };
    case 'quiff': return { front: capped({ top: 14.6, kind: 'swept', side: 0.4, lift: 3.4, burn: 53 }, ['M46 29C48 20 56 14 66 13.6L56 19L51 29Z', 'M55 29C58 22 64 17.6 72 18L64 22L60 29Z']) };
    case 'curly': case 'afro': {
      const blob = [[40, 33], [44, 24], [51, 18], [60, 16], [69, 18], [76, 24], [80, 33], [48, 29], [56, 25], [64, 25], [72, 29]];
      return { front: p(cap(g, { top: 17, side: 0.6, burn: 52 }), deep) + blob.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6" fill="${deep}"/>`).join('') + [[40, 32], [45, 23], [52, 18], [50, 28], [59, 23]].map(([x, y]) => s(`M${x - 3.4} ${y + 1}A3.6 3.6 0 0 1 ${x + 3} ${y - 2}`, hi, 1.7)).join('') };
    }
    case 'swept': case 'shaggy': return { front: capped({ top: 15.4, kind: 'swept' }, ['M46 30C46 23 51 18 57 17L51 23L50 30Z', 'M53 29C54 22 58 19 63 18L59 23L58 29Z', 'M62 29C63 24 66 21 70 21L67 25L66 30Z', `M${n(L + 0.4)} 48L${n(L + 0.4)} 38L44 28L45 34L${n(L + 4)} 44Z`]) };
    case 'bob': case 'bangs': {
      const kind = look.hair === 'bangs' ? 'bangs' : 'sweep';
      return {
        behind: p('M60 13C40 13 33 28 33 46C33 60 33 70 31 80C38 84 45 84 50 82L50 50H70L70 82C75 84 82 84 89 80C87 70 87 60 87 46C87 28 80 13 60 13Z', deep),
        front: capped({ top: 13.6, side: 5.2, kind, burn: 56 }, ['M51 24C52 19 57 16 63 16L56 20L53.6 26Z', 'M57 27C60 22 66 19.6 73 22L65 24.6L62 29Z', 'M44 32C40 38 37.6 48 37.2 58L36 78L41 80.6C41.4 70 40 62 41.4 50C42 43 44 38 46 33Z', 'M36 40C34.6 48 35 60 33.4 76L34.6 77C36 66 35.8 52 38 41Z']) + p('M39.6 46C38 58 40.4 70 41.6 80.6L45.4 81C43.6 72 42.6 64 42.6 54Z', deep),
      };
    }
    case 'long': case 'wavy':
      return {
        behind: p('M60 12C39 12 32 28 33 46C34 62 28 76 25 98C32 106 42 106 48 102L50 50H70L72 102C78 106 88 106 95 98C92 76 86 62 87 46C88 28 81 12 60 12Z', deep),
        front: capped({ top: 13, side: 5, kind: 'center', burn: 56 }, ['M59 16C50 18 43 24 41 34L47 28L57 24Z', 'M41 38C37 50 39 60 34.6 74C32 84 29.6 90 29.4 99L35 102C35 90 39.6 82 41 70C42 60 41 50 43.6 40Z', 'M62 17C69 18 76 24 78.4 33L72 27Z']),
      };
    case 'ponytail':
      return { behind: p('M76 22C94 24 98 44 92 62C90 74 90 82 84 90C82 80 84 70 82 60Z', deep), front: capped({ top: 15.4, side: 1.2, kind: 'swept', burn: 50 }, ['M44 34C45 25 51 19 59 17.6L52 24L48 33Z', 'M53 29C56 23 61 20 67 20.4L60 24L58 29Z']) };
    case 'bun':
      return { behind: p('M64 7C75 6 82 11 82 18C82 25 74 28 66 27C58 26 53 22 53 16C53 11 58 7.4 64 7Z', deep) + p('M57 15C58 10.6 63 8.6 69 9C64 11.4 61.6 14 61 18Z', hi), front: capped({ top: 15.2, side: 1.8, kind: 'swept', burn: 52 }, ['M42.6 38C43 27 49 19.6 58 17.6L51 25L46.4 36Z', 'M52 29.4C54 23 58 19.6 63 18.6L58.6 23L57 29.4Z', 'M63 29.4C64 24.6 67 22 71 22.4L68 26L67 30Z']) };
    default: return { front: capped({ top: 17, side: 0.8 }, ['M42.4 34C43 25.6 49 19.6 56 18.8L48.6 25L46 32Z', 'M51 29.6C52 24 56 20.8 60.6 20L56.6 25L55.4 29.6Z', 'M61 29.6C62 25 65 22.6 68.6 22.6L65.6 26L65 30Z']) };
  }
}

function beard(look, g, shade) {
  const c = look.hairColor;
  const deep = mix(c, INK, 0.5);
  const lit = light(c) < 0.2 ? mix(c, '#8d9aa8', 0.16) : mix(c, INK, 0.12);
  const [L, R] = [60 - g.c, 60 + g.c];
  const lips = 'M51 73.4C55 71.8 58 71.8 60 72.6C62 71.8 65 71.8 69 73.4C66 77.4 63 78 60 78C57 78 54 77.4 51 73.4Z';
  const tache = 'M48.6 73.6C51 68.8 56 67 60 69C64 67 69 68.8 71.4 73.6C67 72.6 63 71.4 60 71.8C57 71.4 53 72.6 48.6 73.6Z';
  const chin = (low, top = 56) => [
    `M${n(L)} ${top}L${n(L + 3)} ${top}C${n(L + 4)} 64 46 66.6 49 68.6C52 66.6 57 66.4 60 68L60 ${g.b + low}C50 ${g.b + low} ${n(L + 3)} ${g.b - 4 + low / 2} ${n(L + 1)} 70Z`,
    `M${n(R)} ${top}L${n(R - 3)} ${top}C${n(R - 4)} 64 74 66.6 71 68.6C68 66.6 63 66.4 60 68L60 ${g.b + low}C70 ${g.b + low} ${n(R - 3)} ${g.b - 4 + low / 2} ${n(R - 1)} 70Z`,
  ];
  const both = ([a, b]) => p(a, lit) + p(b, deep) + p(`M58 ${g.b + 1}L60 ${g.b + 2}V80H56Z`, deep, 'opacity="0.5"');
  const mouth = p(lips, mix(look.skin, '#5c2018', 0.55)) + s('M52 74C56 73.6 64 73.6 68 74', INK, 1.3);
  switch (look.beard) {
    case 'full': return both(chin(3.4)) + mouth + p(tache, deep);
    case 'long': return both(chin(9)) + mouth + p(tache, deep);
    case 'short': return both(chin(1.2, 58)) + mouth + p(tache, deep);
    case 'goatee': return p(`M50 72C52 67.6 57 67 60 68.6C63 67 68 67.6 70 72L69 ${g.b - 1}C66 ${g.b + 2.4} 54 ${g.b + 2.4} 51 ${g.b - 1}Z`, deep) + p(`M50 72C52 67.6 57 67 60 68.6V${g.b + 1}C56 ${g.b + 1} 52 ${g.b} 51 ${g.b - 1}Z`, lit) + mouth;
    case 'moustache': return p(tache, deep, 'transform="translate(0 -0.8)"');
    case 'stubble': return p(chin(0.4, 60)[0], mix(look.skin, shade, 0.5)) + p(lips, mix(look.skin, shade, 0.5));
    default: return '';
  }
}

function glasses(kind) {
  if (kind === 'none') return '';
  const frame = kind === 'round'
    ? '<circle cx="50.6" cy="51" r="6.8"/><circle cx="69.4" cy="51" r="6.8"/>'
    : kind === 'half' ? '<path d="M43.6 51.6H57.6C57.6 58 44.6 58.4 43.6 51.6ZM62.4 51.6H76.4C75.4 58.4 62.4 58 62.4 51.6Z"/>'
      : '<path d="M43 46.4H57.4L56.6 56.4H44.8ZM62.6 46.4H77L75.2 56.4H63.4Z"/>';
  return `<g fill="#f3ead8" fill-opacity="0.1" stroke="${INK}" stroke-width="1.9">${frame}<path d="M57.4 49C59 48 61 48 62.6 49M43.2 48.6L38.6 47M76.8 48.6L81.4 47" fill="none"/></g>` + s('M46 48.6L53 48.6', '#f3ead8', 0.9, 'opacity="0.7"');
}

function body(look, g) {
  const man = look.features === 'strong';
  const cloth = mix(look.clothesColor, INK, 0.18);
  const dark = mix(look.clothesColor, INK, 0.72);
  const w = man ? 0 : 9;
  const left = `M60 124H${4 + w}C${6 + w} 106 ${22 + w * 0.6} 98 ${n(60 - g.neck - 2)} 91L60 108Z`;
  const right = `M60 124H${116 - w}C${114 - w} 106 ${98 - w * 0.6} 98 ${n(60 + g.neck + 2)} 91L60 108Z`;
  const base = p(left, cloth) + p(right, dark);
  const shirt = '#e9e1d0';
  const N = g.neck;
  switch (look.clothes) {
    case 'turtleneck': case 'sweater': return base + p(`M${n(60 - N - 1.6)} 84C54 89 66 89 ${n(60 + N + 1.6)} 84L${n(60 + N + 3)} 95C66 100 54 100 ${n(60 - N - 3)} 95Z`, cloth) + p(`M60 88.4C64 88.4 69 87 ${n(60 + N + 1.6)} 84L${n(60 + N + 3)} 95C66 99 62 99 60 99Z`, dark);
    case 'uniform': return base + p(`M${n(60 - N - 1)} 90L60 100L60 108L${n(60 - N - 5)} 97Z`, '#f0e9da') + p(`M${n(60 + N + 1)} 90L60 100L60 108L${n(60 + N + 5)} 97Z`, '#8f8a7f') + p('M57 101H63L62 124H58Z', INK) + p('M14 104L30 98L33 101.6L13 110Z', '#c9a45d') + p('M106 104L90 98L87 101.6L107 110Z', '#6d5730');
    case 'hoodie': case 'tee': case 'polo': case 'jacket': return base + p(`M${n(60 - N - 3)} 90C52 101 68 101 ${n(60 + N + 3)} 90L${n(60 + N + 7)} 94C68 108 52 108 ${n(60 - N - 7)} 94Z`, mix(look.clothesColor, '#e9e1d0', 0.2)) + p(`M60 98.4C64 98.4 70 96 ${n(60 + N + 3)} 90L${n(60 + N + 7)} 94C70 104 64 105 60 105Z`, dark);
    case 'blouse': return base + p(`M${n(60 - N - 2)} 90L60 112L${n(60 - N - 9)} 97Z`, shirt) + p(`M${n(60 + N + 2)} 90L60 112L${n(60 + N + 9)} 97Z`, '#857f73');
    default: {
      const tie = man ? p('M57.4 100.6H62.6L64 124H56Z', mix(look.accent, INK, 0.3)) : '';
      return base + p(`M${n(60 - N - 1)} 89L60 ${man ? 101 : 110}V124H52Z`, shirt) + p(`M${n(60 + N + 1)} 89L60 ${man ? 101 : 110}V124H68Z`, '#857f73') + tie +
        p(`M${n(60 - N - 2)} 90.6L${n(60 - N - 11)} 99L40 108L55 124H58Z`, mix(look.clothesColor, '#ffffff', 0.1)) + p(`M${n(60 + N + 2)} 90.6L${n(60 + N + 11)} 99L80 108L65 124H62Z`, mix(look.clothesColor, INK, 0.82));
    }
  }
}

function draw({ agent, color, state, small }) {
  const look = lookOf(agent.look, agent.id ?? '', agent.face);
  const man = look.features === 'strong';
  const [dc, dj, db] = TUNE[look.shape];
  const g = { ...G[look.features] };
  g.c += dc; g.j += dj; g.b += db;
  const mood = EYES[state] ?? EYES.open;
  const [gx, gy] = mood.gaze ?? [0, 0];
  const skin = mix(look.skin, '#f4dfc2', 0.16);
  const shade = mix(mix(look.skin, INK, 0.74), color, 0.08);
  const mid = mix(skin, shade, 0.34);
  const h = hair(look, g);
  const ground = mix(color, '#0d0f14', 0.74);
  const bd = mood.brow ?? 0;
  const worry = mood.worry ?? 0;
  const brown = look.hairColor;
  const browInk = light(brown) > 0.5 ? mix(brown, INK, 0.45) : mix(brown, INK, 0.6);
  const brow = man
    ? p(`M43 ${n(46.2 + worry)}L44.6 ${n(42.6 + worry)}C50 ${n(40.8 + bd)} 55 ${n(42.2 + bd - worry * 0.4)} 58.4 ${n(44.4 + bd - worry)}L57.6 ${n(47 + bd - worry)}C54 ${n(45 + bd)} 49 ${n(44.6 + bd)} 43 ${n(46.2 + worry)}Z`, browInk)
    : p(`M42.6 ${n(45.8 + worry)}C46 ${n(41 + bd)} 52 ${n(40.4 + bd)} 58 ${n(43.8 + bd - worry)}L57.6 ${n(45.4 + bd - worry)}C52 ${n(42.6 + bd)} 47 ${n(43 + bd)} 42.6 ${n(45.8 + worry)}Z`, browInk);
  const browRight = p(`M62 ${n(44.4 + bd - worry)}C66 ${n(41.8 + bd)} 72 ${n(41.4 + bd)} 76.6 ${n(45.6 + worry)}L75 ${n(46.4 + worry)}C71 ${n(44 + bd)} 67 ${n(44.6 + bd)} 62.4 ${n(47 + bd - worry)}Z`, mix(browInk, INK, 0.5));
  const lidTop = 47 + (mood.lid ?? 0);
  const eyeL = mood.closed
    ? s('M45 51.4C48 53.4 53 53.6 56.6 51.8', INK, man ? 1.7 : 2)
    : p(`M45 51.6C47.6 ${lidTop} 53.6 ${lidTop} 57 52C53.6 54.4 48 54.4 45 51.6Z`, '#f1e8d8') + `<circle cx="${n(51 + gx)}" cy="${n(50.9 + gy)}" r="2.7" fill="${mix(look.eyes, INK, 0.45)}"/><circle cx="${n(50.2 + gx)}" cy="${n(50 + gy)}" r="0.8" fill="#fff"/>` +
      p(`M43.8 ${n(51.8 + (man ? 0 : -0.8))}C46.6 ${n(lidTop - 1.8)} 54 ${n(lidTop - 2)} 57.6 52C53.6 ${lidTop} 48.6 ${lidTop} 45.6 51.8Z`, INK) + (man ? '' : p('M46 49.8L42 47.6L44 51.8Z', INK));
  const eyeR = mood.closed
    ? s('M64 51.8C67 53.4 72 53.2 75 51.4', INK, 1.7)
    : p(`M63.6 52C67 ${lidTop} 72.4 ${lidTop} 75 51.6C72 54.2 67 54.4 63.6 52Z`, mix('#f1e8d8', shade, 0.5)) + `<circle cx="${n(69 + gx)}" cy="${n(50.9 + gy)}" r="2.6" fill="${INK}"/>` + p(`M63 52C66.6 ${n(lidTop - 2)} 73.4 ${n(lidTop - 1.8)} 76 51.6C72.4 ${n(lidTop + 0.2)} 67 ${lidTop} 63 52Z`, INK);
  const lip = mix(skin, '#8c2a22', man ? 0.28 : 0.72);
  const smile = mood.mouth ?? 0;
  const mouth = p(`M${man ? 51.6 : 52.4} ${n(73.4 - smile)}C55 71.4 58 70.8 60 71.8C62 70.8 65 71.4 ${man ? 68.4 : 67.6} ${n(73.4 - smile)}C65 ${man ? 76.6 : 78} 55 ${man ? 76.6 : 78} ${man ? 51.6 : 52.4} ${n(73.4 - smile)}Z`, lip) +
    p(`M60 71.8C62 70.8 65 71.4 68 ${n(73.4 - smile)}C65 77.4 62 77.4 60 77.2Z`, mix(lip, INK, 0.55)) + s(`M51 ${n(73.6 - smile)}C55 73.4 65 73.4 69 ${n(73.6 - smile)}`, INK, 1.2) + p('M55 79.2C58 80 62 80 65 79.2L63 81H57Z', mid);
  const ageing = look.age === 'senior' || look.age === 'mature'
    ? s('M52.6 65.4C50 67.6 49 70 48.6 72.4', mid, man ? 1.3 : 1) + (look.age === 'senior' ? s('M47 56.8C49 57.8 52 58 54.4 57.4', mid, 1.1) : '') : '';
  const cheek = man
    ? p(`M${n(60 - g.c + 0.6)} 57L50 65.6L49 ${n(g.b - 6)}L${n(60 - g.j)} 71Z`, mid, 'opacity="0.75"')
    : p(`M${n(60 - g.c + 0.6)} 58.6L48 63L${n(60 - g.j - 0.6)} 68.6Z`, mix(skin, '#b4503c', 0.2));
  const neck = p(`M${n(60 - g.neck)} 74H${n(60 + g.neck)}V94L60 106L${n(60 - g.neck)} 94Z`, skin) + p(`M${n(60 - g.neck)} 79L${n(60 - g.neck + 3)} ${n(g.b + 1)}L58 ${n(g.b + 9)}L54 106H${n(60 + g.neck)}V74H${n(60 - g.neck)}Z`, shade);
  const earY = 48;
  const ears = p(`M${n(60 - g.c + 1)} ${earY}C${n(60 - g.c - 4.4)} 45.6 ${n(60 - g.c - 4)} 56 ${n(60 - g.c - 1)} 61L${n(60 - g.c + 2)} 60Z`, mid) + p(`M${n(60 + g.c - 1)} ${earY}C${n(60 + g.c + 4.4)} 45.6 ${n(60 + g.c + 4)} 56 ${n(60 + g.c + 1)} 61L${n(60 + g.c - 2)} 60Z`, shade);
  const drops = look.accessory === 'earrings' ? `<rect x="${n(60 - g.c - 2.6)}" y="61" width="3" height="5" fill="#d9b56a"/>` : '';
  const headset = look.accessory === 'headset' ? s(`M${n(60 - g.c - 1)} 52C36 20 84 20 ${n(60 + g.c + 1)} 52`, INK, 2.6) + `<rect x="${n(60 - g.c - 5)}" y="47" width="6" height="12" fill="${INK}"/>` + s(`M${n(60 - g.c - 2)} 59C42 72 48 76 53 77`, INK, 1.6) : '';
  const inner = `<rect width="120" height="130" fill="${ground}"/>` + p('M0 0H62L24 130H0Z', mix(color, '#0d0f14', 0.5)) +
    (h.behind ?? '') + neck + body(look, g) + ears +
    p(headPath(g), shade) + p(litPath(g), skin) +
    p(`M67.6 57.4L${n(60 + g.c - 1.6)} 54.6C${n(60 + g.c - 1.6)} 60 ${n(60 + g.j - 1)} 64.6 ${n(60 + g.j - 4.6)} 67.4Z`, mix(skin, shade, 0.22)) + // the lit triangle on the shadow's cheek
    cheek + p('M45 47.6L58.6 47.4L61.6 50.4L58.4 53.6L45 52.4Z', mid, 'opacity="0.8"') + ageing +
    p('M54.8 63.2C53 65.4 54.6 67.6 57 66.8C59 68.4 62 68 63.6 66.4L60 65.6C57.6 66 56 65.6 54.8 63.2Z', mix(shade, INK, 0.3)) +
    mouth + beard(look, g, shade) + eyeL + eyeR + brow + browRight + p(cap(g, { top: 24, side: -1.5, burn: 46, kind: 'straight' }), 'none') + h.front + glasses(look.glasses) + drops + headset;
  return { box: small ? [21, 8, 78] : [6, 6, 108], inner: state === 'offline' ? `<g filter="grayscale(1)">${inner}</g>` : inner };
}

export const face = makeFace(draw);
export const installPaints = () => {};
