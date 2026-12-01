// The images attached to a message in the app's conversations (src/attachments.mjs on the server): the limits, the
// size an image is reduced to before it goes, and what a paste brings.

export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
// A photo's long side is reduced to this before it goes: enough to read a screen, far lighter.
export const IMAGE_SIDE = 2000;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/**
 * What an image becomes before it goes: null when it goes as it is (a kind taken, its long side within IMAGE_SIDE, or
 * a GIF, which would lose its motion), else { width, height, type }: a PNG stays PNG (a screen print keeps its sharp
 * text), anything else becomes JPEG.
 */
export function resizeTo(width, height, type) {
  if (type === 'image/gif') return null;
  const side = Math.max(width, height);
  if (side <= IMAGE_SIDE && IMAGE_TYPES.includes(type)) return null;
  const scale = Math.min(1, IMAGE_SIDE / side);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), type: type === 'image/png' ? 'image/png' : 'image/jpeg' };
}

/**
 * The images a paste brings ([] when none): with text copied alongside (a spreadsheet's cells come with a picture of
 * them), the text is what goes into the field.
 */
export function pastedImages(clipboard) {
  const files = [...(clipboard?.files ?? [])].filter(f => String(f.type).startsWith('image/'));
  if (!files.length || String(clipboard.getData?.('text/plain') ?? '').trim()) return [];
  return files;
}

/** The address of an attached image, for the thumbnails: conversation "manager", or "session/<id>". */
export const imageUrl = (conversation, id) => `/api/attachments/${conversation.split('/').map(encodeURIComponent).join('/')}/${encodeURIComponent(id)}`;
