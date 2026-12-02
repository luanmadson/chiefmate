// A document in the file viewer (a Markdown file), beyond the conversation's simple rendering: its tables as real
// tables and its images from the same copy or run branch. Nothing from the network: an image on the web stays a link,
// never loaded. Pure functions: ui/app.js draws with them (md() with its "doc" option); scripts/unit.mjs tests them.

/** A Markdown table's line split in cells: "| a | b \| c |" -> ["a", "b | c"]. */
const cellsOf = line => {
  const s = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  return s.split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
};

/**
 * A Markdown table from its lines: { head, align, rows }, every row as wide as the header (align: 'left', 'center',
 * 'right' or ''), or null when its second line is not the "| --- | :-: |" line (then it is shown as written).
 */
export function mdTable(lines) {
  if (!lines || lines.length < 2) return null;
  const marks = cellsOf(lines[1]);
  if (!marks.length || !marks.every(c => /^:?-{1,}:?$/.test(c))) return null;
  const head = cellsOf(lines[0]);
  const width = head.length;
  const align = Array.from({ length: width }, (_, i) => {
    const c = marks[i] ?? '';
    return c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : '';
  });
  const rows = lines.slice(2).map(l => {
    const r = cellsOf(l);
    return Array.from({ length: width }, (_, i) => r[i] ?? '');
  });
  return { head, align, rows };
}

/**
 * Where a document's image is, from the document's own place in the viewer (doc: { path } on the disk, or { run, file }
 * in a run's branch): { ref } to show through /api/files/raw, { remote } for an http(s) address (a link, never loaded),
 * or null when it can't be found from there (an absolute path from the root of a copy on disk) or has any other scheme:
 * javascript:, data:, file:… never become a link, as they would run in the app's own page.
 */
export function docImage(src, doc) {
  const s = String(src ?? '').trim().replace(/^<|>$/g, '').trim();
  if (!s) return null;
  if (s.startsWith('//')) return { remote: `https:${s}` };
  if (/^[a-z][a-z\d+.-]*:/i.test(s) && !/^[a-z]:[\\/]/i.test(s)) return /^https?:\/\//i.test(s) ? { remote: s } : null;
  let rel;
  try {
    rel = decodeURIComponent(s.split(/[?#]/)[0]);
  } catch {
    rel = s.split(/[?#]/)[0];
  }
  if (/^[a-z]:[\\/]/i.test(rel)) return { ref: { path: rel } };
  const join = (base, parts) => {
    const out = [...base];
    for (const p of parts) {
      if (!p || p === '.') continue;
      if (p === '..') {
        if (!out.length) return null;
        out.pop();
      } else out.push(p);
    }
    return out;
  };
  const parts = rel.split(/[\\/]/);
  if (doc?.file) {
    const base = rel.startsWith('/') ? [] : doc.file.split('/').slice(0, -1);
    const file = join(base, parts);
    return file && file.length ? { ref: { run: doc.run, file: file.join('/') } } : null;
  }
  if (doc?.path && !rel.startsWith('/')) {
    const sep = doc.path.includes('\\') ? '\\' : '/';
    const all = doc.path.split(/[\\/]/);
    const root = all[0] === '' ? [''] : [];
    const path = join(all.slice(root.length, -1), parts);
    return path && path.length ? { ref: { path: [...root, ...path].join(sep) } } : null;
  }
  return null;
}
