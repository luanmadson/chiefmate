// The browser of a live session in the app, kept open between its turns. Each turn is a process of Claude Code that
// ends (or is stopped for a message sent meanwhile, an update, the owner's Interrupt) with every process it started, and
// Playwright's MCP server closes its browser with it. So Playwright's server runs in a process of its own, outside that
// tree ("host"), and what Claude Code starts is only a bridge to it. Codex ends every process its tools started with its
// turn, this host among them: a Codex session's agent waits for a sign-in in the same turn (browserSystem, src/sessions.mjs).
//   node browserhost.mjs bridge <record> <session file> <profile> -- <Playwright's command> [arguments]
// The bridge starts the host when there is none, and passes the messages (MCP's JSON lines) both ways over a local pipe,
// whose name and key are in the record (data/browsers/<project>/host-<owner>-<server>.json, out of the crew's reach).
// The host ends by itself: with no browser open between two turns, once the session ended, KEEP_MS after the last turn,
// or when another task of the project needs the browser (YIELD_MS after the last turn: askYield).
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readlinkSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(import.meta.url);
const WINDOWS = process.platform === 'win32';
// What the bridge and the host say to each other: a host of another version is replaced.
const PROTOCOL = 1;
/** How long a browser stays open after the session's last turn. */
export const KEEP_MS = 12 * 3_600_000;
/** How long it stays for the session alone, the owner perhaps signing in, before another task of the project takes it. */
export const YIELD_MS = 30 * 60_000;
// The tests shorten the reading of the session, of the browser and of the time.
const TICK_MS = Number(process.env.CHIEFMATE_BROWSER_TICK_MS) || 5000;

/** Whether a browser is open on a profile (its lock, as Playwright reads it). */
export function profileOpen(profile) {
  if (WINDOWS) {
    try {
      closeSync(openSync(path.join(profile, 'lockfile'), 'r+'));
      return false;
    } catch (error) {
      return error.code !== 'ENOENT';
    }
  }
  try {
    const pid = Number(readlinkSync(path.join(profile, 'SingletonLock')).split('-').pop());
    return pid > 0 && process.kill(pid, 0);
  } catch {
    return false;
  }
}

/** Whether (and why) a host ends now, with no turn connected: "ended", "empty", "idle" or null. idle: ms since the last turn. */
export const hostEnds = ({ ended, open, idle }) => (ended ? 'ended' : !open ? 'empty' : idle >= KEEP_MS ? 'idle' : null);

const readJson = file => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

// The command's own identity: changed in the settings, the host kept for the old one is replaced.
const signature = command => createHash('sha256').update(JSON.stringify([PROTOCOL, command])).digest('hex').slice(0, 16);

/** The program of a command as Windows starts it: an .exe as is; a script (npx.cmd) through cmd.exe, its arguments quoted. */
export function program(command, args, { windows = WINDOWS, env = process.env, exists = existsSync } = {}) {
  if (!windows) return { file: command, args, options: {} };
  const dirs = /[\\/]/.test(command) ? [''] : String(env.PATH ?? env.Path ?? '').split(';').filter(Boolean);
  const names = path.extname(command) ? [command] : ['.com', '.exe', '.bat', '.cmd'].map(e => command + e);
  const found = dirs.flatMap(d => names.map(n => path.join(d, n))).find(f => exists(f)) ?? command;
  if (!/\.(bat|cmd)$/i.test(found)) return { file: found, args, options: {} };
  const meta = text => text.replace(/([()\][%!^"`<>&|;, *?])/g, '^$1');
  // a shim in node_modules/.bin reads its arguments twice
  const twice = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i.test(found);
  const quoted = args.map(a => {
    const once = meta(`"${String(a).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`);
    return twice ? meta(once) : once;
  });
  return { file: env.comspec ?? env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', `"${[meta(path.normalize(found)), ...quoted].join(' ')}"`], options: { windowsVerbatimArguments: true } };
}

/** Calls onLine with each whole line of a stream. */
function lines(stream, onLine) {
  let rest = '';
  stream.setEncoding('utf8');
  stream.on('data', data => {
    const parts = (rest + data).split('\n');
    rest = parts.pop();
    for (const line of parts) if (line.trim()) onLine(line);
  });
}

const parse = line => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

/**
 * The session whose kept browser a process ({ name, cmd }) runs: the host, or the launch that starts it (Node itself, not
 * a shell that mentions them), by the session file in its command line; else null.
 */
export function browserSessionOf(p) {
  if (!/^node(\.exe)?$/i.test(String(p?.name ?? ''))) return null;
  const m = String(p.cmd ?? '').match(/browserhost\.mjs["']?\s+(?:host|launch)\s+(?:"[^"]*"|\S+)\s+(?:"([^"]*)"|(\S+))/i);
  return m ? (m[1] ?? m[2]).split(/[\\/]/).pop().replace(/\.json$/i, '') : null;
}

// ---------- The host ----------

/**
 * Passes MCP's messages between Playwright's server (toServer) and the client connected now, one at a time: the ids of
 * each client's calls become the host's own, the server is initialized once (its first answer serves the later
 * clients), and the calls of a client gone are canceled. connect(send) returns { receive, leave }.
 */
export function relay(toServer) {
  const calls = new Map(); // the host's id: { client, id }
  let next = 0;
  let client = null;
  let welcome = null; // the server's answer to the first initialize
  let welcomed = false;
  const asked = new Map(); // the server's own requests without an answer yet: id -> message
  const refuse = id => toServer({ jsonrpc: '2.0', id, error: { code: -32000, message: 'No session connected.' } });
  return {
    connect(send) {
      const me = { send };
      client = me;
      return {
        receive(msg) {
          if (client !== me) return;
          if (msg.method === 'initialize' && welcome) return send({ jsonrpc: '2.0', id: msg.id, result: welcome });
          if (msg.method === 'notifications/initialized') {
            if (welcomed) return;
            welcomed = true;
          }
          if (msg.method === 'notifications/cancelled') {
            const own = [...calls].find(([, c]) => c.client === me && c.id === msg.params?.requestId)?.[0];
            return own === undefined ? undefined : toServer({ ...msg, params: { ...msg.params, requestId: own } });
          }
          if (msg.method && msg.id !== undefined) {
            calls.set(++next, { client: me, id: msg.id, method: msg.method });
            return toServer({ ...msg, id: next });
          }
          if (!msg.method) {
            if (!asked.delete(msg.id)) return; // the answer to another client's question
          }
          toServer(msg);
        },
        leave() {
          for (const [id, c] of calls) {
            // the first initialize goes on: its answer serves the next client
            if (c.client !== me || c.method === 'initialize') continue;
            calls.delete(id);
            toServer({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id, reason: 'The session turn ended.' } });
          }
          if (client !== me) return;
          client = null;
          for (const id of asked.keys()) refuse(id);
          asked.clear();
        },
      };
    },
    fromServer(msg) {
      if (msg.method) {
        if (msg.id !== undefined) {
          if (!client) return refuse(msg.id);
          asked.set(msg.id, msg);
        }
        return client?.send(msg);
      }
      const call = calls.get(msg.id);
      calls.delete(msg.id);
      if (!call) return;
      if (call.method === 'initialize' && msg.result) welcome = msg.result;
      if (call.client === client) client.send({ ...msg, id: call.id });
    },
  };
}

function host(record, session, profile, command) {
  const key = randomBytes(24).toString('hex');
  const name = `chiefmate-browser-${randomBytes(12).toString('hex')}`;
  const pipe = WINDOWS ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), `${name}.sock`);
  const { file, args, options } = program(command[0], command.slice(1));
  const child = spawn(file, args, { ...options, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let connected = null;
  let used = Date.now();
  let closing = false;
  const wire = relay(msg => child.stdin.writable && child.stdin.write(`${JSON.stringify(msg)}\n`));
  const ended = () => {
    const s = readJson(session);
    // A detached step browser must also stop if the server went away without cleanup.
    if (Number.isSafeInteger(s?.stepOwner) && s.stepOwner > 0) {
      try {
        process.kill(s.stepOwner, 0);
      } catch {
        return true;
      }
    }
    return !s ? !existsSync(session) : s.status === 'ended';
  };
  const forget = () => {
    if (readJson(record)?.pid === process.pid) rmSync(record, { force: true });
    if (!WINDOWS) rmSync(pipe, { force: true });
  };
  // Playwright closes its browser when its input ends (the sign-ins are saved); forced if it doesn't.
  const close = () => {
    if (closing) return;
    closing = true;
    forget();
    server.close();
    child.stdin.end();
    setTimeout(() => {
      if (WINDOWS) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
      else child.kill('SIGTERM');
      process.exit(0);
    }, 8000).unref();
  };
  child.stdin.on('error', () => {});
  child.on('error', () => (forget(), process.exit(1)));
  child.on('exit', () => (forget(), process.exit(0)));
  lines(child.stdout, line => {
    const msg = parse(line);
    if (msg) wire.fromServer(msg);
  });
  const server = net.createServer(socket => {
    let side = null;
    socket.on('error', () => {});
    lines(socket, line => {
      const msg = parse(line);
      if (!msg) return;
      if (side) {
        used = Date.now();
        return side.receive(msg);
      }
      if (msg.key !== key) return socket.destroy();
      if (msg.yield) {
        const yes = !closing && !connected && Date.now() - used >= (msg.after ?? YIELD_MS);
        socket.end(`${JSON.stringify({ closing: yes })}\n`);
        if (yes) close();
        return;
      }
      if (closing || msg.signature !== signature(command)) {
        socket.end(`${JSON.stringify({ closing: true })}\n`);
        return close();
      }
      connected?.destroy();
      connected = socket;
      used = Date.now();
      side = wire.connect(m => socket.writable && socket.write(`${JSON.stringify(m)}\n`));
      socket.write(`${JSON.stringify({ welcome: true })}\n`);
    });
    socket.on('close', () => {
      side?.leave();
      if (connected !== socket) return;
      connected = null;
      used = Date.now();
    });
  });
  server.listen(pipe, () => {
    if (!WINDOWS) chmodSync(pipe, 0o600);
    mkdirSync(path.dirname(record), { recursive: true });
    writeFileSync(`${record}.${process.pid}`, JSON.stringify({ pid: process.pid, pipe, key, session: path.basename(session, '.json'), at: new Date().toISOString() }), { mode: 0o600 });
    renameSync(`${record}.${process.pid}`, record);
  });
  server.on('error', () => process.exit(1));
  setInterval(() => {
    if (ended()) return close();
    if (!connected && Date.now() - used >= TICK_MS && hostEnds({ ended: false, open: profileOpen(profile), idle: Date.now() - used })) close();
  }, TICK_MS);
}

// ---------- The bridge ----------

/** Connects to a record's host with its first line; resolves { socket, answer } or null. onLine: the lines after the answer. */
function knock(record, hello, onLine = () => {}) {
  const at = readJson(record);
  if (!at?.pipe) return Promise.resolve(null);
  return new Promise(resolve => {
    const socket = net.connect(at.pipe);
    let answered = false;
    const fail = () => (socket.destroy(), resolve(null));
    socket.setTimeout(5000, fail);
    socket.on('error', fail);
    socket.on('close', () => resolve(null));
    lines(socket, line => {
      if (answered) return onLine(line);
      answered = true;
      socket.setTimeout(0);
      resolve({ socket, answer: parse(line) ?? {}, at });
    });
    socket.write(`${JSON.stringify({ key: at.key, ...hello })}\n`);
  });
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Asks a host between two turns to close its browser for another task of the project, once the session has had it for
 * itself for long enough (YIELD_MS). Returns the session's id when it closes, else null.
 */
export async function askYield(record, after = YIELD_MS) {
  const got = await knock(record, { yield: true, after });
  got?.socket.destroy();
  return got?.answer.closing ? got.at.session : null;
}

async function bridge(argv) {
  const [record, , , , ...command] = argv;
  const waiting = [];
  let socket = null;
  lines(process.stdin, line => (socket ? socket.write(`${line}\n`) : waiting.push(line)));
  process.stdin.on('end', () => process.exit(0));
  const hello = { signature: signature(command) };
  const pass = line => process.stdout.write(`${line}\n`);
  let launched = 0;
  for (const until = Date.now() + 25_000; Date.now() < until;) {
    const got = await knock(record, hello, pass);
    if (got?.answer.welcome) {
      socket = got.socket;
      break;
    }
    // None, or one that is closing: a new one, through a process that ends at once, so nothing links it to this tree.
    // A host that closes lets the profile go first.
    if (!got && Date.now() - launched > 8000) {
      launched = Date.now();
      spawn(process.execPath, [FILE, 'launch', ...argv], { detached: true, stdio: 'ignore', windowsHide: true, cwd: process.cwd() }).unref();
    }
    await wait(150);
  }
  if (!socket) {
    console.error("The project's browser could not be started.");
    process.exit(1);
  }
  for (const line of waiting.splice(0)) socket.write(`${line}\n`);
  socket.on('close', () => process.exit(0));
}

function launch(argv) {
  // Claude Code's own variables (its sign-in among them) don't stay in a process that outlives it.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/i.test(k)));
  spawn(process.execPath, [FILE, 'host', ...argv], { detached: true, stdio: 'ignore', windowsHide: true, env, cwd: process.cwd() }).unref();
}

if (process.argv[1] && path.resolve(process.argv[1]) === FILE) {
  const [mode, ...argv] = process.argv.slice(2);
  if (mode === 'bridge') bridge(argv);
  else if (mode === 'launch') launch(argv);
  else if (mode === 'host') host(argv[0], argv[1], argv[2], argv.slice(4));
}
