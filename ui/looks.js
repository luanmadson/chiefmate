// An agent's look: what its portrait (ui/faces.js) is drawn from. The "look" of its settings (docs/crew.md) is checked
// field by field: kinds only from the lists below, colors only as a name of theirs or #rrggbb. Whatever is missing or
// wrong comes from the agent's id, always the same, so every agent has a face of its own.

export const KINDS = {
  features: ['strong', 'soft'],
  shape: ['oval', 'round', 'square', 'long', 'heart', 'angular'],
  nose: ['straight', 'broad', 'aquiline', 'small'],
  brows: ['straight', 'arched', 'thick', 'thin'],
  hair: ['bald', 'shaved', 'crew', 'side', 'swept', 'quiff', 'receding', 'horseshoe', 'curly', 'afro', 'shaggy', 'bob', 'bangs', 'long', 'wavy', 'bun', 'ponytail'],
  beard: ['none', 'stubble', 'moustache', 'goatee', 'short', 'full', 'long'],
  glasses: ['none', 'round', 'square', 'browline', 'half'],
  age: ['young', 'adult', 'mature', 'senior'],
  clothes: ['suit', 'blazer', 'shirt', 'polo', 'tee', 'turtleneck', 'sweater', 'hoodie', 'vest', 'jacket', 'blouse', 'uniform'],
  accessory: ['none', 'cap', 'beret', 'hardhat', 'headset', 'earrings', 'pencil', 'scarf'],
};

export const COLORS = {
  skin: { porcelain: '#f2d2bd', fair: '#eac0a0', rosy: '#e2ad90', beige: '#d8a47c', olive: '#c49468', tan: '#b27d52', bronze: '#9a6640', brown: '#7e4f30', deep: '#623b25', ebony: '#4a2d1f' },
  eyes: { brown: '#5c3a20', dark: '#2e1c12', hazel: '#83622e', green: '#4d7a55', blue: '#4a7fb0', grey: '#728594' },
  hairColor: { black: '#1b1716', espresso: '#33221a', brown: '#54351f', chestnut: '#75432a', auburn: '#8c3f22', copper: '#b4602c', blond: '#c39a58', ash: '#8d7d68', iron: '#5d5f63', silver: '#a5a8ac', white: '#dedcd6' },
};

const CLOTHES = ['#2f4a6d', '#6d2f38', '#2f5d4c', '#5b4a7a', '#8a5a2b', '#3d4650', '#a3462f', '#23606b', '#7a6a3a', '#4b3a35', '#8c8577', '#1f3350'];
const BACKDROPS = ['#27506b', '#6b4a2a', '#2c5a47', '#553a63', '#70392f', '#4a5560', '#7a6230', '#26595c', '#5f2f47', '#3f4a78'];

const hex = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
const own = (o, k) => (typeof k === 'string' && Object.hasOwn(o, k) ? o[k] : null);

// A number from a text (FNV-1a), then a sequence of numbers from it (mulberry32): the same id, the same face.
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

const HAIR = {
  strong: ['crew', 'side', 'swept', 'quiff', 'receding', 'curly', 'shaggy', 'shaved', 'afro', 'horseshoe'],
  soft: ['bob', 'bangs', 'long', 'wavy', 'bun', 'ponytail', 'curly', 'afro'],
};
const HAIR_COLORS = {
  young: ['black', 'espresso', 'brown', 'chestnut', 'auburn', 'copper', 'blond'],
  adult: ['black', 'espresso', 'brown', 'chestnut', 'auburn', 'blond', 'ash'],
  mature: ['espresso', 'brown', 'ash', 'iron', 'iron', 'silver'],
  senior: ['iron', 'silver', 'silver', 'white'],
};
// What an agent's "face" setting (its role's accessory) asks of a look that doesn't say.
const FROM_FACE = { glasses: { glasses: 'square' }, monocle: { glasses: 'round' }, beret: { accessory: 'beret' }, headset: { accessory: 'headset' } };

/** A whole, safe look from the agent's "look" (anything), filled in from its id. Never throws. */
export function lookOf(look, seed = '', legacyFace = null) {
  const given = look && typeof look === 'object' && !Array.isArray(look) ? look : {};
  const next = sequence(seed);
  const any = list => list[Math.floor(next() * list.length)];
  const kind = (field, value) => (KINDS[field].includes(given[field]) ? given[field] : value);
  const color = (field, value) => own(COLORS[field], given[field]) ?? hex(given[field]) ?? COLORS[field][value];
  const legacy = own(FROM_FACE, legacyFace) ?? {};
  const features = kind('features', any(KINDS.features));
  const age = kind('age', any(['young', 'adult', 'adult', 'mature', 'mature', 'senior']));
  const skin = color('skin', any(Object.keys(COLORS.skin)));
  const hair = kind('hair', any(HAIR[features]));
  const beard = any(['none', 'none', 'stubble', 'short', 'full', 'goatee', 'moustache']);
  const glasses = any(['none', 'none', 'none', 'round', 'square', 'browline']);
  const accessory = any(features === 'soft' ? ['none', 'earrings', 'earrings', 'scarf'] : ['none', 'none', 'none', 'scarf']);
  return {
    features, age, skin, hair,
    hairColor: color('hairColor', any(HAIR_COLORS[age])),
    shape: kind('shape', any(KINDS.shape)),
    nose: kind('nose', any(KINDS.nose)),
    brows: kind('brows', any(features === 'soft' ? ['arched', 'thin', 'straight'] : ['straight', 'thick', 'arched'])),
    eyes: color('eyes', any(Object.keys(COLORS.eyes))),
    beard: kind('beard', features === 'soft' ? 'none' : beard),
    glasses: kind('glasses', legacy.glasses ?? glasses),
    clothes: kind('clothes', any(KINDS.clothes.filter(x => x !== 'uniform' && x !== (features === 'soft' ? 'vest' : 'blouse')))),
    clothesColor: hex(given.clothesColor) ?? any(CLOTHES),
    accent: hex(given.accent) ?? any(CLOTHES),
    backdrop: hex(given.backdrop) ?? any(BACKDROPS),
    accessory: kind('accessory', legacy.accessory ?? accessory),
  };
}
