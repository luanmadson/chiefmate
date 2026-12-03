// Shared by the directions of the study: colors, the state's mark and frame, and the svg around each drawing.
export const n = v => Math.round(v * 10) / 10;
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
export const mix = (a, b, k) => `#${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * Math.min(1, Math.max(0, k))).toString(16).padStart(2, '0')).join('')}`;
export const light = c => rgb(c).reduce((sum, v, i) => sum + v * [0.3, 0.59, 0.11][i], 0) / 255;
export const INK = '#0b0d10';
export const p = (d, fill, more = '') => `<path d="${d}" fill="${fill}"${more ? ` ${more}` : ''}/>`;
export const s = (d, color, width, more = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"${more ? ` ${more}` : ''}/>`;
export const colorOf = agent => (/^#[0-9a-f]{6}$/i.test(agent?.color ?? '') ? agent.color : '#8a93a0');

// tone: the color of the frame and of the mark's plate; glyph: its sign, drawn on a 10 x 10 plate.
export const STATES = {
  idle: {},
  still: {},
  queued: { tone: '#8a93a0', glyph: s('M2.4 2H7.6L2.4 8H7.6Z', INK, 1.5), dashed: true },
  working: { tone: 'agent', glyph: p('M2.8 1.6L8.4 5L2.8 8.4Z', INK), busy: true },
  reviewing: { tone: 'agent', glyph: `<circle cx="4.2" cy="4.2" r="2.6" fill="none" stroke="${INK}" stroke-width="1.6"/>` + s('M6.2 6.2L9 9', INK, 1.9), busy: true },
  thinking: { tone: 'agent', glyph: p('M0.9 4H2.9V6H0.9ZM4 4H6V6H4ZM7.1 4H9.1V6H7.1Z', INK), busy: true },
  planning: { tone: 'agent', glyph: s('M5 9V5.6M1.6 1V4L5 6L8.4 4V1', INK, 1.7), busy: true },
  waiting: { tone: '#f0883e', glyph: p('M2 1.8H4.2V8.2H2ZM5.8 1.8H8V8.2H5.8Z', INK) },
  done: { tone: '#5bb383', glyph: s('M1.6 5.2L4.2 7.8L8.6 2.2', INK, 1.9) },
  failed: { tone: '#ff5c52', glyph: s('M2 2L8 8M8 2L2 8', INK, 2) },
  offline: { off: true, dashed: true },
};

// The frame and the mark over a drawing of side w at (x, y): the mark takes more of a small portrait, to read at 20 px.
export function frame(state, color, x, y, w, px, left = false, marked = true) {
  const m = STATES[state] ?? {};
  const u = w / px; // one screen pixel
  const tone = m.tone === 'agent' ? color : m.tone;
  const wide = tone ? (px < 44 ? 1.6 : 2) * u : u;
  const line = `<rect class="face-frame" x="${n(x + wide / 2)}" y="${n(y + wide / 2)}" width="${n(w - wide)}" height="${n(w - wide)}" fill="none" stroke="${tone ?? '#3a4350'}" stroke-width="${n(wide)}"${m.dashed ? ` stroke-dasharray="${n(3 * u)} ${n(2 * u)}"` : ''}/>`;
  if (!m.glyph || !marked) return line;
  const side = Math.max(px < 44 ? 10 : 16, px * (px < 44 ? 0.42 : 0.24)) * u;
  const k = n((side / 10) * 100) / 100;
  return `${line}<g transform="translate(${n(left ? x : x + w - side)} ${n(y + w - side)})"><rect x="${n(left ? 0 : -u)}" y="${n(-u)}" width="${n(side + u)}" height="${n(side + u)}" fill="${INK}"/><rect width="${n(side)}" height="${n(side)}" fill="${tone}"/><g${m.busy ? ' class="face-mark-busy"' : ''} transform="scale(${k})">${m.glyph}</g></g>`;
}

const escapeAttr = v => String(v).replace(/[&"<>]/g, c => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]);

/** A face(agent, state, size, label) from a drawing: draw({ agent, color, state, px, small }) gives { box: [x, y, w], inner, markLeft }. */
export function makeFace(draw, marked = true) {
  const cache = new Map();
  return function face(agent, state = 'idle', size = 48, label = '') {
    const name = Object.hasOwn(STATES, state) ? state : 'idle';
    const px = Number(size) || 48;
    const key = JSON.stringify([agent?.id, agent?.project, agent?.name, agent?.look, agent?.bot, agent?.color, agent?.rank, agent?.mark, name, px]);
    if (!cache.has(key)) {
      const color = colorOf(agent);
      const { box: [x, y, w], inner, markLeft } = draw({ agent: agent ?? {}, color, state: name, px, small: px < 44 });
      cache.set(key, { viewBox: `${x} ${y} ${w} ${w}`, inner: inner + frame(name, color, x, y, w, px, markLeft, marked) });
    }
    const made = cache.get(key);
    const a11y = label ? `role="img" aria-label="${escapeAttr(label)}"` : 'aria-hidden="true"';
    return `<svg class="face face-${name}" viewBox="${made.viewBox}" width="${px}" height="${px}" ${a11y}>${made.inner}</svg>`;
  };
}

/** The same with the frame only: the drawing itself shows the state's sign. */
export const makeBare = draw => makeFace(draw, false);
