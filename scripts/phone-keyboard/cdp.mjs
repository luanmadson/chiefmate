// Headless Edge (or Chrome) driven over the DevTools protocol, with no dependencies: Node's own WebSocket.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

export const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let next = 0;
    const pending = new Map();
    const listeners = new Set();
    ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { ok, fail, method } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) fail(new Error(`${method}: ${msg.error.message}`));
        else ok(msg.result);
      } else for (const fn of listeners) fn(msg);
    };
    ws.onerror = () => reject(new Error('DevTools connection failed'));
    ws.onopen = () => resolve({
      send: (method, params = {}, sessionId) => new Promise((ok, fail) => {
        const id = ++next;
        pending.set(id, { ok, fail, method });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      }),
      on: fn => (listeners.add(fn), () => listeners.delete(fn)),
      close: () => ws.close(),
    });
  });
}

/** Starts the browser with its own profile folder; close() ends it (and every process it started) and removes the folder. */
export async function launch({ profile, args = [] }) {
  const exe = BROWSERS.find(existsSync);
  if (!exe) throw new Error('No Edge or Chrome found');
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  const child = spawn(exe, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--mute-audio',
    '--hide-scrollbars', '--lang=pt-BR', ...args, 'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !existsSync(portFile); i++) await sleep(100);
  const [port, socket] = readFileSync(portFile, 'utf8').trim().split('\n');
  const cdp = await connect(`ws://127.0.0.1:${port}${socket}`);
  const close = async () => {
    try {
      await Promise.race([cdp.send('Browser.close'), sleep(3000)]);
    } catch {
      // already gone
    }
    cdp.close();
    for (let i = 0; i < 30 && child.exitCode === null; i++) await sleep(100);
    if (child.exitCode === null) {
      try {
        execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {
        // ended meanwhile
      }
    }
    for (let i = 0; i < 20; i++) {
      try {
        rmSync(profile, { recursive: true, force: true });
        break;
      } catch {
        await sleep(250); // the browser lets go of its files a moment after it ends
      }
    }
  };
  return { cdp, close };
}

/** A new tab, attached: send(method, params) and eval(expression) on it. */
export async function newPage(cdp) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => cdp.send(method, params, sessionId);
  const evaluate = async (expression, { awaitPromise = true } = {}) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true, userGesture: false });
    if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value;
  };
  const events = handler => cdp.on(msg => msg.sessionId === sessionId && handler(msg));
  return { targetId, sessionId, send, eval: evaluate, events, close: () => cdp.send('Target.closeTarget', { targetId }) };
}
