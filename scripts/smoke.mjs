// Starts a temporary Chiefmate on a spare port (only the app and the API: no queue, no schedule, no updates)
// and checks that everything answers. Usage: npm run smoke
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { removeFolders, SAMPLE_CSV, SAMPLE_PNG, sampleXlsx, sweepSmokeFolders } from './fixtures.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 47000 + Math.floor(Math.random() * 900);
const base = `http://localhost:${port}`;
// The opening of a stand-in for Claude Code: its prompt, from the plain input once it ends or, for a step (whose
// turns go in as JSON lines, --input-format stream-json), from the first line; then the function given runs once.
const READ_PROMPT = "let prompt = ''; const onPrompt = fn => { const streamed = process.argv.includes('--input-format'); let raw = ''; let fired = false; "
  + "const fire = () => { if (!fired) { fired = true; fn(); } }; process.stdin.on('data', d => { raw += d; if (streamed && raw.includes('\\n')) { "
  + "try { const c = JSON.parse(raw.slice(0, raw.indexOf('\\n'))).message.content; prompt = typeof c === 'string' ? c : c.map(b => b.text ?? '').join(''); } catch {} fire(); } }); "
  + "process.stdin.on('end', () => { if (!streamed) prompt = raw; fire(); }); }; onPrompt(";
// Records of its own, so nothing of the installation's conversation, runs or usage is read or changed; and a Claude
// Code that does not exist, so nothing here can start a real answer.
sweepSmokeFolders(os.tmpdir());
const data = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-data-'));
Object.assign(process.env, { CHIEFMATE_DATA: data, CHIEFMATE_CLAUDE: path.join(data, 'no-claude.exe') });
mkdirSync(path.join(data, 'manager'), { recursive: true });
// The manager's old Markdown board, imported once into the planning board (made-up items).
writeFileSync(path.join(data, 'manager', 'plan.md'), [
  '# Plan', '', '| # | Projeto | Item | Prioridade | Situação |', '|---|---|---|---|---|',
  '| 3 | Sample | First thing | Alta | Em andamento |', '| 7 | Sample | Second thing | Baixa | Aguarda o dono decidir |', '| 8 | Other | Third thing | Média | Depende do item 3 |',
].join('\n'));
writeFileSync(path.join(data, 'manager', 'pending.json'), JSON.stringify([{ id: 'smoke1', text: 'Waiting', at: new Date().toISOString(), queued: true }]));
// A finished run with a step's log, for the agent's panel: a text, an action and a last line still being written.
mkdirSync(path.join(data, 'runs', 'smoke-feed'), { recursive: true });
writeFileSync(path.join(data, 'runs', 'smoke-feed.json'), JSON.stringify({
  id: 'smoke-feed', kind: 'task', project: 'none', title: 'Generalist: smoke', status: 'done', created: new Date().toISOString(),
  steps: [{ agent: 'generalist', status: 'done', started: new Date().toISOString() }],
  requests: [{ id: 'old-request', status: 'open', what: 'Sign in', at: new Date().toISOString() }],
}));
const feedLines = [
  { type: 'system', subtype: 'init', session_id: 's' },
  { type: 'assistant', message: { content: [{ type: 'text', text: 'Reading the README first.' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }] } },
  { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } },
].map(e => JSON.stringify(e)).join('\n');
const feedWhole = `${feedLines}\n`;
writeFileSync(path.join(data, 'runs', 'smoke-feed', '01-generalist.jsonl'), `${feedWhole}{"type":"assistant","message":{"content":[{"type":"text","text":"half`);
// The remote access through Tailscale Serve, made up: a second listener, with a tailnet name and a login of its own.
// This process stands in for Serve (serve_pid): the server takes the remote access only from the connections it opens.
const remote = { enabled: true, host: 'pc.smoke-tailnet.ts.net', logins: ['owner@example.com'], port: port + 1, serve_pid: process.pid };
// The file viewer's extra folder, made up: an image, a CSV, a workbook, and files it must never open.
const files = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-files-'));
mkdirSync(path.join(files, 'designs'));
writeFileSync(path.join(files, 'designs', 'proposal-1.png'), SAMPLE_PNG);
writeFileSync(path.join(files, 'designs', 'proposal-2.png'), SAMPLE_PNG);
writeFileSync(path.join(files, 'sales.csv'), SAMPLE_CSV);
writeFileSync(path.join(files, 'budget.xlsx'), sampleXlsx());
writeFileSync(path.join(files, 'page.html'), '<script>alert(1)</script>');
writeFileSync(path.join(files, '.env'), 'TOKEN=made-up');
const child = spawn(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'server'], {
  cwd: root,
  env: { ...process.env, CHIEFMATE_PORT: String(port), CHIEFMATE_SMOKE: '1', CHIEFMATE_REMOTE_ACCESS: JSON.stringify(remote), CHIEFMATE_VIEWER: JSON.stringify({ extra_roots: [files] }) },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
const closed = new Promise(resolve => child.once('exit', resolve));
// Removed as the process ends, failed or interrupted too: the checks' last writes would make the folder again.
process.on('exit', () => {
  child.kill();
  const left = removeFolders([data, files]);
  if (left.length) console.error(`Temporary folders left behind: ${left.join(', ')}`);
});
// A real signal comes with its name; the Ctrl+C a check below makes up does not.
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(signal, name => name && process.exit(code));
let output = '';
child.stdout.on('data', d => (output += d));
child.stderr.on('data', d => (output += d));

const failures = [];
const expect = (ok, what) => {
  if (!ok) failures.push(what);
};

async function started() {
  for (let i = 0; i < 75; i++) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) return true;
    } catch {
      // not up yet
    }
    await new Promise(r => setTimeout(r, 200));
  }
  return false;
}

try {
  if (!(await started())) {
    failures.push('the server did not start');
  } else {
    // Synchronous CLI checks can outlast the local server's keep-alive while the client cannot process a
    // closed socket. Use a fresh connection for each request in this block. Never replay a failed write.
    const fetch = (url, options = {}) => {
      const headers = new Headers(options.headers);
      headers.set('Connection', 'close');
      return globalThis.fetch(url, { ...options, headers });
    };
    const state = await (await fetch(`${base}/api/state`)).json();
    // The app's refresh: compressed, and an unchanged state (apart from "now") answers 304 with no body. (node:http,
    // as fetch hides the compression.)
    const { get } = await import('node:http');
    const read = headers => new Promise((resolve, reject) => {
      get({ host: '127.0.0.1', port, path: '/api/state', headers: { host: `localhost:${port}`, ...headers } }, r => {
        let size = 0;
        r.on('data', d => (size += d.length));
        r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, size }));
      }).on('error', reject);
    });
    const packed = await read({ 'accept-encoding': 'gzip' });
    expect(packed.status === 200 && packed.headers['content-encoding'] === 'gzip' && packed.size > 0, '/api/state is not compressed with gzip');
    let unchanged = false;
    for (let i = 0, tag = packed.headers.etag; i < 5 && tag && !unchanged; i++) {
      // A fresh tag after a miss: a new reading of this computer's processes (src/machine.mjs, in the background, at
      // most every 15 s) may land between two requests, and it really changes the state.
      if (i) await new Promise(r => setTimeout(r, 200));
      if (i) tag = (await read({})).headers.etag;
      const again = await read({ 'if-none-match': tag });
      unchanged = again.status === 304 && again.size === 0;
    }
    expect(unchanged, '/api/state has no tag, or an unchanged state did not answer 304');
    for (const key of ['now', 'version', 'language', 'ai', 'update', 'projects', 'missions', 'crew', 'teams', 'needs', 'prompts', 'focus', 'running', 'current', 'parallel', 'sessions', 'queue', 'history', 'usage', 'manager', 'computer', 'plan', 'planning', 'alerts', 'attention', 'decisions']) {
      expect(key in state, `/api/state has no "${key}"`);
    }
    // What the app shows live (the run going on, its clock, its last action, the queue's order) comes from these.
    expect(!Number.isNaN(new Date(state.now).getTime()), "/api/state's \"now\" is not a date");
    expect(Array.isArray(state.queue) && state.queue.every(r => Array.isArray(r.steps) && r.created), 'a run in the queue has no steps or creation date');
    const c = state.current;
    expect(c === null || (Array.isArray(c.actions) && Array.isArray(c.steps) && 'step' in c && 'agent' in c && 'stepStarted' in c), 'the run going on has no step, agent, clock or actions');
    expect(Array.isArray(state.running) && state.parallel?.max >= 1, '/api/state has no list of the runs going on, or no limit of runs at once');
    expect(Array.isArray(state.sessions?.profiles) && Array.isArray(state.sessions?.open) && Array.isArray(state.computer?.sessions), '/api/state has no live sessions');
    expect(state.crew?.some(a => a.id === 'manager'), 'the crew has no manager');
    const context = state.manager?.context;
    expect(typeof context?.renewAt === 'number' && typeof context.renewing === 'boolean', "/api/state has no context for the manager's conversation");
    for (const file of ['/', '/app.js', '/asks.js', '/faces.js', '/folds.js', '/notices.js', '/help.js', '/choose.js', '/looks.js', '/bases.js', '/bases-first.js', '/matters.js', '/strips.js', '/tabs.js', '/needs.js', '/i18n.js', '/countdown.js', '/style.css', '/manifest.webmanifest', '/locales/pt-BR.json', '/icon-32.png']) {
      const r = await fetch(base + file);
      expect(r.ok, `${file} answered ${r.status}`);
    }
    // Phones (the 600 px blocks of ui/style.css): 15 px text, no type under 11 px, the sections' descriptions folded (but
    // the one sentence of In progress and Planning),
    // and the band at the top kept for what needs the owner (no info notices there).
    const styles = await (await fetch(`${base}/style.css`)).text();
    const phoneCss = [];
    for (let at = styles.indexOf('@media (max-width: 600px)'); at >= 0; at = styles.indexOf('@media (max-width: 600px)', at + 1)) {
      let depth = 0, end = styles.indexOf('{', at);
      const start = end;
      for (; end < styles.length; end++) if (styles[end] === '{') depth++; else if (styles[end] === '}' && --depth === 0) break;
      phoneCss.push(styles.slice(start + 1, end));
    }
    const phone = phoneCss.join('\n');
    // A phone's root is 15 px (times the owner's text size); every size in rem of it, nothing under 11 px.
    const tiny = [...phone.matchAll(/font-size: ([\d.]+)(px|rem)/g)].filter(m => Number(m[1]) * (m[2] === 'rem' ? 15 : 1) < 11 && Number(m[1]) > 0).map(m => m[0]);
    expect(/(^|\n)\s*html \{ font-size: calc\(15px \* var\(--z\)\); \}/.test(phone) && /(^|\n)\s*body \{ font-size: 1rem; \}/.test(phone) && !tiny.length, `the phone layout's type is off (15 px text, nothing under 11 px): ${tiny.join(', ')}`);
    expect(/\.view-header p[^{]*\{ display: none; \}/.test(phone), "the phone layout shows the sections' descriptions");
    expect(/(^|\n)\s*\.view-header \.help \{ display: none; \}/.test(phone) && /\.live-list > \.choose \{ flex: 1 1 100%; \}/.test(phone), "the phone layout shows the sections' helps, or its New session control is not the full width");
    const appJs = await (await fetch(`${base}/app.js`)).text();
    expect(/phone && i\.level === 'info'/.test(appJs.slice(appJs.indexOf('function drawAlerts'), appJs.indexOf('function drawNavAttention'))), "a phone's band also shows the info notices");
    // Each decision card says its kind; those of level 1 fold apart and don't count in the menu's mark.
    const navCode = appJs.slice(appJs.indexOf('function navSections'), appJs.indexOf('function drawNavAttention'));
    expect(/kindHtml\(/.test(appJs.slice(appJs.indexOf('function decisionCardHtml'))) && /managerSettles\(c\)/.test(navCode) && /fold\('manager'/.test(appJs) && /article\.ask \.kind/.test(styles),
      'the decision cards lack their kind, or the level 1 cards still count as needing the owner');
    // A project's page: its tabs (the prompt builder's screen moves into the last one) and the prompt shown by blocks.
    const html = await (await fetch(`${base}/`)).text();
    // The decisions in a tab of their own, and the focus mode: the conversation alone, nothing over it or beside it;
    // an urgent tab pulses, and stands still (lit) with reduced motion.
    expect(['view-decisions', 'decisions', 'focus-mode', 'focus-bar'].every(id => html.includes(`id="${id}"`)) && html.includes('href="#decisions"')
      && !/id="chat"[^]*?<\/section>/.exec(html)?.[0].includes('id="decisions"'), 'the app lacks the Decisions tab or the focus mode, or the decisions are still in the conversation');
    expect(/html\.chat-focus \.app-header, html\.chat-focus \.nav, html\.chat-focus \.alerts, html\.chat-focus \.statusbar/.test(styles)
      && /prefers-reduced-motion: reduce\) \{ \.nav a\[data-level="urgent"\][^}]*animation: none/.test(styles), 'the focus mode leaves a bar or band on screen, or an urgent tab pulses with reduced motion');
    // Phones: the Conversation's header folds into one thin line that keeps the marks of what needs the owner, and the
    // messages in the queue (a live session's too) into one line "N in the queue", each choice kept on the device; the field to write never folds.
    expect(html.includes('id="chat-top"') && /class="[^"]*fold-button[^"]*" data-fold="top"/.test(html)
      && /html\.fold-top:has\(#view-manager\.active\) \.app-header/.test(phone) && /html\.fold-queue \.chat-queue \.queued-msg \{ display: none; \}/.test(phone)
      && !/html\.fold-[a-z]+[^{,]*(\.compose|#manager-form|#message)/.test(styles)
      && /FOLDS_KEY = 'chiefmate\.folds'/.test(appJs) && /data-fold="queue"/.test(appJs) && /attnMark\(bandItems\('manager'\)/.test(appJs) && /focusSections\(\)\.map\(x => x\.mark\)/.test(appJs),
      "the phone's Conversation lacks its folds (the header's thin line with the marks, the queue's line, kept on the device), or the field folds");
    expect(['project-status', 'project-actions', 'project-more', 'project-needs', 'project-overview', 'project-live', 'project-tasks', 'project-files', 'project-context', 'manager-about', 'builder-body', 'builder-view', 'builder-edit']
      .every(id => html.includes(`id="${id}"`)), "the app's page lacks a part of the project's page or of the prompt builder");
    const unsigned = await fetch(`${base}/api/limits`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(unsigned.status === 403, `a command without the x-chiefmate header answered ${unsigned.status} instead of 403`);
    const machine = await (await fetch(`${base}/api/computer`)).json();
    expect(machine.memory?.total > 0 && Array.isArray(machine.projects), '/api/computer has no memory or projects');
    // Commands that must refuse without changing anything (the settings are the installation's own).
    // The owner's commands carry the owner's key, as the app and the owner's terminal do (src/owner.mjs).
    const { ownerKey, OWNER_HEADER } = await import('../src/owner.mjs');
    const ownerHeader = { [OWNER_HEADER]: ownerKey(path.join(data, 'security')) };
    const keyless = (route, body, more = {}) => fetch(base + route, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-chiefmate': '1', ...more }, body: JSON.stringify(body),
    });
    const post = (route, body) => keyless(route, body, ownerHeader);
    const protectedCosts = await keyless('/api/costs', { weeks: 1 });
    expect(protectedCosts.status === 403 && (await protectedCosts.json()).owner, 'project costs answered without the owner key');
    const costs = await (await post('/api/costs', { project: 'none', weeks: 1 })).json();
    expect(costs.projects?.length === 1 && costs.projects[0].weeks?.length === 1 && costs.projects[0].weeks[0].runs === 1,
      'project costs did not report the smoke run for the requested week');
    // Each project's share of the plan in a period (Usage → Project costs): the owner's only, one block per account.
    const protectedPlan = await keyless('/api/plan-usage', { period: 'window' });
    expect(protectedPlan.status === 403, 'plan usage answered without the owner key');
    const plan = await (await post('/api/plan-usage', { period: 'month' })).json();
    expect(plan.unit === 'seven_day' && Array.isArray(plan.accounts) && plan.accounts.length >= 1 && plan.names, 'plan usage did not answer by account');
    const badPlan = await post('/api/plan-usage', { period: 'custom', from: '2026-01-01', to: '2025-01-01' });
    expect(badPlan.status === 400, 'plan usage accepted an end before its start');
    // Without the key (any other program of this computer), what is the owner's is refused and changes nothing; what an
    // agent may do goes on; a pairing code must be one the server gave; and the app's window opens nothing here.
    for (const [route, body, more] of [['/api/manager', { message: 'As the owner' }],
      ['/api/decide', { card: 'none', action: 'approve' }], ['/api/away', { on: true }, { [OWNER_HEADER]: 'made-up' }]]) {
      const r = await keyless(route, body, more);
      const answer = await r.json().catch(() => ({}));
      expect(r.status === 403 && answer.owner === true, `${route} without the owner's key answered ${r.status} instead of 403`);
    }
    expect((await (await fetch(`${base}/api/state`)).json()).away === null, "a command without the owner's key changed the state");
    expect((await keyless('/api/needs-you/poll', { run: 'smoke-feed', id: 'old-request' })).ok, "an agent's command was refused without the owner's key");
    expect((await keyless('/api/owner/pair', { code: 'made-up' })).status === 403, 'a made-up pairing code was taken');
    const appWindow = await (await keyless('/api/owner/window', { section: 'operations' })).json();
    expect(appWindow.dryRun === true && !appWindow.opened, `the smoke test's Chiefmate opened the app's window: ${JSON.stringify(appWindow)}`);
    // Attention: the board's item waiting for the owner with no delivery (#7) only informs; marked as seen, it is archived.
    const proposal = state.attention.items.find(i => i.id.startsWith('plan:7:'));
    expect(proposal?.level === 'info' && proposal.kind === 'proposal' && !proposal.seen && state.attention.counts.info >= 1 && state.attention.top,
      `the board's item waiting for the owner is not an info notice: ${JSON.stringify(state.attention)}`);
    if (proposal) {
      expect((await post('/api/attention/seen', { ids: [proposal.id] })).ok, 'marking a notice as seen failed');
      const after = (await (await fetch(`${base}/api/state`)).json()).attention;
      const archived = await (await fetch(`${base}/api/attention/archived`)).json();
      expect(!after.items.some(i => i.id === proposal.id) && after.counts.info === state.attention.counts.info - 1 && archived.items.some(i => i.id === proposal.id && i.reason === 'seen'), 'a notice marked as seen did not go to the archive');
      expect(typeof after.archived === 'number' && Array.isArray(archived.items) && archived.items.length === after.archived, `the archive's count or list is missing: ${JSON.stringify([after.archived, archived])}`);
    }
    // A copy of the settings failing (made up in this server's records, src/config.mjs): an important notice naming the
    // setting, never its folder, gone once nothing fails.
    const backupFile = path.join(data, 'backup-problems.json');
    writeFileSync(backupFile, JSON.stringify([{ target: 'full_backup_dir', cause: 'in_git', code: null, since: new Date().toISOString(), told: null }]));
    const backupNotice = (await (await fetch(`${base}/api/state`)).json()).attention.items.find(i => i.id === 'backup:full_backup_dir:in_git');
    writeFileSync(backupFile, '[]');
    const backupGone = !(await (await fetch(`${base}/api/state`)).json()).attention.items.some(i => i.kind === 'backup');
    expect(backupNotice?.level === 'important' && backupNotice.view === 'operations' && backupNotice.text.includes('full_backup_dir') && backupGone,
      `a copy of the settings failing is not an important notice, or it stays once fixed: ${JSON.stringify(backupNotice)}`);
    // Away mode from the app's button: on, in /api/state, then off (the smoke test's server tells no manager).
    const awayOn = await (await post('/api/away', { on: true })).json();
    const awayState = (await (await fetch(`${base}/api/state`)).json()).away;
    const awayOff = await (await post('/api/away', { on: false })).json();
    expect(awayOn.away?.since && awayState?.since === awayOn.away.since && awayOff.away === null && state.away === null, `the away mode's button did not turn it on and off: ${JSON.stringify({ awayOn, awayState, awayOff })}`);
    // The manager's switch: its "on" is refused while it isn't answering the owner, with the owner's key and their words
    // too (in away mode its restart of the computer skips the owner's card); its "off" goes without the key.
    const managerOn = await post('/api/away', { on: true, by: 'manager', ownerSaid: 'x' });
    const managerOnKeyless = await keyless('/api/away', { on: true, by: 'manager', ownerSaid: 'x' });
    expect(managerOn.status === 400 && managerOnKeyless.status === 400 && (await (await fetch(`${base}/api/state`)).json()).away === null,
      `the manager turned on away mode: ${managerOn.status}, ${managerOnKeyless.status}`);
    await post('/api/away', { on: true });
    const managerOff = await keyless('/api/away', { on: false, by: 'manager' });
    expect(managerOff.ok && (await managerOff.json()).away === null, `the manager's away off did not turn it off: ${managerOff.status}`);
    expect(html.includes('id="away"'), "the app's title bar has no away mode button");
    // Dictation: its setting in the state, its first-use notice and its module (not switched here: the settings may be the installation's own).
    const voice = await (await fetch(`${base}/voice.js`)).text();
    expect(typeof state.ui?.voice_input === 'boolean' && html.includes('id="voice-notice"') && voice.includes('export class Dictation') && appJs.includes("from './voice.js'"),
      `dictation lacks its setting, notice or module: ${JSON.stringify(state.ui)}`);
    // What a live session asks: a band of one line per ask (or one for the group), at most 40% of the column.
    const asks = await (await fetch(`${base}/asks.js`)).text();
    expect(asks.includes('export function asksHtml') && appJs.includes("from './asks.js'") && /#live-asks \{[^}]*max-height: 40%/.test(styles),
      "the band of what a live session asks lacks its module, or may cover the conversation");
    // The kinds of message in the conversation: their module, and a color for each one.
    const tones = await (await fetch(`${base}/tones.js`)).text();
    expect(tones.includes('export function toneOf') && appJs.includes("from './tones.js'") && ['done', 'info', 'needs', 'failure', 'alarm', 'report', 'system'].every(k => styles.includes(`[data-tone="${k}"]`)),
      "the conversation's kinds of message lack their module or a color");
    // The autopilot's panel in the Usage section: its state, and limits refused before anything is saved.
    const ap = state.autopilot;
    expect(ap && typeof ap.enabled === 'boolean' && ap.stop_at_5h_window > 0 && (ap.week_pace === null || ap.week_pace > 0) && typeof ap.mode === 'string' && ap.now?.state && Array.isArray(ap.changes) && Array.isArray(ap.queued) && Array.isArray(ap.wakes) && (ap.enabled || ap.blocked?.reason === 'off'),
      `/api/state has no autopilot's state: ${JSON.stringify(ap)}`);
    expect(html.includes('id="autopilot"') && html.includes('id="autopilot-form"'), "the Usage section has no autopilot's panel");
    expect((await post('/api/autopilot', { quiet_hours: 'soon' })).status === 400 && (await post('/api/autopilot', { week_pace: 'much' })).status === 400, "the autopilot's invalid limits were not refused");
    // The owner's focus (src/steer.mjs): in the state with its line, invalid changes refused, the panel in Operations.
    expect(state.steer?.mode === 'free' && typeof state.steer.line === 'string' && Array.isArray(state.steer.projects) && Array.isArray(state.steer.changes), `/api/state has no focus: ${JSON.stringify(state.steer)}`);
    expect((await post('/api/steer', { action: 'focus', projects: ['no-such-project'] })).status === 400 && (await post('/api/steer', { action: 'free', until: 'yesterday' })).status === 400, 'an invalid change of focus was not refused');
    expect(html.includes('id="steer"') && html.includes('id="steer-dialog"'), 'Operations has no Focus panel');
    // The owner's queue controls (src/queue.mjs): the order given, a hold with its reason, "Do now" and its end, cancel;
    // nothing changes without the owner's key, and the manager never undoes the owner's changes.
    {
      const made = (id, project, minutes) => ({ id, kind: 'task', project, title: `Queue ${id}`, summary: 'Made up.', status: 'queued', created: new Date(Date.now() - minutes * 60_000).toISOString(), steps: [{ agent: 'generalist', status: 'pending' }] });
      const runs = [made('smoke-q1', 'smoke-a', 40), made('smoke-q2', 'smoke-a', 30), made('smoke-q3', 'smoke-b', 20), made('smoke-q4', 'smoke-b', 10)];
      for (const r of runs) writeFileSync(path.join(data, 'runs', `${r.id}.json`), JSON.stringify(r));
      const now = async () => (await (await fetch(`${base}/api/state`)).json());
      const mine = s => s.queue.filter(r => r.id.startsWith('smoke-q'));
      const ids = s => mine(s).map(r => r.id.slice(6)).join(',');
      // Before any move, the order the turns go (src/queue.mjs): the two projects in turn, each in the order asked.
      expect(ids(await now()) === 'q1,q3,q2,q4', `the queue is not in turn among its projects, in the order the runs were asked for: ${ids(await now())}`);
      const unkeyed = await keyless('/api/queue', { action: 'move', id: 'smoke-q4', top: true });
      expect(unkeyed.status === 403 && ids(await now()) === 'q1,q3,q2,q4', `a change to the queue without the owner's key answered ${unkeyed.status}, or changed it`);
      for (const body of [{ id: 'smoke-q4', top: true }, { id: 'smoke-q1', down: true }, { id: 'smoke-q3', before: 'smoke-q4' }, { id: 'smoke-q2', up: true }]) {
        const r = await post('/api/queue', { action: 'move', ...body });
        expect(r.ok, `moving a run in the queue failed: ${JSON.stringify(body)} ${r.status}`);
      }
      // Each move goes from the order shown, and keeps it: the fair turn no longer rearranges the runs placed.
      expect(ids(await now()) === 'q3,q4,q2,q1', `the owner's moves did not give the queue's order: ${ids(await now())}`);
      const held = await post('/api/queue', { action: 'hold', id: 'smoke-q2', reason: 'Waiting for the API key' });
      let s = await now();
      const q2 = mine(s).find(r => r.id === 'smoke-q2');
      expect(held.ok && q2?.onHold === true && q2.hold?.by === 'owner' && q2.hold.reason === 'Waiting for the API key' && q2.movedBy === 'owner',
        `a run held by the owner does not say who held it and why: ${JSON.stringify(q2?.hold)}`);
      // The manager (by "manager"): refused when it would undo the owner's hold or order.
      const undo = [await post('/api/queue', { action: 'release', id: 'smoke-q2', by: 'manager' }), await post('/api/queue', { action: 'move', id: 'smoke-q4', top: true, by: 'manager' }),
        await post('/api/queue', { action: 'cancel', id: 'smoke-q1', by: 'manager' }), await post('/api/queue', { action: 'do-now', id: 'smoke-q4', scope: 'all', by: 'manager' })];
      s = await now();
      expect(undo.every(r => r.status === 400) && ids(s) === 'q3,q4,q2,q1' && mine(s).find(r => r.id === 'smoke-q2')?.hold?.by === 'owner',
        `the manager undid the owner's changes to the queue: ${undo.map(r => r.status).join(',')} ${ids(s)}`);
      // "Do now" for its project: to the top, and only the other runs of its project wait; for all: every other run waits.
      await post('/api/queue', { action: 'do-now', id: 'smoke-q4', scope: 'project' });
      s = await now();
      const hold = id => mine(s).find(r => r.id === id)?.hold;
      expect(ids(s) === 'q4,q3,q2,q1' && s.queueControl?.doNow?.run === 'smoke-q4' && mine(s)[0].doNow && hold('smoke-q3')?.doNow?.run === 'smoke-q4' && !hold('smoke-q1') && hold('smoke-q2')?.reason,
        `"Do now" for its project did not put it first and hold only its project's runs: ${ids(s)} ${JSON.stringify(mine(s).map(r => r.hold))}`);
      // the run on "Do now" is never held: the runs it holds would wait for nothing
      expect((await post('/api/queue', { action: 'hold', id: 'smoke-q4' })).status === 400, 'the run on "Do now" was held');
      await post('/api/queue', { action: 'do-now', id: 'smoke-q4', scope: 'all' });
      s = await now();
      expect(s.queueControl?.doNow?.scope === 'all' && hold('smoke-q1')?.doNow?.run === 'smoke-q4' && s.focus?.run !== 'smoke-q1', `"Do now" for all did not hold every other run: ${JSON.stringify(mine(s).map(r => r.hold))}`);
      // The manager sees the order, the holds and why, the "Do now" and the owner's changes, which it must keep.
      const { queueManagerLines } = await import('../src/queue.mjs');
      const lines = queueManagerLines().join('\n');
      expect(/ON HOLD by .+ \(why: Waiting for the API key\)/.test(lines) && /"Do now": "Queue smoke-q4"/.test(lines) && lines.includes('never undo them'),
        `the manager's situation lacks the queue's holds, "Do now" or the owner's changes: ${lines}`);
      // Once its run ends, the others go on by themselves; ended early, at once.
      writeFileSync(path.join(data, 'runs', 'smoke-q4.json'), JSON.stringify({ ...runs[3], status: 'done', ended: new Date().toISOString() }));
      s = await now();
      expect(!s.queueControl?.doNow && !hold('smoke-q1') && !hold('smoke-q3') && hold('smoke-q2')?.by === 'owner', `a "Do now" whose run ended still holds the others: ${JSON.stringify(s.queueControl)}`);
      await post('/api/queue', { action: 'do-now', id: 'smoke-q3', scope: 'all' });
      await post('/api/queue', { action: 'do-now-end' });
      await post('/api/queue', { action: 'release', id: 'smoke-q2' });
      const canceled = await (await post('/api/queue', { action: 'cancel', id: 'smoke-q1' })).json();
      s = await now();
      const actions = (s.queueControl?.changes ?? []).map(c => c.action);
      expect(canceled.status === 'canceled' && !s.queueControl?.doNow && !mine(s).some(r => r.hold) && ids(s) === 'q3,q2'
        && ['move', 'hold', 'do-now', 'do-now-end', 'release', 'cancel'].every(a => actions.includes(a)) && s.queueControl.changes.every(c => c.by === 'owner' && c.at),
        `the owner's "Do now" end, release or cancel did not take, or was not recorded: ${ids(s)} ${JSON.stringify(s.queueControl)}`);
      // A hold ends with its run: canceled, it keeps no hold for a later resume.
      await post('/api/queue', { action: 'hold', id: 'smoke-q3', reason: 'Later' });
      await post('/api/queue', { action: 'cancel', id: 'smoke-q3' });
      const q3 = JSON.parse(readFileSync(path.join(data, 'runs', 'smoke-q3.json'), 'utf8'));
      expect(q3.status === 'canceled' && !q3.onHold, `a held run canceled kept its hold: ${JSON.stringify(q3.onHold)}`);
      expect(html.includes('id="do-now-dialog"') && html.includes('id="hold-dialog"') && appJs.includes('data-queue="move"') && appJs.includes("'/api/queue'"), "the app has no queue controls");
      for (const r of runs) rmSync(path.join(data, 'runs', `${r.id}.json`), { force: true });
      // The owner's "Do now in parallel" (POST /api/run/front, src/fronts.mjs): the owner's only, its fields checked;
      // it marks the run with who and why and puts it first, holding no other run; the mark comes off the same way.
      {
        const pair = [made('smoke-f1', 'smoke-e', 9), made('smoke-f2', 'smoke-e', 7)];
        for (const r of pair) writeFileSync(path.join(data, 'runs', `${r.id}.json`), JSON.stringify(r));
        const refused = [await keyless('/api/run/front', { action: 'now', id: 'smoke-f2' }), await keyless('/api/run/front', { action: 'now', id: 'smoke-f2', by: 'manager' })];
        const invalid = [await post('/api/run/front', { action: 'now', id: '../smoke-f2' }), await post('/api/run/front', { action: 'on', id: 'smoke-f2' }),
          await post('/api/run/front', { action: 'now', id: 'smoke-f2', reason: 7 }), await post('/api/run/front', { action: 'preview', id: 'smoke-none' })];
        s = await now();
        expect(refused.every(r => r.status === 403) && invalid.map(r => r.status).join() === '400,400,400,404' && !mine(s).find(r => r.id === 'smoke-f2')?.front,
          `a parallel front was marked without the owner's key, or with invalid fields: ${refused.map(r => r.status)} ${invalid.map(r => r.status)}`);
        const preview = await (await post('/api/run/front', { action: 'preview', id: 'smoke-f2' })).json();
        const marked = await (await post('/api/run/front', { action: 'now', id: 'smoke-f2', reason: 'Blocks the release' })).json();
        s = await now();
        const f2 = s.queue.find(r => r.id === 'smoke-f2');
        expect(Array.isArray(preview.overlap) && marked.front?.by === 'owner' && f2?.front?.reason === 'Blocks the release' && f2.maxFronts === 2 && !s.queueControl?.doNow
          && s.queue.filter(r => r.project === 'smoke-e')[0]?.id === 'smoke-f2' && s.fronts?.runs?.some(f => f.id === 'smoke-f2' && f.by === 'owner' && f.max === 2),
          `"Do now in parallel" did not mark the run as the owner's and put it first: ${JSON.stringify({ preview, front: f2?.front, fronts: s.fronts })}`);
        const { queueManagerLines: fronts } = await import('../src/queue.mjs');
        expect(/Parallel fronts \(each marked by hand, never by default\): "Queue smoke-f2" \[smoke-f2\]/.test(fronts().join('\n')), "the manager's situation does not list the owner's parallel front");
        const off = await (await post('/api/run/front', { action: 'off', id: 'smoke-f2' })).json();
        s = await now();
        expect(off.front === null && !s.queue.find(r => r.id === 'smoke-f2')?.front && !s.fronts.runs.some(f => f.id === 'smoke-f2')
          && ['front', 'no-front'].every(a => s.queueControl.changes.some(c => c.action === a && c.by === 'owner')),
          `the owner could not take the parallel front's mark off, or it was not recorded: ${JSON.stringify(off.front)}`);
        expect(appJs.includes("'/api/run/front'") && (await (await fetch(`${base}/fronts.js`)).text()).includes('export function frontMenuItems'), "the app has no parallel front's controls");
        for (const r of pair) rmSync(path.join(data, 'runs', `${r.id}.json`), { force: true });
      }
      // "Do now" on the run shown first keeps it first, though only the fair turn put it there: once its project ran
      // last, the turn alone would give the other project's run the next place.
      const later = [made('smoke-q5', 'smoke-c', 8), made('smoke-q6', 'smoke-d', 6)];
      for (const r of later) writeFileSync(path.join(data, 'runs', `${r.id}.json`), JSON.stringify(r));
      const pair = s => s.queue.filter(r => r.id === 'smoke-q5' || r.id === 'smoke-q6').map(r => r.id).join(',');
      s = await now();
      expect(s.queue[0]?.id === 'smoke-q5' && pair(s) === 'smoke-q5,smoke-q6', `the runs for "Do now" are not in the order the turns go: ${s.queue.map(r => r.id).join(',')}`);
      await post('/api/queue', { action: 'do-now', id: 'smoke-q5', scope: 'project' });
      const ended = new Date().toISOString();
      writeFileSync(path.join(data, 'runs', 'smoke-q7.json'), JSON.stringify({ ...made('smoke-q7', 'smoke-c', 7), status: 'done', started: ended, ended }));
      s = await now();
      expect(pair(s) === 'smoke-q5,smoke-q6' && s.queue[0]?.id === 'smoke-q5', `"Do now" on the run shown first did not keep it first: ${s.queue.map(r => r.id).join(',')}`);
      await post('/api/queue', { action: 'do-now-end' });
      // A run that depends on another (--after): it says which one it waits for and is never next, the manager doesn't
      // undo the owner's choice, and it is free once the other's work is merged.
      const q6 = async () => (await now()).queue.find(r => r.id === 'smoke-q6');
      const asManager = changes => post('/api/run/edit', { id: 'smoke-q6', by: 'manager', changes });
      writeFileSync(path.join(data, 'runs', 'smoke-q7.json'), JSON.stringify({ ...made('smoke-q7', 'smoke-c', 7), status: 'done', pullRequest: 'https://example.com/pull/7', ended }));
      expect((await asManager({ after: 'smoke-none' })).status === 400, 'a run was left waiting for one that does not exist');
      expect((await asManager({ after: 'smoke-q7' })).ok && (await q6())?.waitsAfter?.[0]?.state === 'delivery', 'a run does not wait for the work of the one it depends on');
      expect((await now()).focus?.run !== 'smoke-q6' && queueManagerLines().join().includes('WAITS for the work of "Queue smoke-q7" [smoke-q7]'), 'a run waiting for another is shown as next, or the manager is not told');
      writeFileSync(path.join(data, 'runs', 'smoke-q7.json'), JSON.stringify({ ...made('smoke-q7', 'smoke-c', 7), status: 'done', pullRequest: 'https://example.com/pull/7', ended, merged: { at: ended, by: 'owner', how: 'pr' } }));
      expect((await q6())?.waitsAfter?.length === 0, 'a run still waits for work already merged');
      writeFileSync(path.join(data, 'runs', 'smoke-q7.json'), JSON.stringify({ ...made('smoke-q7', 'smoke-c', 7), status: 'failed', ended }));
      expect((await q6())?.waitsAfter?.[0]?.state === 'failed', 'a run goes ahead of a failed one it depends on');
      expect((await post('/api/queue', { action: 'no-wait', id: 'smoke-q6' })).ok && (await q6())?.waitsAfter?.length === 0, "the owner's Start without waiting did not take");
      expect((await asManager({ after: 'smoke-q7' })).status === 400, "the manager undid the owner's Start without waiting");
      expect(appJs.includes("'no-wait'"), 'the app has no Start without waiting');
      for (const id of ['smoke-q5', 'smoke-q6', 'smoke-q7']) rmSync(path.join(data, 'runs', `${id}.json`), { force: true });
    }
    expect((await post('/api/stop-project', { project: 'none' })).status === 400, 'stopping a project without a confirmed list was not refused');
    expect((await post('/api/reset-grants', { action: 'used', index: 9999 })).status === 400, 'marking a free reset that does not exist was not refused');
    // A window reset of claude.ai (src/windowreset.mjs): what it would do goes without the key and clicks nothing; the
    // owner's use and the automatic mode need the key; the manager's use reaches no browser here.
    const resetPreview = await (await keyless('/api/window-reset', { preview: true })).json();
    expect(resetPreview.worth === false && Array.isArray(resetPreview.why) && Array.isArray(resetPreview.work) && typeof resetPreview.settings?.atWindow === 'number',
      `a window reset's preview did not say what it would find: ${JSON.stringify(resetPreview).slice(0, 300)}`);
    for (const body of [{ use: true }, { auto: true }, { auto: true, by: 'manager' }, { min_minutes: 30, by: 'manager' }]) {
      expect((await keyless('/api/window-reset', body)).status === 403, `a window reset went without the owner's key: ${JSON.stringify(body)}`);
    }
    const managerReset = await keyless('/api/window-reset', { use: true, by: 'manager' });
    expect(managerReset.status === 400, `the manager's window reset was not refused in the smoke test (no browser, no claude.ai): ${managerReset.status}`);
    expect(state.accounts?.[0]?.windowReset?.settings?.auto === false, "the app's state has no window resets for the account, or their automatic mode is on");
    // Updates are off in the smoke test: "update now" and "update check" answer so, and nothing is fetched or installed.
    expect(['pause', 'wait'].includes(state.update.mode) && state.update.installing === null, `/api/state has no update mode, or an update going on: ${JSON.stringify(state.update)}`);
    expect((await post('/api/update-now', {})).status === 400 && (await post('/api/update-check', {})).status === 400, 'an update was tried in the smoke test, where updates are off');
    // The power modes: on at the top; standby and back on; stopping is off in the smoke test (nothing ends or shuts down).
    expect(state.power?.mode === 'on' && html.includes('id="power"') && html.includes('id="power-dialog"'), `/api/state has no power mode, or the app no power panel: ${JSON.stringify(state.power)}`);
    const standby = await (await post('/api/power', { action: 'standby' })).json();
    const standbyState = await (await fetch(`${base}/api/state`)).json();
    const backOn = await (await post('/api/power', { action: 'on' })).json();
    expect(standby.mode === 'standby' && standbyState.power?.mode === 'standby' && backOn.mode === 'on', `standby did not go on and off: ${JSON.stringify([standby, standbyState.power, backOn])}`);
    expect((await post('/api/power', { action: 'stop' })).status === 400 && (await post('/api/power', { action: 'nap' })).status === 400, 'a stop was tried in the smoke test, or an unknown power mode was accepted');
    const powerPreview = await (await post('/api/power', { action: 'preview' })).json();
    expect(Array.isArray(powerPreview.runs) && Array.isArray(powerPreview.sessions) && Array.isArray(powerPreview.unsaved) && typeof powerPreview.away === 'boolean', `the power preview lacks the runs, sessions, changes or away mode: ${JSON.stringify(powerPreview)}`);
    // A restart: never without a reason; the manager's (without the owner's key, as the manager sends it), outside away
    // mode, becomes a question card for the owner; the owner's own needs the key, and would begin, which the smoke test
    // can't (shutting down is off here): nothing restarts.
    const noReason = await keyless('/api/power', { action: 'reboot', by: 'manager' });
    const managerReboot = await (await keyless('/api/power', { action: 'reboot', by: 'manager', reason: 'a file locked by the antivirus' })).json();
    const rebootQuestion = (await (await fetch(`${base}/api/state`)).json()).decisions?.find(c => c.question === managerReboot.asked);
    const ownerReboot = await post('/api/power', { action: 'reboot', by: 'owner', reason: 'test' });
    const ownerRebootKeyless = await keyless('/api/power', { action: 'reboot', by: 'owner', reason: 'test' });
    expect(noReason.status === 409 && managerReboot.asked && managerReboot.mode === 'on' && rebootQuestion?.options?.length === 2 && ownerReboot.status === 400 && ownerRebootKeyless.status === 403,
      `a restart went without a reason, the manager's did not wait for the owner's card, the owner's went without the key, or one began in the smoke test: ${JSON.stringify([noReason.status, managerReboot, rebootQuestion, ownerReboot.status, ownerRebootKeyless.status])}`);
    await post('/api/decide', { card: rebootQuestion?.id, action: 'discard' });
    expect(Array.isArray(state.teams) && state.teams.every(x => x.project && Array.isArray(x.members)), '/api/state has no crews by project');
    expect(Array.isArray(state.needs), "/api/state has no list of the owner's requests");
    expect((await post('/api/needs-you', { what: 'Sign in' })).status === 400, 'a request for the owner without a run was not refused');
    const oldRun = await (await fetch(`${base}/api/run/smoke-feed`)).json();
    expect(oldRun.requests?.[0]?.status === 'closed' && state.history.find(r => r.id === oldRun.id)?.needsYou === 0 && !state.needs.some(n => n.run === oldRun.id),
      'an old request from a finished run is still open');
    expect((await post('/api/needs-you', { run: oldRun.id, what: 'Sign in again' })).status === 400, 'a finished run could still make a request');
    const waitingRun = { id: 'smoke-needs', kind: 'task', project: 'none', title: 'Waiting for sign-in', summary: 'Made up.', status: 'paused', created: new Date().toISOString(), steps: [] };
    const waitingFile = path.join(data, 'runs', `${waitingRun.id}.json`);
    writeFileSync(waitingFile, JSON.stringify(waitingRun));
    const request = await (await post('/api/needs-you', { run: waitingRun.id, what: 'Which?', options: 'A|B' })).json();
    const answered = await (await post('/api/needs-you', { run: waitingRun.id, what: 'Which?', options: 'A|B' })).json();
    await post('/api/needs-you/done', { run: waitingRun.id, id: answered.id, answer: 'B', note: 'My reason' });
    // A question also goes in the agent's speech bubble, as a call for the owner written by Chiefmate.
    expect((JSON.parse(readFileSync(waitingFile, 'utf8')).speech ?? []).some(x => x.by === 'auto' && x.state === 'calling' && x.text.includes('Which?')), "a question for the owner left no call in the speech bubble");
    // A long request is kept whole, its lines too (the app shows it all, "See more" in the call bar); past 4000
    // characters it is cut, and the answer tells the agent so (cli.mjs needs-you prints it).
    const paragraphs = `First line.\n\nSecond paragraph, ${'long '.repeat(200)}end.`;
    const whole = await (await post('/api/needs-you', { run: waitingRun.id, what: paragraphs })).json();
    const tooLong = await (await post('/api/needs-you', { run: waitingRun.id, what: 'x'.repeat(4500) })).json();
    const talked = JSON.parse(readFileSync(waitingFile, 'utf8')).talk ?? [];
    expect(whole.what === paragraphs && !whole.clipped && tooLong.clipped === 4000 && tooLong.what.length === 4000 && tooLong.what.endsWith('…')
      && talked.some(m => m.request === whole.id && m.text === paragraphs),
    `a long request was cut or flattened, or one past the limit went without telling the agent: ${JSON.stringify([whole.what?.length, whole.clipped, tooLong.what?.length, tooLong.clipped])}`);
    // "Not now" (the owner's only): the call stays open, as important, out of the call bar; the calls' settings in the state.
    const toAct = await (await post('/api/needs-you', { run: waitingRun.id, what: 'Sign in to the bank', wait: true })).json();
    expect((await keyless('/api/needs-you/later', { run: waitingRun.id, id: toAct.id })).status === 403, '"Not now" went without the owner\'s key');
    const leftForLater = await (await post('/api/needs-you/later', { run: waitingRun.id, id: toAct.id })).json();
    const laterState = await (await fetch(`${base}/api/state`)).json();
    expect(leftForLater.status === 'open' && !!leftForLater.deferred && laterState.needs.some(n => n.id === toAct.id && n.deferred && !n.waiting)
      && laterState.attention.items.some(n => n.id === `needs:${waitingRun.id}:${toAct.id}` && n.level === 'important' && n.request?.deferred),
    `"Not now" did not leave the call open for later: ${JSON.stringify(leftForLater)}`);
    expect(laterState.calls?.maxWaitMinutes > 0 && Array.isArray(laterState.calls.choices) && laterState.calls.onCall?.enabled === false && laterState.calls.onCall.channel === false,
      `the state has no calls' settings, or the on-call is on: ${JSON.stringify(laterState.calls)}`);
    expect((await keyless('/api/needs-you/settings', { max_wait_minutes: 10 })).status === 403 && (await post('/api/needs-you/settings', { max_wait_minutes: 0 })).status === 400
      && (await post('/api/needs-you/settings', { max_wait_minutes: 'abc' })).status === 400, "the longest wait changed without the owner's key, or took a wrong value");
    const noticeId = `needs:${waitingRun.id}:${request.id}`;
    const beforeCancel = await (await fetch(`${base}/api/state`)).json();
    expect(beforeCancel.attention.items.some(n => n.id === noticeId && n.level === 'urgent'), 'a paused run lost its open request');
    expect((await (await post('/api/cancel', { id: waitingRun.id })).json()).status === 'canceled', 'the paused run could not be canceled');
    const afterCancel = await (await fetch(`${base}/api/state`)).json();
    const archive = await (await fetch(`${base}/api/attention/archived`)).json();
    expect(!afterCancel.needs.some(n => n.run === waitingRun.id) && !afterCancel.attention.items.some(n => n.id === noticeId) && archive.items.some(n => n.id === noticeId && n.reason === 'resolved'),
      'a canceled run did not clear and archive its urgent request');
    const polled = await (await post('/api/needs-you/poll', { run: waitingRun.id, id: request.id })).json();
    const late = await (await post('/api/needs-you/done', { run: waitingRun.id, id: request.id, note: 'Too late' })).json();
    const saved = JSON.parse(readFileSync(waitingFile, 'utf8'));
    expect(polled.status === 'closed' && late.status === 'closed' && saved.requests[0].closed === saved.ended &&
      !saved.requests[0].note && saved.requests[1].answer === 'B' && saved.requests[1].note === 'My reason' &&
      saved.talk.filter(message => message.via === 'request').length === 1,
    'a late answer changed a closed request, or an existing answer was lost');
    // A merge needs a finished run with a pull request or a branch in the owner's clone.
    expect((await post('/api/merge', { run: 'smoke-feed', preview: true })).status === 400 && (await post('/api/merge', { run: 'no-such-run' })).status === 400, 'a merge of a run with nothing to merge was not refused');
    expect((await fetch(`${base}/api/run/none/context/1`)).status === 404, "a step's context of a run that does not exist did not answer 404");
    const outside = await fetch(`${base}/../package.json`);
    expect(!outside.ok || !(await outside.text()).includes('"name": "chiefmate"'), 'a file outside ui/ was served');
    // The conversation: what the manager is doing, the queue (edited and removed in place) and the interruption.
    // No message is sent for real: with the manager free, it would start an answer.
    const g = state.manager;
    expect('lastAction' in g && typeof g.interrupting === 'boolean' && 'since' in g, "/api/state has no last action or clock for the manager");
    expect(g.pending?.length === 1 && g.pending[0].id === 'smoke1', '/api/state does not show the messages waiting in the queue');
    expect((await post('/api/manager', { message: '  ' })).status === 400, 'an empty message to the manager was not refused');
    const edited = await post('/api/manager/edit', { id: 'smoke1', message: 'Changed' });
    expect(edited.ok && (await edited.json()).pending?.[0]?.text === 'Changed', 'a message in the queue was not edited');
    expect((await post('/api/manager/edit', { id: 'none', message: 'x' })).status === 404, 'editing a message that is not in the queue did not answer 404');
    const removed = await post('/api/manager/remove', { id: 'smoke1' });
    expect(removed.ok && (await removed.json()).pending?.length === 0, 'a message was not taken out of the queue');
    expect((await post('/api/manager/remove', { id: 'smoke1' })).status === 404, 'removing a message twice did not answer 404');
    // Images attached in the conversations (src/attachments.mjs), tiny made-up bytes: the upload has the checks every
    // command has and the owner's key, takes only an image by its bytes, and its thumbnail never leaves the folder.
    {
      const bytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('made-up')]);
      const upload = (conversation, body, headers = {}) => fetch(`${base}/api/attachments?conversation=${encodeURIComponent(conversation)}`, { method: 'POST', headers: { 'content-type': 'image/png', ...headers }, body });
      const withKey = { 'x-chiefmate': '1', ...ownerHeader };
      expect((await upload('manager', bytes)).status === 403, 'an image went up without the x-chiefmate header');
      const unkeyed = await upload('manager', bytes, { 'x-chiefmate': '1' });
      expect(unkeyed.status === 403 && (await unkeyed.json()).owner === true, "an image went up without the owner's key");
      expect((await upload('manager', bytes, { ...withKey, origin: 'http://elsewhere.example' })).status === 403, 'an image went up from another site');
      expect((await upload('manager', Buffer.from('<svg/>'), withKey)).status === 415, 'something that is no image went up');
      expect((await upload('session/no-such-session', bytes, withKey)).status === 404 && (await upload('../x', bytes, withKey)).status === 404, 'an image went up to a conversation that does not exist');
      const sent = await upload('manager', bytes, withKey);
      const image = sent.ok ? await sent.json() : {};
      expect(/^[0-9a-f]{20}\.png$/.test(image.id ?? ''), `an image did not go up: ${sent.status}`);
      const thumb = await fetch(`${base}/api/attachments/manager/${image.id}`);
      expect(thumb.ok && thumb.headers.get('content-type') === 'image/png' && Buffer.from(await thumb.arrayBuffer()).equals(bytes), 'an attached image was not served back as it went');
      for (const tried of ['/api/attachments/manager/..%2F..%2Fconfig.json', '/api/attachments/manager/%2E%2E', `/api/attachments/session/x/${image.id}`]) {
        expect((await fetch(base + tried)).status === 404, `${tried} did not answer 404`);
      }
      expect((await fetch(`${base}/api/attachments/manager/${image.id}`, { headers: { 'sec-fetch-site': 'cross-site' } })).status === 403, 'another site read an attached image');
      expect((await post('/api/manager', { message: 'x', images: ['../x.png'] })).status === 400, 'a message with an image of no upload was taken');
      // A message in the queue taken out takes its images with it.
      const pendingFile = path.join(data, 'manager', 'pending.json');
      writeFileSync(pendingFile, JSON.stringify([{ id: 'smoke2', text: '', images: [image.id], at: new Date().toISOString(), queued: true }]));
      expect((await post('/api/manager/remove', { id: 'smoke2' })).ok && !existsSync(path.join(data, 'attachments', 'manager', image.id)), "a message taken out of the queue left its image");
    }
    // A file the owner returns (src/returns.mjs): the owner's key, and only a file some project takes back.
    {
      const back = headers => fetch(`${base}/api/returns/upload?name=Main.docx`, { method: 'POST', headers, body: 'made-up' });
      expect((await back({})).status === 403 && (await back({ 'x-chiefmate': '1' })).status === 403, "a returned file went up without the owner's key");
      expect((await back({ 'x-chiefmate': '1', ...ownerHeader })).status === 415, 'a file no project takes back went up');
      expect((await post('/api/returns', { ids: ['../x.docx'] })).status === 404, 'a returned file of no upload was sent');
    }
    // The manager's answers failing (src/manager.mjs; a record made up here): the urgent notice with the error in one
    // line, for Chiefmate's own project's "Call engineering", and the alert the watchdog reads, without the stack.
    const failuresFile = path.join(data, 'manager', 'failures.json');
    writeFileSync(failuresFile, JSON.stringify({ streak: 2, list: [], alert: { since: '2026-11-28T21:53:00.000Z', at: '2026-11-28T21:58:00.000Z', error: 'ReferenceError: queue is not defined', where: 'src/manager.mjs:269', stack: 'ReferenceError: queue is not defined\n    at situation (src/manager.mjs:269:139)', before: true, count: 2, again: true } }));
    try {
      const failing = await (await fetch(`${base}/api/state`)).json();
      const notice = failing.attention?.items?.find(i => i.kind === 'manager-failing');
      expect(notice?.level === 'urgent' && notice.text.includes('queue is not defined (src/manager.mjs:269)') && !notice.seenable && notice.view === 'manager'
        && failing.manager?.failing?.count === 2 && failing.manager.failing.since === '2026-11-28T21:53:00.000Z' && !('stack' in failing.manager.failing),
      `the manager failing has no urgent notice with its error, or no alert for the watchdog: ${JSON.stringify({ notice, failing: failing.manager?.failing })}`);
    } finally {
      rmSync(failuresFile, { force: true });
    }
    // "Call engineering" builds its picture before "Work now" opens anything.
    {
      const engineering = await post('/api/work-now', { project: 'no-such-project', incident: 'engineering', dryRun: true });
      expect(engineering.status === 400 && /no-such-project/.test((await engineering.json()).error ?? ''), '"Call engineering" failed before "Work now" (its picture of the emergency)');
    }
    // The owner's free terminal (src/terminal.mjs): only with the owner's key; its dry run says where it opens (Chiefmate's
    // installation, with no project), in Claude Code's default permission mode, and opens nothing; it is no session to open.
    const terminalKeyless = await keyless('/api/terminal', { dryRun: true });
    expect(terminalKeyless.status === 403 && (await terminalKeyless.json()).owner === true, "the free terminal answered without the owner's key");
    const terminalDry = await (await post('/api/terminal', { dryRun: true })).json();
    const terminalMode = terminalDry.args?.indexOf('--permission-mode') ?? -1;
    expect(terminalDry.dryRun === true && terminalDry.cwd === root && terminalMode >= 0 && terminalDry.args[terminalMode + 1] === 'default'
      && /running installation/.test(terminalDry.prompt ?? '') && /chat say --from <session id>/.test(terminalDry.prompt ?? ''), `the free terminal's dry run is wrong: ${JSON.stringify(terminalDry).slice(0, 400)}`);
    expect(!(await (await fetch(`${base}/api/state`)).json()).sessions.open.some(s => s.terminal), "the free terminal's dry run opened a session");
    expect((await post('/api/terminal', { project: 'no-such-project', dryRun: true })).status === 400, 'the free terminal on an unknown project was not refused');
    expect((await post('/api/session', { profile: 'chiefmate-terminal', window: true })).status === 400, 'the free terminal opened as an ordinary live session');
    // Live sessions: an unknown profile or session is refused, and nothing opens.
    expect((await post('/api/session', { profile: 'no-such-profile' })).status === 400, 'opening a session of an unknown profile was not refused');
    expect((await post('/api/work-now', { project: 'no-such-project' })).status === 400, '"Work now" on an unknown project was not refused');
    expect((await post('/api/session/end', { id: 'no-such-session' })).status === 400, 'ending a session that does not exist was not refused');
    expect((await post('/api/session/say', { id: 'no-such-session', text: 'Hello' })).status === 400, 'a message to a session that does not exist was not refused');
    expect((await fetch(`${base}/api/session/no-such-session`)).status >= 400, 'the conversation of a session that does not exist was given');
    // The planning board: imported from the old Markdown board, then changed through the API.
    const items = state.planning?.items ?? [];
    const imported = Object.fromEntries(items.map(i => [i.id, `${i.priority}/${i.status}`]));
    expect(imported[3] === 'high/in_progress' && imported[7] === 'low/waiting_owner' && imported[8] === 'medium/future', `the old Markdown board was not imported right: ${JSON.stringify(imported)}`);
    // A task queued without an item gets one of its own (src/planning.mjs): the queue's made-up runs, moved above, after
    // the 8 items imported.
    const board = (await (await fetch(`${base}/api/state`)).json()).planning?.items ?? [];
    const own = ['smoke-q1', 'smoke-q2', 'smoke-q3', 'smoke-q4'].map(run => board.find(i => i.run === run));
    expect(own.every(i => i?.with_run && i.id > 8 && i.title.startsWith('Queue ')), `a task queued without an item did not get one of its own: ${JSON.stringify(own)}`);
    const added = await post('/api/planning', { action: 'add', project: 'Sample', title: 'Smoke item', priority: 'alta', status: 'a fazer' });
    const item = added.ok ? (await added.json()).item : null;
    expect(item?.id > 8 && item.priority === 'high' && item.status === 'todo', `an item was not added to the planning board: ${JSON.stringify(item)}`);
    const set = await post('/api/planning', { action: 'set', id: item?.id, status: 'waiting_owner', description: 'Notes' });
    expect(set.ok && (await set.json()).item?.status === 'waiting_owner', 'an item of the planning board was not changed');
    expect((await post('/api/planning', { action: 'set', id: item?.id, status: 'nonsense' })).status === 400, 'an unknown status was not refused');
    expect((await post('/api/planning', { action: 'set', id: 999, status: 'done' })).status === 400, 'changing an item that does not exist was not refused');
    expect((await post('/api/planning', { action: 'add', project: 'Sample', title: ' ' })).status === 400, 'an item without a title was not refused');
    expect((await post('/api/task', { project: 'none', agent: 'generalist', instruction: 'x', plan: 999 })).status === 400, 'a task linked to an item that does not exist was not refused');
    // A run's own branch name (--branch-name) is checked before anything is queued: a malformed one, or one naming Chiefmate.
    for (const branchName of ['Not Valid', 'fix-chiefmate-link']) {
      const r = await post('/api/task', { project: 'none', agent: 'generalist', instruction: 'x', branchName });
      expect(r.status === 400 && /branch name/.test((await r.json()).error ?? ''), `the branch name ${branchName} was not refused`);
    }
    const archived = await post('/api/planning', { action: 'archive', id: item?.id });
    expect(archived.ok && (await archived.json()).item?.archived, 'an item was not archived');
    // Proposals: proposed, refused when repeated, triaged by the manager, then the owner's decision (in a project
    // that is not in the settings, "do" is refused: its task could not be queued).
    const itemOf = async r => (r.ok ? (await r.json()).item : { error: (await r.json()).error });
    const proposed = await itemOf(await post('/api/planning', { action: 'propose', project: 'Sample', title: 'Smoke proposal', summary: 'A clear gain.', agent: 'someone', priority: 'low' }));
    expect(proposed?.status === 'proposed' && proposed.proposed_by === 'owner' && proposed.agent === 'someone' && proposed.description === 'A clear gain.', `a proposal was not recorded: ${JSON.stringify(proposed)}`);
    const p = proposed?.id;
    expect((await post('/api/planning', { action: 'propose', project: 'Sample', title: 'smoke  PROPOSAL' })).status === 400, 'a proposal repeating an open item was not refused');
    expect((await post('/api/planning', { action: 'triage', id: p, agent: 'someone' })).status === 400, 'a triage without a recommendation was not refused');
    expect((await post('/api/planning', { action: 'triage', id: p, recommend: 'now', tool: 'gemini' })).status === 400, 'a triage with an unknown tool was not refused');
    const triaged = await itemOf(await post('/api/planning', { action: 'triage', id: p, recommend: 'fazer agora', priority: 'alta', note: 'Small and useful.', order: 1, tool: 'Codex' }));
    expect(triaged?.status === 'triaged' && triaged.recommend === 'now' && triaged.priority === 'high' && triaged.rank === 1 && triaged.recommend_note === 'Small and useful.' && triaged.tool === 'codex',
      `a proposal was not triaged, or its task's tool was not kept: ${JSON.stringify(triaged)}`);
    const deciding = (await (await fetch(`${base}/api/state`)).json()).attention.items.find(i => i.id === `decide:${p}`);
    expect(deciding?.level === 'important' && deciding.kind === 'decision' && deciding.view === 'planning', `a triaged proposal is not an important notice: ${JSON.stringify(deciding)}`);
    expect((await post('/api/planning', { action: 'approve', id: p })).status === 400, 'an item of a project not in the settings was approved');
    const dropped = await itemOf(await post('/api/planning', { action: 'discard', id: p, reason: 'Not now.' }));
    expect(dropped?.status === 'discarded' && dropped.discard_reason === 'Not now.' && dropped.rank === null, `a proposal was not discarded with its reason: ${JSON.stringify(dropped)}`);
    const back = await itemOf(await post('/api/planning', { action: 'restore', id: p }));
    expect(back?.status === 'triaged', `a discarded proposal did not come back to the owner's decision: ${JSON.stringify(back)}`);
    const later = await itemOf(await post('/api/planning', { action: 'later', id: p }));
    expect(later?.status === 'future' && later.rank === null, `"later" did not leave the item for the future: ${JSON.stringify(later)}`);
    expect((await post('/api/planning', { action: 'reorder', ids: [999] })).status === 400, 'reordering an item that does not exist was not refused');
    expect(['proposed', 'triaged', 'approved', 'discarded'].every(s => state.planning.statuses.includes(s)), 'the board has no statuses for the proposals');
    // The project radar: ideas added with scores and sources, ordered by potential, and the owner's decisions ("I want
    // this" puts a proposal on the planning board, under "radar", for the manager).
    expect(Array.isArray(state.radar?.ideas) && state.radar.statuses?.join() === 'new,studying,chosen,discarded,project', '/api/state has no project radar');
    const ideaOf = async r => (r.ok ? (await r.json()).idea : { error: (await r.json()).error });
    const idea = {
      action: 'add', title: 'Smoke idea', summary: 'One sentence.', potential: 3, effort: 2, risk: 4, problem: 'A problem.', market: 'Large.',
      competitors: ['Rival https://example.com/rival', 'No site'], sources: ['A study https://example.com/study'], series: '2024:40,2025:55',
    };
    const smokeIdea = await ideaOf(await post('/api/radar', idea));
    expect(smokeIdea?.id === 1 && smokeIdea.status === 'new' && smokeIdea.scores.potential === 3 && smokeIdea.sources[0]?.url === 'https://example.com/study'
      && smokeIdea.fundamentals.competitors.length === 2 && smokeIdea.fundamentals.competitors[1].url === '' && smokeIdea.series.at(-1)?.value === 55, `a radar idea was not added: ${JSON.stringify(smokeIdea)}`);
    expect((await post('/api/radar', { ...idea, title: 'smoke  IDEA' })).status === 400, 'a radar idea repeating a title was not refused');
    expect((await post('/api/radar', { ...idea, title: 'No source', sources: [] })).status === 400, 'a radar idea without a source was not refused');
    expect((await post('/api/radar', { ...idea, title: 'Bad link', sources: ['Click javascript:alert(1)'] })).status === 400, 'a source without an http(s) link was not refused');
    expect((await post('/api/radar', { ...idea, title: 'Bad competitor', competitors: [{ name: 'X', url: 'javascript:alert(1)' }] })).status === 400, 'a competitor with a script link was not refused');
    expect((await post('/api/radar', { ...idea, title: 'Bad score', potential: 6 })).status === 400, 'a score above 5 was not refused');
    const second = await ideaOf(await post('/api/radar', { ...idea, title: 'Smoke better idea', potential: 5 }));
    const ideas = (await (await fetch(`${base}/api/state`)).json()).radar.ideas;
    expect(ideas.map(i => i.id).join() === `${second.id},1`, `the radar is not ordered by potential: ${ideas.map(i => i.id)}`);
    const chosen = await ideaOf(await post('/api/radar', { action: 'choose', id: second.id }));
    const chosenItem = (await (await fetch(`${base}/api/state`)).json()).planning.items.find(i => i.id === chosen?.plan);
    expect(chosen?.status === 'chosen' && chosenItem?.project === 'radar' && chosenItem.status === 'proposed' && chosenItem.description.includes(`radar idea #${second.id}`), `"I want this" did not put the idea on the planning board: ${JSON.stringify({ chosen, chosenItem })}`);
    expect((await post('/api/radar', { action: 'choose', id: second.id })).status === 400, 'an idea was chosen twice');
    await post('/api/planning', { action: 'discard', id: chosen?.plan, reason: 'Smoke.' }); // out of the proposals checked below
    const inStudy = await ideaOf(await post('/api/radar', { action: 'later', id: 1 }));
    expect(inStudy?.status === 'studying', `"Later" did not leave the idea in study: ${JSON.stringify(inStudy)}`);
    const discarded = await ideaOf(await post('/api/radar', { action: 'discard', id: 1, reason: 'Too crowded.' }));
    expect(discarded?.status === 'discarded' && discarded.discard_reason === 'Too crowded.', `an idea was not discarded: ${JSON.stringify(discarded)}`);
    const restored = await ideaOf(await post('/api/radar', { action: 'restore', id: 1 }));
    expect(restored?.status === 'new' && !restored.discard_reason, `a discarded idea did not come back: ${JSON.stringify(restored)}`);
    const became = await ideaOf(await post('/api/radar', { action: 'set', id: second.id, status: 'virou projeto', project: 'sample' }));
    expect(became?.status === 'project' && became.project === 'sample', `an idea was not marked as a project: ${JSON.stringify(became)}`);
    // The agent's panel: the step's log read live, from where it stopped, and the direct talk refused off a step.
    const feed = await (await fetch(`${base}/api/run/smoke-feed/feed`)).json();
    expect(feed.step === 1 && feed.items?.length === 2 && feed.items[0].type === 'say' && feed.items[1].tool === 'Bash', `the agent's panel did not read the step's log: ${JSON.stringify(feed.items)}`);
    expect(feed.next === Buffer.byteLength(feedWhole) && !feed.live && !feed.talking, 'the panel read a line still being written, or took a finished run as going on');
    const again = await (await fetch(`${base}/api/run/smoke-feed/feed?step=1&from=${feed.next}`)).json();
    expect(again.items?.length === 0 && again.next === feed.next, 'reading the log again from where it stopped repeated what was already shown');
    expect((await fetch(`${base}/api/run/none/feed`)).status === 404, 'the panel of a run that does not exist did not answer 404');
    expect((await post('/api/run/talk', { run: 'smoke-feed', text: 'Hello' })).status === 400, 'a message to a run not going on was not refused');
    expect((await post('/api/run/talk', { run: 'smoke-feed', text: ' ' })).status === 400, 'an empty message to an agent was not refused');
    expect((await post('/api/say', { run: 'smoke-feed', step: 1, text: 'Hello' })).status === 400, 'a line for the speech bubble of a run not going on was not refused');
    expect(state.crew.every(a => Array.isArray(a.runs) && 'waitingFor' in a), "the crew has no runs to open a panel on, or no \"waiting for\"");
    // Each agent's effort: shown with where it comes from; an unknown level or agent refused, the same level saves nothing.
    const chief = state.crew.find(a => a.id === 'manager');
    expect(state.crew.every(a => 'effort' in a && a.effortFrom) && 'chatEffort' in chief && Array.isArray(state.effortHistory), '/api/state has no effort for each member, or no effort history');
    expect((await post('/api/effort', { member: 'manager', level: 'huge' })).status === 400, 'an unknown effort was not refused');
    expect((await post('/api/effort', { member: 'nobody', level: 'low' })).status === 400, 'an effort for an unknown agent was not refused');
    if (chief.effort) {
      const same = await (await post('/api/effort', { member: 'manager', level: chief.effort })).json();
      expect(same.changed === false, `the same effort was taken as a change: ${JSON.stringify(same)}`);
    }
    // The agents (src/agents.mjs): each one with its record and memory, and no rank; what is the owner's refused without the key,
    // the rest refused before anything is saved (this Chiefmate's settings are the working copy's: nothing changes them).
    expect(Array.isArray(state.agents?.list) && state.agents.list.length > 0 && state.agents.list.every(a => a.key && a.kind && a.status && a.record?.all && 'memory' in a && !('rank' in a) && !('proposal' in a))
      && !('ranks' in state.agents) && !('rules' in state.agents), '/api/state has no agents with their record and memory, or still has ranks');
    expect(state.teams.every(x => x.members.every(m => m.key)), "a crew member has no agent's key");
    expect((await keyless('/api/agents', { action: 'add', key: 'smokeagent', fields: { base: 'writer' } })).status === 403, "an agent was hired without the owner's key");
    expect((await keyless('/api/agents', { action: 'set', key: 'writer', fields: { status: 'inactive' }, by: 'manager' })).status === 403, "the manager changed an agent's status without the owner");
    expect((await keyless('/api/agents', { action: 'deactivate', key: 'writer', by: 'manager' })).status === 403, 'the manager deactivated an agent');
    expect((await keyless('/api/agents', { action: 'set', key: 'nobody', fields: { specialty: 'x' }, by: 'manager' })).status === 400, 'an unknown agent was adjusted');
    expect((await keyless('/api/agents', { action: 'propose', key: 'writer', rank: 'senior', why: 'x', by: 'manager' })).status === 403, 'the manager proposed a rank');
    expect((await fetch(`${base}/api/agents/memory?key=nobody&project=x`)).status === 400, "an unknown agent's memory was read");
    const roleSettings = await (await fetch(`${base}/api/agents/settings?key=writer`)).json();
    expect(roleSettings.kind === 'role' && 'instructions' in roleSettings.settings, "an agent's own settings were not read for Adjust");
    // A request for a team lead: refused for a project that does not exist, and with no request.
    expect(state.teams.every(x => 'lead' in x), '/api/state has no team lead (or null) for each project');
    expect((await post('/api/ask', { project: 'none', request: 'Do something' })).status === 400, 'a request for a project that does not exist was not refused');
    expect((await post('/api/ask', { project: 'none', request: 'x', plan: 999 })).status === 400, 'a request linked to an item that does not exist was not refused');
    // A project's page: refused for a project that does not exist; for the installation's first project, read only
    // (nothing opens: the actions are refused or asked for as a dry run).
    expect((await fetch(`${base}/api/project/no-such-project`)).status === 400, "the page of a project that does not exist did not answer 400");
    expect((await post('/api/project/open', { project: 'no-such-project', app: 'folder', dryRun: true })).status === 400, 'opening the folder of a project that does not exist was not refused');
    const outsideHome = await post('/api/files/open', { path: path.join(path.parse(os.homedir()).root, 'Windows', 'win.ini'), dryRun: true });
    expect(outsideHome.status === 403, `a file outside the user folder was not refused for opening on the computer: ${outsideHome.status}`);
    expect((await post('/api/project/dev', { project: 'no-such-project', action: 'start', dryRun: true })).status === 400, 'starting the environment of a project that does not exist was not refused');
    expect((await post('/api/project/dev', { project: 'no-such-project', action: 'other' })).status === 400, 'an unknown action on the development environment was not refused');
    expect((await post('/api/session', { profile: 'no-such-profile', dryRun: true })).status === 400, 'a dry run of an unknown session profile was not refused');
    // The app's prompt builder: the document (or none) and the copy's state; nothing opens (dry runs, or refused).
    const builderPage = await (await fetch(`${base}/api/prompt-builder`)).json();
    expect(builderPage.status && ['file', 'library', 'google'].includes(builderPage.status.origin) && 'document' in builderPage && 'last' in builderPage && Array.isArray(builderPage.defaults), `/api/prompt-builder is incomplete: ${JSON.stringify(builderPage).slice(0, 200)}`);
    expect((await fetch(`${base}/api/prompt-builder?project=no-such-project`)).status === 400, 'the prompt builder of a project that does not exist did not answer 400');
    expect((await post('/api/prompt-builder/session', { project: 'no-such-project', tool: 'claude', prompt: 'Hello', dryRun: true })).status === 400, "a session from the prompt builder for a project that does not exist was not refused");
    if (state.projects[0]) expect((await post('/api/prompt-builder/session', { project: state.projects[0].id, tool: 'claude', prompt: ' ', dryRun: true })).status === 400, 'a session from the prompt builder with an empty prompt was not refused');
    // A project's Context tab: everything its crew gets, in order and by source. A preview saves nothing, and saving
    // no change is refused (the installation's settings are never written here).
    if (state.projects[0]) {
      const id = state.projects[0].id;
      const ctx = await (await fetch(`${base}/api/project/${encodeURIComponent(id)}/context`)).json();
      expect(Array.isArray(ctx.members) && ctx.members.at(-1)?.kind === 'manager' && ctx.members.every(m => m.tokens.total === m.tokens.system + m.tokens.repository + m.tokens.prompt && m.system[0]?.key === 'agent' && m.prompt[0]?.key === 'header' && m.prompt.at(-1)?.key === 'rules') && Array.isArray(ctx.sessions) && Array.isArray(ctx.history), `/api/project/<id>/context is incomplete: ${JSON.stringify(ctx).slice(0, 300)}`);
      const preview = await (await post('/api/project/context/preview', { project: id, changes: {} })).json();
      expect(Array.isArray(preview.changed) && !preview.changed.length && preview.members?.length === ctx.members.length, `a preview with no change is wrong: ${JSON.stringify(preview).slice(0, 200)}`);
      expect((await post('/api/project/context/save', { project: id, changes: {} })).status === 400, 'saving no change to the context was not refused');
    }
    expect((await fetch(`${base}/api/project/no-such-project/context`)).status === 400, 'the context of a project that does not exist did not answer 400');
    expect(state.projects.every(p => ['claude', 'codex'].every(tool => state.sessions.profiles.some(x => x.project === p.id && x.tool === tool))), 'a project has no live session profile (its own or automatic) for each tool');
    const first = state.projects[0];
    if (first) {
      const page = await fetch(`${base}/api/project/${encodeURIComponent(first.id)}`);
      const info = page.ok ? await page.json() : {};
      expect(page.ok && info.id === first.id && Array.isArray(info.history) && 'clone' in info && 'branch' in info && 'dev' in info && typeof info.vscode === 'boolean', `the page of a project is incomplete: ${JSON.stringify(info).slice(0, 300)}`);
      expect(info.history?.every(r => r.project === first.id), "a project's page lists runs of another project");
    }
    const interrupt = await post('/api/manager/interrupt', {});
    expect(interrupt.ok && (await interrupt.json()).interrupted === false, 'interrupting a manager that is not answering did something');
    // The remote access: the headers Tailscale Serve would send, made up (fetch can't set Host, so node:http).
    const http = await import('node:http');
    const ask = (p, route, headers, body) => new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port: p, path: route, method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json', ...headers } : headers }, res => {
        let text = '';
        res.on('data', d => (text += d));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      });
      r.on('error', reject);
      r.end(body ? JSON.stringify(body) : undefined);
    });
    const tailnet = { host: remote.host, 'tailscale-user-login': 'Owner@example.com', 'x-forwarded-for': '100.101.102.103' };
    const command = { ...tailnet, origin: `https://${remote.host}`, 'x-chiefmate': '1' };
    const page = await ask(remote.port, '/', tailnet);
    expect(page.status === 200 && page.headers['x-content-type-options'] === 'nosniff' && /frame-ancestors 'none'/.test(page.headers['content-security-policy'] ?? ''),
      `the app through the remote access answered ${page.status}, or without its safety headers`);
    expect((await ask(remote.port, '/api/state', { host: remote.host })).status === 403, 'the remote access answered without a Tailscale login');
    expect((await ask(remote.port, '/api/state', { ...tailnet, 'tailscale-user-login': 'someone@example.com' })).status === 403, 'the remote access answered a login not allowed');
    expect((await ask(remote.port, '/api/state', { ...tailnet, host: `127.0.0.1:${remote.port}` })).status === 403, 'the remote access answered an address other than the tailnet name');
    expect((await ask(remote.port, '/api/manager/interrupt', command, {})).status === 200, 'a command through the remote access, with the tailnet name and an allowed login, was refused');
    expect((await ask(remote.port, '/api/manager/interrupt', { ...command, origin: 'https://evil.example' }, {})).status === 403, 'a command from another website through the remote access was not refused');
    const { origin: _origin, ...noOrigin } = command;
    expect((await ask(remote.port, '/api/manager/interrupt', noOrigin, {})).status === 403, 'a command without Origin through the remote access was not refused');
    const opens = await ask(remote.port, '/api/project/open', command, { project: 'none', app: 'folder' });
    expect(opens.status === 403 && JSON.parse(opens.text).error?.includes('computer'), `opening a window on the computer from another device was not refused: ${opens.status}`);
    expect((await ask(remote.port, '/api/project/open', command, { project: 'none', app: 'folder', dryRun: true })).status !== 403, 'a dry run of opening a folder was refused through the remote access');
    expect((await ask(remote.port, '/api/browser', command, { action: 'focus', pid: 0 })).status === 403, 'bringing a browser to the front from another device was not refused');
    const terminalAfar = await ask(remote.port, '/api/terminal', command, {});
    expect(terminalAfar.status === 403 && JSON.parse(terminalAfar.text).error?.includes('computer'), `the free terminal was opened from another device: ${terminalAfar.status}`);
    // A session asked in a window, or the development environment, is not refused there: it has a version from afar.
    expect((await ask(remote.port, '/api/session', command, { profile: 'no-such-profile', window: true })).status === 400, 'a session in a window was refused from another device instead of opening in the app');
    expect((await ask(remote.port, '/api/project/dev', command, { project: 'no-such-project', action: 'start' })).status === 400, 'the development environment was refused from another device instead of running in the background');
    // A file of the user folder: opened only on the computer; from the phone, only found (its path to copy).
    const missing = path.join(os.homedir(), 'chiefmate-smoke-no-such-file.html');
    const fileOpens = await ask(remote.port, '/api/files/open', command, { path: missing });
    expect(fileOpens.status === 403 && JSON.parse(fileOpens.text).error?.includes('computer'), `opening a file on the computer from another device was not refused: ${fileOpens.status}`);
    const fileFound = await ask(remote.port, '/api/files/open', command, { path: missing, dryRun: true });
    expect(fileFound.status === 404 && JSON.parse(fileFound.text).tried === missing, `looking for a file from another device did not say the path tried: ${fileFound.status} ${fileFound.text}`);
    const remoteStop = await ask(remote.port, '/api/power', command, { action: 'stop' });
    expect(remoteStop.status === 403 && JSON.parse(remoteStop.text).error?.includes('computer'), `stopping Chiefmate from another device was not refused: ${remoteStop.status}`);
    expect((await ask(remote.port, '/api/power', command, { action: 'reboot', by: 'owner', reason: 'test' })).status === 403, 'restarting the computer from another device was not refused');
    expect((await ask(port, '/api/state', tailnet)).status === 403, "the app's own port answered the tailnet name");
    // Serve's headers sent by another program of this computer, or a request from this computer's own node: refused.
    const forged = spawnSync(process.execPath, ['-e', `require('node:http').get({ host: '127.0.0.1', port: ${remote.port}, path: '/api/state', headers: ${JSON.stringify(tailnet)} }, r => console.log(r.statusCode, r.headers.connection)).on('error', e => console.log(e.message))`], { encoding: 'utf8', windowsHide: true, timeout: 20_000 });
    // Refused, and its connection closed, so a refusal never sticks to a connection that is kept open.
    expect(forged.stdout.trim() === '403 close', `a program of this computer sending Tailscale Serve's headers was not refused, or kept its connection: ${forged.stdout.trim()}`);
    const { 'x-forwarded-for': _from, ...noSource } = tailnet;
    expect((await ask(remote.port, '/api/state', noSource)).status === 403, 'the remote access answered without the tailnet address of the device');
    expect((await ask(remote.port, '/api/state', { ...tailnet, 'x-forwarded-for': '127.0.0.1' })).status === 403, 'the remote access answered a request from this computer');

    // The file viewer: an image, a CSV and a workbook open, read only, with the safety headers; what is outside its
    // folders, protected or asked by another site is refused; the remote access asks for its login here too.
    const fileUrl = (what, p, extra = '') => `/api/files/${what}?path=${encodeURIComponent(p)}${extra}`;
    const image = await fetch(`${base}${fileUrl('raw', path.join(files, 'designs', 'proposal-1.png'))}`);
    const imageBytes = Buffer.from(await image.arrayBuffer());
    expect(image.status === 200 && image.headers.get('content-type') === 'image/png' && imageBytes.equals(SAMPLE_PNG)
      && image.headers.get('x-content-type-options') === 'nosniff' && image.headers.get('cache-control') === 'no-store'
      && /sandbox/.test(image.headers.get('content-security-policy') ?? '') && image.headers.get('cross-origin-resource-policy') === 'same-origin',
    `the viewer did not send the image with its safety headers: ${image.status} ${[...image.headers].join('; ')}`);
    const imageInfo = await (await fetch(`${base}${fileUrl('info', path.join(files, 'designs', 'proposal-2.png'))}`)).json();
    expect(imageInfo.kind === 'image' && imageInfo.size === SAMPLE_PNG.length && imageInfo.gallery?.length === 2, `an image's facts or its gallery are wrong: ${JSON.stringify(imageInfo)}`);
    const csv = await (await fetch(`${base}${fileUrl('table', path.join(files, 'sales.csv'))}`)).json();
    expect(csv.rows?.length === 3 && csv.rows[1][1] === 'Porto Alegre' && csv.truncated === false, `the CSV did not open as a table: ${JSON.stringify(csv).slice(0, 300)}`);
    const book = await (await fetch(`${base}${fileUrl('table', path.join(files, 'budget.xlsx'))}`)).json();
    expect(book.sheets?.join('|') === 'Sales|Notes & more' && book.rows?.[1]?.[2] === '2026-03-01', `the workbook did not open as a table: ${JSON.stringify(book).slice(0, 300)}`);
    const sheet2 = await (await fetch(`${base}${fileUrl('table', path.join(files, 'budget.xlsx'), '&sheet=1')}`)).json();
    expect(sheet2.sheet === 1 && sheet2.rows?.[0]?.[0] === 'Only note', "the workbook's second sheet did not open");
    const listed = await (await fetch(`${base}${fileUrl('list', files)}`)).json();
    expect(listed.entries?.map(e => e.name).join('|') === 'designs|budget.xlsx|page.html|sales.csv', `the folder's list is wrong, or shows a protected file: ${JSON.stringify(listed.entries?.map(e => e.name))}`);
    const htmlFile = await fetch(`${base}${fileUrl('raw', path.join(files, 'page.html'))}`);
    expect(/^attachment/.test(htmlFile.headers.get('content-disposition') ?? '') && htmlFile.headers.get('content-type') === 'application/octet-stream', 'an HTML file was not sent as a download');
    expect((await fetch(`${base}${fileUrl('raw', path.join(files, '.env'))}`)).status === 403, 'the viewer opened a .env file');
    expect((await fetch(`${base}${fileUrl('raw', path.join(files, '..', path.basename(data), 'state.json'))}`)).status === 403, 'the viewer opened a file outside its folders');
    expect((await fetch(`${base}${fileUrl('raw', path.join(root, 'package.json'))}`)).status === 403, "the viewer opened a file outside its folders (Chiefmate's own)");
    expect((await ask(port, fileUrl('raw', path.join(files, 'sales.csv')), { host: `localhost:${port}`, 'sec-fetch-site': 'cross-site' })).status === 403, 'the viewer answered another site');
    expect((await ask(port, fileUrl('raw', path.join(files, 'sales.csv')), { host: `localhost:${port}`, 'sec-fetch-site': 'same-site' })).status === 403, 'the viewer answered another port of this computer');
    expect((await ask(remote.port, fileUrl('info', path.join(files, 'sales.csv')), { host: remote.host })).status === 403, 'the viewer answered the remote access without a Tailscale login');
    expect((await ask(remote.port, fileUrl('info', path.join(files, 'sales.csv')), tailnet)).status === 200, 'the viewer refused the remote access with an allowed login');
    expect((await fetch(`${base}/api/files/run/smoke-feed`)).ok, "a run's files did not answer");
    expect((await fetch(`${base}/api/files/run/..%2Fsmoke-feed`)).status === 404, "a run's files answered a made-up id");

    // The deliveries (src/deliveries.mjs): listed with no key, from the phone too; refused to another site; marking them
    // read is the owner's, with its keys checked.
    const deliveryList = await fetch(`${base}/api/deliveries`);
    const deliveryView = await deliveryList.json();
    expect(deliveryList.status === 200 && Array.isArray(deliveryView.entries) && typeof deliveryView.counts?.new === 'number' && Array.isArray(deliveryView.projects)
      && deliveryList.headers.get('cache-control') === 'no-store', `the deliveries did not answer: ${deliveryList.status} ${JSON.stringify(deliveryView).slice(0, 200)}`);
    expect((await fetch(`${base}/api/deliveries?project=no-such-project`)).status === 404, 'the deliveries answered a made-up project');
    expect((await ask(port, '/api/deliveries', { host: `localhost:${port}`, 'sec-fetch-site': 'cross-site' })).status === 403, 'the deliveries answered another site');
    expect((await ask(remote.port, '/api/deliveries', tailnet)).status === 200, 'the deliveries refused the remote access with an allowed login');
    expect((await keyless('/api/deliveries/read', { all: true })).status === 403, 'deliveries were marked read without the owner\'s key');
    expect((await post('/api/deliveries/read', { keys: ['../x'] })).status === 400, 'deliveries were marked read with a made-up key');
    const allRead = await post('/api/deliveries/read', { all: true });
    expect(allRead.status === 200 && (await allRead.json()).counts?.new === 0, 'marking every delivery read did not answer');

    // Each project's audience (src/audience.mjs): listed with no key, never cached, refused to another site; a refresh
    // needs no key, and its project is checked (the endpoint's own tests: scripts/audience.test.mjs).
    const audienceList = await fetch(`${base}/api/audience`);
    const audienceData = await audienceList.json();
    expect(audienceList.status === 200 && audienceData.format === 1 && Array.isArray(audienceData.projects) && audienceList.headers.get('cache-control') === 'no-store'
      && !/"(url|token)"/.test(JSON.stringify(audienceData)), `the audience did not answer: ${audienceList.status} ${JSON.stringify(audienceData).slice(0, 200)}`);
    expect((await fetch(`${base}/api/audience?project=no-such-project`)).status === 404, 'the audience answered a made-up project');
    expect((await ask(port, '/api/audience', { host: `localhost:${port}`, 'sec-fetch-site': 'cross-site' })).status === 403, 'the audience answered another site');
    expect((await keyless('/api/audience/refresh', { project: 'no-such-project' })).status === 404, "the audience's refresh took a made-up project");

    // The Context section (src/agentcontext.mjs): every agent, the manager first, and one agent's rules; a made-up key
    // and another site refused.
    const contextList = await fetch(`${base}/api/agent-context`);
    const contextView = await contextList.json();
    expect(contextList.status === 200 && contextView.agents?.[0]?.key === 'manager' && contextList.headers.get('cache-control') === 'no-store',
      `the Context section did not answer: ${contextList.status} ${JSON.stringify(contextView).slice(0, 200)}`);
    const managerRules = await (await fetch(`${base}/api/agent-context?agent=manager`)).json();
    expect(managerRules.agent?.key === 'manager' && managerRules.layers?.[0]?.source === 'agents/manager.md', `the manager's rules did not answer: ${JSON.stringify(managerRules).slice(0, 200)}`);
    expect((await fetch(`${base}/api/agent-context?agent=nobody`)).status === 404, 'the Context section answered a made-up agent');
    expect((await fetch(`${base}/api/agent-context?agent=..%2Fx`)).status === 400, "the Context section took a key that is no agent's");
    expect((await ask(port, '/api/agent-context', { host: `localhost:${port}`, 'sec-fetch-site': 'cross-site' })).status === 403, 'the Context section answered another site');

    // The instructions' history (src/instructions.mjs): listed with no key, as the Context tab; refused to another site;
    // the project, the agent and the entry checked; marking it read is the owner's; a note without the key, the manager's.
    const instructionList = await fetch(`${base}/api/instructions`);
    const instructionView = await instructionList.json();
    expect(instructionList.status === 200 && Array.isArray(instructionView.entries) && typeof instructionView.new === 'number' && typeof instructionView.total === 'number'
      && instructionList.headers.get('cache-control') === 'no-store', `the instructions' history did not answer: ${instructionList.status} ${JSON.stringify(instructionView).slice(0, 200)}`);
    expect((await fetch(`${base}/api/instructions?project=no-such-project`)).status === 404, "the instructions' history answered a made-up project");
    expect((await fetch(`${base}/api/instructions?agent=..%2Fx`)).status === 400, "the instructions' history answered a made-up agent");
    expect((await fetch(`${base}/api/instructions?id=..%2Fx`)).status === 400, "the instructions' history answered a made-up entry");
    expect((await ask(port, '/api/instructions', { host: `localhost:${port}`, 'sec-fetch-site': 'cross-site' })).status === 403, "the instructions' history answered another site");
    expect((await keyless('/api/instructions/read', {})).status === 403, "the instructions' history was marked read without the owner's key");
    expect((await post('/api/instructions/read', {})).status === 200, "the owner's read mark on the instructions' history was refused");
    expect((await keyless('/api/instructions/note', { id: 'deadbeef', reason: 'x' })).status === 403, "a note on the instructions' history was taken without the key nor the manager");
    const madeUpNote = await keyless('/api/instructions/note', { id: 'deadbeef', reason: 'x', by: 'manager' });
    expect(madeUpNote.status === 404, `the manager's note on a made-up change was not refused as such: ${madeUpNote.status} ${await madeUpNote.text()}`);
    expect(typeof (await (await fetch(`${base}/api/state`)).json()).instructions?.new === 'number', "the state lacks the instructions' history counts");

    // The watchdog: its news for the manager (never delivered here) and a look that changes nothing.
    expect((await post('/api/watchdog', { text: 'smoke' })).status === 200, "the watchdog's news was refused");
    const cli = (args, env = {}) => execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), ...args], { env: { ...process.env, CHIEFMATE_PORT: String(port), ...env }, stdio: 'pipe', windowsHide: true, encoding: 'utf8' });
    // The manager's question with buttons (ask-owner): a card with one button per option; the answer closes it (the
    // news never reaches a manager here; CHIEFMATE_RUN emptied, as when the crew runs this). A step asks with needs-you.
    const askedOut = cli(['ask-owner', 'Ship it?', '--context', 'Two lines of why.', '--options', 'Yes|No|Wait', '--recommend', 'wait', '--level', '2'], { CHIEFMATE_RUN: '' });
    const cardsNow = async () => (await (await fetch(`${base}/api/state`)).json()).decisions ?? [];
    const questionCard = (await cardsNow()).find(c => c.kind === 'question' && c.title === 'Ship it?');
    expect(askedOut.includes('Question #') && questionCard?.options?.join('|') === 'Yes|No|Wait' && questionCard.recommend === 'Wait' && questionCard.what === 'Two lines of why.' && questionCard.approval === 2,
      `the manager's question is not a card with its options: ${askedOut} ${JSON.stringify(questionCard)}`);
    expect((await post('/api/decide', { card: questionCard?.id, action: 'answer', option: 'Maybe' })).status !== 200, 'an answer that is not one of the options was accepted');
    const cardAnswer = await post('/api/decide', { card: questionCard?.id, action: 'answer', option: 'no' });
    const cardAnswerBody = cardAnswer.ok ? await cardAnswer.json() : {};
    expect(cardAnswer.ok && !(await cardsNow()).some(c => c.id === questionCard?.id), 'answering a question from its card failed, or the card stayed');
    // On record in the state, with its Undo (src/decisions.mjs): undone, the card is back; not twice; answered again.
    const decisionLog = (await (await fetch(`${base}/api/state`)).json()).decisionLog ?? [];
    const onRecord = decisionLog.find(e => e.id === cardAnswerBody.logged);
    expect(onRecord?.canUndo && onRecord.to === 'answered' && onRecord.answer === 'No' && onRecord.via === 'app' && !onRecord.undo, `the answer is not in the state's record with its Undo: ${JSON.stringify(onRecord)}`);
    expect((await post('/api/undo', { id: cardAnswerBody.logged })).ok && (await cardsNow()).some(c => c.id === questionCard?.id), 'an answer undone through the API did not bring its card back');
    expect((await post('/api/undo', { id: cardAnswerBody.logged })).status !== 200 && (await post('/api/undo', { id: 'nope' })).status !== 200, 'a decision was undone twice, or an unknown one was');
    expect((await post('/api/decide', { card: questionCard?.id, action: 'answer', option: 'yes' })).ok, 'a question undone could not be answered again');
    // The manager lists, edits and closes its open questions; a click on the card as it was before is refused, and a
    // level 1 one still needs the owner. Never from a step or a live session.
    cli(['ask-owner', 'Which color?', '--options', 'Blue|Green', '--recommend', 'Blue', '--level', '1'], { CHIEFMATE_RUN: '' });
    const color = (await cardsNow()).find(c => c.title === 'Which color?');
    const colorId = String(color?.question);
    const asManager = { CHIEFMATE_RUN: '', CHIEFMATE_SESSION: '', CHIEFMATE_MANAGER: '1' };
    expect(color?.rev === 1 && color.approval === 1 && cli(['ask-owner', 'list'], asManager).includes('Which color?'), `the open question is not listed: ${JSON.stringify(color)}`);
    const editedOut = cli(['ask-owner', 'edit', colorId, '--options', 'Blue|Red', '--recommend', 'Red'], asManager);
    const staleClick = await post('/api/decide', { card: color?.id, action: 'answer', option: 'Blue', rev: color?.rev });
    const colorNow = (await cardsNow()).find(c => c.id === color?.id);
    expect(/changed/.test(editedOut) && !staleClick.ok && colorNow?.rev === 2 && colorNow.recommend === 'Red' && colorNow.changed.length === 2,
      `an edited question's old card was answered, or the new one doesn't say what changed: ${editedOut} ${staleClick.status} ${JSON.stringify(colorNow)}`);
    for (const agent of [{ CHIEFMATE_RUN: 'x' }, { CHIEFMATE_RUN: '', CHIEFMATE_SESSION: 'smoke-session', CHIEFMATE_MANAGER: '' }]) {
      let refused = false;
      try {
        cli(['ask-owner', 'close', colorId, '--reason', 'Not mine'], agent);
      } catch {
        refused = true;
      }
      expect(refused, `a question of the manager's was closed by another: ${JSON.stringify(agent)}`);
    }
    cli(['ask-owner', 'close', colorId, '--reason', 'Already painted'], asManager);
    const closedLog = ((await (await fetch(`${base}/api/state`)).json()).decisionLog ?? []).find(e => e.ref === `question:${colorId}`);
    const lateClick = await post('/api/decide', { card: color?.id, action: 'answer', option: 'Red', rev: 2 });
    expect(!(await cardsNow()).some(c => c.id === color?.id) && closedLog?.to === 'closed' && closedLog.by === 'manager' && closedLog.answer === 'Already painted' && !lateClick.ok,
      `a question the manager closed is not on record, or was still answered: ${JSON.stringify(closedLog)} ${lateClick.status}`);
    // The manager's approval level for a run (cli.mjs level, through the running Chiefmate): kept in the run's record.
    const runLevel = () => JSON.parse(readFileSync(path.join(data, 'runs', 'smoke-feed.json'), 'utf8')).level;
    const leveled = cli(['level', 'smoke-feed', '1']);
    expect(/Level 1/.test(leveled) && runLevel() === 1, `the run's approval level was not set: ${leveled}`);
    expect((await post('/api/level', { run: 'smoke-feed', level: '7' })).status !== 200, 'an unknown approval level was accepted');
    cli(['level', 'smoke-feed', 'none']);
    expect(runLevel() === null, "the run's approval level was not cleared");
    // A defect a live session reports on its own, from the project's folder: recorded with the session as its sender
    // (never the owner), a repeat joined to it, nothing written in that folder; only the manager or the owner closes it.
    const projectDir = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-project-'));
    try {
      const fromSession = args => execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), ...args], {
        cwd: projectDir, env: { ...process.env, CHIEFMATE_PORT: String(port), CHIEFMATE_SESSION: 'smoke-session', CHIEFMATE_RUN: '', CHIEFMATE_MANAGER: '' }, stdio: 'pipe', windowsHide: true, encoding: 'utf8',
      });
      const reported = fromSession(['defect', 'report', 'The notice of the finished run never came. Expected: a notice in the conversation.']);
      const again = fromSession(['chat', 'say', '[Defeito] the notice of the finished run never came. Expected: a notice in the conversation!']);
      const defects = JSON.parse(readFileSync(path.join(data, 'defects.json'), 'utf8'));
      expect(/Defect #1 recorded/.test(reported) && /already open/.test(again) && defects.length === 1 && defects[0].count === 2 && defects[0].reporters.every(r => r.kind === 'session' && r.id === 'smoke-session'),
        `a defect was not recorded with its session, or its repeat was not joined: ${reported} ${again} ${JSON.stringify(defects)}`);
      expect(readdirSync(projectDir).length === 0, "reporting a defect wrote something in the project's folder");
      let closedByAgent = true;
      try {
        fromSession(['defect', 'close', '1']);
      } catch {
        closedByAgent = false;
      }
      expect(!closedByAgent, 'a live session closed a defect');
      cli(['defect', 'close', '1', '--note', 'Fixed'], { CHIEFMATE_RUN: '', CHIEFMATE_SESSION: '', CHIEFMATE_MANAGER: '' });
      const closed = JSON.parse(readFileSync(path.join(data, 'defects.json'), 'utf8'))[0];
      expect(closed.status === 'closed' && closed.note === 'Fixed' && closed.closedBy === 'owner', `the owner could not close a defect: ${JSON.stringify(closed)}`);
    } finally {
      rmSync(projectDir, { recursive: true, force: true });
    }
    // The free terminal is the owner's only: refused to a step, the manager and a live session; the owner's
    // own terminal gets its dry run through the running Chiefmate.
    const noAgent = { CHIEFMATE_RUN: '', CHIEFMATE_STEP: '', CHIEFMATE_MANAGER: '', CHIEFMATE_SESSION: '' };
    for (const agent of [{ CHIEFMATE_RUN: 'smoke-feed' }, { CHIEFMATE_MANAGER: '1' }, { CHIEFMATE_SESSION: 'smoke-session' }]) {
      let refusal = '';
      try {
        cli(['terminal', '--dry-run'], { ...noAgent, ...agent });
      } catch (error) {
        refusal = String(error.stderr ?? error.message);
      }
      expect(/owner's only/.test(refusal), `the free terminal was not refused to ${Object.keys(agent)[0]}: ${refusal}`);
    }
    const ownTerminal = cli(['terminal', '--dry-run'], noAgent);
    expect(/--permission-mode default/.test(ownTerminal) && /running installation/.test(ownTerminal), `the owner's dry run of the free terminal is wrong: ${ownTerminal.slice(0, 400)}`);
    let askRefused = false;
    try {
      cli(['ask-owner', 'From a step?'], { CHIEFMATE_RUN: 'x' });
    } catch {
      askRefused = true;
    }
    expect(askRefused, 'a step of a run asked the owner with ask-owner');
    const look = JSON.parse(cli(['watch', '--dry-run', '--json']));
    expect(look.health === true && Array.isArray(look.problems) && !look.problems.some(p => p.id === 'server_down'), `the watchdog's look is wrong: ${JSON.stringify(look)}`);
    expect(!existsSync(path.join(data, 'watch', 'state.json')), "the watchdog's dry run saved its state");

    // The radar from the command line: added (through the running Chiefmate), listed, and the owner's decisions
    // refused inside a step.
    const cliAdded = cli(['radar', 'add', 'Smoke CLI idea', '--summary', 'From the command line.', '--potential', '4', '--effort', '3', '--risk', '2',
      '--source', 'Report https://example.com/report', '--source', 'Survey https://example.com/survey', '--competitor', 'Rival https://example.com/r'], { CHIEFMATE_RUN: 'x' });
    expect(/^Added #3 /.test(cliAdded) && /Smoke CLI idea/.test(cli(['radar', 'list'])), `the radar command did not add or list an idea: ${cliAdded}`);
    expect(/Sources: Report https:\/\/example.com\/report; Survey/.test(cli(['radar', 'show', '3'])), "the radar command does not show an idea's sources");
    let decisionRefused = false;
    try {
      cli(['radar', 'choose', '3'], { CHIEFMATE_RUN: 'x' });
    } catch (error) {
      decisionRefused = /only adds and updates/.test(String(error.stderr));
    }
    expect(decisionRefused, "a step of a run made the owner's decision on a radar idea");
    // A step and the manager update an idea without the owner's key (src/owner.mjs).
    expect(/^Changed #3 /.test(cli(['radar', 'set', '3', '--summary', 'Updated by a step.'], { CHIEFMATE_RUN: 'x' })), 'a step could not update a radar idea');
    expect(/^Changed #3 /.test(cli(['radar', 'set', '3', '--summary', 'Updated by the manager.'], { CHIEFMATE_MANAGER: '1' })), 'the manager could not update a radar idea');

    // The commands the instructions give the manager, a step and a live session go without the owner's key, marked as
    // theirs; what is the owner's stays refused (the server's answer, or the command line's own rule for a step).
    const as = {
      manager: { CHIEFMATE_MANAGER: '1', CHIEFMATE_RUN: '', CHIEFMATE_STEP: '', CHIEFMATE_SESSION: '' },
      step: { CHIEFMATE_MANAGER: '', CHIEFMATE_RUN: 'smoke-feed', CHIEFMATE_STEP: '1', CHIEFMATE_SESSION: '' },
      session: { CHIEFMATE_MANAGER: '', CHIEFMATE_RUN: '', CHIEFMATE_STEP: '', CHIEFMATE_SESSION: 'smoke-session' },
    };
    const refusal = (args, env) => {
      try {
        return { out: cli(args, env) };
      } catch (error) {
        return { error: String(error.stderr) };
      }
    };
    const ownerRefused = /owner's key|chave do dono/;
    // Energy saving (src/energy.mjs): off; a preview changes nothing; refused to a step and a live session, to the manager
    // without the owner's words, and to a command without the key. Its hooks are off here: nothing sleeps.
    const energyNow = async () => (await (await fetch(`${base}/api/state`)).json()).energy;
    const energyOff = await energyNow();
    expect(energyOff?.enabled === false && energyOff.now.action === 'wait' && energyOff.now.blockers[0]?.id === 'off' && energyOff.countdownUntil === null && energyOff.restart.on === true, `/api/state has no energy saving, or it is on: ${JSON.stringify(energyOff)}`);
    const energyPreview = await (await keyless('/api/energy', { action: 'preview', enabled: true, hours: '23:00-07:00' })).json();
    expect(energyPreview.enabled && energyPreview.hours === '23:00-07:00' && energyPreview.now.action === 'wait' && energyPreview.problems[0]?.id === 'unreadable', `the energy preview is wrong: ${JSON.stringify(energyPreview)}`);
    const energyTries = await Promise.all([
      keyless('/api/energy', { action: 'set', enabled: true }), keyless('/api/energy', { action: 'set', enabled: true, by: 'manager' }), keyless('/api/energy', { action: 'set', enabled: true, by: 'manager', ownerSaid: 'made-up words' }),
      post('/api/energy', { action: 'set', hours: 'at night' }), post('/api/energy', { action: 'cancel' }), post('/api/energy', { action: 'sleep' }),
    ]);
    expect(energyTries.map(r => r.status).join() === '403,400,400,400,400,400', `energy saving was changed or canceled when it should not: ${energyTries.map(r => r.status)}`);
    expect(/Energy saving: off/.test(refusal(['energy'], as.step).out) && /Nothing was changed/.test(refusal(['energy', 'on', '--hours', '23:00-07:00'], as.manager).out), 'the energy command does not show what it would do');
    for (const who of ['step', 'session']) expect(/never changes it/.test(refusal(['energy', 'on', '--yes'], as[who]).error), `a ${who} turned energy saving on`);
    expect(refusal(['energy', 'on', '--owner-said', 'made-up words', '--yes'], as.manager).error && (await energyNow()).enabled === false, "the manager turned energy saving on without the owner's words");
    // A pull request on the owner's words (src/localpr.mjs, /api/open-pr): refused with neither the manager nor a dry
    // run, from another site, and to the manager on words the owner never wrote (the server checks, not the command).
    const prTries = await Promise.all([
      keyless('/api/open-pr', { run: 'no-such-run', ownerSaid: 'pode abrir' }),
      keyless('/api/open-pr', { run: 'no-such-run', ownerSaid: 'pode abrir', by: 'manager' }, { 'sec-fetch-site': 'cross-site' }),
      keyless('/api/open-pr', { run: 'no-such-run', ownerSaid: 'pode abrir', by: 'manager' }),
      keyless('/api/open-pr', { run: 'no-such-run', dryRun: true }),
    ]);
    const prErrors = await Promise.all(prTries.map(r => r.json().then(b => b.error ?? '')));
    expect(prTries.map(r => r.status).join() === '403,403,400,400' && /owner's key/.test(prErrors[0]) && /not in the owner's messages/.test(prErrors[2]) && /Run not found/.test(prErrors[3]),
      `open-pr on the owner's words was not refused as it should: ${prTries.map(r => r.status)} ${prErrors.join(' | ')}`);
    const idOf = out => Number(/#(\d+)/.exec(out ?? '')?.[1]);
    try {
      const fromStep = refusal(['plan', 'propose', 'Sample', 'Smoke keyless proposal', '--summary', 'From a step.', '--agent', 'generalist', '--priority', 'low'], as.step);
      const keylessId = idOf(fromStep.out);
      expect(keylessId > 0, `a step could not propose an item without the owner's key: ${fromStep.error}`);
      // A step's "plan add" is a proposal too, with its author, whatever the status given.
      for (const [title, ...more] of [['Smoke keyless added'], ['Smoke keyless added to do', '--status', 'todo'], ['Smoke keyless added approved', '--status', 'approved']]) {
        const r = refusal(['plan', 'add', 'Sample', title, '--description', 'From a step.', ...more], as.step);
        const item = (await import('../src/planning.mjs')).planItems().find(i => i.id === idOf(r.out));
        expect(item?.status === 'proposed' && item.title === title && item.description === 'From a step.' && item.proposed_by === 'generalist' && item.proposed_run === 'smoke-feed', `a step's "plan add ${more.join(' ')}" skipped the triage: ${JSON.stringify(item) ?? r.error}`);
      }
      for (const args of [['plan', 'triage', `${keylessId}`, '--recommend', 'now', '--priority', 'high', '--note', 'Keyless.'], ['plan', 'order', `${keylessId}`],
        ['plan', 'set', `${keylessId}`, '--status', 'triaged'], ['plan', 'discard', `${keylessId}`, '--reason', 'Smoke.'], ['plan', 'restore', `${keylessId}`],
        ['plan', 'add', 'Sample', 'Smoke manager item', '--status', 'proposed'], ['calls'], ['quarantine']]) {
        const r = refusal(args, as.manager);
        expect(r.out && !r.error, `the manager's "${args.slice(0, 2).join(' ')}" was refused without the owner's key: ${r.error}`);
      }
      expect(refusal(['plan', 'propose', 'Sample', 'Smoke session proposal', '--summary', 'From a session.'], as.session).out, "a live session could not propose an item without the owner's key");
      // A step's line for its bubble: not refused as the owner's (this run is over, so the server says only that).
      const said = refusal(['say', 'Comecei o teste'], as.step);
      expect(said.error && !ownerRefused.test(said.error), `a step's line for its bubble was refused as the owner's: ${said.out ?? said.error}`);
      for (const who of ['step', 'session']) {
        const r = refusal(['plan', 'triage', `${keylessId}`, '--recommend', 'later'], as[who]);
        expect(!r.out && (who === 'step' ? /only proposes/ : ownerRefused).test(r.error), `a ${who} triaged an item of the planning board: ${r.out ?? r.error}`);
      }
      expect((await keyless('/api/say', { text: 'As the owner' })).status === 403, "a line for a bubble without a run went without the owner's key");
      // The manager parks a run and lifts a hold without the key (refused here only for the made-up run and project);
      // as the owner, those need it.
      for (const args of [['calls', 'park', 'smoke-no-run'], ['quarantine', 'release', 'smoke-no-project']]) {
        const r = refusal(args, as.manager);
        expect(r.error && !ownerRefused.test(r.error), `the manager's "${args.slice(0, 2).join(' ')}" was refused as the owner's: ${r.out ?? r.error}`);
      }
      for (const body of [{ action: 'park', run: 'smoke-no-run', by: 'owner' }, { action: 'release', project: 'smoke-no-project' }]) {
        expect((await keyless(body.run ? '/api/calls' : '/api/quarantine', body)).status === 403, `${JSON.stringify(body)} went without the owner's key`);
      }
    } finally {
      // Whatever failed above, the items it made leave the board, so the checks of the board further on stay true.
      for (const id of (await import('../src/planning.mjs')).planItems().filter(i => /^Smoke (keyless|session|manager) /.test(i.title) && i.status !== 'discarded').map(i => i.id)) refusal(['plan', 'discard', `${id}`, '--reason', 'Smoke.'], as.manager);
    }

    // The manager's tools from the command line, through the running Chiefmate (whose queue never starts here):
    // the queue numbered, moved, held and released; a queued run changed; a failed step redone; guidance refused
    // with no agent at work; and a command Chiefmate lacks, recorded as a tool gap.
    const at = minutes => new Date(Date.now() - minutes * 60_000).toISOString();
    const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
    const queuedRun = (id, minutes, extra = {}) => writeFileSync(path.join(data, 'runs', `${id}.json`), JSON.stringify({
      id, kind: 'task', project: 'none', title: `Smoke ${id}`, status: 'queued', created: at(minutes), steps: [{ agent: 'generalist', part: 'Do it.', status: 'pending' }], review: null, ...extra,
    }));
    queuedRun('smoke-q1', 30);
    queuedRun('smoke-q2', 20);
    const manager = { CHIEFMATE_MANAGER: '1', CHIEFMATE_RUN: '' };
    const order = () => cli(['queue']).split('\n').filter(l => /smoke-q/.test(l)).map(l => /\[(smoke-q\d)\]/.exec(l)[1]).join();
    expect(order() === 'smoke-q1,smoke-q2', `the queue is not listed in order: ${cli(['queue'])}`);
    cli(['queue', 'move', 'smoke-q2', '--top'], manager);
    expect(order() === 'smoke-q2,smoke-q1', `a run was not moved to the top of the queue: ${cli(['queue'])}`);
    // the same queue controls as the owner's (src/queue.mjs): the move kept among the queue's changes, as the manager's
    const movedByManager = (await (await fetch(`${base}/api/state`)).json()).queueControl?.changes?.find(c => c.run === 'smoke-q2' && c.action === 'move');
    expect(movedByManager?.by === 'manager' && movedByManager.to === 'top', `the manager's move did not go through the queue's controls: ${JSON.stringify(movedByManager)}`);
    cli(['queue', 'move', 'smoke-q2', '--before', 'smoke-q1'], manager);
    cli(['queue', 'hold', 'smoke-q1'], manager);
    expect(/smoke-q1\].*ON HOLD/.test(cli(['queue'])) && readJson(path.join(data, 'runs', 'smoke-q1.json')).onHold?.by === 'manager', 'a run was not held in the queue');
    expect((await (await fetch(`${base}/api/state`)).json()).queue.find(r => r.id === 'smoke-q1')?.onHold === true, 'the app is not told that a run is on hold');
    cli(['queue', 'release', 'smoke-q1'], manager);
    // the manager's hold with a reason, shown to the owner in the app (holdOf in src/queue.mjs)
    cli(['queue', 'hold', 'smoke-q1', '--reason', 'Waiting for the API key'], manager);
    const heldByManager = (await (await fetch(`${base}/api/state`)).json()).queue.find(r => r.id === 'smoke-q1')?.hold;
    expect(heldByManager?.by === 'manager' && heldByManager.reason === 'Waiting for the API key', `the manager's hold lost its reason: ${JSON.stringify(heldByManager)}`);
    cli(['queue', 'release', 'smoke-q1'], manager);
    expect(!readJson(path.join(data, 'runs', 'smoke-q1.json')).onHold, 'a held run was not released');
    cli(['edit', 'smoke-q1', '--instruction-append', 'Also check the footer.', '--title', 'Smoke edited', '--agent', 'designer', '--level', '2'], manager);
    const changedRun = readJson(path.join(data, 'runs', 'smoke-q1.json'));
    expect(changedRun.title === 'Smoke edited' && changedRun.briefBy?.title === 'given' && changedRun.steps[0].agent === 'designer' && changedRun.level === 2
      && changedRun.additions?.[0]?.text === 'Also check the footer.' && changedRun.edits?.[0]?.by === 'manager', `a queued run was not changed: ${JSON.stringify(changedRun)}`);
    const refusedCli = (args, env) => {
      try {
        cli(args, env);
        return '';
      } catch (error) {
        return String(error.stderr);
      }
    };
    expect(/Why[?]/.test(refusedCli(['queue', 'hold', 'smoke-q1', '--reason', ''], manager)) && !readJson(path.join(data, 'runs', 'smoke-q1.json')).onHold, 'a run was held with an empty reason');
    // The server's errors come in the installation's language: what is checked is that it refused and changed nothing.
    expect(/Error/.test(refusedCli(['edit', 'smoke-q1', '--agent', 'nobody'], manager)) && readJson(path.join(data, 'runs', 'smoke-q1.json')).steps[0].agent === 'designer', 'a queued run took an agent outside the crew');
    expect(/only the manager steers/.test(refusedCli(['queue', 'move', 'smoke-q1', '--top'], { CHIEFMATE_RUN: 'x', CHIEFMATE_MANAGER: '' })), 'a step of a run moved the queue');
    queuedRun('smoke-failed', 10, { status: 'failed', ended: at(5), steps: [{ agent: 'generalist', part: 'One.', status: 'done' }, { agent: 'generalist', part: 'Two.', status: 'failed' }] });
    expect(/Error/.test(refusedCli(['edit', 'smoke-failed', '--title', 'x'], manager)) && readJson(path.join(data, 'runs', 'smoke-failed.json')).title === 'Smoke smoke-failed', 'a run that ended was changed as if it were queued');
    cli(['retry', 'smoke-failed', '--agent', 'designer'], manager);
    const retried = readJson(path.join(data, 'runs', 'smoke-failed.json'));
    expect(retried.status === 'queued' && retried.steps[0].status === 'done' && retried.steps[1].status === 'pending' && retried.steps[1].agent === 'designer' && retried.retries?.[0]?.step === 2,
      `a failed step was not redone with another agent: ${JSON.stringify(retried)}`);
    // A run stopped after its review: with every step done, retry points to resume and changes nothing; a step redone
    // brings its review back. Steps of different members are never all given to one by edit.
    queuedRun('smoke-delivery', 8, { status: 'failed', ended: at(4), steps: [{ agent: 'generalist', part: 'One.', status: 'done' }], review: { agent: 'manager', part: 'Review.', status: 'done' } });
    expect(/Error/.test(refusedCli(['retry', 'smoke-delivery'], manager)) && readJson(path.join(data, 'runs', 'smoke-delivery.json')).status === 'failed', 'a run with every step done was retried with no step chosen');
    cli(['retry', 'smoke-delivery', '--step', '1'], manager);
    const redone = readJson(path.join(data, 'runs', 'smoke-delivery.json'));
    expect(redone.status === 'queued' && redone.steps[0].status === 'pending' && redone.review?.status === 'pending', `a step redone after the review did not bring the review back: ${JSON.stringify(redone)}`);
    queuedRun('smoke-q3', 15, { steps: [{ agent: 'generalist', part: 'One.', status: 'pending' }, { agent: 'designer', part: 'Two.', status: 'pending' }] });
    expect(/Error/.test(refusedCli(['edit', 'smoke-q3', '--agent', 'generalist'], manager)) && readJson(path.join(data, 'runs', 'smoke-q3.json')).steps[1].agent === 'designer', 'the steps of different members were all given to one');
    expect(/Error/.test(refusedCli(['guide', 'smoke-q1', 'Look at the footer'], manager)) && !readJson(path.join(data, 'runs', 'smoke-q1.json')).talk, 'guidance went to a run with no agent at work');
    const firstGap = refusedCli(['frobnicate', 'x'], manager);
    const secondGap = refusedCli(['frobnicate', 'y'], manager);
    expect(/tool gap #\d+ \(1x\)/.test(firstGap) && /tool gap #\d+ \(2x\)/.test(secondGap) && /frobnicate/.test(cli(['gap', 'list'])), `a command the manager lacked was not recorded as a tool gap: ${firstGap} / ${secondGap}`);
    expect(!/tool gap/.test(refusedCli(['frobnicate'], { CHIEFMATE_MANAGER: '' })), "the owner's unknown command was recorded as the manager's gap");
    for (const id of ['smoke-q1', 'smoke-q2', 'smoke-q3', 'smoke-failed', 'smoke-delivery']) rmSync(path.join(data, 'runs', `${id}.json`), { force: true });

    // The CLI sends the destination options to the running API. The queue is held while the approval is tested, and
    // the run it queues (in a real project) is canceled: a later part of this test wakes the queue up.
    const charge = await import('../src/charge.mjs');
    const { readRun, readState, saveRun, saveState } = await import('../src/store.mjs');
    const target = state.projects.find(p => state.charge?.[p.id])?.id;
    if (target) {
      const previous = readState();
      let queuedRun = null;
      try {
        const held = await post('/api/power', { action: 'standby' });
        if (!held.ok) throw new Error('Could not hold the smoke queue');
        const answer = args => cli(['request', ...args], { CHIEFMATE_RUN: '' });
        const source = { manager_updates: false, projects: { 'smoke-source': { name: 'Smoke source' } } };
        const request = plan => charge.addRequest({ project: 'smoke-source', asked: plan, plan }, source);
        const approve = request('Approve in another project');
        answer([String(approve.id), 'approve', '--project', target, '--title', 'Smoke approval', '--summary', 'Made up.']);
        const saved = charge.readRequests().find(r => r.id === approve.id);
        queuedRun = saved?.run ?? null;
        expect(saved?.project === 'smoke-source' && saved.status === 'approved' && readRun(saved.run)?.project === target,
          'request approve --project did not queue in the destination project');
        const forward = request('Forward to the project');
        const progress = request('Already queued');
        const forwarded = answer([String(forward.id), 'forward', '--project', target, '--note', 'Belongs to this project.']);
        const linked = answer([String(progress.id), 'in-progress', '--run', saved.run, '--note', 'Covered by the queued run.']);
        expect(forwarded.includes(`forwarded → project ${target}`) && linked.includes(`in-progress → run ${saved.run}`), 'the CLI did not send or show the request destinations');
      } finally {
        const left = queuedRun && readRun(queuedRun);
        if (left) saveRun({ ...left, status: 'canceled', ended: new Date().toISOString() });
        saveState(previous);
      }
    }
  }
} catch (error) {
  failures.push(`Local server checks: ${error.stack ?? error.message}${error.cause?.code ? ' (' + error.cause.code + ')' : ''}`);
} finally {
  child.kill();
  await closed;
}

// Run two steps with a stand-in for Claude that changes the settings and reports 11% usage after the first step.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-limits-'));
  const env = { CHIEFMATE_DATA: process.env.CHIEFMATE_DATA, CHIEFMATE_SMOKE: process.env.CHIEFMATE_SMOKE, CHIEFMATE_CLAUDE: process.env.CHIEFMATE_CLAUDE };
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const repo = path.join(fixture, 'repo');
    mkdirSync(repo);
    const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    git('-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'Start');
    const fake = path.join(fixture, 'fake-claude.mjs');
    Object.assign(process.env, { CHIEFMATE_DATA: path.join(fixture, 'records'), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake });
    const load = name => import(pathToFileURL(path.join(fixture, 'src', `${name}.mjs`)).href);
    const { CONFIG_FILE, loadConfig, saveConfig } = await load('config');
    const { execute, live } = await load('runs');
    const { recordUsage, readRun, saveRun } = await load('store');
    const { doNow, nudgeQueue, passMark, queued, queueManagerLines, resume, startQueue } = await load('queue');
    // This process runs the copy's queue when nudged (only the process that starts the queue runs it), with no timer.
    startQueue({ timer: false });
    const resetsAt = Math.floor(Date.now() / 1000) + 3600;
    const usage = utilization => ({ unifiedWindows: {
      five_hour: { utilization, resetsAt }, seven_day: { utilization: 0.20, resetsAt: resetsAt + 86400 },
    } });
    writeFileSync(fake, [
      "import { readFileSync, writeFileSync } from 'node:fs';",
      `const file = ${JSON.stringify(CONFIG_FILE)};`,
      READ_PROMPT + "() => {",
      "  const config = JSON.parse(readFileSync(file, 'utf8'));",
      "  config.limits.pause_at_5h_window = config.nextLimit;",
      "  writeFileSync(file, JSON.stringify(config));",
      `  console.log(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: ${JSON.stringify(usage(0.11))} }));`,
      "  console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'Done', num_turns: 1 }));",
      "});",
    ].join('\n'));

    const settings = (limit, nextLimit, week = 0.9) => saveConfig({
      quick_model: false, max_parallel: 1, nextLimit, projects: { demo: { repository: repo, main_branch: 'main' } },
      limits: { pause_at_5h_window: limit, pause_at_plan_week: week },
    });
    const makeRun = id => ({
      id, kind: 'task', project: 'demo', title: id, created: new Date().toISOString(), status: 'queued',
      branch: id, steps: Array.from({ length: 2 }, () => ({ agent: 'generalist', status: 'pending', instruction: 'Smoke test.' })),
    });
    settings(0.05, 0.70);
    recordUsage(usage(0.03));
    const raised = makeRun('raised');
    await execute(raised);
    expect(raised.status === 'done' && raised.steps.every(step => step.status === 'done'), `a run ignored the raised limit: ${raised.note ?? raised.result}`);

    settings(0.70, 0.05);
    recordUsage(usage(0.03));
    const lowered = makeRun('lowered');
    await execute(lowered);
    const reset = new Date(resetsAt * 1000).toISOString();
    expect(lowered.status === 'waiting' && lowered.notBefore === reset && lowered.steps.map(step => step.status).join() === 'done,pending',
      `a run crossed the lowered limit: ${lowered.note ?? lowered.result}`);

    // Keep the worker slot busy so the test can inspect the persisted return to the queue.
    live.set('busy', { project: 'other' });
    saveRun({ ...makeRun('legacy'), status: 'waiting', notBefore: reset, note: 'a janela de 5 horas da sua conta está em 11%' });
    saveRun({ ...makeRun('exhausted'), status: 'waiting', notBefore: reset, note: 'Your account reached its limit in the middle of a step' });
    saveRun({ ...makeRun('scheduled'), notBefore: reset });
    settings(0.11, 0.70);
    nudgeQueue();
    expect(readRun(lowered.id).status === 'waiting', 'usage equal to the raised limit released a waiting run');
    settings(0.70, 0.70, 0.10);
    nudgeQueue();
    expect(readRun(lowered.id).status === 'waiting', 'a run was released while the plan week still blocked it');
    settings(0.70, 0.70);
    nudgeQueue();
    const requeued = readRun(lowered.id);
    expect(requeued.status === 'queued' && requeued.notBefore === null && requeued.steps.map(step => step.status).join() === 'done,pending',
      'raising the limit did not queue a waiting run before the reset');
    expect(readRun('legacy').status === 'queued', 'an older run waiting for a configured limit was not queued');
    expect(readRun('exhausted').notBefore === reset && readRun('scheduled').notBefore === reset,
      'raising a configured limit cleared an account reset or a scheduled start');
    live.delete('busy');
    await execute(requeued);
    expect(requeued.status === 'done' && requeued.steps.every(step => step.status === 'done'), 'the requeued run did not finish its remaining step');

    // A pass past the limits (resume --ignore-limits) is good for that resumption only: the run starts over the limits
    // and the step it resumes runs, then the next step checks them again. A pass not used yet stays on the record (a
    // restart keeps it), one used before a restart is over, and a run saved with the old flag gets one pass at most.
    settings(0.05, 0.05);
    recordUsage(usage(0.11));
    live.set('busy', { project: 'other' });
    // Canceled, resumed and paused: its notice tells the present state, not how the canceled attempt ended.
    const { aboutRun, outcomeLater, retryRun } = await load('runs');
    const ended = { status: 'canceled', ended: '2026-01-01T10:00:00.000Z', result: 'canceled by Ana', outcome: { done: ['Half of it'], change: 'Nothing yet', needs: 'decide whether to start it again', lang: 'en' }, prOutcome: { title: 'Old' } };
    const forgot = run => run.status === 'queued' && !run.result && !run.outcome && !run.prOutcome;
    saveRun({ ...makeRun('stale'), ...ended });
    expect(aboutRun(readRun('stale')).includes('start it again'), 'the notice of a run that ended lost its final summary');
    expect(!aboutRun({ ...readRun('stale'), status: 'waiting' }).includes('start it again'), 'a paused run resumed before told the final summary of its canceled attempt');
    resume('stale');
    expect(forgot(readRun('stale')), 'a resumed run kept how its canceled attempt ended');
    saveRun({ ...makeRun('stale-retry'), ...ended });
    retryRun('stale-retry');
    expect(forgot(readRun('stale-retry')), 'a run with a step redone kept how its canceled attempt ended');
    // One that ended comes back as new, behind the runs queued meanwhile, whatever place it had; one paused keeps it.
    const place = { created: '2026-01-01T09:00:00.000Z', rank: 0, movedBy: 'owner', movedAt: '2026-01-01T09:30:00.000Z', resumeFirst: true };
    const since = { ...makeRun('since'), created: '2026-01-02T09:00:00.000Z' };
    for (const [status, back] of [['failed', resume], ['canceled', resume], ['failed', retryRun], ['canceled', retryRun]]) {
      saveRun({ ...makeRun('stale'), ...ended, ...place, status });
      back('stale');
      const run = readRun('stale');
      expect(run.status === 'queued' && !['rank', 'movedBy', 'movedAt', 'resumeFirst'].some(key => key in run), `a ${status} run back in the queue kept its old place: ${JSON.stringify(run)}`);
      expect(queued([run, since]).map(r => r.id).join() === 'since,stale', `a ${status} run back in the queue went before one queued meanwhile`);
    }
    for (const back of [resume, retryRun]) {
      saveRun({ ...makeRun('stale'), ...place, status: 'paused' });
      back('stale');
      const run = readRun('stale');
      expect(run.status === 'queued' && Object.keys(place).every(key => run[key] === place[key]) && !run.requeued, 'a paused run back in the queue lost its place');
    }
    // Its summary is written once per end, and one still being written as the run goes back to work is dropped.
    const step = { agent: 'generalist', status: 'done', outcome: ended.outcome };
    saveRun({ ...makeRun('stale-late'), ...ended, outcome: null, steps: [step] });
    const late = outcomeLater('stale-late');
    saveRun({ ...readRun('stale-late'), status: 'queued', ended: null });
    await late;
    expect(late && !readRun('stale-late').outcome, 'the summary of an attempt already over was kept in the run resumed meanwhile');
    saveRun({ ...readRun('stale-late'), status: 'canceled', ended: '2026-01-02T10:00:00.000Z' });
    await outcomeLater('stale-late');
    expect(readRun('stale-late').outcome?.done?.[0] === 'Half of it' && outcomeLater('stale-late') === null, 'a run canceled again got no final summary');
    for (const id of ['stale', 'stale-retry', 'stale-late']) saveRun({ ...readRun(id), status: 'canceled', ended: ended.ended });
    saveRun({ ...makeRun('passed'), status: 'paused', note: 'paused' });
    resume('passed', true, 'manager');
    const kept = readRun('passed');
    expect(kept.status === 'queued' && passMark(kept)?.by === 'manager' && passMark(kept).step === null && !!passMark(kept).at, 'a pass past the limits was not kept, with who gave it and when');
    expect(queueManagerLines(loadConfig(), [kept]).join(' ').includes('resumed past the limits by you'), "the manager's queue lines don't show the pass past the limits");
    live.delete('busy');
    await execute(kept);
    expect(kept.status === 'waiting' && kept.steps.map(step => step.status).join() === 'done,pending' && !passMark(kept) && !passMark(readRun('passed')),
      `a pass past the limits went on past the step it resumed: ${kept.status}, ${kept.steps.map(step => step.status)}`);
    saveRun({ ...makeRun('used-pass'), limitPass: { by: 'owner', at: new Date().toISOString(), step: 1 } });
    const used = readRun('used-pass');
    await execute(used);
    expect(used.status === 'waiting' && used.steps.every(step => step.status === 'pending') && !used.limitPass, 'a pass used before a restart let the run start over the limits');
    saveRun({ ...makeRun('old-flag'), ignoreLimits: true });
    const old = readRun('old-flag');
    await execute(old);
    expect(old.status === 'waiting' && old.steps.map(step => step.status).join() === 'done,pending' && !old.ignoreLimits && !old.limitPass, 'a run saved with the old flag went past more than one step');
    live.set('busy', { project: 'other' });
    resume('old-flag');
    live.delete('busy');
    const again = readRun('old-flag');
    await execute(again);
    expect(again.status === 'waiting' && again.steps.map(step => step.status).join() === 'done,pending', 'a run saved with the old flag got a second pass');
    settings(0.70, 0.70);
    recordUsage(usage(0.03));

    // With a free worker, "Do now" must register its hold before the queue can take another run.
    // The other run's project is unconfigured, so a regression cannot start an agent.
    const other = { ...makeRun('do-now-other'), project: 'unconfigured' };
    const chosen = { ...makeRun('do-now-chosen'), notBefore: reset };
    saveRun(other);
    saveRun(chosen);
    doNow(chosen.id, 'all');
    await new Promise(resolve => setImmediate(resolve));
    expect(readRun(other.id).status === 'queued', 'another run started before "Do now" applied its hold');
  } catch (error) {
    failures.push(`run limits: ${error.message}`);
  } finally {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

// An agent of the settings (src/agents.mjs) at work, in a copy with a stand-in for Claude: its task is queued by its
// key, its memory is taken out of its report and kept for that project only, and its step goes to its record.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-agents-'));
  const env = { CHIEFMATE_DATA: process.env.CHIEFMATE_DATA, CHIEFMATE_SMOKE: process.env.CHIEFMATE_SMOKE, CHIEFMATE_CLAUDE: process.env.CHIEFMATE_CLAUDE };
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const repo = path.join(fixture, 'repo');
    mkdirSync(repo);
    const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    git('-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'Start');
    const fake = path.join(fixture, 'fake-claude.mjs');
    const records = path.join(fixture, 'records');
    Object.assign(process.env, { CHIEFMATE_DATA: records, CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake });
    const load = name => import(pathToFileURL(path.join(fixture, 'src', `${name}.mjs`)).href);
    const { saveConfig } = await load('config');
    const { createRun, execute } = await load('runs');
    const { recordUsage } = await load('store');
    const { agentMemoryFile, agentsView } = await load('agents');
    // The stand-in answers with a report and, at its end, the memory block a crew member returns.
    writeFileSync(fake, [
      READ_PROMPT + "() => {",
      `  console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'Done: nothing to change.\\n\\n~~~agent-memory\\n- keep the changes small in this project\\n~~~', num_turns: 1 }));`,
      "});",
    ].join('\n'));
    saveConfig({
      quick_model: false, max_parallel: 1, limits: { pause_at_5h_window: 0.99, pause_at_plan_week: 0.99 },
      projects: { demo: { name: 'Demo', repository: repo, main_branch: 'main' }, other: { name: 'Other', repository: repo, main_branch: 'main', crew: { generalist: { name: 'Other dev' } } } },
      agents: { ana: { name: 'Ana', base: 'generalist', projects: ['demo', 'other'], specialty: 'Small fixes', rank: 'junior', status: 'active' } },
    });
    recordUsage({ unifiedWindows: { five_hour: { utilization: 0.01, resetsAt: Math.floor(Date.now() / 1000) + 3600 }, seven_day: { utilization: 0.01, resetsAt: Math.floor(Date.now() / 1000) + 90000 } } });
    const first = createRun({ kind: 'task', projectId: 'demo', agent: 'ana', instruction: 'Smoke test.' });
    await execute(first);
    const step = first.steps[0];
    const kept = existsSync(agentMemoryFile('ana', 'demo')) ? readFileSync(agentMemoryFile('ana', 'demo'), 'utf8') : '';
    expect(first.status === 'done' && step.status === 'done' && /keep the changes small/.test(kept) && !step.report.includes('agent-memory') && step.agentMemory?.chars > 0,
      `the agent's memory was not taken out of its report and kept: ${first.status} ${first.result ?? ''} ${JSON.stringify(step.report)} ${kept}`);
    const firstPrompt = readFileSync(path.join(records, 'runs', first.id, '01-ana.context.md'), 'utf8');
    expect(firstPrompt.includes("## Your memory (Ana's own") && firstPrompt.includes("### Your pitfalls in ") && firstPrompt.includes('~~~agent-memory') && firstPrompt.includes('In this crew you are Ana'),
      "an agent's step did not get its memory and who it is");
    // The same agent in another project starts with that project's memory only; back in the first one, it reads its own.
    const other = createRun({ kind: 'task', projectId: 'other', agent: 'ana', instruction: 'Smoke test.' });
    await execute(other);
    const otherPrompt = readFileSync(path.join(records, 'runs', other.id, '01-ana.context.md'), 'utf8');
    const again = createRun({ kind: 'task', projectId: 'demo', agent: 'ana@demo', instruction: 'Smoke test.' });
    await execute(again);
    const againPrompt = readFileSync(path.join(records, 'runs', again.id, '01-ana.context.md'), 'utf8');
    expect(!otherPrompt.includes('keep the changes small') && againPrompt.includes('- keep the changes small in this project'),
      "an agent's memory went to another project, or did not come back in its own");
    // A project's own member is an agent of its own, with its own memory, queued by its key.
    const member = createRun({ kind: 'task', projectId: 'other', agent: 'generalist@other', instruction: 'Smoke test.' });
    await execute(member);
    expect(member.steps[0].agent === 'generalist' && existsSync(agentMemoryFile('generalist@other', 'other')) && !existsSync(agentMemoryFile('generalist', 'other')),
      "a project's own member was not queued by its key, or its memory is not its own");
    // Every crew step is recorded once, with the agent behind it: the agent's record counts it.
    const register = readFileSync(path.join(records, 'manager', 'tools-quality.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    const view = agentsView({ questions: [] });
    const ana = view.list.find(a => a.key === 'ana');
    expect(register.length === 4 && register.every(r => r.v === 2 && r.tool === 'claude') && register.filter(r => r.who === 'ana').length === 3 && ana?.record.all.count === 3 && ana.record.byProject.other?.count === 1,
      `the steps were not recorded for each agent's record: ${JSON.stringify(register.map(r => [r.who, r.v]))} ${JSON.stringify(ana?.record.all)}`);
    expect(first.steps[0].recorded === true, 'a recorded step is not marked: a retry would record it twice');
    // The command line reads the agents with no Chiefmate running.
    const listed = execFileSync(process.execPath, [path.join(fixture, 'src', 'cli.mjs'), 'agents', 'show', 'ana'], { env: process.env, stdio: 'pipe', windowsHide: true, encoding: 'utf8' });
    expect(/^ana +Ana · based on generalist · active · demo, other/m.test(listed) && /record: 3 task\(s\)/.test(listed) && /memory in demo: 1 line\(s\)/.test(listed) && !/junior|rank/.test(listed),
      `"agents show" does not show the agent's record and memory: ${listed}`);
    // A model and an effort chosen for one task (--model, --effort): the edit of the run and a retry of its step change
    // them, its crew step runs with them, and its record and the agent's say what it ran with.
    const { editRun, retryRun } = await load('runs');
    const { readRun: readSaved } = await load('store');
    const levelled = createRun({ kind: 'task', projectId: 'demo', agent: 'ana', instruction: 'Smoke test.', model: 'sonnet', effort: 'medium' });
    editRun(levelled.id, { effort: 'low' });
    retryRun(levelled.id, { step: 1, model: 'haiku' });
    let unknown = '';
    try {
      createRun({ kind: 'task', projectId: 'demo', agent: 'ana', instruction: 'Smoke test.', effort: 'huge' });
    } catch (error) {
      unknown = error.message;
    }
    const ranWith = readSaved(levelled.id);
    await execute(ranWith);
    const levelStep = ranWith.steps[0];
    const levelRecord = readFileSync(path.join(records, 'manager', 'tools-quality.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)).find(r => r.run === levelled.id);
    expect(levelStep.model === 'haiku' && levelStep.effort === 'low' && levelStep.levels === 'task' && /Unknown effort "huge"/.test(unknown),
      `a task's model and effort were not the ones chosen for it: ${levelStep.model} ${levelStep.effort} ${levelStep.levels} ${unknown}`);
    expect(levelRecord?.model === 'haiku' && levelRecord.effort === 'low' && levelRecord.levels === 'task', `the step's record does not say its model and effort: ${JSON.stringify(levelRecord)}`);
    const shown = execFileSync(process.execPath, [path.join(fixture, 'src', 'cli.mjs'), 'agents', 'show', 'ana'], { env: process.env, stdio: 'pipe', windowsHide: true, encoding: 'utf8' });
    expect(/on haiku · low: 1 task\(s\), 100% approved with no correction/.test(shown), `"agents show" does not split the record by model and effort: ${shown}`);
    // A mission's step with a model and an effort of its own ("model", "effort"): its run keeps them, the step runs with
    // them and its log says they were chosen for the task.
    saveConfig({
      quick_model: false, max_parallel: 1, limits: { pause_at_5h_window: 0.99, pause_at_plan_week: 0.99 },
      projects: { demo: { name: 'Demo', repository: repo, main_branch: 'main' } },
      missions: { tidy: { name: 'Tidy', project: 'demo', description: 'A routine.', steps: [{ agent: 'generalist', part: 'Smoke test.', model: 'sonnet', effort: 'medium' }], schedule: { days: [], time: '09:00' } } },
    });
    const { liveOf } = await load('runs');
    const tidy = createRun({ kind: 'mission', missionId: 'tidy', origin: 'schedule' });
    const said = new Set();
    const watching = setInterval(() => {
      for (const action of liveOf(tidy.id)?.actions ?? []) said.add(action.text);
    }, 5);
    try {
      await execute(tidy);
    } finally {
      clearInterval(watching);
    }
    const tidyStep = tidy.steps[0];
    expect(tidyStep.status === 'done' && tidyStep.model === 'sonnet' && tidyStep.effort === 'medium' && tidyStep.levels === 'task',
      `a mission's step did not run with its own model and effort: ${tidyStep.status} ${tidyStep.model} ${tidyStep.effort} ${tidyStep.levels}`);
    expect(said.has('Model and effort chosen for this task: sonnet, medium'), `the step's log does not say the model and effort chosen: ${[...said].join(' | ')}`);
    // The manager's situation with a project that has a team lead: its line, with the project's next queued run.
    saveConfig({
      quick_model: false, max_parallel: 1, limits: { pause_at_5h_window: 0.99, pause_at_plan_week: 0.99 },
      projects: { demo: { name: 'Demo', repository: repo, main_branch: 'main', lead: { name: 'Demo lead' } } },
    });
    const waiting = createRun({ kind: 'task', projectId: 'demo', agent: 'generalist', instruction: 'Smoke test.', title: 'Demo: waiting' });
    const { situation } = await load('manager');
    const seen = situation();
    expect(seen.includes('Team lead of project demo: Demo lead') && seen.includes(`next in the queue: "Demo: waiting" [${waiting.id}]`),
      `the manager's situation has no line for a project's team lead: ${seen.split('\n').find(l => l.includes('Team lead')) ?? 'none'}`);
    // A mission's runs get its own approval level when none is given (the schedule, the app); the mission command's
    // --level comes first; its line in the manager's situation shows it, and a level not valid is refused.
    const mission = (name, level) => ({ name, project: 'demo', steps: [{ agent: 'generalist', part: 'Smoke test.' }], schedule: { days: [], time: '09:00' }, ...(level === undefined ? {} : { level }) });
    saveConfig({
      quick_model: false, max_parallel: 1, limits: { pause_at_5h_window: 0.99, pause_at_plan_week: 0.99 },
      projects: { demo: { name: 'Demo', repository: repo, main_branch: 'main' } },
      missions: {
        weekly: mission('Weekly', 1), open: mission('Open'), wrong: mission('Wrong', 5),
        // with days: an active one shows its next time; a suspended one keeps its schedule, which skips it
        daily: { ...mission('Daily', 1), schedule: { days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], time: '09:00' } },
        paused: { ...mission('Paused', 1), schedule: { days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], time: '09:00' }, suspended: { at: new Date().toISOString(), by: 'owner', reason: null, cause: 'mission' } },
      },
    });
    const scheduled = createRun({ kind: 'mission', missionId: 'weekly', origin: 'schedule' });
    const given = createRun({ kind: 'mission', missionId: 'weekly', origin: 'manager', level: '2' });
    const open = createRun({ kind: 'mission', missionId: 'open' });
    let refused = '';
    try {
      createRun({ kind: 'mission', missionId: 'wrong' });
    } catch (error) {
      refused = error.message;
    }
    expect(scheduled.level === 1 && given.level === 2 && open.level === null && /Unknown level "5"/.test(refused),
      `a mission's run did not get the mission's level, or --level did not come first: ${scheduled.level} ${given.level} ${open.level} ${refused}`);
    const missions = situation().split('\n').filter(l => l.startsWith('Mission '));
    expect(missions.some(l => l.startsWith('Mission weekly ("Weekly", project demo, level 1)')) && missions.some(l => l.includes('Mission open ("Open", project demo, no level set'))
      && missions.some(l => l.includes('level "5" not valid')), `the manager's situation does not show each mission's level: ${missions.join(' | ')}`);
    expect(missions.some(l => l.startsWith('Mission daily (') && l.includes(', next on ')) && missions.some(l => l.startsWith('Mission paused (') && l.includes(', suspended: the schedule skips it') && !l.includes('next on')),
      `the manager's situation gives a suspended mission a next time: ${missions.filter(l => /^Mission (daily|paused) /.test(l)).join(' | ')}`);
  } catch (error) {
    failures.push(`agents at work: ${error.message}`);
  } finally {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

// A run paused in the middle of a step, with a second run of the same project in the queue, in this process with a
// stand-in for Claude: the second one waits, the first one's uncommitted work comes back, on the current main.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-paused-'));
  const identity = { GIT_AUTHOR_NAME: 'Smoke', GIT_AUTHOR_EMAIL: 'smoke@example.com', GIT_COMMITTER_NAME: 'Smoke', GIT_COMMITTER_EMAIL: 'smoke@example.com' };
  const env = Object.fromEntries(['CHIEFMATE_DATA', 'CHIEFMATE_SMOKE', 'CHIEFMATE_CLAUDE', ...Object.keys(identity)].map(name => [name, process.env[name]]));
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const repo = path.join(fixture, 'repo');
    mkdirSync(repo);
    const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, windowsHide: true, stdio: 'pipe', encoding: 'utf8' }).trim();
    git(repo, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(repo, 'app.md'), 'App\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'Start');
    // The stand-in: the first time, it leaves a new file and a changed one, starts an action and "works" on; resumed,
    // it keeps the turn it got and ends; for any other run, it ends at once.
    const fake = path.join(fixture, 'fake-claude.mjs');
    const once = path.join(fixture, 'pause-once');
    const turn = path.join(fixture, 'resumed-turn.txt');
    const prompts = path.join(fixture, 'last-prompt.txt');
    writeFileSync(once, '');
    writeFileSync(fake, [
      "import { existsSync, rmSync, writeFileSync } from 'node:fs';",
      `const once = ${JSON.stringify(once)};`,
      "const args = process.argv.slice(2);",
      READ_PROMPT + "() => {",
      `  writeFileSync(${JSON.stringify(prompts)}, prompt);`,
      "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
      "  const id = args[args.indexOf(args.includes('--resume') ? '--resume' : '--session-id') + 1];",
      "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
      `  if (args.includes('--resume')) writeFileSync(${JSON.stringify(turn)}, prompt);`,
      "  if (!existsSync(once)) return say({ type: 'result', subtype: 'success', result: 'Done', session_id: id, num_turns: 1 });",
      "  rmSync(once);",
      "  writeFileSync('new.md', 'New\\n'); writeFileSync('app.md', 'App by A\\n');",
      "  say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }] } });",
      "  setTimeout(() => say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } }), 500);",
      "  setTimeout(() => say({ type: 'result', subtype: 'success', result: 'too late', session_id: id }), 30000);",
      "});",
    ].join('\n'));
    Object.assign(process.env, identity, { CHIEFMATE_DATA: path.join(fixture, 'records'), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake });
    const load = name => import(pathToFileURL(path.join(fixture, 'src', `${name}.mjs`)).href);
    const { saveConfig } = await load('config');
    const { execute, live, pauseLive } = await load('runs');
    const { onRunSaved, readRun, saveRun } = await load('store');
    const { cancel, copyHolders, nudgeQueue, pickNext, queued, queueManagerLines, resume, startQueue } = await load('queue');
    // Local delivery with no clone of the owner's: the work stays in the working copy, nothing is pushed.
    saveConfig({
      quick_model: false, max_parallel: 3, limits: { pause_at_5h_window: 1, pause_at_plan_week: 1 },
      projects: { demo: { repository: repo, main_branch: 'main', deliver: 'local', no_trace: false } },
    });
    const makeRun = (id, created) => ({
      id, kind: 'task', project: 'demo', title: id, created, status: 'queued',
      branch: `chiefmate/${id}`, steps: [{ agent: 'generalist', status: 'pending', instruction: 'Smoke test.' }],
    });
    const first = makeRun('paused-a', '2026-11-26T12:00:00.000Z');
    const second = makeRun('paused-b', '2026-11-26T12:01:00.000Z');
    saveRun(second);
    // A is paused for the owner's session in the middle of its step, once the stand-in has left its changes.
    const going = execute(first);
    const copy = path.join(fixture, 'workspaces', 'demo');
    for (let n = 0; n < 200 && !(live.get(first.id)?.process && existsSync(path.join(copy, 'new.md'))); n++) await new Promise(r => setTimeout(r, 50));
    expect(pauseLive(first.id, 'owner', { holdWhile: () => true }), 'the run going on could not be paused');
    // It leaves `live` (what the update, the power modes and the queue wait for) only once its work is put aside and
    // its record saved.
    let leftLive = null;
    const watchLive = setInterval(() => (leftLive ??= live.has(first.id) ? null : readRun(first.id)), 1);
    await going;
    clearInterval(watchLive);
    expect(!leftLive || (leftLive.status === 'paused' && leftLive.shelf), `the paused run left "live" before its work was put aside: ${leftLive?.status}`);
    const paused = readRun(first.id);
    expect(paused.status === 'paused' && paused.shelf?.commit && paused.steps[0].paused,
      `the paused run did not keep its step and its uncommitted work: ${JSON.stringify({ status: paused.status, shelf: paused.shelf, note: paused.note })}`);
    expect(git(copy, 'status', '--porcelain') === '' && git(copy, 'stash', 'list').includes(`chiefmate: paused run ${first.id}`),
      "the paused run's uncommitted work was not put aside in a stash named after it");
    // B waits: the queue doesn't pick it, and execute refuses to prepare the copy under A.
    expect(pickNext(queued(), [], 3, Date.now(), copyHolders()).every(r => r.id !== second.id), 'the queue picked another run of the project while one was paused in the middle of its work');
    const before = git(copy, 'rev-parse', 'HEAD');
    await execute(readRun(second.id));
    expect(readRun(second.id).status === 'queued' && git(copy, 'rev-parse', 'HEAD') === before && git(copy, 'branch', '--show-current') === first.branch,
      'another run of the project prepared the working copy of a paused run');
    // Pull requests merged meanwhile; the owner's session ends and A resumes.
    for (let n = 1; n <= 3; n++) {
      writeFileSync(path.join(repo, `pr${n}.md`), `PR ${n}\n`);
      git(repo, 'add', '-A');
      git(repo, 'commit', '-q', '-m', `PR ${n}`);
    }
    const main = git(repo, 'rev-parse', 'main');
    await execute(Object.assign(readRun(first.id), { status: 'queued' }));
    const done = readRun(first.id);
    const lf = file => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    expect(done.status === 'done' && !done.shelf && done.baseCommit === main, `the resumed run did not finish from the current main: ${done.status} ${done.result ?? ''}`);
    expect(git(copy, 'rev-parse', `${first.branch}~1`) === main && lf(path.join(copy, 'new.md')) === 'New\n' && lf(path.join(copy, 'app.md')) === 'App by A\n' && existsSync(path.join(copy, 'pr3.md')),
      "the resumed run's work did not come back on top of the current main");
    expect(git(copy, 'stash', 'list') === '', 'the stash of a run resumed was left behind');
    expect(existsSync(turn) && readFileSync(turn, 'utf8').includes('moved it to the current main'), 'the resumed step was not told its branch moved to the current main');
    expect(copyHolders().size === 0, 'a finished run still keeps the working copy');
    await execute(readRun(second.id));
    expect(readRun(second.id).status === 'done', `the second run did not go on after the first: ${readRun(second.id).result ?? readRun(second.id).note}`);
    // C is paused with work put aside: D waits for it, said to the manager. Canceled, its stash goes and D is free; C
    // resumed later is told its work is gone.
    const third = makeRun('paused-c', '2026-11-26T12:02:00.000Z');
    const fourth = makeRun('paused-d', '2026-11-26T12:03:00.000Z');
    saveRun(fourth);
    writeFileSync(once, '');
    rmSync(turn, { force: true });
    const goingC = execute(third);
    for (let n = 0; n < 200 && !(live.get(third.id)?.process && existsSync(path.join(copy, 'new.md'))); n++) await new Promise(r => setTimeout(r, 50));
    expect(pauseLive(third.id, 'owner', { holdWhile: () => true }), 'the third run could not be paused');
    await goingC;
    expect(readRun(third.id).shelf?.commit, "the third run's work was not put aside");
    const waits = () => queueManagerLines().join('\n');
    expect(waits().includes('WAITS for the paused run "paused-c" [paused-c]'), `the manager isn't told which paused run a run waits for: ${waits()}`);
    expect(cancel(third.id) === 'canceled', 'the paused run was not canceled');
    for (let n = 0; n < 100 && (git(copy, 'stash', 'list') || git(copy, 'for-each-ref', 'refs/chiefmate/shelf')); n++) await new Promise(r => setTimeout(r, 50));
    expect(git(copy, 'stash', 'list') === '' && git(copy, 'for-each-ref', 'refs/chiefmate/shelf') === '' && !readRun(third.id).shelf, "a canceled run's work put aside was left behind");
    expect(copyHolders().size === 0 && !waits().includes('WAITS for the paused run'), 'a run still waits for a paused run that was canceled');
    resume(third.id);
    await execute(readRun(third.id));
    expect(existsSync(turn) && readFileSync(turn, 'utf8').includes('was deleted with the cancellation'), 'the step resumed after the cancellation was not told its uncommitted work is gone');
    // Main moves while a run's first step works: its second one starts with it, the run's own commits kept, and hears it.
    const fifth = makeRun('stepped-e', '2026-11-26T12:04:00.000Z');
    fifth.steps.push({ ...fifth.steps[0] });
    let moved = null;
    onRunSaved(run => {
      if (moved || run.id !== fifth.id || run.steps[0].status !== 'done') return;
      git(copy, 'commit', '-q', '--allow-empty', '-m', 'Work of the first step');
      writeFileSync(path.join(repo, 'pr9.md'), 'PR 9\n');
      git(repo, 'add', '-A');
      git(repo, 'commit', '-q', '-m', 'PR 9');
      moved = git(repo, 'rev-parse', 'main');
    });
    rmSync(turn, { force: true });
    await execute(fifth);
    const stepped = readRun(fifth.id);
    expect(moved && stepped.status === 'done' && stepped.baseCommit === moved && existsSync(path.join(copy, 'pr9.md')) && git(copy, 'log', '-1', '--format=%s') === `Merge main into ${fifth.branch}`
      && git(copy, 'log', '--format=%s').includes('Work of the first step'), `a step did not start on the main branch as it is now: ${stepped.status} ${stepped.result ?? ''} ${git(copy, 'log', '-3', '--format=%s')}`);
    expect(readFileSync(prompts, 'utf8').includes('merged with no conflict'), 'the step was not told main was merged into its branch');
    // A run that depends on another: the queue starts it only once that one's work is merged (its project is not
    // configured, so it fails as soon as it starts).
    cancel(fourth.id);
    const awaited = { ...makeRun('after-a', '2026-11-26T12:05:00.000Z'), status: 'done', ended: '2026-11-26T12:06:00.000Z', pullRequest: 'https://example.com/pull/1' };
    saveRun(awaited);
    saveRun({ ...makeRun('after-b', '2026-11-26T12:07:00.000Z'), project: 'unconfigured', after: [awaited.id] });
    startQueue({ timer: false });
    nudgeQueue();
    await new Promise(r => setTimeout(r, 300));
    expect(readRun('after-b').status === 'queued' && !live.has('after-b'), 'a run started before the work it depends on was merged');
    saveRun({ ...awaited, merged: { at: awaited.ended, by: 'owner', how: 'pr' } });
    nudgeQueue();
    for (let n = 0; n < 100 && readRun('after-b').status === 'queued'; n++) await new Promise(r => setTimeout(r, 50));
    expect(readRun('after-b').status !== 'queued', 'a run did not start once the work it depends on was merged');
    for (let n = 0; n < 100 && live.has('after-b'); n++) await new Promise(r => setTimeout(r, 50));
  } catch (error) {
    failures.push(`paused run's working copy: ${error.message}`);
  } finally {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

// A step that comes back to its work, in this process with a stand-in for Claude on two made-up accounts: cut by the
// account's limit in the middle of a call, it goes on in the same session on the account its project moved to, told
// what Chiefmate committed for it and the owner's answer given meanwhile; cut off with no pause (a crash), it goes on in
// the session Claude Code kept or, with that session gone, in a new one told that it is a resumption, with its commits,
// what it left uncommitted, its checks and its conversation.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-resume-'));
  const identity = { GIT_AUTHOR_NAME: 'Smoke', GIT_AUTHOR_EMAIL: 'smoke@example.com', GIT_COMMITTER_NAME: 'Smoke', GIT_COMMITTER_EMAIL: 'smoke@example.com' };
  const env = Object.fromEntries(['CHIEFMATE_DATA', 'CHIEFMATE_SMOKE', 'CHIEFMATE_CLAUDE', ...Object.keys(identity)].map(name => [name, process.env[name]]));
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const repo = path.join(fixture, 'repo');
    mkdirSync(repo);
    const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, windowsHide: true, stdio: 'pipe', encoding: 'utf8' }).trim();
    git(repo, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(repo, 'app.md'), 'App\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'Start');
    const homes = { a: path.join(fixture, 'account-a'), b: path.join(fixture, 'account-b'), moved: path.join(fixture, 'account-b-own') };
    const plan = path.join(fixture, 'plan.json');
    const calls = path.join(fixture, 'calls.jsonl');
    const hung = path.join(fixture, 'hung');
    // The stand-in keeps each new session's conversation under its account's folder, as Claude Code does, and resumes
    // only one saved there; each call does the next action of the plan: "limit" (a file left uncommitted, then the
    // account's limit), "hang" (a commit, a failed test, then it hangs until stopped) or anything else (it ends).
    const fake = path.join(fixture, 'fake-claude.mjs');
    writeFileSync(fake, [
      "import { execFileSync } from 'node:child_process';",
      "import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';",
      "import path from 'node:path';",
      `const plan = ${JSON.stringify(plan)}, calls = ${JSON.stringify(calls)}, hung = ${JSON.stringify(hung)};`,
      "const args = process.argv.slice(2);",
      "const resume = args.includes('--resume');",
      "const id = args[args.indexOf(resume ? '--resume' : '--session-id') + 1];",
      "const home = process.env.CLAUDE_CONFIG_DIR;",
      "const kept = () => { try { return readdirSync(path.join(home, 'projects')).some(d => existsSync(path.join(home, 'projects', d, id + '.jsonl'))); } catch { return false; } };",
      READ_PROMPT + "() => {",
      "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
      "  const use = (tid, name, input, error = false) => { say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: tid, name, input }] } }); say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: tid, is_error: error, content: 'x' }] } }); };",
      "  appendFileSync(calls, JSON.stringify({ id, resume, home, prompt, compact: process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW ?? null }) + '\\n');",
      "  if (resume && !kept()) { process.stderr.write('No conversation found with session ID: ' + id); process.exit(1); }",
      "  if (!resume) { mkdirSync(path.join(home, 'projects', 'demo'), { recursive: true }); writeFileSync(path.join(home, 'projects', 'demo', id + '.jsonl'), '{}\\n'); }",
      "  const steps = JSON.parse(readFileSync(plan, 'utf8')); const action = steps.shift(); writeFileSync(plan, JSON.stringify(steps));",
      "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
      "  if (action === 'limit') {",
      "    writeFileSync('draft.md', 'Draft\\n'); use('w1', 'Write', { file_path: path.resolve('draft.md') }); use('b1', 'Bash', { command: 'npm test' });",
      "    return say({ type: 'result', subtype: 'success', is_error: true, result: 'Claude AI usage limit reached|1764370800', session_id: id });",
      "  }",
      "  if (action === 'long') {",
      "    say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Halfway there.' }], usage: { input_tokens: 5, cache_read_input_tokens: 190000, cache_creation_input_tokens: 1000 } } });",
      "    return say({ type: 'result', subtype: 'success', is_error: true, result: 'Claude AI usage limit reached|1764370800', session_id: id });",
      "  }",
      "  if (action === 'hang') {",
      "    writeFileSync('a.md', 'A\\n'); execFileSync('git', ['add', 'a.md']); execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'Add a']);",
      "    use('w2', 'Write', { file_path: path.resolve('a.md') }); use('b2', 'Bash', { command: 'npm test' }, true);",
      "    say({ type: 'assistant', message: { content: [{ type: 'text', text: 'a.md is committed; b.md comes next.' }] } });",
      "    writeFileSync(hung, id); return setTimeout(() => {}, 120000);",
      "  }",
      "  if (action === 'offline') {",
      "    writeFileSync('half.md', 'Half\\n'); use('w3', 'Write', { file_path: path.resolve('half.md') });",
      "    const text = 'API Error: Cannot reach the API server (ENOTFOUND)';",
      "    say({ type: 'assistant', error: 'server_error', api_error: 'connection_failed', message: { model: '<synthetic>', content: [{ type: 'text', text }] } });",
      "    return say({ type: 'result', subtype: 'success', is_error: true, api_error: 'connection_failed', result: text, session_id: id, num_turns: 1 });",
      "  }",
      "  say({ type: 'result', subtype: 'success', result: 'Done', session_id: id, num_turns: 1 });",
      "});",
    ].join('\n'));
    Object.assign(process.env, identity, { CHIEFMATE_DATA: path.join(fixture, 'records'), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake });
    const load = name => import(pathToFileURL(path.join(fixture, 'src', `${name}.mjs`)).href);
    const { saveConfig } = await load('config');
    const { cancelLive, execute } = await load('runs');
    const { readRun, saveRun } = await load('store');
    const { finishRequest } = await load('needs');
    const { recoverCutOff } = await load('power');
    const settings = account => ({
      quick_model: false, limits: { pause_at_5h_window: 1, pause_at_plan_week: 1 },
      accounts: [{ id: 'a', config_dir: homes.a }, { id: 'b', config_dir: homes.b }],
      projects: { demo: { repository: repo, main_branch: 'main', deliver: 'local', no_trace: false, account } },
    });
    saveConfig(settings('a'));
    const makeRun = id => ({
      id, kind: 'task', project: 'demo', title: id, created: new Date().toISOString(), status: 'queued',
      branch: `chiefmate/${id}`, steps: [{ agent: 'generalist', status: 'pending', instruction: 'Smoke test.' }],
    });
    const copy = path.join(fixture, 'workspaces', 'demo');
    const madeCalls = () => readFileSync(calls, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    const call = { id: 'q1', step: 1, agent: 'generalist', options: ['Yes', 'No'], status: 'open', wait: true };
    const answer = (run, what, choice, note) => {
      const at = new Date().toISOString();
      saveRun(Object.assign(readRun(run), { requests: [{ ...call, at, what, waitEnded: { at, why: 'timeout' } }] }));
      finishRequest(run, 'q1', 'owner', choice, note);
    };

    // The account's limit in the middle of the call; the owner answers the step's call meanwhile, and moves the
    // project to the account b.
    writeFileSync(plan, JSON.stringify(['limit', 'done']));
    await execute(makeRun('resume-limit'));
    const waiting = readRun('resume-limit');
    const limited = waiting.steps[0];
    expect(waiting.status === 'waiting' && limited.status === 'pending' && limited.paused?.why === 'limit' && limited.paused.session === madeCalls()[0].id,
      `the step cut by the account's limit did not keep its session: ${JSON.stringify({ status: waiting.status, step: limited.status, paused: limited.paused ?? null })}`);
    const auto = git(copy, 'rev-parse', 'HEAD');
    expect(git(copy, 'show', '--name-only', '--format=%s', 'HEAD').includes('draft.md') && limited.attempt?.autos?.includes(auto),
      "what the step left uncommitted at the limit was not committed, or not noted as Chiefmate's commit");
    answer('resume-limit', 'Can I place the order now?', 'Yes', 'Go ahead');
    // A message the owner sent as the limit cut the call: left undelivered then, it goes with the step's next turn.
    const unsent = { id: 'm1', at: new Date().toISOString(), who: 'owner', step: 1, agent: 'generalist', text: 'Use the blue logo', status: 'undelivered' };
    saveRun(Object.assign(readRun('resume-limit'), { talk: [...(readRun('resume-limit').talk ?? []), unsent] }));
    saveConfig(settings('b'));
    await execute(Object.assign(readRun('resume-limit'), { status: 'queued' }));
    const back = madeCalls()[1];
    const limitDone = readRun('resume-limit');
    expect(back?.resume && back.id === limited.paused.session && back.home === homes.b && existsSync(path.join(homes.b, 'projects', 'demo', `${back.id}.jsonl`)),
      `the step did not go on in its session, carried to the account its project moved to: ${JSON.stringify({ resume: back?.resume, home: back?.home })}`);
    for (const text of ['usage limit of the Claude account ran out', auto.slice(0, 7), "Chiefmate's own commit of what you had left uncommitted", 'Can I place the order now?', '"Yes" — "Go ahead"', 'Use the blue logo']) {
      expect(back?.prompt.includes(text), `the step back from the limit was not told: ${text}`);
    }
    expect(limitDone.status === 'done' && limitDone.steps[0].account === 'b' && limitDone.requests[0].read,
      `the step back from the limit did not finish on the account b with the owner's answer read: ${limitDone.status} ${limitDone.result ?? ''}`);
    expect(limitDone.talk.find(m => m.id === 'm1')?.status === 'delivered', "the owner's message left undelivered at the limit is not marked delivered");

    // The account moved to a folder of its own (the same account, a new folder) while a step was paused there: it goes
    // on in its session in the new folder, its conversation brought from the folder it started in.
    writeFileSync(plan, JSON.stringify(['limit', 'done']));
    await execute(makeRun('resume-move'));
    const beforeMove = readRun('resume-move').steps[0];
    saveConfig({ ...settings('b'), accounts: [{ id: 'a', config_dir: homes.a }, { id: 'b', config_dir: homes.moved, legacy: true }] });
    await execute(Object.assign(readRun('resume-move'), { status: 'queued' }));
    const afterMove = madeCalls().at(-1);
    expect(beforeMove.configDir === homes.b && afterMove.resume && afterMove.id === beforeMove.paused?.session && afterMove.home === homes.moved
      && readRun('resume-move').status === 'done' && readRun('resume-move').steps[0].configDir === homes.moved,
      `the step paused before its account's move did not go on in its session in the new folder: ${JSON.stringify({ before: beforeMove.configDir, resume: afterMove.resume, home: afterMove.home })}`);
    saveConfig(settings('b'));

    // Back from the account's limit past the prompt cache with a long context (the rule's hour shortened here): a new
    // session, told what it did, with its instruction and the run's commits. Every call got the auto-compact window.
    writeFileSync(plan, JSON.stringify(['long', 'done']));
    await execute({ ...makeRun('resume-cold'), steps: [{ agent: 'generalist', status: 'pending', part: 'Finish the order page.' }] });
    const coldPaused = readRun('resume-cold').steps[0].paused;
    saveConfig({ ...settings('b'), cold_resume: { after_minutes: 0.001, above_tokens: 150000 } });
    await new Promise(r => setTimeout(r, 100));
    await execute(Object.assign(readRun('resume-cold'), { status: 'queued' }));
    const cold = madeCalls().at(-1);
    expect(coldPaused?.why === 'limit' && !cold.resume && cold.id !== coldPaused.session && readRun('resume-cold').status === 'done',
      `the step back from a long pause with a long context did not go on in a new session: ${JSON.stringify({ paused: coldPaused ?? null, resume: cold.resume, status: readRun('resume-cold').status })}`);
    for (const text of ['left for over an hour with a long context', '## Your part', 'Finish the order page.', "on this run's branch (the steps before yours included)"]) {
      expect(cold.prompt.includes(text), `the step back from a long pause was not told: ${text}`);
    }
    expect(madeCalls().every(c => c.compact === '300000'), `a step's Claude Code did not get the auto-compact window: ${JSON.stringify(madeCalls().map(c => c.compact))}`);
    saveConfig(settings('b'));

    // Cut off with no pause: the run as it was when the computer went down, back in the queue as after the restart,
    // with an edit the agent had not committed yet.
    const crash = async id => {
      writeFileSync(plan, JSON.stringify(['hang', 'done']));
      rmSync(hung, { force: true });
      const going = execute(makeRun(id));
      for (let n = 0; n < 400 && !existsSync(hung); n++) await new Promise(r => setTimeout(r, 50));
      const snapshot = readRun(id);
      cancelLive(id, 'smoke');
      await going;
      writeFileSync(path.join(copy, 'b.md'), 'B\n');
      saveRun(snapshot);
      recoverCutOff({ last: new Date().toISOString(), boot: Date.now() + 1000, runs: [readRun(id)] });
      return snapshot.steps[0].session;
    };
    const kept = await crash('resume-cut');
    await execute(readRun('resume-cut'));
    const again = madeCalls().at(-1);
    expect(again.resume && again.id === kept, `the step cut off did not go on in the session Claude Code kept: ${JSON.stringify({ resume: again.resume })}`);
    for (const text of ['with no pause at a safe point', 'Add a: a.md', 'Changed and not committed yet (git status): b.md']) {
      expect(again.prompt.includes(text), `the step cut off was not told: ${text}`);
    }
    expect(readRun('resume-cut').status === 'done', `the step cut off did not finish: ${readRun('resume-cut').status}`);

    // Canceled in the middle, then resumed: it goes on in its session, told that it was canceled (not a crash).
    writeFileSync(plan, JSON.stringify(['hang', 'done']));
    rmSync(hung, { force: true });
    const stopping = execute(makeRun('resume-canceled'));
    for (let n = 0; n < 400 && !existsSync(hung); n++) await new Promise(r => setTimeout(r, 50));
    cancelLive('resume-canceled', 'smoke');
    await stopping;
    const canceled = readRun('resume-canceled');
    for (const s of canceled.steps) if (s.status === 'failed') s.status = 'pending';
    saveRun(Object.assign(canceled, { status: 'queued', ended: null }));
    await execute(readRun('resume-canceled'));
    const goneOn = madeCalls().at(-1);
    expect(goneOn.resume && goneOn.id === canceled.steps[0].session && goneOn.prompt.includes('stopped before it finished: it was canceled') && !goneOn.prompt.includes('a power cut'),
      `the step canceled and resumed did not go on in its session, told that it was canceled: ${JSON.stringify({ resume: goneOn.resume, prompt: goneOn.prompt.slice(0, 300) })}`);
    expect(readRun('resume-canceled').status === 'done', `the step canceled and resumed did not finish: ${readRun('resume-canceled').status}`);

    // The same, with that session gone: a new session told that it is a resumption, with its conversation.
    const gone = await crash('resume-new');
    rmSync(path.join(homes.b, 'projects', 'demo', `${gone}.jsonl`));
    answer('resume-new', 'Which supplier?', 'No', 'The cheaper one');
    await execute(readRun('resume-new'));
    const fresh = madeCalls().at(-1);
    expect(!fresh.resume && fresh.id !== gone, 'the step whose session was gone did not start a new one');
    for (const text of ['## Resuming this step', 'it was cut off', 'Add a: a.md', 'Changed and not committed yet (git status): b.md', '`npm test`: failed at its last run',
      '> a.md is committed; b.md comes next.', 'Decisions the owner already took', '"No" — "The cheaper one"']) {
      expect(fresh.prompt.includes(text), `the new session of a step that ran before was not told: ${text}`);
    }
    const newDone = readRun('resume-new');
    expect(newDone.status === 'done' && newDone.requests[0].read, `the resumed step did not finish with the owner's answer read: ${newDone.status}`);

    // No connection in the middle of the first of two steps: nothing is delivered and the second step does not run; the
    // run waits for the connection with its copy and, once the service answers, goes on from that step by itself. After a
    // day of it, a step that loses the connection stops the run there, nothing delivered, for the owner's resume.
    writeFileSync(plan, JSON.stringify(['offline', 'done', 'done']));
    const callsBefore = madeCalls().length;
    const { connection } = await load('runs');
    const probe = connection.probe;
    try {
      await execute({ ...makeRun('resume-offline'), steps: [{ agent: 'generalist', status: 'pending', instruction: 'First part.' }, { agent: 'generalist', status: 'pending', instruction: 'Second part.' }] });
      const offline = readRun('resume-offline');
      expect(offline.status === 'queued' && offline.resumeFirst && offline.networkWait?.tries === 1 && offline.networkWait.kind === 'connection_failed'
        && Date.parse(offline.notBefore) > Date.now() && !offline.delivered && offline.steps.every(s => s.status === 'pending' && !s.apiError)
        && madeCalls().length === callsBefore + 1,
      `the run whose step lost the connection does not wait for it: ${JSON.stringify({ status: offline.status, networkWait: offline.networkWait ?? null, notBefore: offline.notBefore, delivered: offline.delivered ?? null, steps: offline.steps.map(s => [s.status, s.apiError ?? null]) })}`);
      // still no connection when its time comes: it waits longer, with no call made
      connection.probe = async () => false;
      await execute(readRun('resume-offline'));
      const still = readRun('resume-offline');
      expect(still.status === 'queued' && still.networkWait?.tries === 2 && Date.parse(still.notBefore) > Date.now() && madeCalls().length === callsBefore + 1,
        `the run waiting for the connection did not wait longer while it was still off: ${JSON.stringify({ status: still.status, networkWait: still.networkWait ?? null })}`);
      // the connection back: it goes on from the first step, in that step's session, and finishes
      connection.probe = async () => true;
      await execute(readRun('resume-offline'));
      const online = readRun('resume-offline');
      // the half done before the cut is on the branch, not lost
      git(copy, 'cat-file', '-e', 'chiefmate/resume-offline:half.md');
      const after = madeCalls().slice(callsBefore);
      expect(online.status === 'done' && !online.networkWait && online.steps.every(s => s.status === 'done' && !s.apiError) && after.length === 3 && after[1].resume && after[1].id === after[0].id,
        `the run did not go on by itself once the connection was back: ${JSON.stringify({ status: online.status, steps: online.steps.map(s => [s.status, s.apiError ?? null]), calls: after.map(c => [c.id, c.resume]), result: online.result })}`);
      writeFileSync(plan, JSON.stringify(['offline']));
      const day = new Date(Date.now() - 25 * 3600_000).toISOString();
      await execute({ ...makeRun('offline-day'), networkWait: { tries: 9, since: day, until: day, kind: 'connection_failed' } });
      const gave = readRun('offline-day');
      expect(gave.status === 'failed' && !gave.delivered && !gave.networkWait && gave.steps[0].status === 'failed' && gave.steps[0].apiError === 'connection_failed'
        && /error of the AI service.*delivered nothing.*ENOTFOUND/.test(gave.result ?? ''),
      `the run that waited a day for the connection was not stopped there, undelivered: ${JSON.stringify({ status: gave.status, delivered: gave.delivered ?? null, steps: gave.steps.map(s => [s.status, s.apiError ?? null]), result: gave.result })}`);
    } finally {
      connection.probe = probe;
    }
  } catch (error) {
    failures.push(`resumed step: ${error.message}`);
  } finally {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

// A fix the team lead sends back, and its next review round, in a copy with a stand-in for Claude Code: while the
// earlier session is warm, the fix goes on in the session of the member's task and the review in the lead's first
// review, each told only what is new; past the cold rule (its threshold lowered here), both start new sessions.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-continue-'));
  const identity = { GIT_AUTHOR_NAME: 'Smoke', GIT_AUTHOR_EMAIL: 'smoke@example.com', GIT_COMMITTER_NAME: 'Smoke', GIT_COMMITTER_EMAIL: 'smoke@example.com' };
  const env = Object.fromEntries(['CHIEFMATE_DATA', 'CHIEFMATE_SMOKE', 'CHIEFMATE_CLAUDE', ...Object.keys(identity)].map(name => [name, process.env[name]]));
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const repo = path.join(fixture, 'repo');
    mkdirSync(repo);
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, windowsHide: true, stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    writeFileSync(path.join(repo, 'app.md'), 'App\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'Start');
    const home = path.join(fixture, 'account');
    const calls = path.join(fixture, 'calls.jsonl');
    // The stand-in keeps each new session's conversation under its account's folder and resumes only one saved there.
    // The lead's final review sends the work back in round 1 and approves it in round 2; a crew step commits a file.
    const fake = path.join(fixture, 'fake-claude.mjs');
    writeFileSync(fake, [
      "import { execFileSync } from 'node:child_process';",
      "import { appendFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';",
      "import path from 'node:path';",
      `const calls = ${JSON.stringify(calls)};`,
      "const args = process.argv.slice(2);",
      "const resume = args.includes('--resume');",
      "const id = args[args.indexOf(resume ? '--resume' : '--session-id') + 1];",
      "const home = process.env.CLAUDE_CONFIG_DIR;",
      "const kept = () => { try { return readdirSync(path.join(home, 'projects')).some(d => existsSync(path.join(home, 'projects', d, id + '.jsonl'))); } catch { return false; } };",
      READ_PROMPT + "() => {",
      "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
      "  appendFileSync(calls, JSON.stringify({ id, resume, prompt }) + '\\n');",
      "  if (resume && !kept()) { process.stderr.write('No conversation found with session ID: ' + id); process.exit(1); }",
      "  if (!resume) { mkdirSync(path.join(home, 'projects', 'demo'), { recursive: true }); writeFileSync(path.join(home, 'projects', 'demo', id + '.jsonl'), '{}\\n'); }",
      "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
      "  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Working.' }], usage: { input_tokens: 5, cache_read_input_tokens: 20000, cache_creation_input_tokens: 1000 } } });",
      "  let result = 'Done.';",
      "  if (prompt.includes('chiefmate-review')) {",
      "    const decision = prompt.includes('Review round 2') || prompt.includes('review round 2') ? { decision: 'approve', note: 'ok' } : { decision: 'return', fixes: [{ agent: 'generalist', task: 'Fix the page title.', kind: 'error' }] };",
      "    result = 'Reviewed.\\n\\n~~~chiefmate-review\\n' + JSON.stringify(decision) + '\\n~~~';",
      "  } else {",
      "    const name = 'page-' + Date.now() + '.md'; writeFileSync(name, 'Page\\n'); execFileSync('git', ['add', name]);",
      "    execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', prompt.includes('Fix the page title.') ? 'Fix the page title' : 'Add the page']);",
      "  }",
      "  say({ type: 'result', subtype: 'success', result, session_id: id, num_turns: 1 });",
      "});",
    ].join('\n'));
    Object.assign(process.env, identity, { CHIEFMATE_DATA: path.join(fixture, 'records'), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake });
    const load = name => import(pathToFileURL(path.join(fixture, 'src', `${name}.mjs`)).href);
    const { saveConfig } = await load('config');
    const { execute } = await load('runs');
    const { leadReviewStep } = await load('leads');
    const settings = extra => saveConfig({
      quick_model: false, limits: { pause_at_5h_window: 1, pause_at_plan_week: 1 }, accounts: [{ id: 'a', config_dir: home }],
      projects: { demo: { repository: repo, main_branch: 'main', deliver: 'local', no_trace: false, account: 'a', lead: true } }, ...extra,
    });
    const madeCalls = () => readFileSync(calls, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    const guidance = 'd'.repeat(645) + ' Keep the original page title in the history.';
    const leadRun = async id => {
      const seen = existsSync(calls) ? madeCalls().length : 0;
      const run = {
        id, kind: 'task', project: 'demo', title: id, created: new Date().toISOString(), status: 'queued', level: 1, branch: `chiefmate/${id}`,
        steps: [{ agent: 'generalist', status: 'pending', part: 'Write the order page.' }, leadReviewStep()], review: { agent: 'manager', status: 'pending' },
        talk: [{ step: 3, who: 'manager', status: 'delivered', text: guidance }],
      };
      await execute(run);
      return { run, made: madeCalls().slice(seen) };
    };

    settings({});
    const warm = await leadRun('continue-warm');
    const [task, review, fix, again] = warm.made;
    expect(warm.run.status === 'done' && warm.made.length === 4 && warm.run.steps.map(s => s.status).join() === 'done,done,done,done',
      `a run with a fix round did not finish in four calls: ${warm.run.status} ${warm.run.result ?? ''} ${warm.made.length}`);
    expect(fix?.resume && fix.id === task.id && warm.run.steps[2].resumed?.step === 1,
      `the fix did not go on in the session of the member's task: ${JSON.stringify({ resume: fix?.resume, resumed: warm.run.steps[2]?.resumed ?? null })}`);
    for (const text of ['continues your session of step 1', 'Fix the page title.', '## Reports of the steps since then', '### lead, final review round 1', 'Rules you keep']) {
      expect(fix?.prompt.includes(text), `the fix going on in its session was not told: ${text}`);
    }
    expect(!fix?.prompt.includes('## Your part') && fix?.prompt.length < task.prompt.length,
      'the fix going on in its session got the whole opening prompt again');
    expect(again?.resume && again.id === review.id && warm.run.steps[3].resumed?.step === 2,
      `the second review did not go on in the session of the lead's first review: ${JSON.stringify({ resume: again?.resume, resumed: warm.run.steps[3]?.resumed ?? null })}`);
    expect(!review.prompt.includes(guidance) && !fix.prompt.includes(guidance), 'guidance leaked into an earlier turn');
    for (const text of ['Review round 2', 'Fix the page title', '### generalist, fix round 1', '~~~chiefmate-review', 'You may send it back 1 more time', guidance]) {
      expect(again?.prompt.includes(text), `the second review going on in its session was not told: ${text}`);
    }

    // Past the cold rule: new sessions with the whole prompt.
    settings({ cold_resume: { above_tokens: 1000 } });
    const cold = await leadRun('continue-cold');
    const [, coldReview, coldFix, coldAgain] = cold.made;
    expect(cold.run.status === 'done' && coldFix && !coldFix.resume && !coldAgain?.resume && coldAgain?.id !== coldReview?.id && !cold.run.steps.some(s => s.resumed),
      `a fix or a review past the cold rule went on in the earlier session: ${JSON.stringify(cold.made.map(c => c.resume))}`);
    expect(coldAgain.prompt.includes(guidance), 'the new review session missed the guidance from the fix');
    for (const text of ['## Your part', 'The team lead sent the work back (fix round 1']) {
      expect(coldFix?.prompt.includes(text), `the fix in a new session did not get its whole prompt: ${text}`);
    }
  } catch (error) {
    failures.push(`a fix going on in its member's session: ${error.message}`);
  } finally {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

// Who is signed in to each account's folder (src/identity.mjs), in a copy with a stand-in for Claude Code that answers
// "auth status --json" with a made-up identity kept in each folder: the first identities are pinned (and only a
// fingerprint, the plan, the organization and a masked e-mail are kept); a step that signs another account in to its
// folder holds the run before its next step, back in the queue, which starts nothing on that account until the
// manager confirms it; then the run goes on and finishes.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-identity-'));
  const env = { CHIEFMATE_DATA: process.env.CHIEFMATE_DATA, CHIEFMATE_SMOKE: process.env.CHIEFMATE_SMOKE, CHIEFMATE_CLAUDE: process.env.CHIEFMATE_CLAUDE };
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const repo = path.join(fixture, 'repo');
    mkdirSync(repo);
    const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    git('-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'Start');
    const homes = { team: path.join(fixture, 'claude-team'), max: path.join(fixture, 'claude-max') };
    const status = (email, orgId, orgName, plan) => JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email, orgId, orgName, subscriptionType: plan, planTier: plan, loginExpiresAt: '2027-01-15T12:00:00.000Z' });
    const ana = status('ana@example.com', 'org-team', 'Example Team', 'team');
    const luca = status('luca@example.com', 'org-max', 'Example Max', 'max');
    for (const [home, who] of [[homes.team, ana], [homes.max, luca]]) {
      mkdirSync(home, { recursive: true });
      writeFileSync(path.join(home, 'who.json'), who);
      writeFileSync(path.join(home, '.credentials.json'), 'made-up');
    }
    const swap = path.join(fixture, 'swap-once');
    writeFileSync(swap, '');
    const fake = path.join(fixture, 'fake-claude.mjs');
    writeFileSync(fake, [
      "import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';",
      "import path from 'node:path';",
      "const args = process.argv.slice(2);",
      "const home = process.env.CLAUDE_CONFIG_DIR;",
      "if (args[0] === 'auth') {",
      "  const who = path.join(home, 'who.json');",
      "  if (!existsSync(who)) { process.stdout.write(JSON.stringify({ loggedIn: false })); process.exit(1); }",
      "  process.stdout.write(readFileSync(who, 'utf8')); process.exit(0);",
      "}",
      READ_PROMPT + "() => {",
      "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
      // the first step signs the Max account in to the Team folder, as a sign-in in the terminal would
      `  if (existsSync(${JSON.stringify(swap)})) { rmSync(${JSON.stringify(swap)}); writeFileSync(path.join(home, 'who.json'), readFileSync(${JSON.stringify(path.join(homes.max, 'who.json'))}, 'utf8')); writeFileSync(path.join(home, '.credentials.json'), 'made-up, another'); }`,
      "  say({ type: 'result', subtype: 'success', result: 'Done', num_turns: 1 });",
      "});",
    ].join('\n'));
    Object.assign(process.env, { CHIEFMATE_DATA: path.join(fixture, 'records'), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake });
    const load = name => import(pathToFileURL(path.join(fixture, 'src', `${name}.mjs`)).href);
    const { saveConfig } = await load('config');
    const { loginStates, readSignIn, watchSignIns } = await load('claude');
    const { confirmIdentity, identityHold } = await load('identity');
    const { listAccounts } = await load('accounts');
    const { readRun, saveRun } = await load('store');
    const { nudgeQueue, queueManagerLines, startQueue } = await load('queue');
    const { DATA } = await load('util');
    saveConfig({
      quick_model: false, max_parallel: 2, owner: 'Ana', default_account: 'max', limits: { pause_at_5h_window: 1, pause_at_plan_week: 1 },
      accounts: [{ id: 'team', name: 'Team', config_dir: homes.team, legacy: true }, { id: 'max', name: 'Max', config_dir: homes.max }],
      projects: { demo: { repository: repo, main_branch: 'main', deliver: 'local', no_trace: false, account: 'team' } },
    });
    const [team, max] = listAccounts();
    await readSignIn(team);
    await readSignIn(max);
    const kept = [path.join(DATA, 'claude-identity.json'), path.join(DATA, 'accounts', 'max', 'claude-identity.json')].map(f => (existsSync(f) ? readFileSync(f, 'utf8') : ''));
    const states = loginStates();
    expect(kept.every(k => k.includes('***@example.com')) && !kept.some(k => /ana@example\.com|luca@example\.com|org-team|org-max/.test(k))
      && states.map(s => `${s.id}:${s.folder}:${s.state}:${s.identity?.email}`).join() === 'team:own:ok:a***@example.com,max:own:ok:l***@example.com',
    `the first identities were not pinned, or more than the fingerprint, the plan, the organization and a masked e-mail was kept: ${JSON.stringify(states.map(s => [s.id, s.state, s.identity]))}`);
    // a run of two steps on the Team account; its first step signs another account in to the folder
    watchSignIns({ every: 0 });
    startQueue({ timer: false });
    saveRun({ id: 'identity-run', kind: 'task', project: 'demo', title: 'identity-run', created: new Date().toISOString(), status: 'queued', branch: 'identity-run', steps: [1, 2].map(() => ({ agent: 'generalist', status: 'pending', instruction: 'Smoke test.' })) });
    const settledRun = async want => {
      for (let i = 0; i < 300 && !want(readRun('identity-run')); i++) await delay(100);
      return readRun('identity-run');
    };
    nudgeQueue();
    const heldRun = await settledRun(r => r.status === 'queued' && r.steps[0].status === 'done');
    await delay(300);
    nudgeQueue();
    await delay(300);
    const still = readRun('identity-run');
    expect(heldRun.steps.map(s => s.status).join() === 'done,pending' && still.status === 'queued' && still.resumeFirst && identityHold(team)?.state === 'changed' && identityHold(team)?.other === 'max'
      && queueManagerLines(undefined, [still]).join(' ').includes('WAITS for its Claude account Team (team)'),
    `a step ran, or the run started again, after another account was signed in to its account's folder: ${JSON.stringify({ status: still.status, steps: still.steps.map(s => s.status), hold: identityHold(team) })}`);
    // the manager confirms it: the run goes on and finishes
    confirmIdentity('team', { by: 'manager' });
    nudgeQueue();
    const done = await settledRun(r => ['done', 'failed'].includes(r.status));
    expect(done.status === 'done' && !identityHold(team) && loginStates().find(s => s.id === 'team').confirmed?.by === 'manager',
      `the run did not go on once the manager confirmed the account: ${done.status} ${done.result ?? ''}`);
  } catch (error) {
    failures.push(`who is signed in to each account's folder: ${error.message}`);
  } finally {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

// The manager's switch reaches a run going on from its next step (src/runs.mjs, stepAccount): a run of two steps on the
// Team account, its project switched to the Max account (account-use --project) while step 1 runs; step 1 ends on Team
// in Team's folder, step 2 is recorded with, and runs in, Max's.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-switch-run-'));
  const env = { CHIEFMATE_DATA: process.env.CHIEFMATE_DATA, CHIEFMATE_SMOKE: process.env.CHIEFMATE_SMOKE, CHIEFMATE_CLAUDE: process.env.CHIEFMATE_CLAUDE };
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const repo = path.join(fixture, 'repo');
    mkdirSync(repo);
    const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    git('-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'Start');
    const homes = { team: path.join(fixture, 'claude-team'), max: path.join(fixture, 'claude-max') };
    const status = (email, orgId, orgName, plan) => JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email, orgId, orgName, subscriptionType: plan, planTier: plan, loginExpiresAt: '2027-01-15T12:00:00.000Z' });
    for (const [home, who] of [[homes.team, status('ana@example.com', 'org-team', 'Example Team', 'team')], [homes.max, status('luca@example.com', 'org-max', 'Example Max', 'max')]]) {
      mkdirSync(home, { recursive: true });
      writeFileSync(path.join(home, 'who.json'), who);
      writeFileSync(path.join(home, '.credentials.json'), 'made-up');
    }
    // the first step's call waits for "go" (the switch made meanwhile); every call notes the folder it ran in
    const first = path.join(fixture, 'first');
    const go = path.join(fixture, 'go');
    const ran = path.join(fixture, 'ran-in.txt');
    writeFileSync(first, '');
    const fake = path.join(fixture, 'fake-claude.mjs');
    writeFileSync(fake, [
      "import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs';",
      "import path from 'node:path';",
      "const args = process.argv.slice(2);",
      "const home = process.env.CLAUDE_CONFIG_DIR;",
      "if (args[0] === 'auth') {",
      "  process.stdout.write(readFileSync(path.join(home, 'who.json'), 'utf8')); process.exit(0);",
      "}",
      READ_PROMPT + "async () => {",
      `  appendFileSync(${JSON.stringify(ran)}, home + '\\n');`,
      `  if (existsSync(${JSON.stringify(first)})) { rmSync(${JSON.stringify(first)}); for (let i = 0; i < 200 && !existsSync(${JSON.stringify(go)}); i++) await new Promise(r => setTimeout(r, 50)); }`,
      "  process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', result: 'Done', num_turns: 1 }) + '\\n');",
      "});",
    ].join('\n'));
    Object.assign(process.env, { CHIEFMATE_DATA: path.join(fixture, 'records'), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake });
    const load = name => import(pathToFileURL(path.join(fixture, 'src', `${name}.mjs`)).href);
    const { saveConfig } = await load('config');
    const { readSignIn } = await load('claude');
    const { listAccounts } = await load('accounts');
    const { readRun, saveRun } = await load('store');
    const { nudgeQueue, startQueue } = await load('queue');
    const { switchAccount } = await load('switch');
    saveConfig({
      quick_model: false, max_parallel: 2, owner: 'Ana', default_account: 'max', limits: { pause_at_5h_window: 1, pause_at_plan_week: 1 },
      accounts: [{ id: 'team', name: 'Team', config_dir: homes.team, legacy: true }, { id: 'max', name: 'Max', config_dir: homes.max }],
      projects: { demo: { repository: repo, main_branch: 'main', deliver: 'local', no_trace: false, account: 'team' } },
    });
    for (const account of listAccounts()) await readSignIn(account);
    startQueue({ timer: false });
    saveRun({ id: 'switch-run', kind: 'task', project: 'demo', title: 'switch-run', created: new Date().toISOString(), status: 'queued', branch: 'switch-run', steps: [1, 2].map(() => ({ agent: 'generalist', status: 'pending', instruction: 'Smoke test.' })) });
    const settled = async want => {
      for (let i = 0; i < 300 && !want(readRun('switch-run')); i++) await delay(100);
      return readRun('switch-run');
    };
    nudgeQueue();
    await settled(r => r.steps[0].status === 'running' && !existsSync(first));
    const record = switchAccount('max', { project: 'demo' }, { why: "Team's week near its end", running: true });
    writeFileSync(go, '');
    const done = await settled(r => ['done', 'failed'].includes(r.status));
    const [one, two] = done.steps;
    const folders = readFileSync(ran, 'utf8').trim().split('\n').map(f => path.resolve(f));
    expect(record.applies === 'next_step' && done.status === 'done'
      && one.account === 'team' && path.resolve(one.configDir) === path.resolve(homes.team)
      && two.account === 'max' && path.resolve(two.configDir) === path.resolve(homes.max)
      && folders.join() === [homes.team, homes.max].map(f => path.resolve(f)).join(),
    `a switch made during a run did not reach its next step: ${JSON.stringify({ applies: record.applies, status: done.status, result: done.result, steps: done.steps.map(s => [s.account, s.configDir]), folders })}`);
  } catch (error) {
    failures.push(`a switch during a run reaches its next step: ${error.message}`);
  } finally {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

// The manager's switch of an account and its assisted sign-in, end to end (src/switch.mjs, src/signin.mjs): a copy's own
// server, with a made-up user folder (USERPROFILE) whose ~/.claude shows the Max account (the incident) and a stand-in
// for Claude Code whose "auth login" calls BROWSER as Claude Code does on Windows (through cmd.exe, the address quoted)
// and then signs the folder in. "account-use" switches a project and records it, and refuses a held account;
// "account-login --assist --move" opens the window (hidden here), the page reaches the BROWSER whole and is only recorded,
// Chiefmate checks who signed in, and only then the account points at its fresh folder, kept as the one whose records
// predate accounts, with the user's setup carried. No window, no browser, nothing in the real user folder.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-assist-'));
  let server = null;
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json', 'scripts/signin-browser.cmd']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const home = path.join(fixture, 'home');
    const own = path.join(home, '.claude');
    const maxHome = path.join(home, '.claude-max');
    const fresh = path.join(home, '.claude-team');
    const status = (email, orgId, orgName, plan) => JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email, orgId, orgName, subscriptionType: plan, planTier: plan, loginExpiresAt: '2027-01-15T12:00:00.000Z' });
    const luca = status('luca@example.com', 'org-max', 'Example Max', 'max');
    for (const dir of [own, maxHome]) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'who.json'), luca);
      writeFileSync(path.join(dir, '.credentials.json'), 'made-up');
    }
    writeFileSync(path.join(own, 'CLAUDE.md'), '# Made-up notes');
    writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ theme: 'dark', hasCompletedOnboarding: true }));
    const next = path.join(fixture, 'next-who.json'); // who signs in through the stand-in's "auth login"
    writeFileSync(next, status('ana@example.com', 'org-team', 'Example Team', 'team'));
    const record = path.join(fixture, 'browser-record.txt');
    const page = 'https://claude.com/cai/oauth/authorize?code=true&client_id=made-up&redirect_uri=http%3A%2F%2Flocalhost%3A1%2Fcallback&login_hint=ana%40example.com';
    const fake = path.join(fixture, 'fake-claude.mjs');
    writeFileSync(fake, [
      "import { execFileSync } from 'node:child_process';",
      "import { existsSync, readFileSync, writeFileSync } from 'node:fs';",
      "import path from 'node:path';",
      "const args = process.argv.slice(2);",
      `const home = process.env.CLAUDE_CONFIG_DIR || ${JSON.stringify(own)};`,
      "if (args[0] === 'auth' && args[1] === 'status') {",
      "  const who = path.join(home, 'who.json');",
      "  if (!existsSync(who)) { process.stdout.write(JSON.stringify({ loggedIn: false })); process.exit(1); }",
      "  process.stdout.write(readFileSync(who, 'utf8')); process.exit(0);",
      "}",
      "if (args[0] === 'auth' && args[1] === 'login') {",
      // as Claude Code's process library calls a .cmd on Windows: through cmd.exe, each part quoted and its specials escaped
      "  const meta = /([()\\][%!^\"`<>&|;, *?])/g;",
      `  const url = ${JSON.stringify(page)};`,
      "  if (process.platform === 'win32') execFileSync('cmd.exe', ['/d', '/s', '/c', `\"${process.env.BROWSER.replace(meta, '^$1')} ${`\"${url}\"`.replace(meta, '^$1')}\"`], { windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore' });",
      `  writeFileSync(path.join(home, 'who.json'), readFileSync(${JSON.stringify(next)}, 'utf8'));`,
      "  writeFileSync(path.join(home, '.credentials.json'), 'made-up, new');",
      "  console.log('Login successful.'); process.exit(0);",
      "}",
      "process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', result: 'Done', num_turns: 1 }) + '\\n');",
    ].join('\n'));
    mkdirSync(path.join(fixture, 'config'), { recursive: true });
    const settingsFile = path.join(fixture, 'config', 'chiefmate.json');
    writeFileSync(settingsFile, JSON.stringify({
      owner: 'Ana', language: 'en', quick_model: false, default_account: 'team', manager_account: 'team',
      accounts: [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max', config_dir: maxHome }],
      projects: { demo: { name: 'Demo', repository: 'https://example.com/demo.git', account: 'team' } },
    }));
    const net = await import('node:net');
    const free = await new Promise((resolve, reject) => {
      const probe = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => {
        const { port: p } = probe.address();
        probe.close(() => resolve(p));
      });
    });
    const env = {
      ...process.env, USERPROFILE: home, HOME: home, CHIEFMATE_PORT: String(free), CHIEFMATE_SMOKE: '1', CHIEFMATE_DATA: path.join(fixture, 'records'),
      CHIEFMATE_CLAUDE: fake, CHIEFMATE_SIGNIN_RECORD: record, CHIEFMATE_RUN: '', CHIEFMATE_STEP: '', CHIEFMATE_SESSION: '', CHIEFMATE_MANAGER: '',
    };
    server = spawn(process.execPath, [path.join(fixture, 'src', 'cli.mjs'), 'server'], { cwd: fixture, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let said = '';
    server.stdout.on('data', d => (said += d));
    server.stderr.on('data', d => (said += d));
    const cli = (args, extra = { CHIEFMATE_MANAGER: '1' }) => {
      try {
        return { ok: true, out: execFileSync(process.execPath, [path.join(fixture, 'src', 'cli.mjs'), ...args], { cwd: fixture, env: { ...env, ...extra }, stdio: 'pipe', windowsHide: true, encoding: 'utf8' }) };
      } catch (error) {
        return { ok: false, out: `${error.stdout ?? ''}${error.stderr ?? ''}` };
      }
    };
    const until = async (check, tries = 150) => {
      for (let i = 0; i < tries; i++) {
        const value = await check();
        if (value) return value;
        await delay(200);
      }
      return null;
    };
    const up = await until(() => fetch(`http://127.0.0.1:${free}/api/health`, { headers: { host: `localhost:${free}` } }).then(r => r.ok).catch(() => false));
    if (!up) throw new Error(`the copy's server did not start: ${said.slice(-2500)}`);
    // the first reading: Team's folder (~/.claude) shows Max's account, so Team waits
    const held = await until(() => (cli(['accounts']).out.match(/^Team \(team\)[\s\S]*?DUPLICATE/m) ? true : null));
    expect(held, `the Team account on the shared folder showing Max's account was not held: ${cli(['accounts']).out}`);

    // the manager's switch: the project moves to Max, recorded; a held account is refused
    const moved = cli(['account-use', 'max', '--project', 'demo', '--why', "Team's folder shows another account"]);
    const settings = () => JSON.parse(readFileSync(settingsFile, 'utf8'));
    const switches = path.join(fixture, 'records', 'accounts', 'switches.json');
    expect(moved.ok && moved.out.includes('Switched:') && settings().projects.demo.account === 'max' && existsSync(switches) && JSON.parse(readFileSync(switches, 'utf8'))[0]?.why === "Team's folder shows another account"
      && cli(['accounts']).out.includes('Latest switches'),
    `the manager's switch was not written, recorded or listed: ${moved.out}`);
    const refused = cli(['account-use', 'team', '--sessions', '--why', 'back to Team']);
    expect(!refused.ok && refused.out.includes('held for who is signed in') && !settings().sessions_account, `a switch to a held account went through: ${refused.out}`);
    const noReason = cli(['account-use', 'max', '--manager']);
    expect(!noReason.ok && noReason.out.includes('Say why'), `a switch without a reason went through: ${noReason.out}`);

    // the move with the assisted sign-in: nothing changes until the sign-in is checked
    const started = cli(['account-login', 'team', '--assist', '--move', '--dir', fresh, '--expect-plan', 'team', '--email', 'ana@example.com']);
    expect(started.ok && started.out.includes('A sign-in window opened') && started.out.includes('a***@example.com'), `the assisted sign-in did not start: ${started.out}`);
    const pointed = await until(() => settings().accounts.find(a => a.id === 'team')?.config_dir ?? null);
    const team = settings().accounts.find(a => a.id === 'team');
    expect(pointed && team.legacy === true && path.resolve(team.config_dir) === path.resolve(fresh), `the account was not pointed at its fresh folder once verified, kept as the legacy one: ${JSON.stringify(team)}`);
    const recorded = existsSync(record) ? readFileSync(record, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [];
    expect(process.platform !== 'win32' || (recorded.length === 1 && recorded[0].url === page && recorded[0].place === 'private'),
      `the sign-in page did not reach the BROWSER whole, or was not kept to a private window: ${JSON.stringify(recorded)}`);
    // verifyAssist points the account at the new folder before carryUserSetup finishes copying the files.
    const preferences = path.join(fresh, '.claude.json');
    const copied = await until(() => existsSync(path.join(fresh, 'CLAUDE.md')) && existsSync(preferences), 50);
    expect(copied && JSON.parse(readFileSync(preferences, 'utf8')).theme === 'dark' && readFileSync(path.join(own, 'who.json'), 'utf8') === luca,
      "the user's setup was not carried into the fresh folder, or the shared folder was touched");
    const after = await until(() => {
      const out = cli(['accounts']).out;
      return /^Team \(team\)[^\n]*its own folder[\s\S]*?signed in: a\*\*\*@example\.com, Example Team, plan team; fine/m.test(out) && !/^Team[\s\S]*?HELD/m.test(out.split('Max (max)')[0]) ? out : null;
    }, 50);
    expect(after && after.includes('assisted sign-in verified'), `the verified sign-in did not lift the hold or show in the listing: ${cli(['accounts']).out}`);
    const kept = readFileSync(path.join(fixture, 'records', 'claude-identity.json'), 'utf8');
    expect(!kept.includes('ana@example.com') && !kept.includes('org-team'), 'the e-mail or the organization id was kept');
  } catch (error) {
    failures.push(`the manager's switch and assisted sign-in: ${error.message}`);
  } finally {
    server?.kill();
    await delay(500);
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

// The manager's conversation follows its account (src/manager.mjs, src/resume.mjs): a new "manager_account" brings the
// conversation into that account's folder instead of starting afresh, and so does the account's move to a folder of its
// own; the next answer goes on in the same session there. In a copy, with a stand-in for Claude Code that keeps each
// conversation under its CLAUDE_CONFIG_DIR and resumes only one saved there, as Claude Code does.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-follow-'));
  const env = { CHIEFMATE_DATA: process.env.CHIEFMATE_DATA, CHIEFMATE_SMOKE: process.env.CHIEFMATE_SMOKE, CHIEFMATE_CLAUDE: process.env.CHIEFMATE_CLAUDE };
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const homes = { a: path.join(fixture, 'claude-a'), b: path.join(fixture, 'claude-b'), moved: path.join(fixture, 'claude-b-own') };
    const calls = path.join(fixture, 'calls.jsonl');
    const fake = path.join(fixture, 'fake-claude.mjs');
    writeFileSync(fake, [
      "import { appendFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';",
      "import path from 'node:path';",
      "const args = process.argv.slice(2);",
      "const resume = args.includes('--resume');",
      "const id = args[args.indexOf(resume ? '--resume' : '--session-id') + 1];",
      "const home = process.env.CLAUDE_CONFIG_DIR;",
      "const kept = () => { try { return readdirSync(path.join(home, 'projects')).some(d => existsSync(path.join(home, 'projects', d, id + '.jsonl'))); } catch { return false; } };",
      READ_PROMPT + "() => {",
      "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
      `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ id, resume, home }) + '\\n');`,
      "  if (resume && !kept()) { process.stderr.write('No conversation found with session ID: ' + id); process.exit(1); }",
      "  mkdirSync(path.join(home, 'projects', 'chiefmate'), { recursive: true }); appendFileSync(path.join(home, 'projects', 'chiefmate', id + '.jsonl'), '{}\\n');",
      "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
      "  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Noted.' }] } });",
      "  say({ type: 'result', subtype: 'success', is_error: false, result: 'Noted.', session_id: id, num_turns: 1 });",
      "});",
    ].join('\n'));
    Object.assign(process.env, { CHIEFMATE_DATA: path.join(fixture, 'records'), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake });
    const load = name => import(pathToFileURL(path.join(fixture, 'src', `${name}.mjs`)).href);
    const { saveConfig } = await load('config');
    const manager = await load('manager');
    const settings = (account, b = homes.b) => saveConfig({ quick_model: false, owner: 'Ana', manager_account: account, accounts: [{ id: 'a', config_dir: homes.a }, { id: 'b', config_dir: b }] });
    const called = () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []);
    const settled = async () => {
      for (let i = 0; i < 300 && manager.chat.responding; i++) await delay(100);
    };
    for (const [account, folder, text] of [['a', homes.b, 'First'], ['b', homes.b, 'Second'], ['b', homes.moved, 'Third']]) {
      settings(account, folder);
      manager.sendToManager(text);
      await delay(50);
      await settled();
    }
    const [first, second, third] = called();
    expect(first && !first.resume && first.home === homes.a && second?.resume && second.id === first.id && second.home === homes.b
      && third?.resume && third.id === first.id && third.home === homes.moved && called().length === 3,
    `the manager's conversation did not follow its account and its folder: ${JSON.stringify(called())}`);
  } catch (error) {
    failures.push(`the manager's conversation following its account: ${error.message}`);
  } finally {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

// The watchdog's checks, in this process with made-up states: no AI, nothing stopped, nothing told.
try {
  const watch = await import(pathToFileURL(path.join(root, 'src', 'watch.mjs')).href);
  const at = Date.parse('2026-01-05T12:00:00Z');
  const ago = minutes => new Date(at - minutes * 60_000).toISOString();
  const memory = { free: 8, total: 16 };
  const healthy = { running: [], queue: [], parallel: { max: 3 }, update: { waiting: 0, installing: null, mode: 'pause' }, sessions: { open: [] }, computer: { chiefmate: { ram: 1 } } };
  const ids = problems => problems.map(p => `${p.id}:${p.level}`).join(',');
  expect(watch.findProblems({ health: true, state: healthy, memory, at }).length === 0, 'the watchdog found a problem in a healthy Chiefmate');
  expect(ids(watch.findProblems({ health: false, state: null, memory, at })) === 'server_down:stuck', 'the watchdog missed a Chiefmate that does not answer');
  const stuckQueue = { ...healthy, queue: [{ id: 'q1', title: 'Q', project: 'p', status: 'queued' }, { id: 'q2', title: 'W', project: 'p2', status: 'waiting' }] };
  expect(ids(watch.findProblems({ health: true, state: stuckQueue, memory, at })) === 'queue_stuck:pending', 'a queue seen stuck once was not left pending');
  expect(ids(watch.findProblems({ health: true, state: stuckQueue, memory, seen: { queue_stuck: ago(20) }, at })) === 'queue_stuck:stuck', 'a queue stuck for 20 minutes was missed');
  expect(watch.findProblems({ health: true, state: { ...stuckQueue, update: { ...healthy.update, installing: { since: ago(5) } } }, memory, seen: { queue_stuck: ago(20) }, at }).length === 0, 'a queue held by an update was taken as stuck');
  const silent = { ...healthy, running: [{ id: 'r1', title: 'R', project: 'p', stepStarted: ago(90), actions: [{ at: ago(70) }] }] };
  expect(ids(watch.findProblems({ health: true, state: silent, memory, at })) === 'run_silent:r1:stuck', 'a run silent for 70 minutes was missed');
  expect(watch.findProblems({ health: true, state: { ...silent, running: [{ ...silent.running[0], needsYou: 1 }] }, memory, at }).length === 0, 'a run waiting for the owner was taken as silent');
  expect(ids(watch.findProblems({ health: true, state: { ...healthy, update: { ...healthy.update, installing: { since: ago(80), stage: 'pausing' } } }, memory, at })) === 'update_stuck:stuck', 'an update installing for 80 minutes was missed');
  const waiting = { ...healthy, update: { ...healthy.update, waiting: 2, blocked: 'changes' } };
  expect(ids(watch.findProblems({ health: true, state: waiting, memory, seen: { update_waiting: ago(150) }, at })) === 'update_waiting:warn', 'a blocked update waiting for hours was not a warning');
  expect(watch.findProblems({ health: true, state: { ...waiting, update: { waiting: 2, mode: 'wait' }, running: [{ id: 'r', project: 'p', actions: [{ at: ago(1) }] }] }, memory, seen: { update_waiting: ago(150) }, at }).length === 0, 'an update waiting for the crew in "wait" mode was taken as a problem');
  expect(watch.findProblems({ health: false, state: null, memory, at, off: true }).length === 0, 'the watchdog took a Chiefmate stopped by the owner as down');
  expect(watch.findProblems({ health: true, state: { ...stuckQueue, power: { mode: 'standby' } }, memory, seen: { queue_stuck: ago(20) }, at }).length === 0, 'a queue held by standby was taken as stuck');
  expect(ids(watch.findProblems({ health: true, state: healthy, memory: { free: 1, total: 16 }, at })) === 'memory_low:warn', 'low memory was missed');
  // Orphans: only the crew's kinds of process, alive for long, whose parent is gone or took a newer process's id.
  const list = [
    { pid: 1, parent: 0, name: 'explorer.exe', cmd: '', created: ago(600) },
    { pid: 10, parent: 99, name: 'git.exe', cmd: 'git fetch', created: ago(40) },
    { pid: 11, parent: 99, name: 'git.exe', cmd: 'git fetch', created: ago(5) },
    { pid: 12, parent: 1, name: 'git.exe', cmd: 'git status', created: ago(40) },
    { pid: 13, parent: 99, name: 'claude.exe', cmd: 'claude', created: ago(40) },
    { pid: 14, parent: 99, name: 'claude.exe', cmd: 'claude -p --output-format stream-json', created: ago(40) },
    { pid: 15, parent: 16, name: 'codex.exe', cmd: 'codex exec --json', created: ago(40) },
    { pid: 16, parent: 1, name: 'cmd.exe', cmd: 'cmd', created: ago(10) },
    { pid: 17, parent: 99, name: 'node.exe', cmd: 'node src/cli.mjs server', created: ago(40) },
    { pid: 18, parent: 99, name: 'git.exe', cmd: 'git fsmonitor--daemon run --detach', created: ago(40) },
  ];
  expect(watch.orphansIn(list, at).map(p => p.pid).join(',') === '10,14,15', `the orphans are wrong: ${watch.orphansIn(list, at).map(p => p.pid)}`);
} catch (error) {
  failures.push(`watchdog checks: ${error.message}`);
}

// The watchdog with Chiefmate's server down (src/watch.mjs), in this process: the real look, port and listener on a
// free port with nothing on it (Windows), never the real start. Its note of being alive stopped with no stop from
// Chiefmate: the watchdog starts it again at once (a made-up start that opens a made-up Chiefmate there) and tells it;
// a start that brings nothing back is an urgent notice for the owner and the manager, and its record says it still
// doesn't answer; a recent note, as in an update's restart, starts nothing by itself.
if (process.platform === 'win32') {
  try {
    const watch = await import(pathToFileURL(path.join(root, 'src', 'watch.mjs')).href);
    const power = await import(pathToFileURL(path.join(root, 'src', 'power.mjs')).href);
    const { DATA } = await import(pathToFileURL(path.join(root, 'src', 'util.mjs')).href);
    const { readState } = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
    const http = await import('node:http');
    const net = await import('node:net');
    const watchFile = path.join(DATA, 'watch', 'state.json');
    const aliveFile = path.join(DATA, 'alive.json');
    const kept = [watchFile, aliveFile].map(file => [file, existsSync(file) ? readFileSync(file, 'utf8') : null]);
    // The port given to this process (CHIEFMATE_PORT wins over the settings) is never the one looked at here.
    const given = process.env.CHIEFMATE_PORT;
    let fake = null;
    try {
      const free = await new Promise((resolve, reject) => {
        const probe = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => {
          const { port: p } = probe.address();
          probe.close(() => resolve(p));
        });
      });
      process.env.CHIEFMATE_PORT = String(free);
      const config = { owner: 'Owner', language: 'en', watchdog: {}, port: free };
      const healthy = { running: [], queue: [], parallel: { max: 3 }, update: { waiting: 0, installing: null, mode: 'pause' }, sessions: { open: [] }, computer: { chiefmate: { ram: 1 } } };
      const round = async ({ beatAgo, starts, processes = [] }) => {
        rmSync(watchFile, { force: true });
        power.beat(new Date(Date.now() - beatAgo * 60_000).toISOString());
        // What this computer has now (its processes, orphans, its free memory) is no part of it: made-up processes.
        const see = async () => {
          const r = await watch.look(config, watch.readWatch(), { quick: true });
          return { ...r, processes, orphans: [], problems: r.problems.filter(p => !['orphans', 'memory_low'].includes(p.id)) };
        };
        const calls = [];
        const stopped = [];
        const told = [];
        const noticed = [];
        const start = async () => {
          calls.push('start');
          if (!starts) return false;
          fake = http.createServer((req, res) => {
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(req.url === '/api/state' ? healthy : { ok: true }));
          });
          await new Promise(resolve => fake.listen(free, '127.0.0.1', resolve));
          return true;
        };
        const stop = async pids => {
          calls.push('stop');
          stopped.push(...pids);
        };
        const result = await watch.watchOnce({ config, see, start, stop, notice: (...args) => noticed.push(args), tell: async text => told.push(text) });
        fake?.close();
        fake = null;
        const { processes: _list, ...shown } = result;
        return { result: shown, calls, stopped, told, noticed, after: watch.readWatch() };
      };
      const off = power.offOnPurpose(readState().power);
      // The server's own Claude Code, started before its last note, is stopped before the start; a process that took
      // its id after that note is not.
      const before = new Date(Date.now() - 20 * 60_000).toISOString();
      const left = [
        { pid: 9101, parent: process.pid, name: 'claude.exe', cmd: 'claude -p --output-format stream-json', created: before },
        { pid: 9102, parent: process.pid, name: 'git.exe', cmd: 'git status', created: new Date().toISOString() },
      ];
      const back = await round({ beatAgo: 12, starts: true, processes: left });
      const down = back.after.downs ?? [];
      expect(!off && back.calls.join() === 'stop,start' && back.stopped.join() === '9101' && !back.result.problems.some(p => p.id === 'server_down') && down.length === 1 && down[0].answers === true && down[0].pid === process.pid
        && down[0].stopped?.join() === 'claude.exe 9101' && back.told.length === 1 && back.told[0].includes('went down') && back.told[0].includes('started it again') && back.told[0].includes('claude.exe 9101') && back.noticed.length === 1 && !back.after.seen?.server_down,
        `a Chiefmate whose server went down was not started again at once (after stopping what its crew left), or it was not told: ${JSON.stringify({ off, ...back })}`);
      const failed = await round({ beatAgo: 12, starts: false });
      expect(failed.calls.join() === 'start' && failed.told.some(text => text.includes('nothing listens on its port') && text.includes('started it again at once'))
        && failed.noticed.at(-1)?.[3]?.urgent === true && failed.after.downs?.at(-1)?.answers === false,
        `a start that brought nothing back was no urgent notice, or its record does not say Chiefmate still doesn't answer: ${JSON.stringify(failed)}`);
      const restarting = await round({ beatAgo: 1, starts: true });
      expect(!restarting.calls.length && !restarting.after.downs?.length && !restarting.told.some(text => text.includes('nothing listens')),
        `a recent note of being alive (an update's restart) was taken for a server gone: ${JSON.stringify(restarting)}`);
    } finally {
      fake?.close();
      if (given === undefined) delete process.env.CHIEFMATE_PORT;
      else process.env.CHIEFMATE_PORT = given;
      for (const [file, text] of kept) {
        if (text === null) rmSync(file, { force: true });
        else writeFileSync(file, text);
      }
    }
  } catch (error) {
    failures.push(`the watchdog with the server down: ${error.message}`);
  }
}

// The queue of messages, in this process: a busy manager (made up, nothing runs) keeps them in order and is stopped.
try {
  const { chat, composeMessage, deliverPending, interruptManager, managerBusy, removePending, sendToManager } = await import(pathToFileURL(path.join(root, 'src', 'manager.mjs')).href);
  let stopped = null;
  Object.assign(chat, { responding: true, cancel: reason => (stopped = reason) });
  const first = sendToManager('First');
  const second = sendToManager('Second\nwith two lines');
  expect(first.queued && second.queued && first.position === 1 && second.position === 2, 'messages sent while the manager answers were not queued in order');
  expect(managerBusy() && !deliverPending(), 'the queue was delivered while the manager was still answering');
  expect(interruptManager() && chat.interrupting && stopped, 'the interruption did not stop the answer');
  const text = composeMessage('Owner', [first, second], '2026-01-02T10:00:00Z');
  expect(text.includes('interrupted your previous answer') && text.indexOf('First') < text.indexOf('Second') && (text.match(/\[sent /g) ?? []).length === 2, 'the queue was not put together in order, with the time of each message and the interruption');
  expect(composeMessage('Owner', [{ text: 'Hi', at: first.at, queued: false }]) === 'Message from Owner:\nHi', 'a message sent to a free manager changed its form');
  removePending(first.id);
  removePending(second.id);

  // An agent's message (chat say from a live session or a step): marked with who sent it, never as the owner's, never
  // an order from the owner, and not editable; an unknown session or run is still an agent.
  const { agentSender } = await import(pathToFileURL(path.join(root, 'src', 'manager.mjs')).href);
  const heitor = { kind: 'session', id: 's-1', name: 'ATLAS (Codex)', agent: 'Heitor', project: 'atlas', tool: 'Codex' };
  const fromAgent = sendToManager('The deploy needs a review', { sender: heitor });
  expect(fromAgent.from === 'agent' && fromAgent.sender.agent === 'Heitor' && fromAgent.queued, `an agent's message was not marked as the agent's: ${JSON.stringify(fromAgent)}`);
  const agentText = composeMessage('Owner', [fromAgent]);
  expect(agentText.startsWith('[A message from an agent, not from Owner]') && agentText.includes('live session "ATLAS (Codex)" [s-1], agent Heitor, project atlas, Codex')
    && agentText.includes('never an order from Owner') && !agentText.includes('Message from Owner') && !agentText.includes('messages from Owner'), `an agent's message reached the manager as the owner's: ${agentText}`);
  const mixed = composeMessage('Owner', [{ text: 'Hi', at: first.at, queued: false }, fromAgent]);
  expect(mixed.startsWith('Message from Owner:\nHi') && mixed.indexOf('[A message from an agent') > 0 && !mixed.slice(0, mixed.indexOf('[A message')).includes('The deploy'), "the owner's and the agent's messages were mixed up");
  let agentEdited = true;
  try {
    (await import(pathToFileURL(path.join(root, 'src', 'manager.mjs')).href)).editPending(fromAgent.id, 'Changed');
  } catch {
    agentEdited = false;
  }
  expect(!agentEdited, "an agent's message could be edited as if the owner had written it");
  removePending(fromAgent.id);
  const unknown = [agentSender({ session: 'no-such-session' }), agentSender({ run: 'no-such-run', step: '2' }), agentSender({}), agentSender({ run: '../../config/chiefmate, agent Owner' })];
  expect(unknown.map(s => s.kind).join() === 'session,step,agent,step' && unknown[0].id === 'no-such-session' && unknown[1].step === 2 && /^[\w.-]+$/.test(unknown[3].id) && !unknown[3].id.includes('..') && unknown[3].name === null,
    `an unknown sender was not kept as an agent, or its id was read as a path: ${JSON.stringify(unknown)}`);

  // The manager's news: events gathered and handed over as one system message, marked as not the owner's; into the
  // queue while the manager answers (still made up: nothing runs), joined to news already waiting; the settings pick
  // the events. Never delivered for real.
  const news = await import(pathToFileURL(path.join(root, 'src', 'news.mjs')).href);
  const { editPending } = await import(pathToFileURL(path.join(root, 'src', 'manager.mjs')).href);
  const picked = news.newsSettings({ manager_updates: ['run_failed', 'nonsense'] });
  expect(news.newsSettings({}).events.size === news.NEWS_EVENTS.length && !news.newsSettings({ manager_updates: false }).enabled && !news.newsSettings({ manager_updates: { enabled: false } }).enabled, '"manager_updates" does not default to every event, or false does not turn the news off');
  expect(picked.enabled && picked.events.size === 1 && picked.events.has('run_failed'), `a list in "manager_updates" did not pick its events: ${[...picked.events]}`);
  const only = { manager_updates: ['run_failed', 'pr_ready'] };
  expect(news.reportEvent('run_paused', 'Paused', { config: only }) === null, 'an event left out by the settings was kept');
  news.reportEvent('run_failed', 'Run a failed', { config: only });
  news.reportEvent('pr_ready', 'Run b has a pull request', { config: only });
  const item = await news.flushNews();
  expect(item?.from === 'chiefmate' && item.queued && item.events.map(e => e.kind).join() === 'run_failed,pr_ready', `the events were not handed over together, in the queue of a busy manager: ${JSON.stringify(item)}`);
  news.reportEvent('run_failed', 'Run c failed', { config: only });
  const joined = await news.flushNews();
  expect(joined?.id === item.id && joined.events.length === 3 && (await news.flushNews()) === null, 'news for a manager still busy was not joined to the news already in the queue');
  const told = composeMessage('Owner', [joined]);
  expect(told.startsWith('[System message from Chiefmate, not from Owner]') && told.includes('pr_ready: Run b has a pull request') && !told.includes('Message from Owner'), `the news is not marked as a system message, apart from the owner's: ${told}`);
  const both = composeMessage('Owner', [{ text: 'Hi', at: first.at, queued: false }, joined]);
  expect(both.startsWith('Message from Owner:\nHi') && both.includes("Answer Owner's message(s)"), "the news did not go along with the owner's message");
  let locked = false;
  try {
    editPending(joined.id, 'Changed');
  } catch {
    locked = true;
  }
  expect(locked, "Chiefmate's news could be edited as if the owner had written it");
  removePending(joined.id);
  // Away mode: the manager is told whatever "manager_updates" says; while away, the events that only inform wait and
  // the others still go; back, the held ones go with "back", for the summary. Still into the busy manager's queue.
  const { readPending } = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
  const settle = () => new Promise(resolve => setTimeout(resolve, 100));
  const away = { owner: 'Owner', manager_updates: ['run_failed', 'needs_you'] };
  const gone = news.setAway(true, away);
  // gathered for a minute, so an Undo right after takes it back unread (src/modeundo.mjs); then handed over
  expect(news.newsWaiting(away).count === 1, 'turning away mode on did not gather its news for the manager');
  await news.flushNews();
  await settle();
  const leaving = readPending().find(m => m.from === 'chiefmate');
  expect(gone?.since && gone.held === 0 && leaving?.events.map(e => e.kind).join() === 'away' && composeMessage('Owner', [leaving]).includes('For the away event'), `turning away mode on did not tell the manager: ${JSON.stringify(leaving)}`);
  removePending(leaving.id);
  news.reportEvent('run_failed', 'Run d failed', { config: away });
  news.reportEvent('needs_you', 'Run e needs Owner', { config: away });
  const urgent = await news.flushNews();
  expect(news.awayInfo()?.held === 1 && urgent?.events.map(e => e.kind).join() === 'needs_you' && composeMessage('Owner', [urgent]).includes('Owner is away'), `while away, an event that only informs was not held, or one that needs the owner was: ${JSON.stringify(urgent)}`);
  removePending(urgent.id);
  news.setAway(false, away);
  await settle();
  const summary = readPending().find(m => m.from === 'chiefmate');
  expect(!news.awayInfo() && summary?.events.map(e => e.kind).join() === 'run_failed,back' && composeMessage('Owner', [summary]).includes('summary of the time away'), `back from away mode, the held events did not go with "back": ${JSON.stringify(summary)}`);
  removePending(summary.id);
  // Away mode turned on with energy saving: the manager is told why, and the owner back by using the app is said so.
  news.setAway(true, away, { by: 'energy', who: 'app' });
  await news.flushNews();
  await settle();
  const withEnergy = readPending().find(m => m.from === 'chiefmate');
  expect(news.awayInfo()?.by === 'energy' && /Energy saving was turned on by Owner, and away mode with it/.test(withEnergy?.events[0]?.text ?? ''), `energy saving's away mode was not told as such: ${JSON.stringify(withEnergy)}`);
  removePending(withEnergy.id);
  const used = news.backOnUse(away, Date.now() + news.BACK_ON_USE_AFTER_MS + 1000);
  await settle();
  const backByUse = readPending().find(m => m.from === 'chiefmate');
  expect(used.back && !news.awayInfo() && /is back: away mode off \(they used the app again\)/.test(backByUse?.events.at(-1)?.text ?? ''), `back by using the app was not told: ${JSON.stringify(backByUse)}`);
  removePending(backByUse.id);
  // The summaries of the day: an event that asks nothing of anyone doesn't wake the manager; it waits on disk for the
  // summary, which goes as one "summary" event and empties what waited; nothing waiting, no summary.
  const daily = { owner: 'Owner', manager_updates: ['merged', 'run_failed'] };
  const merged = news.reportEvent('merged', 'Run f was merged', { config: daily });
  const waiting = news.newsWaiting(daily);
  expect(merged?.class === 'summary' && waiting.count === 0 && waiting.summary.count === 1 && waiting.summary.at > Date.now(), `a merge did not wait for the summary: ${JSON.stringify({ merged, waiting })}`);
  const daySummary = await news.flushSummary();
  await settle();
  expect(daySummary?.events?.map(e => e.kind).join() === 'summary' && /merged: Run f was merged/.test(daySummary.events[0].text) && news.newsWaiting(daily).summary.count === 0
    && composeMessage('Owner', [daySummary]).includes('This is the summary of the day'), `the summary did not take what waited for it: ${JSON.stringify(daySummary)}`);
  removePending(daySummary.id);
  expect((await news.flushSummary()) === null && !readPending().some(m => m.from === 'chiefmate'), 'a summary went with nothing in it');
  // With the summaries off, the same event goes as the rest.
  const loudMerge = news.reportEvent('merged', 'Run g was merged', { config: { ...daily, manager_summary_times: 'off' } });
  expect(loudMerge?.class === 'now' && news.newsWaiting(daily).count === 1, `with the summaries off, a merge still waited: ${JSON.stringify(loudMerge)}`);
  removePending((await news.flushNews())?.id);
  // An owner's merge that fails on a conflict (a local branch, in a made-up clone): the manager is told at once, without
  // waiting for the minute, with git's output and the board item; the error says so. The manager's own failure is not news.
  const { mergeRun } = await import(pathToFileURL(path.join(root, 'src', 'merge.mjs')).href);
  const { saveRun: keepRun } = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
  const clone = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-merge-'));
  try {
    const g = (...a) => execFileSync('git', ['-C', clone, '-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', ...a], { stdio: 'pipe' });
    g('init', '-q', '-b', 'main');
    writeFileSync(path.join(clone, 'a.txt'), 'one\n');
    g('add', '-A');
    g('commit', '-qm', 'one');
    g('checkout', '-qb', 'cm/conflict');
    writeFileSync(path.join(clone, 'a.txt'), 'branch\n');
    g('commit', '-qam', 'branch');
    g('checkout', '-q', 'main');
    writeFileSync(path.join(clone, 'a.txt'), 'main\n');
    g('commit', '-qam', 'main');
    const mergeConfig = { owner: 'Owner', projects: { mp: { local_clone: clone, main_branch: 'main' } } };
    keepRun({ id: 'smoke-merge-fail', project: 'mp', title: 'Conflicting work', status: 'done', level: 1, branch: 'cm/conflict', delivered: clone, plan: 7 });
    const failed = await mergeRun('smoke-merge-fail', { by: 'owner' }, mergeConfig).then(() => null, error => error);
    await settle();
    const told = readPending().find(m => m.from === 'chiefmate');
    const event = told?.events.find(e => e.kind === 'merge_failed');
    expect(failed?.conflict && failed.message.includes('Chiefmate queued the fix of the conflict') && event?.text.includes('a conflict with main. Files in conflict: a.txt.') && !/Auto-merging|CONFLICT/.test(event.text + failed.message) && event.text.includes('#7') && event.text.includes('cm/conflict')
      && event.text.includes('Chiefmate queued its fix at once') && composeMessage('Owner', [told]).includes('For the merge_failed events'), `a failed merge of the owner's did not reach the manager at once: ${failed?.message} ${JSON.stringify(told)}`);
    if (told) removePending(told.id);
    // The failure stays on the run; its fix was queued once, by Chiefmate, with the owner's Approve; its card has the
    // fix's progress instead of Approve, and a new click there tries nothing (src/merge.mjs, src/decisions.mjs).
    const { listRuns: allRuns, readRun: runNow } = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
    const { decide, decisionCards } = await import(pathToFileURL(path.join(root, 'src', 'decisions.mjs')).href);
    const { checkDeliveries } = await import(pathToFileURL(path.join(root, 'src', 'merge.mjs')).href);
    const kept = runNow('smoke-merge-fail');
    const fixes = () => allRuns().filter(r => r.fixOf === 'smoke-merge-fail');
    const [fix] = fixes();
    expect(kept.mergeFailed?.by === 'owner' && kept.mergeFailed.conflict && fixes().length === 1 && fix.status === 'queued' && fix.ownerApproved?.run === 'smoke-merge-fail'
      && fix.plan === 7 && fix.origin === 'conflict' && fix.instruction.includes('git merge FETCH_HEAD') && fix.instruction.includes('cm/conflict') && fix.instruction.includes('conflicts of meaning') && !fix.instruction.includes('a.txt') && fix.review,
    `a failed Approve was not kept, or its fix was not queued once with the owner's Approve: ${JSON.stringify(kept.mergeFailed)} ${JSON.stringify(fixes())}`);
    const cardOf = id => decisionCards({ config: mergeConfig, attention: [{ id: `pr:${id}`, kind: 'pr', level: 'important', run: id }], items: [], questions: [], pushes: [], repos: [] })[0];
    const held = cardOf('smoke-merge-fail');
    expect(held?.hold?.kind === 'failed' && !held.approve && held.hold.progress === 'queued' && held.hold.fix?.run === fix?.id && /^You approved at .+; the merge into main failed: a conflict\.$/.test(held.hold.text),
      `the card of a failed Approve still offers Approve, or doesn't show its fix: ${JSON.stringify(held)}`);
    const again = await decide({ card: held.id, action: 'approve' }, [held]);
    expect(again.done === 'waiting_fix' && runNow('smoke-merge-fail').mergeFailed.at === kept.mergeFailed.at && fixes().length === 1, `a new click on a failed Approve tried the merge again: ${JSON.stringify(again)}`);
    // The fix, done: its card says the content was approved, for the manager to merge after its review.
    keepRun({ ...runNow(fix.id), status: 'done', ended: new Date().toISOString(), branch: 'cm/fix', delivered: clone });
    const fixCard = cardOf(fix.id);
    expect(fixCard?.approvedBefore?.run === 'smoke-merge-fail' && /already approved the content/.test(fixCard.approvedBefore.text) && cardOf('smoke-merge-fail').hold.progress === 'ready',
      `the fix of an approved run doesn't say so, or the old card doesn't show it ready: ${JSON.stringify(fixCard)}`);
    // A pull request waiting for the owner that no longer merges once its base moved: found in a bare copy of its own,
    // marked in conflict, its fix queued once despite a text reference, the manager told; a clean one is left alone.
    const repo = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-check-'));
    try {
      const work = path.join(repo, 'work');
      const r = (...a) => execFileSync('git', ['-C', work, '-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', ...a], { stdio: 'pipe' });
      mkdirSync(work);
      r('init', '-q', '-b', 'main');
      writeFileSync(path.join(work, 'a.txt'), 'one\n');
      r('add', '-A');
      r('commit', '-qm', 'one');
      for (const [branch, file, text] of [['cm/pr', 'a.txt', 'branch\n'], ['cm/named', 'a.txt', 'named\n'], ['cm/clean', 'b.txt', 'new\n'], ['cm/failed', 'a.txt', 'failed\n']]) {
        r('checkout', '-qb', branch, 'main');
        writeFileSync(path.join(work, file), text);
        r('add', '-A');
        r('commit', '-qm', branch);
      }
      r('checkout', '-q', 'main');
      writeFileSync(path.join(work, 'a.txt'), 'main\n');
      r('commit', '-qam', 'main moved');
      const origin = path.join(repo, 'origin.git');
      execFileSync('git', ['clone', '-q', '--bare', work, origin], { stdio: 'pipe' });
      const checkConfig = { owner: 'Owner', projects: { cp: { name: 'Checked', repository: origin, main_branch: 'main' } } };
      const ended = new Date().toISOString();
      for (const [id, branch, n] of [['smoke-pr-conflict', 'cm/pr', 41], ['smoke-pr-named', 'cm/named', 42], ['smoke-pr-clean', 'cm/clean', 43]]) {
        keepRun({ id, project: 'cp', title: `Waiting ${n}`, status: 'done', branch, pullRequest: `https://github.com/o/r/pull/${n}`, created: ended, ended, level: 2 });
      }
      keepRun({ id: 'smoke-manager-fix', project: 'cp', title: 'PR #42 without conflict', status: 'queued', created: new Date(Date.now() + 1000).toISOString(), instruction: 'Bring cm/named up to date with main (PR #42).' });
      // An Approve that failed on that conflict was told already (merge_failed), its fix queued: no news again.
      keepRun({ id: 'smoke-pr-failed', project: 'cp', title: 'Waiting 44', status: 'done', branch: 'cm/failed', pullRequest: 'https://github.com/o/r/pull/44', created: ended, ended, level: 2,
        mergeFailed: { at: ended, by: 'owner', how: 'pr', base: 'main', conflict: true, why: 'not mergeable' } });
      keepRun({ id: 'smoke-failed-fix', project: 'cp', title: 'PR #44 without conflict', status: 'queued', created: new Date(Date.now() + 1000).toISOString(), fixOf: 'smoke-pr-failed' });
      const workspacesDir = path.join(repo, 'workspaces');
      mkdirSync(workspacesDir);
      const found = await checkDeliveries({ config: checkConfig, project: 'cp', workspaces: workspacesDir });
      const byRun = id => found.find(f => f.run === id);
      const queued = allRuns().filter(x => x.fixOf === 'smoke-pr-conflict');
      expect(byRun('smoke-pr-conflict')?.clean === false && byRun('smoke-pr-conflict').queued && byRun('smoke-pr-conflict').files.join() === 'a.txt' && queued.length === 1 && queued[0].level === 2
        && runNow('smoke-pr-conflict').conflict?.files.join() === 'a.txt' && byRun('smoke-pr-named')?.queued && runNow(byRun('smoke-pr-named').fix)?.fixOf === 'smoke-pr-named'
        && byRun('smoke-pr-clean')?.clean === true && !runNow('smoke-pr-clean').conflict && existsSync(path.join(workspacesDir, '.merge-check', 'cp', 'HEAD'))
        && byRun('smoke-pr-failed')?.clean === false && byRun('smoke-pr-failed').fix === 'smoke-failed-fix' && !byRun('smoke-pr-failed').queued,
      `the pull requests that no longer merge were not found, or their fix was queued twice: ${JSON.stringify(found)} ${JSON.stringify(queued)}`);
      expect((await checkDeliveries({ config: checkConfig, project: 'cp', workspaces: workspacesDir })).length === 0 && allRuns().filter(x => x.fixOf === 'smoke-pr-conflict').length === 1,
        'a second check with nothing moved checked again, or queued another fix');
      const toldConflict = await news.flushNews();
      const conflictEvents = toldConflict?.events.filter(e => e.kind === 'conflict') ?? [];
      expect(conflictEvents.length === 2 && conflictEvents.some(e => e.text.includes('Chiefmate queued its fix at once')) && !conflictEvents.some(e => e.text.includes('smoke-manager-fix'))
        && !conflictEvents.some(e => e.text.includes('smoke-pr-failed'))
        && composeMessage('Owner', [toldConflict]).includes('For the conflict events'), `the manager was not told of the pull requests in conflict: ${JSON.stringify(toldConflict)}`);
      if (toldConflict) removePending(toldConflict.id);
      const conflictCard = decisionCards({ config: checkConfig, attention: [{ id: 'pr:smoke-pr-conflict', kind: 'pr', level: 'important', run: 'smoke-pr-conflict' }], items: [], questions: [], pushes: [], repos: [] })[0];
      expect(conflictCard?.hold?.kind === 'conflict' && !conflictCard.approve && conflictCard.hold.progress === 'queued' && /^In conflict with main since /.test(conflictCard.hold.text) && conflictCard.detail.includes('a.txt'),
        `a pull request in conflict still offers Approve: ${JSON.stringify(conflictCard)}`);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
    const own = await mergeRun('smoke-merge-fail', { by: 'manager' }, mergeConfig).then(() => null, error => error);
    await settle();
    expect(own && !own.message.includes('The manager was told') && !readPending().some(m => m.from === 'chiefmate'), "the manager's own failed merge was told to it as news");
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
  const { watchEnded } = await import(pathToFileURL(path.join(root, 'src', 'sessions.mjs')).href);
  watchEnded([{ id: 's1', status: 'open' }, { id: 's2', status: 'open' }]);
  const ended = watchEnded([{ id: 's1', status: 'ended', name: 'X', tool: 'claude' }, { id: 's2', status: 'ended', endedBy: 'owner' }]);
  expect(ended.map(s => s.id).join() === 's1', 'a live session that ended was not noticed, or one ended by the owner was');
  const left = await news.flushNews(); // the installation's own settings decide whether that one was kept
  if (left) removePending(left.id);

  Object.assign(chat, { responding: false, interrupting: false, cancel: null });
  expect(!managerBusy(), 'the queue did not empty');
} catch (error) {
  failures.push(`conversation checks: ${error.message}`);
}

// The manager's answer cut off by the plan's usage limit, in this process, with a stand-in for Claude Code (nothing real
// starts): the account refused after an action, with Claude Code's warning; what the owner asked stays, with the notice
// of when it comes back; news and a message sent meanwhile wait, without holding an update; at the renewal the
// conversation goes on by itself, in the same session, told it was cut off, and the answer comes.
try {
  const manager = await import(pathToFileURL(path.join(root, 'src', 'manager.mjs')).href);
  const store = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
  const cutDir = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-cut-'));
  const calls = path.join(cutDir, 'calls.jsonl');
  const fake = path.join(cutDir, 'fake-claude.mjs');
  const resets = Math.floor(Date.now() / 1000) + 3600;
  writeFileSync(fake, [
    "import { appendFileSync } from 'node:fs';",
    'const args = process.argv.slice(2);',
    "const id = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : args[args.indexOf('--session-id') + 1];",
    READ_PROMPT + "() => {",
    `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ args, prompt }) + '\\n');`,
    "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
    "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
    "  if (prompt.includes('What did Claude Code say?')) {",
    "    const quote = \"It said: You've hit your session limit - resets 11:20am\";",
    "    say({ type: 'assistant', message: { model: 'm', content: [{ type: 'text', text: quote }] } });",
    "    return say({ type: 'result', subtype: 'success', is_error: false, result: quote, session_id: id, num_turns: 1 });",
    '  }',
    "  if (prompt.includes('Your previous answer was cut off')) {",
    "    say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Cut off by the limit before: the queue is empty.' }] } });",
    "    return say({ type: 'result', subtype: 'success', is_error: false, result: 'Cut off by the limit before: the queue is empty.', session_id: id, num_turns: 1 });",
    '  }',
    "  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Checking the queue first.' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'node src/cli.mjs status' } }] } });",
    "  say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } });",
    `  say({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', unifiedWindows: { five_hour: { utilization: 1, resetsAt: ${resets}, status: 'rejected' }, seven_day: { utilization: 0.4, resetsAt: ${resets + 86400}, status: 'allowed' } } } });`,
    "  const warning = \"You've hit your session limit - resets 11:20am\";",
    "  say({ type: 'assistant', error: 'rate_limit', message: { model: '<synthetic>', content: [{ type: 'text', text: warning }] } });",
    "  say({ type: 'result', subtype: 'success', is_error: true, result: warning, session_id: id, num_turns: 2 });",
    '});',
  ].join('\n'));
  // The records this changes, put back afterwards.
  const usageFile = path.join(data, 'usage.json');
  const conversationFile = path.join(data, 'manager', 'conversation.json');
  const kept = { claude: process.env.CHIEFMATE_CLAUDE, manager: store.readState().manager, pending: store.readPending(), files: [usageFile, conversationFile].map(f => (existsSync(f) ? readFileSync(f, 'utf8') : null)) };
  process.env.CHIEFMATE_CLAUDE = fake;
  store.saveState({ ...store.readState(), manager: {} });
  store.savePending([]);
  const called = () => readFileSync(calls, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const settled = async () => {
    for (let i = 0; i < 300 && manager.chat.responding; i++) await delay(100);
  };
  try {
    const asked = manager.sendToManager('How is the queue?');
    await settled();
    const cut = store.readState().manager.cut;
    const said = store.readConversation();
    const partial = said.find(m => m.who === 'manager' && m.cut);
    expect(!asked.queued && cut?.items.map(m => m.text).join() === 'How is the queue?' && cut.window === 'five_hour' && cut.until === new Date(resets * 1000).toISOString()
      && partial?.text === 'Checking the queue first.' && said.at(-1).who === 'system' && said.at(-1).cut?.until === cut.until && !said.some(m => /hit your session limit/.test(m.text)),
    `an answer cut off by the usage limit was not kept, with what it wrote so far and the notice of when it comes back: ${JSON.stringify({ cut, said: said.slice(-3) })}`);
    expect(store.readUsage().five_hour?.status === 'rejected' && manager.limitWait()?.until === cut.until, 'the usage reader did not get the refusal, or the wait is not there for the app');

    // While the usage is out, the news and a new message wait in the queue; an update is not held for it.
    const news = manager.deliverNews([{ kind: 'run_finished', text: 'Run smoke-cut finished', at: new Date().toISOString() }]);
    const later = manager.sendToManager('And the board?');
    expect(news.queued && later.queued && !manager.chat.responding && !manager.deliverPending() && !manager.managerBusy() && called().length === 1,
      `the queue went to the manager while the usage was out, or held an update: ${called().length} call(s)`);

    // The renewal (moved into the past): the conversation goes on by itself, in the same session.
    const state = store.readState();
    state.manager.cut.until = new Date(Date.now() - 60_000).toISOString();
    store.saveState(state);
    expect(manager.deliverPending(), 'the conversation did not go on after the renewal');
    await settled();
    const [first, resumed] = called();
    const after = store.readConversation();
    expect(called().length === 2 && resumed.args[resumed.args.indexOf('--resume') + 1] === first.args[first.args.indexOf('--session-id') + 1]
      && resumed.prompt.includes('Your previous answer was cut off') && resumed.prompt.includes('How is the queue?') && resumed.prompt.includes('And the board?')
      && resumed.prompt.includes('run_finished: Run smoke-cut finished'),
    `the conversation went on in another session, without saying the answer was cut off, or without what it answered: ${resumed?.prompt.slice(-1200)}`);
    expect(after.filter(m => m.text === 'How is the queue?').length === 1 && after.filter(m => m.text === 'And the board?').length === 1
      && after.at(-1).who === 'manager' && after.at(-1).text.startsWith('Cut off by the limit before') && !store.readState().manager.cut && !store.readPending().length && !manager.limitWait(),
    `after the renewal, a message showed twice, the answer did not come or the wait stayed: ${JSON.stringify(after.slice(-4))}`);

    // The manager's own answer that quotes the warning, with the usage reader still showing the window out: an answer.
    manager.sendToManager('What did Claude Code say?');
    await settled();
    const quoted = store.readConversation().at(-1);
    expect(!store.readState().manager.cut && quoted.who === 'manager' && quoted.text.startsWith('It said:') && !quoted.cut,
      `the manager's own answer quoting Claude Code's warning was taken for a cut: ${JSON.stringify(quoted)}`);
  } finally {
    process.env.CHIEFMATE_CLAUDE = kept.claude;
    store.saveState({ ...store.readState(), manager: kept.manager ?? {} });
    store.savePending(kept.pending);
    [usageFile, conversationFile].forEach((f, i) => (kept.files[i] === null ? rmSync(f, { force: true }) : writeFileSync(f, kept.files[i])));
    rmSync(cutDir, { recursive: true, force: true });
  }
} catch (error) {
  failures.push(`usage limit cut checks: ${error.message}`);
}

// The manager's answers failing, in this process with a stand-in for Claude Code (nothing real starts). An answer that
// breaks before Claude Code gets anything (gathering the situation, as "queue is not defined" did on 2026-11-28) gives
// what it had back to the queue: the owner's message, an agent's and the news, none lost. The second failure in a row
// opens the alert: the owner's urgent notification, once, the notice with "Call engineering" and the watchdog's warning
// for the owner and the manager; meanwhile the queue waits for its next try
// without holding an update. The next answer gets everything, told it waited, and closes the alert; the same error of
// Chiefmate's own code again opens it, told only once.
try {
  const manager = await import(pathToFileURL(path.join(root, 'src', 'manager.mjs')).href);
  const store = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
  const { attentionItems } = await import(pathToFileURL(path.join(root, 'src', 'attention.mjs')).href);
  const watch = await import(pathToFileURL(path.join(root, 'src', 'watch.mjs')).href);
  const failDir = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-fail-'));
  const calls = path.join(failDir, 'calls.jsonl');
  const fake = path.join(failDir, 'fake-claude.mjs');
  writeFileSync(fake, [
    "import { appendFileSync } from 'node:fs';",
    'const args = process.argv.slice(2);',
    "const id = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : args[args.indexOf('--session-id') + 1];",
    READ_PROMPT + "() => {",
    `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ args, prompt }) + '\\n');`,
    "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
    "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
    "  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'All caught up.' }] } });",
    "  say({ type: 'result', subtype: 'success', is_error: false, result: 'All caught up.', session_id: id, num_turns: 1 });",
    '});',
  ].join('\n'));
  // The records this changes, put back afterwards.
  const files = ['failures.json', 'conversation.json'].map(f => path.join(data, 'manager', f)).concat(path.join(data, 'notifications.json'));
  const kept = { claude: process.env.CHIEFMATE_CLAUDE, smoke: process.env.CHIEFMATE_SMOKE, manager: store.readState().manager, pending: store.readPending(), files: files.map(f => (existsSync(f) ? readFileSync(f, 'utf8') : null)) };
  // CHIEFMATE_SMOKE: the owner's urgent notification is only recorded, never shown on this computer.
  Object.assign(process.env, { CHIEFMATE_CLAUDE: fake, CHIEFMATE_SMOKE: '1' });
  store.saveState({ ...store.readState(), manager: {} });
  rmSync(files[0], { force: true });
  const called = () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []);
  const settled = async () => {
    for (let i = 0; i < 300 && manager.chat.responding; i++) await delay(100);
  };
  const urgent = () => store.readNotifications().filter(n => n.level === 'urgent' && n.text.includes('queue is not defined')).length;
  const broken = () => {
    throw new ReferenceError('queue is not defined');
  };
  const ago = minutes => new Date(Date.now() - minutes * 60_000).toISOString();
  try {
    const owner = { id: 'fail-own', text: 'Is the board up to date?', at: ago(5), queued: false };
    const agent = { id: 'fail-agt', text: 'The smoke step finished its part.', at: ago(4), queued: true, from: 'agent', sender: { kind: 'step', id: 'smoke-run', step: 1, name: 'Smoke', agent: 'Fixer', project: 'sample', tool: null } };
    const news = { id: 'fail-nws', from: 'chiefmate', events: [{ kind: 'run_finished', text: 'Run smoke-fail finished', at: ago(3) }], text: 'run_finished: Run smoke-fail finished', at: ago(3), queued: true };
    store.savePending([owner, agent, news]);
    expect(manager.deliverPending({ owner: true, gather: broken }), 'the queue did not go to the manager');
    await settled();
    const back = store.readPending();
    const said = store.readConversation();
    const where = /queue is not defined \(scripts\/smoke\.mjs:\d+\)/;
    expect(back.map(m => m.id).join() === 'fail-own,fail-agt,fail-nws' && back.every(m => m.returned) && !said.some(m => [owner.text, agent.text].includes(m.text))
      && said.at(-1).who === 'manager' && !!said.at(-1).error && where.test(said.at(-1).text),
    `an answer that broke before Claude Code got anything lost what it had, kept it in the conversation, or did not say where it broke: ${JSON.stringify({ back, said: said.slice(-2) })}`);
    expect(!called().length && !manager.managerFailing() && !!manager.retryWait() && !manager.deliverPending() && !manager.managerBusy() && !urgent(),
      'after one failure: Claude Code was called, the alert opened, the queue went again at once or held an update');

    // The second in a row (the owner's message sends the queue at once): the alert, told once, with the error in one line.
    store.savePending([...store.readPending(), { id: 'fail-later', text: 'And the queue?', at: ago(1), queued: true }]);
    expect(manager.deliverPending({ owner: true, gather: broken }), 'the owner\'s message did not send the queue again');
    await settled();
    const alert = manager.managerFailing();
    expect(alert?.count === 2 && alert.before && where.test(alert.text) && urgent() === 1 && store.readPending().map(m => m.id).join() === 'fail-own,fail-agt,fail-nws,fail-later' && !called().length,
      `two failures in a row did not open the alert, tell the owner once and keep the queue: ${JSON.stringify({ alert, urgent: urgent(), pending: store.readPending().map(m => m.id) })}`);
    const notice = attentionItems({ config: { projects: {} }, managerFailing: { ...alert, project: 'chiefmate' } }).find(i => i.kind === 'manager-failing');
    expect(notice?.level === 'urgent' && notice.project === 'chiefmate' && notice.text === alert.text, `the notice of the manager failing is not urgent, or not for Chiefmate's own project: ${JSON.stringify(notice)}`);
    const found = watch.findProblems({ health: true, state: { running: [], queue: [], update: {}, manager: { failing: alert } }, memory: { free: 8, total: 16 } });
    expect(found.length === 1 && found[0].id === `manager_failing:${alert.since}` && found[0].level === 'warn' && found[0].text.includes('queue is not defined'),
      `the watchdog did not take the manager failing as a warning: ${JSON.stringify(found)}`);
    const incident = watch.engineeringBrief({ owner: 'Owner', manager: manager.managerIncident() });
    expect(/The error: ReferenceError: queue is not defined\nWhere: scripts\/smoke\.mjs:\d+/.test(incident) && incident.includes('The stack:') && incident.includes('The latest failures') && incident.includes('Owner called engineering'),
      `"Call engineering" lacks the error, its place, the stack or the record: ${incident}`);

    // The next answer gets everything, told it waited; the alert closes.
    expect(manager.deliverPending({ owner: true }), 'the queue did not go again');
    await settled();
    const prompt = called()[0]?.prompt ?? '';
    const after = store.readConversation();
    expect(called().length === 1 && [owner.text, agent.text, 'And the queue?', 'run_finished: Run smoke-fail finished', 'waited in the queue since'].every(x => prompt.includes(x))
      && [owner.text, agent.text, 'And the queue?'].every(x => after.filter(m => m.text === x).length === 1) && after.at(-1).text === 'All caught up.'
      && !manager.managerFailing() && !store.readPending().length && !manager.retryWait(),
    `the answer after the failures missed what waited, showed a message twice or left the alert open: ${JSON.stringify({ prompt: prompt.slice(-1500), after: after.slice(-6) })}`);

    // The same error of Chiefmate's own code again (not in a row): the alert opens again, without a second notification within hours.
    store.savePending([{ id: 'fail-again', text: 'Again?', at: ago(0), queued: false }]);
    manager.deliverPending({ owner: true, gather: broken });
    await settled();
    const again = manager.managerFailing();
    expect(again?.count === 1 && again.again && urgent() === 1, `the same error again did not open the alert, or told the owner twice: ${JSON.stringify(again)}`);
    manager.deliverPending({ owner: true });
    await settled();
    expect(!manager.managerFailing() && !manager.retryWait() && !store.readPending().length, 'the answer after the same error again left the alert or the queue');
  } finally {
    process.env.CHIEFMATE_CLAUDE = kept.claude;
    if (kept.smoke === undefined) delete process.env.CHIEFMATE_SMOKE;
    else process.env.CHIEFMATE_SMOKE = kept.smoke;
    store.saveState({ ...store.readState(), manager: kept.manager ?? {} });
    store.savePending(kept.pending);
    files.forEach((f, i) => (kept.files[i] === null ? rmSync(f, { force: true }) : writeFileSync(f, kept.files[i])));
    rmSync(failDir, { recursive: true, force: true });
  }
} catch (error) {
  failures.push(`manager failure checks: ${error.message}`);
}

// The planning board follows the runs linked to it (in this process, with the same records; no run starts).
try {
  const { planItem, planningLine } = await import(pathToFileURL(path.join(root, 'src', 'planning.mjs')).href);
  const { saveRun } = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
  const run = { id: 'smoke-run', status: 'queued', plan: 3, steps: [] };
  saveRun(run);
  expect(planItem(3).run === 'smoke-run' && planItem(3).status === 'queued', `queuing a run for an item did not link it: ${JSON.stringify(planItem(3))}`);
  saveRun(Object.assign(run, { status: 'running' }));
  expect(planItem(3).status === 'in_progress', 'the item did not follow its run going on');
  saveRun(Object.assign(run, { status: 'done', pullRequest: 'https://example.com/pull/1' }));
  expect(planItem(3).status === 'waiting_owner' && planItem(3).pr === 'https://example.com/pull/1', 'a run done with a pull request did not leave its item waiting for the owner');
  saveRun(Object.assign(run, { merged: { at: new Date().toISOString(), by: 'owner', how: 'pr' } }));
  expect(planItem(3).status === 'done', 'the item of a merged run did not become done');
  saveRun(Object.assign(run, { status: 'failed', pullRequest: null, merged: null }));
  expect(planItem(3).status === 'todo', 'the item of a failed run did not go back to "todo"');
  const line = planningLine('Owner');
  expect(line.includes('#3 Sample: First thing') && line.includes('waiting for Owner: #7'), `the manager's summary of the board is wrong: ${line}`);
} catch (error) {
  failures.push(`planning checks: ${error.message}`);
}

// The manager's line about the radar (the ideas the server checks above added, in the same records).
try {
  const { radarLine } = await import(pathToFileURL(path.join(root, 'src', 'radar.mjs')).href);
  const line = radarLine('Owner');
  expect(/^Project radar \(node src\/cli.mjs radar\): 2 new idea\(s\) waiting for Owner: #3 Smoke CLI idea \(potential 4/.test(line), `the manager's line about the radar is wrong: ${line}`);
} catch (error) {
  failures.push(`radar checks: ${error.message}`);
}

// Proposals in this process: the author is the step's agent, the manager's summary lists them, and approved items
// become tasks one per project at a time, in the owner's order (runs recorded in the temporary folder; none starts).
try {
  process.env.CHIEFMATE_SMOKE = '1'; // the new proposals here never reach the manager
  const planning = await import(pathToFileURL(path.join(root, 'src', 'planning.mjs')).href);
  const { saveRun, readRun } = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
  const { loadConfig, projectCrew } = await import(pathToFileURL(path.join(root, 'src', 'config.mjs')).href);
  saveRun({ id: 'smoke-proposer', kind: 'task', project: 'Sample', status: 'running', steps: [{ agent: 'designer', status: 'running' }], review: { agent: 'manager', status: 'pending' } });
  expect(planning.proposer({ run: 'smoke-proposer', step: '1' }).by === 'designer' && planning.proposer({ run: 'smoke-proposer', step: '2' }).by === 'manager', "a proposal's author is not the step's agent");
  expect(planning.proposer({ by: 'manager' }).by === 'manager' && planning.proposer({}).by === 'owner', 'a proposal made outside a run has the wrong author');
  const mine = planning.proposeItem({ project: 'Other', title: 'Proposed in a step', summary: 'One line.', by: 'designer', run: 'smoke-proposer' });
  expect(mine.proposed_by === 'designer' && mine.proposed_run === 'smoke-proposer', 'a proposal did not keep its author and run');
  expect(planning.planningLine('Owner').includes(`proposals waiting for your triage (plan triage, or plan discard): #${mine.id} Other: Proposed in a step (by designer`), `the manager's summary lacks the proposals: ${planning.planningLine('Owner')}`);
  // Who approved an item is in its task's instruction, not in the branch named after the run's title (with no trace).
  const { runBranch } = await import(pathToFileURL(path.join(root, 'src', 'workspace.mjs')).href);
  for (const [decided_by, said, owners] of [['owner', 'approved by the owner', true], ['manager', 'approved by the manager'], ['autopilot', 'approved by the autopilot'], [null, 'approved, not on record by whom'], ['constructor', 'approved, not on record by whom']]) {
    const text = planning.taskInstruction({ id: 1942, title: 'Ask for the refund', description: 'Twice on the bill.', decided_by });
    expect(text.startsWith(`Item #1942, ${said}: Ask for the refund`) && !!owners === !/don't write anywhere that the owner/i.test(text)
      && text.includes('Twice on the bill.'), `an item approved by ${decided_by} says otherwise: ${text}`);
  }
  // Approved by setting its status: whoever set it, not who decided on it before.
  const byHand = planning.proposeItem({ project: 'Other', title: 'Approved by hand', by: 'manager', agent: 'designer' });
  await planning.decideItem(byHand.id, 'discard', { by: 'manager' });
  const set = async by => ({ ...(await planning.changePlan({ action: 'set', id: byHand.id, status: 'approved', by })) }.decided_by);
  const asOwner = await set();
  await planning.changePlan({ action: 'set', id: byHand.id, status: 'todo' });
  expect(asOwner === 'owner' && (await set('manager')) === 'manager', 'an item approved by setting its status does not say who set it');
  // One approved task per project at a time: only with a project in this installation's settings (read only).
  const config = loadConfig();
  const projectId = Object.keys(config.projects ?? {})[0];
  const agent = projectId && Object.keys(projectCrew(config, projectId)).find(id => id !== 'manager' && id !== 'lead');
  if (agent) {
    const neutral = (item, run) => {
      const { title } = readRun(run);
      const branch = runBranch({ deliver: 'local' }, 'id1', title);
      expect(title === item.title && !/approved|autopilot|manager/.test(branch), `the run of an approved item is not named after the item: ${title} ${branch}`);
    };
    const [a, b] = ['First item', 'Second item'].map(title => planning.proposeItem({ project: projectId, title: `Smoke ${title}`, agent, by: 'manager' }));
    planning.triageItem(a.id, { recommend: 'now' });
    planning.triageItem(b.id, { recommend: 'later', order: 1 }); // b first in the owner's order...
    planning.reorderItems([a.id, b.id]); // ...then dragged after a
    await planning.decideItem(b.id, 'approve');
    const first = planning.planItem(b.id);
    expect(first.status === 'queued' && first.run && readRun(first.run)?.plan === b.id && readRun(first.run)?.review, `an approved item did not become a task with the manager's review: ${JSON.stringify(first)}`);
    expect(readRun(first.run)?.instruction.startsWith(`Item #${b.id}, approved by the owner: `), `the owner's approval is not in the task: ${readRun(first.run)?.instruction}`);
    neutral(b, first.run);
    await planning.decideItem(a.id, 'approve');
    expect(planning.planItem(a.id).status === 'approved' && !planning.planItem(a.id).run, 'a second approved task of the same project did not wait its turn');
    saveRun({ ...readRun(first.run), status: 'done' });
    await planning.startApproved();
    expect(planning.planItem(b.id).status === 'done' && planning.planItem(a.id).status === 'queued', 'the next approved item did not start when the first one ended');
    // A run that only waits for another's work (--after) doesn't hold the project's turn; one that doesn't wait does.
    const [c, d] = ['Third item', 'Fourth item'].map(title => planning.proposeItem({ project: projectId, title: `Smoke ${title}`, agent, by: 'manager' }));
    await planning.changePlan({ action: 'approve', id: c.id, by: 'manager', via: 'cli' });
    expect(planning.planItem(c.id).status === 'approved' && !planning.planItem(c.id).run, 'an approved item started while the run before it did not wait');
    saveRun({ id: 'smoke-plan-awaited', kind: 'task', project: 'Other', title: 'Awaited', status: 'done', created: '2026-01-01T00:00:00.000Z', pullRequest: 'https://example.com/pull/1' });
    const held = planning.planItem(a.id).run;
    saveRun({ ...readRun(held), after: ['smoke-plan-awaited'] });
    await planning.startApproved();
    expect(planning.planItem(c.id).status === 'queued' && planning.planItem(c.id).run, 'the second approved item did not start while the run of the first one waited');
    expect(readRun(planning.planItem(c.id).run)?.instruction.startsWith(`Item #${c.id}, approved by the manager: `), "the manager's approval is not in the task");
    neutral(c, planning.planItem(c.id).run);
    // The autopilot's approval starts the item in such a project too.
    saveRun({ ...readRun(planning.planItem(c.id).run), status: 'done' });
    planning.triageItem(d.id, { recommend: 'now', level: 1 });
    const autopilot = await import(pathToFileURL(path.join(root, 'src', 'autopilot.mjs')).href);
    await autopilot.autopilotApprove(d.id, { config: { ...config, autopilot: { enabled: true, projects: [projectId] } }, usage: {} });
    expect(planning.planItem(d.id).status === 'queued' && planning.planItem(d.id).run, 'the autopilot approved an item that did not start beside a run that waits');
    expect(readRun(planning.planItem(d.id).run)?.instruction.startsWith(`Item #${d.id}, approved by the autopilot: `), "the autopilot's approval is not in the task");
    neutral(d, planning.planItem(d.id).run);
    for (const id of [held, planning.planItem(d.id).run]) saveRun({ ...readRun(id), status: 'canceled' });
    // An item that builds on another run's work not merged yet (the manager's plan triage --after): its task, whoever
    // approves it, carries the wait and holds no turn meanwhile (CH-747).
    const e = planning.proposeItem({ project: projectId, title: 'Smoke Fifth item', agent, by: 'manager' });
    planning.triageItem(e.id, { recommend: 'now', after: 'smoke-plan-awaited' });
    await planning.changePlan({ action: 'approve', id: e.id, by: 'manager', via: 'cli' });
    const waiting = readRun(planning.planItem(e.id).run ?? '');
    expect(waiting?.status === 'queued' && waiting.after?.join() === 'smoke-plan-awaited' && !planning.approvedBusy(planning.planItems()).has(projectId),
      `an approved item that builds on another run's work did not wait for it, or held the project's turn: ${JSON.stringify(waiting)}`);
    saveRun({ ...waiting, status: 'canceled' });
  }
} catch (error) {
  failures.push(`proposal checks: ${error.message}`);
}

// The autopilot, in this process with made-up settings and usage: its limits, the empty queue that wakes the manager
// once, the approval it refuses and the daily report (the news never reaches the manager here; nothing starts).
try {
  process.env.CHIEFMATE_SMOKE = '1';
  const autopilot = await import(pathToFileURL(path.join(root, 'src', 'autopilot.mjs')).href);
  const planning = await import(pathToFileURL(path.join(root, 'src', 'planning.mjs')).href);
  const { readState, saveState } = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
  const { newsMessage } = await import(pathToFileURL(path.join(root, 'src', 'manager.mjs')).href);
  const defaults = autopilot.autopilotSettings({});
  expect(!defaults.enabled && defaults.week_pace === 1 && defaults.mode === 'normal' && defaults.stop_at_5h_window === 0.85 && !defaults.quiet_hours && defaults.daily_report === '08:00', `the autopilot's defaults are wrong: ${JSON.stringify(defaults)}`);
  const quiet = autopilot.parseQuietHours('23:00-07:00');
  const at = (h, m = 0) => new Date(2026, 0, 5, h, m);
  expect(autopilot.inQuietHours(quiet, at(23, 30)) && autopilot.inQuietHours(quiet, at(6, 59)) && !autopilot.inQuietHours(quiet, at(7)) && !autopilot.parseQuietHours('soon'), 'the quiet hours across midnight are wrong');
  const on = autopilot.autopilotSettings({ autopilot: { enabled: true, quiet_hours: '23:00-07:00' } });
  const later = h => new Date(Date.now() + h * 3600_000).toISOString();
  const week = (used, daysLeft) => ({ seven_day: { used, resets: later(daysLeft * 24) } });
  expect(autopilot.blockReason(defaults, {})?.includes('off') && autopilot.blockReason(on, {}, at(2))?.includes('quiet hours'), 'the autopilot acted while off or in quiet hours');
  expect(autopilot.blockReason(on, { five_hour: { used: 0.9, resets: later(2) } }, at(12))?.includes('5-hour'), 'the autopilot acted above the 5-hour limit');
  expect(autopilot.blockReason(on, week(0.6, 3.5), at(12))?.includes('pace') && autopilot.blockReason(on, week(0.4, 3.5), at(12)) === null, "the week's pace is not respected");
  expect(autopilot.blockInfo(on, { five_hour: { used: 0.9, resets: later(2) } }, at(12))?.reason === 'window' && autopilot.blockInfo(on, {}, at(2))?.quiet === '23:00-07:00', "the autopilot's reason to wait, for the app, is wrong");
  // The app's switch and limits, validated only (dryRun: the settings are the installation's own).
  const changed = autopilot.changeAutopilot({ enabled: true, week_pace: '0.8', stop_at_5h_window: 2, quiet_hours: '22:00-06:30', daily_report: 'off' }, { config: { autopilot: { enabled: false } }, dryRun: true });
  expect(changed.enabled === true && changed.week_pace === 0.8 && changed.stop_at_5h_window === 1 && changed.quiet_hours === '22:00-06:30' && changed.daily_report === false, `the autopilot's settings from the app are wrong: ${JSON.stringify(changed)}`);
  const invalid = body => { try { autopilot.changeAutopilot(body, { config: {}, dryRun: true }); return false; } catch { return true; } };
  expect(invalid({ quiet_hours: '7-8' }) && invalid({ daily_report: '25:00' }) && invalid({ week_pace: '' }) && invalid({ week_pace: 'much' }) && invalid({ mode: 'turbo' }), "the autopilot's invalid settings were accepted");
  // The spending modes and a week's pace above 1, kept as given in the settings and when read.
  const dry = body => autopilot.changeAutopilot(body, { config: { autopilot: {} }, dryRun: true });
  expect(dry({ mode: 'save' }).week_pace === 0.9 && dry({ mode: 'normal' }).week_pace === 1 && dry({ mode: 'all' }).week_pace === 'all' && dry({ week_pace: '1.3' }).week_pace === 1.3 && dry({ week_pace: 'all' }).week_pace === 'all',
    `the spending modes or a pace above 1 are wrong: ${JSON.stringify([dry({ mode: 'all' }), dry({ week_pace: '1.3' })])}`);
  const read = week_pace => autopilot.autopilotSettings({ autopilot: { enabled: true, week_pace } });
  expect(read(1.3).week_pace === 1.3 && read(1.3).mode === 'custom' && read('all').week_pace === null && read('all').mode === 'all' && read(0.9).mode === 'save', "a week's pace above 1 or the mode \"all\" is not read back");
  // "all": no week's pace, but a used-up week and the 5-hour window still stop it.
  const all = autopilot.autopilotSettings({ autopilot: { enabled: true, week_pace: 'all' } });
  expect(autopilot.blockInfo(all, week(0.9, 3.5), at(12)) === null && autopilot.blockInfo(all, week(1, 3.5), at(12))?.reason === 'week_full' && autopilot.blockInfo(all, { five_hour: { used: 0.9, resets: later(2) } }, at(12))?.reason === 'window',
    'the mode "all" kept a week\'s pace, or did not stop at a used-up week or the 5-hour window');
  expect(autopilot.blockInfo(read(1.3), week(0.6, 3.5), at(12)) === null, "a week's pace above 1 was cut down to 1");
  // Each change is kept with who made it and when (the settings saved nowhere here).
  const own = { autopilot: { enabled: false, week_pace: 1 } };
  autopilot.changeAutopilot({ enabled: true, mode: 'all' }, { config: own, by: 'app', save: () => {} });
  const logged = readState().autopilot?.changes?.at(-1);
  expect(logged?.by === 'app' && logged.at && logged.changes.enabled?.join() === 'false,true' && logged.changes.week_pace?.[1] === 'all', `the autopilot's change was not recorded with who and when: ${JSON.stringify(logged)}`);
  expect(autopilot.autopilotStatus(own, {}).changes[0]?.by === 'app', "the app does not get the autopilot's latest changes");
  // The "Now" line: the exact reason it is stopped, or working.
  const nowOf = (cfg, usage = {}, runs = [], items = []) => autopilot.autopilotNow(autopilot.autopilotSettings(cfg), { config: cfg, usage, runs, items, at: at(12) });
  const base = { projects: { Auto: {} }, autopilot: { enabled: true } };
  expect(nowOf({ ...base, autopilot: {} }).reason === 'off' && nowOf(base).reason === 'nothing' && nowOf(base, {}, [{ id: 'r', project: 'Auto', status: 'running' }]).state === 'working'
    && nowOf({ ...base, autopilot: { enabled: true, week_pace: 'all' }, limits: { pause_at_plan_week: 0.9 } }, week(0.92, 3.5)).reason === 'limits', `the autopilot's "Now" line is wrong: ${JSON.stringify(nowOf(base))}`);
  // With the "idle" news off, only the items triaged "now" wait (approved ones start by themselves); the queue's limits
  // count only with a known reset ahead, as the queue reads them.
  const newsOff = { ...base, manager_updates: false, autopilot: { enabled: true, projects: ['Auto'] } };
  expect(nowOf(newsOff, {}, [], [{ id: 1, project: 'Auto', status: 'triaged', recommend: 'now', agent: 'someone', level: 1, updated: 'a', triaged_at: 'a' }]).reason === 'news_off'
    && nowOf(newsOff, {}, [], [{ id: 2, project: 'Auto', status: 'approved' }]).state === 'ready'
    && nowOf({ ...base, limits: { pause_at_5h_window: 0.5 } }, { five_hour: { used: 0.6 } }).reason === 'nothing', `the autopilot's "Now" line blamed the news or the queue's limits wrongly`);
  const config = { owner: 'Owner', projects: { Auto: {} }, autopilot: { enabled: true, daily_report: false, projects: ['Auto'] } };
  const item = planning.proposeItem({ project: 'Auto', title: 'Smoke autopilot item', agent: 'someone', by: 'manager' });
  planning.triageItem(item.id, { recommend: 'now', level: 1 });
  const idle = await autopilot.checkAutopilot({ config, usage: {}, runs: [] });
  expect(idle.woke.join() === 'Auto', `an empty queue with an item triaged "now" did not wake the manager: ${JSON.stringify(idle)}`);
  expect((await autopilot.checkAutopilot({ config, usage: {}, runs: [] })).woke.length === 0, 'the same empty queue woke the manager twice');
  expect(!autopilot.idleProjects(config, [{ id: 'r', project: 'Auto', status: 'queued' }]).has('Auto'), 'a project with a run queued counted as idle');
  const refused = async (cfg, usage) => autopilot.autopilotApprove(item.id, { config: cfg, usage }).then(() => false, () => true);
  expect(await refused({ ...config, autopilot: { enabled: false } }, {}) && await refused(config, { five_hour: { used: 0.95, resets: later(1) } }), 'the autopilot approved while off or above its limits');
  expect(newsMessage('Owner', [{ kind: 'idle', text: 'Empty', at: new Date().toISOString() }]).includes('plan approve <n> --autopilot'), 'the idle news does not tell the manager how to queue the next item');
  // A run that only waits (--after) is not the project's last one: once it ends, the manager is woken again.
  const { saveRun } = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
  const waitConfig = { ...config, projects: { AutoWait: {} }, autopilot: { ...config.autopilot, projects: ['AutoWait'] } };
  saveRun({ id: 'smoke-ap-awaited', kind: 'task', project: 'Other', title: 'Awaited', status: 'done', created: '2026-01-01T00:00:00.000Z', pullRequest: 'https://example.com/pull/1' });
  const waiting = { id: 'smoke-ap-waits', project: 'AutoWait', status: 'queued', after: ['smoke-ap-awaited'] };
  planning.triageItem(planning.proposeItem({ project: 'AutoWait', title: 'Smoke autopilot beside a wait', agent: 'someone', by: 'manager' }).id, { recommend: 'now', level: 1 });
  const wake = async run => (await autopilot.checkAutopilot({ config: waitConfig, usage: {}, runs: [run] })).woke.join();
  expect(await wake(waiting) === 'AutoWait' && await wake(waiting) === '', 'a project with only a run that waits did not wake the manager once');
  expect(await wake({ ...waiting, status: 'done' }) === 'AutoWait', 'the manager was not woken again once the run that waited ended');
  const state = readState();
  state.autopilot = { ...state.autopilot, log: [{ at: new Date().toISOString(), item: item.id, project: 'Auto', title: 'Smoke autopilot item', agent: 'someone' }] };
  saveState(state);
  const daily = { ...config, autopilot: { enabled: true, daily_report: '00:00' } };
  const report = (await autopilot.checkAutopilot({ config: daily, usage: {}, runs: [{ id: 'r', project: 'Auto', status: 'running' }] })).report;
  expect(report?.text?.includes(`#${item.id} Auto: "Smoke autopilot item"`), `the daily report does not list what the autopilot queued: ${JSON.stringify(report)}`);
  expect((await autopilot.checkAutopilot({ config: daily, usage: {}, runs: [{ id: 'r', project: 'Auto', status: 'running' }] })).report === null, 'the daily report went twice in a day');
  const today = autopilot.autopilotStatus(daily, {});
  expect(today.queued.some(e => e.item === item.id && e.status === planning.planItem(item.id).status) && today.wakes.some(w => w.project === 'Auto') && today.blocked === null, `the app does not get what the autopilot did today: ${JSON.stringify(today)}`);
} catch (error) {
  failures.push(`autopilot checks: ${error.message}`);
}

// The direct talk with an agent at work, in this process: a made-up step going on (nothing real runs), then a
// stand-in for Claude Code (a small script) interrupted at a safe point and resumed with the owner's message.
try {
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { live } = await import(src('runs.mjs'));
  const { pendingTalk, talkSection, talkSituation, talkTo, ownerTurn } = await import(src('talk.mjs'));
  const { askOwner, finishRequest, pollRequest } = await import(src('needs.mjs'));
  const { runClaude } = await import(src('claude.mjs'));
  const run = { id: 'smoke-talk', title: 'Generalist: smoke', project: 'none', status: 'running', created: new Date().toISOString(), steps: [{ agent: 'generalist', status: 'running' }], requests: [] };
  let interrupted = 0;
  live.set(run.id, { run: run.id, memory: run, agent: 'generalist', step: 1, talking: true, heldUntil: 0, actions: [], process: { interrupt: () => interrupted++ } });
  const first = talkTo(run.id, 'Use the other file');
  expect(first.status === 'pending' && interrupted === 1 && pendingTalk(run, 1).length === 1, 'a message to an agent at work did not interrupt it, or was not kept to deliver');
  // The agent waits for the owner (needs-you --wait, polled just now): the message answers the request instead.
  run.requests.push({ id: 'r1', step: 1, agent: 'generalist', what: 'Which file?', wait: true, status: 'open', at: new Date().toISOString() });
  live.get(run.id).heldUntil = Date.now() + 20_000;
  const answer = talkTo(run.id, 'The second one');
  const polled = pollRequest(run.id, 'r1');
  expect(answer.via === 'request' && interrupted === 1 && polled.status === 'done' && polled.answer === 'The second one', "a message to an agent waiting for the owner did not answer its request");
  const section = talkSection(run, 1, id => id, { owner: 'Owner', language: 'en' });
  expect(section.includes('Owner') && section.includes('Use the other file') && section.includes('The second one'), `the step's report does not get the direct talk: ${section}`);
  expect(talkSituation([run], 'Owner').includes('Owner guided step 1 (generalist): "Use the other file"'), "the manager's situation does not get the direct talk");
  // A question from the step: one button per option, the recommended one among them; it always waits, and the
  // option clicked is the answer the waiting command hands over, once its undo window is over (made so here).
  const pastUndo = id => (run.requests.find(r => r.id === id).undo_until = new Date(Date.now() - 1000).toISOString());
  const asked = await askOwner({ run: run.id, step: 1, what: 'Resend or SES?', options: 'Resend|SES', recommend: 'resend', why: 'Simpler to set up.' });
  expect(asked.wait && asked.options.join() === 'Resend,SES' && asked.recommend === 'Resend' && asked.why === 'Simpler to set up.', `a question was not recorded with its options and recommendation: ${JSON.stringify(asked)}`);
  let outside = false;
  try {
    finishRequest(run.id, asked.id, 'owner', 'Mailgun');
  } catch {
    outside = true;
  }
  finishRequest(run.id, asked.id, 'owner', 'ses');
  pastUndo(asked.id);
  const chosen = pollRequest(run.id, asked.id);
  expect(outside && chosen.status === 'done' && chosen.answer === 'SES', `the option clicked did not answer the question, or an answer outside the options was taken: ${JSON.stringify(chosen)}`);
  // What the owner writes goes with the option, or answers alone; the waiting command hands it over, and it stays in
  // the run's conversation.
  const explained = await askOwner({ run: run.id, step: 1, what: 'Which region?', options: 'US|EU' });
  finishRequest(run.id, explained.id, 'owner', 'eu', '  Closer to the users.  ');
  pastUndo(explained.id);
  const withNote = pollRequest(run.id, explained.id);
  const own = await askOwner({ run: run.id, step: 1, what: 'Which plan?', options: 'Free|Pro' });
  finishRequest(run.id, own.id, 'owner', '', 'Neither: wait for the trial.');
  pastUndo(own.id);
  const ownWords = pollRequest(run.id, own.id);
  const said = run.talk.filter(m => m.who === 'owner' && m.via === 'request').map(m => m.text);
  expect(withNote.answer === 'EU' && withNote.note === 'Closer to the users.' && ownWords.answer === null && ownWords.note === 'Neither: wait for the trial.'
    && said.includes('EU — Closer to the users.') && said.includes('Neither: wait for the trial.'),
    `what the owner wrote did not reach the step, or is not in the run's conversation: ${JSON.stringify([withNote, ownWords, said])}`);
  let single = false;
  try {
    await askOwner({ run: run.id, step: 1, what: 'Only one?', options: 'Yes' });
  } catch {
    single = true;
  }
  expect(single, 'a question with a single option was accepted');
  live.get(run.id).talking = false;
  let refused = false;
  try {
    talkTo(run.id, 'Between steps');
  } catch {
    refused = true;
  }
  expect(refused, 'a message was accepted while no step was at work');
  live.delete(run.id);

  // The stand-in: it starts an action, finishes it after a moment, then "works" for 30 seconds; resumed with a
  // message, it answers at once. The interruption must wait for the action and stop the rest.
  const fake = path.join(data, 'fake-claude.mjs');
  writeFileSync(fake, [
    "const args = process.argv.slice(2);",
    "const id = args[args.indexOf('--resume') + 1] && args.includes('--resume') ? args[args.indexOf('--resume') + 1] : args[args.indexOf('--session-id') + 1];",
    READ_PROMPT + "() => {",
    "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
    "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
    "  if (args.includes('--resume')) { say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Understood.' }] } }); say({ type: 'result', subtype: 'success', result: 'Report after: ' + prompt.split('\\n')[3], session_id: id, num_turns: 1 }); return; }",
    "  say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }] } });",
    "  setTimeout(() => say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } }), 700);",
    "  setTimeout(() => say({ type: 'result', subtype: 'success', result: 'too late', session_id: id }), 30000);",
    "});",
  ].join('\n'));
  process.env.CHIEFMATE_CLAUDE = fake;
  const log = path.join(data, 'fake.jsonl');
  const started = Date.now();
  let stoppedAt = null;
  const proc = runClaude({ dir: data, prompt: 'Work', model: 'm', session: { id: 'smoke-session' }, log, onEvent: e => e.type === 'action' && proc.interrupt() });
  const r = await proc.promise;
  stoppedAt = Date.now() - started;
  expect(proc.args.includes('--session-id') && !proc.args.includes('--no-session-persistence'), "a step's session is not kept, so it could not be resumed");
  expect(r.interrupted && !r.ok && !r.error && !r.canceled, `the interrupted step did not end as interrupted: ${JSON.stringify({ ...r, context: undefined })}`);
  expect(stoppedAt >= 600 && stoppedAt < 20_000, `the interruption did not wait for the action under way, or did not stop the agent (${stoppedAt} ms)`);
  const resumed = runClaude({ dir: data, prompt: ownerTurn([{ text: 'Use the other file', at: new Date().toISOString() }], { owner: 'Owner', language: 'en' }), model: 'm', session: { id: 'smoke-session', resume: true }, log });
  const back = await resumed.promise;
  expect(resumed.args[resumed.args.indexOf('--resume') + 1] === 'smoke-session', 'the step was not resumed in the same session');
  expect(back.ok && back.text === 'Report after: Use the other file', `the resumed session did not get the owner's message as its next turn: ${back.text ?? back.error}`);

  // A step's process stays alive for the owner's message (defects 58 and 61): the stand-in starts a command in the
  // background (2.5 s) and a "browser" (a program that runs until the process ends), then an action; the message sent
  // during the action ends the turn with Claude Code's interrupt once the action finishes, and goes in as the next turn
  // of the same process, with the browser still up; the background command finishes, and only then does the process end.
  const spawns = path.join(data, 'live-spawns.txt');
  const bgDone = path.join(data, 'live-bg-done.txt');
  const browserPid = path.join(data, 'live-browser.pid');
  const liveFake = path.join(data, 'fake-claude-live.mjs');
  writeFileSync(liveFake, `import { appendFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
const say = e => process.stdout.write(JSON.stringify(e) + '\\n');
appendFileSync(${JSON.stringify(spawns)}, process.pid + '\\n');
const streamed = process.argv.includes('--input-format');
let raw = '';
let turn = 0;
let work = null;
let bg = null;
let browser = null;
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const onLine = line => {
  const e = JSON.parse(line);
  if (e.type === 'control_request' && e.request.subtype === 'interrupt') {
    clearTimeout(work);
    say({ type: 'control_response', response: { subtype: 'success', request_id: e.request_id } });
    say({ type: 'user', message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } });
    say({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: 'smoke-live', num_turns: 2, usage: { input_tokens: 10, output_tokens: 5 } });
    return;
  }
  const text = e.message.content.map(b => b.text).join('');
  turn++;
  if (turn === 1) {
    say({ type: 'system', subtype: 'init', session_id: 'smoke-live', model: 'm' });
    bg = spawn(process.execPath, ['-e', 'setTimeout(() => require("fs").writeFileSync(' + JSON.stringify(${JSON.stringify(bgDone)}) + ', "ok"), 2500)'], { stdio: 'ignore' });
    browser = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    writeFileSync(${JSON.stringify(browserPid)}, String(browser.pid));
    say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run smoke', run_in_background: true } }] } });
    say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'running in the background' }] } });
    say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'npm test' } }] } });
    setTimeout(() => say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: 'ok' }] } }), 700);
    work = setTimeout(() => say({ type: 'result', subtype: 'success', result: 'too late', session_id: 'smoke-live', num_turns: 2 }), 30000);
  } else {
    say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Understood.' }] } });
    const kept = text.includes('still running') ? 'told' : 'not told';
    say({ type: 'result', subtype: 'success', result: 'Report after: ' + (text.includes('Keep the login') ? 'Keep the login' : '?') + ', browser ' + (alive(browser.pid) ? 'up' : 'gone') + ', ' + kept, session_id: 'smoke-live', num_turns: 1, usage: { input_tokens: 7, output_tokens: 3 } });
  }
};
process.stdin.on('data', d => {
  raw += d;
  for (let at = raw.indexOf('\\n'); at >= 0; at = raw.indexOf('\\n')) {
    const line = raw.slice(0, at);
    raw = raw.slice(at + 1);
    if (line.trim()) onLine(line);
  }
});
// as Claude Code does: with its input over, it waits for the commands in the background, then ends with its programs
process.stdin.on('end', () => {
  const end = () => { browser?.kill(); process.exit(0); };
  if (bg && bg.exitCode === null) bg.on('exit', end);
  else end();
});
if (!streamed) say({ type: 'result', subtype: 'error', is_error: true, result: 'not streamed' });
`);
  process.env.CHIEFMATE_CLAUDE = liveFake;
  const { liveTurn } = await import(src('runs.mjs'));
  const liveRun = { id: 'smoke-talk-live', title: 'Generalist: smoke', project: 'none', status: 'running', created: new Date().toISOString(), steps: [{ agent: 'generalist', status: 'running' }], requests: [], talk: [] };
  const l = { run: liveRun.id, memory: liveRun, agent: 'generalist', step: 1, talking: true, heldUntil: 0, actions: [] };
  live.set(liveRun.id, l);
  const owner = { owner: 'Owner', language: 'en' };
  let sentAt = null;
  const liveProc = runClaude({
    dir: data, prompt: 'Work', model: 'm', session: { id: 'smoke-live' }, log: path.join(data, 'fake-live.jsonl'),
    nextTurn: ended => liveTurn(liveRun, 1, l, ended, { config: owner, save: () => {} }),
    onEvent: e => {
      if (e.type === 'action' && e.text.includes('npm test')) {
        sentAt = Date.now();
        talkTo(liveRun.id, 'Keep the login');
      }
    },
  });
  l.process = { cancel: liveProc.cancel, interrupt: liveProc.interrupt, deliver: liveProc.deliver };
  const liveResult = await liveProc.promise;
  live.delete(liveRun.id);
  const took = Date.now() - (sentAt ?? Date.now());
  const pids = readFileSync(spawns, 'utf8').trim().split('\n');
  const message = liveRun.talk.find(m => m.who === 'owner');
  expect(liveProc.args.includes('--input-format') && pids.length === 1 && pids[0] === String(liveProc.pid),
    `the owner's message started another process for the step: ${pids.length} processes`);
  expect(liveResult.ok && !liveResult.interrupted && liveResult.text === 'Report after: Keep the login, browser up, told',
    `the message did not reach the agent in the same process with its browser up: ${liveResult.text || liveResult.error}`);
  expect(existsSync(bgDone), 'the command in the background was cut by the message');
  expect(message?.status === 'delivered' && message.via === 'live' && l.reply === message.id && took >= 600 && took < 20_000,
    `the message was not delivered once the action under way finished: ${JSON.stringify(message)}, ${took} ms`);
  expect(liveResult.tokens.input === 17 && liveResult.tokens.output === 8 && liveResult.turns === 3,
    `the turns of one process were not added up: ${JSON.stringify(liveResult.tokens)}, ${liveResult.turns} turns`);
  try {
    process.kill(Number(readFileSync(browserPid, 'utf8')));
  } catch {
    // ended with the stand-in, as it should
  }
  // The step stops (paused, canceled) or the turn failed: no next turn, the messages stay for the step's own loop.
  const waiting = { id: 'smoke-talk-wait', talk: [{ id: 'w1', who: 'owner', step: 1, text: 'Later', status: 'pending' }] };
  const nexts = [[{ pauseRequest: 'update' }, {}], [{ cancelRequest: 'canceled' }, {}], [{}, { error: true }], [{}, { limit: true }]]
    .map(([state, ended]) => liveTurn(waiting, 1, { actions: [], ...state }, ended, { config: owner, save: () => {} }));
  expect(nexts.every(n => n === null) && waiting.talk[0].status === 'pending', 'a stopping step took the owner\'s message as its next turn');
  expect(liveTurn(waiting, 1, { actions: [] }, {}, { config: owner, save: () => {} })?.includes('Later') && waiting.talk[0].via === 'live', 'a pending message was not handed over as the next turn');
  process.env.CHIEFMATE_CLAUDE = path.join(data, 'no-claude.exe');
} catch (error) {
  failures.push(`direct talk checks: ${error.message}`);
}

// The warning before the forced compaction (src/compaction.mjs): past the band, the stand-in's turn is ended once its
// action finishes (never in the middle of it), the warning goes in as the next turn of the same process, the agent's
// summary becomes the focus of "/compact", and the agent goes on after the compaction to write its report.
try {
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { liveTurn } = await import(src('runs.mjs'));
  const { runClaude } = await import(src('claude.mjs'));
  const { closingState, closingWatch } = await import(src('compaction.mjs'));
  const trail = path.join(data, 'closing-trail.txt');
  const closingFake = path.join(data, 'fake-claude-closing.mjs');
  writeFileSync(closingFake, `import { appendFileSync } from 'node:fs';
const say = e => process.stdout.write(JSON.stringify(e) + '\\n');
const note = text => appendFileSync(${JSON.stringify(trail)}, text + '\\n');
let raw = '';
let turn = 0;
let work = null;
let actionDone = false;
const usage = n => ({ input_tokens: 10, cache_read_input_tokens: n, output_tokens: 5 });
const onLine = line => {
  const e = JSON.parse(line);
  if (e.type === 'control_request' && e.request.subtype === 'interrupt') {
    note(actionDone ? 'stopped after the action' : 'stopped IN the action');
    clearTimeout(work);
    say({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: 'smoke-closing', num_turns: 1, usage: usage(0) });
    return;
  }
  const text = e.message.content.map(b => b.text).join('');
  turn++;
  if (turn === 1) {
    say({ type: 'system', subtype: 'init', session_id: 'smoke-closing', model: 'm' });
    say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'npm test' } }], usage: usage(230000) } });
    setTimeout(() => { actionDone = true; say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'c1', content: 'ok' }] } }); }, 600);
    work = setTimeout(() => say({ type: 'result', subtype: 'success', result: 'too late', session_id: 'smoke-closing', num_turns: 1 }), 30000);
  } else if (text.startsWith('/compact ')) {
    note('compact: ' + text);
    say({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'manual', pre_tokens: 232000 } });
    say({ type: 'user', message: { content: '<local-command-stdout>Compacted </local-command-stdout>' } });
    say({ type: 'result', subtype: 'success', result: '', session_id: 'smoke-closing', num_turns: 0, usage: usage(0) });
  } else {
    note('turn: ' + text.split('\\n')[0]);
    const report = text.startsWith('Chiefmate compacted');
    const answer = report ? 'Report: all done' : 'Done: the parser. Left: its tests.';
    say({ type: 'assistant', message: { content: [{ type: 'text', text: answer }], usage: usage(report ? 20000 : 232000) } });
    say({ type: 'result', subtype: 'success', result: answer, session_id: 'smoke-closing', num_turns: 1, usage: usage(0) });
  }
};
process.stdin.on('data', d => {
  raw += d;
  for (let at = raw.indexOf('\\n'); at >= 0; at = raw.indexOf('\\n')) {
    const line = raw.slice(0, at);
    raw = raw.slice(at + 1);
    if (line.trim()) onLine(line);
  }
});
process.stdin.on('end', () => process.exit(0));
`);
  process.env.CHIEFMATE_CLAUDE = closingFake;
  const closingRun = { id: 'smoke-closing', steps: [{ agent: 'generalist', status: 'running' }], talk: [] };
  const l = { run: closingRun.id, agent: 'generalist', step: 1, actions: [], context: { used: 0, window: 1_000_000 }, closing: closingState({ config: {} }) };
  const proc = runClaude({
    dir: data, prompt: 'Work', model: 'm', session: { id: 'smoke-closing' }, log: path.join(data, 'fake-closing.jsonl'),
    nextTurn: ended => liveTurn(closingRun, 1, l, ended, { config: { owner: 'Owner', language: 'en' }, save: () => {} }),
    onEvent: e => {
      if (e.type === 'context') l.context = { ...l.context, used: e.used };
      closingWatch(l, e);
    },
  });
  l.process = { deliver: proc.deliver };
  const r = await Promise.race([proc.promise, delay(20_000).then(() => ({ text: 'timed out' }))]);
  const lines = existsSync(trail) ? readFileSync(trail, 'utf8').trim().split('\n') : [];
  expect(lines[0] === 'stopped after the action', `the closing warning cut the action under way, or never stopped the turn: ${lines.join(' | ')}`);
  expect(lines[1]?.startsWith("turn: A note from Chiefmate (not from the owner): this session's context is at 230,010 tokens"), `the warning did not go in as the next turn: ${lines[1]}`);
  expect(lines[2] === "compact: /compact Keep what this step needs to finish its part. The agent's own summary of what is done and what is left: Done: the parser. Left: its tests.", `"/compact" did not follow with the agent's summary: ${lines[2]}`);
  expect(lines[3]?.startsWith("turn: Chiefmate compacted this session's context") && lines.length === 4, `the agent was not told to go on after the compaction: ${lines.slice(3).join(' | ')}`);
  expect(r.ok && r.text === 'Report: all done' && r.context?.compactions === 1 && r.context?.manual === 1 && l.closing.phase === 'armed',
    `the step did not end with its report after the compaction: ${JSON.stringify({ text: r.text, error: r.error, context: r.context, phase: l.closing.phase })}`);
  process.env.CHIEFMATE_CLAUDE = path.join(data, 'no-claude.exe');
} catch (error) {
  failures.push(`closing warning checks: ${error.message}`);
}

// The live conversation with a task's agent (src/talk.mjs): the owner talks with the agent of the step at work, in its
// own session; it answers, then waits (its process alive, its clock stopped) until the next message, or until the
// conversation ends and it goes back to its part. Made-up runs in this process; a stand-in for Claude Code at the end.
try {
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { cancelLive, live, liveTurn, pauseLive, updatedTurn } = await import(src('runs.mjs'));
  const talk = await import(src('talk.mjs'));
  const { saveRun, readRun } = await import(src('store.mjs'));
  const { taskConversation } = await import(src('worknow.mjs'));
  const { runClaude } = await import(src('claude.mjs'));
  // a wait that never ends fails the check instead of holding the smoke test
  const within = (promise, ms = 5000) => Promise.race([promise, delay(ms).then(() => 'timed out')]);
  const config = { owner: 'Owner', language: 'en', projects: { alpha: { name: 'Alpha' }, beta: { name: 'Beta' } } };
  const at = new Date().toISOString();
  const step = (agent, more = {}) => ({ agent, status: 'running', tool: 'claude', ...more });
  // Which steps hold one: Claude Code only, and never a team lead's (planning, review) nor the manager's.
  const sample = { id: 'x', project: 'alpha', steps: [step('writer'), step('generalist', { tool: 'codex' }), step('lead', { role: 'plan' })], review: step('manager') };
  expect(talk.talkFallback(sample, 1, config) === null && talk.talkFallback(sample, 2, config) === 'tool' && talk.talkFallback(sample, 3, config) === 'lead' && talk.talkFallback(sample, 4, config) === 'lead',
    `a Codex step or a team lead's took a live conversation: ${[1, 2, 3, 4].map(n => talk.talkFallback(sample, n, config))}`);

  // The tasks to talk with in a project: the one at work first, then one parked; another project's and a queued one
  // are not among them (the queued one only gives a line).
  const going = { id: 'smoke-live-going', title: 'Rewrite the guide', project: 'alpha', status: 'running', created: at, steps: [step('writer')], talk: [], requests: [] };
  const parked = { id: 'smoke-live-parked', title: 'Fix the footer', project: 'alpha', status: 'paused', created: at, steps: [step('generalist', { status: 'pending', paused: { session: 'sess-parked', why: 'park', spentMs: 1000 } })], talk: [], requests: [] };
  const queued = { id: 'smoke-live-queued', title: 'New page', project: 'alpha', status: 'queued', created: at, steps: [{ agent: 'designer', status: 'pending' }] };
  const other = { id: 'smoke-live-other', title: 'Elsewhere', project: 'beta', status: 'running', created: at, steps: [step('writer')], talk: [] };
  for (const r of [going, parked, queued, other]) saveRun(r);
  const l = { run: going.id, memory: going, project: 'alpha', title: going.title, agent: 'writer', step: 1, talking: true, heldUntil: 0, actions: [], since: at };
  const lo = { run: other.id, memory: other, project: 'beta', title: other.title, agent: 'writer', step: 1, talking: true, heldUntil: 0, actions: [], since: at };
  live.set(going.id, l);
  live.set(other.id, lo);
  const found = talk.talkTargets('alpha', { config });
  expect(found.targets.map(x => `${x.run}:${x.state}`).join() === 'smoke-live-going:working,smoke-live-parked:parked' && found.queued.map(q => q.run).join() === 'smoke-live-queued',
    `the tasks to talk with in a project are wrong: ${JSON.stringify(found)}`);
  expect(talk.talkTargets('beta', { config }).targets.every(x => x.project !== 'alpha' && x.run === other.id), "another project's task showed among this one's");

  // "Work now": one task → its conversation; several → a choice; none but a queued one or a Codex step → the separate
  // session, with one plain line why.
  const one = await taskConversation('alpha', { dryRun: true, config, targets: { targets: [found.targets[0]], queued: [] } });
  const several = await taskConversation('alpha', { dryRun: true, config, targets: found });
  const chosen = await taskConversation('alpha', { dryRun: true, config, run: parked.id, targets: found });
  const onlyQueued = await taskConversation('alpha', { dryRun: true, config, targets: { targets: [], queued: [{ run: queued.id, title: queued.title }] } });
  const onCodex = await taskConversation('alpha', { dryRun: true, config, targets: { targets: [{ ...found.targets[0], fallback: 'tool' }], queued: [] } });
  const nothing = await taskConversation('alpha', { dryRun: true, config, targets: { targets: [], queued: [] } });
  expect(one.talk?.run === going.id && several.choose?.length === 2 && chosen.talk?.run === parked.id
    && onlyQueued.notes?.[0]?.includes('"New page"') && onCodex.notes?.[0]?.includes('Codex') && !nothing.talk && !nothing.choose && !nothing.notes.length,
  `"Work now" did not route to the task's agent as it should: ${JSON.stringify({ one, several: several.choose?.length, chosen: chosen.talk?.run, onlyQueued, onCodex, nothing })}`);

  // Opened: nothing stops yet; the owner's message goes at a safe point; once it is delivered the agent answers, and
  // then waits for the next message (a promise), its clock stopped; a message wakes it with that message.
  const opened = talk.openTalk(going.id, { from: 'work-now', config });
  expect(opened.state === 'working' && talk.talkOn(going, 1) && going.talk.some(m => m.kind === 'talk-open'), `the live conversation did not open: ${JSON.stringify(opened)}`);
  let delivered = 0;
  l.process = { deliver: () => ++delivered, interrupt: () => {} };
  talk.talkTo(going.id, 'Keep the intro short');
  expect(delivered === 1 && talk.talkState(going, l) === 'pending', `the owner's message did not wait for a safe point: ${talk.talkState(going, l)}`);
  const first = liveTurn(going, 1, l, {}, { config, save: () => {} });
  expect(typeof first === 'string' && first.includes('Keep the intro short') && first.includes("don't go back to your part yet") && l.talkTurn,
    `the turn of a live conversation does not tell the agent to answer and wait: ${first}`);
  const waiting = liveTurn(going, 1, l, {}, { config, save: () => {} });
  expect(typeof waiting?.then === 'function' && l.waiting && talk.talkState(going, l) === 'waiting', 'after its answer the agent did not wait for the owner');
  talk.talkTo(going.id, 'Now the summary');
  const second = await within(waiting);
  expect(typeof second === 'string' && second.includes('Now the summary') && !l.waiting && delivered === 1, `the next message did not reach the waiting agent at once: ${second}`);
  // Ending it: the agent waiting goes back to its part, told so; afterwards no more waiting.
  const again = liveTurn(going, 1, l, {}, { config, save: () => {} });
  talk.endTalk(going.id, 'owner', { config });
  const back = await within(again);
  expect(typeof back === 'string' && back.includes('Go back to your part now') && !talk.talkOn(going, 1) && !l.talkTurn && liveTurn(going, 1, l, {}, { config, save: () => {} }) === null,
    `the end of the conversation did not send the agent back to its part: ${back}`);
  // A pause (an update, standby) while it waits: no next turn, the step keeps its session.
  talk.openTalk(going.id, { config });
  talk.talkTo(going.id, 'One more thing');
  liveTurn(going, 1, l, {}, { config, save: () => {} });
  const pausing = liveTurn(going, 1, l, {}, { config, save: () => {} });
  expect(pauseLive(going.id, 'update') && (await within(pausing)) === null && !l.waiting, 'a pause did not stop the wait of a live conversation');
  // Canceled while it waits: the wait ends too, with no next turn, and nothing hangs.
  l.pauseRequest = null;
  let canceled = 0;
  l.process = { deliver: () => 1, interrupt: () => {}, cancel: () => canceled++ };
  talk.talkTo(going.id, 'And the title');
  liveTurn(going, 1, l, {}, { config, save: () => {} });
  const cancelling = liveTurn(going, 1, l, {}, { config, save: () => {} });
  expect(cancelLive(going.id, 'canceled by you') && (await within(cancelling)) === null && canceled === 1 && !l.waiting, 'a cancel did not stop the wait of a live conversation');
  // The step's report and the manager's situation say it.
  const section = talk.talkSection(going, 1, id => id, config);
  const situation = talk.talkSituation([going], 'Owner');
  const { t } = await import(src('i18n.mjs'));
  expect(section.includes(t('{owner} opened a live conversation with {agent}, which waited between messages', { owner: 'Owner', agent: 'writer' })) && section.includes(t('{owner} let the task go on', { owner: 'Owner' })) && situation.includes('NOW: Owner is in a live conversation with writer'),
    `the report or the manager's situation miss the live conversation: ${section} / ${situation}`);
  live.delete(going.id);
  live.delete(other.id);

  // A parked task: the owner's message opens the conversation, waits for the step and resumes the run.
  let resumed = null;
  const sent = talk.talkTo(parked.id, 'Use the blue one', { resume: id => (resumed = id) });
  const parkedNow = readRun(parked.id);
  expect(sent.status === 'pending' && resumed === parked.id && talk.talkOn(parkedNow, 1) && parkedNow.talk.some(m => m.text === 'Use the blue one' && m.status === 'pending'),
    `a message to a parked task did not open the conversation and resume it: ${JSON.stringify(parkedNow.liveTalk)} ${resumed}`);
  const resumedTurn = updatedTurn([sent], config, 'park', '', '', [], { live: true });
  const quietTurn = updatedTurn([], config, 'update', '', '', [], { live: true });
  expect(resumedTurn.includes('Use the blue one') && resumedTurn.includes("don't go back to your part yet") && quietTurn.includes('still has a live conversation open'),
    `a task resumed in a live conversation is not told to answer and wait: ${quietTurn}`);
  // A codex step paused is refused with the plain line; a run that ended is not talked to.
  saveRun({ ...parked, id: 'smoke-live-codex', liveTalk: undefined, steps: [step('generalist', { status: 'pending', tool: 'codex', paused: { session: 's', why: 'update' } })], talk: [] });
  let refused = '';
  try {
    talk.talkTo('smoke-live-codex', 'Hello', { resume: () => {} });
  } catch (error) {
    refused = error.message;
  }
  expect(refused.includes('Codex'), `a message to a paused Codex step did not say why there is no live conversation: ${refused}`);

  // Quiet for 30 minutes, or its task stopped: the conversation ends by itself (every minute, talkSweep).
  const old = new Date(Date.now() - 31 * 60_000).toISOString();
  saveRun({ ...readRun(parked.id), liveTalk: { step: 1, agent: 'generalist', since: old }, talk: [] });
  saveRun({ ...readRun(queued.id), status: 'done', liveTalk: { step: 1, agent: 'designer', since: at } });
  const ended = talk.talkSweep({ config });
  const parkedEnd = readRun(parked.id).talk.find(m => m.kind === 'talk-end');
  const doneEnd = readRun(queued.id).talk.find(m => m.kind === 'talk-end');
  expect(ended.includes(parked.id) && parkedEnd?.why === 'idle' && doneEnd?.why === 'ended' && !readRun(parked.id).liveTalk,
    `a quiet conversation, or one whose task ended, did not end: ${JSON.stringify(ended)}`);
  expect(talk.talkSweep({ config }).length === 0, 'the sweep ended the same conversations twice');

  // runClaude: a next turn given as a promise keeps the process alive and its input open; while the step is held, the
  // clock stops (3 s allowed, 6 s waited); an interruption while it waits stops it at once, interrupted.
  const waitFake = path.join(data, 'fake-claude-wait.mjs');
  writeFileSync(waitFake, `const say = e => process.stdout.write(JSON.stringify(e) + '\\n');
let raw = '';
let turn = 0;
process.stdin.on('data', d => {
  raw += d;
  for (let at = raw.indexOf('\\n'); at >= 0; at = raw.indexOf('\\n')) {
    const line = raw.slice(0, at);
    raw = raw.slice(at + 1);
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.type !== 'user') continue;
    turn++;
    if (turn === 1) say({ type: 'system', subtype: 'init', session_id: 'smoke-wait', model: 'm' });
    const text = e.message.content.map(b => b.text).join('');
    say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Answer ' + turn }] } });
    say({ type: 'result', subtype: 'success', result: 'Turn ' + turn + ': ' + text, session_id: 'smoke-wait', num_turns: 1 });
  }
});
process.stdin.on('end', () => process.exit(0));
`);
  process.env.CHIEFMATE_CLAUDE = waitFake;
  let held = false;
  let calls = 0;
  const waited = runClaude({
    dir: data, prompt: 'Start', model: 'm', session: { id: 'smoke-wait' }, log: path.join(data, 'fake-wait.jsonl'), maxMinutes: 0.15, isHeld: () => held,
    nextTurn: () => {
      calls++;
      if (calls > 1) return null;
      held = true;
      // longer than the 9 s limit, with room for a slow start and the 5 s clock ticks on a busy machine
      return delay(12_000).then(() => {
        held = false;
        return 'After the wait';
      });
    },
  });
  const waitedResult = await within(waited.promise, 30_000);
  waited.cancel();
  expect(waitedResult?.ok && !waitedResult.canceled && waitedResult.text === 'Turn 2: After the wait',
    `a step waiting for the owner was cut by its time limit, or lost its process: ${waitedResult.text || waitedResult.error}`);
  // interrupted once it waits between turns (not after a fixed time, which a slow start could beat)
  const idle = runClaude({
    dir: data, prompt: 'Start', model: 'm', session: { id: 'smoke-wait' }, log: path.join(data, 'fake-wait.jsonl'),
    nextTurn: () => {
      setTimeout(() => idle.interrupt(), 50);
      return new Promise(() => {});
    },
  });
  const idleResult = await within(idle.promise, 20_000);
  idle.cancel();
  expect(idleResult?.interrupted && !idleResult.ok && !idleResult.error, `a step waiting in a live conversation did not stop at once when paused: ${JSON.stringify({ ...idleResult, context: undefined })}`);
  process.env.CHIEFMATE_CLAUDE = path.join(data, 'no-claude.exe');
} catch (error) {
  failures.push(`live conversation checks: ${error.stack}`);
}

// The owner's messages reaching the manager in the middle of an answer (src/manager.mjs), in a copy with a stand-in
// for Claude (nothing real runs): during a long action, the answer stops once the action finishes and goes on in the
// same session, on the manager's account, with the owner's two messages together; what it wrote before them stays, in
// its place; an agent's message and the news wait for the end of the answer; a message taken back lets it go on;
// Interrupt still stops it at once, and the message on its way goes next.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-mid-answer-'));
  const env = { CHIEFMATE_DATA: process.env.CHIEFMATE_DATA, CHIEFMATE_SMOKE: process.env.CHIEFMATE_SMOKE, CHIEFMATE_CLAUDE: process.env.CHIEFMATE_CLAUDE };
  let settle = async () => {};
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const fake = path.join(fixture, 'fake-claude.mjs');
    const calls = path.join(fixture, 'calls.jsonl');
    Object.assign(process.env, { CHIEFMATE_DATA: path.join(fixture, 'records'), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake });
    const load = name => import(pathToFileURL(path.join(fixture, 'src', `${name}.mjs`)).href);
    const { saveConfig } = await load('config');
    const { chat, deliverNews, interruptManager, removePending, sendToManager } = await load('manager');
    const { readConversation, readPending, readState, savePending } = await load('store');
    // A check that failed may leave an answer going on: it stops, with its queue, so no stand-in outlives the test.
    settle = async () => {
      for (let i = 0; i < 100 && chat.responding; i++) {
        savePending([]);
        interruptManager();
        await delay(100);
      }
    };
    // The stand-in: a turn asked to wait runs a long action (its result after 1.5 s, or 6 s for a longer wait, and the
    // answer's end only after 30 s, so a pause that never comes shows); any other turn answers at once with the words
    // it got. Each call is noted with its session and its account.
    writeFileSync(fake, [
      "import { appendFileSync } from 'node:fs';",
      "const args = process.argv.slice(2);",
      "const resume = args.includes('--resume');",
      "const id = args[args.indexOf(resume ? '--resume' : '--session-id') + 1];",
      READ_PROMPT + "() => {",
      `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ resume, id, prompt, account: process.env.CLAUDE_CONFIG_DIR ?? null, at: Date.now() }) + '\\n');`,
      "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
      "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
      "  if (prompt.includes('SILENT-END')) {",
      "    say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Merged the first one.' }] } });",
      "    say({ type: 'result', subtype: 'success', result: '', session_id: id, num_turns: 1 });",
      "    return;",
      "  }",
      "  const wait = prompt.includes('LONGER-WAIT') ? 6000 : prompt.includes('LONG-WAIT') ? 1500 : 0;",
      "  if (wait) {",
      "    say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Waiting for the sign-in to go through.' }] } });",
      "    say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'sleep 60' } }] } });",
      "    setTimeout(() => say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'still signed out' }] } }), wait);",
      "    setTimeout(() => say({ type: 'result', subtype: 'success', result: 'too late', session_id: id, num_turns: 2 }), 30000);",
      "    return;",
      "  }",
      "  const got = (prompt.match(/\\b(?:OWNER|AGENT|NEWS)-\\w+/g) ?? []).join(' ') || 'nothing';",
      "  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Answer: ' + got }] } });",
      "  say({ type: 'result', subtype: 'success', result: 'Answer: ' + got, session_id: id, num_turns: 1 });",
      "});",
    ].join('\n'));
    const office = path.join(fixture, 'claude-office');
    saveConfig({
      owner: 'Owner', language: 'en', quick_model: false, projects: {},
      accounts: [{ id: 'crew', name: 'Crew', config_dir: path.join(fixture, 'claude-crew') }, { id: 'office', name: 'Office', config_dir: office }],
      default_account: 'crew', manager_account: 'office',
    });
    const turns = () => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []);
    const waitFor = async (check, ms = 20_000) => {
      for (const end = Date.now() + ms; !check();) {
        if (Date.now() > end) return false;
        await delay(50);
      }
      return true;
    };
    const conversation = () => readConversation().map(m => `${m.who}${m.partial ? ' (partial)' : ''}${m.midAnswer ? ' (mid-answer)' : ''}${m.interrupted ? ' (interrupted)' : ''}: ${m.text}`);

    // A long action under way: two messages of the owner's in a row, an agent's message and the news meanwhile.
    sendToManager('Wait for the sign-in, then tell me. LONG-WAIT OWNER-FIRST');
    expect(await waitFor(() => chat.actions.length > 0), 'the stand-in never started its long action');
    const sent = Date.now();
    const one = sendToManager('I already signed in. OWNER-SIGNED');
    const two = sendToManager('Then check the queue. OWNER-QUEUE');
    const agent = sendToManager('The deploy needs a look. AGENT-NOTE', { sender: { kind: 'session', id: 's-1', name: 'Demo', agent: 'Heitor', project: 'demo', tool: 'Claude Code' } });
    deliverNews([{ kind: 'run_finished', text: 'A run finished. NEWS-RUN', at: new Date().toISOString() }]);
    expect(one.midAnswer && two.midAnswer && !agent.midAnswer && chat.pausing, `the owner's messages were not on their way into the answer going on: ${JSON.stringify([one, two, agent])}`);
    expect(await waitFor(() => turns().length >= 2), 'the answer did not go on after its long action');
    const [first, second] = turns();
    expect(second && second.at - sent >= 1000 && second.at - sent < 20_000, `the answer did not wait for the action under way to finish, or did not stop after it (${second ? second.at - sent : '?'} ms)`);
    expect(second?.resume && second.id === first.id, `the answer did not go on in the same session: ${JSON.stringify([first.id, second?.id, second?.resume])}`);
    expect([first, second].every(c => c.account && path.resolve(c.account) === path.resolve(office)), `the answer left the manager's account: ${JSON.stringify([first.account, second?.account])}`);
    const turn = second?.prompt ?? '';
    expect(turn.includes('sent while you were answering') && turn.indexOf('OWNER-SIGNED') > 0 && turn.indexOf('OWNER-SIGNED') < turn.indexOf('OWNER-QUEUE')
      && !turn.includes('AGENT-NOTE') && !turn.includes('NEWS-RUN') && !turn.includes('</situation>'), `the next turn did not carry the owner's two messages alone, in order: ${turn}`);
    expect(await waitFor(() => !chat.responding && !readPending().length && turns().length >= 3), "the agent's message and the news did not go once the answer ended");
    const third = turns()[2];
    expect(third?.resume && third.id === first.id && third.prompt.includes('AGENT-NOTE') && third.prompt.includes('NEWS-RUN') && !third.prompt.includes('OWNER-'),
      `the agent's message and the news did not wait for the end of the answer: ${third?.prompt}`);
    const said = conversation();
    expect(JSON.stringify(said) === JSON.stringify([
      'you: Wait for the sign-in, then tell me. LONG-WAIT OWNER-FIRST',
      'manager (partial): Waiting for the sign-in to go through.',
      'you (mid-answer): I already signed in. OWNER-SIGNED',
      'you (mid-answer): Then check the queue. OWNER-QUEUE',
      'manager: Answer: OWNER-SIGNED OWNER-QUEUE',
      'agent: The deploy needs a look. AGENT-NOTE',
      'manager: Answer: AGENT-NOTE NEWS-RUN',
    ]), `the conversation lost the partial answer or is out of order: ${JSON.stringify(said, null, 1)}`);
    const kept = readConversation();
    expect(kept[1].at <= kept[2].at && kept[2].queued && kept[2].delivered && kept[6].news?.join() === 'agent_message,run_finished',
      `the partial answer's time, the delivery or the notice are wrong: ${JSON.stringify(kept.slice(1, 3).concat(kept[6]))}`);
    expect(readState().manager?.session === first.id && readState().manager?.account === 'office', `the conversation did not keep its session on the manager's account: ${JSON.stringify(readState().manager)}`);

    // A message taken back before the safe point: the answer only goes on.
    sendToManager('Wait once more. LONG-WAIT OWNER-THIRD');
    expect(await waitFor(() => chat.actions.length > 0 && turns().length === 4), 'the third answer never started its long action');
    const regret = sendToManager('Oops. OWNER-OOPS');
    removePending(regret.id);
    expect(await waitFor(() => !chat.responding && turns().length >= 5), 'the answer did not go on after a message taken back');
    const goOn = turns()[4];
    expect(goOn?.resume && goOn.prompt.includes('took it back') && !goOn.prompt.includes('OWNER-OOPS') && conversation().at(-1) === 'manager: Answer: nothing',
      `the answer did not simply go on once the message was taken back: ${goOn?.prompt} ${conversation().slice(-3)}`);

    // Interrupt, while a message of the owner's waits for the safe point: the answer stops at once, keeps what it wrote
    // (marked interrupted), and the message goes next, told the answer was interrupted.
    sendToManager('Wait longer. LONGER-WAIT OWNER-LONGER');
    expect(await waitFor(() => chat.actions.length > 0 && turns().length === 6), 'the fourth answer never started its long action');
    const pressed = Date.now();
    const pending = sendToManager('Stop that. OWNER-STOP');
    expect(pending.midAnswer && interruptManager(), 'Interrupt did not act while a message was on its way');
    expect(await waitFor(() => !chat.responding && turns().length >= 7), 'the message on its way did not go after the interruption');
    const after = readConversation();
    const stopped = after.find(m => m.who === 'system' && /interrupted the answer/.test(m.text) && Date.parse(m.at) >= pressed);
    expect(stopped && Date.parse(stopped.at) - pressed < 4000, `Interrupt waited for the action under way instead of stopping at once (${stopped ? Date.parse(stopped.at) - pressed : '?'} ms)`);
    const last = turns()[6];
    expect(conversation().slice(-4).join('\n') === ['manager (interrupted): Waiting for the sign-in to go through.', after.at(-3).who === 'system' ? `system: ${after.at(-3).text}` : '?', 'you: Stop that. OWNER-STOP', 'manager: Answer: OWNER-STOP'].join('\n')
      && last?.prompt.includes('interrupted your previous answer'), `the interrupted answer or the message after it are wrong: ${JSON.stringify(conversation().slice(-4))} ${last?.prompt}`);

    // An answer that ends with no final text keeps what it wrote midway, before the plain line.
    sendToManager('Merge them. SILENT-END');
    expect(await waitFor(() => !chat.responding && turns().length >= 8), 'the answer with no final text never ended');
    const silent = conversation().slice(-3);
    expect(silent[0] === 'you: Merge them. SILENT-END' && silent[1] === 'manager (partial): Merged the first one.' && silent[2].startsWith('manager: My answer ended with no text'),
      `an answer with no final text lost what it wrote midway: ${JSON.stringify(silent)}`);
  } catch (error) {
    failures.push(`messages in the middle of an answer: ${error.message}`);
  } finally {
    await settle();
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

// A crew step on Codex and on Grok (src/tools.mjs), in this process, with stand-ins for both programs (nothing real
// runs): the agent's instructions at the top of the prompt, the text and actions in the step's log, the session kept,
// Codex in its sandbox with no hook, Grok's deny rules shown as Chiefmate's refusals, and an interruption that waits for
// the action under way.
try {
  const { runTool } = await import(pathToFileURL(path.join(root, 'src', 'tools.mjs')).href);
  const { t } = await import(pathToFileURL(path.join(root, 'src', 'i18n.mjs')).href);
  const toolsDir = path.join(data, 'tools');
  mkdirSync(toolsDir, { recursive: true });
  const fakeCodex = path.join(toolsDir, 'fake-codex.mjs');
  writeFileSync(fakeCodex, [
    "const args = process.argv.slice(2);",
    READ_PROMPT + "() => {",
    "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
    "  const resume = args[1] === 'resume';",
    "  say({ type: 'thread.started', thread_id: resume ? args[args.length - 2] : 'thread-smoke' });",
    "  say({ type: 'item.started', item: { id: 'c1', type: 'command_execution', command: 'powershell.exe -Command \\'npm test\\'' } });",
    "  if (prompt.includes('SLOW')) { setTimeout(() => say({ type: 'item.completed', item: { id: 'c1', type: 'command_execution', command: 'npm test', exit_code: 0 } }), 700); setTimeout(() => {}, 30000); return; }",
    "  say({ type: 'item.completed', item: { id: 'c1', type: 'command_execution', command: 'npm test', exit_code: 0 } });",
    "  say({ type: 'item.completed', item: { id: 'f1', type: 'file_change', changes: [{ kind: 'update', path: process.cwd() + '/README.md' }] } });",
    "  const hook = args.some(a => a.startsWith('hooks.'));",
    "  const report = resume ? 'Resumed: ' + prompt.trim() : (prompt.startsWith('## Your role') ? 'ROLE ' : 'NO ROLE ') + (hook ? 'HOOK' : 'NO HOOK') + (args.includes('workspace-write') || args.includes('sandbox_mode=\"workspace-write\"') ? ' SANDBOX' : '');",
    "  say({ type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: report } });",
    "  say({ type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 4, output_tokens: 3 } });",
    "});",
  ].join('\n'));
  const fakeGrok = path.join(toolsDir, 'fake-grok.mjs');
  writeFileSync(fakeGrok, [
    "import { readFileSync } from 'node:fs';",
    "const args = process.argv.slice(2);",
    "const prompt = readFileSync(args[args.indexOf('--prompt-file') + 1], 'utf8');",
    "const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
    "const id = args.includes('-r') ? args[args.indexOf('-r') + 1] : args[args.indexOf('-s') + 1];",
    "say({ type: 'text', data: 'Checking ' }); say({ type: 'text', data: 'the tree.' });",
    "say({ type: 'tool_call', toolCallId: 'g1', toolName: 'run_terminal_command', status: 'pending', rawInput: { command: 'git -C . push origin main' } });",
    "say({ type: 'tool_call_update', toolCallId: 'g1', status: 'failed', content: [{ type: 'content', content: { type: 'text', text: 'Tool was not executed: Denied by permission policy: deny rule on bash matching \"*git *push*\"' } }] });",
    "const env = ['GROK_CLAUDE_HOOKS_ENABLED', 'GROK_CURSOR_MCPS_ENABLED'].every(k => process.env[k] === '0') ? 'NO OWN CONFIG' : 'OWN CONFIG';",
    "say({ type: 'text', data: (prompt.startsWith('## Your role') ? 'ROLE ' : 'NO ROLE ') + env + (args.filter(a => a === '--deny').length >= 6 ? ' DENY' : '') });",
    "say({ type: 'usage', usage: { input_tokens: 7, cache_read_input_tokens: 5, output_tokens: 2 } });",
    "say({ type: 'end', stopReason: 'end_turn', sessionId: id, usage: { input_tokens: 7, cache_read_input_tokens: 5, output_tokens: 2 }, num_turns: 2 });",
  ].join('\n'));
  process.env.CHIEFMATE_CODEX = fakeCodex;
  process.env.CHIEFMATE_GROK = fakeGrok;
  const base = { dir: toolsDir, system: 'You are the generalist.', model: 'claude-opus-5-5', maxMinutes: 5 };

  const codexLog = path.join(toolsDir, '01-generalist.jsonl');
  const events = [];
  const codex = runTool('codex', { ...base, prompt: 'Do the task', session: { id: 'not-yet' }, log: codexLog, onEvent: e => events.push(e) });
  const done = await codex.promise;
  expect(done.ok && done.text === 'ROLE NO HOOK SANDBOX' && done.session === 'thread-smoke', `the Codex step did not end with its report and its sandbox, with no hook: ${JSON.stringify(done)}`);
  expect(!codex.args.includes('-m') && codex.args.includes('--ignore-user-config'), "a Claude model went to Codex, or Codex read the owner's own configuration");
  expect(done.tokens.input === 10 && done.tokens.cacheRead === 4 && done.turns === 1, `Codex's usage was not counted: ${JSON.stringify(done.tokens)}`);
  expect(events.some(e => e.type === 'action' && e.doing === t('running the tests')) && events.some(e => e.type === 'action' && /README\.md/.test(e.text)) && !events.some(e => e.failed),
    `the Codex step's actions were not described as Claude Code's are: ${JSON.stringify(events)}`);
  const feed = readFileSync(codexLog, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  expect(feed.every(e => e.type === 'assistant') && feed.some(e => e.message.content[0].type === 'tool_use') && existsSync(path.join(toolsDir, '01-generalist.raw.jsonl')),
    "the Codex step's log is not in the shape the agent's panel reads, or its raw output was not kept");
  const again = await runTool('codex', { ...base, prompt: 'Use the other file', session: { id: done.session, resume: true }, log: codexLog }).promise;
  expect(again.ok && again.text === 'Resumed: Use the other file' && again.session === 'thread-smoke', `the Codex step was not resumed in the same thread: ${JSON.stringify(again)}`);
  const started = Date.now();
  const slow = runTool('codex', { ...base, prompt: 'SLOW', session: { id: 'x' }, log: path.join(toolsDir, 'slow.jsonl'), onEvent: e => e.type === 'action' && slow.interrupt() });
  const stopped = await slow.promise;
  const took = Date.now() - started;
  expect(stopped.interrupted && !stopped.error && took >= 600 && took < 20_000, `the Codex step's interruption did not wait for the action under way (${took} ms): ${JSON.stringify(stopped)}`);

  const grokLog = path.join(toolsDir, '02-writer.jsonl');
  const said = [];
  const grok = await runTool('grok', { ...base, prompt: 'Write', session: { id: 'grok-session-1' }, log: grokLog, onEvent: e => said.push(e) }).promise;
  expect(grok.ok && grok.text === 'ROLE NO OWN CONFIG DENY' && grok.session === 'grok-session-1', `the Grok step did not end with its report, its deny rules and without the owner's configuration: ${JSON.stringify(grok)}`);
  expect(said.some(e => e.type === 'say' && e.text === 'Checking the tree.') && said.some(e => e.failed && e.text.includes(t("Refused by Chiefmate's rules: {reason}", { reason: '' }).trim())),
    `Grok's text was not put together, or its refusal was not shown as Chiefmate's: ${JSON.stringify(said)}`);
  expect(existsSync(`${grokLog}.prompt.md`) && readFileSync(`${grokLog}.prompt.md`, 'utf8').includes('You are the generalist.'), "the Grok step's prompt file does not carry the agent's instructions");
  delete process.env.CHIEFMATE_CODEX;
  delete process.env.CHIEFMATE_GROK;
} catch (error) {
  failures.push(`crew tools checks: ${error.message}`);
}

// A tool chosen for one task (--tool), in this process with made-up runs (nothing runs): the run keeps it, the prompt
// of its step says how it runs, in a sensitive project too, the final review asks for its "Corrections:"
// line, and the run's end leaves the records "node src/cli.mjs tools" sums up.
try {
  const runs = await import(pathToFileURL(path.join(root, 'src', 'runs.mjs')).href);
  const tools = await import(pathToFileURL(path.join(root, 'src', 'tools.mjs')).href);
  const config = { owner: 'Owner', language: 'en', projects: { p: { name: 'P' } } };
  const access = { addDirs: [], denied: [], docs: null };
  const run = { id: 'smoke-tool', kind: 'task', project: 'p', title: 'Fix the conflict', branch: 'b', tool: 'codex', steps: [{ agent: 'generalist', part: 'Fix it', status: 'pending' }], review: { agent: 'manager', part: 'Review', status: 'pending' } };
  const parts = args => runs.promptParts({ run, previous: [], changes: '', traces: [], config, libraries: [], base: 'main', access, built: null, agents: {}, ...args });
  const text = args => parts(args).flatMap(x => x.lines).join('\n');
  expect(text({ step: run.steps[0], project: config.projects.p, finalReview: false }).includes('## Working on Codex'), "a task chosen for Codex does not tell its step how it runs");
  // A crew member that edits runs without the sandbox (the owner's decision of 20/12/2026); one in it is told of its limits.
  expect(process.platform !== 'win32' || (text({ step: run.steps[0], project: config.projects.p, finalReview: false }).includes('without Codex’s sandbox')
    && text({ step: run.steps[0], project: config.projects.p, finalReview: false, fullAccess: false }).includes('fails with EPERM')), "a step on Codex is not told how Windows runs its commands, without the sandbox or in it");
  expect(text({ step: run.steps[0], project: { name: 'P', sensitive: true }, finalReview: false }).includes('## Working on Codex'), 'a sensitive project kept a task chosen for Codex on Claude Code');
  expect(!text({ step: run.review, project: config.projects.p, finalReview: true }).includes('Corrections:'), 'the final review asked for corrections before any crew step ran');
  // Every crew step goes to its agent's record (src/agents.mjs): the review says what it fixed, member by member.
  const twoSteps = { ...run, steps: [{ agent: 'generalist', status: 'done', tool: 'claude' }, { agent: 'designer', status: 'done', tool: 'claude' }] };
  // A level 1 choice within the task goes to the manager (or the lead) with chat say, not to the owner (defect 83).
  const rules = text({ step: run.steps[0], project: config.projects.p, finalReview: false });
  expect(/A level 1 choice within your task[^\n]*not Owner's to make: ask it first of the manager with `[^`]* chat say "[^\n]*not with needs-you/.test(rules), "a crew step is not told to ask a level 1 choice of the manager before the owner");
  const both = text({ run: twoSteps, step: run.review, project: config.projects.p, finalReview: true, previous: twoSteps.steps });
  expect(both.includes('"Corrections: generalist: two claims without a source; designer: none"') && both.includes('"Retouches: none"') && !both.includes('ran on Codex'), 'the final review does not ask what it fixed in each member\'s work, apart from its retouches');
  expect(text({ step: run.steps[0], project: config.projects.p, finalReview: false }).includes('~~~agent-memory') && !both.includes('~~~agent-memory'),
    "a crew step does not get its memory, or the final review does");
  Object.assign(run.steps[0], { status: 'done', tool: 'codex', durationMs: 3 * 60000, report: 'Done.', model: 'gpt-x', effort: 'medium', levels: 'task', tokens: { input: 1000, output: 3000 } });
  const review = text({ step: run.review, project: config.projects.p, finalReview: true, previous: run.steps });
  expect(review.includes('ran on Codex') && review.includes('"Corrections:"') && !review.includes('## Working on'), 'the final review does not ask what it fixed in the work done on Codex, or left Claude Code');
  Object.assign(run, { status: 'done', checks: [{ command: 'npm test', ok: true }] });
  Object.assign(run.review, { status: 'done', report: '## Verdict\nCorrections: a test was missing\nApprove.' });
  tools.recordQuality(tools.qualityRecords(run, []));
  tools.recordQuality(tools.qualityRecords({ ...run, id: 'smoke-tool-2', review: { ...run.review, report: 'Corrections: none' } }, []));
  const out = execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'tools'], { env: process.env, stdio: 'pipe', windowsHide: true, encoding: 'utf8' });
  expect(/^Codex: 2 step\(s\), 50% approved with no correction, 1 corrected by the review, 0 failed, mean 3 min/m.test(out) && /^Grok: 0 step\(s\)/m.test(out) && /^ {2}task: 2 step\(s\)/m.test(out),
    `"tools" does not sum up the records by tool and kind of task: ${out}`);
  expect(/^By model and effort/m.test(out) && /^ {2}gpt-x · medium: 2 step\(s\), 50% approved with no correction, 1 corrected by the review, 0 failed, mean 3 min, mean 4k tokens; 2 chosen for the task$/m.test(out),
    `"tools" does not compare the steps by model and effort: ${out}`);
  expect(existsSync(path.join(data, 'manager', 'tools-quality.jsonl')), 'the records are not in data/manager/tools-quality.jsonl');
} catch (error) {
  failures.push(`task tool checks: ${error.message}`);
}

// Updating without waiting, in this process, with made-up hooks (no git, no restart, no real run or answer): the runs
// going on are asked to pause, the update waits for them and for the manager (interrupting it when asked), and when the
// new version does not go in, the paused work and the manager's queue go on.
try {
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const update = await import(src('update.mjs'));
  const { live, pauseAll, pauseLive, updatedTurn } = await import(src('runs.mjs'));
  const { queued } = await import(src('queue.mjs'));
  const { saveRun } = await import(src('store.mjs'));
  const { chat, deliverPending, removePending, sendToManager } = await import(src('manager.mjs'));
  expect(update.updateMode({}) === 'pause' && update.updateMode({ auto_update_mode: 'wait' }) === 'wait' && update.updateMode({ auto_update_mode: 'x' }) === 'pause', '"auto_update_mode" does not default to "pause", or "wait" is not kept');

  // A step at work is interrupted at a safe point, once; a run between steps is only marked.
  let interrupts = 0;
  live.set('smoke-pause-a', { run: 'smoke-pause-a', project: 'a', actions: [], process: { interrupt: () => interrupts++ } });
  // A run preparing its working copy (a download, say) has it stopped at once.
  live.set('smoke-pause-b', { run: 'smoke-pause-b', project: 'b', actions: [], process: null, preparing: new AbortController() });
  const asked = pauseAll();
  expect(asked.join() === 'smoke-pause-a,smoke-pause-b' && interrupts === 1 && live.get('smoke-pause-b').pauseRequest && !pauseLive('smoke-pause-a') && interrupts === 1, `the runs going on were not asked to pause once each: ${asked}`);
  expect(live.get('smoke-pause-b').preparing.signal.aborted, 'a pause for an update did not stop the preparation of a working copy');
  const turn = updatedTurn([{ text: 'Also fix the title', at: new Date().toISOString() }], { owner: 'Owner', language: 'en' });
  expect(turn.startsWith('Chiefmate was updated') && turn.includes('Continue from where you left off') && turn.includes('Also fix the title'), `a step resumed after the update is not told so, or loses the owner's message: ${turn}`);

  // The run paused for the update goes back to the front of the queue.
  saveRun({ id: 'smoke-q-old', project: 'a', status: 'queued', created: '2026-01-01T00:00:00Z', steps: [] });
  saveRun({ id: 'smoke-q-paused', project: 'b', status: 'queued', resumeFirst: true, created: '2026-01-02T00:00:00Z', steps: [] });
  const order = queued().map(r => r.id);
  expect(order.indexOf('smoke-q-paused') === 0 && order.includes('smoke-q-old'), `a run paused for the update does not resume first: ${order}`);
  saveRun({ id: 'smoke-q-old', project: 'a', status: 'canceled', created: '2026-01-01T00:00:00Z', steps: [] });
  saveRun({ id: 'smoke-q-paused', project: 'b', status: 'canceled', created: '2026-01-02T00:00:00Z', steps: [] });

  // The update itself: the crew pauses (two looks), then the manager's answer is interrupted, then the install fails.
  const calls = { interrupt: 0, resume: 0, apply: 0 };
  let busy = 2;
  let answering = true;
  let waitingShown = '';
  const hooks = {
    pollMs: 10,
    pauseRuns: () => (busy > 1 ? ['smoke-pause-a'] : []),
    // What the app shows while pausing: the runs the update waits for, with what they are doing.
    crewWaiting: () => [{ run: 'smoke-pause-a', title: 'Run A', project: 'a', doing: 'preparing the working copy' }],
    crewBusy: () => {
      waitingShown ||= (update.updateInfo.installing?.waitingFor ?? []).map(w => `${w.title}: ${w.doing}`).join();
      return busy-- > 0;
    },
    managerAnswering: () => answering,
    interruptManager: () => {
      calls.interrupt++;
      answering = false;
      return true;
    },
    resume: () => calls.resume++,
    apply: async job => {
      calls.apply++;
      // While the update is going on, a message to the manager waits in its queue, and nothing is delivered.
      const held = sendToManager('During the update');
      expect(job.stage === 'installing' && update.updating() && held.queued && !deliverPending() && !chat.responding, 'a message to the manager was delivered during the update');
      removePending(held.id);
      return false;
    },
  };
  const job = { since: new Date().toISOString(), by: 'owner', stage: 'pausing', paused: [], interruptManager: true };
  update.updateInfo.installing = job;
  const installed = await update.install(job, hooks);
  expect(!installed && calls.apply === 1 && calls.interrupt === 1 && calls.resume === 1 && job.paused.join() === 'smoke-pause-a', `the update did not pause the crew, interrupt the manager when asked and resume after a failed install: ${JSON.stringify({ installed, calls, job })}`);
  expect(update.updateInfo.installing === null && !update.updating(), 'a failed update kept holding the queue and the manager');
  expect(waitingShown === 'Run A: preparing the working copy' && job.waitingFor.length === 0, `the update did not say which runs it waits for while pausing, or kept them after: ${waitingShown}`);

  // Without "interrupt", the update waits for the answer to end.
  answering = true;
  setTimeout(() => (answering = false), 50);
  const waited = { ...hooks, interruptManager: () => (calls.interrupt++, true), crewBusy: () => false, apply: async () => true };
  const job2 = { since: new Date().toISOString(), by: 'auto', stage: 'pausing', paused: [], interruptManager: false };
  update.updateInfo.installing = job2;
  expect((await update.install(job2, waited)) && calls.interrupt === 1 && !answering, "the update interrupted the manager without being asked, or did not wait for its answer");
  update.updateInfo.installing = null;
  live.delete('smoke-pause-a');
  live.delete('smoke-pause-b');
} catch (error) {
  failures.push(`update checks: ${error.message}`);
}

// The power modes, in this process, with made-up hooks (nothing paused for real, closed or shut down): standby holds
// the queue and resumes it; a stop pauses the crew, interrupts the manager, counts down for a shutdown, saves "off",
// closes the crew's browsers and processes, shuts down and ends; one canceled resumes the work; a start after a stop
// is "on" again. A mission missed while off is late. As in the temporary Chiefmate, no notification reaches the screen.
const smokeBefore = process.env.CHIEFMATE_SMOKE;
process.env.CHIEFMATE_SMOKE = '1';
try {
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const power = await import(src('power.mjs'));
  const { readState, saveState } = await import(src('store.mjs'));
  const { updatedTurn } = await import(src('runs.mjs'));
  const schedule = await import(src('schedule.mjs'));
  const calls = [];
  let busy = 0;
  let answering = false;
  const hooks = {
    pollMs: 10, countdownMs: 60,
    pauseRuns: why => (calls.push(`pause:${why}`), busy > 0 ? ['smoke-power-a'] : []),
    pauseSessions: () => [],
    crewBusy: () => busy-- > 0,
    sessionsBusy: () => false,
    crewWaiting: () => [],
    managerAnswering: () => answering,
    interruptManager: () => (calls.push('interrupt'), (answering = false), true),
    resume: () => calls.push('resume'),
    updating: () => false,
    closeBrowsers: async () => calls.push('browsers'),
    stopCrew: async () => calls.push('crew'),
    powerOff: async () => calls.push('poweroff'),
    finish: async () => calls.push('finish'),
  };
  saveState({ ...readState(), power: { mode: 'off', since: new Date().toISOString(), target: 'stop', paused: ['x'] } });
  power.startPower(hooks);
  expect(!readState().power && power.powerInfo().mode === 'on' && !power.held(), 'a start after a stop did not turn Chiefmate back on');

  busy = 1;
  expect(power.setStandby(true).mode === 'standby' && power.held() && readState().power?.mode === 'standby' && calls.includes('pause:standby'), `standby did not hold the queue or pause the runs: ${calls}`);
  expect(power.setStandby(false).mode === 'on' && !power.held() && !readState().power && calls.at(-1) === 'resume', `back from standby, the queue did not go on: ${calls}`);
  expect(updatedTurn([], { owner: 'Owner', language: 'en' }, 'standby').startsWith('Chiefmate was put on standby'), 'a step resumed after standby is told of an update');

  calls.length = 0;
  busy = 2;
  answering = true;
  const job = { target: 'shutdown', since: new Date().toISOString(), stage: 'pausing', paused: [], sessions: [], waitingFor: [], countdownUntil: null, canceled: false };
  expect(await power.shutDown(job, hooks), 'a shutdown did not go to the end');
  const order = calls.filter(c => !c.startsWith('pause')).join();
  expect(calls[0] === 'pause:stop' && order === 'interrupt,browsers,crew,poweroff,finish' && job.paused.join() === 'smoke-power-a' && job.countdownUntil && readState().power?.mode === 'off',
    `a shutdown did not pause, interrupt the manager, count down, save "off", close and shut down in that order: ${calls} ${JSON.stringify(readState().power)}`);
  const { power: _off, ...cleared } = readState();
  saveState(cleared);

  // A stop canceled while it waits for the crew: nothing closes, the work goes on.
  calls.length = 0;
  busy = 1000;
  expect(power.stopSystem('stop').mode === 'stopping' && power.held() && power.stopping(), 'a stop did not hold the queue');
  await new Promise(resolve => setTimeout(resolve, 40));
  expect(power.cancelStop().mode === 'on' && !power.held() && calls.includes('resume'), `a canceled stop did not resume the work: ${calls}`);
  await new Promise(resolve => setTimeout(resolve, 40));
  expect(!calls.some(c => ['browsers', 'crew', 'finish', 'poweroff'].includes(c)) && !readState().power, `a canceled stop still closed something: ${calls}`);
  busy = 0;
  expect(power.powerOffCommand({ dryRun: true }).args.join(' ') === '/s /t 0', "Windows' shutdown is forced or delayed");

  // A restart, simulated (Windows' restart, the closing and the windows are made up): refused without a reason or while
  // a live session's turn goes on; it pauses for "reboot", counts down, saves "off" with who asked and why, and restarts
  // Windows, never forced. The watchdog brings back a Chiefmate restarted this way, never one shut down.
  const { listRuns, readRun, saveRun } = await import(src('store.mjs'));
  const { DATA, readJson, writeJson } = await import(src('util.mjs'));
  expect(power.rebootRefusal({ reason: '' }, hooks) && power.rebootRefusal({ reason: 'x' }, { ...hooks, sessionsBusy: () => true }) && !power.rebootRefusal({ reason: 'x' }, hooks),
    "a restart went without a reason, or in the middle of a live session's turn");
  let noReason = '';
  try {
    power.stopSystem('reboot', { by: 'manager', reason: ' ' });
  } catch (error) {
    noReason = error.message;
  }
  expect(noReason && !power.stopping(), 'a restart with no reason began');
  calls.length = 0;
  busy = 1;
  hooks.powerOff = async target => calls.push(`poweroff:${target}`);
  const reason = 'a file of the working copy locked by the antivirus';
  const rebootJob = { target: 'reboot', since: new Date().toISOString(), by: 'manager', reason, stage: 'pausing', paused: [], sessions: [], waitingFor: [], countdownUntil: null, canceled: false };
  expect(await power.shutDown(rebootJob, hooks), 'a restart did not go to the end');
  const off = readState().power;
  expect(calls[0] === 'pause:reboot' && calls.at(-2) === 'poweroff:reboot' && calls.at(-1) === 'finish' && rebootJob.countdownUntil
    && off?.mode === 'off' && off.target === 'reboot' && off.by === 'manager' && off.reason === reason && off.paused.join() === 'smoke-power-a',
    `a restart did not pause, count down, save who asked and why, and restart Windows: ${calls} ${JSON.stringify(off)}`);
  expect(power.powerOffCommand({ dryRun: true, target: 'reboot' }).args.join(' ') === '/r /t 0', "Windows' restart is forced or delayed");
  const since = Date.parse(off.since);
  const late = since + 20 * 60_000;
  expect(power.offOnPurpose(off, since - 60_000) && !power.offOnPurpose(off, since + 60_000) && power.offOnPurpose({ ...off, target: 'shutdown' }, since + 60_000)
    && !power.offOnPurpose(off, since - 60_000, late) && power.offOnPurpose({ ...off, target: 'shutdown' }, since - 60_000, late),
    'the watchdog would leave off a Chiefmate whose computer restarted (or never did), or bring back one the owner shut down');
  // Back after the restart: on again, the windows of the live sessions and the app's window open again, the log says so.
  let reopenedAt = null;
  let appWindows = 0;
  const openApp = () => appWindows++;
  power.startPower({ ...hooks, boot: since + 30_000, reopenWindows: boot => ((reopenedAt = boot), ['smoke-window']), openApp });
  expect(!readState().power && power.powerInfo().mode === 'on' && reopenedAt === since + 30_000 && appWindows === 1 && power.powerLog().at(-1)?.outcome === 'back' && power.powerLog().at(-1).by === 'manager',
    `back from a restart, Chiefmate is not on, the windows did not open again or the log missed it: ${JSON.stringify([appWindows, power.powerLog().at(-1)])}`);
  // A restart Windows did not make (a program held it): on again once the watchdog brings Chiefmate back, no window
  // opened again (none was closed), the app's neither (a start after a recent note, as an update's), and the log says it
  // did not restart.
  saveState({ ...readState(), power: off });
  let reopenedAgain = false;
  power.startPower({ ...hooks, boot: since - 60_000, reopenWindows: () => ((reopenedAgain = true), []), openApp });
  expect(!readState().power && power.powerInfo().mode === 'on' && !reopenedAgain && appWindows === 1 && power.powerLog().at(-1)?.outcome === 'not-restarted',
    `a restart Windows did not make was taken for one, or its windows opened again: ${JSON.stringify([appWindows, power.powerLog().at(-1)])}`);
  // The app's window opens on the first start since the computer started only: never without a note of being alive
  // (the first start of a version that keeps them, as through an update), nor after a note newer than the start.
  expect(power.firstSinceBoot({ last: new Date(since - 1000).toISOString(), boot: since }) && !power.firstSinceBoot({ last: null, boot: since })
    && !power.firstSinceBoot({ last: new Date(since + 1000).toISOString(), boot: since }), "the app's window would open on a start that is not the first since the computer started");

  // The computer went down without a stop (a power cut): Chiefmate's last note of being alive is older than the
  // computer's start. The runs it cut off (still running, or failed a moment before) go back to the front of the queue;
  // one that failed long before stays failed, and so does a step of a running run that failed long before. The records
  // already running or failed here are put back afterwards.
  const t0 = Date.now();
  const last = new Date(t0 - 10 * 60_000).toISOString();
  const boot = t0 - 5 * 60_000;
  const kept = listRuns().filter(r => ['running', 'failed'].includes(r.status));
  const cutRun = (id, status, ended, steps) => saveRun({ id, kind: 'task', project: 'Sample', title: id, status, created: new Date(t0 - 3600_000).toISOString(), ended, steps });
  cutRun('smoke-cut-running', 'running', null, [
    { agent: 'writer', status: 'failed', ended: new Date(t0 - 60 * 60_000).toISOString(), error: 'a real error' },
    { agent: 'generalist', status: 'failed', ended: new Date(t0 - 11 * 60_000).toISOString(), error: 'claude exited with code 1' },
    { agent: 'designer', status: 'running' },
  ]);
  cutRun('smoke-cut-failed', 'failed', new Date(t0 - 11 * 60_000).toISOString(), [{ agent: 'generalist', status: 'failed', error: 'claude exited with code 1' }, { agent: 'designer', status: 'pending' }]);
  cutRun('smoke-cut-old', 'failed', new Date(t0 - 60 * 60_000).toISOString(), [{ agent: 'generalist', status: 'failed', error: 'a real error' }]);
  expect(power.cutOff({ power: null, last, boot }) && !power.cutOff({ power: { mode: 'off' }, last, boot }) && !power.cutOff({ power: null, last: new Date(boot + 1000).toISOString(), boot }),
    'a computer that went down without a stop was not found, or a stop or a plain restart of Chiefmate was taken for one');
  power.beat(last);
  let windowsBack = null;
  power.startPower({ ...hooks, boot, reopenWindows: b => ((windowsBack = b), []), openApp });
  const [running, failed, old] = ['smoke-cut-running', 'smoke-cut-failed', 'smoke-cut-old'].map(readRun);
  expect(running.status === 'queued' && running.resumeFirst && running.cutOff?.was === 'running' && running.steps.map(s => s.status).join() === 'failed,pending,pending'
    && failed.status === 'queued' && failed.resumeFirst && !failed.ended && !failed.result && failed.steps[0].status === 'pending' && !failed.steps[0].error
    && old.status === 'failed' && windowsBack === boot && appWindows === 2 && power.powerLog().at(-1)?.action === 'cut-off' && Date.parse(power.lastBeat()) > t0 - 1000,
    `the runs cut off by a power cut were not put back at the front of the queue, or an old failure was: ${JSON.stringify([running, failed, old].map(r => [r.status, r.resumeFirst, r.steps.map(s => s.status)]))}`);
  // Nothing of this check stays in the queue for a later one to start.
  for (const id of ['smoke-cut-running', 'smoke-cut-failed', 'smoke-cut-old']) rmSync(path.join(DATA, 'runs', `${id}.json`), { force: true });
  for (const r of kept) saveRun(r);

  // The manager's restart outside away mode waits for the owner's yes on a card: refused while a live session's turn
  // goes on (the card stays), started with the yes (then canceled here), and an old yes does nothing.
  const decisions = await import(src('decisions.mjs'));
  const asked = decisions.askReboot({ by: 'manager', reason, runs: [{ title: 'A run', project: 'Sample' }], sessions: [] });
  expect(decisions.askReboot({ by: 'manager', reason }).id === asked.id && asked.reboot?.yes && asked.options.length === 2, 'a second restart question was asked while one waits, or it has no yes');
  const cardsNow = () => decisions.decisionCards({ attention: decisions.openQuestions().map(q => ({ id: `question:${q.id}`, kind: 'question', level: 'urgent' })), items: [] });
  const card = `question:${asked.id}`;
  power.startPower({ ...hooks, sessionsBusy: () => true });
  const busyAnswer = await decisions.decide({ card, action: 'answer', option: asked.reboot.yes }, cardsNow()).then(() => '', error => error.message);
  expect(busyAnswer && decisions.openQuestions().some(q => q.id === asked.id) && !power.stopping(), "a restart confirmed during a live session's turn began, or its card closed");
  calls.length = 0;
  power.startPower({ ...hooks, sessionsBusy: () => false, crewBusy: () => true, countdownMs: 60_000 });
  const yes = await decisions.decide({ card, action: 'answer', option: asked.reboot.yes }, cardsNow());
  const going = power.powerInfo();
  expect(yes.reboot && going.mode === 'stopping' && going.target === 'reboot' && going.by === 'manager' && going.reason === reason && power.powerLog().at(-1)?.confirmedBy === 'owner',
    `the owner's yes did not start the manager's restart: ${JSON.stringify([yes, going])}`);
  expect(power.cancelStop().mode === 'on' && power.powerLog().at(-1)?.outcome === 'canceled', 'a restart could not be canceled');
  await new Promise(resolve => setTimeout(resolve, 40));
  const stale = decisions.askReboot({ by: 'manager', reason });
  const questionsPath = path.join(DATA, 'manager', 'questions.json');
  writeJson(questionsPath, readJson(questionsPath, []).map(q => (q.id === stale.id ? { ...q, at: new Date(t0 - 31 * 60_000).toISOString() } : q)));
  const staleAnswer = await decisions.decide({ card: `question:${stale.id}`, action: 'answer', option: stale.reboot.yes }, cardsNow()).then(() => '', error => error.message);
  expect(staleAnswer && !power.stopping() && !decisions.openQuestions().some(q => q.id === stale.id), 'a restart confirmed over 30 minutes late began, or its card stayed');
  // Asked again once the card's confirmation is no longer valid, a fresh card replaces it; its "no" is not the card's
  // own "Not now", and the manager recommends the restart it asks for.
  const older = decisions.askReboot({ by: 'manager', reason });
  writeJson(questionsPath, readJson(questionsPath, []).map(q => (q.id === older.id ? { ...q, at: new Date(t0 - 31 * 60_000).toISOString() } : q)));
  const fresh = decisions.askReboot({ by: 'manager', reason });
  const { t: say } = await import(src('i18n.mjs'));
  expect(fresh.id !== older.id && !decisions.openQuestions().some(q => q.id === older.id) && !fresh.options.includes(say('Not now')) && fresh.recommend === fresh.reboot.yes,
    `a stale restart card was handed out again, or its options clash with the card's own "Not now": ${JSON.stringify([older.id, fresh])}`);
  await decisions.decide({ card: `question:${fresh.id}`, action: 'discard' }, cardsNow());
  busy = 0;

  const at = Date.now();
  expect(schedule.isLate(new Date(at - 30 * 60_000), at) && !schedule.isLate(new Date(at - 10 * 60_000), at), 'a mission missed for 30 minutes is not late, or one 10 minutes behind is');
} catch (error) {
  failures.push(`power checks: ${error.message}`);
} finally {
  if (smokeBefore === undefined) delete process.env.CHIEFMATE_SMOKE;
  else process.env.CHIEFMATE_SMOKE = smokeBefore;
}

// A command stopped by its time limit or by a pause ends with every process it started (on Windows, git's download
// helper outlived git and held its output open); a working copy is made borrowing your own clone's objects, and a
// preparation stopped, or a lock left by a git cut off, leaves nothing in the way of the next one.
{
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { prepareWorkspace, run } = await import(src('workspace.mjs'));
  const { WORKSPACES } = await import(src('util.mjs'));
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const alive = pid => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  const tree = "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'inherit' }); console.log('grandchild ' + c.pid); setTimeout(() => {}, 60000);";
  for (const how of ['timeout', 'aborted']) {
    let grandchild = 0;
    try {
      const controller = new AbortController();
      if (how === 'aborted') setTimeout(() => controller.abort(), 1500);
      const started = Date.now();
      const r = await run(process.execPath, ['-e', tree], root, { maxMinutes: how === 'timeout' ? 0.025 : 5, signal: controller.signal });
      grandchild = Number(r.output.match(/grandchild (\d+)/)?.[1]) || 0;
      expect(r.stopped === how && r.code !== 0, `a command was not reported as stopped (${how}): ${JSON.stringify(r)}`);
      await pause(500);
      // The whole tree is ended on Windows only (taskkill /T); elsewhere the command itself.
      if (process.platform === 'win32') expect(grandchild && !alive(grandchild) && Date.now() - started < 8000, `a command stopped (${how}) left a process it started running`);
    } catch (error) {
      failures.push(`stopping a command (${how}): ${error.message}`);
    } finally {
      if (grandchild && alive(grandchild)) process.kill(grandchild);
    }
  }

  const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-clone-'));
  const hadWorkspaces = existsSync(WORKSPACES);
  const id = `smoke-${process.pid}`;
  const copy = path.join(WORKSPACES, id);
  try {
    const origin = path.join(temp, 'origin');
    const mine = path.join(temp, 'mine');
    const g = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', ...a], { stdio: 'pipe' });
    mkdirSync(origin);
    g(origin, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(origin, 'a.txt'), 'one\n');
    g(origin, 'add', '-A');
    g(origin, 'commit', '-qm', 'one');
    execFileSync('git', ['clone', '-q', origin, mine], { stdio: 'pipe' });
    const project = { repository: origin, local_clone: mine };
    const stopped = new AbortController();
    stopped.abort();
    const refused = await prepareWorkspace(id, project, 'main', () => {}, { signal: stopped.signal }).then(() => null, error => error);
    expect(refused?.name === 'AbortError' && !existsSync(copy) && !existsSync(`${copy}.partial`), `a preparation stopped by a pause did not stop, or left a copy behind: ${refused?.message}`);
    const dir = await prepareWorkspace(id, project, 'main');
    const alternates = readFileSync(path.join(dir, '.git', 'objects', 'info', 'alternates'), 'utf8').trim().replaceAll('\\', '/').toLowerCase();
    expect(alternates.endsWith(`${path.basename(temp)}/mine/.git/objects`.toLowerCase()) && existsSync(path.join(dir, 'a.txt')), `the first copy of a project did not borrow the objects of your own clone: ${alternates}`);
    writeFileSync(path.join(dir, '.git', 'index.lock'), '');
    await prepareWorkspace(id, project, 'main');
    expect(!existsSync(path.join(dir, '.git', 'index.lock')), 'a lock left by a git cut off was not cleared');
  } catch (error) {
    failures.push(`preparing a working copy: ${error.message}`);
  } finally {
    rmSync(copy, { recursive: true, force: true });
    rmSync(`${copy}.partial`, { recursive: true, force: true });
    if (!hadWorkspaces) rmSync(WORKSPACES, { recursive: true, force: true });
    rmSync(temp, { recursive: true, force: true });
  }
}

// Without the server: the crews by project, what a step may see, the command line and the prompt builder,
// with made-up settings, folders and documents (nothing personal).
try {
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { projectCrew } = await import(src('config.mjs'));
  const { stepAccess, stepMcp } = await import(src('access.mjs'));
  const { claudeArgs } = await import(src('claude.mjs'));
  const { assemble, assembleBlocks, parseBlocks } = await import(src('prompts.mjs'));
  const { pickNext } = await import(src('queue.mjs'));
  const { planSession, reopenWindows, savedConversation, sessionArgs, sessionIdOf } = await import(src('sessions.mjs'));

  // The queue: runs of different projects at once, up to the limit; one per project, in order; not before their time.
  const later = new Date(Date.now() + 3600_000).toISOString();
  const waiting = [
    { id: 'a1', project: 'a' }, { id: 'a2', project: 'a' }, { id: 'b1', project: 'b', notBefore: later }, { id: 'b2', project: 'b' },
    { id: 'c1', project: 'c' }, { id: 'd1', project: 'd' },
  ];
  expect(pickNext(waiting, [], 3).map(r => r.id).join() === 'a1,b2,c1', `the queue picked the wrong runs to go on at once: ${pickNext(waiting, [], 3).map(r => r.id).join()}`);
  expect(pickNext(waiting, ['a', 'c'], 5).map(r => r.id).join() === 'b2,d1', "the queue started a second run of a project that has one going on");
  expect(pickNext(waiting, [], 0).length === 0, 'the queue went past the limit of runs at once');

  const agents = {
    manager: { id: 'manager', name: 'Chiefmate', instructions: 'm' },
    generalist: { id: 'generalist', name: 'Generalist', instructions: 'g' },
    designer: { id: 'designer', name: 'Designer', instructions: 'd' },
  };
  const config = {
    projects: {
      alpha: { name: 'Alpha', docs: 'lib/DocsALPHA', crew: { builder: { agent: 'generalist', name: 'Builder', extra_instructions: 'Alpha only.' } }, mcp: ['browser'] },
      beta: { name: 'Beta' },
    },
    mcp_servers: { browser: { command: 'npx', args: ['some-mcp-server'] } },
  };
  const alpha = projectCrew(config, 'alpha', agents);
  expect(Object.keys(alpha).sort().join() === 'builder,manager', "a project's own crew is not just its members and the manager");
  expect(alpha.builder.base === 'generalist' && alpha.builder.instructions.includes('Alpha only.'), "a member of a project's crew lost its base agent or its instructions");
  expect(Object.keys(projectCrew(config, 'beta', agents)).length === 3, 'a project without a crew does not get the general crew');

  // The team leads: a member "lead" of the project's crew, on the leads' own base (or the manager's), that never edits; its plan (at most
  // three tasks, members of the crew only), its memory and what the manager sees.
  const leads = await import(src('leads.mjs'));
  const leadConfig = {
    owner: 'Owner',
    projects: {
      gamma: { name: 'Gamma', lead: { name: 'Gamma lead', extra_instructions: 'Gamma only.' }, crew: { generalist: {}, front: { agent: 'designer', name: 'Front' } } },
      delta: { name: 'Delta', lead: { agent: 'generalist' } },
      epsilon: { name: 'Epsilon', lead: { agent: 'manager' } },
    },
  };
  const gamma = projectCrew(leadConfig, 'gamma', { ...agents, manager: { ...agents.manager, tools: ['Bash', 'Read', 'Edit', 'Write'] } });
  const lead = gamma.lead;
  expect(lead?.base === 'lead' && lead.name === 'Gamma lead' && lead.instructions.includes('Gamma only.') && lead.instructions.includes('team lead of Gamma'), "a project's team lead lost its base agent, its name or its instructions");
  const onManager = projectCrew(leadConfig, 'epsilon', { ...agents, manager: { ...agents.manager, tools: ['Bash', 'Read', 'Edit', 'Write'] } }).lead;
  expect(onManager?.base === 'manager' && [lead, onManager].every(l => !l.tools.includes('Edit') && !l.tools.includes('Write') && l.disallowed.includes('Edit')), 'a team lead may edit the project, or "agent": "manager" no longer gives the old base');
  expect(projectCrew(leadConfig, 'delta', agents).lead?.base === 'generalist' && !projectCrew(config, 'alpha', agents).lead, 'a lead was based on the wrong agent, or a project without "lead" got one');
  const ask = { id: 'smoke-ask', kind: 'ask', project: 'gamma', title: 'Gamma lead: x', instruction: 'Improve the home page', steps: [leads.leadPlanStep('Improve the home page')], review: { agent: 'manager', status: 'pending' } };
  const memoryBlock = '~~~project-memory\n# Gamma\n- 2026-01-02: home page asked\n~~~';
  Object.assign(ask.steps[0], { status: 'done', report: `Plan below.\n\n~~~chiefmate-plan\n${JSON.stringify({ tasks: [
    { agent: 'front', task: 'Redo the header' }, { agent: 'nobody', task: 'x' }, { agent: 'Generalist', task: 'Fix the links' }, { agent: 'generalist', task: 'Test' }, { agent: 'front', task: 'One too many' },
  ], note: 'Two members' })}\n~~~\n\n${memoryBlock}` });
  const taken = leads.takeMemory(ask.steps[0].report);
  expect(taken.memory === '# Gamma\n- 2026-01-02: home page asked' && !taken.report.includes('project-memory') && taken.report.includes('chiefmate-plan'), 'the project memory was not taken out of the lead\'s report');
  leads.saveMemory('gamma', taken.memory);
  expect(leads.readMemory('gamma').startsWith('# Gamma') && leads.memoryInfo('gamma')?.lines === 2, 'the project memory was not saved where the lead reads it');
  const plan = leads.applyPlan(ask, ask.steps[0], gamma);
  expect(plan.tasks.map(x => x.agent).join() === 'front,generalist,generalist' && plan.dropped.length === 2, `the lead's plan was not kept to three tasks of the crew: ${JSON.stringify(plan)}`);
  expect(ask.steps.map(s => `${s.agent}${s.role ? `/${s.role}` : ''}`).join() === 'lead/plan,front,generalist,generalist,lead/review' && ask.steps[1].by === 'lead' && ask.lead.plan.note === 'Two members', `the plan's tasks did not become the run's steps: ${ask.steps.map(s => s.agent).join()}`);
  const prompt = leads.leadLines({ run: ask, step: ask.steps[0], agents: gamma, memory: leads.readMemory('gamma'), base: 'main' }).join('\n');
  expect(prompt.includes('~~~chiefmate-plan') && prompt.includes('`front` (Front') && !prompt.includes('`lead`') && prompt.includes('home page asked'), "the lead's planning prompt lacks the format, the crew or the memory");
  expect(leads.memberLines({ run: ask, step: ask.steps[1], lead, memory: 'Remember X' }).join('\n').includes('Task 1 of 3'), 'a planned task does not say which request it is part of');
  ask.lead.opinion = 'Approve with caveats.';
  expect(leads.finalReviewLines(ask, lead).join('\n').includes('Approve with caveats.'), "the manager's final review does not get the lead's opinion");
  ask.steps[0].status = 'running';
  expect(leads.leadSituation('gamma', lead, ask, null).includes('planning the request "Improve the home page"') && leads.leadSituation('gamma', lead, null, null).includes('off'), "the manager's line about the lead is wrong");
  const empty = { id: 'smoke-ask-2', kind: 'ask', project: 'gamma', steps: [{ ...leads.leadPlanStep('x'), status: 'done', report: '~~~chiefmate-plan\n{"tasks": [], "note": "Already done"}\n~~~' }], review: { agent: 'manager', status: 'pending' } };
  leads.applyPlan(empty, empty.steps[0], gamma);
  expect(empty.review.status === 'skipped' && empty.steps.length === 1 && empty.lead.plan.note === 'Already done', 'a plan with no task did not skip the rest of the run');
  // What a lead changes through the shell (a file, a commit) is dropped after its step: the working copy goes back.
  const { discardSince, headCommit } = await import(src('workspace.mjs'));
  const repo = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-git-'));
  try {
    const g = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', ...a], { stdio: 'pipe' });
    g('init', '-q');
    writeFileSync(path.join(repo, 'a.txt'), 'one\n');
    g('add', '-A');
    g('commit', '-qm', 'one');
    const before = await headCommit(repo);
    expect(!(await discardSince(repo, before)), 'a lead step that changed nothing was said to have changed files');
    writeFileSync(path.join(repo, 'a.txt'), 'two\n');
    g('commit', '-qam', 'two');
    writeFileSync(path.join(repo, 'new.txt'), 'x\n');
    expect(await discardSince(repo, before) && (await headCommit(repo)) === before && !existsSync(path.join(repo, 'new.txt')), "a lead's changes were not dropped");
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
  // The crew writes to its lead first (src/manager.mjs, leadFirst): a member's step goes to the lead; the lead's own
  // step, the final review, a project without a lead and a live session go to the manager. A defect a member reports
  // waits with the lead, off the manager's list, until the lead passes it on.
  const { leadFirst } = await import(src('manager.mjs'));
  const defectsModule = await import(src('defects.mjs'));
  writeFileSync(path.join(data, 'runs', 'smoke-lead.json'), JSON.stringify({
    id: 'smoke-lead', kind: 'task', project: 'gamma', title: 'Gamma: smoke', status: 'done', created: new Date().toISOString(), level: 1,
    steps: [{ agent: 'front', status: 'done' }, { agent: 'lead', role: 'review', status: 'done' }], review: { agent: 'manager', status: 'pending' },
  }));
  const toGamma = leadFirst({ run: 'smoke-lead', step: '1' }, leadConfig);
  expect(toGamma?.project === 'gamma' && toGamma.agent === 'front' && toGamma.name === 'Gamma lead', `a member's message did not go to its lead: ${JSON.stringify(toGamma)}`);
  expect(!leadFirst({ run: 'smoke-lead', step: '2' }, leadConfig) && !leadFirst({ run: 'smoke-lead', step: '3' }, leadConfig) && !leadFirst({ run: 'smoke-feed', step: '1' }, leadConfig) && !leadFirst({ session: 'smoke-session' }, leadConfig),
    "the lead's own step, the final review, a project without a lead or a live session went to a lead");
  const heldDefect = defectsModule.reportDefect('Gamma: the build command is missing from the docs. Expected: the command to build.', { kind: 'step', id: 'smoke-lead', step: 1 }, { holdFor: 'gamma' });
  expect(heldDefect.held && heldDefect.defect.held?.project === 'gamma' && !defectsModule.defectsLine().includes('build command is missing'), "a defect waiting with the lead was in the manager's list");
  defectsModule.releaseDefect(heldDefect.defect.id, { note: 'A real defect of Chiefmate', lead: 'Gamma lead', news: false });
  expect(defectsModule.defectsLine().includes('build command is missing'), "a defect the lead passed on did not reach the manager's list");
  defectsModule.closeDefect(heldDefect.defect.id, 'smoke', 'owner');
  // Held by the lead, then reported from outside its crew too: the manager's at once; again from the crew, it stays.
  const twice = 'Gamma: the deploy log prints no error at all. Expected: the error.';
  const heldAgain = defectsModule.reportDefect(twice, { kind: 'step', id: 'smoke-lead', step: 1 }, { holdFor: 'gamma' });
  expect(defectsModule.reportDefect(twice, { kind: 'step', id: 'smoke-lead', step: 1 }, { holdFor: 'gamma' }).repeated && defectsModule.openDefects().find(d => d.id === heldAgain.defect.id)?.held, 'a defect reported again by the same crew left its lead');
  expect(defectsModule.reportDefect(twice, { kind: 'session', id: 'smoke-session' }).repeated && !defectsModule.openDefects().find(d => d.id === heldAgain.defect.id)?.held && defectsModule.defectsLine().includes('deploy log prints no error'),
    "a defect waiting with a lead and reported from outside its crew did not reach the manager");
  defectsModule.closeDefect(heldAgain.defect.id, 'smoke', 'owner');

  const mcp = stepMcp(config, config.projects.alpha, alpha.builder);
  expect(mcp.names.join() === 'browser' && mcp.tools.join() === 'mcp__browser', "the project's MCP server was not released");

  const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-'));
  try {
    const ws = path.join(temp, 'workspaces');
    for (const d of ['alpha', 'beta', '.library/lib/DocsALPHA', '.library/lib/DocsBETA', '.library/lib/Notes', '.library/other']) mkdirSync(path.join(ws, d), { recursive: true });
    const libraries = [{ id: 'lib', dir: path.join(ws, '.library', 'lib') }];
    const access = stepAccess({ config, projectId: 'alpha', project: config.projects.alpha, libraries, workspaces: ws, data: path.join(temp, 'data') });
    const denied = access.denied.join('\n');
    expect(access.addDirs.length === 1 && access.addDirs[0].endsWith('DocsALPHA'), 'a step got more than its own documentation folder');
    for (const name of ['beta', 'DocsBETA', 'Notes', 'other', 'data']) expect(denied.includes(`/${name}/**)`), `a step was not denied ${name}`);
    expect(!denied.includes('DocsALPHA') && !/\/alpha\/\*\*\)/.test(denied), "a step was denied its own folders");
    expect(/^Read\(\/\/[a-z]\//.test(access.denied[0]) || access.denied[0].startsWith('Read(///'), 'the permission rules do not use absolute paths');

    // A document of a library the task cites reaches its step: open to read with its path in the prompt, unless it is
    // another project's or a private folder; a project's documentation deep in a library leaves its neighbors closed.
    const { citedDocs, citedLibraries } = await import(src('access.mjs'));
    const cws = path.join(temp, 'cited');
    for (const f of ['lib/PROJECTS/alpha/strategy.md', 'lib/PROJECTS/beta/plan.md', 'lib/PROJECTS/shared.md', 'lib/Studies/market.md', 'lib/Studies/notes.md', 'lib/DocsBETA/secret.md', 'lib/README.md', 'other/x.md']) {
      mkdirSync(path.dirname(path.join(cws, '.library', f)), { recursive: true });
      writeFileSync(path.join(cws, '.library', f), 'x');
    }
    mkdirSync(path.join(cws, 'alpha', 'docs'), { recursive: true });
    writeFileSync(path.join(cws, 'alpha', 'docs', 'x.md'), 'x');
    const libConfig = { library: { lib: { name: 'Notes library', repository: 'owner/lib' } }, projects: { alpha: { name: 'Alpha', docs: 'lib/PROJECTS/alpha' }, beta: { docs: 'lib/DocsBETA' } } };
    const task = `Start from lib/Studies/market.md and \`PROJECTS/alpha/strategy.md\` §3, then ${path.join(cws, '.library', 'lib', 'PROJECTS', 'shared.md')}. Not lib/DocsBETA/secret.md, lib/PROJECTS/beta/plan.md, lib/Studies/gone.md nor docs/x.md.`;
    const cited = citedDocs([task], { config: libConfig, projectId: 'alpha', project: libConfig.projects.alpha, copy: path.join(cws, 'alpha'), workspaces: cws });
    const seen = cited.map(c => `${c.name} ${c.status}`).sort().join(', ');
    expect(seen === 'lib/DocsBETA/secret.md private, lib/PROJECTS/alpha/strategy.md ok, lib/PROJECTS/beta/plan.md private, lib/PROJECTS/shared.md ok, lib/Studies/gone.md missing, lib/Studies/market.md ok', `the documents a task cites were read wrong: ${seen}`);
    expect(citedDocs([task], { config: libConfig, projectId: 'alpha', project: libConfig.projects.alpha, manager: true, workspaces: cws }).every(c => c.status !== 'private'), 'the manager was kept from a document a task cites');
    expect(citedLibraries(['see "Notes library/Studies/x.md"'], { config: libConfig, workspaces: cws }).join() === 'lib', 'a library cited by its name is not brought up to date for the run');
    const libs = [{ id: 'lib', dir: path.join(cws, '.library', 'lib') }];
    const opened = stepAccess({ config: libConfig, projectId: 'alpha', project: libConfig.projects.alpha, libraries: libs, cited, workspaces: cws, data: path.join(temp, 'data') });
    const rules = opened.denied.join('\n');
    expect(opened.addDirs.some(d => d.endsWith('Studies')) && opened.addDirs.some(d => d.endsWith('PROJECTS')) && !opened.whole.length, `a cited document's folder was not given to the step: ${opened.addDirs.join(', ')}`);
    for (const name of ['Studies/notes.md)', 'PROJECTS/beta/**)', 'DocsBETA/**)', 'lib/README.md)', 'other/**)']) expect(rules.includes(`/${name}`), `a step was not denied ${name} beside the documents it reads`);
    expect(!/market\.md|strategy\.md|shared\.md|PROJECTS\/alpha|Studies\/\*\*/.test(rules), 'a step was denied a document its task cites');
    const before = stepAccess({ config: libConfig, projectId: 'alpha', project: libConfig.projects.alpha, libraries: libs, workspaces: cws, data: path.join(temp, 'data') }).denied.join('\n');
    expect(before.includes('/PROJECTS/beta/**)') && before.includes('/lib/Studies/**)'), "another project's folder beside a project's documentation is open to it, or a library it doesn't cite is");
    const { promptParts } = await import(src('runs.mjs'));
    const citedRun = { id: 'smoke-cited', kind: 'task', project: 'alpha', title: 'Plan', branch: 'b', steps: [{ agent: 'generalist', part: task, status: 'pending' }] };
    const told = promptParts({ run: citedRun, step: citedRun.steps[0], project: libConfig.projects.alpha, previous: [], finalReview: false, changes: '', traces: [], config: { ...libConfig, owner: 'Owner' }, libraries: libs, base: 'main', access: opened, built: null, agents: {} })
      .find(p => p.key === 'cited')?.lines.join('\n') ?? '';
    expect(told.includes('## Documents this task cites') && told.includes(path.join(cws, '.library', 'lib', 'Studies', 'market.md')) && /secret\.md`: not open to this step/.test(told) && /gone\.md`: not in the library's copy/.test(told), `a step is not told where the documents its task cites are: ${told}`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }

  // Playwright's browser: the project's own profile in data/browsers, the window's name, the theme and Chiefmate's mark.
  const { browserServers, BROWSERS } = await import(src('browsers.mjs'));
  const servers = {
    playwright: { command: 'npx', args: ['@playwright/mcp@latest'] },
    chosen: { command: 'npx', args: ['@playwright/mcp@latest', '--user-data-dir', 'x'] },
    other: { command: 'node', args: ['tool.js'] },
  };
  const browserTask = browserServers(config, servers, { project: 'alpha', owner: 'run:smoke-1', task: 'Fix the "contact" page' });
  const browserArgs = browserTask.playwright.args;
  const launch = JSON.parse(readFileSync(browserArgs[browserArgs.indexOf('--config') + 1], 'utf8'));
  const profileDir = path.join(BROWSERS, 'alpha', 'profile');
  expect(launch.browser.userDataDir === profileDir && existsSync(profileDir), "the project's browser has no profile of its own in data/browsers");
  expect(launch.browser.launchOptions.args.includes(`--window-name=${config.projects.alpha.name ?? 'alpha'} · Fix the contact page`), "the browser's window is not named after the project and the task");
  expect(launch.browser.launchOptions.args.includes('--chiefmate-browser=run:smoke-1'), "the browser does not carry its task's mark");
  expect(JSON.parse(readFileSync(path.join(BROWSERS, 'alpha', 'theme', 'manifest.json'), 'utf8')).theme.colors.frame.length === 3, 'the theme of the project was not written');
  expect(Number.isInteger(JSON.parse(readFileSync(path.join(profileDir, 'Default', 'Preferences'), 'utf8')).browser.theme.user_color), "the profile's color was not seeded");
  expect(browserTask.chosen === servers.chosen && browserTask.other === servers.other, 'a browser chosen in the settings (or another server) was changed');
  expect(JSON.stringify(browserServers(config, { other: servers.other }, { project: 'beta', owner: 'run:smoke-2', task: 'x' })) === JSON.stringify({ other: servers.other }) && !existsSync(path.join(BROWSERS, 'beta')), 'a step without Playwright got a browser profile');
  // A run's step: Playwright's files go to the run's folder outside the working copy, with absolute paths in its answers.
  const outputDir = path.join(path.dirname(BROWSERS), 'browser-output-test');
  const withOutput = JSON.parse(readFileSync(browserServers(config, servers, { project: 'alpha', owner: 'run:smoke-3', task: 'x', output: outputDir }).playwright.args.at(-1), 'utf8'));
  expect(withOutput.outputDir === outputDir && withOutput.filePaths === 'absolute' && existsSync(outputDir) && !('outputDir' in launch),
    "Playwright's files don't go to the run's folder outside the working copy, or go there without one");

  // A live session in the app: Playwright's server behind the bridge that keeps its browser open between the turns.
  const kept = browserServers(config, servers, { project: 'alpha', owner: 'session:smoke-4', task: 'x', keep: path.join(outputDir, 's.json') });
  expect(kept.playwright.command === process.execPath && kept.playwright.args[1] === 'bridge' && kept.playwright.args.join(' ').includes('-- npx @playwright/mcp@latest --config') && kept.playwright.args[2].startsWith(path.join(BROWSERS, 'alpha', 'host-session-smoke-4'))
    && kept.chosen === servers.chosen && browserTask.playwright.command === 'npx', "a live session's browser is not kept open between its turns, or a step's is");
  // Another task's first action in the browser asks it to give way (here a stand-in of its host); the session itself, or another action, doesn't.
  const { takeBrowser } = await import(src('browsers.mjs'));
  const asks = [];
  const standIn = (await import('node:net')).createServer(socket => socket.on('data', d => (asks.push(JSON.parse(d)), socket.end('{"closing":true}\n'))));
  await new Promise(resolve => standIn.listen(0, '127.0.0.1', resolve));
  writeFileSync(kept.playwright.args[2], JSON.stringify({ pipe: standIn.address().port, key: 'k', session: 'smoke-4' }));
  const action = tool => ({ type: 'action', tool });
  const gaveWay = [
    await takeBrowser(action('mcp__playwright__browser_navigate'), { project: 'alpha', owner: 'session:smoke-4' }),
    await takeBrowser(action('Bash'), { project: 'alpha', owner: 'run:smoke-5' }),
    await takeBrowser(action('mcp__playwright__browser_navigate'), { project: 'beta', owner: 'run:smoke-5' }),
    await takeBrowser(action('mcp__playwright__browser_navigate'), { project: 'alpha', owner: 'run:smoke-5' }),
  ];
  standIn.close();
  rmSync(kept.playwright.args[2], { force: true });
  expect(gaveWay.map(x => x.join()).join('|') === '|||smoke-4' && asks.length === 1 && asks[0].key === 'k' && asks[0].yield === true, `a kept browser gives way to the wrong task, or to none: ${JSON.stringify({ gaveWay, asks })}`);

  const args = claudeArgs({ model: 'm', attribution: false, mcpServers: mcp.servers, disallowed: ['Read(//x/**)'], tools: ['Bash'] });
  const settings = JSON.parse(args[args.indexOf('--settings') + 1]);
  const userFolder = `${path.join(os.homedir(), '.claude').replaceAll('\\', '/')}/**`;
  expect(args[args.indexOf('--setting-sources') + 1] === 'project,local', 'the steps would load the user settings');
  expect(args.includes('--strict-mcp-config') && JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.browser, 'the MCP servers do not come only from Chiefmate');
  expect(settings.claudeMdExcludes?.includes(userFolder), "the user's ~/.claude/CLAUDE.md is not excluded");

  const doc = [
    '# Environments', '// selection: one', '## Office', 'Work from {PLACE}.', 'PLACE = the office',
    '# Projects', '// selection: one', '## Sample project', '// tags: code', '// access: browser', '// CODE = SAMPLE',
    'Work on {CODE}. When you finish, push to GitHub.', 'Never push without review.',
    '# Modules', '// selection: several', '## Board', '// requires: Confirmation', 'Update the card.',
    '## Unused module', 'Nothing.',
    '# Automatic', '// selection: automatic', '## Code rules', '// tags: code', 'Keep the comments.',
    '## Browser access', '// tags: browser', 'Ask the owner to sign in.', '## Confirmation', '// include with: Other', 'Confirm first.',
    '## Book', '// tags: book', 'Nothing.',
  ].join('\n');
  const built = assemble(parseBlocks(doc), { blockName: 'Sample project', environment: 'Office', modules: ['Board'] });
  // "requires" only allows a block (it brings nothing): Board stays, and its unmet requirement is reported.
  expect(built.blocks.join() === 'Office,Sample project,Board,Code rules,Browser access', `the prompt builder chose the wrong blocks: ${built.blocks.join()}`);
  expect(built.missing.join() === 'requirement of "Board": Confirmation', `an unmet requirement was not reported: ${built.missing.join()}`);
  expect(built.text.includes('## Sample project') && built.text.includes('Work on SAMPLE.') && built.text.includes('Work from the office.'), "the prompt builder's variables or headings are wrong");
  expect(built.adaptations.length === 1 && built.text.includes('Never push without review.'), "the prompt builder's adaptation to the crew's rules is wrong");

  // The document's own format (in Portuguese, escaped as Google Docs exports it): a variable inside another one's value,
  // "incluir com" by tags (comma: all; bar: any; "sempre"; "acessos"), "requer", "rótulo" and the ready combinations.
  const docPt = [
    '# COMO USAR', '// seleção: ignorar', 'Help text.',
    '# AMBIENTES', '// seleção: uma  ', '// rótulo: Ambiente', '## Casa', '// tags: casa  ', '// REPO \\= {REPO\\_NOME}, in the Sample folder', 'At home.',
    '## Trabalho', '// tags: trabalho', 'At work.',
    '# ACESSO', '// seleção: automática', '## Browser', '// incluir com: acessos', '// ACESSOS \\= the services I name', 'Wait for my sign-in ({ACESSOS}).',
    '# PROJETOS', '// seleção: uma', '// rótulo: Projeto', '// DOCS \\= folder Docs{SIGLA}', '## Alpha', '// tags: código  ', '// SIGLA \\= ALPHA  ', '// REPO\\_NOME \\= alpha',
    'Read {DOCS}, then the repository ({REPO}). Also {PASTA\\_X}.',
    '# REGRAS', '// seleção: automática', '## Code rules', '// incluir com: código', 'Keep comments.', '## Library', '// incluir com: casa \\| trabalho', 'The library.',
    '## Both', '// incluir com: código, trabalho', 'Only with both.', '## Always', '// incluir com: sempre', 'Always.',
    '# MÓDULOS', '// seleção: várias', '## Start', '// requer: código', 'Start it.', '## Book reader', '// requer: livro', 'Read the book.', '## Board', '// acessos: Board, Mail', 'Update the card.',
    '# COMBINAÇÕES PRONTAS', '// seleção: combinações', '', 'Alpha at home \\= Alpha \\+ Casa \\+ Start', '', 'Alpha at work \\= Alpha \\+ Trabalho \\+ Board',
  ].join('\n');
  const sectionsPt = parseBlocks(docPt);
  const home = assembleBlocks(sectionsPt, ['Alpha', 'Casa', 'Start']);
  expect(home.blocks.join() === 'Casa,Alpha,Code rules,Library,Always,Start', `the automatic blocks did not come in by their tags: ${home.blocks.join()}`);
  expect(home.text.includes('Read folder DocsALPHA, then the repository (alpha, in the Sample folder).'), `a variable inside another one was not filled in: ${home.text}`);
  expect(home.text.includes('## Ambiente: Casa') && home.text.includes('## Projeto: Alpha') && home.unresolved.join() === 'PASTA_X', `the labels or the unfilled variables are wrong: ${home.unresolved.join()}`);
  const { combinations, composeChoice } = await import(src('prompts.mjs'));
  expect(combinations(sectionsPt).map(c => `${c.name}=${c.blocks.join('+')}`).join() === 'Alpha at home=Alpha+Casa+Start,Alpha at work=Alpha+Trabalho+Board', 'the ready combinations were not read');
  const work = composeChoice(sectionsPt, { chosen: ['Alpha', 'Trabalho', 'Board'], off: ['Always'] });
  expect(work.blocks.join() === 'Trabalho,Browser,Alpha,Code rules,Library,Both,Board' && work.off.join() === 'Always', `a choice with an automatic block turned off is wrong: ${work.blocks.join()}`);
  expect(work.text.includes('Wait for my sign-in (Board and Mail).') && work.unavailable.join() === 'Book reader', `the accesses or the blocks not allowed are wrong: ${work.unavailable.join()}`);

  // A live session: the blocks its profile names, by name in any section, with what they bring; nothing adapted.
  const session = assembleBlocks(parseBlocks(doc), ['Sample project', 'Office', 'Nowhere']);
  expect(session.blocks.join() === 'Office,Sample project,Code rules,Browser access', `a session got the wrong blocks: ${session.blocks.join()}`);
  expect(session.text.includes('Work on SAMPLE. When you finish, push to GitHub.') && !session.adaptations.length && session.missing.join() === 'block: Nowhere', "a session's blocks were adapted, or a missing block was not reported");
  const sessionTemp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-session-'));
  try {
    const builder = path.join(sessionTemp, 'builder.md');
    writeFileSync(builder, doc);
    const sessionConfig = {
      owner: 'Owner', language: 'en', projects: {}, prompt_builder: { file: builder },
      sessions: { review: { name: 'Review', tool: 'claude', cwd: sessionTemp, prompt_blocks: ['Sample project'], model: 'some-model' } },
    };
    const plan = planSession(sessionConfig, 'review');
    expect(plan.folder.dir === path.resolve(sessionTemp) && plan.prompt.text.includes('Work on SAMPLE.') && plan.prompt.text.startsWith('# Review'), "a session's folder or first message is wrong");
    const claude = sessionArgs({ tool: 'claude', cwd: sessionTemp, model: 'some-model' }, sessionConfig, 'Hello');
    expect(claude.at(-1) === 'Hello' && claude[claude.indexOf('--setting-sources') + 1] === 'project,local' && claude.includes('--strict-mcp-config'), "a Claude Code session would load the user's own configuration, or lose its first message");
    expect(JSON.parse(claude[claude.indexOf('--settings') + 1]).claudeMdExcludes?.includes(userFolder), "a Claude Code session would read the user's ~/.claude/CLAUDE.md");
    const codex = sessionArgs({ tool: 'codex', cwd: sessionTemp, model: null }, sessionConfig, 'Hello');
    expect(codex.join() === `-C,${sessionTemp},Hello`, `a Codex session's command line is wrong: ${codex.join(' ')}`);
    // A Claude Code window keeps its own conversation id: it starts it, and after a restart of the computer carries it on
    // when Claude Code saved it (a made-up ~/.claude here); Codex has none to carry on.
    const own = { tool: 'claude', cwd: sessionTemp, toolSession: 'smoke-conversation-1' };
    const started = sessionArgs(own, sessionConfig, 'Hello');
    const resumed = sessionArgs(own, sessionConfig, null, undefined, { resume: true });
    const claudeHome = path.join(sessionTemp, 'claude-home');
    mkdirSync(path.join(claudeHome, 'projects', 'C--some-folder'), { recursive: true });
    writeFileSync(path.join(claudeHome, 'projects', 'C--some-folder', 'smoke-conversation-1.jsonl'), '{}\n');
    expect(started[started.indexOf('--session-id') + 1] === 'smoke-conversation-1' && started.at(-1) === 'Hello' && resumed[resumed.indexOf('--resume') + 1] === 'smoke-conversation-1' && !resumed.includes('--session-id')
      && savedConversation(own, claudeHome) && !savedConversation({ ...own, toolSession: 'smoke-conversation-2' }, claudeHome) && !savedConversation({ ...own, tool: 'codex' }, claudeHome)
      && !savedConversation({ ...own, toolSession: '../x' }, claudeHome),
      `a Claude Code window can't start or carry on its own conversation: ${started.join(' ')} | ${resumed.join(' ')}`);
    // After the computer restarted, the windows still open before it are the ones to open again (listed only here).
    const sessionsDir = path.join((await import(src('util.mjs'))).DATA, 'sessions');
    mkdirSync(sessionsDir, { recursive: true });
    const old = new Date(Date.now() - 3600_000).toISOString();
    const windowRecord = (id, extra) => writeFileSync(path.join(sessionsDir, `${id}.json`), JSON.stringify({ id, name: id, tool: 'claude', cwd: sessionTemp, mode: 'window', status: 'open', created: old, started: old, opened: old, ...extra }));
    windowRecord('smoke-window-lost', {});
    windowRecord('smoke-window-new', { opened: new Date().toISOString() });
    windowRecord('smoke-window-ended', { status: 'ended' });
    windowRecord('smoke-app-open', { mode: 'app' });
    const lost = reopenWindows(Date.now() - 60_000, { dryRun: true });
    expect(lost.includes('smoke-window-lost') && !lost.some(id => ['smoke-window-new', 'smoke-window-ended', 'smoke-app-open'].includes(id)), `the windows to open again after a restart are wrong: ${lost}`);
    for (const id of ['smoke-window-lost', 'smoke-window-new', 'smoke-window-ended', 'smoke-app-open']) rmSync(path.join(sessionsDir, `${id}.json`), { force: true });
    let refused = false;
    try {
      planSession({ ...sessionConfig, sessions: { x: { tool: 'other', cwd: sessionTemp } } }, 'x');
    } catch {
      refused = true;
    }
    expect(refused, 'a session with an unknown tool was not refused');
    // The app's prompt builder over a copy: the document, a choice put together and remembered (in the smoke's records).
    const builderDoc = path.join(sessionTemp, 'builder-pt.md');
    writeFileSync(builderDoc, docPt);
    const { builderPage, composeFromApp, lastChoice } = await import(src('prompts.mjs'));
    const appConfig = { ...sessionConfig, prompt_builder: { file: builderDoc }, projects: { alpha: { name: 'Alpha', prompt_block: 'Alpha', prompt_modules: ['Start'] } } };
    const page = builderPage(appConfig, 'alpha');
    expect(page.document.sections.map(s => s.name).join() === 'AMBIENTES,ACESSO,PROJETOS,REGRAS,MÓDULOS' && page.document.combinations.length === 2 && page.defaults.join() === 'Alpha,Start' && page.status.copied && !page.status.stale, `the prompt builder's page is wrong: ${JSON.stringify(page).slice(0, 300)}`);
    const fromApp = composeFromApp(appConfig, { project: 'alpha', chosen: ['Alpha', 'Casa'], off: ['Library'] });
    expect(fromApp.blocks.join() === 'Casa,Alpha,Code rules,Always' && lastChoice('alpha')?.off.join() === 'Library', `a choice in the app was not put together or remembered: ${fromApp.blocks.join()}`);
    expect(fromApp.details.find(d => d.name === 'Alpha')?.how === 'chosen' && fromApp.details.filter(d => fromApp.automatic.includes(d.name)).every(d => d.how !== 'chosen'), `the app's choice does not say how its automatic blocks came in: ${JSON.stringify(fromApp.details.map(d => [d.name, d.how]))}`);

    // The document in a library ("library_file"): read from the library's copy when it is there, else from "file"; a
    // path can't leave its library; "Reload" with an unknown library fails without touching anything; and the
    // document's last commit in a shallow copy is found by deepening it (a made-up repository, through file://).
    const { builderSettings, builderStatus } = await import(src('prompts.mjs'));
    const libConfig = { ...appConfig, library: {}, prompt_builder: { file: builderDoc, library_file: 'no-such-library/PROMPTS/PROMPTS_MONTADOR.md' } };
    const libSettings = builderSettings(libConfig);
    expect(libSettings.origin === 'library' && libSettings.library.path === 'PROMPTS/PROMPTS_MONTADOR.md' && libSettings.file === builderDoc && builderStatus(libConfig).source === 'file', `a library_file without the library's copy did not fall back to the file: ${JSON.stringify(libSettings)}`);
    expect(!builderSettings({ prompt_builder: { library_file: 'lib/../../secret.md' } }).library, 'a library_file leaving its library was accepted');
    expect(builderSettings({ prompt_builder: { file: builderDoc } }).origin === 'file' && builderSettings({ prompt_builder: { file: builderDoc, doc_id: 'x' } }).origin === 'google', "the prompt builder's origin is wrong without a library");
    const { syncPrompts } = await import(src('promptsync.mjs'));
    const libSync = await syncPrompts(libConfig);
    expect(libSync.ok === false && libSync.error.includes('no-such-library'), `reloading from an unknown library did not fail: ${JSON.stringify(libSync)}`);
    const { libraryFileCommit } = await import(src('workspace.mjs'));
    const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, stdio: 'pipe' });
    const libOrigin = path.join(sessionTemp, 'library-origin');
    mkdirSync(path.join(libOrigin, 'PROMPTS'), { recursive: true });
    git(libOrigin, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(libOrigin, 'PROMPTS', 'doc.md'), docPt);
    git(libOrigin, 'add', '.');
    git(libOrigin, 'commit', '-q', '-m', 'Add the document');
    for (const n of [1, 2]) {
      writeFileSync(path.join(libOrigin, `other-${n}.md`), 'x');
      git(libOrigin, 'add', '.');
      git(libOrigin, 'commit', '-q', '-m', `Other ${n}`);
    }
    const libCopy = path.join(sessionTemp, 'library-copy');
    git(sessionTemp, 'clone', '-q', '--depth', '1', pathToFileURL(libOrigin).href, libCopy);
    const docCommit = await libraryFileCommit(libCopy, path.join(libCopy, 'PROMPTS', 'doc.md'));
    expect(docCommit?.subject === 'Add the document' && !docCommit.approximate && !Number.isNaN(Date.parse(docCommit.date)), `the document's last commit in a shallow copy is wrong: ${JSON.stringify(docCommit)}`);
    expect(!existsSync(path.join(libCopy, '.git', 'FETCH_HEAD')), "deepening the library's history changed the date of its last update (FETCH_HEAD)");
    const written = planSession(sessionConfig, 'review', { prompt: '  My own prompt.  ' });
    expect(written.prompt.text === 'My own prompt.' && written.prompt.written, "a prompt written in the prompt builder is not a session's first message as it is");
    expect(sessionIdOf('"C:\\nodejs\\node.exe" "C:\\chiefmate\\src\\cli.mjs" session-run 2026-01-02-0900-review') === '2026-01-02-0900-review' && sessionIdOf('node src/cli.mjs server') === null, "a session's window process is not recognized");

    // A project's page: the automatic session profile (only for a tool the settings have no profile of), opened in
    // the owner's clone with the project's block and the environment; the folder, VS Code and the development
    // environment as dry runs. Nothing opens.
    const projects = await import(src('projects.mjs'));
    const { devIdOf } = await import(src('machine.mjs'));
    const { sessionProfiles } = await import(src('sessions.mjs'));
    const clone = path.join(sessionTemp, 'clone');
    mkdirSync(clone);
    const pageConfig = {
      ...sessionConfig, default_model: 'some-model', prompt_builder: { file: builder, environment: 'Office' },
      projects: { alpha: { name: 'Alpha', about: 'A sample.', local_clone: clone, prompt_block: 'Sample project', dev_start: 'npm run dev' }, beta: { name: 'Beta' } },
      sessions: { mine: { name: 'Mine', tool: 'codex', project: 'alpha', cwd: sessionTemp } },
    };
    const auto = sessionProfiles(pageConfig).filter(p => p.auto);
    expect(auto.map(p => p.id).join() === 'project-alpha-claude,project-beta-claude,project-beta-codex', `the automatic session profiles are wrong: ${auto.map(p => p.id).join()}`);
    expect(auto[0].prompt_blocks.join() === 'Sample project,Office' && auto[0].model === 'some-model' && !auto[1].prompt_blocks.length, "an automatic profile did not get the project's block and the environment");
    const { profileFor } = await import(src('sessions.mjs'));
    expect(profileFor(pageConfig, 'alpha', 'codex') === 'mine' && profileFor(pageConfig, 'alpha', 'claude') === 'project-alpha-claude', "the prompt builder's live session would not use the project's profile for the tool");
    const { writtenInstructions } = await import(src('prompts.mjs'));
    const sent = writtenInstructions('Work on it. Then push to GitHub.');
    expect(sent.adaptations.length === 1 && sent.text.startsWith('Work on it.'), "a prompt sent with a task was not adapted to the crew's rules");
    const opened = planSession(pageConfig, 'project-alpha-claude');
    expect(opened.folder.dir === path.resolve(clone) && opened.prompt.text.includes('Project: Alpha. A sample.') && opened.prompt.text.includes('Work on SAMPLE.') && opened.prompt.text.includes('Work from the office.'), `an automatic session did not open in the clone with the project's prompt: ${opened.prompt.text.slice(0, 300)}`);
    let noClone = false;
    try {
      planSession(pageConfig, 'project-beta-codex');
    } catch {
      noClone = true;
    }
    expect(noClone, "an automatic session of a project without the owner's clone was not refused");
    const folder = projects.openProjectApp('alpha', 'folder', { dryRun: true, config: pageConfig });
    expect(folder.dryRun && folder.dir === path.resolve(clone) && folder.args.join() === path.resolve(clone), `opening the project's folder would not open the clone: ${JSON.stringify(folder)}`);
    process.env.CHIEFMATE_VSCODE = path.join(sessionTemp, 'Code.exe');
    const code = projects.openProjectApp('alpha', 'vscode', { dryRun: true, config: pageConfig });
    expect(code.command === process.env.CHIEFMATE_VSCODE && code.args.join() === path.resolve(clone), `opening VS Code would not open the clone: ${JSON.stringify(code)}`);
    const dev = await projects.startDev('alpha', { dryRun: true, config: pageConfig });
    expect(dev.dryRun && dev.command === 'npm run dev' && dev.cwd === path.resolve(clone) && dev.window.join(' ') === 'dev-run alpha', `the development environment would not run "dev_start" in the clone: ${JSON.stringify(dev)}`);
    let noDev = false;
    try {
      projects.devPlan(pageConfig, 'beta');
    } catch {
      noDev = true;
    }
    expect(noDev, 'a project without "dev_start" was offered a development environment');
    expect(devIdOf('"C:\\nodejs\\node.exe" "C:\\chiefmate\\src\\cli.mjs" dev-run alpha') === 'alpha' && devIdOf('node src/cli.mjs session-run x') === null, "a development environment's window process is not recognized");
    const info = await projects.projectInfo('alpha', pageConfig, { dev: [{ project: 'alpha', pids: [42], ram: 1024 }] });
    expect(info.clone === path.resolve(clone) && info.dev?.status === 'running' && info.dev.ram === 1024 && info.vscode && info.deliver === 'pull_request', `the project's page facts are wrong: ${JSON.stringify(info)}`);

    // A project's Context tab, from made-up settings: each member's parts in order and by source, the blocks and how
    // each came in, an automatic block turned off for the project, what changed since the last recorded step, and the
    // changes previewed and saved (to a made-up place: no settings file is written) with their history.
    const { loadAgents } = await import(src('config.mjs'));
    expect(Object.values(loadAgents({ owner: 'Owner', crew: { writer: { extra_instructions: 'Extra.' } } })).every(a => a.instructions === a.instructionParts.map(p => p.text).join('')), "an agent's instruction parts are not its instructions");
    const ctx = await import(src('context.mjs'));
    const ctxConfig = {
      owner: 'Owner', language: 'en', default_model: 'some-model', prompt_builder: { file: builder, environment: 'Office' },
      crew: { designer: { extra_instructions: 'Installation note.' } },
      projects: { ctx: { name: 'Ctx', about: 'A sample.', main_branch: 'main', prompt_block: 'Sample project', prompt_modules: ['Board'], prompt_exclude: ['Browser access'], agent_notes: { designer: 'Mind the colors.' }, lead: { name: 'Ctx lead' }, crew: ['generalist', 'designer'] } },
    };
    const generalistSystem = ctx.projectContext(ctxConfig, 'ctx', { member: 'generalist', diffs: false, sent: true }).members[0].sent.system;
    const fence = '``````';
    mkdirSync(path.join(data, 'runs', 'smoke-ctx'), { recursive: true });
    writeFileSync(path.join(data, 'runs', 'smoke-ctx.json'), JSON.stringify({ id: 'smoke-ctx', kind: 'task', project: 'ctx', title: 'Ctx run', status: 'done', created: new Date().toISOString(), steps: [{ agent: 'generalist', status: 'done', started: new Date().toISOString() }] }));
    writeFileSync(path.join(data, 'runs', 'smoke-ctx', '01-generalist.context.md'), [
      '# Context received: generalist (step 1), run smoke-ctx', '', '- Model: `old-model`, time limit 60 min', '', '## Tools allowed', '- `Bash`', '',
      '## Prompt builder', '- Blocks: Office, Sample project, Board, Code rules, Browser access', '',
      "## System prompt (added to Claude Code's own)", `${fence}markdown`, generalistSystem, fence, '',
      '## Prompt', `${fence}markdown`, '# Ctx run', '', '## Your part', 'An old task.', '', '## Office', '', 'Work from the office.', '', '## Old section', 'Gone now.', fence, '',
    ].join('\n'));
    const context = ctx.projectContext(ctxConfig, 'ctx');
    const byId = Object.fromEntries(context.members.map(m => [m.id, m]));
    expect(context.members.map(m => m.id).join() === 'generalist,designer,lead,manager', `the context's members are wrong: ${context.members.map(m => m.id).join()}`);
    expect(byId.designer.system.map(p => p.key).join() === 'agent,installation' && byId.lead.system.map(p => p.key).join() === 'agent,lead-role' && byId.designer.prompt.some(p => p.key === 'agent-notes' && p.source === 'projects.ctx.agent_notes.designer'), "the context's parts or sources are wrong");
    const ctxBuilder = byId.generalist.prompt.find(p => p.key === 'builder');
    expect(ctxBuilder?.blocks.map(b => `${b.name}:${b.how}:${b.role ?? ''}`).join() === 'Office:chosen:environment,Sample project:chosen:project block,Board:chosen:module,Code rules:tags:' && ctxBuilder.off.join() === 'Browser access', `the context's blocks or how they came in are wrong: ${JSON.stringify(ctxBuilder?.blocks.map(b => [b.name, b.how, b.role]))}`);
    const changes = byId.generalist.diff?.changes ?? [];
    expect(byId.generalist.diff?.run === 'smoke-ctx' && changes.some(c => c.what === 'model' && c.before === 'old-model') && changes.some(c => c.what === 'section' && c.name === 'Old section' && c.status === 'removed')
      && changes.some(c => c.what === 'blocks' && c.removed.join() === 'Browser access') && !changes.some(c => c.what === 'system' || c.name === 'Your part' || c.name === 'Office') && byId.designer.diff === null,
    `what changed since the last run is wrong: ${JSON.stringify(changes.map(c => [c.what, c.name, c.status]))}`);
    expect(context.sessions.length === 2 && context.sessions.every(s => s.error), "the project's live sessions without the owner's clone did not say why");
    // With the clone: each first message as openSession writes it, the manager's address at its end (with the crew to
    // consult), then the rule to check where work stands before stating it and how to give the owner a file.
    const address = (await import(src('sessions.mjs'))).managerAddress(pageConfig, '<session id>', { project: 'alpha' });
    const checkFirst = (await import(src('ghrules.mjs'))).checkBeforeStating(pageConfig.owner || 'the owner');
    const files = `## Files for ${pageConfig.owner || 'the owner'}\n\n${(await import(src('needs.mjs'))).fileRule(pageConfig, 'alpha')}`;
    const alphaSessions = ctx.projectContext(pageConfig, 'alpha').sessions;
    expect(alphaSessions.length === 2 && alphaSessions.every(s => !s.error && s.text?.endsWith(`${address}\n\n${checkFirst}\n\n${files}`) && s.text.includes(' consult --from <session id> <member> ') && s.tokens === ctx.tokens(s.text)),
      `the Context tab's live sessions lack the manager's address: ${JSON.stringify(alphaSessions.map(s => [s.profile, s.error, s.text?.slice(-80)]))}`);
    expect(ctx.contextText(context).includes('by a shared tag') && ctx.contextText(context, { full: false }).includes('# Context of Ctx'), 'the context as text is wrong');
    const applied = ctx.applyChanges(ctxConfig, 'ctx', { modules: ['Board', 'Unused module'], exclude: [], notes: 'N', extra: { generalist: 'G', lead: 'L', manager: 'M' }, agentNotes: { designer: '' } });
    const fields = applied.changed.map(c => c.field).join();
    expect(fields === 'projects.ctx.prompt_modules,projects.ctx.prompt_exclude,projects.ctx.notes,projects.ctx.agent_notes.designer,projects.ctx.crew.generalist.extra_instructions,projects.ctx.lead.extra_instructions,crew.manager.extra_instructions'
      && applied.config.projects.ctx.crew[0].extra_instructions === 'G' && applied.config.projects.ctx.lead.extra_instructions === 'L' && !applied.config.projects.ctx.agent_notes && !ctxConfig.projects.ctx.notes, `the context's changes were applied wrong: ${fields}`);
    let wrongBlock = false;
    try {
      ctx.applyChanges(ctxConfig, 'ctx', { modules: ['Board', 'Code rules'] });
    } catch {
      wrongBlock = true;
    }
    expect(wrongBlock, 'an automatic block was accepted as a module');
    const preview = ctx.previewChanges('ctx', { exclude: [] }, ctxConfig);
    expect(preview.changed.length === 1 && preview.members.find(m => m.id === 'generalist')?.added.includes('Ask the owner to sign in.'), "the preview of a change doesn't show what the crew would get");
    let saved = null;
    ctx.saveChanges('ctx', { notes: 'Hello' }, { config: ctxConfig, save: c => (saved = c) });
    expect(saved?.projects.ctx.notes === 'Hello' && ctx.readHistory('ctx')[0]?.changes[0]?.field === 'projects.ctx.notes', "a saved change was not recorded in the project's history");
    // The main branch through the owner's card ("main_push": "card", src/decisions.mjs): turned on and off from the same form.
    const mainOn = ctx.applyChanges(ctxConfig, 'ctx', { mainPush: true });
    const mainOff = ctx.applyChanges(mainOn.config, 'ctx', { mainPush: false });
    expect(mainOn.config.projects.ctx.main_push === 'card' && mainOn.changed.map(c => c.field).join() === 'projects.ctx.main_push' && !('main_push' in mainOff.config.projects.ctx)
      && ctx.projectContext(mainOn.config, 'ctx').settings.mainPush === true && !ctx.applyChanges(mainOn.config, 'ctx', { mainPush: true }).changed.length && !ctxConfig.projects.ctx.main_push,
      `the main branch's card was not turned on and off from the Context tab: ${JSON.stringify([mainOn.changed, mainOff.changed])}`);
  } finally {
    rmSync(sessionTemp, { recursive: true, force: true });
  }
} catch (error) {
  failures.push(`unit checks: ${error.message}`);
}

// Titles, summaries and final summaries (src/digest.mjs): the fallbacks, the parsing of a report, "doing now", and
// the quick model's call made through a stand-in for Claude Code (nothing real starts).
try {
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const digest = await import(src('digest.mjs'));
  const { claudeArgs, describeDoing } = await import(src('claude.mjs'));
  const { t } = await import(src('i18n.mjs'));
  const long = "Before anything else: 'git fetch origin' and merge origin/main into the current branch, solving the conflicts there are. Then run the tests.";
  const title = digest.shortTitle(long);
  expect(title.length <= digest.TITLE_MAX && title.startsWith('Before anything else') && title.endsWith('…'), `the fallback title is wrong: ${title}`);
  expect(digest.shortTitle('# Fix the login\n\nMore here.') === 'Fix the login', 'the fallback title kept markdown or more than the first sentence');
  expect(digest.shortSummary('One. Two is here. Three.') === 'One. Two is here.', 'the fallback summary is not the first sentences');

  const outcome = { done: ['Added short titles', 'Folded the reports'], change: 'Each run says what it does in one line.', needs: null };
  for (const lang of ['en', 'pt-BR']) {
    const report = `# Report\n\n${digest.outcomeMarkdown(outcome, lang)}\n\n### ${digest.outcomeLabels(lang).full}\nThe details.`;
    const parsed = digest.parseOutcome(report, [lang]);
    expect(JSON.stringify(parsed.outcome) === JSON.stringify(outcome) && parsed.rest === 'The details.', `the final summary at the top of a report (${lang}) was not read: ${JSON.stringify(parsed)}`);
  }
  const needs = digest.parseOutcome('### What was done\n- A\n### What changes for you\nB.\n### Needs you?\nYes: sign in to X.\n\nThe rest.');
  expect(needs.outcome?.needs === 'sign in to X.' && needs.rest === 'The rest.', `"Needs you?" was read wrong: ${JSON.stringify(needs)}`);
  expect(digest.parseOutcome('Just a report.').outcome === null, 'a report without a final summary got one');
  expect(digest.mergeOutcomes([{ outcome: { done: ['a', 'b'], change: 'x', needs: null } }, { outcome: { done: ['c', 'd'], change: 'y', needs: 'z' } }])?.done.join() === 'a,b,c'
    && digest.mergeOutcomes([{}]) === null, "the steps' summaries were not put together");
  expect(describeDoing('Bash', { command: 'npm run smoke' }) === t('running the tests') && describeDoing('Read', { file_path: 'C:/x/src/runs.mjs' }) === t('reading the code ({file})', { file: 'runs.mjs' }),
    '"doing now" is wrong for a test command or a file read');
  const quickArgs = claudeArgs({ model: 'haiku', noTools: true });
  expect(quickArgs.at(-2) === '--tools' && quickArgs.at(-1) === '', 'the quick call does not turn every tool off');
  expect(await digest.askQuick('Hello', { quick_model: false }) === null, 'the quick call ran with "quick_model" off');

  // A stand-in answers the quick call: the run gets its title and summary, and keeps what was given.
  const fake = path.join(data, 'fake-quick.mjs');
  writeFileSync(fake, [
    READ_PROMPT + "() => {",
    "  const tools = process.argv.indexOf('--tools');",
    "  const text = tools > 0 && process.argv[tools + 1] === '' ? JSON.stringify({ title: 'Builder: highlight the blocks', summary: 'Shows the blocks. So the owner sees them.' }) : 'tools were on';",
    "  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text, num_turns: 1 }));",
    '});',
  ].join('\n'));
  process.env.CHIEFMATE_CLAUDE = fake;
  const { describeLater } = await import(src('runs.mjs'));
  const { readRun, saveRun } = await import(src('store.mjs'));
  saveRun({ id: 'brief-test', kind: 'task', project: 'none', title: 'Old: the start of the instruction', instruction: 'Highlight the blocks of the builder.', status: 'done', steps: [] });
  saveRun({ id: 'brief-given', kind: 'task', project: 'none', title: 'Given', summary: 'Given too.', briefBy: { title: 'given', summary: 'given' }, instruction: 'x', status: 'done', steps: [] });
  await describeLater('brief-test');
  const described = readRun('brief-test');
  expect(described.title === 'Builder: highlight the blocks' && described.summary === 'Shows the blocks. So the owner sees them.' && described.briefBy?.title === 'model',
    `an older run did not get its title and summary from the quick model: ${JSON.stringify([described.title, described.summary])}`);
  expect(describeLater('brief-given') === null && readRun('brief-given').title === 'Given', 'a title and summary given by the manager were generated again');
  process.env.CHIEFMATE_CLAUDE = path.join(data, 'no-claude.exe');
} catch (error) {
  failures.push(`titles and summaries: ${error.message}`);
}

// The attention levels, in this process with made-up records (nothing is notified): what is urgent, important and
// info, the seen marks (an info notice goes away), and the urgent Windows notification that stays until seen.
try {
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { attentionArchive, attentionItems, attentionSummary, checkPullRequests, markSeen, pendingDeliveries, pullRequestTargets, staleLine, unmarkSeen } = await import(src('attention.mjs'));
  const { toastXml } = await import(src('notify.mjs'));
  // gh and git stand-ins; a check done now also keeps the background check (real gh) away for its 5 minutes.
  const checked = [];
  const ask = {
    pr: async url => (checked.push(url), url.endsWith('/1') ? 'merged' : url.endsWith('/2') ? 'closed' : 'open'),
    branch: async r => (checked.push(r.branch), r.branch === 'cm/merged' ? 'branch' : null),
  };
  await checkPullRequests([], {}, ask);
  const at = new Date(Date.now() - 3600_000).toISOString();
  const later = new Date(Date.now() + 2 * 3600_000).toISOString();
  const runs = [
    { id: 'a-failed', project: 'p', title: 'Broke', status: 'failed', created: at, ended: at, result: 'tests failed' },
    { id: 'a-pr', project: 'p', title: 'With a PR', status: 'done', created: at, ended: at, pullRequest: 'https://github.com/o/r/pull/1' },
    { id: 'a-done', project: 'p', title: 'Plain task', status: 'done', created: at, ended: at },
    { id: 'a-old', project: 'p', title: 'Old', status: 'failed', created: '2020-01-01T00:00:00Z', ended: '2020-01-01T00:00:00Z' },
  ];
  const input = {
    config: { plan_resets: [{ kind: 'full', expires: later, used: false }] }, runs,
    needs: [{ id: 'r1', run: 'a-run', title: 'Task', what: 'Sign in', at, project: 'p' }, { id: 'r2', kind: 'permission', session: 's1', title: 'Pair', what: 'git push', at, project: 'p' }],
    usage: { five_hour: { used: 0.95, resets: later }, seven_day: { used: 0.75, resets: later } },
    machine: { memory: { free: 1, total: 10 }, projects: [] },
    items: [{ id: 3, title: 'Approve', status: 'waiting_owner', pr: 'https://github.com/o/r/pull/2', project: 'p' }],
    update: { waiting: 1, blocked: 'changes' },
  };
  const list = attentionItems(input);
  const level = id => list.find(i => i.id.startsWith(id))?.level;
  expect(level('needs:') === 'urgent' && level('failed:a-failed') === 'urgent' && level('usage:five_hour') === 'urgent' && level('memory:') === 'urgent' && level('reset:') === 'urgent',
    `an urgent notice is missing or not urgent: ${JSON.stringify(list.map(i => [i.id, i.level]))}`);
  expect(level('usage:seven_day') === 'important' && level('plan:3:') === 'important' && level('pr:a-pr') === 'important' && level('update:') === 'important',
    `an important notice is missing or not important: ${JSON.stringify(list.map(i => [i.id, i.level]))}`);
  expect(level('done:a-done') === 'info' && !list.some(i => i.id === 'failed:a-old') && list[0].level === 'urgent' && list.at(-1).level === 'info', 'the info notices or the order of the levels are wrong');
  expect(attentionSummary(list).top === 'urgent' && !list.find(i => i.kind === 'needs').seenable, "the summary is not urgent, or a step's request can be marked as seen");
  const asked = list.find(i => i.id === 'needs:s1:r2');
  expect(asked?.level === 'urgent' && asked.request.kind === 'permission' && asked.request.session === 's1', "a live session's permission asked is not an urgent notice with its Allow");
  markSeen(['done:a-done', 'failed:a-failed']);
  const again = attentionItems(input);
  expect(!again.some(i => i.id === 'done:a-done') && again.find(i => i.id === 'failed:a-failed')?.seen, 'a seen info notice did not go away, or a seen urgent one did not fade');
  expect(attentionItems({ ...input, runs: [...runs, { id: 'a-redo', project: 'p', title: 'Broke', status: 'running', created: new Date().toISOString() }] }).every(i => i.id !== 'failed:a-failed'), 'a failed run redone still asks for attention');
  // Claude Code's sign-in (made-up expiry): important 3 days before, urgent and never "seen" on its last day.
  const signIn = step => attentionItems({ ...input, login: { expires: later, left: 1, step } }).find(i => i.kind === 'login');
  expect(signIn('3d')?.level === 'important' && signIn('3d').seenable && signIn('1d')?.level === 'urgent' && !signIn('1d').seenable && signIn('1d').text.includes('claude auth login'),
    "the warning before Claude Code's sign-in expires is missing, at the wrong level or without the command to renew it");

  // The archive: a pull request merged or closed on GitHub, a branch merged in the owner's clone, a board item done,
  // an info notice seen or a day old, and a cause that ended (and came back). Nothing is lost.
  const why = id => attentionArchive().find(i => i.id.startsWith(id))?.reason;
  expect(why('done:a-done') === 'seen', `a seen info notice did not go to the archive: ${JSON.stringify(attentionArchive())}`);
  const local = { id: 'a-local', project: 'p', title: 'Local', status: 'done', created: at, ended: at, branch: 'cm/merged', delivered: 'C:/clone' };
  const more = {
    ...input, runs: [...runs, local],
    items: [...input.items, { id: 4, title: 'Local branch', status: 'waiting_owner', project: 'p', run: 'a-local' }, { id: 5, title: 'Still waiting', status: 'waiting_owner', project: 'p' }],
  };
  const before = attentionItems(more);
  expect(['pr:a-pr', 'plan:3:', 'plan:4:', 'plan:5:', 'done:a-local'].every(id => before.some(i => i.id.startsWith(id))), `a notice to archive later is missing: ${JSON.stringify(before.map(i => i.id))}`);
  // On the board: a delivery to approve (a pull request or a branch) is important; an item with nothing to approve only informs.
  const boardLevel = id => before.find(i => i.id.startsWith(id))?.level;
  expect(boardLevel('plan:3:') === 'important' && boardLevel('plan:4:') === 'important' && boardLevel('plan:5:') === 'info', `a board item's notice is at the wrong level: ${JSON.stringify(before.map(i => [i.id, i.level]))}`);
  const targets = pullRequestTargets(before, more.runs, more.items);
  await checkPullRequests(targets, {}, ask);
  const askedOnce = checked.length;
  await checkPullRequests(targets, {}, ask);
  expect(askedOnce >= 3 && checked.length === askedOnce, `the pull requests were asked again within 5 minutes, or not at all: ${JSON.stringify(checked)}`);
  const settled = attentionItems(more);
  expect(!settled.some(i => /^(pr:a-pr|plan:3:|plan:4:)/.test(i.id)) && why('pr:a-pr') === 'merged' && why('plan:3:') === 'closed' && why('plan:4:') === 'branch',
    `a merged or closed pull request, or a merged branch, is still waiting for the owner: ${JSON.stringify(attentionArchive())}`);
  expect(settled.some(i => i.id.startsWith('plan:5:')), 'a board item still waiting for the owner left the list');
  const twoDays = new Date(Date.now() - 2 * 86400_000).toISOString();
  attentionItems({
    ...more, machine: { memory: { free: 9, total: 10 }, projects: [] },
    items: more.items.map(i => (i.id === 5 ? { ...i, status: 'done' } : i)), runs: more.runs.map(r => (r.id === 'a-local' ? { ...r, ended: twoDays } : r)),
  });
  expect(why('plan:5:') === 'resolved' && why('memory:low') === 'resolved' && why('done:a-local') === 'expired',
    `a board item done, a cause ended or a day-old info notice did not go to the archive: ${JSON.stringify(attentionArchive().map(i => [i.id, i.reason]))}`);
  const back = attentionItems(more);
  expect(back.some(i => i.id === 'memory:low') && !why('memory:low') && !back.some(i => i.id === 'done:a-local'), 'a cause back did not return to the list, or an expired info notice came back');
  expect(attentionArchive().every(i => i.archived && i.title), 'an archived notice lost what it said');
  // Merged outside Chiefmate (a pull request on GitHub, a branch in the owner's clone): the run is merged, its item done.
  const { readRun, readState, saveRun, saveState } = await import(src('store.mjs'));
  const { addItem, planItem, triageItem } = await import(src('planning.mjs'));
  const onGitHub = addItem({ project: 'p', title: 'Merged on GitHub' });
  const inClone = addItem({ project: 'p', title: 'Merged in the clone' });
  saveRun({ id: 'o-pr', project: 'p', title: 'Merged on GitHub', status: 'done', created: at, ended: at, pullRequest: 'https://github.com/o/r/pull/1', plan: onGitHub.id });
  saveRun({ id: 'o-local', project: 'p', title: 'Merged in the clone', status: 'done', created: at, ended: at, branch: 'cm/merged', delivered: 'C:/clone', plan: inClone.id });
  expect(planItem(onGitHub.id).status === 'waiting_owner' && planItem(inClone.id).status === 'waiting_owner', 'a board item with work to merge is not waiting for the owner');
  await checkPullRequests([{ run: readRun('o-local') }], {}, ask);
  attentionItems({ config: {}, runs: [readRun('o-pr'), readRun('o-local')], items: [planItem(onGitHub.id), planItem(inClone.id)] });
  expect(readRun('o-pr').merged?.by === 'outside' && readRun('o-pr').merged.how === 'pr' && readRun('o-local').merged?.how === 'local',
    `work merged outside Chiefmate did not mark its run as merged: ${JSON.stringify([readRun('o-pr').merged, readRun('o-local').merged])}`);
  expect(planItem(onGitHub.id).status === 'done' && planItem(inClone.id).status === 'done', 'a board item whose work was merged outside Chiefmate still waits for the owner');
  // Closed on GitHub without a merge: the run is discarded, its item back to the owner's decision (to do, without an agent).
  const closedTriaged = addItem({ project: 'p', title: 'Closed on GitHub', agent: 'generalist' });
  triageItem(closedTriaged.id, { recommend: 'now' });
  const closedPlain = addItem({ project: 'p', title: 'Closed, no agent' });
  saveRun({ id: 'c-pr', project: 'p', title: 'Closed on GitHub', status: 'done', created: at, ended: at, pullRequest: 'https://github.com/o/r/pull/2', plan: closedTriaged.id });
  saveRun({ id: 'c-pr2', project: 'p', title: 'Closed, no agent', status: 'done', created: at, ended: at, pullRequest: 'https://github.com/o/r/pull/2', plan: closedPlain.id });
  attentionItems({ config: {}, runs: [readRun('c-pr'), readRun('c-pr2')], items: [planItem(closedTriaged.id), planItem(closedPlain.id)] });
  expect(readRun('c-pr').discarded?.by === 'outside' && readRun('c-pr').discarded.how === 'pr' && !readRun('c-pr').merged,
    `a pull request closed on GitHub did not mark its run as discarded: ${JSON.stringify(readRun('c-pr'))}`);
  expect(planItem(closedTriaged.id).status === 'triaged' && planItem(closedTriaged.id).rank != null && planItem(closedTriaged.id).recommend === 'later' && planItem(closedPlain.id).status === 'todo',
    `a board item whose pull request was closed without a merge did not go back to the owner's decision: ${JSON.stringify([planItem(closedTriaged.id), planItem(closedPlain.id)])}`);
  // A delivery past 12 hours with no merge nor discard: an alert (info for a project someone else reviews) and a line
  // in the manager's situation; a fresh, merged or discarded one is neither.
  const halfDay = new Date(Date.now() - 13 * 3600_000).toISOString();
  const staleRuns = [
    { id: 's-pr', project: 'p', title: 'Stalled PR', status: 'done', created: halfDay, ended: halfDay, pullRequest: 'https://github.com/o/r/pull/9', level: 1 },
    { id: 's-local', project: 'q', title: 'Stalled branch', status: 'done', created: halfDay, ended: halfDay, branch: 'cm/stalled', delivered: 'C:/clone' },
    { id: 's-other', project: 'third', title: 'Reviewed by others', status: 'done', created: halfDay, ended: halfDay, pullRequest: 'https://github.com/o/r/pull/10' },
    { id: 's-fresh', project: 'p', title: 'Fresh PR', status: 'done', created: at, ended: at, pullRequest: 'https://github.com/o/r/pull/11' },
    { id: 's-merged', project: 'p', title: 'Merged', status: 'done', created: halfDay, ended: halfDay, branch: 'cm/m', delivered: 'C:/clone', merged: { by: 'owner' } },
    { id: 's-dropped', project: 'p', title: 'Dropped', status: 'done', created: halfDay, ended: halfDay, pullRequest: 'https://github.com/o/r/pull/12', discarded: { by: 'owner' } },
  ];
  const staleList = attentionItems({ config: { projects: { third: { merge_by_owner: false } } }, runs: staleRuns });
  const stale = id => staleList.find(i => i.id === `stale:${id}`);
  expect(stale('s-pr')?.level === 'important' && stale('s-local')?.level === 'important' && !stale('s-other') && !stale('s-fresh') && !stale('s-merged') && !stale('s-dropped'),
    `a stalled delivery is not an alert, or a fresh, merged or discarded one is: ${JSON.stringify(staleList.map(i => [i.id, i.level]))}`);
  const managerStale = staleLine(staleRuns, 'Owner', { projects: { third: { merge_by_owner: false } } });
  expect(managerStale.includes('[s-pr] Stalled PR (project p, level 1,') && managerStale.includes('branch cm/stalled') && !managerStale.includes('s-other')
    && !managerStale.includes('s-fresh') && !managerStale.includes('s-merged') && staleLine([], 'Owner') === '',
    `the manager's situation does not list the stalled deliveries: ${managerStale}`);
  expect(pendingDeliveries(staleRuns, { project: 'q' }).map(d => d.run.id).join() === 's-local', "one project's deliveries include another's");
  expect(pullRequestTargets(staleList, staleRuns, []).some(x => x.run?.id === 's-local'), "a stalled branch is not checked for a merge outside Chiefmate");
  // "Not now" (or "Mark as seen") on the delivery holds its stalled alert for a day, not the others'; undone, or past
  // the day, it is back, never archived meanwhile. Also by its board item's notice, as an info notice (archived once
  // seen) and for a delivery over a week old.
  const heldItem = { id: 99, project: 'q', title: 'Branch on the board', status: 'waiting_owner', run: 's-local' };
  const old = new Date(Date.now() - 8 * 24 * 3600_000).toISOString();
  const heldRuns = [...staleRuns, { id: 's-old', project: 'p', title: 'Old PR', status: 'done', created: old, ended: old, pullRequest: 'https://github.com/o/r/pull/13' }];
  const listNow = () => attentionItems({ config: { projects: { third: { merge_by_owner: false } } }, runs: heldRuns, items: [heldItem] });
  const alerts = () => listNow().filter(i => i.kind === 'stale' && !i.seen).map(i => i.run).sort().join();
  const marks = [listNow().find(i => i.id.startsWith(`plan:${heldItem.id}:`))?.id, 'pr:s-other', 'pr:s-pr', 'pr:s-old'];
  const unheld = alerts();
  const left = marks.map(id => (markSeen([id]), listNow(), alerts()));
  const managerHeld = staleLine(heldRuns, 'Owner', { projects: { third: { merge_by_owner: false } } }, [heldItem]);
  expect(unheld === 's-local,s-old,s-pr' && left.join(' | ') === 's-old,s-pr | s-old,s-pr | s-old | ', `"Not now" on a delivery does not hold its stalled alert: ${JSON.stringify([marks, unheld, left])}`);
  expect(!attentionArchive().some(i => i.kind === 'stale' && heldRuns.some(r => r.id === i.run)) && managerHeld.split('left for later by Owner').length === 4, `a held stalled alert was archived, or the manager is not told it was left for later: ${managerHeld}`);
  unmarkSeen(['pr:s-pr']);
  const undone = alerts();
  const aged = readState();
  const dayAgo = new Date(Date.now() - 25 * 3600_000).toISOString();
  for (const id of marks) {
    if (aged.attention_seen[id]) aged.attention_seen[id] = dayAgo;
    if (aged.attention_archive[id]) aged.attention_archive[id].archived = dayAgo;
  }
  saveState(aged);
  expect(undone === 's-pr' && alerts() === unheld, `a held stalled alert did not come back once undone or past a day: ${JSON.stringify([undone, alerts()])}`);
  const urgent = toastXml('Needs you', 'Sign in', 'chiefmate:operations', { urgent: true });
  expect(urgent.includes('scenario="reminder"') && urgent.includes('activationType="system"') && !toastXml('Done', 'x').includes('scenario'), 'an urgent Windows notification does not stay until seen');
} catch (error) {
  failures.push(`attention levels: ${error.message}`);
}

// The reading of claude.ai: a notice marked as seen stays seen while its cause lasts (once a day it reminds), and the
// sign-in window closes by itself (warning first, and waiting while the owner uses it), leaving one "Sign in" card; a
// request's page window has the same time limit; a page with no limit is a failure of its own. Made-up records only:
// stand-ins for the browser, Windows and the page, a made-up empty profile folder in this test's data, and nothing
// opened or read.
try {
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { attentionItems, markSeen } = await import(src('attention.mjs'));
  const { checkLogin, failed, LOGIN_MINUTES, loginState, openLogin, openOnProfile, PROFILE_DIR, readingDue, readUsagePage, signInNeeded, WARN_MINUTES } = await import(src('usagepage.mjs'));
  const { readState, saveState } = await import(src('store.mjs'));
  const { DATA } = await import(src('util.mjs'));
  const statusFile = path.join(DATA, 'usage-page.json');
  const setStatus = s => writeFileSync(statusFile, JSON.stringify(s));
  mkdirSync(PROFILE_DIR, { recursive: true });
  const config = { usage_reader: { enabled: true, browser: 'C:/made-up/msedge.exe' } };
  const readerNotices = () => attentionItems({ config }).filter(i => i.id.startsWith('reader:'));
  const minutes = m => new Date(Date.now() - m * 60_000).toISOString();
  const open = Object.assign(new Error('The browser with the reading profile is open.'), { readerCause: 'profile_open' });

  // The same cause, tried again and again (even with another wording): one notice, seen once.
  let status = { attempted: minutes(300), ...failed({}, open, minutes(300)) };
  setStatus(status);
  const first = readerNotices();
  expect(first.length === 1 && first[0].id === 'reader:profile_open' && !first[0].seen, `a failed reading is not one notice of its cause: ${JSON.stringify(first)}`);
  markSeen(['reader:profile_open']);
  for (const m of [240, 60]) {
    status = { ...status, attempted: minutes(m), ...failed(status, m === 60 ? Object.assign(new Error('Still open.'), { readerCause: 'profile_open' }) : open, minutes(m)) };
    setStatus(status);
    const again = readerNotices();
    expect(again.length === 1 && again[0].seen, `the same failure tried again came back as a new notice: ${JSON.stringify(again)}`);
  }
  expect(status.failing_since === first[0].at, 'the failure did not keep the time it started');
  // A day after it was marked, it reminds once; marked again, it stays seen.
  const state = readState();
  saveState({ ...state, attention_seen: { ...state.attention_seen, 'reader:profile_open': new Date(Date.now() - 25 * 3600_000).toISOString() } });
  expect(!readerNotices()[0].seen, 'a failure lasting for over a day did not remind the owner');
  markSeen(['reader:profile_open']);
  expect(readerNotices()[0].seen, 'a reminder marked as seen did not fade');
  // Read again, then failing again: a new situation, a new notice.
  setStatus({ ok: true, error: null, cause: null, failing_since: null, attempted: minutes(30), read_at: minutes(30) });
  expect(!readerNotices().length, 'a reading that worked still shows a failure');
  setStatus({ attempted: minutes(1), ...failed({ ok: true }, open, minutes(1)) });
  expect(readerNotices()[0]?.seen === false, 'a failure back after a good reading did not come back as new');

  // The sign-in window: opened once, noted, closed after LOGIN_MINUTES, and then a single card to open it again.
  const started = [];
  const start = (browser, args) => (started.push(args), 4242);
  const opened = openLogin(config, { start, alive: () => false });
  expect(opened.pid === 4242 && opened.image === 'msedge.exe' && loginState().pid === 4242 && started[0].includes('https://claude.ai/login'), `the sign-in window was not noted: ${JSON.stringify(loginState())}`);
  expect(openLogin(config, { start: () => 5555, alive: () => true }).pid === 4242 && loginState().pid === 4242, 'a second sign-in window replaced the one open');
  setStatus({ attempted: minutes(1), ...failed({}, Object.assign(new Error('Signed out.'), { readerCause: 'signed_out' }), minutes(1)) });
  expect(!signInNeeded() && !readerNotices().some(i => i.kind === 'reader-login'), 'the sign-in card shows while its window is open');
  const closedPids = [];
  const close = async login => closedPids.push(login.pid);
  const warnings = [];
  const warn = win => warnings.push(win.pid);
  const stand = (at, more = {}) => ({ at, alive: () => true, close, warn, inUse: () => false, ...more });
  const opening = Date.parse(loginState().opened);
  expect(await checkLogin(stand(opening + (LOGIN_MINUTES - WARN_MINUTES - 1) * 60_000)) === 'open' && !warnings.length && !closedPids.length, 'the sign-in window warned or closed before its time');
  expect(await checkLogin(stand(opening + (LOGIN_MINUTES - WARN_MINUTES) * 60_000)) === 'warned' && warnings.join() === '4242' && !closedPids.length, 'the sign-in window did not warn before closing');
  expect(await checkLogin(stand(opening + (LOGIN_MINUTES - 1) * 60_000)) === 'open' && warnings.length === 1, 'the sign-in window warned twice or closed before its time');
  const atLimit = opening + LOGIN_MINUTES * 60_000;
  // Still in use at the limit (in front, the owner typing): it waits; once the owner stops using it, it closes.
  expect(await checkLogin(stand(atLimit, { inUse: async () => true })) === 'open' && !closedPids.length, 'the sign-in window closed while the owner was using it');
  expect(await checkLogin(stand(atLimit)) === 'timed_out' && closedPids.join() === '4242' && loginState().timed_out, 'the sign-in window was left open past its time');
  expect(await checkLogin(stand(atLimit + 60_000)) === null && closedPids.length === 1, 'a closed sign-in window was closed again');
  const cards = readerNotices();
  expect(cards.length === 1 && cards[0].id === 'reader:login' && cards[0].kind === 'reader-login' && signInNeeded(), `there is not one "Sign in" card: ${JSON.stringify(cards)}`);
  // Tried once a minute after it closed, away or not (it tells whether the owner signed in); after that, a failure only
  // the owner can fix waits for their return.
  const login = loginState();
  const beforeClose = { attempted: new Date(atLimit - 60_000).toISOString(), ok: false, cause: 'signed_out' };
  expect(!readingDue({ status: beforeClose, login, everyHours: 4, at: atLimit + 30_000 }) && readingDue({ status: beforeClose, login, everyHours: 4, at: atLimit + 61_000 }),
    'the reading was not tried again a minute after the sign-in window closed');
  expect(readingDue({ status: beforeClose, login, everyHours: 4, away: true, at: atLimit + 61_000 }), 'with the owner away, no reading told whether they signed in before the window closed');
  const signedOut = { attempted: new Date(atLimit + 61_000).toISOString(), ok: false, cause: 'signed_out' };
  const later = atLimit + 5 * 3600_000;
  expect(!readingDue({ status: signedOut, login, everyHours: 4, away: true, at: later }) && readingDue({ status: signedOut, login, everyHours: 4, at: later }),
    'a failure only the owner can fix was retried while away, or not once they were back');
  expect(readingDue({ status: { ...signedOut, cause: 'other' }, login, everyHours: 4, away: true, at: later }), 'a passing failure was not retried while the owner was away');
  // Closed by the owner: noted, with no forced close.
  openLogin(config, { start: () => 6060, alive: () => false });
  expect(await checkLogin({ alive: () => false, close }) === 'closed' && closedPids.length === 1 && loginState().timed_out === false, 'a sign-in window closed by the owner was not noted');
  // A browser that never started is an error, never a window noted as open.
  let refused = null;
  try {
    openLogin(config, { start: () => null, alive: () => false });
  } catch (error) {
    refused = error;
  }
  expect(refused?.readerCause === 'no_start' && loginState().pid === 6060, 'a sign-in window that never started was noted as open');

  // Claude Code's sign-in page on the reading profile (the assisted sign-in's "profile" place), in the sign-in window: the
  // full time again with each new page (even one arriving while it is checked), and a warning before closing (late, if the
  // server was off at the time). A step's page (needs-you) never opens there: it goes to the owner's default browser.
  const pages = [];
  const page = (n, pid, alive) => openOnProfile(`https://claude.ai/oauth/${n}`, config, null, { start: (browser, args) => (pages.push(args.at(-1)), pid), alive: () => alive });
  const owner = page('first', 7070, false);
  expect(owner.pid === 7070 && loginState().pid === 7070 && pages.join() === 'https://claude.ai/oauth/first', `the profile's sign-in page was not noted: ${JSON.stringify(loginState())}`);
  const ownerOpened = Date.parse(owner.opened);
  writeFileSync(path.join(DATA, 'usage-login.json'), JSON.stringify({ ...loginState(), opened: new Date(ownerOpened - 9 * 60_000).toISOString() }));
  expect(await checkLogin(stand(ownerOpened)) === 'warned' && warnings.at(-1) === 7070, "the profile's sign-in window did not warn before closing");
  const again = page('second', 8080, true);
  expect(again.pid === 7070 && !again.warned && Date.parse(again.opened) >= ownerOpened && pages.at(-1) === 'https://claude.ai/oauth/second', `a new page did not give the window its full time again: ${JSON.stringify(again)}`);
  const ownerLimit = Date.parse(again.opened) + LOGIN_MINUTES * 60_000;
  const closedBefore = closedPids.length;
  expect(await checkLogin(stand(ownerLimit + 5 * 60_000)) === 'warned', 'a window found past its time was closed with no warning');
  expect(await checkLogin(stand(ownerLimit + 6 * 60_000)) === 'open', "the profile's sign-in window closed right after its warning");
  // A new page while the owner's input is looked up: the window stays, with its full time again.
  const third = { inUse: async () => (page('third', 9090, true), false) };
  expect(await checkLogin(stand(ownerLimit + 7 * 60_000, third)) === 'open' && closedPids.length === closedBefore && !loginState().warned && !loginState().closed,
    'a new page while the window was being checked was closed with it');
  expect(await checkLogin(stand(ownerLimit + 7 * 60_000)) === 'warned', "the profile's sign-in window did not warn again after a new page");
  expect(await checkLogin(stand(ownerLimit + 9 * 60_000)) === 'timed_out' && closedPids.at(-1) === 7070 && closedPids.length === closedBefore + 1 && loginState().timed_out,
    "the profile's sign-in window was left open past its time");
  // Opened again and closed by the owner: noted, and no "Sign in" card from the earlier time limit.
  page('fourth', 6161, false);
  expect(await checkLogin({ alive: () => false, close }) === 'closed' && loginState().timed_out === false, 'a sign-in window closed by the owner was not noted');

  // The page opened, signed in, but showed no limit: a failure with a cause of its own, and a notice; the latest values stay.
  const good = { ok: true, error: null, cause: null, failing_since: null, attempted: minutes(300), read_at: minutes(300), five_hour: 0.4, seven_day: 0.2 };
  setStatus(good);
  expect(!readerNotices().length, `a sign-in window closed by the owner asked to sign in: ${JSON.stringify(readerNotices())}`);
  const empty = await readUsagePage(config, { open: async () => ({ url: 'https://claude.ai/settings/usage', text: 'Settings\nUsage\nLoading' }) });
  expect(empty.ok === false && empty.cause === 'no_data' && empty.error.includes('/settings/usage') && empty.five_hour === 0.4 && empty.read_at === good.read_at,
    `a page with no limit was not a failure of its own: ${JSON.stringify(empty)}`);
  expect(readerNotices().some(i => i.id === 'reader:no_data' && !i.seen), `a page with no limit left no notice: ${JSON.stringify(readerNotices())}`);
  const full = await readUsagePage(config, { open: async () => ({ url: 'https://claude.ai/settings/usage', text: 'Current session\n35% used\nWeekly limits\n12% used' }) });
  expect(full.ok === true && full.five_hour === 0.35 && full.seven_day === 0.12 && !full.cause && !readerNotices().some(i => i.id === 'reader:no_data'), `a page with its limits was not read: ${JSON.stringify(full)}`);
} catch (error) {
  failures.push(`usage reading notices and sign-in window: ${error.message}`);
}

// The owner's decision cards, in this process with made-up records (no gh, no git, nothing told to the manager): what
// each card says, the project beside the number, a project someone else reviews (no Approve), "not now", the answers
// to the manager's questions and the discards.
try {
  process.env.CHIEFMATE_SMOKE = '1';
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { addQuestion, decide, decisionCards, openQuestions, questionNews, verdictRecommendation } = await import(src('decisions.mjs'));
  const { attentionItems } = await import(src('attention.mjs'));
  const { readRun, saveRun } = await import(src('store.mjs'));
  const { addItem, planItems, proposeItem, triageItem } = await import(src('planning.mjs'));
  const { t } = await import(src('i18n.mjs'));
  // The recommendation is read after its label in the manager's verdict, not from its first line ("What I fixed: ...").
  const advice = verdictRecommendation(['**What I fixed:** a conflict.', '**Risks:** low.', '**Recommendation:** approve with caveats: check the phone.'].join('\n\n'));
  const inline = verdictRecommendation('What I fixed: nothing. Risks: none. Recommendation: do not approve, the tests fail.');
  expect(advice.short === t('Approve with caveats') && advice.text.startsWith('Approve with caveats: check') && inline.short === t('Do not approve'),
    `the recommendation was not read from the verdict: ${JSON.stringify([advice, inline])}`);
  const config = { projects: { 'zz-p': { name: 'Proj', local_clone: path.join(data, 'no-clone') }, 'zz-q': { name: 'Shared', merge_by_owner: false } } };
  const at = new Date(Date.now() - 3600_000).toISOString();
  const made = [
    { id: 'd-pr', project: 'zz-p', title: 'Better cards', summary: 'Cards with buttons.', status: 'done', created: at, ended: at, pullRequest: 'https://github.com/o/r/pull/34', checks: [{ ok: true }, { ok: false }], outcome: { done: ['Cards'], change: 'You decide with one click.', needs: 'No' }, level: 1 },
    { id: 'd-shared', project: 'zz-q', title: 'Shared fix', status: 'done', created: at, ended: at, pullRequest: 'https://github.com/o/s/pull/9' },
    { id: 'd-local', project: 'zz-p', title: 'Local work', status: 'done', created: at, ended: at, branch: 'cm/local', delivered: path.join(data, 'no-clone') },
  ];
  for (const r of made) saveRun(r);
  const runs = () => made.map(r => readRun(r.id));
  const bad = [{ question: '' }, { question: 'Q', options: 'Only one' }, { question: 'Q', options: 'A|B', recommend: 'C' }, { question: 'Q', options: 'A|B|C|D|E|F|G' }, { question: 'Q', options: 'A|B', project: 'nope' }, { question: 'Q', options: 'A|B', project: 'zz-p' }];
  expect(bad.every(b => {
    try {
      addQuestion(b, config);
      return false;
    } catch {
      return true;
    }
  }), 'a question without text, with one option or too many, a recommendation outside them, an unknown project or a project without its task was accepted');
  const q = addQuestion({ question: 'Publish now?', context: 'It goes live.', options: 'Sim|Não|Esperar', recommend: 'esperar', project: 'zz-p', level: '2', plan: addItem({ project: 'zz-p', title: 'Publish the page' }).id }, config);
  expect(q.recommend === 'Esperar' && addQuestion({ question: 'Plain?' }, config).options.length === 2, 'a question lost its recommendation, or one without options has no Yes and No');
  const item = proposeItem({ project: 'zz-p', title: 'Decision card check', summary: 'First line.\nMore detail.', agent: 'designer', by: 'smoke' });
  expect((() => {
    try {
      triageItem(item.id, { recommend: 'now', level: '5' });
      return false;
    } catch {
      return true;
    }
  })(), 'a triage with an unknown approval level was accepted');
  triageItem(item.id, { recommend: 'now', note: 'Quick win', risk: 'Touches the menu', level: 3 });
  const cardsFor = () => {
    const items = planItems();
    const questions = openQuestions();
    return decisionCards({ config, attention: attentionItems({ config, runs: runs(), items, questions }), items, questions });
  };
  const cards = cardsFor();
  const card = id => cards.find(c => c.id === id);
  const pr = card('pr:d-pr');
  expect(pr?.label === t('PR #{number} of {project}', { number: 34, project: 'Proj' }) && pr.approve && pr.what === 'Cards with buttons.' && pr.change.includes('You decide with one click.')
    && pr.risk.includes(t('{count} {count:check|checks} failed: look at {count:it|them} before approving.', { count: 1 })) && !pr.thirdParty, `a pull request's card is wrong: ${JSON.stringify(pr)}`);
  const shared = card('pr:d-shared');
  expect(shared?.thirdParty && !shared.approve && shared.level === 'info' && !shared.change, `a pull request someone else reviews is not a card without Approve: ${JSON.stringify(shared)}`);
  let refused = false;
  try {
    await decide({ card: shared.id, action: 'approve' }, cards);
  } catch {
    refused = true;
  }
  expect(refused, 'a pull request someone else reviews was merged from its card');
  // Its Close is the owner's own click (scripts/third-party.test.mjs closes one); here, nothing is left for later.
  refused = false;
  try {
    await decide({ card: shared.id, action: 'later' }, cards);
  } catch {
    refused = true;
  }
  expect(refused && !shared.advice && !shared.recommend && shared.followUp?.reviewer === null, `a pull request someone else reviews asks the owner something: ${JSON.stringify(shared)}`);
  const local = card('pr:d-local');
  expect(local?.label === t('Branch {branch} of {project}', { branch: 'cm/local', project: 'Proj' }) && local.approve && !cards.some(c => c.id === 'done:d-local'), `a branch delivered locally is not a card: ${JSON.stringify(local)}`);
  const asked = card(`question:${q.id}`);
  expect(asked?.options.join('|') === 'Sim|Não|Esperar' && asked.recommend === 'Esperar' && asked.what === 'It goes live.', `a question's card is wrong: ${JSON.stringify(asked)}`);
  const proposal = card(`decide:${item.id}`);
  expect(proposal?.risk === 'Touches the menu' && proposal.recommend.includes('Quick win') && proposal.what === 'First line.' && proposal.detail.includes('More detail.')
    && proposal.label === t('Item #{number} of {project}', { number: item.id, project: 'Proj' }), `a proposal's card is wrong: ${JSON.stringify(proposal)}`);
  // The approval level the manager gave each one: on the run, the question and the board's item; none, "?" in the app.
  expect(pr.approval === 1 && asked.approval === 2 && proposal.approval === 3 && local.approval === null && shared.approval === null,
    `the cards' approval levels are wrong: ${JSON.stringify(cards.map(c => [c.id, c.approval]))}`);
  // "Not now" fades the card to the end; it stays pending.
  expect((await decide({ card: 'pr:d-pr', action: 'later' }, cards)).done === 'later', '"not now" failed');
  const faded = cardsFor();
  expect(faded.find(c => c.id === 'pr:d-pr')?.seen && faded.at(-1).seen, 'a card left for later did not fade to the end');
  // An answer (once), a discarded branch and a discarded proposal leave the cards.
  expect((await decide({ card: asked.id, action: 'answer', option: 'esperar' }, cards)).answer === 'Esperar', 'the answer to a question was not recorded');
  let twice = false;
  try {
    await decide({ card: asked.id, action: 'answer', option: 'Sim' }, cards);
  } catch {
    twice = true;
  }
  expect(twice, 'a question was answered twice');
  // An answer in the owner's words: with the option, or alone; it reaches the manager in the news.
  const cardOf = x => ({ id: `question:${x.id}`, kind: 'question', question: x.id, label: 'Question', title: x.question });
  const q2 = addQuestion({ question: 'Which day?', options: 'Monday|Friday', recommend: 'friday' }, config);
  const q3 = addQuestion({ question: 'Which color?', options: 'Red|Blue' }, config);
  let empty = false;
  try {
    await decide({ card: `question:${q3.id}`, action: 'answer', option: '', note: '  ' }, [cardOf(q3)]);
  } catch {
    empty = true;
  }
  const both = await decide({ card: `question:${q2.id}`, action: 'answer', option: 'monday', note: 'Friday is a holiday.' }, [cardOf(q2)]);
  const words = await decide({ card: `question:${q3.id}`, action: 'answer', note: 'Neither: brass.' }, [cardOf(q3)]);
  const news = [questionNews({ ...q2, status: 'answered', answer: 'Monday', note: 'Friday is a holiday.' }), questionNews({ ...q3, status: 'answered', answer: null, note: 'Neither: brass.' })];
  expect(empty && both.done === 'answered' && both.answer === 'Monday' && both.note === 'Friday is a holiday.' && words.done === 'answered' && words.answer === null && words.note === 'Neither: brass.'
    && !openQuestions().some(x => [q2.id, q3.id].includes(x.id)) && news[0].includes('"Monday". And wrote: "Friday is a holiday."') && news[1].includes('in their own words') && news[1].includes('"Neither: brass."'),
    `an answer written by the owner was not taken, or does not reach the manager: ${JSON.stringify([both, words, news])}`);
  expect((await decide({ card: local.id, action: 'discard' }, cards)).done === 'discarded' && readRun('d-local').discarded?.by === 'owner', 'a local branch was not discarded from its card');
  await decide({ card: proposal.id, action: 'discard' }, cards);
  const left = cardsFor().map(c => c.id);
  expect(!left.includes(local.id) && !left.includes(asked.id) && !left.includes(proposal.id) && left.includes('pr:d-pr'), `a decided card is still pending: ${JSON.stringify(left)}`);
  expect(planItems().find(i => i.id === item.id)?.status === 'discarded', 'a proposal discarded from its card is not discarded on the board');
} catch (error) {
  failures.push(`decision cards: ${error.message}`);
}

// Undoing the owner's decisions, in this process with made-up records (nothing told to the manager): every decision on
// record (who, when, from where, from what to what); an answer, "not now" and a board decision undone while they have
// had no effect, the card back for another answer; an answer to a request reaches the agent only after the undo window
// and, once read, can't be taken back; the owner's approval starts its task only after the window, the command line's
// at once, undone while queued, never once begun; a merge can't be undone, nor an undo.
try {
  process.env.CHIEFMATE_SMOKE = '1';
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { addQuestion, decide, openQuestions, recentDecisions, recordMerge, undoDecision } = await import(src('decisions.mjs'));
  const { readDecisionLog, readRun, readState, saveRun, UNDO_GRACE_MS } = await import(src('store.mjs'));
  const planning = await import(src('planning.mjs'));
  const { finishRequest, pollRequest } = await import(src('needs.mjs'));
  const { loadConfig, projectCrew } = await import(src('config.mjs'));
  const refused = fn => {
    try {
      fn();
      return false;
    } catch {
      return true;
    }
  };
  const logged = id => readDecisionLog().find(e => e.id === id);
  const listed = id => recentDecisions(100).find(e => e.id === id);

  // An answer: on record, undone (the question open again, the undo on record too), then answered with another option.
  const q = addQuestion({ question: 'Undo this answer?', options: 'Yes|No' }, { projects: {} });
  const qCard = { id: `question:${q.id}`, kind: 'question', question: q.id, label: 'Question', title: q.question };
  const first = await decide({ card: qCard.id, action: 'answer', option: 'yes', via: 'remote' }, [qCard]);
  const entry = logged(first.logged);
  expect(entry?.kind === 'question' && entry.from === 'pending' && entry.to === 'answered' && entry.answer === 'Yes' && entry.by === 'owner' && entry.via === 'remote' && Date.parse(entry.at) > 0,
    `an answer is not on record with who, when, from where and from what to what: ${JSON.stringify(entry)}`);
  expect(listed(first.logged)?.canUndo === true && !('undo' in listed(first.logged)), 'an answer not read yet cannot be undone, or the app gets what undoing it needs');
  expect(undoDecision(first.logged).to === 'pending' && openQuestions().some(x => x.id === q.id && x.answer === null), 'an answer undone did not bring the question back');
  const swapped = readDecisionLog().find(e => e.undoes === first.logged);
  expect(swapped?.from === 'answered' && swapped.to === 'pending' && logged(first.logged).undone?.by === 'owner' && listed(first.logged)?.block === 'undone',
    `an undo is not on record, from and to swapped: ${JSON.stringify(swapped)}`);
  expect(refused(() => undoDecision(first.logged)) && refused(() => undoDecision(swapped.id)) && refused(() => undoDecision('nope')), 'a decision was undone twice, an undo was undone, or an unknown one was');
  expect((await decide({ card: qCard.id, action: 'answer', option: 'No' }, [qCard])).answer === 'No', 'a question whose answer was undone could not be answered again');

  // "Not now" undone: the card is no longer left for later.
  const fadedCard = { id: 'pr:zz-undo-later', kind: 'merge', label: 'PR #1 of Undo', title: 'Faded work' };
  const faded = await decide({ card: fadedCard.id, action: 'later' }, [fadedCard]);
  const wasSeen = !!readState().attention_seen?.[fadedCard.id];
  undoDecision(faded.logged);
  expect(wasSeen && !readState().attention_seen?.[fadedCard.id], '"not now" undone did not bring the card back');

  // A board decision undone, the item back as it was; once the item changed, it can't be.
  const item = planning.proposeItem({ project: 'zz-undo', title: 'Undo on the board', summary: 'One line.', by: 'smoke' });
  const put = await planning.decideItem(item.id, 'later', { by: 'owner', via: 'app' });
  undoDecision(put.logged);
  expect(planning.planItem(item.id).status === 'proposed' && logged(put.logged)?.from === 'proposed' && logged(put.logged)?.to === 'future', `a board decision undone did not put the item back: ${planning.planItem(item.id).status}`);
  const thrown = await planning.decideItem(item.id, 'discard', { by: 'owner', reason: 'Not needed' });
  planning.updateItem(item.id, { status: 'todo' });
  expect(refused(() => undoDecision(thrown.logged)) && listed(thrown.logged)?.block === 'changed', 'a board decision was undone after the item changed');

  // An answer to a request: the agent gets it only after the undo window; taken back before, the request is open again.
  const at = new Date().toISOString();
  saveRun({
    id: 'zz-undo-run', kind: 'task', project: 'zz-undo', title: 'Undo run', status: 'running', created: at, steps: [{ agent: 'designer', status: 'running' }],
    requests: [{ id: 'r1', step: 1, agent: 'designer', what: 'Pick one', options: ['A', 'B'], status: 'open', at, wait: true }],
  });
  const answer = finishRequest('zz-undo-run', 'r1', 'owner', 'a', 'Because.', 'app');
  const early = pollRequest('zz-undo-run', 'r1');
  expect(answer.logged && early.status === 'open' && early.answer === null && !readRun('zz-undo-run').requests[0].read, `the agent got an answer within the undo window: ${JSON.stringify(early)}`);
  undoDecision(answer.logged);
  const reopened = readRun('zz-undo-run');
  expect(reopened.requests[0].status === 'open' && !reopened.requests[0].answer && !(reopened.talk ?? []).some(m => m.request === 'r1'), 'an answer taken back did not open the request again');
  // Answered again and past the window (made so here), the agent reads it: from then on it can't be taken back.
  const second = finishRequest('zz-undo-run', 'r1', 'owner', 'B');
  const run = readRun('zz-undo-run');
  expect(Date.parse(run.requests[0].undo_until) - Date.now() > UNDO_GRACE_MS - 5000, `an answer clicked has no undo window: ${run.requests[0].undo_until}`);
  run.requests[0].undo_until = new Date(Date.now() - 1000).toISOString();
  saveRun(run);
  const read = pollRequest('zz-undo-run', 'r1');
  expect(read.status === 'done' && read.answer === 'B' && refused(() => undoDecision(second.logged)) && listed(second.logged)?.block === 'read', `an answer the agent read could still be taken back: ${JSON.stringify(read)}`);

  // A merge is on record, and can't be undone.
  saveRun({ id: 'zz-undo-merged', kind: 'task', project: 'zz-undo', title: 'Merged work', status: 'done', created: at, ended: at, pullRequest: 'https://github.com/o/r/pull/7', merged: { at, by: 'owner', how: 'pr' } });
  const merged = recordMerge('zz-undo-merged', { via: 'app' });
  expect(merged?.final && merged.to === 'merged' && merged.label.includes('#7') && listed(merged.id)?.block === 'final' && refused(() => undoDecision(merged.id)), `a merge is not on record, or could be undone: ${JSON.stringify(merged)}`);

  // An approval: only with a project in this installation's settings (read only).
  const config = loadConfig();
  const projectId = Object.keys(config.projects ?? {})[0];
  const agent = projectId && Object.keys(projectCrew(config, projectId)).find(id => id !== 'manager' && id !== 'lead');
  if (agent) {
    // The project free: what the checks above left queued ends.
    for (const i of planning.planItems().filter(i => i.project === projectId && ['queued', 'in_progress'].includes(i.status) && i.run)) saveRun({ ...readRun(i.run), status: 'done' });
    const task = planning.proposeItem({ project: projectId, title: 'Smoke undo approval', agent, by: 'manager' });
    planning.triageItem(task.id, { recommend: 'now' });
    // The owner's "Do" in the app: its task waits out the undo window; undone in it, it never starts.
    const owner = await planning.changePlan({ action: 'approve', id: task.id, via: 'app' });
    await planning.startApproved();
    const waiting = planning.planItem(task.id);
    expect(waiting.status === 'approved' && !waiting.run && Date.parse(waiting.starts_at) > Date.now() && owner.logged, `an approved task started within its undo window: ${JSON.stringify(waiting)}`);
    undoDecision(owner.logged);
    expect(planning.planItem(task.id).status === 'triaged' && !planning.planItem(task.id).starts_at, 'an approval undone did not put the item back for the owner');
    // From the command line, at once: undone while its run is queued, the run is canceled.
    const cli = await planning.changePlan({ action: 'approve', id: task.id, via: 'cli' });
    const queued = planning.planItem(task.id);
    undoDecision(cli.logged);
    expect(queued.status === 'queued' && queued.run && planning.planItem(task.id).status === 'triaged' && readRun(queued.run).status === 'canceled',
      `an approval undone while its run was queued did not cancel it: ${JSON.stringify([queued, planning.planItem(task.id)])}`);
    // Once its task has begun, it can't be undone.
    const again = await planning.changePlan({ action: 'approve', id: task.id, via: 'cli' });
    const begun = planning.planItem(task.id);
    saveRun({ ...readRun(begun.run), status: 'running', started: new Date().toISOString() });
    expect(refused(() => undoDecision(again.logged)) && listed(again.logged)?.block === 'started', 'an approval was undone after its task began');
    saveRun({ ...readRun(begun.run), status: 'done' });
    // Their titles, asked of the quick model one at a time in the background, end here, before the checks below
    // swap Claude Code for a stand-in.
    const { describeLater } = await import(src('runs.mjs'));
    for (const id of [queued.run, begun.run]) await describeLater(id);
  }
} catch (error) {
  failures.push(`undoing decisions: ${error.message}`);
}

// The manager's pushes, in this process with a made-up repository and a local folder as its remote (no network): a
// branch other than the main one goes at once through "cli.mjs push" (never from a step); the main branch of a project
// without "main_push": "card" is refused; with it, the main branch opens the owner's card with what goes and, allowed,
// goes once, only with the commits its card showed.
const pushDir = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-push-'));
try {
  process.env.CHIEFMATE_SMOKE = '1';
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { pushFacts, pushLogFile, readPushes } = await import(src('pushes.mjs'));
  const { answerPush, decide, decisionCards, openPushes, pushBranch, pushesFile } = await import(src('decisions.mjs'));
  const { attentionItems } = await import(src('attention.mjs'));
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true }).trim();
  const repo = path.join(pushDir, 'clone');
  const bare = path.join(pushDir, 'remote.git');
  mkdirSync(repo);
  execFileSync('git', ['init', '-q', '--bare', bare], { windowsHide: true });
  git(repo, 'init', '-q', '-b', 'trunk');
  git(repo, 'config', 'user.email', 'sample@example.com');
  git(repo, 'config', 'user.name', 'Sample');
  writeFileSync(path.join(repo, 'a.txt'), 'a');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'First change');
  git(repo, 'branch', 'feature');
  git(repo, 'remote', 'add', 'origin', bare);
  git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
  const remoteTip = branch => {
    try {
      return git(bare, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`);
    } catch {
      return '';
    }
  };
  const facts = pushFacts({ dir: repo, remote: 'origin', src: 'feature', branch: 'feature' });
  expect(!facts.main && facts.count === 1 && facts.commits[0].endsWith('First change') && pushFacts({ dir: repo, remote: 'origin', src: 'trunk', branch: 'trunk' }).main,
    `what a push would send is wrong, or the remote's default branch is not the main one: ${JSON.stringify(facts)}`);

  // The command line, as the manager runs it (not inside a step: the smoke test itself may run inside one). The settings
  // in use here have no project with "main_push": "card".
  const { CHIEFMATE_RUN, CHIEFMATE_STEP, ...outside } = process.env;
  const cli = (args, env = {}) => {
    try {
      return { ok: true, out: execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'push', ...args], { encoding: 'utf8', windowsHide: true, stdio: 'pipe', env: { ...outside, ...env } }) };
    } catch (error) {
      return { ok: false, out: String(error.stderr ?? error.message) };
    }
  };
  const fromStep = cli([repo, 'feature'], { CHIEFMATE_RUN: 'r1' });
  expect(!fromStep.ok && /never pushes/.test(fromStep.out) && !remoteTip('feature'), `a step of a run pushed through cli.mjs push: ${fromStep.out}`);
  const mainRefused = cli([repo, 'trunk']);
  expect(!mainRefused.ok && /only through a merge/.test(mainRefused.out) && !remoteTip('trunk') && !openPushes().length,
    `the main branch of a project without "main_push": "card" was not refused: ${mainRefused.out}`);

  // The main branch (here "trunk", the remote's default) of a project with "main_push": "card": a card with what goes
  // (commits, files, migrations); allowed, it goes once.
  mkdirSync(path.join(repo, 'db', 'migrations'), { recursive: true });
  writeFileSync(path.join(repo, 'db', 'migrations', '001_init.sql'), 'create table t (id int);');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'Add a migration');
  const withCard = { projects: { sample: { name: 'Sample', main_push: 'card', local_clone: repo } } };
  const asked = pushBranch({ dir: repo, branch: 'trunk', config: withCard });
  const mainAsked = asked.waiting;
  expect(!asked.pushed && !asked.again && mainAsked?.main && mainAsked.branch === 'trunk' && mainAsked.project === 'sample' && mainAsked.count === 2 && mainAsked.fileCount === 2
    && mainAsked.migrationCount === 1 && mainAsked.migrations[0] === 'db/migrations/001_init.sql' && !remoteTip('trunk'),
    `the main branch of a card project did not open one request with what goes: ${JSON.stringify(asked)}`);
  expect(pushBranch({ dir: repo, branch: 'trunk', config: withCard }).again && openPushes().length === 1, 'asking again opened a second request');
  const mainPushes = openPushes();
  const mainCards = decisionCards({ config: withCard, attention: attentionItems({ config: withCard, pushes: mainPushes }), pushes: mainPushes });
  const mainCard = mainCards.find(c => c.main);
  const withoutCard = { projects: { sample: { name: 'Sample', local_clone: repo } } };
  const hiddenCards = decisionCards({ config: withoutCard, attention: attentionItems({ config: withoutCard, pushes: mainPushes }), pushes: mainPushes });
  expect(mainCard?.approve && mainCard.approval === 3 && mainCard.title.includes('trunk') && /\b2\b.*\b2\b.*\b1\b/.test(mainCard.title) && mainCard.detail.includes('db/migrations/001_init.sql') && !hiddenCards.length,
    `the push of the main branch is not a card with what goes at a glance, or shows in a project without the setting: ${JSON.stringify(mainCards)}`);
  expect((await decide({ card: mainCard.id, action: 'approve' }, mainCards)).done === 'allowed', 'the owner could not allow the push of the main branch from its card');
  // The grant serves only the commits its card showed: one made after it is no push of it.
  writeFileSync(path.join(repo, 'later.txt'), 'later');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'Later');
  expect(pushBranch({ dir: repo, branch: 'trunk', config: withCard }).waiting && !remoteTip('trunk'), 'the main branch went with a commit its card did not show');
  git(repo, 'reset', '-q', '--hard', 'HEAD~1');
  const once = pushBranch({ dir: repo, branch: 'trunk', config: withCard });
  expect(once.pushed && once.main && remoteTip('trunk') === git(repo, 'rev-parse', 'trunk') && readPushes(pushesFile()).find(p => p.id === mainAsked.id)?.status === 'used',
    `the allowed push of the main branch did not go: ${JSON.stringify(once)}`);
  writeFileSync(path.join(repo, 'after.txt'), 'after');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'After');
  const twice = pushBranch({ dir: repo, branch: 'trunk', config: withCard });
  expect(twice.waiting && remoteTip('trunk') !== git(repo, 'rev-parse', 'trunk'), 'the grant of the main branch let a second push go');
  const written = readFileSync(pushLogFile(pushesFile()), 'utf8');
  expect(/"event":"allowed"[^\n]*"main":true/.test(written) && /"event":"used"[^\n]*"main":true/.test(written), `the push of the main branch was not written down: ${written}`);
  expect(answerPush(twice.waiting.id, false).status === 'refused' && !openPushes().some(p => p.id === twice.waiting.id), 'a refused push is still waiting');
  // A branch other than the main one: at once, with no card.
  const sent = cli([repo, 'feature']);
  expect(sent.ok && /^Pushed feature/.test(sent.out) && remoteTip('feature') === git(repo, 'rev-parse', 'feature') && !openPushes().length,
    `a branch other than the main one did not go at once, with no card: ${sent.out}`);
} catch (error) {
  failures.push(`the manager's push: ${error.message}`);
} finally {
  rmSync(pushDir, { recursive: true, force: true });
}

// The manager's new private repository, with a stand-in for gh and a local folder as GitHub (no network): asked through
// cli.mjs repo-create, it is created at once, with no card: private, the folder's "origin", with its branch; never
// public, never a name that exists, never from a step of a run.
const repoDir = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-repo-'));
try {
  process.env.CHIEFMATE_SMOKE = '1';
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { pushFacts } = await import(src('pushes.mjs'));
  const { decisionCards } = await import(src('decisions.mjs'));
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true }).trim();
  const folder = name => {
    const dir = path.join(repoDir, name);
    mkdirSync(dir);
    git(dir, 'init', '-q', '-b', 'trunk');
    git(dir, 'config', 'user.email', 'sample@example.com');
    git(dir, 'config', 'user.name', 'Sample');
    writeFileSync(path.join(dir, 'a.txt'), 'a');
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'First change');
    return dir;
  };
  const proj = folder('project');
  const github = path.join(repoDir, 'github');
  const ghLog = path.join(repoDir, 'gh.jsonl');
  const fakeGh = path.join(repoDir, 'fake-gh.mjs');
  writeFileSync(fakeGh, [
    "import { execFileSync } from 'node:child_process';",
    "import { appendFileSync, existsSync } from 'node:fs';",
    "import path from 'node:path';",
    'const args = process.argv.slice(2);',
    "appendFileSync(process.env.FAKE_GH_LOG, `${JSON.stringify(args)}\\n`);",
    'const bare = name => path.join(process.env.FAKE_GH_REMOTES, `${name}.git`);',
    "if (args[0] === 'api' && args[1] === 'user') { console.log('sample-owner'); process.exit(0); }",
    "if (args[1] === 'view') { if (args[2] === 'sample-owner/taken' || existsSync(bare(args[2]))) { console.log('{}'); process.exit(0); } console.error(`GraphQL: Could not resolve to a Repository with the name '${args[2]}'.`); process.exit(1); }",
    "if (args[1] === 'create') { execFileSync('git', ['init', '-q', '--bare', bare(args[2])]); console.log(`https://github.com/${args[2]}`); process.exit(0); }",
    'process.exit(2);',
  ].join('\n'));
  // GitHub's addresses lead to the local folder, for the cli.mjs processes only.
  const ghEnv = {
    CHIEFMATE_SMOKE: '1', CHIEFMATE_GH: fakeGh, FAKE_GH_LOG: ghLog, FAKE_GH_REMOTES: github,
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${pathToFileURL(github).href}/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/',
  };
  const { CHIEFMATE_RUN, CHIEFMATE_STEP, ...outside } = process.env;
  const cli = (args, env = {}) => {
    try {
      return { ok: true, out: execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'repo-create', ...args], { encoding: 'utf8', windowsHide: true, stdio: 'pipe', env: { ...outside, ...ghEnv, ...env } }) };
    } catch (error) {
      return { ok: false, out: String(error.stderr ?? error.message) };
    }
  };
  const ghCalls = () => (existsSync(ghLog) ? readFileSync(ghLog, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
  const bare = path.join(github, 'sample-owner', 'new-thing.git');

  // Never public, never a bad name or one that exists, never from a step: nothing is created.
  const refusals = [
    cli(['new-thing', '--from', proj]), cli(['new-thing', '--public', '--from', proj]), cli(['new-thing', '--private', '--internal', '--from', proj]),
    cli(['bad name', '--private', '--from', proj]), cli(['..', '--private', '--from', proj]), cli(['new-thing', '--private', '--from', path.join(repoDir, 'none')]),
    cli(['new-thing', '--private', '--from', proj], { CHIEFMATE_RUN: 'r1' }),
  ];
  const taken = cli(['taken', '--private', '--from', proj]);
  expect(!refusals.some(r => r.ok) && !taken.ok && /already exists/.test(taken.out) && !ghCalls().some(a => a[1] === 'create') && !existsSync(bare),
    `a public repository, a bad name, a name that exists or a step's request was not refused: ${refusals.map(r => r.ok).join()} / ${taken.out}`);

  // Created at once, with no card: private, the folder's origin, its branch sent and known as the main one.
  const made = cli(['new-thing', '--private', '--from', proj, '--description', 'A sample project']);
  const create = ghCalls().find(a => a[1] === 'create');
  expect(made.ok && /Created the private repository sample-owner\/new-thing/.test(made.out) && create?.join(' ') === 'repo create sample-owner/new-thing --private --description A sample project',
    `the repository was not created private at once: ${made.out} ${JSON.stringify(create)}`);
  expect(git(bare, 'rev-parse', 'refs/heads/trunk') === git(proj, 'rev-parse', 'HEAD') && git(proj, 'config', 'remote.origin.url') === 'https://github.com/sample-owner/new-thing.git',
    "the folder did not get the repository as origin, or its branch was not sent");
  expect(!decisionCards({ config: { projects: {} }, pushes: [], questions: [] }).some(c => c.kind === 'repo') && !cli(['new-thing', '--private', '--from', proj]).ok,
    'creating a repository left a card, or it was created twice');
  expect(pushFacts({ dir: proj, remote: 'origin', src: 'trunk', branch: 'trunk' }).main, "the new repository's branch is not its main branch for later pushes");
} catch (error) {
  failures.push(`the manager's new repository: ${error.message}`);
} finally {
  rmSync(repoDir, { recursive: true, force: true });
}

// The owner's cleanup through the manager (src/cleanup.mjs), with stand-ins for gh (a GitHub of one account, its
// repositories in a file) and for Windows's Recycle Bin (a folder), in a home folder of its own: each change asked
// through the command line becomes a card and nothing changes; allowed, it is made once, for that repository or folder
// only; a deletion or a move whose target changed since its card gets a new card instead; never from a step, never
// another account's repository or Chiefmate's own, never a personal or Chiefmate's folder, and a missing permission to
// delete is explained.
const cleanDir = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-cleanup-'));
try {
  process.env.CHIEFMATE_SMOKE = '1';
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { decide, decisionCards, undoDecision } = await import(src('decisions.mjs'));
  const { cleanupFile, cleanupLine, openCleanups, repoTargetFacts } = await import(src('cleanup.mjs'));
  const { attentionItems } = await import(src('attention.mjs'));
  const { readPushes } = await import(src('pushes.mjs'));
  const { newsMessage } = await import(src('manager.mjs'));
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true }).trim();
  const home = path.join(cleanDir, 'home');
  const docs = path.join(home, 'Documents');
  const bin = path.join(cleanDir, 'recycle-bin');
  const githubFile = path.join(cleanDir, 'github.json');
  const ghLog = path.join(cleanDir, 'gh.jsonl');
  const fakeGh = path.join(cleanDir, 'fake-gh.mjs');
  writeFileSync(fakeGh, [
    "import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';",
    'const args = process.argv.slice(2);',
    "appendFileSync(process.env.FAKE_GH_LOG, `${JSON.stringify(args)}\\n`);",
    "const repos = JSON.parse(readFileSync(process.env.FAKE_GH_REPOS, 'utf8'));",
    "const scopes = process.env.FAKE_GH_SCOPES ?? 'repo, read:org';",
    "if (args[0] !== 'api') process.exit(2);",
    "if (args[1] === '-i' && args[2] === 'user') { console.log(`HTTP/2.0 200 OK\\nX-Oauth-Scopes: ${scopes}\\n\\n{\"login\":\"sample-owner\"}`); process.exit(0); }",
    "const method = args.includes('-X') ? args[args.indexOf('-X') + 1] : 'GET';",
    "const key = (args.slice(1).find((a, i, rest) => !a.startsWith('-') && !['-X', '-F'].includes(rest[i - 1])) ?? '').replace(/^repos\\//, '').toLowerCase();",
    'const repo = repos[key];',
    "if (!repo) { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }",
    "if (method === 'DELETE' && !scopes.includes('delete_repo')) { console.error('gh: Must have admin rights to Repository. (HTTP 403)'); process.exit(1); }",
    "if (method === 'DELETE') delete repos[key];",
    "if (args.includes('archived=true')) repo.archived = true;",
    "if (args.includes('private=true')) Object.assign(repo, { private: true, visibility: 'private' });",
    'writeFileSync(process.env.FAKE_GH_REPOS, JSON.stringify(repos));',
    "if (method !== 'DELETE') console.log(JSON.stringify(repo));",
  ].join('\n'));
  const fakeBin = path.join(cleanDir, 'fake-bin.mjs');
  writeFileSync(fakeBin, [
    "import { mkdirSync, renameSync } from 'node:fs';",
    "import path from 'node:path';",
    'const [mode, dir] = process.argv.slice(2);',
    "if (mode === 'facts') { console.log(JSON.stringify({ type: process.env.FAKE_BIN_TYPE || 'Fixed', max: Number(process.env.FAKE_BIN_MAX || 1000), nuke: 0 })); process.exit(0); }",
    'mkdirSync(process.env.FAKE_BIN, { recursive: true });',
    'renameSync(dir, path.join(process.env.FAKE_BIN, path.basename(dir)));',
    "console.log('moved');",
  ].join('\n'));
  const repo = name => ({
    full_name: name, private: false, visibility: 'public', archived: false, fork: false, stargazers_count: 3, forks_count: 1, subscribers_count: 2, open_issues_count: 4,
    pushed_at: '2025-01-02T03:04:05Z', size: 120, default_branch: 'main', description: 'An old sample', html_url: `https://github.com/${name}`, has_pages: true, permissions: { admin: true },
  });
  // "sample-owner/moved" was transferred: GitHub answers for its old name with another account's repository.
  writeFileSync(githubFile, JSON.stringify({
    ...Object.fromEntries(['sample-owner/old-site', 'sample-owner/old-api', 'sample-owner/old-tool', 'other-owner/thing'].map(n => [n, repo(n)])),
    'sample-owner/moved': repo('other-owner/moved'),
  }));
  const github = () => JSON.parse(readFileSync(githubFile, 'utf8'));
  const ghCalls = () => (existsSync(ghLog) ? readFileSync(ghLog, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
  const { CHIEFMATE_RUN, CHIEFMATE_STEP, CHIEFMATE_MANAGER, ...outside } = process.env;
  const cleanEnv = { CHIEFMATE_SMOKE: '1', CHIEFMATE_GH: fakeGh, CHIEFMATE_RECYCLE: fakeBin, FAKE_GH_LOG: ghLog, FAKE_GH_REPOS: githubFile, FAKE_BIN: bin, USERPROFILE: home, HOME: home };
  const cli = (command, args, env = {}) => {
    try {
      return { ok: true, out: execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), command, ...args], { encoding: 'utf8', windowsHide: true, stdio: 'pipe', env: { ...outside, ...cleanEnv, ...env } }) };
    } catch (error) {
      return { ok: false, out: String(error.stderr ?? error.message) };
    }
  };
  const cardsNow = () => {
    const cleanups = openCleanups();
    return decisionCards({ config: { projects: {} }, attention: attentionItems({ config: { projects: {} }, cleanups }), cleanups, repos: [], pushes: [], questions: [] });
  };
  const cardFor = action => cardsNow().find(c => c.kind === 'cleanup' && c.action === action);
  const allow = async action => decide({ card: cardFor(action)?.id, action: 'approve' }, cardsNow());

  // Never from a step, never another account's repository (under its old name too), a missing one or no repository:
  // nothing is asked.
  const refusals = [
    cli('repo-archive', ['sample-owner/old-site'], { CHIEFMATE_RUN: 'r1' }), cli('repo-archive', ['other-owner/thing']), cli('repo-archive', ['sample-owner/missing']),
    cli('repo-delete', ['not a repository']), cli('repo-private', ['sample-owner/..']), cli('repo-archive', ['sample-owner/moved']),
  ];
  expect(!refusals.some(r => r.ok) && /owner's own repositories/.test(refusals[1].out) && /not found/.test(refusals[2].out)
    && /is now other-owner\/moved.*owner's own repositories/.test(refusals[5].out) && !openCleanups().length,
    `a step's request, another account's repository or a missing one was not refused: ${refusals.map(r => r.out.trim()).join(' | ')}`);

  // Archived: a card and nothing changed; asked again, the same card; allowed, done once.
  const asked = cli('repo-archive', ['sample-owner/old-site']);
  expect(asked.ok && /Waiting for the owner's card/.test(asked.out) && !github()['sample-owner/old-site'].archived, `asking to archive changed something, or failed: ${asked.out}`);
  expect(cli('repo-archive', ['sample-owner/old-site']).ok && openCleanups().length === 1, 'asking again made a second request');
  const archiveCard = cardFor('archive');
  expect(archiveCard?.approve && archiveCard.approval === 2 && archiveCard.level === 'urgent' && archiveCard.title.includes('sample-owner/old-site') && archiveCard.detail.includes('repo-archive sample-owner/old-site'),
    `the request to archive is not a card: ${JSON.stringify(cardsNow())}`);
  expect((await allow('archive')).done === 'allowed' && cleanupLine().includes('node src/cli.mjs repo-archive sample-owner/old-site'), 'the owner could not allow the archive from its card, or the manager is not told how to run it');
  const archived = cli('repo-archive', ['sample-owner/old-site']);
  expect(archived.ok && /Archived sample-owner\/old-site/.test(archived.out) && github()['sample-owner/old-site'].archived, `the repository was not archived: ${archived.out}`);
  expect(!cli('repo-archive', ['sample-owner/old-site']).ok && readPushes(cleanupFile()).find(r => r.id === archiveCard.cleanup)?.status === 'done', 'the grant was not used up, or the repository was archived twice');

  // Made private: refused on its card first, then asked again and allowed; never anything made public.
  cli('repo-private', ['sample-owner/old-api']);
  const hideCard = cardFor('private');
  expect(hideCard?.approval === 2 && hideCard.risk.includes('3') && hideCard.risk.includes('2'), `the card to make it private does not show the stars and watchers it loses: ${JSON.stringify(hideCard)}`);
  expect((await decide({ card: hideCard.id, action: 'discard' }, cardsNow())).done === 'refused' && !openCleanups().length, 'refusing the card did not close it');
  expect(cli('repo-private', ['sample-owner/old-api']).ok && (await allow('private')).done === 'allowed', 'asking again after a refusal, or allowing it, failed');
  const hidden = cli('repo-private', ['sample-owner/old-api']);
  expect(hidden.ok && github()['sample-owner/old-api'].private && !cli('repo-private', ['sample-owner/old-api']).ok, `the repository was not made private once: ${hidden.out}`);
  expect(!ghCalls().some(a => a.some(x => /private=false|visibility=public/.test(x))), 'something was made public');

  // Deleted: never without gh's permission to delete, which the command says how to grant; with it, a level 3 card that
  // says GitHub keeps it 90 days. Taken back, nothing is deleted; pushed to since the card, a new card; then deleted once.
  const noScope = cli('repo-delete', ['sample-owner/old-tool']);
  expect(!noScope.ok && noScope.out.includes('gh auth refresh -h github.com -s delete_repo') && !openCleanups().length, `a deletion without gh's permission was asked, or not explained: ${noScope.out}`);
  const scoped = { FAKE_GH_SCOPES: 'repo, read:org, delete_repo' };
  expect(cli('repo-delete', ['sample-owner/old-tool'], scoped).ok, 'asking to delete with the permission failed');
  const deleteCard = cardFor('delete');
  expect(deleteCard?.approval === 3 && deleteCard.change.includes('90') && deleteCard.after.includes('90'), `the deletion card does not say GitHub keeps it 90 days: ${JSON.stringify(deleteCard)}`);
  const given = await allow('delete');
  undoDecision(given.logged);
  const takenBack = cli('repo-delete', ['sample-owner/old-tool'], scoped);
  expect(given.done === 'allowed' && takenBack.ok && /Still waiting/.test(takenBack.out) && github()['sample-owner/old-tool'], `a permission taken back still deleted the repository: ${takenBack.out}`);
  await allow('delete');
  writeFileSync(githubFile, JSON.stringify({ ...github(), 'sample-owner/old-tool': { ...github()['sample-owner/old-tool'], pushed_at: '2026-02-03T04:05:06Z' } }));
  const pushedSince = cli('repo-delete', ['sample-owner/old-tool'], scoped);
  expect(pushedSince.ok && /changed since the owner's card/.test(pushedSince.out) && github()['sample-owner/old-tool'] && cardFor('delete'),
    `a repository pushed to since its card was deleted, or got no new card: ${pushedSince.out}`);
  await allow('delete');
  const deleted = cli('repo-delete', ['sample-owner/old-tool'], scoped);
  expect(deleted.ok && /Deleted sample-owner\/old-tool/.test(deleted.out) && /90 days/.test(deleted.out) && !github()['sample-owner/old-tool'], `the repository was not deleted: ${deleted.out}`);

  // Chiefmate's own repository (the one its folder updates from) is never one of them.
  const own = path.join(cleanDir, 'own');
  mkdirSync(own);
  git(own, 'init', '-q');
  git(own, 'remote', 'add', 'origin', 'https://github.com/sample-owner/old-api.git');
  Object.assign(process.env, { CHIEFMATE_GH: fakeGh, FAKE_GH_LOG: ghLog, FAKE_GH_REPOS: githubFile });
  expect(/Chiefmate's own repository/.test(repoTargetFacts('archive', 'sample-owner/old-api', { root: own, config: { projects: {} } }).problem ?? ''), "Chiefmate's own repository was not refused");

  // A folder to the Recycle Bin: never a personal folder, Chiefmate's own, a relative path or one the Recycle Bin can't
  // keep; the card shows its path, size and what in it is only here; changed since the card, a new card; then moved once.
  const old = path.join(docs, 'old-project');
  mkdirSync(old, { recursive: true });
  git(old, 'init', '-q', '-b', 'main');
  git(old, 'config', 'user.email', 'sample@example.com');
  git(old, 'config', 'user.name', 'Sample');
  writeFileSync(path.join(old, 'a.txt'), 'a');
  git(old, 'add', '.');
  git(old, 'commit', '-q', '-m', 'First change');
  writeFileSync(path.join(old, 'notes.txt'), 'only here');
  const folderRefusals = [
    cli('folder-trash', [home]), cli('folder-trash', [docs]), cli('folder-trash', [root]), cli('folder-trash', ['old-project']),
    cli('folder-trash', [old], { FAKE_BIN_MAX: '0.000001' }), cli('folder-trash', [old], { FAKE_BIN_TYPE: 'Network' }), cli('folder-trash', [old], { CHIEFMATE_RUN: 'r1' }),
  ];
  expect(!folderRefusals.some(r => r.ok) && !openCleanups().length && existsSync(old),
    `a personal or Chiefmate's folder, a relative path, a folder the Recycle Bin can't keep or a step's request was not refused: ${folderRefusals.map(r => r.out.trim()).join(' | ')}`);
  expect(cli('folder-trash', [old]).ok, 'asking to move a folder to the Recycle Bin failed');
  const request = openCleanups().find(r => r.action === 'trash');
  const trashCard = cardFor('trash');
  expect(request?.git?.changes === 1 && request.git.unpushed === 1 && request.files >= 2 && request.size > 0 && trashCard?.approval === 3 && trashCard.title.includes('old-project') && trashCard.detail.includes('notes.txt'),
    `the card does not show the folder's size and what in it is only here: ${JSON.stringify({ request, trashCard })}`);
  await allow('trash');
  writeFileSync(path.join(old, 'later.txt'), 'written after the card');
  const changed = cli('folder-trash', [old]);
  expect(changed.ok && /changed since the owner's card/.test(changed.out) && existsSync(old) && cardFor('trash'), `a folder changed since its card was moved, or got no new card: ${changed.out}`);
  await allow('trash');
  const moved = cli('folder-trash', [old]);
  expect(moved.ok && /Moved .*old-project to the Recycle Bin/.test(moved.out) && !existsSync(old) && existsSync(path.join(bin, 'old-project', 'notes.txt')), `the folder was not moved to the Recycle Bin: ${moved.out}`);
  expect(newsMessage('Owner', [{ kind: 'cleanup_allowed', text: 'Allowed', at: new Date().toISOString() }]).includes('For the cleanup_allowed events'), 'the manager is not told what to do with an allowed cleanup');

} catch (error) {
  failures.push(`the owner's cleanup: ${error.message}`);
} finally {
  for (const key of ['CHIEFMATE_GH', 'FAKE_GH_LOG', 'FAKE_GH_REPOS']) delete process.env[key];
  rmSync(cleanDir, { recursive: true, force: true });
}

// Live sessions in the app, in this process, with stand-ins for Claude Code and Codex (no real tool, no window): the
// first message is the first turn; the text and the actions go to the history as they happen; a message sent while
// the agent works waits in the queue and goes next, in the same session; a refused push becomes a request that the
// owner allows; an interrupted or ended session carries on in the same conversation; Codex resumes its thread.
try {
  const sessions = await import(pathToFileURL(path.join(root, 'src', 'sessions.mjs')).href);
  const liveDir = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-live-'));
  const calls = path.join(liveDir, 'calls.jsonl');
  const fakeClaude = path.join(liveDir, 'fake-claude.mjs');
  writeFileSync(fakeClaude, [
    "import { appendFileSync } from 'node:fs';",
    "const args = process.argv.slice(2);",
    "const id = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : args[args.indexOf('--session-id') + 1];",
    READ_PROMPT + "() => {",
    `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ tool: 'claude', args, prompt, session: process.env.CHIEFMATE_SESSION }) + '\\n');`,
    "  if (prompt.includes('already there') && args.includes('--session-id')) { process.stderr.write('Error: Session ID ' + id + ' is already in use.'); process.exit(1); }",
    "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
    "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
    // A wait it sets up (a loop checking for a sign-in), or an action that works for 1.5 s; the turn's end only after 20 s.
    "  if (prompt.includes('WAIT-LOOP') || prompt.includes('SLOW-ACTION')) {",
    "    const loop = prompt.includes('WAIT-LOOP');",
    "    say({ type: 'assistant', message: { content: [{ type: 'text', text: loop ? 'Sign in on the page; I wait up to 10 minutes.' : 'Running the tests.' }] } });",
    "    say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'w1', name: 'Bash', input: { command: loop ? 'until test -f signed-in; do sleep 5; done' : 'npm test' } }] } });",
    "    if (!loop) setTimeout(() => say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'w1', content: 'ok' }] } }), 1500);",
    "    setTimeout(() => say({ type: 'result', subtype: 'success', result: 'too late', session_id: id, num_turns: 2 }), 20000);",
    "    return;",
    "  }",
    "  say({ type: 'assistant', message: { content: [{ type: 'text', text: (args.includes('--resume') ? 'Again: ' : 'First: ') + prompt.split('\\n')[0] }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'git status' } }] } });",
    "  say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } });",
    "  const denials = prompt.includes('push it') ? [{ tool_name: 'Bash', tool_use_id: 't2', tool_input: { command: 'git push origin main' } }] : [];",
    "  const wait = prompt.includes('waiting for the environment test') ? 750 : prompt.includes('take long') ? 20000 : 300;",
    "  setTimeout(() => say({ type: 'result', subtype: 'success', result: 'done', session_id: id, num_turns: 1, permission_denials: denials }), wait);",
    "});",
  ].join('\n'));
  const fakeCodex = path.join(liveDir, 'fake-codex.mjs');
  writeFileSync(fakeCodex, [
    "import { appendFileSync } from 'node:fs';",
    "const args = process.argv.slice(2);",
    "if (args[0] === 'login') process.exit(0);",
    "const thread = args.includes('resume') ? args[args.length - 2] : 'thread-1';",
    READ_PROMPT + "() => {",
    `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ tool: 'codex', args, prompt, session: process.env.CHIEFMATE_SESSION }) + '\\n');`,
    "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
    "  say({ type: 'thread.started', thread_id: thread });",
    "  say({ type: 'item.started', item: { id: 'i1', type: 'command_execution', command: 'pwsh.exe -Command \"npm test\"', status: 'in_progress' } });",
    "  say({ type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'pwsh.exe -Command \"npm test\"', aggregated_output: 'blocked', exit_code: 1, status: 'failed' } });",
    "  say({ type: 'item.completed', item: { id: 'i2', type: 'file_change', changes: [{ path: 'a.txt', kind: 'add' }], status: 'completed' } });",
    "  say({ type: 'item.completed', item: { id: 'i3', type: 'agent_message', text: 'Codex: ' + prompt.split('\\n')[0] } });",
    "  say({ type: 'turn.completed', usage: {} });",
    "});",
  ].join('\n'));
  Object.assign(process.env, { CHIEFMATE_CLAUDE: fakeClaude, CHIEFMATE_CODEX: fakeCodex });
  const liveConfig = {
    owner: 'Owner', language: 'en', default_model: 'm', projects: {}, mcp_servers: { pw: { command: 'npx', args: ['pw'] }, other: { command: 'x' } },
    sessions: { pair: { name: 'Pair', tool: 'claude', cwd: liveDir, model: 'm', mcp: ['pw'] }, cx: { name: 'Cx', tool: 'codex', cwd: liveDir } },
  };
  const idle = async id => {
    for (let i = 0; i < 150 && (sessions.turnOf(id) || (sessions.readSession(id)?.queue ?? []).length); i++) await new Promise(r => setTimeout(r, 100));
  };
  const called = () => readFileSync(calls, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  const kinds = id => sessions.sessionHistory(id).items.map(e => e.kind).join();
  try {
    const s = await sessions.openSession('pair', { config: liveConfig, prompt: 'Start here' });
    expect(s.mode === 'app' && s.status === 'open' && !s.window, `a live session did not open in the app: ${JSON.stringify(s).slice(0, 200)}`);
    const queued = sessions.sayToSession(s.id, 'Second message');
    expect(queued.queued && queued.position === 1, "a message sent while the agent works did not wait in the session's queue");
    await idle(s.id);
    const [first, second] = called();
    const sid = first.args[first.args.indexOf('--session-id') + 1];
    expect(first.prompt.startsWith('Start here\n\n') && second?.args[second.args.indexOf('--resume') + 1] === sid && second.prompt.includes('Second message'), 'the second turn did not resume the same Claude Code session with the queued message');
    // The manager's fixed address: the full command, with this session's id, when to use it, and that it is not in Claude
    // Code's list nor reached by its ListAgents/SendMessage (refused), in the instructions every turn gets; the first
    // message says the command once, pointing to them.
    const cli = sessions.cliCommand();
    const standing = readFileSync(second.args[second.args.indexOf('--append-system-prompt-file') + 1], 'utf8');
    expect(path.isAbsolute(cli.replace(/^node "?/, '').replace(/"$/, '')) && first.prompt.includes(`${cli} chat say --from ${s.id} "<message>"`) && !first.prompt.includes('defect report')
      && standing.includes(`${cli} chat say --from ${s.id} "<message>"`) && standing.includes('report a problem') && standing.includes("Claude Code's session list") && standing.includes("Claude Code's ListAgents/SendMessage do not reach the manager: use chat say")
      && standing.includes(`${cli} defect report --from ${s.id}`) && /without waiting for \S+ to ask/.test(standing) && [first, second].every(c => c.args.includes('ListAgents') && c.args.includes('SendMessage')),
      `a live session's instructions lack the manager's address or the rule to report defects: ${first.prompt}\n${standing}`);
    expect(first.session === s.id && second.session === s.id, "a live session's turns don't know which session they are, so a message to the manager would pass for the owner's");
    expect(first.args[first.args.indexOf('--setting-sources') + 1] === 'project,local' && first.args.includes('--strict-mcp-config') && first.args.includes('Bash') && first.args.includes('Bash(git push:*)'), "a session in the app would load the user's own configuration, lack the terminal, or push without asking");
    expect(kinds(s.id) === 'owner,say,action,owner,say,action', `the history of a session in the app is wrong: ${kinds(s.id)}`);
    const { items, next } = sessions.sessionHistory(s.id);
    expect(items[0].first && items[1].text === 'First: Start here' && items[2].text.includes('git status') && sessions.sessionHistory(s.id, next).items.length === 0, "the session's history does not keep the first message, the text and the actions in order");

    sessions.sayToSession(s.id, 'Now push it');
    await idle(s.id);
    const ask = sessions.readSession(s.id).requests.find(r => r.kind === 'permission' && r.status === 'open');
    expect(ask?.rule === 'Bash(git push:*)' && sessions.sessionRequests().some(r => r.id === ask.id && r.session === s.id), 'a refused push did not become a request for the owner');
    const plain = ask.explain ?? {};
    expect(plain.summary === 'Send the commits of branch main to origin' && plain.risk === 'high' && plain.change.includes('main branch') && plain.undo && plain.command === 'git push origin main',
      `a push to the main branch is not explained in plain words (what, what changes, undo, high risk, the command): ${JSON.stringify(plain)}`);
    const noMachine = { sessions: [], supported: false };
    expect(sessions.sessionsState(liveConfig, noMachine).open.find(x => x.id === s.id)?.phase === 'permission', 'a session waiting for a permission is not shown as such');
    sessions.answerPermission(s.id, ask.id, true);
    await idle(s.id);
    const allowed = called().at(-1);
    expect(allowed.prompt.includes('allowed this') && !allowed.args.includes('Bash(git push:*)'), 'the permission given did not reach the agent, or the push is still refused');

    sessions.sayToSession(s.id, 'Please take long');
    for (let i = 0; i < 50 && !sessions.turnOf(s.id)?.last; i++) await new Promise(r => setTimeout(r, 100));
    expect(sessions.interruptSession(s.id), 'a turn going on could not be interrupted');
    await idle(s.id);
    sessions.sayToSession(s.id, 'Go on');
    await idle(s.id);
    expect(called().at(-1).prompt.includes('interrupted your previous turn') && sessions.readSession(s.id).status === 'open', 'after an interruption, the next message did not tell the agent');
    const line = sessions.sessionsLine(liveConfig, noMachine);
    expect(line.includes(`[${s.id}]`) && line.includes('session log') && line.includes('Last said'), `the manager's line about the sessions is incomplete: ${line}`);

    // A message sent mid-turn reaches the agent at its next safe point, in the same session: a wait it set up (a loop
    // checking for a sign-in) is shown with its reason and cut at once; an action that works is waited for.
    sessions.sayToSession(s.id, 'Sign in please. WAIT-LOOP');
    for (let i = 0; i < 50 && !sessions.turnOf(s.id)?.waiting; i++) await new Promise(r => setTimeout(r, 100));
    const waiting = sessions.turnOf(s.id)?.waiting;
    expect(waiting?.said?.includes('I wait up to 10 minutes') && waiting.action.includes('until test -f'), `a wait the agent set up is not shown with its reason: ${JSON.stringify(sessions.turnOf(s.id))}`);
    expect(sessions.sessionsLine(liveConfig, noMachine).includes('the agent is waiting since'), "the manager's line does not say the agent waits");
    const before = called().length;
    const pressed = Date.now();
    const reached = sessions.sayToSession(s.id, 'I signed in. OWNER-SIGNED');
    expect(reached.midTurn && reached.queued, `a message sent mid-turn was not on its way into the turn: ${JSON.stringify(reached)}`);
    for (let i = 0; i < 100 && called().length === before; i++) await new Promise(r => setTimeout(r, 50));
    const carriedOn = called()[before];
    expect(carriedOn && Date.now() - pressed < 4000, `the wait was not cut at once for the message (${Date.now() - pressed} ms)`);
    expect(carriedOn?.args[carriedOn.args.indexOf('--resume') + 1] === sid && carriedOn.prompt.includes('sent while you were working') && carriedOn.prompt.includes('OWNER-SIGNED'),
      `the message did not reach the agent in the same session: ${carriedOn?.prompt}`);
    await idle(s.id);
    const owners = sessions.sessionHistory(s.id).items.filter(e => e.kind === 'owner');
    expect(owners.at(-1)?.midTurn && owners.at(-1).text.includes('OWNER-SIGNED') && !sessions.readSession(s.id).midTurn, 'the history does not mark the message that reached the agent mid-turn');
    sessions.sayToSession(s.id, 'Run the tests. SLOW-ACTION');
    for (let i = 0; i < 50 && !sessions.turnOf(s.id)?.last; i++) await new Promise(r => setTimeout(r, 100));
    const slow = called().length;
    const sentSlow = Date.now();
    const onItsWay = sessions.sayToSession(s.id, 'And then stop. OWNER-STOP');
    expect(onItsWay.midTurn && !sessions.turnOf(s.id)?.waiting && sessions.turnOf(s.id)?.reaching, 'a message sent while an action works is not on its way, or the action passes for a wait');
    for (let i = 0; i < 200 && called().length === slow; i++) await new Promise(r => setTimeout(r, 50));
    const gap = Date.now() - sentSlow;
    expect(gap >= 1000 && gap < 8000 && called()[slow]?.prompt.includes('OWNER-STOP'), `the message did not wait for the action under way, or never came (${gap} ms)`);
    await idle(s.id);

    // An update pauses the turn at a safe point; it carries on by itself, in the same session (here at once: no update runs).
    sessions.sayToSession(s.id, 'Please take long again');
    for (let i = 0; i < 50 && !sessions.turnOf(s.id)?.last; i++) await new Promise(r => setTimeout(r, 100));
    expect(sessions.pauseSessionTurns().includes(s.id) && sessions.sessionTurnsGoingOn(), 'a turn going on was not asked to pause for an update');
    await idle(s.id);
    await idle(s.id);
    const carried = called().at(-1);
    expect(carried.prompt.includes('to install an update') && carried.args.includes('--resume') && !sessions.readSession(s.id).paused, `a turn paused for an update did not carry on by itself: ${carried.prompt.slice(0, 120)}`);

    // The manager writes only at the owner's request, and the agent and the history say so.
    sessions.sayToSession(s.id, 'Hello from the manager', { by: 'manager' });
    await idle(s.id);
    expect(called().at(-1).prompt.includes("written by Chiefmate's manager") && sessions.sessionHistory(s.id).items.some(e => e.kind === 'owner' && e.by === 'manager'), "a message written by the manager doesn't say so");
    let blocked = '';
    try {
      execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'session', 'say', s.id, 'hi'], { env: { ...process.env, CHIEFMATE_MANAGER: '1' }, stdio: 'pipe', windowsHide: true });
    } catch (error) {
      blocked = String(error.stderr);
    }
    expect(blocked.includes('--owner-asked'), 'the manager could write to a live session without the owner asking');

    // Claude Code already has the session that Chiefmate would start anew (a turn cut off by a restart): it is resumed.
    const record = path.join(data, 'sessions', `${s.id}.json`);
    writeFileSync(record, JSON.stringify({ ...JSON.parse(readFileSync(record, 'utf8')), turns: 0 }));
    sessions.sayToSession(s.id, 'Is it already there?');
    await idle(s.id);
    const [inUse, retried] = called().slice(-2);
    expect(inUse.args.includes('--session-id') && retried.args.includes('--resume') && retried.prompt.includes('already there') && sessions.readSession(s.id).lastTurn?.ok, '"Session ID ... is already in use" was not resumed');

    // The external tools released to the profile and to the project, and no other.
    const both = sessions.sessionMcp({ ...liveConfig, projects: { p: { mcp: ['other'] } } }, { profile: 'pair', project: 'p' });
    const windowArgs = sessions.sessionArgs({ tool: 'claude', profile: 'pair', cwd: liveDir }, liveConfig, null);
    const servers = Object.keys(JSON.parse(windowArgs[windowArgs.indexOf('--mcp-config') + 1]).mcpServers);
    expect(both.names.join() === 'other,pw' && both.tools.includes('mcp__pw') && servers.join() === 'pw', `a live session's external tools are wrong: ${both.names} / ${servers}`);

    await sessions.endSession(s.id);
    expect(sessions.readSession(s.id).status === 'ended', 'a session in the app did not end');
    sessions.sayToSession(s.id, 'Back again');
    await idle(s.id);
    expect(sessions.readSession(s.id).status === 'open' && called().at(-1).args.includes('--resume'), 'a message to an ended session did not resume it in the same conversation');
    expect((await sessions.openSession('pair', { config: liveConfig })).id === s.id, 'a profile opened a second session in the app while one was open');
    await sessions.endSession(s.id);

    const c = await sessions.openSession('cx', { config: liveConfig, prompt: 'Hi codex' });
    await idle(c.id);
    sessions.sayToSession(c.id, 'And then');
    await idle(c.id);
    const [cx1, cx2] = called().filter(x => x.tool === 'codex');
    expect(cx1.args.slice(0, 2).join() === 'exec,--json' && cx1.args.includes('-C') && cx2?.args.slice(0, 3).join() === 'exec,resume,--json' && cx2.args.includes('thread-1'), `Codex was not resumed in its thread: ${JSON.stringify(cx2?.args)}`);
    const said = sessions.sessionHistory(c.id).items;
    expect(said.some(e => e.kind === 'say' && e.text === 'Codex: Hi codex') && said.some(e => e.kind === 'action' && e.failed && e.text.includes('npm test')) && said.some(e => e.kind === 'action' && e.text.includes('a.txt')), "Codex's text and actions did not reach the history");
    expect(sessions.sessionView(c.id).session.turns === 2, "a Codex session's view is wrong");
    expect(cx1.session === c.id && cx1.prompt.includes(`chat say --from ${c.id}`), "a Codex session lacks the manager's address, or doesn't know which session it is");
    await sessions.endSession(c.id);

    // Environment notices use both real session queues with stand-in tools and a simulated launcher and stop.
    const { deliverDevNotices, devState, runDev, startDev, stopDev } = await import('../src/projects.mjs');
    const devProject = 'smoke-dev';
    const devClone = path.join(liveDir, 'dev-clone');
    mkdirSync(devClone);
    const projectConfig = { name: 'Sample dev', local_clone: devClone, dev_start: 'sample dev command' };
    const devConfig = { ...liveConfig, projects: { [devProject]: projectConfig } };
    for (const session of [s, c]) {
      const record = sessions.readSession(session.id);
      writeFileSync(path.join(data, 'sessions', `${session.id}.json`), JSON.stringify({ ...record, project: devProject, status: 'open' }));
    }
    const isolated = 'smoke-dev-other';
    writeFileSync(path.join(data, 'sessions', `${isolated}.json`), JSON.stringify({
      id: isolated, project: 'another-project', status: 'open', mode: 'app', tool: 'claude', cwd: liveDir,
    }));
    // The conversation with the project's agent in charge reads only: no turn of its own for the environment.
    const inCharge = 'smoke-dev-charge';
    writeFileSync(path.join(data, 'sessions', `${inCharge}.json`), JSON.stringify({
      id: inCharge, project: devProject, status: 'open', mode: 'app', tool: 'claude', cwd: null, charge: true, member: 'generalist',
    }));
    const devRecord = path.join(data, 'dev', `${devProject}.json`);
    const open = (_name, cwd, args) => {
      expect(cwd === devClone && args[0] === 'dev-run' && args[1] === devProject, 'the environment did not launch in its own clone');
      token = args[2];
      return 'terminal';
    };
    let token;
    const launch = () => startDev(devProject, { config: devConfig, open, readWindows: async () => [] });
    const machine = { dev: [] };
    const address = 'http://localhost:5173/';
    const devChild = () => Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
    const service = devChild();
    const closeDev = (child, code, signal = null) => {
      child.stdout.end();
      child.stderr.end();
      child.emit('close', code, signal);
    };
    const notices = id => sessions.sessionHistory(id).items.filter(m => m.by === 'system');
    await launch();
    const serving = runDev(devProject, token, { config: devConfig, spawnCommand: () => service, probe: async url => url.href === address });
    try {
      service.stderr.write('Container sample-db Started\n');
      service.stdout.write(`  Local: ${address}\n`);
      for (let i = 0; i < 40 && !devState(devProject, projectConfig, machine).url; i++) await delay(50);
      expect(devState(devProject, projectConfig, machine).url === address, 'an address reported by the command and listening was not exposed while running');
      sessions.sayToSession(s.id, 'Keep working while waiting for the environment test');
      const turn = sessions.turnOf(s.id);
      deliverDevNotices();
      const queuedNotice = sessions.readSession(s.id).queue.find(m => m.by === 'system');
      expect(turn && sessions.turnOf(s.id)?.since === turn.since && queuedNotice?.text.includes(address) && queuedNotice.text.includes('sample-db'),
        'the startup notice did not wait for the current turn with the service and address');
      deliverDevNotices();
      expect(sessions.readSession(s.id).queue.filter(m => m.by === 'system').length === 1, 'the startup notice was queued twice');
      await Promise.all([idle(s.id), idle(c.id)]);
      for (const session of [s, c]) {
        expect(notices(session.id).some(n => n.kind === 'note' && n.text.includes(address))
          && called().some(call => call.session === session.id && call.prompt.includes('[Chiefmate system notice, informational,') && call.prompt.includes(address)),
          `the environment notice did not reach ${session.tool} as a system message`);
      }
      const pids = [];
      const stopped = await stopDev(devProject, { config: devConfig, readWindows: async () => [{ pid: 42 }], stopTree: pid => pids.push(pid) });
      closeDev(service, null, 'SIGTERM');
      await serving;
      deliverDevNotices();
      await Promise.all([idle(s.id), idle(c.id)]);
      // The stop names no services: what the command started on its own (containers with "-d") may still be up.
      expect(stopped.stopped === 1 && pids.join() === '42' && !devState(devProject, projectConfig, machine).url
        && notices(c.id).length === 2 && !notices(c.id).at(-1).error && !notices(c.id).at(-1).text.includes('sample-db'),
      'stopping did not clear the system link and deliver the stop result');
    } finally {
      if (!service.stdout.writableEnded) closeDev(service, null, 'SIGINT');
      await serving;
    }
    await launch();
    const failed = devChild();
    const starting = runDev(devProject, token, { config: devConfig, spawnCommand: () => failed, keepFailedWindow: false });
    failed.stderr.write('Sample port is already in use\n');
    closeDev(failed, 7);
    await starting;
    deliverDevNotices();
    await Promise.all([idle(s.id), idle(c.id)]);
    expect(!devState(devProject, projectConfig, machine).url && notices(s.id).at(-1)?.error
      && notices(s.id).at(-1).text.includes('Sample port is already in use'), 'a failed startup did not reach the session with its short error');
    // Ctrl+C in the window: the command ends with an error code (Windows reports no signal), and that is a stop.
    await launch();
    const interrupted = devChild();
    const running = runDev(devProject, token, { config: devConfig, spawnCommand: () => interrupted, probe: async url => url.href === address, keepFailedWindow: false });
    try {
      interrupted.stdout.write(`  Local: ${address}\n`);
      for (let i = 0; i < 40 && !devState(devProject, projectConfig, machine).url; i++) await delay(50);
      process.emit('SIGINT');
      closeDev(interrupted, 3221225786);
      await running;
    } finally {
      if (!interrupted.stdout.writableEnded) closeDev(interrupted, null, 'SIGINT');
      await running;
    }
    deliverDevNotices();
    await Promise.all([idle(s.id), idle(c.id)]);
    const told = notices(s.id).slice(-2);
    expect(told.length === 2 && told[0].text.includes(address) && told.every(n => !n.error) && !told[1].text.includes('3221225786') && !existsSync(devRecord),
      'Ctrl+C in the window was told as a failure, or its stop was not told');
    // From another device: no window, the launcher in the background with its output in a log, the address read as in a window.
    let detached;
    const noWindow = () => expect(false, 'a window opened for the environment started from afar');
    const behind = await startDev(devProject, { config: devConfig, background: true, open: noWindow, readWindows: async () => [], detach: (cwd, args, log) => (detached = { cwd, args, log }, null) });
    expect(behind.background && behind.window === null && detached?.cwd === devClone && detached.args.join(' ') === `dev-run ${devProject} ${detached.args[2]} --background`
      && detached.log === path.join(data, 'projects', devProject, 'dev.log'), `the environment started from afar did not run in the background: ${JSON.stringify(detached)}`);
    const quiet = devChild();
    let hidden;
    const unseen = runDev(devProject, detached.args[2], { background: true, config: devConfig, spawnCommand: (command, options) => (hidden = options, quiet), probe: async url => url.href === address });
    try {
      quiet.stdout.write(`  Local: ${address}\n`);
      for (let i = 0; i < 40 && !devState(devProject, projectConfig, machine).url; i++) await delay(50);
      expect(devState(devProject, projectConfig, machine).url === address, 'the address of the environment run in the background was not exposed');
      // With no console of the launcher's, the command would get a visible one of its own.
      expect(hidden?.windowsHide === true && hidden.stdio[0] === 'ignore', `the command run in the background may open a window: ${JSON.stringify(hidden)}`);
    } finally {
      closeDev(quiet, 0);
      await unseen;
    }
    deliverDevNotices();
    await Promise.all([idle(s.id), idle(c.id)]);
    expect(!existsSync(devRecord), 'the environment run in the background left its record when it ended');
    // A record left by a window that closed, its process id since given to another process (here, this one).
    const reading = dev => ({ supported: true, measured: new Date().toISOString(), dev });
    const leftOver = () => writeFileSync(devRecord, JSON.stringify({ token: 'old', at: Date.now() - 120_000, name: 'Sample dev', status: 'running', pid: process.pid, url: address }));
    leftOver();
    expect(devState(devProject, projectConfig, reading([])).status === 'stopped'
      && devState(devProject, projectConfig, reading([{ project: devProject, pids: [process.pid], ram: 1 }])).url === address,
    'a record whose process id belongs to another process still showed the environment running');
    const toldBefore = notices(c.id).length;
    const reused = await stopDev(devProject, { config: devConfig, readWindows: async () => [], stopTree: () => expect(false, 'a process that is not the window was stopped') })
      .catch(error => ({ error: error.message }));
    if (process.platform === 'win32') {
      leftOver();
      const refused = await launch().then(() => null, error => error.message);
      expect(!refused, `a record whose process id belongs to another process blocked the start: ${refused}`);
      await stopDev(devProject, { config: devConfig, readWindows: async () => [], stopTree: () => {} });
    }
    deliverDevNotices();
    await Promise.all([idle(s.id), idle(c.id)]);
    expect(reused.stopped === 0 && !existsSync(devRecord) && notices(c.id).length > toldBefore && notices(c.id).slice(toldBefore).every(n => !n.error),
      `a record whose process id belongs to another process blocked the stop: ${reused.error ?? ''}`);
    expect(!notices(isolated).length && !sessions.readSession(isolated).queue?.length && !notices(inCharge).length
      && !sessions.readSession(inCharge).queue?.length && !readdirSync(devClone).length,
    'notices reached another project or the agent in charge, or wrote to the project clone');
    await Promise.all([s, c, { id: isolated }, { id: inCharge }].map(session => sessions.endSession(session.id)));

    // Read the actual stdin of a resumed turn after a manager answer and a subsequent run status change.
    const charge = await import('../src/charge.mjs');
    const { loadConfig } = await import('../src/config.mjs');
    const { saveRun } = await import('../src/store.mjs');
    const config = loadConfig();
    const project = Object.keys(config.projects).find(id => charge.inCharge(config, id));
    if (project) {
      const id = 'smoke-charge-live';
      writeFileSync(path.join(data, 'sessions', `${id}.json`), JSON.stringify({
        id, project, charge: true, status: 'open', mode: 'app', tool: 'claude', cwd: liveDir, toolSession: '11111111-1111-4111-8111-111111111111',
      }));
      // A "Work now" session on Codex of the same project: resumed with the message alone, it gets the news too.
      const cxId = 'smoke-work-codex';
      writeFileSync(path.join(data, 'sessions', `${cxId}.json`), JSON.stringify({
        id: cxId, project, status: 'open', mode: 'app', tool: 'codex', cwd: liveDir, toolSession: null, turns: 0, work: { copy: false, held: [], crew: [] },
      }));
      sessions.sayToSession(id, 'First charge turn');
      sessions.sayToSession(cxId, 'First work turn');
      await idle(id);
      await idle(cxId);
      const firstPrompt = called().findLast(x => x.tool !== 'codex')?.prompt;
      const request = charge.addRequest({ project, session: id, asked: 'Change the menu', plan: 'Fix the menu' }, config);
      const { run } = await charge.answerRequest(request.id, 'approve', { note: 'Please keep the layout.', title: 'Smoke menu', summary: 'Made up.' }, config);
      saveRun({ ...run, status: 'running' });
      sessions.sayToSession(id, 'Where is my request?');
      await idle(id);
      const resumed = called().at(-1);
      const news = 'What changed since your previous turn';
      expect(firstPrompt?.includes('Your requests to the manager') && !firstPrompt.includes(`- #${request.id},`) && !firstPrompt.includes(news)
        && resumed?.args.includes('--resume') && resumed.prompt.includes('Where is my request?') && resumed.prompt.includes(news) && resumed.prompt.includes(`- Request #${request.id},`)
        && resumed.prompt.includes('approved; the manager: Please keep the layout.') && resumed.prompt.includes(`(#log/${run.id}) (running)`),
      `the resumed charge turn did not receive the latest request, the manager note and the linked run state in its input: ${resumed?.prompt}`);
      expect(sessions.sessionHistory(id).items.some(e => e.kind === 'request' && e.request === request.id && e.status === 'approved' && e.run === run.id),
        'the original conversation did not receive the approval and its run link');
      // Nothing new: the turn carries the message alone, without repeating the requests.
      sessions.sayToSession(id, 'Thanks');
      await idle(id);
      const quiet = called().at(-1).prompt;
      expect(!quiet.includes(news) && !quiet.includes('Your requests to the manager') && quiet.includes('Thanks'), `a resumed charge turn repeats what did not change: ${quiet}`);
      // A notice from elsewhere in Chiefmate comes with the next turn, once.
      sessions.noteSession(id, 'Smoke notice: the crew started.');
      sessions.sayToSession(id, 'Any news?');
      await idle(id);
      const noticed = called().at(-1).prompt;
      expect(noticed.includes(news) && noticed.includes('Smoke notice: the crew started.') && !noticed.includes(`- Request #${request.id},`), `a resumed charge turn did not get the notice alone: ${noticed}`);
      sessions.sayToSession(cxId, 'Where do we stand?');
      await idle(cxId);
      const cxResumed = called().filter(x => x.tool === 'codex').at(-1);
      expect(cxResumed?.args.slice(0, 2).join() === 'exec,resume' && cxResumed.prompt.includes(news) && cxResumed.prompt.includes(`- Request #${request.id},`)
        && cxResumed.prompt.includes('Please keep the layout.') && cxResumed.prompt.includes('Where do we stand?'),
      `the resumed Codex turn of a project's session did not receive what changed: ${cxResumed?.prompt}`);
      saveRun({ ...run, status: 'done', ended: new Date().toISOString() });
      await sessions.endSession(id);
      writeFileSync(path.join(data, 'sessions', `${cxId}.json`), JSON.stringify({ ...sessions.readSession(cxId), work: undefined, status: 'ended' }));
    }
  } finally {
    process.env.CHIEFMATE_CLAUDE = path.join(data, 'no-claude.exe');
    delete process.env.CHIEFMATE_CODEX;
    rmSync(liveDir, { recursive: true, force: true, maxRetries: 5 });
  }
} catch (error) {
  failures.push(`live session checks: ${error.message}`);
}

// The owner's free terminal (src/terminal.mjs), in this process, with no window and no real Claude Code: a window gone is
// recorded as ended once a reading taken over a minute after it opened lacks its process, never while its process runs
// nor in Chiefmate's first minute; its conversation comes from the file Claude Code saved, its summary is written once,
// kept in its record and in the project's work notes, and "session log" shows both; letting the crew go on ends its wait.
{
  const smokeFlag = process.env.CHIEFMATE_SMOKE;
  process.env.CHIEFMATE_SMOKE = '1'; // the manager is never told here
  const home = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-home-'));
  const ids = ['smoke-terminal', 'smoke-terminal-alive', 'smoke-terminal-new'];
  let sessionsDir = null;
  try {
    const sessions = await import(pathToFileURL(path.join(root, 'src', 'sessions.mjs')).href);
    const terminal = await import(pathToFileURL(path.join(root, 'src', 'terminal.mjs')).href);
    const { readWorkNotes } = await import(pathToFileURL(path.join(root, 'src', 'worknow.mjs')).href);
    const { sessionAccount } = await import(pathToFileURL(path.join(root, 'src', 'accounts.mjs')).href);
    const { loadConfig } = await import(pathToFileURL(path.join(root, 'src', 'config.mjs')).href);
    // The records where the modules keep them (their data folder, fixed at their first import).
    const { DATA } = await import(pathToFileURL(path.join(root, 'src', 'util.mjs')).href);
    sessionsDir = path.join(DATA, 'sessions');
    mkdirSync(sessionsDir, { recursive: true });
    const projects = loadConfig().projects ?? {};
    const project = Object.keys(projects)[0] ?? null;
    const ago = minutes => new Date(Date.now() - minutes * 60_000).toISOString();
    const record = (id, fields = {}) => writeFileSync(path.join(sessionsDir, `${id}.json`), JSON.stringify({
      id, profile: 'chiefmate-terminal', name: 'Free terminal', tool: 'claude', project, cwd: home, mode: 'window', status: 'open',
      created: ago(10), started: ago(10), toolSession: `${id}-conversation`, terminal: { held: [], titles: {} }, ...fields,
    }));
    record('smoke-terminal');
    record('smoke-terminal-alive');
    record('smoke-terminal-new', { project: null, created: ago(0.5), started: ago(0.5) });
    // What Claude Code saved of the first one: the opening, a request, an edit, a commit and the agent's last words.
    const saved = path.join(home, '.claude', 'projects', 'C--smoke-clone');
    mkdirSync(saved, { recursive: true });
    writeFileSync(path.join(saved, 'smoke-terminal-conversation.jsonl'), [
      { type: 'user', timestamp: ago(9), message: { role: 'user', content: '# Free terminal\nTHE-OPENING' } },
      { type: 'user', timestamp: ago(8), message: { role: 'user', content: 'Fix the footer and commit it.' } },
      { type: 'assistant', timestamp: ago(7), message: { content: [{ type: 'tool_use', id: 'e1', name: 'Edit', input: { file_path: path.join(home, 'footer.html') } }, { type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'git commit -am "Fix the footer"' } }] } },
      { type: 'user', timestamp: ago(7), message: { content: [{ type: 'tool_result', tool_use_id: 'c1', content: '[main abc1234] Fix the footer' }] } },
      { type: 'assistant', timestamp: ago(6), message: { content: [{ type: 'text', text: 'The footer is fixed and committed.' }] } },
    ].map(e => JSON.stringify(e)).join('\n'));
    // On Claude Code's own configuration (~/.claude), a session's conversation is under the user folder given here.
    const ownFolder = !sessionAccount(undefined, sessions.readSession('smoke-terminal'))?.configDir;
    const asked = [];
    const config = { owner: 'Owner', language: 'en', projects };
    const close = id => terminal.closeTerminal(id, { home, config, ask: async prompt => (asked.push(prompt), 'Done: fixed the footer (abc1234).\nDecided: none\nOpen: the header.') });
    // The runner of one window still at work; Windows Terminal's own process, started with the words of the closed one,
    // outlives its window (it serves other windows) and keeps nothing open.
    const reading = { at: Date.now(), list: [
      { pid: 1, name: path.basename(process.execPath), cmd: 'node C:/chiefmate/src/cli.mjs session-run smoke-terminal-alive' },
      { pid: 2, name: 'WindowsTerminal.exe', cmd: 'WindowsTerminal.exe -w new new-tab --title "Chiefmate: Free terminal" -d C:\\x node C:/chiefmate/src/cli.mjs session-run smoke-terminal' },
    ] };
    const check = uptime => terminal.checkTerminals({ read: async () => reading, close, uptime, platform: 'win32' });
    expect((await check(30)).length === 0 && sessions.readSession('smoke-terminal').status === 'open', "a free terminal was taken for closed in Chiefmate's first minute");
    const closed = await check(120);
    const ended = sessions.readSession('smoke-terminal');
    expect(closed.join() === 'smoke-terminal' && ended.status === 'ended' && !!ended.terminal.summarized, `the free terminal whose window closed was not recorded as ended: ${JSON.stringify({ closed, ended })}`);
    expect(sessions.readSession('smoke-terminal-alive').status === 'open' && sessions.readSession('smoke-terminal-new').status === 'open', 'a free terminal still open (its process running, or opened under a minute ago) was taken for closed');
    expect((await check(120)).length === 0 && asked.length <= 1, 'a free terminal was summarized twice');
    if (ownFolder) {
      expect(ended.terminal.summary?.done === 'fixed the footer (abc1234).' && ended.terminal.summary.open === 'the header.' && ended.terminal.summary.commits?.[0]?.sha === 'abc1234',
        `the free terminal's summary was not kept in its record: ${JSON.stringify(ended.terminal)}`);
      expect(asked.length === 1 && asked[0].includes('abc1234 "Fix the footer" (main)') && asked[0].includes('footer.html') && asked[0].includes('Owner: Fix the footer and commit it.') && !asked[0].includes('THE-OPENING'),
        `the summary was not asked with the conversation, its commits and its files: ${asked[0]}`);
      if (project) expect(readWorkNotes(project, 1)[0]?.kind === 'terminal' && readWorkNotes(project, 1)[0].done === 'fixed the footer (abc1234).', "the free terminal's summary was not kept for the project's next conversation");
      // "session log": the conversation Claude Code saved, with its summary.
      const log = execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'session', 'log', 'smoke-terminal'], {
        env: { ...process.env, CHIEFMATE_DATA: DATA, USERPROFILE: home, HOME: home }, encoding: 'utf8', windowsHide: true,
      });
      expect(log.includes('Fix the footer and commit it.') && log.includes('The footer is fixed and committed.') && log.includes('Summary for the manager') && log.includes('the header.'),
        `"session log" does not show the free terminal's conversation and its summary: ${log}`);
    }
    // While it is open, the crew's runs of its project wait; letting the crew go on ends that wait, the window still open.
    if (project) {
      expect(terminal.terminalHold(project), "the crew's runs did not wait for the free terminal of their project");
      // Nor is that work counted as able to start: no window reset spent on it, no room planned for it.
      const { queuedWork } = await import(pathToFileURL(path.join(root, 'src', 'windowreset.mjs')).href);
      const { projectsWithWork } = await import(pathToFileURL(path.join(root, 'src', 'spending.mjs')).href);
      const { projectAccount } = await import(pathToFileURL(path.join(root, 'src', 'accounts.mjs')).href);
      const waiting = [{ id: 'smoke-terminal-run', project, status: 'queued' }];
      const free = { mode: 'free', only: [], paused: [] };
      const counted = () => [queuedWork(config, projectAccount(config, project), waiting, { steer: free, doing: null }).length, projectsWithWork(config, waiting, [], free, null)].join();
      expect(counted() === '0,0', `work waiting for the free terminal was counted as able to start: ${counted()}`);
      await terminal.releaseTerminal('smoke-terminal-alive');
      expect(sessions.readSession('smoke-terminal-alive').terminal.released && !terminal.terminalHold(project), 'letting the crew go on did not end its wait for the free terminal');
      expect(counted() === '1,1', `work the owner let go on was not counted as able to start: ${counted()}`);
    }
  } catch (error) {
    failures.push(`the free terminal: ${error.message}`);
  } finally {
    if (sessionsDir) for (const id of ids) rmSync(path.join(sessionsDir, `${id}.json`), { force: true });
    rmSync(home, { recursive: true, force: true });
    if (smokeFlag === undefined) delete process.env.CHIEFMATE_SMOKE;
    else process.env.CHIEFMATE_SMOKE = smokeFlag;
  }
}

// The remote access's settings: off by default, and off when incomplete (no tailnet name, no login, the app's own port).
try {
  const { remoteSettings } = await import(pathToFileURL(path.join(root, 'src', 'server.mjs')).href);
  const quiet = console.error;
  console.error = () => {};
  try {
    expect(remoteSettings(undefined, 4747) === null && remoteSettings({ enabled: false, host: 'pc.t.ts.net', logins: ['a@b.c'] }, 4747) === null, 'the remote access is on by default');
    expect([{ host: 'localhost', logins: ['a@b.c'] }, { host: 'pc.t.ts.net', logins: [] }, { host: 'pc.t.ts.net', logins: ['a@b.c'], port: 4747 }]
      .every(x => remoteSettings({ enabled: true, ...x }, 4747) === null), 'incomplete remote access settings were accepted');
    const on = remoteSettings({ enabled: true, host: 'https://PC.t.ts.net/', logins: 'A@b.c' }, 4747);
    expect(on?.host === 'pc.t.ts.net' && on.logins[0] === 'a@b.c' && on.port === 4748, `the remote access settings were read wrong: ${JSON.stringify(on)}`);
  } finally {
    console.error = quiet;
  }
} catch (error) {
  failures.push(`remote access checks: ${error.message}`);
}

// Merging with the owner's authorization (src/merge.mjs), in this process: a branch delivered locally goes into a
// made-up clone's base branch (a git repository in the temporary folder; nothing goes to GitHub), only once, and the
// command refuses to run inside a step.
try {
  const { mergeRun, previewMerge, refreshCopies } = await import(pathToFileURL(path.join(root, 'src', 'merge.mjs')).href);
  const { readRun } = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
  const clone = path.join(data, 'merge-clone');
  mkdirSync(clone);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', ...args], { cwd: clone, encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  writeFileSync(path.join(clone, 'a.txt'), 'a\n');
  git('add', '.');
  git('commit', '-q', '-m', 'start');
  git('checkout', '-q', '-b', 'chiefmate/smoke');
  writeFileSync(path.join(clone, 'b.txt'), 'b\n');
  git('add', '.');
  git('commit', '-q', '-m', 'the run');
  git('checkout', '-q', 'main');
  writeFileSync(path.join(data, 'runs', 'smoke-merge.json'), JSON.stringify({
    id: 'smoke-merge', kind: 'task', project: 'local-sample', title: 'Local merge', status: 'done', level: 1, created: new Date().toISOString(),
    branch: 'chiefmate/smoke', delivered: clone, steps: [],
  }));
  const config = { projects: { 'local-sample': { local_clone: clone, main_branch: 'main', deliver: 'local' } } };
  const preview = await previewMerge('smoke-merge', config);
  expect(preview.kind === 'local' && preview.base === 'main' && preview.branch === 'chiefmate/smoke', `the merge preview is wrong: ${JSON.stringify(preview)}`);
  expect(!existsSync(path.join(clone, 'b.txt')), 'the merge preview changed the clone');
  await mergeRun('smoke-merge', { by: 'manager' }, config);
  expect(existsSync(path.join(clone, 'b.txt')) && git('branch', '--show-current').trim() === 'main', "the run's branch was not merged into the clone's base branch");
  expect(readRun('smoke-merge').merged?.by === 'manager', 'the merge was not recorded in the run');
  expect(await mergeRun('smoke-merge', {}, config).then(() => false, e => /already/.test(e.message)), 'a run was merged twice');

  // Actual Git checks behind Decisions, including the gap between the last refresh and an Approve click.
  const { attentionArchive, attentionItems, checkPullRequests, pullRequestTargets } = await import(pathToFileURL(path.join(root, 'src', 'attention.mjs')).href);
  const { decide, decisionCards } = await import(pathToFileURL(path.join(root, 'src', 'decisions.mjs')).href);
  const { addItem, planItem } = await import(pathToFileURL(path.join(root, 'src', 'planning.mjs')).href);
  const { saveRun } = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
  const project = 'local-sample';
  const localConfig = { projects: { [project]: { ...config.projects[project], main_branch: 'current' } } };
  const item = addItem({ project, title: 'Deleted local delivery' });
  const deliveredCommit = git('rev-parse', 'chiefmate/smoke').trim();
  git('checkout', '-q', '-b', 'other');
  writeFileSync(path.join(clone, 'other.txt'), 'other branch only\n');
  git('add', 'other.txt');
  git('commit', '-q', '-m', 'other branch');
  const other = git('rev-parse', 'HEAD').trim();
  git('branch', 'wip/pending', other);
  git('branch', 'wip/deleted', other);
  git('branch', 'wip/merged-then-deleted', deliveredCommit);
  git('branch', '-D', 'wip/deleted', 'wip/merged-then-deleted');
  git('update-ref', 'refs/remotes/origin/wip/deleted', other);
  writeFileSync(path.join(clone, 'a.txt'), 'owner edit\n');
  const localRun = (name, fields = {}) => saveRun({
    id: `smoke-${name}`, title: name, project, status: 'done', created: new Date().toISOString(), ended: new Date().toISOString(),
    branch: `wip/${name}`, base: 'main', delivered: clone, ...fields,
  });
  const integrated = localRun('integrated', { branch: 'chiefmate/smoke' });
  const removed = localRun('deleted', { plan: item.id });
  const integratedAndRemoved = localRun('merged-then-deleted', { deliveredCommit });
  const pending = localRun('pending');
  const wrongClone = localRun('other-clone', { delivered: path.join(clone, 'elsewhere') });
  const view = () => ({ config: localConfig, runs: [integrated, removed, integratedAndRemoved, pending, wrongClone].map(r => readRun(r.id)), items: [planItem(item.id)] });
  const cards = () => {
    const state = view();
    return decisionCards({ ...state, attention: attentionItems(state), questions: [], pushes: [] });
  };
  const before = cards();
  expect(before.length === 5, 'local cards disappeared before Git was checked');
  const state = view();
  await checkPullRequests(pullRequestTargets(attentionItems(state), state.runs, state.items), localConfig);
  const after = cards();
  expect(after.length === 2 && after.some(c => c.run === pending.id) && after.some(c => c.run === wrongClone.id), 'the Git check settled the wrong local cards');
  expect(readRun(integrated.id).merged?.by === 'outside' && readRun(integratedAndRemoved.id).merged?.by === 'outside', 'the Git check missed a local merge');
  expect(readRun(removed.id).discarded?.by === 'outside' && planItem(item.id).status === 'todo', 'the deleted branch did not return its board item for a decision');
  const removedCard = before.find(c => c.run === removed.id);
  expect(attentionArchive().find(n => n.id === removedCard.id)?.reason === 'deleted', 'the deleted branch was not archived');
  expect((await decide({ card: removedCard.id, action: 'approve' }, after)).done === 'branch_deleted', 'approving a recently archived local card failed');
  expect((await decide({ card: `pr:${integrated.id}`, action: 'approve' }, after)).done === 'already_merged', 'approving an already integrated card failed');

  const redo = localRun('pending-redo', { branch: pending.branch, plan: item.id });
  const redoView = { config: localConfig, runs: [redo], items: [planItem(item.id)] };
  expect(decisionCards({ ...redoView, attention: attentionItems(redoView), questions: [], pushes: [] }).some(c => c.run === redo.id), 'a new local delivery inherited the previous card archive');

  // A new project with no remote: its own folder is its repository and your clone. Its wip/ deliveries are cards with
  // Approve and their level, like a pull request's; level 1 only folds the card apart in the app.
  const fresh = { projects: { 'new-local': { name: 'New local', repository: clone, local_clone: clone, main_branch: 'main', deliver: 'local' } } };
  const freshRuns = [1, 2].map(level => localRun(`new-local-${level}`, { project: 'new-local', branch: 'wip/pending', level }));
  const freshView = { config: fresh, runs: freshRuns, items: [] };
  const freshCards = decisionCards({ ...freshView, attention: attentionItems(freshView), questions: [], pushes: [] });
  expect(freshRuns.every(r => freshCards.some(c => c.run === r.id && c.kind === 'merge' && c.approve && c.approval === r.level && !c.url && /wip\/pending/.test(c.label))),
    `a local delivery of a new project has no card to approve: ${JSON.stringify(freshCards.map(c => [c.run, c.approve, c.approval, c.label]))}`);

  const approveIntegrated = localRun('approve-integrated', { branch: integrated.branch });
  const approveRemoved = localRun('approve-deleted');
  expect((await mergeRun(approveIntegrated.id, {}, localConfig)).merged?.by === 'outside', 'approval tried to merge an already integrated branch');
  expect((await mergeRun(approveRemoved.id, {}, localConfig)).discarded?.by === 'outside', 'approval failed on a deleted local branch');
  expect(git('rev-parse', 'HEAD').trim() === other && readFileSync(path.join(clone, 'a.txt'), 'utf8') === 'owner edit\n', 'settling local deliveries changed the clone');

  let refused = false;
  try {
    execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'merge', 'smoke-merge', '--yes'], { env: { ...process.env, CHIEFMATE_RUN: 'x', CHIEFMATE_MANAGER: '' }, stdio: 'pipe', windowsHide: true });
  } catch (error) {
    refused = /never merges/.test(String(error.stderr));
  }
  expect(refused, 'the merge command ran inside a step');
  // After a pull request's merge: the project's library is updated (a made-up update here) and the owner's clone moves
  // forward by a fast forward only; with a change of the owner's in the way, it is left alone and the owner is told.
  const origin = path.join(data, 'refresh-origin.git');
  const ownerClone = path.join(data, 'refresh-clone');
  const pusher = path.join(data, 'refresh-pusher');
  const ws = path.join(data, 'refresh-ws');
  mkdirSync(path.join(ws, '.library', 'refresh-lib', '.git'), { recursive: true });
  git('init', '-q', '--bare', '-b', 'main', origin);
  git('clone', '-q', origin, pusher);
  const inPusher = (...args) => execFileSync('git', ['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', ...args], { cwd: pusher, encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
  inPusher('checkout', '-q', '-b', 'main');
  writeFileSync(path.join(pusher, 'a.txt'), 'a\n');
  inPusher('add', '.');
  inPusher('commit', '-q', '-m', 'start');
  inPusher('push', '-q', 'origin', 'main');
  git('clone', '-q', origin, ownerClone);
  const refreshConfig = { projects: { refresh: { repository: origin, local_clone: ownerClone, main_branch: 'main' } }, library: { 'refresh-lib': { name: 'Refresh library', repository: `${origin}/` } } };
  const pushMerged = file => {
    writeFileSync(path.join(pusher, file), 'merged\n');
    inPusher('add', '.');
    inPusher('commit', '-q', '-m', `merged ${file}`);
    inPusher('push', '-q', 'origin', 'main');
  };
  const updated = [];
  const fakeLibrary = async id => updated.push(id);
  pushMerged('merged.txt');
  const done = await refreshCopies({ id: 'r1', project: 'refresh', base: 'main' }, { kind: 'pr' }, refreshConfig, { library: fakeLibrary, workspaces: ws });
  expect(updated.join() === 'refresh-lib' && done.done.length === 2 && !done.skipped.length && existsSync(path.join(ownerClone, 'merged.txt')),
    `the library or the owner's clone was not brought up to date after a merge: ${JSON.stringify(done)}`);
  pushMerged('second.txt');
  writeFileSync(path.join(ownerClone, 'a.txt'), 'a change of the owner\n');
  const held = await refreshCopies({ id: 'r2', project: 'refresh', base: 'main' }, { kind: 'pr' }, refreshConfig, { library: fakeLibrary, workspaces: ws });
  expect(held.skipped.length === 1 && held.skipped[0].includes(ownerClone) && !existsSync(path.join(ownerClone, 'second.txt'))
    && readFileSync(path.join(ownerClone, 'a.txt'), 'utf8') === 'a change of the owner\n', `the owner's clone was touched with a change of theirs in it: ${JSON.stringify(held)}`);
  // Closing a replaced pull request (closeReplaced): only when a newer run's pull request replaces it, shown first.
  const { previewClose } = await import(pathToFileURL(path.join(root, 'src', 'merge.mjs')).href);
  const pr = (id, extra) => writeFileSync(path.join(data, 'runs', `${id}.json`), JSON.stringify({ id, kind: 'task', project: 'p', title: id, status: 'done', created: new Date().toISOString(), steps: [], ...extra }));
  pr('pr-old', { pullRequest: 'https://github.com/o/r/pull/51', branch: 'chiefmate/old', plan: 3 });
  pr('pr-same-item', { pullRequest: 'https://github.com/o/r/pull/53', plan: 3 });
  pr('pr-names-it', { pullRequest: 'https://github.com/o/r/pull/54', instruction: 'Bring the branch chiefmate/old into this one and solve the conflicts.' });
  pr('pr-unrelated', { pullRequest: 'https://github.com/o/r/pull/55', instruction: 'Something else.' });
  pr('pr-other-project', { project: 'q', pullRequest: 'https://github.com/o/q/pull/9', plan: 3 });
  pr('pr-discarded', { pullRequest: 'https://github.com/o/r/pull/56', plan: 3, discarded: { by: 'owner' } });
  const shown = previewClose('pr-old', 'pr-same-item');
  expect(shown.url.endsWith('/51') && shown.newUrl.endsWith('/53') && /board item/.test(shown.why), `the close preview is wrong: ${JSON.stringify(shown)}`);
  expect(/chiefmate\/old/.test(previewClose('pr-old', 'pr-names-it').why), 'a newer run naming the old branch was not taken as its replacement');
  for (const other of ['pr-unrelated', 'pr-other-project', 'pr-discarded', 'pr-old']) {
    expect((() => { try { previewClose('pr-old', other); return false; } catch { return true; } })(), `a pull request would be closed as replaced by ${other}`);
  }
  let closeRefused = false;
  try {
    execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'close-pr', 'pr-old', '--replaced-by', 'pr-same-item', '--yes'], { env: { ...process.env, CHIEFMATE_RUN: 'x', CHIEFMATE_MANAGER: '' }, stdio: 'pipe', windowsHide: true });
  } catch (error) {
    closeRefused = /never closes/.test(String(error.stderr));
  }
  expect(closeRefused, 'the close-pr command ran inside a step');
  // Closing a pull request with nothing to replace it (closeUnreplaced): only on the owner's say, the branch kept.
  {
    const { askClose, closeTarget, closeUnreplaced, decide, editQuestion } = await import(pathToFileURL(path.join(root, 'src', 'decisions.mjs')).href);
    const closeConfig = { projects: { p: { repository: 'https://github.com/o/r' }, q: { repository: 'https://github.com/o/q', deliver: 'local' } } };
    const ghPrs = {
      'https://github.com/o/r/pull/61': { state: 'OPEN', title: 'Turned-down design', author: { login: 'me' }, headRefName: 'chiefmate/turned-down' },
      'https://github.com/o/r/pull/62': { state: 'OPEN', title: 'A session draft', author: { login: 'me' }, headRefName: 'try-cards' },
      'https://github.com/o/r/pull/63': { state: 'OPEN', title: "Someone else's", author: { login: 'other' }, headRefName: 'x' },
      'https://github.com/o/q/pull/7': { state: 'OPEN', title: 'Recipe search', author: { login: 'me' }, headRefName: 'wip/search' },
    };
    const ghCalls = [];
    const fakeGh = async (...args) => {
      ghCalls.push(args);
      if (args[0] === 'api') return { code: 0, output: 'me\n' };
      const pr = ghPrs[args[2]];
      if (!pr) return { code: 1, output: 'no pull requests found' };
      if (args[1] === 'close') pr.state = 'CLOSED';
      return { code: 0, output: args[1] === 'view' ? JSON.stringify(pr) : '' };
    };
    const refusedWith = async (fn, pattern) => fn().then(() => false, error => pattern.test(error.message));
    pr('close-me', { pullRequest: 'https://github.com/o/r/pull/61', branch: 'chiefmate/turned-down' });
    const seen = await closeTarget({ run: 'close-me', reason: 'I am not going ahead with this design.' }, closeConfig, { gh: fakeGh });
    expect(seen.kind === 'run' && seen.run === 'close-me' && seen.number === 61 && !seen.already && !ghCalls.some(c => c[1] === 'close'), `the close preview is wrong: ${JSON.stringify(seen)}`);
    expect(await refusedWith(() => closeTarget({ run: 'close-me' }, closeConfig, { gh: fakeGh }), /--reason/), 'a pull request would be closed with no reason for its comment');
    const said = [{ who: 'you', text: 'Pode fechar o PR 61, não vou seguir esse desenho.', at: new Date().toISOString() }];
    const asManager = extra => ({ by: 'manager', gh: fakeGh, config: closeConfig, conversation: said, ...extra });
    const body = { run: 'close-me', reason: 'I am not going ahead with this design.' };
    expect(await refusedWith(() => closeUnreplaced(body, asManager()), /--owner-said/), "the manager closed a pull request without the owner's words");
    expect(await refusedWith(() => closeUnreplaced({ ...body, ownerSaid: 'close everything' }, asManager()), /not in the owner's messages/), "the manager closed a pull request on words the owner didn't write");
    expect(!ghCalls.some(c => c[1] === 'close'), 'a refused close reached GitHub');
    const closed = await closeUnreplaced({ ...body, ownerSaid: 'fechar o PR 61' }, asManager());
    const closedRun = JSON.parse(readFileSync(path.join(data, 'runs', 'close-me.json'), 'utf8'));
    const closeCall = ghCalls.find(c => c[1] === 'close');
    expect(closed.url.endsWith('/61') && closeCall?.[3] === '--comment' && closeCall[4] === body.reason && closedRun.discarded?.by === 'manager'
      && closedRun.discarded.ownerSaid === 'fechar o PR 61' && closedRun.discarded.reason === body.reason, `the pull request was not closed as asked: ${JSON.stringify({ closeCall, discarded: closedRun.discarded })}`);
    expect(await refusedWith(() => closeUnreplaced({ ...body, ownerSaid: 'fechar o PR 61' }, asManager()), /already closed/), 'a pull request was closed twice');
    // A run still going on keeps its pull request.
    pr('close-running', { pullRequest: 'https://github.com/o/r/pull/64', status: 'running' });
    expect(await refusedWith(() => closeTarget({ run: 'close-running', reason: 'Not needed.' }, closeConfig, { gh: fakeGh }), /not over yet/), "a running run's pull request would be closed");
    rmSync(path.join(data, 'runs', 'close-running.json'));
    // One that is no run's: by its address, only the account's own, of a project's repository.
    expect((await closeTarget({ pr: 'o/r#62', reason: 'Not needed.' }, closeConfig, { gh: fakeGh })).kind === 'pr', 'a pull request that is no run\'s was not found by its address');
    expect(await refusedWith(() => closeTarget({ pr: 'o/r#63', reason: 'Not needed.' }, closeConfig, { gh: fakeGh }), /opened by other/), "someone else's pull request would be closed");
    ghPrs['https://github.com/up/stream/pull/9'] = { state: 'OPEN', title: 'Fix typo', author: { login: 'me' }, isCrossRepository: true, headRefName: 'fix-typo' };
    const upstream = await closeTarget({ pr: 'up/stream#9', reason: 'Not needed.' }, closeConfig, { gh: fakeGh });
    expect(upstream.kind === 'pr' && upstream.project === null && upstream.projectName === 'up/stream', `the owner's own pull request from a fork was not found: ${JSON.stringify(upstream)}`);
    expect(await refusedWith(() => closeTarget({ pr: 'up/stream#9', reason: 'Closed with Chiefmate.' }, closeConfig, { gh: fakeGh }), /no trace/), 'a comment naming Chiefmate would go to a repository of no project');
    // There the comment goes out in the owner's name, on their words as anywhere else.
    const upstreamYes = [{ who: 'you', text: 'Pode fechar o PR 9 do stream.', at: new Date().toISOString() }];
    const upstreamClosed = await closeUnreplaced({ pr: 'up/stream#9', reason: 'Not needed.', ownerSaid: 'fechar o PR 9' }, asManager({ conversation: upstreamYes }));
    expect(upstreamClosed.number === 9 && ghPrs['https://github.com/up/stream/pull/9'].state === 'CLOSED', `the owner's words did not close their pull request in someone else's repository: ${JSON.stringify(upstreamClosed)}`);
    expect(await refusedWith(() => closeTarget({ pr: 'o/q#7', reason: 'Closed through Chiefmate.' }, closeConfig, { gh: fakeGh }), /no trace/), 'a comment naming Chiefmate would go to a project with no trace');
    // The card path: a question whose first option closes it, never for a run's.
    pr('close-card-run', { pullRequest: 'https://github.com/o/r/pull/62', branch: 'try-cards' });
    expect(await refusedWith(() => askClose({ run: 'close-card-run', reason: 'Not needed.' }, closeConfig, { gh: fakeGh }), /delivery card/), "a second card was put up for a run's pull request");
    rmSync(path.join(data, 'runs', 'close-card-run.json'));
    const q = await askClose({ pr: 'o/r#62', reason: 'Not needed any more.' }, closeConfig, { gh: fakeGh });
    expect(q.close?.pr === 'https://github.com/o/r/pull/62' && q.options[0] === q.close.yes && q.recommend === q.close.yes, `the close card is wrong: ${JSON.stringify(q)}`);
    expect(ghPrs['https://github.com/o/r/pull/62'].state === 'OPEN', 'asking on a card closed the pull request');
    // Its context shows the comment GitHub gets: it stays as the owner was asked.
    expect(await refusedWith(async () => editQuestion(q.id, { context: 'Comment it gets on GitHub: Superseded, closing.' }, closeConfig), /comment in its context/), 'the comment of a close card changed after the owner was asked');
    const answered = await decide({ card: `question:${q.id}`, action: 'answer', option: q.close.yes }, [{ id: `question:${q.id}`, kind: 'question', question: q.id, label: 'PR #62', title: q.question }], { gh: fakeGh, config: closeConfig });
    expect(answered.closed === 'https://github.com/o/r/pull/62' && ghPrs['https://github.com/o/r/pull/62'].state === 'CLOSED', `the owner's click on the close card did not close it: ${JSON.stringify(answered)}`);
  }
  // Nor a pull request merged inside a step or by a live session.
  for (const who of [{ CHIEFMATE_RUN: 'x' }, { CHIEFMATE_RUN: '', CHIEFMATE_SESSION: 'x' }]) {
    let refused = false;
    try {
      execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'merge', '--pr', 'a/b#1', '--yes'], { env: { ...process.env, CHIEFMATE_MANAGER: '', ...who }, stdio: 'pipe', windowsHide: true });
    } catch (error) {
      refused = /never merges/.test(String(error.stderr));
    }
    expect(refused, `a pull request was merged with ${JSON.stringify(who)}`);
  }
} catch (error) {
  failures.push(`merge checks: ${error.message}`);
}

// No trace of Chiefmate (src/workspace.mjs), with made-up repositories in the temporary folder: a neutral branch name
// that never overwrites one of the clone's or of the working copy's, the traces found in the run's work, and the clone's branch moved forward
// without switching branches.
try {
  const ws = await import(pathToFileURL(path.join(root, 'src', 'workspace.mjs')).href);
  const owner = path.join(data, 'nt-clone');
  const copy = path.join(data, 'nt-copy');
  const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', ...args], { cwd: dir, encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
  mkdirSync(owner);
  git(owner, 'init', '-q', '-b', 'feature/x');
  writeFileSync(path.join(owner, 'a.txt'), 'a\n');
  git(owner, 'add', '.');
  git(owner, 'commit', '-q', '-m', 'start');
  git(owner, 'branch', 'wip/fix-the-report');
  git(data, 'clone', '-q', owner, copy);
  const local = { deliver: 'local', local_clone: owner };
  expect(ws.noTrace(local) && !ws.noTrace({ ...local, no_trace: false }) && !ws.noTrace({}) && ws.noTrace({ no_trace: true }), 'no_trace is not on by default with local delivery only');
  expect(ws.runBranch({}, 'id1', 'Fix') === 'chiefmate/id1' && ws.runBranch(local, 'id1', 'Fix the report!') === 'wip/fix-report'
    && ws.runBranch({ ...local, deliver_branch: 'work' }, 'id1', 'Fix') === 'work/fix' && ws.runBranch({ ...local, deliver_branch: 'current' }, 'id1', 'Fix') === 'wip/fix',
  'the run branch names are wrong');
  git(copy, 'branch', 'wip/fix-the-report-2');
  const branch = await ws.freeBranch('wip/fix-the-report', copy, owner);
  expect(branch === 'wip/fix-the-report-3', `a branch of the clone or of the working copy would be reused: ${branch}`);
  git(copy, 'checkout', '-q', '-b', branch);
  writeFileSync(path.join(copy, 'b.txt'), 'b\n');
  git(copy, 'add', '.');
  git(copy, 'commit', '-q', '-m', 'Add b');
  expect((await ws.traces(copy, 'feature/x')).length === 0, 'clean work was taken for a trace of Chiefmate');
  // Someone else's commits from main, merged in during the run, are not the run's traces.
  git(owner, 'checkout', '-q', '-b', 'main');
  writeFileSync(path.join(owner, 'chiefmate.md'), 'notes\n');
  writeFileSync(path.join(owner, 'c.txt'), 'Built with Chiefmate\n');
  git(owner, 'add', '.');
  git(owner, '-c', 'user.name=Regis', 'commit', '-q', '-m', 'Add notes', '-m', 'Co-Authored-By: Claude <noreply@anthropic.com>');
  git(owner, 'checkout', '-q', 'feature/x');
  git(copy, 'fetch', '-q', 'origin');
  git(copy, 'merge', '-q', '--no-edit', 'origin/main');
  const merged = await ws.traces(copy, 'feature/x');
  expect(merged.length === 0, `commits merged in from main were taken for the run's traces: ${JSON.stringify(merged)}`);
  writeFileSync(path.join(copy, 'chiefmate_tmp.py'), 'x = 1\n');
  writeFileSync(path.join(copy, 'b.txt'), 'b\n# made by Chiefmate\n');
  git(copy, 'add', '.');
  git(copy, 'commit', '-q', '-m', 'Chiefmate: generalist (fix)');
  const found = await ws.traces(copy, 'feature/x');
  expect(found.length === 3 && found.some(x => /chiefmate_tmp\.py/.test(x)) && found.some(x => /b\.txt/.test(x)), `the traces were not all found: ${JSON.stringify(found)}`);
  git(copy, 'reset', '-q', '--hard', 'HEAD~1');
  await ws.deliverToClone(copy, branch, owner);
  writeFileSync(path.join(owner, 'a.txt'), 'changed\n');
  expect(/changes/.test(await ws.advanceClone(owner, branch, 'feature/x')) && !existsSync(path.join(owner, 'b.txt')), 'a clone with changes not committed was moved forward');
  git(owner, 'checkout', '-q', '--', 'a.txt');
  expect((await ws.advanceClone(owner, branch, 'feature/x')) === null && existsSync(path.join(owner, 'b.txt'))
    && git(owner, 'branch', '--show-current').trim() === 'feature/x' && !git(owner, 'branch', '--list', branch).trim(),
  "the clone's branch was not moved forward in place, or the run's branch was left behind");
} catch (error) {
  failures.push(`no trace checks: ${error.message}`);
}

// The project's agent in charge, in this process with made-up settings and records: who is in charge, a conversation
// that only reads and sees only its project, a request sent from it (its block taken out of the text), the manager's
// answers back in the conversation, what the manager, the agent and the app see, and the linked runs and projects.
// Nothing starts: the queue is never nudged here, and nothing is told to a manager.
try {
  process.env.CHIEFMATE_SMOKE = '1';
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const charge = await import(src('charge.mjs'));
  const { loadAgents } = await import(src('config.mjs'));
  const { saveMemory } = await import(src('leads.mjs'));
  const { openSession, planSession, sessionHistory } = await import(src('sessions.mjs'));
  const { decide } = await import(src('decisions.mjs'));
  const { rulePath } = await import(src('access.mjs'));
  const { NEWS_EVENTS } = await import(src('news.mjs'));
  const { readRun, listRuns, saveRun } = await import(src('store.mjs'));
  const { WORKSPACES } = await import(src('util.mjs'));
  const { t } = await import(src('i18n.mjs'));
  const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-charge-'));
  const made = {
    owner: 'Owner', language: 'en', default_model: 'some-model',
    projects: {
      gamma: { name: 'Gamma', about: 'A made-up site.', notes: 'Gamma notes.', local_clone: temp, lead: { name: 'Gamma lead' }, crew: { generalist: {} } },
      alpha: { name: 'Alpha', crew: { builder: { agent: 'generalist', name: 'Builder' } } },
      beta: { name: 'Beta' },
    },
  };
  const agents = loadAgents(made);
  expect(charge.inCharge(made, 'gamma', agents)?.lead && charge.inCharge(made, 'alpha', agents)?.member.id === 'builder' && charge.inCharge(made, 'beta', agents)?.member.id === 'generalist',
    'the wrong agent is in charge of a project (the lead, else the first of its own crew, else the generalist)');
  const planned = planSession(made, 'project-gamma-charge');
  expect(planned.profile.charge && planned.folder.dir === path.resolve(temp) && !planned.prompt.blocksGiven, 'the conversation with the agent in charge opens elsewhere, or starts a turn by itself');
  let windowRefused = false;
  try {
    await openSession('project-gamma-charge', { window: true, config: made });
  } catch {
    windowRefused = true;
  }
  expect(windowRefused, 'the conversation with the agent in charge opened in a window, outside the app');

  // What the agent says: the request's block taken out of the text, its size and risk read in either language.
  const said = charge.takeRequest('Agreed: I will send it.\n\n~~~manager-request\n{"asked": "Fix the menu", "plan": "The generalist fixes the menu in header.html", "size": "G", "risk": "alto", "urgency": "now"}\n~~~');
  expect(said.text === 'Agreed: I will send it.' && said.request?.size === 'L' && said.request.risk === 'high' && said.request.urgency === 'now', `a request was not read from the agent's message: ${JSON.stringify(said)}`);
  expect(charge.takeRequest('~~~manager-request\n{nope}\n~~~').error && charge.takeRequest('Just talking.').request === null, 'a broken request was taken, or plain talk became one');

  // Each turn: its own instructions (not the manager's work), its role, the project, the memory; it only reads, and
  // other projects (their working copies and their own clones) and Chiefmate's data/ are out of reach.
  saveMemory('gamma', '# Gamma memory\n- The owner likes short pages.');
  const system = charge.chargeSystem(made, 'gamma');
  expect(system.includes('manager-request') && system.includes('short pages') && system.includes('Gamma notes.') && !system.includes('You are **Chiefmate**') && !system.includes('In this run you work only as the team lead'),
    "the agent in charge does not get its role, the project's notes and memory, or gets the manager's own work");
  const turn = charge.chargeTurn(made, { project: 'gamma', cwd: temp }, { cloneOf: p => (p === made.projects.alpha ? path.join(temp, 'alpha-clone') : null) });
  expect(!turn.tools.some(x => ['Bash', 'Edit', 'Write', 'Agent'].includes(x)) && ['Bash', 'Edit', 'Write', 'Agent'].every(x => turn.disallowed.includes(x)), 'the agent in charge may change things or run commands');
  const denied = dir => turn.disallowed.includes(`Read(${rulePath(dir)}/**)`);
  expect(denied(path.join(WORKSPACES, 'alpha')) && denied(path.join(temp, 'alpha-clone')) && denied(data), "the agent in charge may read other projects or Chiefmate's data/");

  // Its open matters: the board's open items, the deliveries waiting (a stalled one marked), the week's runs with their
  // final summary and the live sessions, of its project alone, within their ceilings.
  const hoursAgo = h => new Date(Date.now() - h * 3600_000).toISOString();
  const mRuns = [
    { id: 'm-branch', project: 'gamma', title: 'Gamma menu fix', status: 'done', ended: hoursAgo(20), branch: 'cm/menu', delivered: temp, summary: 'The menu on phones.' },
    { id: 'm-pr', project: 'gamma', title: 'Gamma footer', status: 'done', ended: hoursAgo(2), pullRequest: 'https://example.com/pull/7' },
    { id: 'm-merged', project: 'gamma', title: 'Gamma header', status: 'done', ended: hoursAgo(30), pullRequest: 'https://example.com/pull/6', merged: { by: 'owner' }, outcome: { done: ['Header redone'], change: 'A new header.', needs: '' } },
    { id: 'm-old', project: 'gamma', title: 'Gamma ancient', status: 'done', ended: hoursAgo(24 * 10), merged: { by: 'owner' } },
    { id: 'm-alpha', project: 'alpha', title: 'Alpha secret', status: 'done', ended: hoursAgo(20), branch: 'cm/alpha', delivered: temp },
    ...Array.from({ length: 14 }, (_, i) => ({ id: `m-many-${i}`, project: 'gamma', title: `Gamma batch ${i}`, status: 'failed', ended: hoursAgo(3 + i), result: 'tests failed' })),
  ];
  const mItems = [
    { id: 41, project: 'gamma', title: 'Gamma menu', status: 'waiting_owner', priority: 'high', run: 'm-branch' },
    { id: 42, project: 'Gamma', title: 'Gamma search', status: 'triaged', priority: 'medium', recommend_note: 'Worth it.' },
    { id: 43, project: 'gamma', title: 'Gamma done', status: 'done', priority: 'low' },
    { id: 44, project: 'alpha', title: 'Alpha plan', status: 'todo', priority: 'high' },
  ];
  const mSessions = [
    { id: 's-g', project: 'gamma', name: 'Gamma live', tool: 'codex', mode: 'app', status: 'open', created: hoursAgo(1) },
    { id: 's-g-old', project: 'gamma', name: 'Gamma closed', tool: 'claude', status: 'ended', created: hoursAgo(5) },
    { id: 's-charge', project: 'gamma', name: 'Gamma charge', tool: 'claude', mode: 'app', status: 'open', charge: true, created: hoursAgo(1) },
    { id: 's-a', project: 'alpha', name: 'Alpha live', tool: 'claude', status: 'open', created: hoursAgo(1) },
  ];
  const matters = charge.openMatters(made, 'gamma', { runs: mRuns, items: mItems, sessions: mSessions });
  expect(matters.plan.map(i => i.id).join() === '41,42' && matters.deliveries.map(d => d.run).join() === 'm-branch,m-pr' && matters.deliveries[0].stale && !matters.deliveries[1].stale,
    `the open items or the deliveries waiting (oldest first, the stalled one marked) are wrong: ${JSON.stringify([matters.plan, matters.deliveries])}`);
  expect(matters.recent.length === 10 && !matters.recent.some(r => r.run === 'm-old') && matters.sessions.map(s => s.id).join() === 's-g',
    `the runs of the week (at most 10) or the live sessions (open, not the conversation itself) are wrong: ${JSON.stringify([matters.recent.map(r => r.run), matters.sessions])}`);
  const mattersAll = JSON.stringify(matters);
  expect(!mattersAll.includes('Alpha') && !mattersAll.includes('alpha'), `another project's matters reached this one: ${mattersAll}`);
  const mText = charge.mattersText(matters, 'Owner');
  expect(mText.includes('Gamma menu fix') && mText.includes('branch cm/menu') && mText.includes('stalled') && mText.includes("waits for the owner's decision") && mText.includes('Worth it.') && mText.includes('Gamma live') && mText.length <= 9000,
    `the agent in charge does not read its open matters: ${mText}`);
  const crowded = charge.mattersText({ ...matters, recent: matters.recent.map(r => ({ ...r, outcome: 'x'.repeat(400) })), plan: Array(12).fill(matters.plan[1]) }, 'Owner');
  expect(crowded.length <= 9000, `the open matters have no ceiling: ${crowded.length} characters`);
  // Between two turns of a project's session, an item that only moves past the board's ceiling of 12 (coming back up
  // or pushed down) is told neither as closed nor as new; a resumed session with no state kept gets the whole state once.
  const board = Array.from({ length: 13 }, (_, i) => ({ id: 70 + i, project: 'gamma', title: `Gamma item ${i}`, status: 'todo', priority: 'low' }));
  const boardSeen = charge.turnChanges(made, 'gamma', null, { resumed: false, runs: mRuns, items: board }).seen;
  const risen = charge.turnChanges(made, 'gamma', boardSeen, { runs: mRuns, items: [{ ...board[0], status: 'done' }, ...board.slice(1)] }).text;
  const pushed = charge.turnChanges(made, 'gamma', boardSeen, { runs: mRuns, items: [{ id: 90, project: 'gamma', title: 'Gamma urgent', status: 'todo', priority: 'high' }, ...board] }).text;
  expect(risen.includes('Board #70 Gamma item 0: off the open items (done)') && !risen.includes('Board #82') && pushed.includes('Board #90 Gamma urgent: new, todo') && !pushed.includes('Board #81'),
    `an item that only moved past the board's ceiling was told as closed or new: ${risen} / ${pushed}`);
  const whole = charge.turnChanges(made, 'gamma', null, { runs: mRuns, items: board }).text;
  expect(whole.includes('## Your requests to the manager') && whole.includes("## The project's open matters, now") && whole.includes("## The project's memory now"),
    `a resumed session with no state kept did not get the whole state once: ${whole}`);
  const { saveRun: saveMatterRun } = await import(src('store.mjs'));
  saveMatterRun({ id: 'm-saved', kind: 'task', project: 'gamma', title: 'Gamma saved delivery', status: 'done', created: hoursAgo(14), ended: hoursAgo(13), branch: 'cm/saved', delivered: temp, steps: [] });
  saveMatterRun({ id: 'm-saved-alpha', kind: 'task', project: 'alpha', title: 'Alpha saved delivery', status: 'done', created: hoursAgo(14), ended: hoursAgo(13), branch: 'cm/alpha', delivered: temp, steps: [] });
  const withMatters = charge.chargeSystem(made, 'gamma', undefined, { sessions: mSessions });
  expect(withMatters.includes("## The project's open matters") && withMatters.includes('Gamma saved delivery') && withMatters.includes('Gamma live') && !withMatters.includes('Alpha saved delivery') && !withMatters.includes('Alpha live'),
    "each turn of the agent in charge does not carry its project's open matters, or carries another project's");

  // A request from the conversation: recorded once, for the manager; the answers go back to the conversation.
  const sessionId = 'smoke-charge';
  mkdirSync(path.join(data, 'sessions'), { recursive: true });
  writeFileSync(path.join(data, 'sessions', `${sessionId}.json`), JSON.stringify({ id: sessionId, profile: 'project-gamma-charge', name: 'Gamma', tool: 'claude', project: 'gamma', mode: 'app', status: 'open', charge: true, cwd: temp, created: new Date().toISOString() }));
  const r1 = charge.addRequest({ ...said.request, project: 'gamma', session: sessionId }, made);
  expect(r1.status === 'pending' && r1.member === 'lead' && charge.addRequest({ ...said.request, project: 'gamma', session: sessionId }, made).id === r1.id, 'a request was not recorded, or the same one was recorded twice');
  expect(NEWS_EVENTS.includes('owner_request') && charge.requestsLine(made).includes(`#${r1.id} (gamma, waiting for you, large, risk high, the owner said "now")`), `the manager does not hear of the request: ${charge.requestsLine(made)}`);
  let noReason = false;
  try {
    await charge.answerRequest(r1.id, 'hold', {}, made);
  } catch {
    noReason = true;
  }
  const held = (await charge.answerRequest(r1.id, 'hold', { note: 'The 5-hour window is at 80%.' }, made)).request;
  const answers = () => sessionHistory(sessionId).items.filter(e => e.kind === 'request').map(e => e.text);
  expect(noReason && held.status === 'waiting' && answers().some(x => x.includes(`#${r1.id}`) && x.includes('80%')), 'a hold without a reason was taken, or the hold did not reach the conversation');
  const requestContext = (project = 'gamma') => charge.chargeTurn(made, { project, cwd: temp }).requests;
  expect(requestContext().includes(`- #${r1.id}`) && requestContext().includes(': waiting; the manager: The 5-hour window'), "the agent in charge does not see its request's state");
  const asked = await charge.answerRequest(r1.id, 'ask-owner', { note: 'Large and risky: your call.', recommend: 'hold', level: 3 }, made);
  const q = asked.question;
  expect(asked.request.status === 'owner' && q.options.join('|') === [t('Authorize'), t('Wait'), t('Refuse')].join('|') && q.recommend === t('Wait') && q.request === r1.id && q.project === 'gamma' && q.level === 3 && asked.request.level === 3,
    `ask-owner did not become a card with Authorize, Wait and Refuse: ${JSON.stringify(q)}`);
  let overrode = false;
  try {
    await charge.answerRequest(r1.id, 'approve', {}, made);
  } catch {
    overrode = true;
  }
  expect(overrode, "the manager answered a request that waits for the owner's card");
  const card = { id: `question:${q.id}`, kind: 'question', question: q.id, label: 'Question', title: q.question };
  const decided = await decide({ card: card.id, action: 'answer', option: t('Refuse') }, [card]);
  const after = charge.readRequests().find(x => x.id === r1.id);
  expect(decided.done === 'answered' && after.status === 'rejected' && after.by === 'owner' && !decided.run, `the owner's answer on the card did not decide the request: ${JSON.stringify(after)}`);
  expect(requestContext().includes('rejected; the manager: Large and risky: your call.'), 'the owner decision hid the manager note from the agent');
  let again = false;
  try {
    await charge.answerRequest(r1.id, 'approve', {}, made);
  } catch {
    again = true;
  }
  expect(again, 'a request already answered was answered again');
  const r2 = charge.addRequest({ asked: 'Rename the site', plan: 'Rename every page', size: 'L', risk: 'high', project: 'gamma', session: sessionId }, made);
  expect((await charge.answerRequest(r2.id, 'reject', { note: 'Out of scope.' }, made)).request.status === 'rejected' && answers().length === 4, 'a refusal did not reach the conversation');
  const listed = charge.projectRequests('gamma');
  expect(listed[0].id === r2.id && listed.length === 2 && listed.every(x => !x.history), "the project's page does not get its requests, newest first");
  const cliOut = execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'request', 'list', '--all'], { env: process.env, stdio: 'pipe', windowsHide: true, encoding: 'utf8' });
  expect(cliOut.includes(`#${r2.id}`) && cliOut.includes('rejected'), `the command line does not list the requests: ${cliOut}`);
  let stepRefused = false;
  try {
    execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'request', String(r2.id), 'approve'], { env: { ...process.env, CHIEFMATE_RUN: 'x' }, stdio: 'pipe', windowsHide: true, encoding: 'utf8' });
  } catch {
    stepRefused = true;
  }
  expect(stepRefused, 'a step of a run answered a request of an agent in charge');

  // Both approval paths select the destination's crew and keep the request in the original conversation.
  const request = plan => charge.addRequest({ asked: plan, plan, project: 'gamma', session: sessionId }, made);
  const approval = { note: 'Small and safe.', title: 'Smoke request', summary: 'Made up.', level: '1' };
  const own = request('Use our team lead');
  const askRun = readRun((await charge.answerRequest(own.id, 'approve', approval, made)).run.id);
  expect(askRun.project === 'gamma' && askRun.kind === 'ask' && askRun.ownerRequest === own.id, 'default approval did not go to the source team lead');
  const cross = request('Use the other crew');
  const approve = () => charge.answerRequest(cross.id, 'approve', { ...approval, project: 'alpha' }, made);
  const approvals = await Promise.allSettled([approve(), approve()]);
  const run = approvals.find(a => a.status === 'fulfilled')?.value.run;
  expect(approvals.filter(a => a.status === 'fulfilled').length === 1 && listRuns().filter(r => r.ownerRequest === cross.id).length === 1,
    'simultaneous approvals created duplicate runs');
  expect(run?.project === 'alpha' && run.kind === 'task' && run.steps[0].agent === 'builder' && run.review && run.level === 1
    && run.instruction.includes(cross.asked) && run.instruction.includes(approval.note), 'cross-project approval did not use the destination crew and review');

  const forwarded = request('Direct to a project');
  const redirected = request('Direct to a specific run');
  const ongoing = request('Covered by an active run');
  const total = listRuns().length;
  for (const options of [{}, { project: 'missing' }, { run: '../smoke-feed' }, { project: 'alpha', run: run.id }]) {
    const [result] = await Promise.allSettled([charge.answerRequest(forwarded.id, 'forward', { ...approval, ...options }, made)]);
    expect(result.status === 'rejected' && charge.readRequests().find(r => r.id === forwarded.id)?.status === 'pending', 'an invalid destination closed a request');
  }
  const [finishedRun] = await Promise.allSettled([charge.answerRequest(ongoing.id, 'in-progress', { note: 'Already covered.', run: 'smoke-feed' }, made)]);
  expect(finishedRun.status === 'rejected', 'a finished run was accepted as still in progress');
  await charge.answerRequest(forwarded.id, 'forward', { note: 'Belongs to Alpha.', project: 'alpha' }, made);
  await charge.answerRequest(redirected.id, 'forward', { note: 'See this delivery.', run: 'smoke-feed' }, made);
  await charge.answerRequest(ongoing.id, 'in-progress', { note: 'Already covered.', run: run.id }, made);
  const events = sessionHistory(sessionId).items;
  expect(listRuns().length === total && events.some(e => e.request === forwarded.id && e.status === 'forwarded' && e.targetProject === 'alpha')
    && events.some(e => e.request === redirected.id && e.status === 'forwarded' && e.run === 'smoke-feed')
    && events.some(e => e.request === ongoing.id && e.status === 'in-progress' && e.run === run.id),
  'the new outcomes did not return their destinations to the conversation, or queued extra work');
  expect(requestContext().includes('forwarded; the manager: Belongs to Alpha.; project alpha [open project](#project/alpha)')
    && requestContext().includes(`in-progress; the manager: Already covered.; run "Smoke request" [open run](#log/${run.id}) (queued)`)
    && requestContext('alpha').endsWith('None yet.'), 'the request context did not show the new outcomes and links, or leaked across projects');
  // The runs queued here never start: a later part of this test wakes the queue up.
  for (const queued of [askRun, run]) saveRun({ ...readRun(queued.id), status: 'canceled', ended: new Date().toISOString() });
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
} catch (error) {
  failures.push(`agent in charge checks: ${error.message}`);
}

// The manager's tools, in this process: its guidance to an agent at work (recorded as the manager's, never answering a
// request made to the owner), a run on hold skipped by the queue, and a tool gap that comes back proposed on the board.
try {
  process.env.CHIEFMATE_SMOKE = '1'; // the proposals here never reach the manager
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const { live } = await import(src('runs.mjs'));
  const { ownerTurn, pendingTalk, talkSection, talkSituation, talkTo } = await import(src('talk.mjs'));
  const run = { id: 'smoke-guide', title: 'Generalist: smoke', project: 'none', status: 'running', created: new Date().toISOString(), steps: [{ agent: 'generalist', status: 'running' }], requests: [] };
  let interrupted = 0;
  run.requests.push({ id: 'r1', step: 1, agent: 'generalist', what: 'Which file?', wait: true, status: 'open', at: new Date().toISOString() });
  live.set(run.id, { run: run.id, memory: run, agent: 'generalist', step: 1, talking: true, heldUntil: Date.now() + 20_000, actions: [], process: { interrupt: () => interrupted++ } });
  const guided = talkTo(run.id, 'Run the tests before you commit', { by: 'manager' });
  expect(guided.who === 'manager' && guided.status === 'pending' && interrupted === 1 && run.requests[0].status === 'open' && pendingTalk(run, 1).length === 1,
    `the manager's guidance was not kept for the agent, or answered a request made to the owner: ${JSON.stringify(guided)}`);
  const turn = ownerTurn([guided], { owner: 'Owner', language: 'en' });
  expect(turn.includes("Chiefmate's manager") && turn.includes('Run the tests before you commit') && turn.includes('First answer the manager'), `the agent is not told the guidance is the manager's: ${turn}`);
  expect(talkSection(run, 1, id => id, { owner: 'Owner', language: 'en' }).includes('Run the tests before you commit') && talkSituation([run], 'Owner').includes('You (the manager) guided step 1'),
    "the manager's guidance is not in the step's report or in its situation");
  live.delete(run.id);

  const { pickNext } = await import(src('queue.mjs'));
  const waiting = [{ id: 'h1', project: 'a', onHold: { by: 'manager' } }, { id: 'h2', project: 'a' }, { id: 'h3', project: 'b' }];
  expect(pickNext(waiting, [], 3).map(r => r.id).join() === 'h2,h3', `the queue started a run on hold, or held up its project: ${pickNext(waiting, [], 3).map(r => r.id).join()}`);

  const gaps = await import(src('gaps.mjs'));
  const config = { projects: { mine: { name: 'Mine', repository: 'https://github.com/someone/chiefmate.git' } } };
  expect(gaps.chiefmateProject(config) === 'mine' && gaps.chiefmateProject({ projects: { x: { repository: 'a/b' } } }) === null, "Chiefmate's own project was not found by its repository");
  const once = await gaps.recordGap({ what: 'Rename a mission', example: 'node src/cli.mjs mission rename a b' }, { config });
  const twice = await gaps.recordGap({ what: 'rename a  mission', example: 'node src/cli.mjs mission-rename a b' }, { config });
  const { readBoard } = await import(src('planning.mjs'));
  const item = readBoard().items.find(i => i.id === twice.plan);
  expect(once.id === twice.id && !once.plan && twice.count === 2 && twice.status === 'proposed' && item?.title === 'Manager tool: Rename a mission' && item.status === 'proposed',
    `a tool gap that came back did not become a proposal: ${JSON.stringify([twice, item])}`);
  expect(gaps.gapsLine().includes(`#${twice.id} Rename a mission (2x, proposed as board item #${item?.id})`), `the manager's situation does not list the open gaps: ${gaps.gapsLine()}`);
  gaps.closeGap(twice.id, 'Done.');
  expect(!gaps.readGaps().some(g => g.id === twice.id && g.status !== 'closed'), 'a gap was not closed');
} catch (error) {
  failures.push(`manager tools checks: ${error.message}`);
}

// The owner's focus (src/steer.mjs), in this process with made-up settings and the temporary records: focus on one
// project, a project paused alone, pause all and back to no restriction; the preview that lists the work going on it
// would hold and the pause of that work on the owner's choice; a timed change that comes back by itself; what the
// autopilot, the board's approved items and the manager see; the command refused inside a step. Nothing starts.
try {
  process.env.CHIEFMATE_SMOKE = '1';
  const steer = await import(pathToFileURL(path.join(root, 'src', 'steer.mjs')).href);
  const { idleProjects } = await import(pathToFileURL(path.join(root, 'src', 'autopilot.mjs')).href);
  const { t } = await import(pathToFileURL(path.join(root, 'src', 'i18n.mjs')).href); // the app's lines are in the installation's language
  const config = { owner: 'Owner', projects: { shop: { name: 'Webshop' }, music: { name: 'Music' }, book: { name: 'Book' } } };
  const fresh = steer.readSteer();
  expect(fresh.mode === 'free' && ['shop', 'music', 'book'].every(id => !steer.holdReason(id, fresh)), `the focus does not start free: ${JSON.stringify(fresh)}`);
  const at = new Date();
  // the preview saves nothing and lists the work going on the change would hold
  const live = [{ run: 'r-shop', project: 'shop' }, { run: 'r-music', project: 'music' }];
  const preview = steer.changeSteer({ action: 'focus', projects: ['shop'], preview: true }, { config, at, live });
  expect(preview.held.map(h => h.run).join() === 'r-music' && steer.readSteer().mode === 'free', `the preview of a focus is wrong, or saved: ${JSON.stringify(preview)}`);
  // focus on Webshop, the work going on elsewhere paused on the owner's choice
  const asked = [];
  const focused = steer.changeSteer({ action: 'focus', projects: ['shop'], running: 'pause' }, { config, at, live, pause: id => asked.push(id) > 0 });
  const s1 = steer.readSteer();
  expect(asked.join() === 'r-music' && focused.paused.join() === 'r-music', `the focus did not pause only the other project's work: ${asked}`);
  expect(!steer.holdReason('shop', s1) && steer.holdReason('music', s1) === 'focus' && steer.holdReason('book', s1) === 'focus', `the focus holds the wrong projects: ${JSON.stringify(s1)}`);
  const focusLine = steer.steerLine(s1, config, at);
  expect(focusLine.startsWith(`${t('Focus: only {list}', { list: 'Webshop' })} ${t('since {time}', { time: '' })}`) && focusLine.endsWith(t("at the owner's request")), `the focus's line is wrong: ${focusLine}`);
  // "finish" (the default) leaves the work going on alone
  const none = [];
  steer.changeSteer({ action: 'project', project: 'music', to: 'paused' }, { config, at, live, pause: id => none.push(id) > 0 });
  const s2 = steer.readSteer();
  expect(!none.length && steer.holdReason('music', s2) === 'paused' && steer.controlOf('music', s2) === 'paused' && steer.controlOf('shop', s2) === 'focus', `a project paused alone is wrong: ${JSON.stringify(s2)}`);
  // what the queue, the autopilot and the manager see: a held project's queued run is never next
  const { focus } = await import(pathToFileURL(path.join(root, 'src', 'queue.mjs')).href);
  const { saveRun } = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
  saveRun({ id: 'smoke-held', kind: 'task', project: 'music', title: 'Held', status: 'queued', created: new Date().toISOString(), steps: [{ agent: 'writer', status: 'pending' }] });
  const next = focus(config);
  expect(next?.run !== 'smoke-held', `a held project's run is next in the queue: ${JSON.stringify(next)}`);
  saveRun({ id: 'smoke-held', kind: 'task', project: 'music', title: 'Held', status: 'canceled', created: new Date().toISOString(), steps: [{ agent: 'writer', status: 'pending' }] });
  const idle = idleProjects(config, []);
  expect(idle.has('shop') && !idle.has('music') && !idle.has('book'), `the autopilot sees held projects as free: ${[...idle]}`);
  const line = steer.steerManagerLine(config, s2);
  expect(line.startsWith("Owner's focus: focus on shop (Webshop)") && line.includes('paused alone: music (Music)') && line.includes('focus off'), `the manager's line about the focus is wrong: ${line}`);
  // pause all, then no restriction: every pause ends
  steer.changeSteer({ action: 'pause-all' }, { config, at, by: 'manager' });
  expect(steer.holdReason('shop') === 'all' && steer.readSteer().by === 'manager', 'pause all did not hold every project, or lost who changed it');
  steer.changeSteer({ action: 'free' }, { config, at });
  const s3 = steer.readSteer();
  expect(s3.mode === 'free' && !s3.paused.length && ['shop', 'music', 'book'].every(id => !steer.holdReason(id, s3)), `no restriction left a project held: ${JSON.stringify(s3)}`);
  // a timed change comes back by itself to the state before it, recorded as the automatic return
  const until = new Date(at.getTime() + 2 * 3600_000).toISOString();
  steer.changeSteer({ action: 'project', project: 'book', to: 'paused', until }, { config, at });
  const timed = steer.readSteer(at.getTime() + 3600_000);
  expect(timed.until === until && steer.holdReason('book', timed) === 'paused' && steer.steerView(config, new Date(at.getTime() + 3600_000)).back === t('No restriction'), `a timed change is wrong: ${JSON.stringify(timed)}`);
  const back = steer.readSteer(at.getTime() + 3 * 3600_000);
  expect(back.mode === 'free' && !back.paused.length && !back.until && back.by === 'time' && back.changes.at(-1).by === 'time', `a timed change did not come back: ${JSON.stringify(back)}`);
  expect(steer.steerView(config).changes[0].who === t('back automatically'), 'the automatic return is not in the latest changes');
  // a timed change over another still pending comes back to the state before both, never to the one in between
  steer.changeSteer({ action: 'pause-all', until: new Date(at.getTime() + 3600_000).toISOString() }, { config, at });
  steer.changeSteer({ action: 'focus', projects: ['shop'], until: new Date(at.getTime() + 2 * 3600_000).toISOString() }, { config, at: new Date(at.getTime() + 1800_000) });
  const chained = steer.readSteer(at.getTime() + 3 * 3600_000);
  expect(chained.mode === 'free' && !chained.paused.length && !chained.until, `a timed change over another came back to the one in between: ${JSON.stringify(chained)}`);
  // invalid changes are refused, and change nothing
  for (const body of [{ action: 'focus', projects: [] }, { action: 'focus', projects: ['nope'] }, { action: 'project', project: 'shop', to: 'gone' }, { action: 'free', until: at.toISOString() }]) {
    let refused = false;
    try {
      steer.changeSteer(body, { config, at });
    } catch {
      refused = true;
    }
    expect(refused, `an invalid change of focus was accepted: ${JSON.stringify(body)}`);
  }
  expect(steer.parseFor('2h') === 7_200_000 && steer.parseFor('1h30m') === 5_400_000 && steer.parseFor('soon') === null, 'the length of a timed focus is misread');
  const eight = new Date(steer.parseUntil('08:00', new Date(2026, 10, 26, 23, 0)));
  expect(eight.getDate() === 27 && eight.getHours() === 8 && steer.parseUntil('whenever') === null, 'the end of a timed focus is misread');
  // the board's approved items of a held project wait (only with a project of this installation's settings, read only)
  const { loadConfig } = await import(pathToFileURL(path.join(root, 'src', 'config.mjs')).href);
  const real = Object.keys(loadConfig().projects ?? {})[0];
  if (real) {
    const planning = await import(pathToFileURL(path.join(root, 'src', 'planning.mjs')).href);
    const { readState, saveState } = await import(pathToFileURL(path.join(root, 'src', 'store.mjs')).href);
    const before = readState().steer;
    saveState({ ...readState(), steer: { mode: 'free', only: [], paused: [real], changes: [] } });
    const waiting = planning.planItems().filter(i => i.project === real && i.status === 'approved').map(i => i.id);
    const started = await planning.startApproved();
    expect(!started.some(r => r.project === real) && waiting.every(id => planning.planItem(id).status === 'approved'), "an approved item of a paused project started");
    saveState({ ...readState(), steer: before });
  }
  // a step never changes the focus
  let refused = '';
  try {
    execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'focus', 'off'], { env: { ...process.env, CHIEFMATE_RUN: 'smoke-run', CHIEFMATE_MANAGER: '' }, stdio: 'pipe', windowsHide: true });
  } catch (error) {
    refused = String(error.stderr);
  }
  expect(refused.includes("A step doesn't change the owner's focus"), `a step could change the focus: ${refused}`);
} catch (error) {
  failures.push(`focus checks: ${error.message}`);
}

// "Work now", in this process with made-up settings and records: the profile with the agent in charge's name, opened
// only through the owner's button (never as a profile, in a window or with a prompt), the first message with the
// project's context (the documentation's index, notes, memory, the earlier session's summary, the rules), the choice
// when the crew is on the project (a made-up run going on), the summary kept for the next session, the idle check,
// the manager's line and news. Nothing opens or starts, but a conversation quiet for a day, started again with a
// stand-in for Claude Code.
try {
  process.env.CHIEFMATE_SMOKE = '1';
  const src = file => pathToFileURL(path.join(root, 'src', file)).href;
  const work = await import(src('worknow.mjs'));
  const { saveMemory } = await import(src('leads.mjs'));
  const { checkIdleWork, openSession, planSession, planWork } = await import(src('sessions.mjs'));
  const { live } = await import(src('runs.mjs'));
  const { NEWS_EVENTS } = await import(src('news.mjs'));
  const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-work-'));
  const library = path.join(temp, 'library');
  mkdirSync(path.join(library, 'Docs Delta'), { recursive: true });
  writeFileSync(path.join(library, 'Docs Delta', 'INSTRUCOES_IA.md'), '# Index');
  writeFileSync(path.join(library, 'Docs Delta', 'details.md'), '# Details');
  const made = {
    owner: 'Owner', language: 'en', default_model: 'some-model',
    library: { notes: { local_clone: library } },
    projects: { delta: { name: 'Delta', about: 'A made-up app.', notes: 'Delta notes.', local_clone: temp, docs: 'notes/Docs Delta', deliver: 'local', crew: { generalist: { name: 'Fixer' } } } },
  };
  expect(work.workProfileId('delta') === 'project-delta-work' && work.workProject('project-delta-work-codex') === 'delta' && work.workProject('project-delta-claude') === null, 'the "Work now" profile ids are wrong');
  let refused = 0;
  for (const open of [() => planSession(made, 'project-delta-work'), () => openSession('project-delta-work', { config: made }), () => openSession('project-delta-work', { config: made, window: true, work: { dir: temp } })]) {
    try {
      await open();
    } catch {
      refused++;
    }
  }
  expect(refused === 3, '"Work now" opened as a plain profile, in a window, or without the owner\'s button');
  saveMemory('delta', 'Delta memory line.');
  work.saveWorkNote('delta', { session: 'earlier', tool: 'claude', done: 'Fixed the login.', open: 'The footer.' });
  const planned = planWork(made, 'project-delta-work', { dir: temp, copy: false, crew: [] });
  const text = planned.prompt.text;
  expect(planned.profile.work && planned.profile.memberName === 'Fixer' && planned.profile.name.includes('Fixer') && planned.folder.dir === temp, `the "Work now" profile is not the agent in charge's, in the owner's clone: ${JSON.stringify(planned.profile)}`);
  // On Claude Code the documentation, the notes, the memory and the rules go in the turn's instructions (workStanding),
  // which a summary of the conversation never drops; the first message keeps the state and the earlier sessions.
  const standing = work.workStanding(made, planned.profile, { cloneOf: (await import(src('sessions.mjs'))).projectClone });
  const both = `${text}\n\n${standing}`;
  expect(both.includes(path.join(library, 'Docs Delta', 'INSTRUCOES_IA.md')) && both.includes('details.md') && both.includes('Delta notes.') && both.includes('Delta memory line.')
    && text.includes('Fixed the login.') && text.includes('The footer.') && both.includes('main branch') && both.includes('no trace of Chiefmate')
    && !text.includes('Delta notes.') && !text.includes('no trace of Chiefmate'),
  `"Work now" misses the project's context or its rules, or repeats them in its first message: ${text}\n---\n${standing}`);
  // "Call engineering" (the manager failing, src/manager.mjs): why the owner called comes first, and the session starts there.
  const called = planWork(made, 'project-delta-work', { dir: temp, copy: false, crew: [], about: 'The error: ReferenceError: queue is not defined\nWhere: src/manager.mjs:269' }).prompt.text;
  expect(/## Why .+ called you now\nThe error: ReferenceError: queue is not defined\nWhere: src\/manager\.mjs:269/.test(called) && called.indexOf('called you now') < called.indexOf('## Where you work') && /## Now\nStart with why/.test(called) && !text.includes('called you now'),
    `"Call engineering" did not open "Work now" with the error first: ${called.slice(0, 1500)}`);
  // The board, deliveries and runs come from the agent in charge's open matters (src/charge.mjs), not a list of its own.
  expect(text.includes("## The project's open matters, as this session opens") && text.includes('### Deliveries still pending') && !text.includes("## Open items on"),
    `"Work now" does not reuse the project's open matters: ${text.slice(0, 400)}`);
  const dry = await work.openWork('delta', { dryRun: true, config: made });
  expect(dry.dryRun && dry.cwd === temp && !dry.copy && dry.prompt.includes('## Now'), `"Work now" (dry run) does not open in the owner's clone: ${JSON.stringify(dry).slice(0, 300)}`);
  live.set('smoke-work-run', { run: 'smoke-work-run', project: 'delta', title: 'A crew task', agent: 'generalist', since: new Date().toISOString() });
  try {
    // By default it opens at once in the owner's clone, the crew's task paused; "work_now_mode" may choose otherwise.
    expect(work.workMode({}) === 'pause' && work.workMode({ work_now_mode: 'copy' }) === 'copy' && work.workMode({ work_now_mode: 'ask' }) === 'ask' && work.workMode({ work_now_mode: 'x' }) === 'pause',
      '"work_now_mode" does not default to "pause", or "copy" and "ask" are not kept');
    const paused = await work.openWork('delta', { dryRun: true, config: made });
    expect(paused.dryRun && !paused.conflict && paused.cwd === temp && !paused.copy && paused.crew?.[0]?.paused && paused.prompt.includes("paused at Owner's click"),
      `"Work now" with the crew on the project did not open at once in the owner's clone, its task paused: ${JSON.stringify(paused).slice(0, 300)}`);
    const asked = await work.openWork('delta', { dryRun: true, config: { ...made, work_now_mode: 'ask' } });
    expect(asked.conflict?.[0]?.title === 'A crew task' && !asked.dryRun, 'with "work_now_mode": "ask", the crew working on the project did not ask the owner to choose');
    for (const copy of [await work.openWork('delta', { dryRun: true, choice: 'copy', config: made }), await work.openWork('delta', { dryRun: true, config: { ...made, work_now_mode: 'copy' } })]) {
      expect(copy.copy && copy.cwd === work.copyFolder('delta') && copy.prompt.includes('separate copy') && !copy.crew[0].paused, `"Work in a separate copy" does not work elsewhere: ${copy.cwd}`);
    }
  } finally {
    live.delete('smoke-work-run');
  }
  const summary = await work.summarize(made, { id: 's1', project: 'delta', tool: 'claude' }, [{ kind: 'owner', text: 'Fix the menu' }, { kind: 'say', text: 'Fixed it.' }], async () => 'Done: Fixed the menu in header.html.\nOpen: none');
  expect(summary?.done === 'Fixed the menu in header.html.' && summary.open === '' && work.readWorkNotes('delta', 1)[0].done === summary.done, `the session's summary was not kept: ${JSON.stringify(summary)}`);
  const sessions = path.join(data, 'sessions');
  mkdirSync(sessions, { recursive: true });
  const quiet = new Date(Date.now() - (work.IDLE_MINUTES + 5) * 60_000).toISOString();
  const record = { id: 'smoke-work', profile: 'project-delta-work', name: 'Delta', tool: 'claude', project: 'delta', mode: 'app', status: 'open', memberName: 'Fixer', turns: 2, lastTurn: { at: quiet, ok: true }, cwd: temp, created: quiet, work: { copy: false, held: [] } };
  writeFileSync(path.join(sessions, 'smoke-work.json'), JSON.stringify(record));
  const closed = [];
  expect(checkIdleWork(Date.now(), async id => closed.push(id)).includes('smoke-work') && closed.includes('smoke-work'), 'a quiet "Work now" session did not get its summary');
  writeFileSync(path.join(sessions, 'smoke-work.json'), JSON.stringify({ ...record, work: { ...record.work, summarized: new Date().toISOString() } }));
  expect(!checkIdleWork(Date.now(), async () => {}).includes('smoke-work'), 'a quiet session was summarized twice');
  expect(work.workLine([record], made).includes('Delta with Fixer') && NEWS_EVENTS.includes('owner_working') && work.openedNews(made, record).includes('Nothing waits for your answer'), "the manager doesn't hear of the owner working now");
  expect(work.isCommit('Ran: git -C "x y" commit -m "Fix"') && work.isCommit('Rodou: git commit -am x') && !work.isCommit('Ran: git status'), 'a commit is not recognized as a milestone');
  const translated = work.parseSummary('**Feito:** Corrigi o menu.\n**Em aberto:** nada');
  expect(translated?.done === 'Corrigi o menu.' && translated.open === '', `a summary with its labels in Portuguese was misread: ${JSON.stringify(translated)}`);
  // Ending the session: a crew run it paused, but canceled meanwhile, stays canceled.
  const { readRun, saveRun } = await import(src('store.mjs'));
  const { readSession } = await import(src('sessions.mjs'));
  saveRun({ id: 'smoke-held-run', kind: 'task', project: 'delta', title: 'A crew task', status: 'canceled', created: quiet, ended: quiet, steps: [] });
  writeFileSync(path.join(sessions, 'smoke-work-held.json'), JSON.stringify({ ...record, id: 'smoke-work-held', status: 'ended', ended: new Date().toISOString(), work: { copy: false, held: ['smoke-held-run'] } }));
  await work.closeWork('smoke-work-held');
  expect(readRun('smoke-held-run')?.status === 'canceled' && !readSession('smoke-work-held')?.work?.held?.length, 'ending "Work now" brought back a crew run canceled while it was paused');
  // A crew run it paused goes back to the queue when the session ends, or before, with "Let it go on". A made-up run
  // going on in the project keeps the queue from starting them.
  live.set('smoke-work-busy', { run: 'smoke-work-busy', project: 'delta', title: 'Busy', agent: 'generalist', since: quiet });
  try {
    saveRun({ id: 'smoke-paused-run', kind: 'task', project: 'delta', title: 'A paused task', status: 'paused', created: quiet, steps: [] });
    writeFileSync(path.join(sessions, 'smoke-work-ends.json'), JSON.stringify({ ...record, id: 'smoke-work-ends', status: 'ended', ended: new Date().toISOString(), work: { copy: false, held: ['smoke-paused-run'] } }));
    await work.closeWork('smoke-work-ends');
    expect(readRun('smoke-paused-run')?.status === 'queued' && !readSession('smoke-work-ends')?.work?.held?.length, 'ending "Work now" did not bring back the crew run it paused');
    saveRun({ ...readRun('smoke-paused-run'), status: 'paused' });
    writeFileSync(path.join(sessions, 'smoke-work-goes.json'), JSON.stringify({ ...record, id: 'smoke-work-goes', work: { copy: false, held: ['smoke-paused-run'], titles: { 'smoke-paused-run': 'A paused task' } } }));
    const { sessionsState } = await import(src('sessions.mjs'));
    expect(sessionsState(made, { sessions: [], supported: false }).open.find(s => s.id === 'smoke-work-goes')?.heldTitles?.[0] === 'A paused task', "the session doesn't show the crew's task it paused");
    const released = await work.releaseWork('smoke-work-goes');
    expect(released[0] === 'smoke-paused-run' && readRun('smoke-paused-run')?.status === 'queued' && !readSession('smoke-work-goes')?.work?.held?.length,
      '"Let it go on" did not let the crew run paused by "Work now" go back to the queue');
  } finally {
    live.delete('smoke-work-busy');
    saveRun({ ...readRun('smoke-paused-run'), status: 'canceled', ended: quiet });
  }
  // Gone quiet (IDLE_MINUTES): the crew's run the session paused goes back to the queue at once, and the session stays
  // open, marked "quiet" since its last activity, shown in the app and set apart in the manager's line. The owner's
  // message takes the mark off, and the crew's run going on in the project (a made-up one) pauses again once the agent
  // answers, kept in its "held". A session in "login" stands in for one open, so no turn starts.
  const { endSession, sayToSession, sessionHistory, sessionsState } = await import(src('sessions.mjs'));
  live.set('smoke-work-again', { run: 'smoke-work-again', project: 'delta', title: 'Busy again', agent: 'generalist', since: quiet, actions: [] });
  try {
    saveRun({ id: 'smoke-quiet-run', kind: 'task', project: 'delta', title: 'A quiet task', status: 'paused', created: quiet, steps: [] });
    writeFileSync(path.join(sessions, 'smoke-work-quiet.json'), JSON.stringify({ ...record, id: 'smoke-work-quiet', work: { copy: false, held: ['smoke-quiet-run'], titles: { 'smoke-quiet-run': 'A quiet task' } } }));
    await work.closeWork('smoke-work-quiet', { ended: false });
    const rested = readSession('smoke-work-quiet');
    expect(readRun('smoke-quiet-run')?.status === 'queued' && rested.status === 'open' && !rested.work.held.length && rested.work.quiet === quiet,
      `a "Work now" session gone quiet kept the crew's run paused, or did not stay open marked quiet: ${JSON.stringify(rested.work)}`);
    const holds = work.holdsCrew(rested.work);
    const shown = sessionsState(made, { sessions: [], supported: false }).open.find(s => s.id === 'smoke-work-quiet');
    expect(shown?.quiet === (holds ? rested.work.quiet : null) && work.workLine([rested], made).includes('open but quiet'), `the app or the manager's line does not show the session gone quiet: ${JSON.stringify(shown)}`);
    writeFileSync(path.join(sessions, 'smoke-work-quiet.json'), JSON.stringify({ ...rested, status: 'login' }));
    sayToSession('smoke-work-quiet', 'Back to the menu.');
    for (let i = 0; i < 100 && holds && !readSession('smoke-work-quiet')?.work?.pauseAfter?.length; i++) await new Promise(resolve => setTimeout(resolve, 20));
    const back = readSession('smoke-work-quiet');
    expect(!back.work.quiet && back.queue?.[0]?.text === 'Back to the menu.' && (!holds || (back.work.pauseAfter.includes('smoke-work-again') && !live.get('smoke-work-again').pauseRequest)),
      `the owner's message to a quiet "Work now" session does not pause the crew's run again once the agent answers: ${JSON.stringify(back.work)}`);
    await work.pauseCrew('smoke-work-quiet', { ok: true });
    expect(!holds || (readSession('smoke-work-quiet').work.held.includes('smoke-work-again') && live.get('smoke-work-again').pauseRequest === 'owner'), "the crew's run did not pause again once the agent answered");
  } finally {
    live.delete('smoke-work-again');
    saveRun({ ...readRun('smoke-quiet-run'), status: 'canceled', ended: quiet });
    writeFileSync(path.join(sessions, 'smoke-work-quiet.json'), JSON.stringify({ ...readSession('smoke-work-quiet'), status: 'ended', ended: new Date().toISOString() }));
  }
  // Quiet for a day (FRESH_HOURS), the conversation starts again clean when the owner comes back: "Work now" again (a
  // dry run here: nothing ends or opens) plans a new one from the project as it is now, saying so, and with the owner's
  // message its first turn answers it. The old one ends with a note, its summary kept before the new one opens.
  for (const id of ['smoke-work', 'smoke-work-goes']) writeFileSync(path.join(sessions, `${id}.json`), JSON.stringify({ ...readSession(id), status: 'ended', ended: new Date().toISOString() }));
  const old = new Date(Date.now() - (work.FRESH_HOURS + 1) * 3_600_000).toISOString();
  const staleRecord = { ...record, id: 'smoke-work-stale', created: old, started: old, lastTurn: { at: old, ok: true } };
  writeFileSync(path.join(sessions, 'smoke-work-stale.json'), JSON.stringify(staleRecord));
  expect(work.staleWork(staleRecord) && !work.staleWork(record) && sessionsState(made, { sessions: [], supported: false }).open.find(s => s.id === 'smoke-work-stale')?.stale === true,
    'a "Work now" conversation quiet for a day is not seen, or shown, as one');
  const again = await work.openWork('delta', { dryRun: true, config: made });
  expect(again.dryRun && again.fresh === 'smoke-work-stale' && again.prompt.includes('## A conversation started again') && /## Now\nRead the documentation's index/.test(again.prompt) && readSession('smoke-work-stale').status === 'open',
    `"Work now" on a conversation quiet for a day does not plan a new one from the project as it is now: ${JSON.stringify(again).slice(0, 300)}`);
  const answering = await work.openWork('delta', { dryRun: true, message: { id: 'm1', text: 'Fix the footer.', at: new Date().toISOString() }, config: made });
  expect(answering.prompt.includes('answer the message from Owner that comes right after this one'), `a conversation started again with the owner's message does not answer it first: ${answering.prompt.slice(-300)}`);
  await endSession('smoke-work-stale', { fresh: true });
  const restarted = readSession('smoke-work-stale');
  const noted = sessionHistory('smoke-work-stale').items.map(e => e.text).join('\n');
  expect(restarted.status === 'ended' && !!restarted.work.summarized && /a new one started clean|uma nova começou limpa/.test(noted),
    `the conversation quiet for a day did not end with its note and summary before the new one: ${JSON.stringify(restarted.work)} ${noted}`);
  // For real, with a stand-in for Claude Code. What would keep the new one from opening is told with the old one kept
  // as it is. Then the owner's message, with an image, and a second one sent meanwhile: both go to the same new one.
  const { imageFile, saveImage } = await import(src('attachments.mjs'));
  const { listSessions, turnOf } = await import(src('sessions.mjs'));
  const asked = path.join(temp, 'asked.jsonl');
  const fake = path.join(temp, 'fake-claude.mjs');
  writeFileSync(fake, [
    "import { appendFileSync } from 'node:fs';",
    READ_PROMPT + "() => {",
    `  appendFileSync(${JSON.stringify(asked)}, JSON.stringify({ prompt, session: process.env.CHIEFMATE_SESSION }) + '\\n');`,
    "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
    "  say({ type: 'system', subtype: 'init', session_id: 'x', model: 'm' });",
    "  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'On it.' }] } });",
    "  setTimeout(() => say({ type: 'result', subtype: 'success', result: 'done', session_id: 'x', num_turns: 1 }), 300);",
    "});",
  ].join('\n'));
  const noClaude = process.env.CHIEFMATE_CLAUDE;
  process.env.CHIEFMATE_CLAUDE = fake;
  try {
    const keep = { ...staleRecord, id: 'smoke-work-day', toolSession: '22222222-2222-4222-8222-222222222222' };
    writeFileSync(path.join(sessions, 'smoke-work-day.json'), JSON.stringify(keep));
    const image = saveImage('session/smoke-work-day', Buffer.from('89504e470d0a1a0a00', 'hex'));
    const off = { ...made, projects: { delta: { ...made.projects.delta, account: 'no-such-account' } } };
    const unopened = await work.sayToWork('smoke-work-day', 'Fix the footer.', { config: off }).then(() => null, error => error.message);
    expect(/no-such-account/.test(unopened ?? '') && readSession('smoke-work-day').status === 'open' && work.staleWork(readSession('smoke-work-day')),
      `a new conversation that could not open ended the old one all the same: ${unopened} ${readSession('smoke-work-day').status}`);
    const first = work.sayToWork('smoke-work-day', 'Fix the footer.', { images: [image.id], config: made });
    const second = work.sayToWork('smoke-work-day', 'And the header.', { config: made });
    const [one, two] = await Promise.all([first, second]);
    const id = one.session.id;
    for (let i = 0; i < 100 && (turnOf(id) || (readSession(id)?.queue ?? []).length); i++) await new Promise(resolve => setTimeout(resolve, 100));
    const turns = readFileSync(asked, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(c => c.session === id).map(c => c.prompt);
    expect(one.session.fresh === 'smoke-work-day' && two.session.id === id && readSession('smoke-work-day').status === 'ended'
      && listSessions().filter(s => s.project === 'delta' && s.work && s.status === 'open').map(s => s.id).join() === id,
    `the owner's messages to a conversation quiet for a day did not go to one new conversation: ${JSON.stringify([one.session.id, two.session.id, readSession('smoke-work-day').status])}`);
    expect(turns[0]?.includes('## A conversation started again') && turns[0].includes('Fix the footer.') && turns.filter(p => p.includes('And the header.')).length === 1,
      `the new conversation did not get both messages, the first one in its first turn: ${JSON.stringify(turns.map(p => p.slice(-200)))}`);
    expect(existsSync(imageFile(`session/${id}`, image.id)) && !existsSync(imageFile('session/smoke-work-day', image.id)) && turns[0]?.includes(imageFile(`session/${id}`, image.id)),
      "the message's image did not go with it to the new conversation");
    await endSession(id);
  } finally {
    process.env.CHIEFMATE_CLAUDE = noClaude;
  }
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
} catch (error) {
  failures.push(`work now checks: ${error.message}`);
}

// The owner's calls handled by the manager (src/needs.mjs), in this process with made-up runs going on: a run parked
// while it waits leaves its project's turn and resumes first once answered; a call marked done on the owner's words
// only while the manager answers and with words the owner wrote; away mode parks a call left unanswered; the summary
// when the owner is back lists what still waits. Then a project held for a file the antivirus probably took
// (src/quarantine.mjs), and a local merge that saves the clone's changes first (src/merge.mjs).
{
  const smokeFlag = process.env.CHIEFMATE_SMOKE;
  process.env.CHIEFMATE_SMOKE = '1';
  const load = name => import(pathToFileURL(path.join(root, 'src', `${name}.mjs`)).href);
  try {
    const { askOwner, callOnDuty, confirmByOwnerWords, deferRequest, finishRequest, openCalls, parkRun, parkWaitingWhileAway, pollRequest, setOnCall, settleByManager } = await load('needs');
    const { live } = await load('runs');
    const { listRuns, readRun, saveRun } = await load('store');
    const { focus, queued } = await load('queue');
    const { waitingLine } = await load('news');
    const at = new Date().toISOString();
    const going = (id, project) => {
      const run = saveRun({ id, kind: 'task', project, title: `Call ${id}`, status: 'running', created: at, started: at, steps: [{ agent: 'generalist', status: 'running' }], requests: [] });
      const l = { run: id, project, memory: run, actions: [], heldUntil: 0, interrupted: 0, cancelRequest: null, preparing: null };
      l.process = { interrupt: () => l.interrupted++, cancel: () => {} };
      live.set(id, l);
      return { run, l };
    };
    const { run, l } = going('smoke-park', 'park-sample');
    saveRun({ id: 'smoke-park-next', kind: 'task', project: 'park-sample', title: 'Next of the project', status: 'queued', created: new Date(Date.now() - 60_000).toISOString(), steps: [] });
    await askOwner({ run: run.id, step: 1, what: 'Read this when you can' });
    expect(await Promise.resolve().then(() => parkRun(run.id)).then(() => false, e => /not waiting/.test(e.message)), 'a run whose step goes on without the owner was parked');
    const call = await askOwner({ run: run.id, step: 1, what: 'Allow the file in the antivirus', wait: true });
    const parked = parkRun(run.id, { by: 'manager' });
    expect(parked.request === call.id && l.pauseRequest === 'park' && l.interrupted === 1 && l.holdWhile?.() === true, `the run was not asked to park on its call: ${JSON.stringify(parked)}`);
    expect(pollRequest(run.id, call.id).parked === true, "the waiting command isn't told the run is parked");
    expect(openCalls().some(c => c.id === call.id), 'the open call is not listed for the manager');
    // What execute does at the safe point: held (paused) while the call is open, off the queue.
    live.delete(run.id);
    Object.assign(run, { status: 'paused' });
    saveRun(run);
    expect(!queued().some(r => r.id === run.id), "a parked run still holds its project's turn");
    expect(openCalls().find(c => c.id === call.id)?.parked === true && /parked: it resumes first/.test(waitingLine(listRuns())), "the parked call isn't listed as parked in the back summary");
    const conversation = [{ who: 'you', text: 'Já liberei o arquivo no antivírus.', at: new Date().toISOString() }, { who: 'manager', text: 'pode seguir', at: new Date().toISOString() }];
    expect(await Promise.resolve().then(() => confirmByOwnerWords(run.id, call.id, '', { conversation })).then(() => false, e => /--owner-said/.test(e.message)), "a call was marked done without the owner's words");
    expect(await Promise.resolve().then(() => confirmByOwnerWords(run.id, call.id, 'pode seguir', { conversation })).then(() => false, e => /not in the owner's messages/.test(e.message)), "a call was marked done on words the owner didn't write");
    const done = confirmByOwnerWords(run.id, call.id, 'liberei o arquivo no antivírus', { conversation });
    const after = readRun(run.id);
    expect(done.status === 'done' && done.by === 'manager' && done.ownerSaid === 'liberei o arquivo no antivírus', `the call was not marked done on the owner's words: ${JSON.stringify(done)}`);
    // On record as the manager's, on the owner's words, never undone.
    const marked = (await load('store')).readDecisionLog().findLast(e => e.ref === `${run.id}:${call.id}`);
    expect(marked?.by === 'manager' && marked.via === 'cli' && marked.final && marked.answer === 'liberei o arquivo no antivírus' && !done.logged, `the manager's call done is not on record: ${JSON.stringify(marked)}`);
    expect(after.talk?.some(m => m.via === 'manager' && m.request === call.id && /liberei o arquivo/.test(m.text)), "the owner's words are not in the run's conversation");
    expect(after.status === 'queued' && after.resumeFirst && queued()[0]?.id === run.id, 'the answered run did not go back to the front of the queue');
    expect(await Promise.resolve().then(() => finishRequest(run.id, call.id)).then(r => r.by === 'manager', () => false), 'a second answer changed the call');
    try {
      execFileSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'calls', 'done', run.id, call.id, '--owner-said', 'x'], { env: { ...process.env, CHIEFMATE_MANAGER: '', CHIEFMATE_RUN: '' }, stdio: 'pipe', windowsHide: true, encoding: 'utf8' });
      failures.push('calls done ran outside the manager');
    } catch (error) {
      expect(/Only the manager/.test(String(error.stderr ?? error.message)), `calls done outside the manager failed for another reason: ${error.stderr ?? error.message}`);
    }
    // The manager settles a call itself (data it has, a level 1 choice): it leaves the owner's call bar, and the step,
    // the call, the step's log, the run's conversation and the record say so; a level 2 question stays the owner's.
    const toSettle = going('smoke-settle', 'settle-sample');
    const asked = await askOwner({ run: toSettle.run.id, step: 1, what: 'Which port does the sample app use?', wait: true });
    const settled = settleByManager(toSettle.run.id, asked.id, { what: 'Port 4321, from the project settings', as: 'data' });
    const polledSettled = pollRequest(toSettle.run.id, asked.id);
    expect(settled.status === 'done' && settled.by === 'manager' && settled.resolved?.as === 'data' && polledSettled.resolved?.what === 'Port 4321, from the project settings'
      && !openCalls().some(c => c.id === asked.id), `the call the manager settled is not closed as its own, or is still in the owner's call bar: ${JSON.stringify(settled)}`);
    const settledRun = readRun(toSettle.run.id);
    expect(settledRun.talk?.some(m => m.who === 'manager' && m.via === 'manager' && m.request === asked.id && /Settled by the manager: Port 4321/.test(m.text))
      && toSettle.l.actions.some(a => /The manager settled "Which port[^"]*" itself: Port 4321/.test(a.text ?? '')), "the settled call is not in the run's conversation or the step's log");
    const settledEntry = (await load('store')).readDecisionLog().findLast(e => e.ref === `${toSettle.run.id}:${asked.id}`);
    expect(settledEntry?.by === 'manager' && /Settled by the manager: Port 4321/.test(settledEntry.answer ?? ''), `the settled call is not on record as the manager's: ${JSON.stringify(settledEntry)}`);
    const choice = await askOwner({ run: toSettle.run.id, step: 1, what: 'Publish the page now or keep it private?', options: 'Publish|Keep private' });
    expect(await Promise.resolve().then(() => settleByManager(toSettle.run.id, choice.id, { what: 'Publish', as: 'choice', level: 2 })).then(() => false, e => /level 2 call stays with the owner/.test(e.message))
      && readRun(toSettle.run.id).requests.find(r => r.id === choice.id)?.status === 'open' && openCalls().some(c => c.id === choice.id), 'a level 2 question was settled by the manager, or left the call bar');
    const small = settleByManager(toSettle.run.id, choice.id, { what: 'Keep private: the task only drafts it', as: 'choice', level: '1' });
    expect(small.status === 'done' && small.resolved?.level === 1 && !openCalls().some(c => c.id === choice.id), 'a level 1 choice within the run was not settled by the manager');
    live.delete(toSettle.run.id);
    // Away mode: a call older than "park_after_minutes" parks its run by itself; a newer one doesn't.
    const away = going('smoke-away', 'away-sample');
    const fresh = going('smoke-fresh', 'fresh-sample');
    const old = await askOwner({ run: away.run.id, step: 1, what: 'Sign in to the site', wait: true });
    away.run.requests.find(r => r.id === old.id).at = new Date(Date.now() - 20 * 60_000).toISOString();
    await askOwner({ run: fresh.run.id, step: 1, what: 'Choose a name', wait: true });
    expect(parkWaitingWhileAway({ away: null, force: true }).length === 0, 'a call was parked with away mode off');
    const byAway = parkWaitingWhileAway({ away: { since: at }, settings: { parkAfterMinutes: 15 }, force: true });
    expect(byAway.length === 1 && byAway[0].run === away.run.id && away.run.parked?.by === 'away' && !fresh.l.pauseRequest, `away mode parked the wrong runs: ${JSON.stringify(byAway)}`);
    expect(parkWaitingWhileAway({ away: { since: at }, settings: { parkAfterMinutes: 0 }, force: true }).length === 0, 'park_after_minutes 0 still parked');
    for (const x of [away, fresh]) live.delete(x.run.id);

    // The wait ends without an answer: away mode, "Not now" or past the longest wait (30 minutes by default). The step
    // is told and goes on, its bubble says so, its call stays open and away mode never parks it; the on-call is off.
    const ends = going('smoke-ends', 'ends-sample');
    const holding = await askOwner({ run: ends.run.id, step: 1, what: 'Sign in to the bank', wait: true });
    const held = pollRequest(ends.run.id, holding.id, { away: false });
    const listed = openCalls().find(c => c.id === holding.id);
    expect(held.ended === null && ends.l.heldUntil > Date.now() && listed?.waiting === true && Date.parse(listed.until) > Date.now(),
      `a call within its wait did not hold its step, or has no deadline: ${JSON.stringify([held, listed])}`);
    const awayNow = pollRequest(ends.run.id, holding.id, { away: true });
    expect(awayNow.away && awayNow.status === 'open' && ends.run.requests[0].waitEnded?.why === 'away' && openCalls().find(c => c.id === holding.id)?.waiting === false,
      `away mode did not end the wait: ${JSON.stringify(awayNow)}`);
    ends.l.heldUntil = 0;
    expect(parkWaitingWhileAway({ away: { since: at }, settings: { parkAfterMinutes: 0.01 }, at: Date.now() + 60_000, force: true }).every(p => p.run !== ends.run.id) && !ends.l.pauseRequest,
      'away mode parked a run whose step went on');
    const again = pollRequest(ends.run.id, holding.id, { away: false });
    expect(again.ended === null && !ends.run.requests[0].waitEnded, 'a step waiting again once the owner is back was not held');
    const leftLater = deferRequest(ends.run.id, holding.id);
    const notNow = pollRequest(ends.run.id, holding.id, { away: false });
    expect(notNow.later && notNow.status === 'open' && ends.run.requests[0].waitEnded?.why === 'later' && (ends.run.speech ?? []).some(x => x.by === 'auto' && /not now/i.test(x.text)),
      `"Not now" did not end the wait with a line in the bubble: ${JSON.stringify(notNow)}`);
    expect(await Promise.resolve().then(() => parkRun(ends.run.id)).then(() => false, e => /not waiting/.test(e.message)) && !ends.l.pauseRequest,
      'a call left for later still parked its run');
    // "Not now" is on record and undone while the call is open: the call is back in the bar, its step on its way.
    const { undoDecision } = await load('decisions');
    const { readDecisionLog } = await load('store');
    const laterEntry = readDecisionLog().find(e => e.id === leftLater.logged);
    undoDecision(leftLater.logged);
    expect(laterEntry?.kind === 'request' && laterEntry.to === 'later' && laterEntry.by === 'owner' && !ends.run.requests[0].deferred && ends.run.requests[0].waitEnded?.why === 'later'
      && openCalls().some(c => c.id === holding.id && !c.deferred && !c.waiting), `"Not now" undone did not bring the call back: ${JSON.stringify(laterEntry)}`);
    // Answered after its step stopped waiting: the step still at work hears it at its next safe point (src/talk.mjs),
    // at once, so that answer can't be undone.
    // It goes as the next turn of the same process (deliver), so the browser keeps the sign-in the owner just made.
    Object.assign(ends.l, { talking: true, step: 1, delivered: 0 });
    ends.l.process.deliver = () => ++ends.l.delivered > 0;
    const lateAnswer = finishRequest(ends.run.id, holding.id, 'owner', null, 'Use the test key.');
    const lateTalk = ends.run.talk?.find(m => m.who === 'owner' && m.request === holding.id);
    delete ends.l.process.deliver;
    expect(lateTalk?.status === 'pending' && lateTalk.text.includes('Sign in to the bank') && lateTalk.text.includes('Use the test key.') && ends.l.delivered === 1 && ends.l.interrupted === 0
      && !lateAnswer.logged && !lateAnswer.undo_until && readDecisionLog().some(e => e.ref === `${ends.run.id}:${holding.id}` && e.to === 'answered' && e.final),
      `an answer given after the step went on did not reach it at once, on record: ${JSON.stringify(lateTalk)}`);
    ends.l.talking = false;
    const late = await askOwner({ run: ends.run.id, step: 1, what: 'Confirm the domain', wait: true });
    ends.run.requests.find(r => r.id === late.id).at = new Date(Date.now() - 31 * 60_000).toISOString();
    const timedOut = pollRequest(ends.run.id, late.id, { away: false });
    expect(timedOut.timedOut && timedOut.maxWaitMinutes === 30 && ends.run.requests.find(r => r.id === late.id).waitEnded?.why === 'timeout', `the longest wait is not 30 minutes: ${JSON.stringify(timedOut)}`);
    // A request to act answered in the owner's own words (the call bar's "Answer here"): done, with the words.
    const words = await askOwner({ run: ends.run.id, step: 1, what: 'Send me the invoice', wait: true });
    finishRequest(ends.run.id, words.id, 'owner', null, '  It is in the shared folder.  ');
    // The waiting command gets it once its undo window is over (made so here).
    const settling = pollRequest(ends.run.id, words.id, { away: false });
    ends.run.requests.find(r => r.id === words.id).undo_until = new Date(Date.now() - 1000).toISOString();
    const inWords = pollRequest(ends.run.id, words.id, { away: false });
    expect(settling.status === 'open' && settling.ended === null && inWords.status === 'done' && inWords.note === 'It is in the shared folder.' && inWords.question === false
      && ends.run.talk?.some(m => m.via === 'request' && m.request === words.id && m.text === 'It is in the shared folder.'), `an answer in words to a request to act was lost: ${JSON.stringify(inWords)}`);
    // In away mode a step doesn't wait at all, and its bubble doesn't call.
    const { setAway } = await load('news');
    setAway(true, { owner: 'Owner' });
    const whileAway = await askOwner({ run: ends.run.id, step: 1, what: 'Approve the payment', wait: true });
    setAway(false, { owner: 'Owner' });
    expect(whileAway.away && ends.run.requests.find(r => r.id === whileAway.id).waitEnded?.why === 'away' && !(ends.run.speech ?? []).some(x => x.state === 'calling' && x.text.includes('Approve the payment')),
      `a call made in away mode waited, or its bubble called: ${JSON.stringify(whileAway)}`);
    // The on-call: nothing while off; once on with a channel, each call handed over once.
    const handed = [];
    setOnCall(call => handed.push(call));
    const first = ends.run.requests[0];
    expect(callOnDuty(ends.run, first, 'timeout', { onCall: false }) === false && callOnDuty(ends.run, first, 'timeout', { onCall: true }) === true && callOnDuty(ends.run, first, 'timeout', { onCall: true }) === false,
      'the on-call acted while off, or twice for one call');
    setOnCall(null);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(handed.length === 1 && handed[0].why === 'timeout' && handed[0].run === ends.run.id && callOnDuty(ends.run, ends.run.requests[1], 'away', { onCall: true }) === false,
      'the on-call channel did not get the call, or acted with no channel');
    live.delete(ends.run.id);
    // "Not now" on a parked run: back to the front of its project's queue, to go on without the answer.
    const parkedLater = going('smoke-parked-later', 'parked-later-sample');
    const parkedCall = await askOwner({ run: parkedLater.run.id, step: 1, what: 'Allow the macro', wait: true });
    parkRun(parkedLater.run.id, { by: 'manager' });
    live.delete(parkedLater.run.id);
    saveRun(Object.assign(parkedLater.run, { status: 'paused' }));
    const parkedDefer = deferRequest(parkedLater.run.id, parkedCall.id);
    const resumed = readRun(parkedLater.run.id);
    // Back in the queue already: that "Not now" can't be undone.
    expect(resumed.status === 'queued' && resumed.resumeFirst && resumed.requests[0].status === 'open' && !!resumed.requests[0].deferred && !parkedDefer.logged,
      `"Not now" left a parked run parked, or can be undone: ${JSON.stringify({ status: resumed.status, resumeFirst: resumed.resumeFirst, logged: parkedDefer.logged })}`);
    // "Not now" while its run is still parking: not held at its safe point, so it goes back to the queue there.
    const parking = going('smoke-parking-later', 'parking-later-sample');
    const parkingCall = await askOwner({ run: parking.run.id, step: 1, what: 'Allow the script', wait: true });
    parkRun(parking.run.id, { by: 'manager' });
    deferRequest(parking.run.id, parkingCall.id);
    expect(parking.l.pauseRequest === 'park' && parking.l.holdWhile?.() === false, 'a call left for later while its run parked kept the run held');
    live.delete(parking.run.id);
    for (const id of ['smoke-park', 'smoke-park-next', 'smoke-away', 'smoke-fresh', 'smoke-ends', 'smoke-parked-later', 'smoke-parking-later', 'smoke-settle'])saveRun(Object.assign(readRun(id), { status: 'canceled', ended: new Date().toISOString() }));

    // A file the antivirus probably took: the project's queue waits, the notice carries the steps, it goes on once the file is back.
    const { checkQuarantine, holdForQuarantine, quarantineHold, releaseQuarantine } = await load('quarantine');
    const { attentionItems } = await load('attention');
    const folder = path.join(data, 'quarantine-copy');
    const file = path.join(folder, 'tool.ps1');
    mkdirSync(folder, { recursive: true });
    saveRun({ id: 'smoke-q-next', kind: 'task', project: 'q-sample', title: 'After the quarantine', status: 'queued', created: new Date(Date.now() - 3_600_000).toISOString(), steps: [] });
    holdForQuarantine({ project: 'q-sample', file, state: 'missing', run: 'smoke-q', step: 1 });
    expect(quarantineHold('q-sample')?.file === file && focus()?.run !== 'smoke-q-next', 'a project waiting for a quarantined file was next in the queue');
    const notice = attentionItems({ config: {}, quarantine: [quarantineHold('q-sample')] }).find(i => i.kind === 'quarantine');
    expect(notice?.level === 'urgent' && notice.text.includes(file) && /Protection history/.test(notice.text) && notice.seenable === false, `the quarantine notice lacks the path or the steps: ${JSON.stringify(notice)}`);
    expect(checkQuarantine({ force: true }).length === 0 && quarantineHold('q-sample'), 'a hold was lifted while the file is still gone');
    writeFileSync(file, 'back');
    expect(checkQuarantine({ force: true })[0] === 'q-sample' && !quarantineHold('q-sample'), 'the hold stayed after the file came back');
    holdForQuarantine({ project: 'q-sample', file: path.join(folder, 'other.dll'), state: 'unreadable' });
    expect(releaseQuarantine('q-sample', 'owner').by === 'owner' && !quarantineHold('q-sample'), 'the owner could not lift a hold');
    expect(await Promise.resolve().then(() => releaseQuarantine('q-sample')).then(() => false, () => true), 'a project not held was released');
    saveRun(Object.assign(readRun('smoke-q-next'), { status: 'canceled', ended: new Date().toISOString() }));

    // A local merge into a clone with changes not committed: refused, unless asked to save them first.
    const { mergeRun } = await load('merge');
    const clone = path.join(data, 'save-clone');
    mkdirSync(clone);
    const git = (...args) => execFileSync('git', ['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: clone, encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    writeFileSync(path.join(clone, 'a.txt'), 'a\n');
    git('add', '.');
    git('commit', '-q', '-m', 'start');
    git('checkout', '-q', '-b', 'work/save');
    writeFileSync(path.join(clone, 'b.txt'), 'b\n');
    git('add', '.');
    git('commit', '-q', '-m', 'the run');
    git('checkout', '-q', 'main');
    // A branch that changes the file the owner changes: their changes clash with it, not the branch with main.
    git('checkout', '-q', '-b', 'work/clash');
    writeFileSync(path.join(clone, 'a.txt'), 'the branch\n');
    git('commit', '-q', '-am', 'the clash');
    git('checkout', '-q', 'main');
    writeFileSync(path.join(clone, 'a.txt'), 'the owner\n');
    writeFileSync(path.join(clone, 'scratch.txt'), 'untracked\n');
    saveRun({ id: 'smoke-save', kind: 'task', project: 'save-sample', title: 'Save first', status: 'done', level: 1, created: at, branch: 'work/save', base: 'main', delivered: clone, steps: [] });
    saveRun({ id: 'smoke-clash', kind: 'task', project: 'save-sample', title: 'Clash', status: 'done', level: 1, created: at, branch: 'work/clash', base: 'main', delivered: clone, steps: [] });
    const config = { projects: { 'save-sample': { local_clone: clone, main_branch: 'main', deliver: 'local' } } };
    expect(await mergeRun('smoke-save', { by: 'manager' }, config).then(() => false, e => e.pending === true), 'a clone with changes was merged without saving them');
    // The owner's changes clashing with the branch are theirs to settle: never a conflict of the branch, with a fix queued.
    const clash = await mergeRun('smoke-clash', { by: 'manager', savePending: true }, config).then(() => null, e => e);
    expect(clash?.pending && !clash.conflict && readRun('smoke-clash').mergeFailed?.conflict === false && !listRuns().some(r => r.fixOf === 'smoke-clash'),
      `the owner's changes clashing with a branch were taken for its conflict: ${clash?.message} ${JSON.stringify(readRun('smoke-clash').mergeFailed)}`);
    const merged = await mergeRun('smoke-save', { by: 'manager', savePending: true }, config);
    const subjects = git('log', '--format=%s', '-3').trim().split('\n');
    expect(merged.saved?.files?.join() === 'a.txt' && readRun('smoke-save').merged?.saved?.commit === merged.saved.commit && /a\.txt/.test(merged.savedNote), `the saved changes are not in the merge's report: ${JSON.stringify(merged.saved)}`);
    expect(subjects[1] === 'Save local changes before merge' && existsSync(path.join(clone, 'b.txt')) && git('status', '--porcelain').trim() === '?? scratch.txt', `the merge with the changes saved went wrong: ${subjects.join(' | ')}`);
  } catch (error) {
    failures.push(`owner's calls, quarantine and saved changes: ${error.stack ?? error.message}`);
  } finally {
    for (const id of ['smoke-park', 'smoke-away', 'smoke-fresh']) (await load('runs')).live.delete(id);
    if (smokeFlag === undefined) delete process.env.CHIEFMATE_SMOKE;
    else process.env.CHIEFMATE_SMOKE = smokeFlag;
  }
}

// A run whose step writes a file that is gone at its end (a stand-in for Claude that "writes" a file it never creates):
// the step pauses without committing, the project waits for the file, and once it is back the step resumes in the
// same session, told why, and the run finishes. The files it removed itself or kept in .tmp don't count.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-quarantine-'));
  const env = { CHIEFMATE_DATA: process.env.CHIEFMATE_DATA, CHIEFMATE_SMOKE: process.env.CHIEFMATE_SMOKE, CHIEFMATE_CLAUDE: process.env.CHIEFMATE_CLAUDE };
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const repo = path.join(fixture, 'repo');
    mkdirSync(repo);
    const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, stdio: 'pipe', encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    git('-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'Start');
    const fake = path.join(fixture, 'fake-claude.mjs');
    const told = path.join(fixture, 'told.txt');
    Object.assign(process.env, { CHIEFMATE_DATA: path.join(fixture, 'records'), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake });
    writeFileSync(fake, [
      "import { writeFileSync } from 'node:fs';",
      READ_PROMPT + "() => { const input = prompt;",
      "  const say = event => console.log(JSON.stringify(event));",
      "  say({ type: 'system', subtype: 'init', session_id: 's-quarantine', model: 'claude-opus-5-5' });",
      "  if (input.includes('quarantined by the antivirus')) writeFileSync(" + JSON.stringify(told) + ', input);',
      "  else {",
      "    writeFileSync('notes.md', 'Notes');",
      // Not a quarantine: a file removed by a long command (past the logbook's clipped line), and a scratch file in .tmp.
      "    const tool = (id, name, input) => {",
      "      say({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });",
      "      say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });",
      "    };",
      "    tool('t0', 'Write', { file_path: 'draft.json', content: 'x' });",
      "    tool('t2', 'Bash', { command: 'cd /c/Users/someone/Documents/GitHub/project/workspaces/project && npm run check && npm run smoke && git add -A && git commit -q -m \"Notes\" && rm -f draft.json' });",
      "    tool('t3', 'Write', { file_path: '.tmp/pt.json', content: 'x' });",
      "    tool('t1', 'Write', { file_path: 'tool.ps1', content: 'x' });",
      "  }",
      "  say({ type: 'result', subtype: 'success', result: 'Done', num_turns: 1, session_id: 's-quarantine' });",
      "});",
    ].join('\n'));
    const load = name => import(pathToFileURL(path.join(fixture, 'src', `${name}.mjs`)).href);
    const { saveConfig } = await load('config');
    const { execute } = await load('runs');
    const { readRun, saveRun } = await load('store');
    const { checkQuarantine, quarantineHold } = await load('quarantine');
    const { projectDir } = await load('workspace');
    saveConfig({ quick_model: false, max_parallel: 1, projects: { demo: { repository: repo, main_branch: 'main', deliver: 'local' } }, limits: {} });
    const run = saveRun({
      id: 'quarantined', kind: 'task', project: 'demo', title: 'quarantined', created: new Date().toISOString(), status: 'queued', branch: 'work/quarantined',
      steps: [{ agent: 'generalist', status: 'pending', instruction: 'Smoke test.' }],
    });
    await execute(run);
    const file = path.join(projectDir('demo'), 'tool.ps1');
    const paused = readRun('quarantined');
    expect(paused.status === 'queued' && paused.resumeFirst && paused.steps[0].status === 'pending' && paused.steps[0].paused?.why === 'quarantine',
      `a step whose file vanished was not paused for the antivirus: ${paused.status}, ${JSON.stringify(paused.steps[0].paused ?? paused.steps[0].error)}`);
    expect(path.resolve(quarantineHold('demo')?.file ?? '') === path.resolve(file), `the project was not held for the file: ${JSON.stringify(quarantineHold('demo'))}`);
    expect(execFileSync('git', ['log', '--format=%s', 'main..work/quarantined'], { cwd: projectDir('demo'), encoding: 'utf8', windowsHide: true }).trim() === '', 'the step was committed with its file gone');
    // The rest of the step's work stays in the copy as it was (not put aside in a stash), for the file restored beside it.
    const inCopy = (...args) => execFileSync('git', args, { cwd: projectDir('demo'), encoding: 'utf8', windowsHide: true }).trim();
    expect(!paused.shelf && inCopy('stash', 'list') === '' && existsSync(path.join(projectDir('demo'), 'notes.md')), "the quarantined step's other work was put aside instead of staying in the copy");
    writeFileSync(file, 'restored');
    expect(checkQuarantine({ force: true })[0] === 'demo', 'the hold stayed once the file was back');
    await execute(readRun('quarantined'));
    const finished = readRun('quarantined');
    expect(finished.status === 'done' && existsSync(told) && readFileSync(told, 'utf8').includes(file), `the step did not resume told about the file: ${finished.status} ${finished.result ?? ''}`);
    expect(['notes.md', 'tool.ps1'].every(f => inCopy('ls-tree', '-r', '--name-only', 'work/quarantined').split('\n').includes(f)), "the resumed step's work and the file restored were not committed");
    // No trace: another run whose title gives the same branch name gets a name of its own, the first one's work kept.
    const kept = inCopy('rev-parse', 'work/quarantined');
    await execute(saveRun({ ...run, id: 'same-name', status: 'queued', branch: 'work/quarantined', prepared: false, steps: [{ agent: 'generalist', status: 'pending', instruction: 'Smoke test.' }] }));
    expect(readRun('same-name').branch === 'work/quarantined-2' && inCopy('rev-parse', 'work/quarantined') === kept && inCopy('rev-parse', '--verify', 'work/quarantined-2'),
      `a run took the branch of another with the same name: ${readRun('same-name').branch}`);
  } catch (error) {
    failures.push(`antivirus quarantine in a run: ${error.stack ?? error.message}`);
  } finally {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

// A run's final files left in .tmp/ (src/artifacts.mjs), with a stand-in for Claude that commits nothing: kept in the
// run's own folder when it ends with no changes to review, still there after the next run takes the same copy (even
// when only the scratch kept aside had them), and kept from a parallel front whose own copy is removed. Never
// node_modules nor a secret; its step is told where they go, and its record lists the folder.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-artifacts-'));
  const env = { CHIEFMATE_DATA: process.env.CHIEFMATE_DATA, CHIEFMATE_SMOKE: process.env.CHIEFMATE_SMOKE, CHIEFMATE_CLAUDE: process.env.CHIEFMATE_CLAUDE };
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const repo = path.join(fixture, 'repo');
    mkdirSync(repo);
    const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, stdio: 'pipe', encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    git('-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'Start');
    const fake = path.join(fixture, 'fake-claude.mjs');
    const records = path.join(fixture, 'records');
    Object.assign(process.env, { CHIEFMATE_DATA: records, CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake });
    // The stand-in leaves a final video, a draft, installed packages and an environment file in .tmp/, and commits nothing.
    writeFileSync(fake, [
      "import { mkdirSync, writeFileSync } from 'node:fs';",
      READ_PROMPT + "() => {",
      "  const id = process.env.CHIEFMATE_RUN;",
      "  for (const dir of ['.tmp/clip/final', '.tmp/drafts', '.tmp/node_modules/pkg']) mkdirSync(dir, { recursive: true });",
      "  writeFileSync('.tmp/clip/final/cut.mp4', `video of ${id}`);",
      "  writeFileSync('.tmp/drafts/notes.txt', `notes of ${id}`);",
      "  writeFileSync('.tmp/node_modules/pkg/index.js', 'x');",
      "  writeFileSync('.tmp/.env', 'TOKEN=x');",
      "  console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'Done: nothing to change.', num_turns: 1 }));",
      "});",
    ].join('\n'));
    const load = name => import(pathToFileURL(path.join(fixture, 'src', `${name}.mjs`)).href);
    const { saveConfig } = await load('config');
    const { execute } = await load('runs');
    const { readRun, recordUsage, saveRun } = await load('store');
    const { frontDir, projectDir } = await load('workspace');
    const { artifactsDir } = await load('artifacts');
    saveConfig({ quick_model: false, max_parallel: 2, projects: { demo: { repository: repo, main_branch: 'main' } }, limits: { pause_at_5h_window: 0.99, pause_at_plan_week: 0.99 } });
    recordUsage({ unifiedWindows: { five_hour: { utilization: 0.01, resetsAt: Math.floor(Date.now() / 1000) + 3600 }, seven_day: { utilization: 0.01, resetsAt: Math.floor(Date.now() / 1000) + 90000 } } });
    const makeRun = id => saveRun({
      id, kind: 'task', project: 'demo', title: id, created: new Date().toISOString(), status: 'queued', branch: `work/${id}`,
      steps: [{ agent: 'generalist', status: 'pending', instruction: 'Smoke test.' }],
    });
    const video = id => path.join(artifactsDir(id), 'clip', 'final', 'cut.mp4');
    const read = file => (existsSync(file) ? readFileSync(file, 'utf8') : null);
    const left = id => ['node_modules', '.env'].filter(name => existsSync(path.join(artifactsDir(id), name)));

    await execute(makeRun('first'));
    const first = readRun('first');
    expect(first.status === 'done' && /no changes to review/.test(first.result ?? ''), `the run with nothing to commit did not finish: ${first.status} ${first.result ?? ''}`);
    expect(read(video('first')) === 'video of first' && read(path.join(artifactsDir('first'), 'drafts', 'notes.txt')) === 'notes of first',
      `the final files of a run with no changes were not kept: ${JSON.stringify(first.artifacts)}`);
    expect(!left('first').length, `node_modules or an environment file was kept: ${left('first')}`);
    expect(first.artifacts?.dir === artifactsDir('first') && first.artifacts.files[0]?.file === 'clip/final/cut.mp4' && first.artifacts.count === 2,
      `the run's record does not list where its final files are, the final one first: ${JSON.stringify(first.artifacts)}`);
    const prompt = readFileSync(path.join(records, 'runs', 'first', '01-generalist.context.md'), 'utf8');
    expect(prompt.includes(artifactsDir('first')) && prompt.includes('.tmp/<topic>/final/'), "the step was not told where its final files are kept");

    // The next run takes the same copy: the first one's .tmp/ goes aside and is dropped (that run is done), its kept
    // files stay; with them gone (a run that ended before they were kept), they are kept from the scratch before it goes.
    rmSync(artifactsDir('first'), { recursive: true, force: true });
    await execute(makeRun('second'));
    expect(readRun('second').status === 'done' && read(video('second')) === 'video of second', `the next run's final files were not kept: ${readRun('second').result ?? ''}`);
    expect(read(video('first')) === 'video of first' && readRun('first').artifacts?.count === 2,
      `a run's final files were lost when the next run took the copy: ${JSON.stringify(readRun('first').artifacts)}`);
    expect(!existsSync(path.join(fixture, 'workspaces', '.scratch', 'demo', 'first')), "the scratch kept aside of a run already done was not dropped");
    expect(read(path.join(projectDir('demo'), '.tmp', 'clip', 'final', 'cut.mp4')) === 'video of second', "the copy's .tmp/ is not the run's own");

    // A parallel front: its own copy is removed once it ended, its final files kept before.
    await execute(makeRun('front'), { front: true });
    const front = readRun('front');
    expect(front.status === 'done' && front.front?.removed && !existsSync(frontDir('demo', 'front')), `the parallel front's copy was not removed: ${front.status} ${front.result ?? ''} ${JSON.stringify(front.front)}`);
    expect(read(video('front')) === 'video of front' && !left('front').length && front.artifacts?.dir === artifactsDir('front'),
      `the final files of a parallel front were not kept: ${JSON.stringify(front.artifacts)}`);
  } catch (error) {
    failures.push(`final files kept from .tmp: ${error.stack ?? error.message}`);
  } finally {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

// A run parked in the middle of a step while it waits for the owner, with a stand-in for Claude: its work is committed
// on its branch and it leaves the working copy, so the project's next run starts and finishes; once the owner answers,
// the parked run resumes on its own branch, in the same session, without what another run left in the copy.
{
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-smoke-parked-'));
  const identity = { GIT_AUTHOR_NAME: 'Smoke', GIT_AUTHOR_EMAIL: 'smoke@example.com', GIT_COMMITTER_NAME: 'Smoke', GIT_COMMITTER_EMAIL: 'smoke@example.com' };
  const env = Object.fromEntries(['CHIEFMATE_DATA', 'CHIEFMATE_SMOKE', 'CHIEFMATE_CLAUDE', ...Object.keys(identity)].map(name => [name, process.env[name]]));
  try {
    for (const entry of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
    const repo = path.join(fixture, 'repo');
    mkdirSync(repo);
    const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, windowsHide: true, stdio: 'pipe', encoding: 'utf8' }).trim();
    git(repo, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(repo, 'app.md'), 'App\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'Start');
    // The stand-in: for A, it leaves a new file and a changed one (and a page as Playwright saves it) and "works" on until
    // it is parked; resumed, it keeps the turn it got and ends. For B, it writes its own file and ends. Each keeps a
    // note in its scratch folder (.tmp/), and B tells whether it found A's there.
    const fake = path.join(fixture, 'fake-claude.mjs');
    const turn = path.join(fixture, 'resumed-turn.txt');
    const bSaw = path.join(fixture, 'b-saw.txt');
    writeFileSync(fake, [
      "import { existsSync, mkdirSync, writeFileSync } from 'node:fs';",
      "const args = process.argv.slice(2);",
      READ_PROMPT + "() => {",
      "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
      "  const id = args[args.indexOf(args.includes('--resume') ? '--resume' : '--session-id') + 1];",
      "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
      `  if (args.includes('--resume')) { writeFileSync(${JSON.stringify(turn)}, prompt); return say({ type: 'result', subtype: 'success', result: 'Done', session_id: id, num_turns: 1 }); }`,
      `  if (!prompt.includes('Park the file')) { writeFileSync(${JSON.stringify(bSaw)}, String(existsSync('.tmp/a-notes.md') || existsSync('.tmp'))); mkdirSync('.tmp', { recursive: true }); writeFileSync('.tmp/b-notes.md', 'B'); writeFileSync('b.md', 'B\\n'); return say({ type: 'result', subtype: 'success', result: 'Done', session_id: id, num_turns: 1 }); }`,
      "  writeFileSync('new.md', 'New\\n'); writeFileSync('app.md', 'App by A\\n'); mkdirSync('.tmp'); writeFileSync('.tmp/a-notes.md', 'A');",
      "  mkdirSync('.playwright-mcp'); writeFileSync('.playwright-mcp/page-1.yml', '- heading \"Inbox\"\\n');",
      "  const browserFiles = args.find((a, i) => args[i - 1] === '--add-dir' && a.includes('chiefmate-browser'));",
      "  if (browserFiles) writeFileSync(browserFiles + '/page-2.yml', '- heading \"Orders\"\\n');",
      "  say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }] } });",
      "  setTimeout(() => say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } }), 500);",
      "  setTimeout(() => say({ type: 'result', subtype: 'success', result: 'too late', session_id: id }), 30000);",
      "});",
    ].join('\n'));
    Object.assign(process.env, identity, { CHIEFMATE_DATA: path.join(fixture, 'records'), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake });
    const load = name => import(pathToFileURL(path.join(fixture, 'src', `${name}.mjs`)).href);
    const { saveConfig } = await load('config');
    const { execute, live } = await load('runs');
    const { readRun, saveRun } = await load('store');
    const { copyHolders, pickNext, queued } = await load('queue');
    const { askOwner, finishRequest, parkRun } = await load('needs');
    saveConfig({
      quick_model: false, max_parallel: 3, limits: { pause_at_5h_window: 1, pause_at_plan_week: 1 },
      mcp_servers: { playwright: { command: 'npx', args: ['@playwright/mcp@latest'] } },
      // The check fails when it sees a scratch folder: Chiefmate's checks run without it.
      projects: { demo: { repository: repo, main_branch: 'main', deliver: 'local', no_trace: false, mcp: ['playwright'], checks: ['node -e "process.exit(require(\'fs\').existsSync(\'.tmp\') ? 1 : 0)"'] } },
    });
    const makeRun = (id, created, instruction) => ({
      id, kind: 'task', project: 'demo', title: id, instruction, created, status: 'queued', branch: `chiefmate/${id}`, steps: [{ agent: 'generalist', status: 'pending', part: instruction }],
    });
    const first = makeRun('parked-a', '2026-11-27T12:00:00.000Z', 'Park the file.');
    const second = makeRun('next-b', '2026-11-27T12:01:00.000Z', 'Write b.');
    saveRun(second);
    const browserFolder = path.join(os.tmpdir(), 'chiefmate-browser', `run-${first.id}`);
    const going = execute(first);
    const copy = path.join(fixture, 'workspaces', 'demo');
    for (let n = 0; n < 200 && !(live.get(first.id)?.process && existsSync(path.join(copy, 'new.md'))); n++) await new Promise(r => setTimeout(r, 50));
    const started = readRun(first.id);
    if (!live.has(first.id)) throw new Error(`the run to park ended first: ${started.status} ${started.result ?? ''} ${JSON.stringify(started.steps.map(s => s.error ?? s.status))}`);
    const call = await askOwner({ run: first.id, step: 1, what: 'Allow the file in the antivirus', wait: true });
    expect(parkRun(first.id, { by: 'manager' }).request === call.id, 'the run going on was not parked on its call');
    await going;
    const parked = readRun(first.id);
    expect(parked.status === 'paused' && parked.parked?.committed && !parked.shelf && parked.steps[0].paused?.why === 'park' && parked.steps[0].paused?.request === call.id,
      `the parked run did not commit its work and keep its step: ${JSON.stringify({ status: parked.status, parked: parked.parked, shelf: parked.shelf, paused: parked.steps[0].paused })}`);
    expect(git(copy, 'status', '--porcelain') === '' && git(copy, 'log', '-1', '--format=%s', first.branch) === `Chiefmate: work in progress (${first.id})`,
      "the parked run's work was not committed on its branch");
    // The page Playwright saved stays in the copy, out of git: the step started with it in the local exclude, once.
    const excluded = readFileSync(path.join(copy, '.git', 'info', 'exclude'), 'utf8');
    expect(!git(copy, 'show', '--name-only', '--format=', first.branch).includes('.playwright-mcp') && existsSync(path.join(copy, '.playwright-mcp', 'page-1.yml'))
      && excluded.match(/^\.playwright-mcp\/$/gm)?.length === 1 && excluded.match(/^\.tmp\/$/gm)?.length === 1,
      `the parked run's commit took the page Playwright saved, or the local exclude doesn't keep it out once: ${JSON.stringify(excluded)}`);
    // The run's own folder for the browser's files, outside the copy and given to the step: kept while it is parked.
    expect(existsSync(path.join(browserFolder, 'page-2.yml')), "the parked step's browser files were not in the run's folder outside the working copy, or didn't stay while it waits");
    // The step's context report shows that folder, apart from the folders compared between steps.
    const { readRecorded } = await load('context');
    const recorded = readFileSync(path.join(fixture, 'records', 'runs', first.id, '01-generalist.context.md'), 'utf8');
    expect(recorded.includes(`- The browser's files, this run's own (--add-dir): \`${browserFolder}\``) && !readRecorded(recorded).addDirs.includes(browserFolder),
      "the step's context report doesn't show the run's browser folder, or compares it between steps");
    // The project's next run takes the copy and finishes.
    expect(pickNext(queued(), [], 3, Date.now(), copyHolders()).some(r => r.id === second.id), "a parked run still keeps its project's working copy");
    await execute(readRun(second.id));
    expect(readRun(second.id).status === 'done', `the next run of the project did not go on while the other was parked: ${readRun(second.id).result ?? readRun(second.id).note}`);
    // It started without the parked run's scratch, which was kept aside, and its checks didn't see its own.
    const store = path.join(fixture, 'workspaces', '.scratch', 'demo');
    expect(readFileSync(bSaw, 'utf8') === 'false' && existsSync(path.join(store, first.id, 'tmp', 'a-notes.md')) && existsSync(path.join(copy, '.tmp', 'b-notes.md')),
      `the next run found the parked run's scratch folder, or it was not kept aside: ${existsSync(bSaw) && readFileSync(bSaw, 'utf8')}`);
    expect(readRun(second.id).checks?.length === 1 && readRun(second.id).checks.every(c => c.ok), `the project's checks saw the scratch folder: ${JSON.stringify(readRun(second.id).checks)}`);
    // What a run left in the copy, then the owner's answer: the parked run resumes first, on its own branch.
    writeFileSync(path.join(copy, 'app.md'), 'Left by another run\n');
    writeFileSync(path.join(copy, 'stray.md'), 'Left by another run\n');
    finishRequest(first.id, call.id);
    expect(readRun(first.id).status === 'queued' && queued()[0]?.id === first.id, 'the answered run did not go back to the front of the queue');
    await execute(readRun(first.id));
    const done = readRun(first.id);
    const files = git(copy, 'ls-tree', '-r', '--name-only', first.branch).split('\n');
    expect(done.status === 'done' && files.includes('new.md') && !files.includes('stray.md') && !files.includes('b.md') && !files.some(f => f.includes('.playwright-mcp'))
      && git(copy, 'show', `${first.branch}:app.md`) === 'App by A',
      `the parked run did not resume on its own work: ${done.status} ${done.result ?? ''} ${files.join(',')}`);
    expect(!existsSync(browserFolder), "the run's browser files were not removed when its step ended");
    expect(existsSync(turn) && /parked your run/.test(readFileSync(turn, 'utf8')) && readFileSync(turn, 'utf8').includes('Allow the file in the antivirus'),
      'the resumed step was not told it was parked and what the owner answered');
    expect(git(copy, 'ls-tree', '-r', '--name-only', second.branch).split('\n').includes('b.md'), "the next run's branch lost its work");
    // The parked run got its own scratch back; the delivered run's was kept aside, then deleted.
    expect(existsSync(path.join(copy, '.tmp', 'a-notes.md')) && !existsSync(path.join(copy, '.tmp', 'b-notes.md')) && !existsSync(path.join(store, second.id)) && !existsSync(path.join(store, first.id)),
      `the parked run did not get its scratch folder back alone, or the delivered run's was kept: ${existsSync(store) ? readdirSync(store).join(',') : 'no store'}`);
  } catch (error) {
    failures.push(`parked run in a run: ${error.stack ?? error.message}`);
  } finally {
    const browserRoot = path.join(os.tmpdir(), 'chiefmate-browser');
    for (const id of ['parked-a', 'next-b']) rmSync(path.join(browserRoot, `run-${id}`), { recursive: true, force: true });
    if (existsSync(browserRoot) && !readdirSync(browserRoot).length) rmSync(browserRoot, { recursive: true, force: true });
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

if (failures.length) {
  console.error(`Smoke test failed:\n${failures.map(f => `  - ${f}`).join('\n')}\n\nServer output:\n${output}`);
  process.exitCode = 1;
} else {
  console.log(`OK: a temporary Chiefmate answered on port ${port}.`);
}
