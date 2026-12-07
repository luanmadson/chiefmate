// The phone check with the on-screen keyboard open: a temporary Chiefmate with made-up data, the remote access's
// stand-in, headless Edge as an Android phone (412x915) and an iPhone (390x844), and each screen walked as the owner
// would, typing with the keyboard open. It prints what it measured and saves the captures, the keyboard drawn as a gray
// block. Everything it starts ends with it; its folders are in .tmp/phone-keyboard/. See README.md here.
//   node scripts/phone-keyboard/run.mjs [--phones android,iphone,desktop] [--screens a,b] [--prefix after] [--out <dir>]
//     [--app-from <folder>] [--keep] [--names laptop=desktop,iphone=phone]
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch, newPage, sleep } from './cdp.mjs';
import { startProxy } from './proxy.mjs';
import { seedInstructions } from './seed-instructions.mjs';
import { seedWide, seedWideRuns, stretch, wideState } from './seed-wide.mjs';
import { clonesOf, config, consultScene, isArchive, LONG_CALL, seedAccountRuns, seedAccounts, seedArchive, seedBase, seedDeliveries, seedImages, seedProjectRuns, seedProjects, seedRadar, seedRuns } from './seed.mjs';
import { needsParts, needsState, seedNeeds, seedNeedsRuns } from './seed-needs.mjs';
import { FLOWS } from './flows.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const PHONES = {
  android: { width: 412, height: 915, keyboard: 330, ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' },
  small: { width: 360, height: 780, keyboard: 300, ua: 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' }, // a narrow Android phone
  desktop: { width: 1440, height: 900, keyboard: 0, desktop: true },
  laptop: { width: 1366, height: 768, keyboard: 0, desktop: true }, // a common laptop screen
  iphone: { width: 390, height: 844, keyboard: 340, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' },
};
const isAndroid = phone => /Android/.test(phone.ua ?? '');
const phones = arg('phones', 'android,iphone').split(',');
const screens = arg('screens', 'call-answer,call-question,agent-panel,manager,live-session').split(',');
const prefix = arg('prefix', 'shot');
// the name each model takes in the captures' names ("laptop=desktop,iphone=phone"); by default its own
const names = Object.fromEntries(arg('names', '').split(',').filter(Boolean).map(x => x.split('=')));
const WORK = path.join(ROOT, '.tmp', 'phone-keyboard'); // its working folders, in the copy's scratch folder
const out = path.resolve(arg('out', path.join(WORK, 'out')));
const keep = process.argv.includes('--keep'); // keeps the temporary app and data after the run, to look at them
const FROM = path.resolve(arg('app-from', ROOT)); // where the app's files come from: the working copy, or an older version
for (const s of screens) if (!FLOWS[s]) throw new Error(`Unknown screen ${s}: ${Object.keys(FLOWS).join(', ')}`);

const APP = path.join(WORK, 'app');
const DATA = path.join(WORK, 'data');
const PROFILE = path.join(WORK, 'profile');
const HOMES = path.join(DATA, 'homes'); // the made-up accounts' folders (the accounts scene)
const CLONES = clonesOf(HOMES); // the made-up projects' clones (the deliveries scene)
const freePort = () => new Promise(resolve => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

// The app as it is in the working copy, copied fresh: the server, the crew and the interface.
function copyApp(port, scene) {
  rmSync(APP, { recursive: true, force: true });
  for (const part of ['src', 'agents', 'ui']) cpSync(path.join(FROM, part), path.join(APP, part), { recursive: true });
  cpSync(path.join(FROM, 'package.json'), path.join(APP, 'package.json'));
  mkdirSync(path.join(APP, 'config'), { recursive: true });
  writeFileSync(path.join(APP, 'config', 'chiefmate.json'), JSON.stringify(config(port, scene, HOMES), null, 2));
}

/** The projects scene and the archive scenes built on it (seedArchive: a project hibernated, one retired). */
const projectsLike = scene => scene === 'projects' || isArchive(scene);

let server = null;
async function startServer(scene) {
  await stopServer();
  proxy?.forget();
  const port = await freePort();
  copyApp(port, scene);
  rmSync(DATA, { recursive: true, force: true });
  seedBase(DATA, { charge: !projectsLike(scene) && !needsParts(scene), consult: consultScene(scene), workNow: scene === 'task-talk' });
  if (projectsLike(scene)) seedProjects(DATA);
  if (isArchive(scene)) seedArchive(DATA); // a project hibernated, one retired, a mission suspended (src/standing.mjs)
  if (scene === 'radar') seedRadar(DATA); // a dozen ideas in three tracks, for the radar's filters
  if (needsParts(scene)) seedNeeds(DATA, needsParts(scene)); // the Needs you section, its matters as the scene asks
  rmSync(CLONES, { recursive: true, force: true });
  // the deliveries scene: its clones and finished runs, there before the index is first built
  const delivered = scene === 'deliveries' ? seedDeliveries(DATA, CLONES) : null;
  if (scene === 'images') seedImages(DATA); // made-up prints in the conversations
  if (scene === 'wide') seedWide(DATA, CLONES);
  // the made-up changes to the agents' instructions, in the scenes that show them: { source: entry's id }
  const instructions = ['deliveries', 'wide'].includes(scene) ? seedInstructions(DATA, { runs: delivered ?? {}, wide: scene === 'wide' }) : null;
  // the task-talk scene: the shop's clone, an empty repository, where Work now's separate session opens
  if (scene === 'task-talk') {
    mkdirSync(path.join(CLONES, 'loja'), { recursive: true });
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path.join(CLONES, 'loja') });
  }
  // the accounts scene: a stand-in Claude Code that only says who is signed in to each made-up folder
  const stand = scene === 'accounts' ? seedAccounts(DATA, HOMES) : null;
  const env = {
    ...process.env, CHIEFMATE_DATA: DATA, CHIEFMATE_PORT: String(port), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: stand ?? path.join(DATA, 'no-claude.exe'),
    GH_CONFIG_DIR: path.join(DATA, 'no-gh'), GH_TOKEN: '', GITHUB_TOKEN: '', // GitHub is never asked
    // what a made-up GitHub says of the scene's pull requests someone else reviews (seed-needs.mjs)
    ...(existsSync(path.join(DATA, 'pr-states.json')) ? { CHIEFMATE_PR_STATES: path.join(DATA, 'pr-states.json') } : {}),
    CHIEFMATE_RUN: '', CHIEFMATE_STEP: '', CHIEFMATE_MANAGER: '', CHIEFMATE_SESSION: '', CHIEFMATE_RESCUER: '',
  };
  const child = spawn(process.execPath, [path.join(APP, 'src', 'cli.mjs'), 'server'], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let said = '';
  child.stdout.on('data', c => (said += c));
  child.stderr.on('data', c => (said += c));
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.ok) break;
    } catch {
      // not yet
    }
    if (i > 100 || child.exitCode !== null) throw new Error(`The temporary Chiefmate did not start:\n${said}`);
    await sleep(100);
  }
  // The runs only now: one marked as running at the start would go back to the queue.
  const runs = delivered ?? (['none', 'images', 'radar'].includes(scene) ? null : needsParts(scene) ? seedNeedsRuns(DATA, needsParts(scene)) : scene === 'wide' ? seedWideRuns(DATA) : scene === 'accounts' ? seedAccountRuns(DATA) : projectsLike(scene) ? seedProjectRuns(DATA) : seedRuns(DATA, ['long', 'task-talk'].includes(scene) ? 'quiet' : scene, path.join(APP, 'workspaces')));
  // A long call, sent as an agent would (its text kept as the server keeps it): the designer's run asks for it.
  if (scene === 'long') {
    const r = await fetch(`http://127.0.0.1:${port}/api/needs-you`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-chiefmate': '1', origin: `http://127.0.0.1:${port}` }, body: JSON.stringify({ run: runs.loja, step: 1, what: LONG_CALL, wait: true }) });
    if (!r.ok) throw new Error(`The long call was refused: ${await r.text()}`);
    runs.long = await r.json();
  }
  server = { child, port, runs, scene, instructions };
  return server;
}
async function stopServer() {
  if (!server) return;
  const { child } = server;
  server = null;
  if (child.exitCode === null) {
    try {
      execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      // ended meanwhile
    }
  }
  for (let i = 0; i < 30 && child.exitCode === null; i++) await sleep(100);
}

// ---------- The phone's page ----------
const keyboardJs = readFileSync(path.join(HERE, 'keyboard.js'), 'utf8');

async function phonePage(cdp, model, base) {
  const phone = PHONES[model];
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', newWindow: true });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => cdp.send(method, params, sessionId);
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const metrics = height => send('Emulation.setDeviceMetricsOverride', { width: phone.width, height, deviceScaleFactor: 1, mobile: !phone.desktop, screenWidth: phone.width, screenHeight: phone.height });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await metrics(phone.height);
  if (!phone.desktop) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  if (phone.ua) await send('Emulation.setUserAgentOverride', { userAgent: phone.ua });
  await send('Runtime.addBinding', { name: '__kbd' });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__phone = ${JSON.stringify({ model, keyboard: phone.keyboard })};\nwindow.__phone.there = () => location.protocol === 'http:' && JSON.parse(localStorage.getItem('phone-check') ?? '{}').unseen;\n${keyboardJs}` });
  await cdp.send('Browser.grantPermissions', { origin: base, permissions: ['notifications'] });
  const page = { model, phone, targetId, sessionId, send, eval: evaluate, keyboard: false, base, n: 0, readings: 0 };
  // Each reading of Chiefmate the app makes (every 2.5 s in view): a flow can type just after one.
  cdp.on(msg => msg.sessionId === sessionId && msg.method === 'Network.responseReceived' && msg.params.response.url.includes('/api/state') && (page.readings += 1));
  // Every Android: the keyboard cuts the viewport's height (resizes-content), and Chrome brings the focused field into view.
  cdp.on(async msg => {
    if (msg.sessionId !== sessionId || msg.method !== 'Runtime.bindingCalled' || msg.params.name !== '__kbd') return;
    page.keyboard = msg.params.payload === 'open';
    if (!isAndroid(phone)) return;
    await metrics(page.keyboard ? phone.height - phone.keyboard : phone.height);
    if (page.keyboard) {
      await sleep(60);
      await evaluate("document.activeElement?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })").catch(() => {});
    }
  });
  return page;
}

/** Opens the app at a hash, fresh (a new load), and waits until it has read Chiefmate. */
async function open(page, hash, { unseen = false } = {}) {
  page.keyboard = false;
  // unseen: the keyboard already there (what is asked of the page, "phone-check"; the iPhone's in keyboard.js)
  if (isAndroid(page.phone)) await page.send('Emulation.setDeviceMetricsOverride', { width: page.phone.width, height: page.phone.height - (unseen ? page.phone.keyboard : 0), deviceScaleFactor: 1, mobile: true, screenWidth: page.phone.width, screenHeight: page.phone.height });
  await page.send('Page.navigate', { url: 'about:blank' });
  await sleep(100);
  // a full address opens the app as it is on the computer (the accounts' flows on the computer: its sign-in buttons)
  await page.send('Page.navigate', { url: hash.startsWith('http') ? hash : hash.startsWith('/') ? `${page.base}${hash}` : `${page.base}/?v=${++page.n}${hash}` });
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    const ready = await page.eval("/Chiefmate \\d/.test(document.querySelector('#version')?.textContent ?? '') && document.visibilityState").catch(() => false);
    if (ready === 'visible') break;
    if (ready === 'hidden') await page.send('Page.bringToFront');
  }
  await sleep(600);
}

// ---------- Acting as the owner ----------
const center = (page, selector) => page.eval(`(() => {
  const el = ${JSON.stringify(selector)} ? document.querySelector(${JSON.stringify(selector)}) : null;
  if (!el) return null;
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // the owner scrolls to it first
  const r = el.getBoundingClientRect();
  // where it is on the screen: an Android's page may be zoomed (the iPhone's zoom and pan are a stand-in's)
  const { scale, offsetLeft, offsetTop } = ${isAndroid(page.phone)} ? visualViewport : { scale: 1, offsetLeft: 0, offsetTop: 0 };
  const left = Math.max(r.left, offsetLeft), right = Math.min(r.right, offsetLeft + innerWidth / scale);
  return { x: Math.round((left + right) / 2 - offsetLeft), y: Math.round(r.top + Math.min(r.height / 2, 20) - offsetTop) };
})()`);
async function tap(page, selector) {
  const at = await center(page, selector);
  if (!at) throw new Error(`Nothing to tap: ${selector}`);
  if (page.phone.desktop) {
    for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
  } else {
    // A finger's touch: with touch emulated, the browser makes the tap (focus, click) of it.
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
    await sleep(60);
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await sleep(700);
}
async function type(page, lines, { fast = false } = {}) {
  for (const [i, line] of lines.entries()) {
    if (i) {
      await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
    }
    for (const word of line.split(/(?<= )/)) {
      await page.send('Input.insertText', { text: word });
      if (!fast) await sleep(40);
    }
  }
  await sleep(300);
}

/** The page zoomed by the owner's fingers: Android's own zoom, the iPhone's in its stand-in. */
async function zoom(page, scale) {
  if (isAndroid(page.phone)) await page.send('Emulation.setPageScaleFactor', { pageScaleFactor: scale });
  else await page.eval(`window.__zoom(${scale})`);
  await sleep(500);
}

/** Waits for the app's next reading of Chiefmate, and for it to be drawn. */
async function afterReading(page) {
  const n = page.readings;
  for (let i = 0; i < 60 && page.readings === n; i++) await sleep(100);
  await sleep(250);
}

/** What the owner sees: the visible area, the field and Send in it or not, covered or not, its text in sight. */
function measure(page, { field, send }) {
  return page.eval(`(() => {
    const vv = window.visualViewport;
    const top = vv.offsetTop, height = vv.height;
    const el = ${JSON.stringify(field)} ? document.querySelector(${JSON.stringify(field)}) : document.activeElement;
    const button = ${JSON.stringify(send)} ? document.querySelector(${JSON.stringify(send)}) : null;
    const name = x => !x ? null : x.id ? '#' + x.id : (x.className && typeof x.className === 'string' ? x.tagName.toLowerCase() + '.' + x.className.trim().split(/\\s+/).join('.') : x.tagName.toLowerCase());
    const box = x => { if (!x) return null; const r = x.getBoundingClientRect(); return { top: Math.round(r.top - top), bottom: Math.round(r.bottom - top), height: Math.round(r.height) }; };
    const seen = x => { if (!x) return false; const r = x.getBoundingClientRect(); return r.height > 0 && r.top >= top - 1 && r.bottom <= top + height + 1; };
    const over = x => {
      if (!x) return null;
      const r = x.getBoundingClientRect();
      const y = Math.min(Math.max(r.top + 6, top + 1), top + height - 1);
      const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), y);
      return hit && hit !== x && !x.contains(hit) ? name(hit) : null;
    };
    const kb = window.__keyboard?.() ?? {};
    // What a finger can tap in the visible area smaller than 44 px (the app's rule on a touch screen); a link inside a
    // sentence is left out, as is anything covered there.
    const small = [...document.querySelectorAll('button, a[href], summary, select, input:not([type=hidden]), textarea, [role=button]')].filter(x => {
      const r = x.getBoundingClientRect();
      const around = getComputedStyle(x, '::after');
      const room = (...sides) => (around.content !== 'none' && around.position === 'absolute' ? sides.reduce((sum, s) => sum - (parseFloat(around[s]) || 0), 0) : 0); // the tap area around what is drawn
      if (!r.width || !r.height || r.bottom <= top || r.top >= top + height || (r.height + room('top', 'bottom') >= 43.5 && r.width + room('left', 'right') >= 43.5)) return false;
      if (x.matches('a') && getComputedStyle(x).display === 'inline') return false;
      const hit = document.elementFromPoint(r.left + r.width / 2, Math.min(Math.max(r.top + r.height / 2, top + 1), top + height - 1));
      return !!hit && (hit === x || x.contains(hit));
    }).map(x => { const r = x.getBoundingClientRect(); return name(x) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' "' + (x.textContent || x.placeholder || x.getAttribute('aria-label') || '').trim().slice(0, 24) + '"'; });
    return {
      keyboard: !!kb.open, visible: { top: Math.round(top), height: Math.round(height) }, innerHeight,
      focused: name(document.activeElement), field: el ? { box: box(el), inView: seen(el), coveredBy: over(el), hiddenText: Math.max(0, el.scrollHeight - el.clientHeight), rows: el.value?.split('\\n').length ?? 0, focused: el === document.activeElement } : null,
      send: button ? { box: box(button), inView: seen(button), coveredBy: over(button), disabled: !!button.disabled } : null, small,
      classes: document.documentElement.className, scrollY,
      log: (window.__phoneLog ?? []).map(e => e.what + (e.why ? ' (' + e.why + ')' : '') + (e.from ? ' ' + e.from : '')),
    };
  })()`);
}

// The capture as the owner sees it: the visible area on top and the keyboard, a gray block, under it.
let painter = null;
async function capture(page, file) {
  const kb = await page.eval('window.__keyboard?.() ?? { open: false }');
  const { width, height, keyboard } = page.phone;
  const shot = await page.send('Page.captureScreenshot', { format: 'png' });
  const open = kb.open && keyboard > 0;
  const cropTop = page.model === 'iphone' && open ? kb.offsetTop : 0;
  const cropHeight = open ? height - keyboard : height;
  const png = await painter.eval(`(async () => {
    const img = new Image();
    img.src = 'data:image/png;base64,${shot.data}';
    await img.decode();
    const c = document.createElement('canvas');
    c.width = ${width}; c.height = ${height};
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, ${width}, ${height});
    g.drawImage(img, 0, ${cropTop}, ${width}, ${cropHeight}, 0, 0, ${width}, ${cropHeight});
    if (${open}) {
      g.fillStyle = '#4a4f57'; g.fillRect(0, ${height - keyboard}, ${width}, ${keyboard});
      g.fillStyle = '#b9bdc4'; g.font = '15px Segoe UI, sans-serif'; g.textAlign = 'center';
      g.fillText('keyboard (simulated)', ${width / 2}, ${height - keyboard / 2});
    }
    return c.toDataURL('image/png').split(',')[1];
  })()`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(png, 'base64'));
}

// ---------- The run ----------
// The accounts scene's run going on: the made-up run is no process of the temporary Chiefmate, so the state shows it
// at work here, with its pass past the limits as the server gives it (passMark in src/queue.mjs).
// The projects scene: the shop's run at work, and the site's live session on the agent's turn (no Claude Code runs
// here); each project's pulse made again from the state so changed, when the app's version has one (src/pulse.mjs).
let pulseOf = null;
async function patchState(state) {
  if (needsParts(server?.scene)) needsState(state, DATA);
  if (server?.scene === 'wide' && server.runs) wideState(state, server.runs, id => JSON.parse(readFileSync(path.join(DATA, 'runs', `${id}.json`), 'utf8')));
  if (!(server?.scene === 'accounts' || projectsLike(server?.scene)) || !server.runs?.going) return;
  const id = server.runs.going;
  if (!(state.running ?? []).some(r => r.id === id)) {
    const run = JSON.parse(readFileSync(path.join(DATA, 'runs', `${id}.json`), 'utf8'));
    state.running = [...(state.running ?? []), {
      ...run, step: 1, agent: run.steps[0].agent, stepStarted: run.started, context: null, actions: [], talking: false,
      doing: projectsLike(server.scene) ? 'Recortando as fotos da coleção' : 'Escrevendo a página de receitas',
      pastLimits: run.limitPass ? { by: run.limitPass.by, at: run.limitPass.at, step: run.limitPass.step } : null, speech: null,
    }];
  }
  if (!projectsLike(server.scene)) return;
  const live = (state.sessions?.open ?? []).find(s => s.id === server.runs.session);
  if (live) Object.assign(live, { phase: 'working', turn: { since: new Date(Date.now() - 60_000).toISOString(), last: { text: 'Editando o cabeçalho do site' } } });
  // the same projects at another moment, as the flow asks (variant)
  const old = new Date(Date.now() - 2 * 24 * 3600_000).toISOString();
  if (server.variant === 'calm') { // no one at work, the sessions idle for long
    state.running = [];
    state.queue = [];
    for (const s of state.sessions?.open ?? []) Object.assign(s, { phase: 'waiting', turn: null, started: old, lastTurn: { at: old } });
  }
  if (server.variant === 'swap') for (const s of state.sessions?.open ?? []) if (['mobile', 'agenda'].includes(s.project)) s.lastTurn = { at: new Date().toISOString() }; // activity in two others
  pulseOf ??= await import(pathToFileURL(path.join(APP, 'src', 'pulse.mjs')).href).then(m => m.projectPulse, () => false);
  if (pulseOf) state.pulse = pulseOf(state);
}
let proxy = null;
let browser = null;
const results = [];
const stop = async () => {
  await browser?.close().catch(() => {});
  browser = null;
  await stopServer();
  proxy?.close();
  proxy = null;
  if (!keep) for (const dir of [APP, DATA, CLONES]) rmSync(dir, { recursive: true, force: true });
};
process.on('SIGINT', () => stop().then(() => process.exit(130)));
try {
  const proxyPort = await freePort();
  const base = `http://phone.test:${proxyPort}`;
  proxy = await startProxy({ port: proxyPort, target: () => server?.port, data: DATA, patchState, patchAll: () => (['wide', 'needs-long'].includes(server?.scene) ? stretch : null) });
  browser = await launch({ profile: PROFILE, args: [`--host-resolver-rules=MAP phone.test 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=${base}`] });
  painter = await newPage(browser.cdp);
  for (const screen of screens) {
    const flow = FLOWS[screen];
    for (const model of phones) {
      if (PHONES[model].desktop && !flow.desktop) continue; // the computer only where a flow says so
      await startServer(flow.scene);
      const page = await phonePage(browser.cdp, model, base);
      await browser.cdp.send('Storage.clearDataForOrigin', { origin: base, storageTypes: 'local_storage' }, page.sessionId); // no choice of the phone before
      const ctx = { page, model, server, cdp: browser.cdp, visible: s => page.eval(`(() => { const e = document.querySelector(${JSON.stringify(s)}); return !!e && e.getClientRects().length > 0 && !e.hidden; })()`), open: (hash, o) => open(page, hash, o), tap: s => tap(page, s), type: (lines, o) => type(page, lines, o), afterReading: () => afterReading(page), zoom: scale => zoom(page, scale), measure: o => measure(page, o), sleep };
      // the projects scene at another moment: "calm" and "swap" (patchState), "urgent" (the shop's agent asks something),
      // "section-needs" (a question of the manager's about the garden, a project of the scene's section)
      ctx.variant = async name => {
        server.variant = name;
        const file = path.join(DATA, 'runs', `${server.runs.going}.json`);
        const request = { id: 'foto01', step: 1, agent: 'designer', what: 'Escolha a foto da capa: a da praia ou a do estúdio?', url: null, wait: true, check: null, status: 'open', at: new Date(Date.now() - 120_000).toISOString() };
        writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), requests: name === 'urgent' ? [request] : [] }, null, 2));
        const question = { id: 51, project: 'horta', question: 'Rego os canteiros novos todo dia ou dia sim, dia não?', context: '', options: ['Todo dia', 'Dia sim, dia não'], recommend: 'Todo dia', level: 2, at: new Date(Date.now() - 300_000).toISOString(), status: 'open', answer: null, answered_at: null, rev: 1 };
        if (name === 'section-needs') mkdirSync(path.join(DATA, 'manager'), { recursive: true });
        if (name === 'section-needs' || existsSync(path.join(DATA, 'manager', 'questions.json'))) writeFileSync(path.join(DATA, 'manager', 'questions.json'), JSON.stringify(name === 'section-needs' ? [question] : []));
        await afterReading(page);
        await afterReading(page);
      };
      ctx.capture = name => capture(page, path.join(out, `${prefix}-${name}-${names[model] ?? model}.png`));
      // a command of the temporary Chiefmate's, as the manager runs it (the archive flow reactivates a project)
      ctx.cli = (...args) => execFileSync(process.execPath, [path.join(APP, 'src', 'cli.mjs'), ...args], {
        env: { ...process.env, CHIEFMATE_DATA: DATA, CHIEFMATE_PORT: String(server.port), CHIEFMATE_RUN: '', CHIEFMATE_STEP: '', CHIEFMATE_MANAGER: '', CHIEFMATE_SESSION: '' }, encoding: 'utf8', windowsHide: true,
      });
      let result;
      try {
        result = await flow.run(ctx);
      } catch (error) {
        result = { error: error.message };
      }
      results.push({ screen, model, ...result });
      console.log(`\n=== ${screen} · ${model} ===\n${JSON.stringify(result, null, 1)}`);
      await browser.cdp.send('Target.closeTarget', { targetId: page.targetId }).catch(() => {});
    }
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, `${prefix}-results.json`), JSON.stringify(results, null, 2));
} finally {
  await stop();
}
