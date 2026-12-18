// A small HTTPS download for Windows Codex shells without Schannel credentials. The hook only translates a
// standalone command. All network access and any output file stay in the original sandbox, never in the hook.
import { createWriteStream, realpathSync, unlinkSync } from 'node:fs';
import { get } from 'node:https';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_REDIRECTS = 5;

// Only the common subset: GET/HEAD, optional redirects and a new relative output file. No headers, expansion,
// cookies, config files, request bodies, custom certificate settings, pipelines or script expressions.
export function downloadRequest(command) {
  if (typeof command !== 'string' || !/^(?:curl(?:\.exe)?|Invoke-WebRequest)\s/i.test(command.trim())) return null;
  const words = [];
  let rest = command.trim();
  while (rest) {
    const m = /^(?:'([^'\r\n]*)'|"([^"$\x60\r\n]*)"|([a-zA-Z0-9_:./\\?=%#+,~@-]+))(?=[ \t]|$)/.exec(rest);
    if (!m || m[0].length > 4096) return null;
    words.push(m[1] ?? m[2] ?? m[3]);
    rest = rest.slice(m[0].length).replace(/^[ \t]+/, '');
  }
  const iwr = /^invoke-webrequest$/i.test(words.shift());
  const spec = { follow: iwr, head: false, fail: iwr, seconds: 30 };
  while (words.length) {
    const part = words.shift();
    const flag = iwr ? part.toLowerCase() : part;
    if (!iwr && /^-[fsSLI]+$/.test(flag)) {
      spec.head ||= flag.includes('I');
      spec.fail ||= flag.includes('f');
      spec.follow ||= flag.includes('L');
    } else if (!iwr && flag === '--location') spec.follow = true;
    else if (!iwr && flag === '--head') spec.head = true;
    else if (!iwr && flag === '--fail') spec.fail = true;
    else if (iwr && flag === '-usebasicparsing') continue;
    else if (!iwr && ['--silent', '--show-error'].includes(flag)) continue;
    else if (iwr ? flag === '-outfile' : ['-o', '--output'].includes(flag)) {
      if (spec.file || !words[0] || !safeOutput(words[0])) return null;
      spec.file = words.shift();
    } else if (iwr ? flag === '-timeoutsec' : ['-m', '--max-time'].includes(flag)) {
      if (!/^(?:[1-9]\d?|1[01]\d|120)$/.test(words[0] ?? '')) return null;
      spec.seconds = Number(words.shift());
    } else if (!iwr && ['-A', '--user-agent'].includes(flag)) {
      if (!words[0] || !/^[\x20-\x7e]{1,256}$/.test(words[0])) return null;
      spec.agent = words.shift();
    } else if (!iwr && ['-w', '--write-out'].includes(flag)) {
      if (!/^(?:%\{(?:http_code|size_download)\}| |\\n){1,10}$/.test(words[0] ?? '')) return null;
      spec.format = words.shift();
    } else {
      const url = iwr && flag === '-uri' ? words.shift() : part;
      if (spec.url || !/^https:\/\/[^\s]+$/i.test(url ?? '')) return null;
      spec.url = url;
    }
  }
  if (!spec.url || (iwr && !spec.file) || !URL.canParse(spec.url) || !allowed(new URL(spec.url))) return null;
  return spec;
}

const allowed = url => url.protocol === 'https:' && !url.username && !url.password && !/^(?:api|uploads)\.github\.com\.?$/i.test(url.hostname);

function safeOutput(file) {
  return /^(?:\.?[\\/])?(?:\.tmp[\\/])?[\p{L}\p{N}_ -][\p{L}\p{N}_. \\/-]*$/u.test(file) &&
    !path.win32.isAbsolute(file) && !file.includes('..') && !/(^|[\\/])(\.git|con|aux|prn|nul|com\d|lpt\d)(?:[ .\\/]|$)/i.test(file);
}

export function downloadCommand(spec) {
  const file = fileURLToPath(import.meta.url).replaceAll("'", "''");
  const payload = Buffer.from(JSON.stringify(spec)).toString('base64url');
  return "node '" + file + "' " + payload;
}

function request(url, options) {
  return new Promise((resolve, reject) => get(url, options, resolve).once('error', reject));
}

export async function download(spec, send = request, output = process.stdout) {
  const signal = AbortSignal.timeout(spec.seconds * 1000);
  const options = { signal, rejectUnauthorized: true, method: spec.head ? 'HEAD' : 'GET', headers: { 'User-Agent': spec.agent || 'curl/8' } };
  let url = new URL(spec.url);
  for (let i = 0; ; i++) {
    if (!allowed(url)) {
      throw new Error('This download needs an HTTPS address without credentials or a GitHub API endpoint.');
    }
    const res = await send(url, options);
    const code = res.statusCode;
    if (spec.follow && [301, 302, 303, 307, 308].includes(code) && res.headers.location) {
      res.destroy();
      if (i >= MAX_REDIRECTS) throw new Error('Too many redirects.');
      url = new URL(res.headers.location, url);
      continue;
    }
    let dest = output;
    let bytes = 0;
    let created = false;
    try {
      if (spec.fail && code >= 400) throw new Error('HTTP ' + code);
      if (spec.file) {
        if (!safeOutput(spec.file)) throw new Error('Expected a new relative file in the project.');
        const rel = path.relative(realpathSync('.'), realpathSync(path.dirname(spec.file)));
        if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Output folder outside the project.');
        dest = createWriteStream(spec.file, { flags: 'wx' });
        dest.once('open', () => { created = true; });
      }
      async function* body() {
        if (spec.head) {
          yield 'HTTP/' + res.httpVersion + ' ' + code + ' ' + res.statusMessage + '\r\n' +
            Object.entries(res.headers).map(([k,v]) => k + ': ' + v + '\r\n').join('') + '\r\n';
        }
        for await (const buf of res) {
          bytes += buf.length;
          if (bytes > MAX_BYTES) throw new Error('Download exceeded 64 MiB.');
          yield buf;
        }
      }
      await pipeline(body(), dest, { end: !!spec.file, signal });
    } catch (error) {
      res.destroy();
      if (created) try { unlinkSync(spec.file); } catch {}
      throw error;
    }
    if (spec.format) output.write(spec.format.replaceAll('%{http_code}', String(code)).replaceAll('%{size_download}', String(bytes)).replaceAll('\\n', '\n'));
    return;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    await download(JSON.parse(Buffer.from(process.argv[2], 'base64url')));
  } catch (error) {
    console.error('HTTPS download failed:', error.code || error.message);
    process.exitCode = 1;
  }
}
