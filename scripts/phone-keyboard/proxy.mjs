// The remote access's stand-in: the phone opens the app at http://phone.test:<port> (mapped to this computer by the
// browser), so the app sees itself on another device, as through Tailscale Serve. Each request goes on to the temporary
// Chiefmate with its own address (Host, Origin) and the temporary owner's key, uncompressed. A run's feed comes back as
// a step at work (the made-up runs have no process), and a message to the agent is taken here and shown in its talk.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export function startProxy({ port, target, data, patchState = null, patchAll = () => null }) {
  const sent = new Map(); // run → the owner's messages written in its panel
  const key = () => {
    try {
      return readFileSync(path.join(data, 'security', 'owner-key'), 'utf8').trim();
    } catch {
      return '';
    }
  };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url, 'http://phone.test');
      // A message to the agent of a made-up run: kept here, as if it waited for a safe point.
      if (req.method === 'POST' && url.pathname === '/api/run/talk') {
        const { run, text, replyTo } = JSON.parse(body.toString() || '{}');
        if (!sent.has(run)) sent.set(run, []);
        sent.get(run).push({ id: `o${Date.now()}`, at: new Date().toISOString(), who: 'owner', step: 1, text, status: 'pending', ...(replyTo ? { replyTo } : {}) });
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, via: 'talk' }));
      }
      const to = typeof target === 'function' ? target() : target;
      const headers = { ...req.headers, host: `127.0.0.1:${to}` };
      delete headers['accept-encoding'];
      if (headers.origin) headers.origin = `http://127.0.0.1:${to}`;
      if (headers.referer) headers.referer = headers.referer.replace(/^http:\/\/phone\.test:\d+/, `http://127.0.0.1:${to}`);
      if (req.method === 'POST' && key()) headers['x-chiefmate-owner'] = key();
      const out = http.request({ host: '127.0.0.1', port: to, method: req.method, path: req.url, headers }, upstream => {
        const feed = url.pathname.match(/^\/api\/run\/([^/]+)\/feed$/);
        // the state, changed by the scene (patchState): a made-up run shown at work, for one
        const state = url.pathname === '/api/state' && patchState;
        // every answer, in a scene whose texts are all made long (patchAll: what changes it)
        const any = url.pathname.startsWith('/api/') && /json/.test(upstream.headers['content-type'] ?? '') && patchAll();
        if ((!feed && !state && !any) || upstream.statusCode !== 200) {
          res.writeHead(upstream.statusCode, upstream.headers);
          return upstream.pipe(res);
        }
        const parts = [];
        upstream.on('data', c => parts.push(c));
        upstream.on('end', async () => {
          const f = JSON.parse(Buffer.concat(parts).toString());
          if (state) await patchState(f);
          else if (feed) {
            Object.assign(f, { live: true, talking: true, stepStatus: 'running', doing: f.doing ?? 'Rodando os testes do frete' });
            f.talk = [...(f.talk ?? []), ...(sent.get(decodeURIComponent(feed[1])) ?? [])];
          }
          const text = JSON.stringify(any ? any(f) : f);
          const { 'content-length': _, ...rest } = upstream.headers;
          res.writeHead(200, { ...rest, 'content-length': Buffer.byteLength(text) });
          res.end(text);
        });
      });
      out.on('error', error => {
        res.writeHead(502);
        res.end(String(error.message));
      });
      out.end(body);
    });
  });
  server.forget = () => sent.clear(); // a fresh Chiefmate for the next screen: no message of the one before
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}
