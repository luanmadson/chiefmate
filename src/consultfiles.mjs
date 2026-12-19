// A consultation's only local tools. This stdio MCP server has no command runner,
// project plugins or write operations. The parent supplies the scope for one turn.
import { closeSync, fstatSync, lstatSync, openSync, readFileSync, readSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const denied = () => { throw new Error('File unavailable for this consultation.'); };
const hidden = /^(?:\.|node_modules$|(?:credentials|auth|chiefmate)\.json$)|\.(?:pem|key|pfx|p12)$/i;
const inside = (root, file) => {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};
const safeName = name => name && !hidden.test(name) && !/[\\/:?*<>"|\x00-\x1f]|[. ]$/.test(name);

// Only paths relative to an assigned root. Reject aliases (including Windows
// junctions), hard links and the caller's denied paths, even on a directory listing.
function locate(scope, name) {
  if (typeof name !== 'string' || name.length > 1024) denied();
  const [key, ...parts] = name.split('/');
  if (!Object.hasOwn(scope.roots, key) || !parts.every(safeName)) denied();
  const root = scope.roots[key];
  if (root.single && parts.length) denied();
  let file = root.path;
  if (!path.isAbsolute(file) || path.relative(file, realpathSync.native(file))) denied();
  for (const part of parts) {
    file = path.join(file, part);
    if (lstatSync(file).isSymbolicLink()) denied();
  }
  if (!inside(root.path, file) || scope.denied.some(dir => inside(dir, file))) denied();
  if (path.relative(file, realpathSync.native(file))) denied();
  const stat = lstatSync(file);
  if (!stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1 || hidden.test(path.basename(file)))) denied();
  if (root.single && !stat.isFile()) denied();
  return { file, stat };
}

export function consultFile(scope, tool, args) {
  const offset = args?.offset ?? 0;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 5_000_000) denied();
  const { file, stat } = locate(scope, args?.path);
  if (tool === 'list_files' && stat.isDirectory()) {
    const names = readdirSync(file).filter(safeName).sort();
    const items = [];
    for (const name of names.slice(offset, offset + 200)) {
      try {
        const child = locate(scope, args.path + '/' + name);
        items.push(name + (child.stat.isDirectory() ? '/' : ''));
      } catch { /* Omit inaccessible entries. */ }
    }
    return { items, next: names.length > offset + 200 ? offset + 200 : null };
  }
  if (tool !== 'read_text' || !stat.isFile()) denied();
  const fd = openSync(file, 'r');
  try {
    const opened = fstatSync(fd);
    if (opened.dev !== stat.dev || opened.ino !== stat.ino || opened.nlink !== 1) denied();
    const buf = Buffer.alloc(24_000);
    const size = readSync(fd, buf, 0, buf.length, offset);
    const bytes = buf.subarray(0, size);
    if (bytes.includes(0)) denied();
    const more = offset + size < opened.size;
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes, { stream: more });
    return { text, next: more ? offset + Buffer.byteLength(text) : null };
  } finally { closeSync(fd); }
}

const inputSchema = {
  type: 'object', properties: { path: { type: 'string' }, offset: { type: 'integer', minimum: 0 } },
  required: ['path'], additionalProperties: false,
};
const tools = [
  { name: 'list_files', description: 'List one allowed directory, e.g. project or project/src. Pass next as offset for more.', inputSchema },
  { name: 'read_text', description: 'Read a UTF-8 file, e.g. project/README.md. Pass next as offset for more.', inputSchema },
];

function serve(scope) {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const send = data => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
  input.on('line', line => {
    let request;
    try { request = JSON.parse(line); } catch { return; }
    const { id, method, params } = request ?? {};
    if (id == null) return;
    if (method === 'initialize') return send({ id, result: {
      protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} },
      serverInfo: { name: 'consultation', version: '1' },
    } });
    if (method === 'ping') return send({ id, result: {} });
    if (method === 'tools/list') return send({ id, result: { tools } });
    if (method !== 'tools/call') return send({ id, error: { code: -32601, message: 'Unknown method' } });
    try {
      const data = consultFile(scope, params.name, params.arguments);
      send({ id, result: { content: [{ type: 'text', text: JSON.stringify(data) }] } });
    } catch {
      send({ id, result: { isError: true, content: [{ type: 'text', text: 'File unavailable for this consultation.' }] } });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  serve(JSON.parse(readFileSync(process.argv[2], 'utf8')));
}
