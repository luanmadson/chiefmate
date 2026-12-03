// Direction 4, signal flags: no figure. The agent's name as ships spell it, in the International Code of Signals: the
// first letter's flag and, under it, the second's. The hoist says the state: at the top, at half mast, or struck.
import { makeFace, n, p } from './common.mjs';

const B = '#1d4f91', R = '#c5352c', Y = '#e5b532', W = '#ece8dc', K = '#15181d';
const rect = (x, y, w, h, f) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"/>`;
const all = f => rect(0, 0, 12, 12, f);
const cols = (...c) => c.map((f, i) => rect(n((i * 12) / c.length), 0, n(12 / c.length + 0.1), 12, f)).join('');
const rows = (...c) => c.map((f, i) => rect(0, n((i * 12) / c.length), 12, n(12 / c.length + 0.1), f)).join('');
const cross = (f, w) => rect(6 - w / 2, 0, w, 12, f) + rect(0, 6 - w / 2, 12, w, f);
const salt = (f, w) => `<path d="M0 0L12 12M12 0L0 12" stroke="${f}" stroke-width="${w}"/>`;
const inside = (f, m) => rect(m, m, 12 - 2 * m, 12 - 2 * m, f);
const checks = (a, b, k) => Array.from({ length: k * k }, (_, i) => rect(n(((i % k) * 12) / k), n((Math.floor(i / k) * 12) / k), n(12 / k + 0.05), n(12 / k + 0.05), (i + Math.floor(i / k) * (k % 2 ? 0 : 1)) % 2 ? b : a)).join('');
const tail = f => p('M0 0H12L8.4 6L12 12H0Z', f);
const FLAGS = {
  a: tail(B) + rect(0, 0, 5, 12, W), b: tail(R), c: rows(B, W, R, W, B), d: rows(Y, B, B, Y), e: rows(B, R), f: all(W) + p('M6 0L12 6L6 12L0 6Z', R), g: cols(Y, B, Y, B, Y, B), h: cols(W, R),
  i: all(Y) + '<circle cx="6" cy="6" r="3" fill="#15181d"/>', j: rows(B, W, B), k: cols(Y, B), l: checks(Y, K, 2), m: all(B) + salt(W, 2.6), n: checks(B, W, 4), o: all(Y) + p('M0 0H12V12Z', R), p: all(B) + inside(W, 3.6),
  q: all(Y), r: all(R) + cross(Y, 2.8), s: all(W) + inside(B, 3.6), t: cols(R, W, B), u: checks(R, W, 2), v: all(W) + salt(R, 2.6), w: all(B) + inside(W, 2.4) + inside(R, 4.8), x: all(W) + cross(B, 3),
  y: all(Y) + '<path d="M-2 5L5 -2M-2 10L10 -2M-2 15L15 -2M1 17L17 1M6 17L17 6" stroke="#c5352c" stroke-width="1.8"/>', z: all(K) + p('M0 0H12L6 6Z', Y) + p('M12 0V12L6 6Z', B) + p('M0 12H12L6 6Z', R),
};

function draw({ agent, color, state, small }) {
  const name = String(agent.name ?? agent.id ?? '?').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase() || 'x';
  const off = state === 'offline';
  const drop = off ? 30 : state === 'queued' ? 14 : 0;
  const flag = (ch, x, y, w, h) => `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 12 12" preserveAspectRatio="none">${FLAGS[ch] ?? FLAGS.q}</svg>`;
  const x = small ? 12 : 30;
  const big = small ? [100, 58] : [72, 48];
  const low = small ? [100, 32] : [72, 34];
  const y = (small ? 10 : 12) + drop * (small ? 0.4 : 0.6);
  let sea = '';
  if (!small) for (let i = 0; i < 4; i++) sea += `M0 ${104 + i * 5}H120`;
  const inner = `<rect width="120" height="120" fill="#0e131b"/>` + (small ? '' : `<path d="${sea}" stroke="${color}" stroke-opacity="0.35" stroke-width="1.4"/>` + p('M19 4H23V116H19Z', '#8d7a52') + p('M17 2H25V6H17Z', '#d9b56a')) +
    (small ? `<rect x="3" y="6" width="5" height="108" fill="${color}"/>` : '') + flag(name[0], x, y, ...big) + flag(name[1] ?? name[0], x, y + big[1] + (small ? 6 : 5), ...low);
  return { box: [0, 0, 120], inner: off ? `<g filter="grayscale(1)">${inner}</g>` : inner };
}

export const face = makeFace(draw);
export const installPaints = () => {};
