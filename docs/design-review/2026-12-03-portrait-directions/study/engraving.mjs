// Direction 2, banknote engraving: a profile in lines whose thickness makes the light, over a guilloche, in the ink of
// the agent's function. Under 70 px, the same profile in flat tones, as on a coin.
import { INK, light, makeFace, mix, n, p, s } from './common.mjs';
import { lookOf } from '../../../../ui/looks.js';

// ---------- Engraving: scan lines over a shape, warped along its form ----------
function sample(d) {
  const tokens = d.match(/[MLCZ]|-?\d*\.?\d+/g);
  const out = [];
  let cmd = 'M', i = 0, x = 0, y = 0;
  while (i < tokens.length) {
    if (/[MLCZ]/.test(tokens[i])) { cmd = tokens[i++]; if (cmd === 'Z') continue; }
    if (cmd === 'C') {
      const [a, b, c, e, u, v] = tokens.slice(i, i + 6).map(Number);
      for (let k = 1; k <= 14; k++) {
        const t = k / 14, q = 1 - t;
        out.push([q * q * q * x + 3 * q * q * t * a + 3 * q * t * t * c + t * t * t * u, q * q * q * y + 3 * q * q * t * b + 3 * q * t * t * e + t * t * t * v]);
      }
      [x, y] = [u, v]; i += 6;
    } else {
      [x, y] = [Number(tokens[i]), Number(tokens[i + 1])]; i += 2;
      out.push([x, y]);
    }
  }
  return out;
}
// Straight sides need points too before a warp bends them
const dense = list => list.flatMap(([x, y], i) => {
  const [a, b] = list[(i + 1) % list.length];
  const k = Math.max(1, Math.ceil(Math.hypot(a - x, b - y) / 3));
  return Array.from({ length: k }, (_, j) => [x + ((a - x) * j) / k, y + ((b - y) * j) / k]);
});
const WARPS = {
  face: { to: ([x, y]) => [x, y - 0.006 * (x - 58) ** 2 + 0.12 * x], from: ([u, v]) => [u, v + 0.006 * (u - 58) ** 2 - 0.12 * u] },
  cloth: { to: ([x, y]) => [x * 0.82 + y * 0.57, y * 0.82 - x * 0.57], from: ([u, v]) => [u * 0.82 - v * 0.57, v * 0.82 + u * 0.57] },
};
const rings = (cx, cy) => ({ to: ([x, y]) => [Math.atan2(x - cx, cy - y) * 34, Math.hypot(x - cx, y - cy)], from: ([u, v]) => [cx + Math.sin(u / 34) * v, cy - Math.cos(u / 34) * v] });
WARPS.hair = rings(66, 62); // short hair: rings around the face
WARPS.fall = rings(98, 98); // a fall of hair: wide rings from the crown down the back
function engrave(d, { warp, tone, gap }) {
  const { to, from } = WARPS[warp];
  const poly = dense(sample(d)).map(to);
  const vs = poly.map(q => q[1]);
  let out = '';
  for (let row = Math.ceil(Math.min(...vs) / gap) * gap; row < Math.max(...vs); row += gap) {
    const xs = [];
    for (let i = 0; i < poly.length; i++) {
      const [a, b] = [poly[i], poly[(i + 1) % poly.length]];
      if ((a[1] <= row) !== (b[1] <= row)) xs.push(a[0] + ((row - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const steps = Math.max(2, Math.ceil((xs[i + 1] - xs[i]) / 3));
      const up = [], down = [];
      for (let k = 0; k <= steps; k++) {
        const u = xs[i] + ((xs[i + 1] - xs[i]) * k) / steps;
        const [x, y] = from([u, row]);
        const w = gap * Math.min(0.94, Math.max(0.1, tone(x, y))) / 2;
        up.push(from([u, row - w]).map(n).join(' '));
        down.unshift(from([u, row + w]).map(n).join(' '));
      }
      out += `M${up.join('L')}L${down.join('L')}Z`;
    }
  }
  return out;
}
const spot = (x, y, cx, cy, r, k) => k * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (r * r));

// ---------- The profile, facing right ----------
const FACE = {
  strong: 'M70 20C78 24 81 32 81 39L83.6 43C83 46 81.4 47 81.6 49.4C84.4 54 88.6 59 91 63.4C91.4 66 87 66.6 84.4 67.4C85 69.4 87.6 70.4 87.8 72.2C87.4 74 85.4 74.4 85 75C86.4 75.6 87.6 77 87 79C86 81 83.8 81 83.6 83C85 86 86.6 89 84.4 92.4C80.6 96.4 73 94.6 69 94C67 98 67.6 103 69.6 112L30 112C33 102 33.6 92 31 82L34 50L52 22Z',
  soft: 'M69 22C77 25 79.6 32 79.8 39C79.8 43 78.4 46 78.8 48.4C81 53 84.6 58.6 87 62.2C87.4 64.2 84 65 82.2 65.8C82.6 67.6 85.4 68.6 85.8 70.6C85.4 72.6 83.6 73 83.4 73.6C84.8 74.2 86 75.6 85 77.6C84 79.2 81.6 79.4 81.6 81C82.6 83.6 82.6 86.4 80.2 88.6C76 91.4 69 90.4 65 89.6C62 95 62.6 101 65 112L40 112C42 102 41.6 92 38.6 82L38 50L52 22Z',
};
const HAIRS = {
  crew: { front: 'M80.6 35C76 32.4 73 33 70.4 34C70 39 69 43 67 46.4L66.4 58L62.6 60C62 55 59 52 56.4 52.6C53 53 52.6 58 53 62C51.4 66 48 70 43.6 72C39 74.4 35 74 32.6 71C29.4 66 28 60 28 55C27.6 36 41 18 60 17.4C72 17.4 79.6 24.6 80.6 35Z' },
  side: { front: 'M83 34C78 29.6 72 33.6 67.6 33.4C68.4 39 68 43 66.4 46.4L65.6 60L62.4 61C62 55 59 52 56.4 52.6C53 53 52.6 58 53 62C51.4 66 48 70 43.6 72C39 74.4 35 74 32.6 71C29.4 66 28 60 28 55C27 33 41 14 61 14C74 14 82.4 22 83 34Z' },
  receding: { front: 'M66 20.4C60 24 58 33 61 39C62.4 42 63.6 44 63.6 47L63.4 57L61.4 58C62 55 59 52 56.4 52.6C53 53 52.6 58 53 62C51.4 66 48 70 43.6 72C39 74.4 35 74 32.6 71C29.4 66 28 60 28 55C27 36 42 18 66 20.4Z' },
  bob: { front: 'M82 41C77.6 38 74.4 33 72 28C70 34 66 40 63 47C60 56 64 66 68 79C62 85 54 88 46 88.6C38 89 31 88 27.6 83C22 70 21.6 54 25 40C30 22 43 11.6 59 11.8C74 12 82.6 26 82 41Z', fall: true },
  long: { front: 'M82 41C77.6 38 74.4 33 72 28C70 34 66 40 63 47C59 60 61 72 58 84C55 94 48 104 34 108C22 104 18 96 20 84C22 68 20 54 25 40C30 22 43 11.6 59 11.8C74 12 82.6 26 82 41Z', fall: true },
  bun: { front: 'M80.6 38C75 35.6 71 33.4 67.6 33.4C67 39 66 43 64 46.4C62 48 60 50 57.6 50.4C54 50.6 52 54 52.6 59C51 65 48.6 69 45 72C40 73 35 70 31 64C27.6 54 28.6 42 34 32C40 21 50 15.6 60 15.8C72 16 80 26 80.6 38Z', bun: 'M33 34C28 25 17 27 13.6 36C10 47 15 58 25 58C31 58 33 54 32 48C31 43 32 39 33 34Z' },
  ponytail: { front: 'M80.6 38C75 35.6 71 33.4 67.6 33.4C67 39 66 43 64 46.4C62 48 60 50 57.6 50.4C54 50.6 52 54 52.6 59C51 65 48.6 69 45 72C40 73 35 70 31 64C27.6 54 28.6 42 34 32C40 21 50 15.6 60 15.8C72 16 80 26 80.6 38Z', bun: 'M32 40C20 40 14 54 17 70C18 82 15 90 9 97C23 96 31 84 31 70C31 60 30 50 32 40Z' },
  bald: { front: 'M52 56C50 60 53 64 51 68C46 73 37 75 32.6 71C29 66 28 60 28 55C36 52 46 52 52 56Z' },
};
const AS = { shaved: 'crew', curly: 'crew', afro: 'side', quiff: 'side', swept: 'side', shaggy: 'side', horseshoe: 'bald', bangs: 'bob', wavy: 'long' };
const BEARDS = {
  full: 'M66 56C67 64 69 69 74 71.4C78 70 82 68.6 85 69.6L87.6 72.4C85 73.6 82 73.6 80.6 75L86.6 78.6C87 82 88 88 86 95C81 101 71 99 65.6 94.6C60 88 60 72 61.6 60Z',
  short: 'M66 57C67 65 69 70 74 72C78 70.4 82 68.8 85 69.6L87.4 72.4C85 73.6 82 73.6 80.6 75.4L86 79C85 83 86.6 89 84.8 93C80.6 96.8 73 95 68.6 94C62 88 60.6 74 62 60Z',
  goatee: 'M78 70.6C81 68.6 84 68.6 85.6 69.6L87.4 72.4C85 73.6 82 73.6 80.6 75.4L86 79C85 83 87.6 90 85 95C81 97.6 77 94 77 88C76 82 76 76 78 70.6Z',
  moustache: 'M72 75.4C74 70 80 67 85.4 67.8L88 71.6C84 74.4 78 73 72 75.4Z',
};

function clothesOf(look, man) {
  const coat = man ? 'M30 96C18 101 6 107 2 124L104 124C100 110 88 104 73 98L62 110Z' : 'M38 98C26 103 15 110 12 124L92 124C89 112 79 105 67 99L58 110Z';
  const collar = {
    uniform: man ? 'M30 90L69 92L73 101C60 106 42 104 29 98Z' : 'M39 92L65 94L68 101C58 105 48 104 38 99Z',
    turtleneck: man ? 'M31 84L68 93L71 104C58 108 42 106 29 99Z' : 'M40 86L64 91L67 102C58 106 48 105 38 100Z',
  };
  collar.sweater = collar.turtleneck;
  const shirt = man ? 'M30 92L41 90C50 98 60 101 69 98L74 106L63 117L44 106Z' : 'M39 95L46 92C52 100 58 103 65 101L69 106L60 118L47 107Z';
  return { coat, collar: collar[look.clothes] ?? null, shirt: collar[look.clothes] ? null : shirt };
}

function draw({ agent, color, state, px }) {
  const small = px < 70; // the lines need room: under it they blur together
  const look = lookOf(agent.look, agent.id ?? '', agent.face);
  const man = look.features === 'strong';
  const ink = mix(color, '#f3dfae', 0.3);
  const plate = mix(color, '#0a0d12', 0.87);
  const hairTone = 0.2 + light(look.hairColor) * 0.85;
  const face = FACE[look.features];
  const h = HAIRS[AS[look.hair] ?? look.hair] ?? (man ? HAIRS.crew : HAIRS.bob);
  const beard = man ? BEARDS[look.beard === 'long' ? 'full' : look.beard] : null;
  const { coat, collar, shirt } = clothesOf(look, man);
  const closed = state === 'offline';
  const oy = man ? 0 : -1;
  const eye = closed
    ? s(`M70 ${51 + oy}C73 ${52.6 + oy} 76 ${52.4 + oy} 78 ${51.4 + oy}`, plate, 1.6)
    : p(`M69 ${51 + oy}C72 ${47.6 + oy} 76 ${47.2 + oy} 79 ${48.6 + oy}C79 ${51 + oy} 77.6 ${53 + oy} 75.6 ${53.4 + oy}C73 ${53.4 + oy} 71 ${52.4 + oy} 69 ${51 + oy}Z`, ink) + p(`M75 ${48 + oy}L78.6 ${48.4 + oy}L78 ${52 + oy}L75.6 ${52.8 + oy}Z`, INK) + s(`M${man ? 69 : 67.4} ${51 + oy}C72 ${47 + oy} 76 ${46.4 + oy} 79.4 ${48.2 + oy}`, plate, man ? 1.5 : 1.9);
  const brow = man ? p('M66 45.6C70 41 78 40.6 83 43.6L82.4 46C77 44 71 44.6 66.6 47.6Z', plate) : p('M66.6 43.6C70 39.4 76 39.4 79.6 41.6L79.2 43C75 41.6 70.6 42 66.6 43.6Z', plate);
  const lines = brow + eye + s(man ? 'M83 66.8C81 64.4 82 62 84 62' : 'M80.8 65.2C79.2 63 80 61 81.6 61', plate, 1.3) +
    (beard ? (look.beard === 'moustache' ? s('M85 75C82 74.4 79.6 75.4 78 77', plate, 1.4) : s('M85.4 74.8C83 74.6 81.6 74.8 80 75.6', INK, 1.7)) : s(man ? 'M85.4 75C82 74.4 80 75.4 78.6 77' : 'M83.8 73.6C80.6 73 78.6 74 77.4 75.4', plate, 1.6)) +
    (look.hair === 'bob' || look.hair === 'bangs' || look.hair === 'long' || look.hair === 'wavy' ? '' : s('M58 56C61 53 64 56 62.6 60C62 64 60 67 57.6 67.6M59.6 58.6C61 59.6 59 62 59.4 64', plate, 1.4)) +
    (look.age === 'senior' ? s('M72 66C71 70 71.6 73 73 76M66 55L63.6 57M66 52.6L63 53', plate, 0.9) : '') +
    (look.glasses === 'none' ? '' : (look.glasses === 'half' ? s('M70.4 53.4L83 52.8C83 58 81 60 77.6 60C73.6 60 70.8 57.4 70.4 53.4ZM70.4 53.8L58 51.6', INK, 1.9) : s(`M70 46.6L82 ${46 + oy}C83.4 51 82 57 78 57.6C73 58 70.4 54 70 46.6ZM70 48.6L59 51`, INK, 1.9) + s('M71 47.6L81 47', ink, 0.8))) +
    (look.accessory === 'earrings' ? p('M58 69L60.6 73L58 77L55.4 73Z', ink) : '');
  if (small) {
    const faceTone = mix(ink, '#fff3d6', 0.22);
    const hairC = hairTone > 0.72 ? mix(plate, ink, 0.66) : mix(plate, ink, 0.08 + hairTone * 0.5);
    const inner = `<rect width="120" height="124" fill="${plate}"/>` + (h.bun ? p(h.bun, hairC, `stroke="${plate}" stroke-width="1.6"`) : '') + p(face, faceTone) + p(man ? 'M69 94C60 92 54 84 52 72L38 84L30 112L69.6 112C67.6 103 67 98 69 94Z' : 'M65 89.6C58 88 54 82 52 72L40 84L40 112L65 112C62.6 101 62 95 65 89.6Z', mix(plate, ink, 0.5)) +
      p(coat, mix(plate, ink, 0.34)) + (shirt ? p(shirt, mix(plate, ink, 0.95)) : p(collar, mix(plate, ink, 0.55))) + p(h.front, hairC, `stroke="${plate}" stroke-width="1.8"`) + (beard ? p(beard, hairC, `stroke="${plate}" stroke-width="1"`) : '') + lines;
    return { box: h.bun ? [12, 12, 82] : [21, 12, 76], markLeft: true, inner: closed ? `<g filter="grayscale(1)">${inner}</g>` : inner };
  }
  // Light from the front and above: the mask in full light, the jaw, the neck and the temple in shade
  const tone = (x, y) => 0.3 + Math.min(0.52, Math.max(0, (x - 48) / 46)) + spot(x, y, 75, 60, 9, 0.3) + spot(x, y, 76, 31, 9, 0.2) - spot(x, y, 75, 50, 6.5, 0.34) - spot(x, y, 66, 72, 8, 0.2) - (y > 88 ? 0.36 : 0) - spot(x, y, 80, 82, 3.6, 0.22);
  const hairLight = (x, y) => hairTone * (0.66 + spot(x, y, 62, 22, 14, 0.5) + spot(x, y, 36, 40, 11, 0.4) - spot(x, y, 46, 66, 14, 0.25));
  const clothLight = (x, y) => 0.2 + light(look.clothesColor) * 0.5 + spot(x, y, 84, 108, 20, 0.34) + spot(x, y, 20, 108, 16, 0.14);
  // The guilloche: one closed curve around, turned and repeated
  let rosette = '';
  for (let k = 0; k < 3; k++) {
    let d = '';
    for (let i = 0; i <= 260; i++) {
      const a = (i / 260) * Math.PI * 2;
      const r = 44 - k * 5 + 6 * Math.sin(a * 18 + k * 2.1);
      d += `${i ? 'L' : 'M'}${n(60 + Math.cos(a) * r)} ${n(58 + Math.sin(a) * r)}`;
    }
    rosette += s(`${d}Z`, ink, 0.45, 'opacity="0.3"');
  }
  let net = '';
  for (let i = -2; i < 18; i++) net += `M0 ${i * 8}C30 ${i * 8 + 9} 90 ${i * 8 - 9} 120 ${i * 8}`;
  const solid = d => p(d, plate);
  const inner = `<rect width="120" height="124" fill="${plate}"/>` + s(net, ink, 0.4, 'opacity="0.2"') + rosette +
    (h.bun ? solid(h.bun) + p(engrave(h.bun, { warp: 'cloth', tone: (x, y) => hairTone * (0.7 + spot(x, y, 20, 38, 8, 0.4)), gap: 2 }), ink) : '') +
    solid(face) + p(engrave(face, { warp: 'face', tone, gap: 2 }), ink) + s(face, ink, 0.8) +
    solid(coat) + p(engrave(coat, { warp: 'cloth', tone: clothLight, gap: 2.3 }), ink) +
    (shirt ? p(shirt, mix(plate, ink, 0.92)) + s('M44 106L63 117L74 106', plate, 1.2) : solid(collar) + p(engrave(collar, { warp: 'face', tone: (x, y) => 0.34 + spot(x, y, 66, 98, 14, 0.4), gap: 2.3 }), ink) + s(collar, ink, 0.7)) +
    s(h.front, plate, 2.2) + solid(h.front) + p(engrave(h.front, { warp: h.fall ? 'fall' : 'hair', tone: hairLight, gap: 2 }), ink) +
    (beard ? s(beard, plate, 1.6) + solid(beard) + p(engrave(beard, { warp: 'cloth', tone: (x, y) => hairTone * (0.75 + spot(x, y, 80, 84, 10, 0.3)), gap: 1.9 }), ink) : '') +
    s(h.front, ink, 0.5, 'opacity="0.7"') + lines;
  return { box: [6, 6, 108], markLeft: true, inner: closed ? `<g filter="grayscale(1)">${inner}</g>` : inner };
}

export const face = makeFace(draw);
export const installPaints = () => {};
