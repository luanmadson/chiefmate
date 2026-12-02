// The images the owner attaches to a message in the app's conversations (the manager's and the live sessions'): kept
// in data/attachments/<conversation>/ (manager/, or session/<id>/) under a random id, read by the agent from there and
// by the app for its thumbnails, never copied anywhere else, and deleted 30 days after they came.
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { denyRules } from './access.mjs';
import { t } from './i18n.mjs';
import { DATA, ensureDir } from './util.mjs';

export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const KEEP_DAYS = 30;
const DAY_MS = 24 * 3600_000;

// The kinds taken, told by their first bytes (never by the name), with the extension their files get.
const KINDS = [
  { ext: 'png', mime: 'image/png', test: b => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'jpg', mime: 'image/jpeg', test: b => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'gif', mime: 'image/gif', test: b => b.length >= 6 && ['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString('latin1')) },
  { ext: 'webp', mime: 'image/webp', test: b => b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
];
const ID = /^[0-9a-f]{20}\.(png|jpg|gif|webp)$/;
const SESSION = /^session\/([\w.-]+)$/;

/** The kind of an image by its first bytes: { ext, mime }, or null when it is none of PNG, JPEG, GIF and WebP. */
export function imageKind(bytes) {
  const kind = KINDS.find(k => k.test(Buffer.from(bytes ?? [])));
  return kind ? { ext: kind.ext, mime: kind.mime } : null;
}

/** The content type of a stored image, by its id. */
export const imageMime = id => KINDS.find(k => k.ext === String(id).split('.').pop())?.mime ?? 'application/octet-stream';

/** Whether an id is one Chiefmate gives (nothing else can name a path). */
export const validImageId = id => ID.test(String(id ?? ''));

/** The folder of a conversation ("manager", or "session/<id>"), or null for a name that is not one. */
export function conversationDir(conversation, data = DATA) {
  const name = String(conversation ?? '');
  const session = name.match(SESSION);
  if (name === 'manager') return path.join(data, 'attachments', 'manager');
  if (session && !session[1].includes('..')) return path.join(data, 'attachments', 'session', session[1]);
  return null;
}

/** A stored image's file, or null when the conversation or the id is not valid. It may be gone (pruned). */
export function imageFile(conversation, id, data = DATA) {
  const dir = conversationDir(conversation, data);
  return dir && validImageId(id) ? path.join(dir, id) : null;
}

const refused = (message, code) => Object.assign(new Error(message), { code });

/**
 * Keeps an image the owner uploaded, before the message that carries it is sent. Returns { id, size, mime }; refuses
 * (error.code 413 or 415) one too big or of another kind.
 */
export function saveImage(conversation, bytes, data = DATA) {
  const dir = conversationDir(conversation, data);
  if (!dir) throw refused(t('Unknown conversation.'), 400);
  if (bytes.length > MAX_IMAGE_BYTES) throw refused(t('The image is too big: at most {size} MB.', { size: MAX_IMAGE_BYTES / 1024 / 1024 }), 413);
  const kind = imageKind(bytes);
  if (!kind) throw refused(t('Only PNG, JPEG, WebP and GIF images can be attached.'), 415);
  const id = `${randomBytes(10).toString('hex')}.${kind.ext}`;
  writeFileSync(path.join(ensureDir(dir), id), bytes);
  return { id, size: bytes.length, mime: kind.mime };
}

/**
 * The images of a message, checked: a list of ids (none: []), at most MAX_IMAGES, each one uploaded to this
 * conversation and still there. Throws a plain error for anything else.
 */
export function takeImages(conversation, ids, data = DATA) {
  if (ids == null) return [];
  if (!Array.isArray(ids)) throw new Error(t('The images of a message must be a list.'));
  const list = [...new Set(ids.map(String))];
  if (list.length > MAX_IMAGES) throw new Error(t('At most {count} images per message.', { count: MAX_IMAGES }));
  for (const id of list) {
    const file = imageFile(conversation, id, data);
    if (!file || !existsSync(file)) throw new Error(t('An image of this message is no longer here: attach it again.'));
  }
  return list;
}

/** Deletes a message's images (a message taken out of a queue before it went). */
export function deleteImages(conversation, ids, data = DATA) {
  for (const id of ids ?? []) {
    const file = imageFile(conversation, id, data);
    if (file) rmSync(file, { force: true });
  }
}

/** Moves a message's images to another conversation (a "Work now" one started again with the message). */
export function moveImages(from, to, ids, data = DATA) {
  for (const id of ids ?? []) {
    const [file, target] = [imageFile(from, id, data), imageFile(to, id, data)];
    if (!file || !target || !existsSync(file)) continue;
    ensureDir(path.dirname(target));
    renameSync(file, target);
  }
}

/**
 * The lines that carry a message's images to the agent, one per image with its absolute path: Claude Code opens it
 * with the Read tool (which shows images); Codex gets the files with -i (codexArgs), and the lines name them. An
 * image deleted since (30 days) is told as such.
 */
export function imageLines(conversation, ids, { tool = 'claude', data = DATA } = {}) {
  return (ids ?? []).map(id => {
    const file = imageFile(conversation, id, data);
    if (!file || !existsSync(file)) return `[An image attached here was deleted since (Chiefmate keeps them ${KEEP_DAYS} days): ${id}]`;
    return tool === 'codex' ? `[Image attached to this message, given to you with it: ${file}]` : `[Image attached to this message: ${file} (open it with the Read tool to see it)]`;
  });
}

/** A message's text with its images' lines after it (an image-only message is the lines alone). */
export const withImages = (text, conversation, ids, options) => [String(text ?? ''), ...imageLines(conversation, ids, options)].filter(Boolean).join('\n');

/** The files of a message's images still there, for Codex's -i. */
export const imageFiles = (conversation, ids, data = DATA) => (ids ?? []).map(id => imageFile(conversation, id, data)).filter(f => f && existsSync(f));

/**
 * What a turn of a live session needs to read its conversation's images: the folder (--add-dir), and the deny rules
 * with that folder open. Where data/ is denied whole (the agent in charge), every other place of data/ stays denied.
 * Returns { addDirs, disallowed }; with no folder yet, nothing changes.
 */
export function attachmentAccess(conversation, disallowed = [], data = DATA) {
  const dir = conversationDir(conversation, data);
  if (!dir || !existsSync(dir)) return { addDirs: [], disallowed };
  const whole = denyRules(data);
  if (!whole.every(r => disallowed.includes(r))) return { addDirs: [dir], disallowed };
  const others = [];
  let at = data;
  for (const part of path.relative(data, dir).split(path.sep)) {
    for (const name of readdirSync(at)) {
      if (name === part) continue;
      const full = path.join(at, name);
      others.push(...denyRules(full, isFolder(full)));
    }
    at = path.join(at, part);
  }
  return { addDirs: [dir], disallowed: [...disallowed.filter(r => !whole.includes(r)), ...others] };
}

function isFolder(p) {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Deletes the images older than KEEP_DAYS (sent or never sent), and the folders left empty. Returns how many went.
 */
export function pruneAttachments({ data = DATA, at = Date.now(), keepMs = KEEP_DAYS * DAY_MS } = {}) {
  const root = path.join(data, 'attachments');
  let gone = 0;
  const sweep = dir => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        sweep(full);
        try {
          if (!readdirSync(full).length && full !== path.join(root, 'manager') && full !== path.join(root, 'session')) rmdirSync(full);
        } catch {
          // in use, or gone meanwhile
        }
      } else {
        try {
          if (at - statSync(full).mtimeMs > keepMs) {
            rmSync(full, { force: true });
            gone++;
          }
        } catch {
          // gone meanwhile
        }
      }
    }
  };
  sweep(root);
  return gone;
}

// When the images were last pruned (at the server's start, then once a day).
let pruned = 0;

/** Prunes the images when a day has passed since the last time (the server's periodic tick). Returns how many went. */
export function pruneDue(at = Date.now(), data = DATA) {
  if (at - pruned < DAY_MS) return 0;
  pruned = at;
  try {
    return pruneAttachments({ data, at });
  } catch (error) {
    console.error(`Attachments: ${error.message}`);
    return 0;
  }
}
