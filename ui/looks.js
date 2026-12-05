// An agent's look: what its portrait (ui/faces.js) is drawn from. The "look" of its settings (docs/crew.md) is checked
// field by field: kinds only from the lists below, the color only as #rrggbb. Whatever is missing or wrong comes from the
// agent's id, always the same, so every agent has a portrait of its own. Gender is never drawn from the id: an agent
// whose look does not declare its features is neutral.

export const KINDS = {
  features: ['strong', 'soft'],
  head: ['square', 'broad', 'long', 'oval', 'round', 'even'],
  kit: ['none', 'cap', 'comms', 'loupe', 'butler', 'pen', 'hardhat', 'beret', 'phones', 'goggles', 'visor', 'monocle', 'scarf', 'headphones', 'tie', 'scholar', 'bowler'],
};

// The kits an id may get by itself: none with a moustache, a beard or a heavy jaw plate, so the id never hints at a gender.
const ANY_KIT = ['none', 'comms', 'loupe', 'hardhat', 'beret', 'phones', 'goggles', 'visor', 'monocle', 'scarf', 'headphones'];
// What an agent's "face" setting (its role's accessory) asks of a look that doesn't say.
const FROM_FACE = { cap: 'cap', hardhat: 'hardhat', beret: 'beret', headset: 'phones', glasses: 'pen', monocle: 'loupe' };

const hex = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
const own = (o, k) => (typeof k === 'string' && Object.hasOwn(o, k) ? o[k] : null);

// A number from a text (FNV-1a), then a sequence of numbers from it (mulberry32): the same id, the same portrait.
function sequence(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let x = Math.imul(h ^ (h >>> 15), 1 | h);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// A color of its own for an agent with none: a hue from the id, bright enough on the dark tile.
function hue(h, l) {
  const f = k => {
    const x = (k + h / 30) % 12;
    return Math.round(255 * (l - 0.3 * Math.max(-1, Math.min(x - 3, 9 - x, 1))));
  };
  return `#${[0, 8, 4].map(k => f(k).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A whole, safe look from the agent's "look" (anything): { features: strong, soft or neutral, head, kit, color }.
 * `color` is the agent's own (its settings' "color"), used when the look gives none; `legacyFace` its role's accessory.
 * Never throws.
 */
export function lookOf(look, seed = '', legacyFace = null, color = null) {
  const given = look && typeof look === 'object' && !Array.isArray(look) ? look : {};
  const next = sequence(seed);
  const any = list => list[Math.floor(next() * list.length)];
  const kind = (field, value) => (KINDS[field].includes(given[field]) ? given[field] : value);
  const head = any(KINDS.head);
  const kit = own(FROM_FACE, legacyFace) ?? any(ANY_KIT);
  const tone = hue(next() * 360, 0.54 + next() * 0.12);
  return {
    features: KINDS.features.includes(given.features) ? given.features : 'neutral',
    head: kind('head', head),
    kit: kind('kit', kit),
    color: hex(given.color) ?? hex(color) ?? tone,
  };
}
