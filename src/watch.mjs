// The watchdog: Chiefmate checked from outside its own process, every 10 minutes, by the Windows task
// "\Chiefmate\Watchdog" (scripts/install.ps1 creates it; it runs "node src/cli.mjs watch"). Being apart from Chiefmate,
// it sees Chiefmate stopped, hung or stuck, during and after its updates too. The checks use no AI (findProblems).
// A server that went down with no stop from Chiefmate (crashed, or ended from outside) it starts again at once, by
// itself (wentDown, startAgain). Only when Chiefmate is stuck does it call the rescuer: Claude Code with a closed list
// of safe actions (restart Chiefmate, stop orphan processes, resume a run: "rescue" in src/cli.mjs); anything else is
// left for the owner.
// The owner hears of it in a Windows notification, and the manager through its news ("watchdog").
// The owner may call the same rescuer at once (the SOS: the app's button, the desktop shortcut, "socorro" on Telegram):
// "node src/cli.mjs sos", in a process of its own, so a restart of Chiefmate doesn't stop it (sosNow, callRescuerNow).
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { denyRules } from './access.mjs';
import { loadConfig } from './config.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { isLocked, ownerKeyFile, secretsFolder } from './lockdown.mjs';
import { reportEvent } from './news.mjs';
import { notify } from './notify.mjs';
import { aliveNote, offOnPurpose } from './power.mjs';
import { readState } from './store.mjs';
import { clip, DATA, ensureDir, languageName, now, readJson, ROOT, stamp, writeJson } from './util.mjs';

const MINUTE = 60_000;
// A problem seen in two checks in a row (10 minutes apart) is no passing moment.
const PERSIST_MS = 15 * MINUTE;
// The longest a run may go without a new action, an update may take to install, or wait to be installed.
const SILENT_MS = 60 * MINUTE;
const INSTALLING_MS = 75 * MINUTE;
const WAITING_MS = 2 * 60 * MINUTE;
// The same notice goes to the owner and the manager again only after this long.
const RENOTIFY_MS = 6 * 60 * MINUTE;
// An orphan process: one the crew's work left behind, alive for at least this long after its parent ended.
const ORPHAN_MS = 30 * MINUTE;
const LOW_MEMORY = 0.08;
const CHIEFMATE_RAM = 2 * 1024 ** 3;
// A rescue the server claimed for the owner's SOS holds the place this long, until its process takes it over.
const LAUNCH_MS = 2 * MINUTE;
// A "socorro" read this long after it was sent (the computer asleep, Chiefmate off on purpose) calls no rescuer.
const LATE_MS = 30 * MINUTE;
// Chiefmate notes it is alive every minute (data/alive.json, beat in src/power.mjs): a note this old means no server
// has noted it twice in a row, which an update's restart (a minute or two) never does.
const BEAT_STALE_MS = 3 * MINUTE;
// Where the owner's SOS came from, as the rescuer and the manager read it.
const CALLED_FROM = { app: "the app's SOS button", shortcut: 'the desktop shortcut', telegram: 'Telegram', terminal: 'a terminal' };

/** "watchdog" in the settings: { "rescuer": true, "model": null (the default_model), "max_minutes": 15, "every_minutes": 60 }. */
export function watchSettings(config = loadConfig()) {
  const w = config.watchdog ?? {};
  return {
    rescuer: w.rescuer !== false,
    model: w.model || config.default_model || 'claude-opus-5-5',
    maxMinutes: Math.max(3, Number(w.max_minutes) || 15),
    // The rescuer is called at most once in this many minutes.
    everyMinutes: Math.max(10, Number(w.every_minutes) || 60),
  };
}

const watchDir = () => ensureDir(path.join(DATA, 'watch'));
const stateFile = () => path.join(DATA, 'watch', 'state.json');
export const readWatch = () => readJson(stateFile(), { seen: {}, notified: {}, rescues: [], resumed: {} });
const saveWatch = s => writeJson(path.join(watchDir(), 'state.json'), s);
const port = (config = loadConfig()) => Number(process.env.CHIEFMATE_PORT) || config.port || 4747;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const age = (iso, at) => (iso ? at - Date.parse(iso) : 0);

/** One line in data/watch/watch.log (kept under half a megabyte). */
function log(line) {
  const file = path.join(watchDir(), 'watch.log');
  try {
    if (existsSync(file) && statSync(file).size > 512 * 1024) renameSync(file, `${file}.old`);
    appendFileSync(file, `${now()} ${line}\n`);
  } catch {
    // the log never stops the watchdog
  }
}

/** What a rescue action did: in the log, and in plain words for the owner ("acted": the SOS's report, runRescue). */
function did(line, said) {
  log(line);
  const watch = readWatch();
  saveWatch({ ...watch, acted: [...(watch.acted ?? []), { at: now(), text: said }].slice(-20) });
}

async function api(route, body, { timeout = 15_000, config } = {}) {
  const r = await fetch(`http://localhost:${port(config)}${route}`, {
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-chiefmate': '1' }, body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(timeout),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
  return data;
}

/** Whether Chiefmate answers, tried a few times: a restart after an update takes up to about 40 seconds. */
async function alive({ tries = 4, gap = 20_000, config } = {}) {
  for (let i = 0; i < tries; i++) {
    if (await api('/api/health', null, { config }).then(() => true, () => false)) return true;
    if (i < tries - 1) await sleep(gap);
  }
  return false;
}

function powershell(script, timeout = 60_000) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) =>
      error ? reject(error) : resolve(String(stdout)),
    );
  });
}

/** Every process, with its parent and when it started (Windows only; elsewhere, none). */
export async function processList() {
  if (process.platform !== 'win32') return [];
  const raw = JSON.parse((await powershell(
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ pid = $_.ProcessId; parent = $_.ParentProcessId; name = $_.Name; cmd = $_.CommandLine; ram = $_.WorkingSetSize; created = if ($_.CreationDate) { $_.CreationDate.ToString('o') } else { $null } } } | ConvertTo-Json -Compress",
  )) || '[]');
  return (Array.isArray(raw) ? raw : [raw]).map(p => ({ ...p, name: p.name ?? '', cmd: p.cmd ?? '', ram: Number(p.ram) || 0 }));
}

/** The kinds of process the crew's work starts, and only those: git, Claude Code headless, Codex exec and Grok headless. */
export function crewKind(p) {
  const name = String(p.name).toLowerCase();
  // git's own daemons (fsmonitor, credential cache) outlive their parent by design: never orphans.
  if (/^git(-remote-https?)?\.exe$/.test(name)) return /--daemon\b/.test(p.cmd) ? null : 'git';
  if (name === 'claude.exe' && /\s-p(\s|$)|--output-format\s+stream-json/.test(p.cmd)) return 'claude';
  if (name === 'codex.exe' && /\bexec\b/.test(p.cmd)) return 'codex';
  if (name === 'grok.exe' && /--prompt-file\b/.test(p.cmd)) return 'grok';
  return null;
}

/**
 * The orphan processes: of a crew kind (crewKind), alive for at least minAge, and whose parent is gone (or is a newer
 * process that took over its id: Windows reuses them). Nothing else is ever an orphan.
 */
export function orphansIn(list, at = Date.now(), minAge = ORPHAN_MS) {
  const byPid = new Map(list.map(p => [p.pid, p]));
  return list.filter(p => {
    if (!crewKind(p) || age(p.created, at) < minAge) return false;
    const parent = byPid.get(p.parent);
    return !parent || (parent.created && p.created && Date.parse(parent.created) > Date.parse(p.created));
  });
}

/**
 * Why a Claude account starts no run now, on purpose, as the queue reads it (withinAccounts in src/queue.mjs, checkLimits
 * in src/runs.mjs), or null: "parallel" (its runs at once all going on), "five_hour" (its 5-hour window at the
 * session's pause), "seven_day" (its week at its pause, or used up) or "waiting" (one of its runs already waits for a
 * limit). account: from the state's "accounts" (accountsStatus in src/spending.mjs); going: its runs going on; waits:
 * its runs waiting for a limit.
 */
export function accountHold(account, { going = 0, waits = 0, at = Date.now() } = {}) {
  if (going >= (account.session?.parallel ?? Infinity)) return 'parallel';
  const five = account.usage?.five_hour;
  const pause = account.session?.limit;
  if (pause && typeof five?.used === 'number' && five.used >= pause && five.resets && Date.parse(five.resets) > at) return 'five_hour';
  if (account.week_holds) return 'seven_day';
  return waits > 0 ? 'waiting' : null;
}

/**
 * Why the queue holds a run on purpose (tick in src/queue.mjs), or null: "hold" (held by the owner or the manager, or
 * behind the owner's "Do now": its "hold" in the state), "focus" (its project paused, or out of the owner's focus: the
 * state's "steer", src/steer.mjs), "terminal" (the owner's free terminal open on its project and the crew not let go
 * on, src/terminal.mjs), "alarm" (an emergency alarm holds it: everything in a total lockdown, else the run behind it
 * and its project's, src/lockdown.mjs), "quarantine" (its project waits for a file the antivirus probably took, which
 * the owner is told of apart, src/quarantine.mjs) or "copy" (it waits for the run of its project that keeps the working
 * copy: that one goes first, and is itself checked). run: one of the state's queue; state: the /api/state.
 */
export function queueHold(run, state) {
  if (run.hold || run.onHold) return 'hold';
  const alarm = state.lockdown;
  if (alarm?.active || alarm?.contained?.runs?.includes(run.id) || alarm?.contained?.projects?.includes(run.project)) return 'alarm';
  if ((state.steer?.projects ?? []).find(p => p.id === run.project)?.hold) return 'focus';
  if ((state.sessions?.open ?? []).some(s => s.terminal && s.project === run.project && !s.released)) return 'terminal';
  if (run.quarantine) return 'quarantine';
  if (run.copyWait) return 'copy';
  return null;
}

/**
 * The checks, with no AI. health: whether Chiefmate answered; state: its /api/state (null when it didn't);
 * memory: { free, total }; orphans: from orphansIn; seen: when each problem was first seen (by id), from the last
 * checks; lastCheck: when the last check ran; down: its server gone (wentDown). Returns [{ id, level: "stuck" (the
 * rescuer may act) or "warn" (the owner and the manager hear of it), text (in English, for the rescuer and the manager),
 * say (for the owner), call (the subject, for a problem that also calls the owner on the emergency channel) }].
 */
export function findProblems({ health, state, memory, orphans = [], seen = {}, lastCheck = null, at = Date.now(), off = false, down = null }) {
  const problems = [];
  const add = (id, level, text, say, call = null) => problems.push({ id, level, text, say, ...(call ? { call } : {}) });
  const lasting = id => age(seen[id], at) >= PERSIST_MS;
  // Stopped by the owner (the power modes, src/power.mjs): off on purpose, and left off. A restart from Chiefmate is not,
  // once the computer is back: Chiefmate is meant to start again.
  if (!health && off) {
    // nothing to do: it starts again when the owner opens it
  } else if (!health && down) {
    add('server_down', 'stuck', `Chiefmate's server is gone: no answer to /api/health for about a minute, nothing listens on its port and its note of being alive stopped at ${down.beat}${down.pid ? ` (process ${down.pid})` : ''}, with no stop from Chiefmate: it crashed or was ended from outside.`, t("Chiefmate doesn't answer: it is stopped or hung."));
  } else if (!health) {
    add('server_down', 'stuck', "Chiefmate doesn't answer on its port (no answer to /api/health for about a minute): it is stopped or hung.", t("Chiefmate doesn't answer: it is stopped or hung."));
  } else if (state) {
    const running = state.running ?? [];
    const installing = state.update?.installing ?? null;
    // Each run on its project's Claude account: one that holds on purpose (accountHold) starts none of its runs.
    const accounts = state.accounts ?? [];
    const accountOf = project => accounts.find(a => a.projects?.includes(project)) ?? null;
    const holds = new Map(accounts.map(a => [a.id, accountHold(a, {
      going: running.filter(x => accountOf(x.project) === a).length,
      waits: (state.queue ?? []).filter(r => r.status === 'waiting' && r.notBefore && Date.parse(r.notBefore) > at && accountOf(r.project) === a).length,
      at,
    })]));
    // A run ready to start, held by nothing on purpose (queueHold), with room for it on its account and in all, its
    // project free and no update going on, that doesn't start.
    const ready = (state.queue ?? []).filter(r => r.status === 'queued' && (!r.notBefore || Date.parse(r.notBefore) <= at) && !running.some(x => x.project === r.project)
      && !queueHold(r, state) && !holds.get(accountOf(r.project)?.id));
    // On standby (or stopping), nothing starts on purpose.
    const held = !!state.power && state.power.mode !== 'on';
    if (ready.length && !installing && !held && running.length < (state.parallel?.max ?? 3)) {
      const on = r => (accounts.length > 1 && accountOf(r.project) ? `, account ${accountOf(r.project).name ?? accountOf(r.project).id}` : '');
      const text = `The queue is stuck: ${ready.map(r => `"${r.title}" [${r.id}] (${r.project}${on(r)})`).join(', ')} ready to start, with room for it, and nothing starts.`;
      if (lasting('queue_stuck')) add('queue_stuck', 'stuck', text, t('The queue is stuck: {count} run(s) ready and nothing starts.', { count: ready.length }));
      else add('queue_stuck', 'pending', text, '');
    }
    for (const r of running) {
      const last = r.actions?.at(-1)?.at ?? r.stepStarted ?? r.started;
      if (r.needsYou || r.talking || age(last, at) < SILENT_MS) continue;
      add(`run_silent:${r.id}`, 'stuck', `The run "${r.title}" [${r.id}] (${r.project}) has done nothing for ${Math.round(age(last, at) / MINUTE)} minutes (step ${r.step ?? '-'}, ${r.agent ?? 'preparing'}).`, t('The run "{title}" has done nothing for {minutes} min.', { title: r.title, minutes: Math.round(age(last, at) / MINUTE) }));
    }
    if (installing && age(installing.since, at) >= INSTALLING_MS) {
      add('update_stuck', 'stuck', `An update of Chiefmate has been installing for ${Math.round(age(installing.since, at) / MINUTE)} minutes (stage ${installing.stage}).`, t('An update of Chiefmate has been installing for {minutes} min.', { minutes: Math.round(age(installing.since, at) / MINUTE) }));
    }
    // An approved update not installed: in "wait" mode with the crew at work, that is expected.
    const update = state.update ?? {};
    if (update.waiting > 0 && !installing && !(update.mode === 'wait' && running.length)) {
      const text = `An approved update of Chiefmate (${update.waiting} change(s)) has waited for over ${WAITING_MS / 3600_000} hours${update.blocked ? `, blocked (${update.blocked})` : ''}.`;
      if (age(seen.update_waiting, at) >= WAITING_MS) add('update_waiting', update.blocked ? 'warn' : 'stuck', text, t('An approved update has been waiting for hours.'));
      else add('update_waiting', 'pending', text, '');
    }
    for (const s of state.sessions?.open ?? []) {
      if (['starting', 'login'].includes(s.status) && age(s.started, at) >= PERSIST_MS) {
        add(`session_stuck:${s.id}`, 'warn', `The live session "${s.name}" [${s.id}] has been "${s.status}" for ${Math.round(age(s.started, at) / MINUTE)} minutes.`, t('The live session "{name}" has not started.', { name: s.name }));
      }
      if (s.lastTurn && s.lastTurn.ok === false && (!lastCheck || s.lastTurn.at > lastCheck)) {
        add(`session_error:${s.id}:${s.lastTurn.at}`, 'warn', `The last turn of the live session "${s.name}" [${s.id}] ended with an error.`, t('The live session "{name}" ended its last turn with an error.', { name: s.name }));
      }
    }
    // The manager's answers keep failing (src/manager.mjs): a warning, never for the rescuer (nothing in its list fixes
    // code or Claude Code). It calls the owner on the emergency channel too, when one is set up (src/escalation.mjs).
    const failing = state.manager?.failing;
    if (failing) {
      const where = failing.where ? ` (${failing.where})` : '';
      add(`manager_failing:${failing.since}`, 'warn', `The manager's answers keep failing since ${failing.since}: ${failing.count >= 2 ? `${failing.count} in a row` : 'the same error again'}, the last at ${failing.at}: ${failing.error}${where}${failing.before ? ", in Chiefmate's own code before Claude Code got anything" : ''}. A fix in the code is for the owner ("Call engineering" on the app's notice).`, t('The manager is failing: {what}', { what: failing.text ?? failing.error }), t('Chiefmate: the manager is failing'));
    }
    const ram = state.computer?.chiefmate?.ram ?? 0;
    if (ram >= CHIEFMATE_RAM) add('chiefmate_ram', 'warn', `Chiefmate itself uses ${Math.round(ram / 1024 ** 2)} MB of memory.`, t('Chiefmate itself uses {mb} MB of memory.', { mb: Math.round(ram / 1024 ** 2) }));
  }
  if (memory?.total && memory.free / memory.total < LOW_MEMORY) {
    add('memory_low', 'warn', `This computer has only ${Math.round((memory.free / memory.total) * 100)}% of its memory free.`, t('Only {percent}% of the memory is free.', { percent: Math.round((memory.free / memory.total) * 100) }));
  }
  if (orphans.length) {
    add('orphans', 'stuck', `Orphan processes left by the crew's work: ${orphans.map(p => `${p.name} ${p.pid} (${Math.round(p.ram / 1024 ** 2)} MB, since ${p.created})`).join(', ')}.`, t('{count} orphan process(es) left by the crew.', { count: orphans.length }));
  }
  return problems;
}

/**
 * Whether Chiefmate's server is gone (crashed, or ended from outside) rather than hung or restarting, once it doesn't
 * answer and is not off on purpose: nothing listens on its port (listening: listener's answer; undefined when the port
 * couldn't be read) and its note of being alive (note: data/alive.json, { at, pid }) is BEAT_STALE_MS old or more.
 * Returns { beat, pid } from that note, or null: a server still on its port, a recent note (an update's restart) and
 * no note at all are left to the rescuer.
 */
export function wentDown({ note, listening, at = Date.now() }) {
  if (listening !== null || !note?.at || age(note.at, at) < BEAT_STALE_MS) return null;
  return { beat: note.at, pid: note.pid ?? null };
}

/**
 * The crew's processes a server gone left running (crewUnder its process, from its note of being alive): only those
 * started before that note, since Windows reuses process ids and nothing started after it is the server's.
 */
export function crewLeft(down, list) {
  if (!down?.pid) return [];
  const before = Date.parse(down.beat);
  return crewUnder(down.pid, list).filter(p => p.created && Date.parse(p.created) <= before);
}

/**
 * What the watchdog sees now: health, state, memory, the processes and the orphans among them, with the problems, and
 * its server gone (down). Changes nothing.
 */
export async function look(config = loadConfig(), watch = readWatch(), { quick = false } = {}) {
  const health = await alive({ tries: quick ? 1 : 4, config });
  const state = health ? await api('/api/state', null, { config, timeout: 30_000 }).catch(() => null) : null;
  let processes = null;
  let orphans = [];
  try {
    processes = await processList();
    orphans = orphansIn(processes);
  } catch {
    // the process list is a help, not a must
  }
  const memory = { free: os.freemem(), total: os.totalmem() };
  // stopped or shut down by the owner; not a restart once the computer is back (src/power.mjs)
  const off = !health && offOnPurpose(readState().power);
  // its server gone, on Windows, where the watchdog starts it again (startChiefmate)
  const down = !health && !off && process.platform === 'win32' ? wentDown({ note: aliveNote(), listening: await listener(config).catch(() => undefined) }) : null;
  const problems = findProblems({ health, state, memory, orphans, seen: watch.seen ?? {}, lastCheck: watch.last?.at ?? null, off, down });
  return { health, state, processes, orphans, problems, down };
}

/**
 * Calls the owner outside the app about problems that need it (their "call"): the emergency channel (src/escalation.mjs:
 * Telegram, else the e-mail), when one is set up. send: a stand-in for the tests. Never throws; returns what it sent.
 */
export async function callOwner(problems, { send = null } = {}) {
  try {
    const warn = send ?? (await import('./escalation.mjs')).warnOwner;
    const sent = await warn({ subject: problems[0].call, text: problems.map(p => p.say).join('\n') });
    if (sent?.channels?.length) log(`called the owner (${sent.channels.join(', ')}): ${problems.map(p => p.id).join(',')}`);
    else if (sent?.errors?.length) log(`could not call the owner: ${clip(sent.errors.map(e => `${e.channel}: ${e.error}`).join('; '), 300)}`);
    return sent;
  } catch (error) {
    log(`could not call the owner: ${clip(error.message, 200)}`);
    return null;
  }
}

/** Tells the manager, through the running Chiefmate; when it doesn't answer, the news waits for its next start. */
async function tellManager(text, config) {
  try {
    await api('/api/watchdog', { text }, { config });
  } catch {
    reportEvent('watchdog', text, { config, later: true });
  }
}

/**
 * Chiefmate's server gone (look's "down"): the watchdog starts it again at once, as the sign-in does, with no rescuer
 * (no AI, no hourly limit), and keeps it in "downs" (data/watch/state.json, the latest 20) and its log. First it stops
 * what the server's crew left running (crewLeft in processes, the list look read), as a restart does, so a step resumed
 * after the start never meets its own Claude Code still at work. Once it answers, the owner (a Windows notification)
 * and the manager (its news) hear of it at once. start, stop, notice, tell: stand-ins for the tests. Returns whether it
 * answers again.
 */
export async function startAgain(down, { config = loadConfig(), processes = [], start = startChiefmate, stop = stopPids, notice = notify, tell = tellManager } = {}) {
  const left = crewLeft(down, processes ?? []);
  try {
    if (left.length) await stop(left.map(p => p.pid));
  } catch (error) {
    log(`could not stop what the server left: ${clip(error.message, 200)}`);
  }
  const answers = await start(config).catch(error => {
    log(`could not start Chiefmate: ${clip(error.message, 200)}`);
    return false;
  });
  const stopped = left.map(p => `${p.name} ${p.pid}`);
  const watch = readWatch();
  saveWatch({ ...watch, downs: [...(watch.downs ?? []), { at: now(), beat: down.beat, pid: down.pid, stopped, answers }].slice(-20) });
  const last = `its last note of being alive at ${down.beat}${down.pid ? ` (process ${down.pid})` : ''}`;
  const crew = stopped.length ? `, after stopping what its crew left running (${stopped.join(', ')})` : '';
  log(`server gone (${last}, nothing on its port): started it again${crew}, ${answers ? 'it answers' : 'it does not answer'}`);
  if (answers) {
    notice(t('Chiefmate watchdog'), t('Chiefmate went down without a stop, at about {time}, and the watchdog started it again: it answers.', { time: formatDateTime(down.beat) }), 'chiefmate:operations');
    await tell(`Chiefmate's server went down with no stop from Chiefmate (${last}; nothing listened on its port): it crashed or was ended from outside. The watchdog started it again at once, with no rescuer${crew}, and it answers on /api/health; the runs it cut off go back to the queue at its start.`, config);
  }
  return answers;
}

/**
 * One check ("node src/cli.mjs watch"): looks, starts again a server gone (startAgain), remembers when each problem was
 * first seen, tells the owner and the manager of what is new and calls the rescuer when Chiefmate is stuck. dryRun:
 * only looks (nothing is saved, said or done). see, start, stop, call, answers, notice, tell: stand-ins for the tests
 * (the look, the start, stopping processes, the rescuer, its check that Chiefmate answers, the owner's notification,
 * the manager's news). Returns { problems, rescue, told }.
 */
export async function watchOnce({ dryRun = false, config = loadConfig(), see = () => look(config, readWatch(), { quick: dryRun }), start = startChiefmate, stop = stopPids, call = callRescuer, answers, notice = notify, tell = tellManager } = {}) {
  const watch = readWatch();
  const at = Date.now();
  const seen = { ...(watch.seen ?? {}) };
  let result = await see();
  if (dryRun) return { ...result, rescue: null, told: [] };
  const settings = watchSettings(config);
  // Gone, not hung: started again at once, unless a rescue is at work (it may be starting it), then a look again.
  if (result.down && !rescueGoingOn(readWatch(), at, settings)) {
    if (await startAgain(result.down, { config, processes: result.processes, start, stop, notice, tell })) result = await see();
    else {
      for (const p of result.problems.filter(p => p.id === 'server_down')) {
        Object.assign(p, { text: `${p.text} The watchdog started it again at once, but it still does not answer.`, say: t("Chiefmate went down without a stop and didn't come back when the watchdog started it again.") });
      }
    }
  }
  // The first time each problem was seen; a problem gone is forgotten.
  for (const id of Object.keys(seen)) if (!result.problems.some(p => p.id === id)) delete seen[id];
  for (const p of result.problems) seen[p.id] ??= new Date(at).toISOString();
  const notified = Object.fromEntries(Object.entries(watch.notified ?? {}).filter(([id]) => seen[id]));
  const reportable = result.problems.filter(p => p.level !== 'pending');
  const stuck = reportable.filter(p => p.level === 'stuck');
  // Read again: the owner's SOS may have started or ended a rescue while this check looked.
  const latest = readWatch();
  const busy = !!rescueGoingOn(latest, at, settings);
  const rescueNow = stuck.length > 0 && settings.rescuer && !busy && !limitingRescue(latest.rescues, stuck, at, settings);
  const checked = new Date(at).toISOString();
  saveWatch({ ...latest, seen, notified, last: { at: checked, problems: result.problems.map(p => p.id) } });
  // What is new calls the owner on the emergency channel first, when it should (a rescue takes minutes).
  const fresh = reportable.filter(p => !notified[p.id] || age(notified[p.id], at) >= RENOTIFY_MS);
  if (fresh.some(p => p.call)) await callOwner(fresh.filter(p => p.call));

  if (rescueNow) {
    const rescue = await runRescue(result, { config, settings, call, notice, tell, ...(answers ? { answers } : {}) });
    const after = readWatch();
    saveWatch({ ...after, notified: { ...after.notified, ...Object.fromEntries(reportable.map(p => [p.id, checked])) } });
    return { ...result, rescue, told: reportable.map(p => p.id) };
  }

  // No rescue now (it is off, ran within the hour or is going on): the owner and the manager hear of what is new.
  const told = fresh;
  if (told.length) {
    const after = readWatch();
    after.notified = { ...after.notified, ...Object.fromEntries(told.map(p => [p.id, checked])) };
    saveWatch(after);
    const why = !stuck.length ? '' : !settings.rescuer ? ' (the rescuer is off)' : busy ? ' (the rescuer is at work)' : ' (the rescuer already acted within the hour)';
    notice(t('Chiefmate watchdog'), told.map(p => p.say).join(' '), 'chiefmate:operations', { urgent: told.some(p => p.level === 'stuck') });
    await tell(`The watchdog found${why}: ${told.map(p => p.text).join(' ')}`, config);
  }
  log(result.problems.length ? `problems ${result.problems.map(p => `${p.id}(${p.level})`).join(',')}${told.length ? ' told' : ''}` : 'ok');
  return { ...result, rescue: null, told: told.map(p => p.id) };
}

/**
 * The rescue that holds the watchdog's own for every_minutes, or null: the last one it started, or an SOS that saw one
 * of the stuck problems found now (stuck). An SOS on anything else, or on nothing (the owner trying the button), never
 * holds the rescue of a problem it didn't see.
 */
export function limitingRescue(rescues = [], stuck = [], at = Date.now(), settings = watchSettings()) {
  const ids = new Set(stuck.map(p => p.id));
  const last = rescues.findLast(r => (r.by ?? 'watchdog') === 'watchdog' || (r.problems ?? []).some(id => ids.has(id)));
  return last && age(last.at, at) < settings.everyMinutes * MINUTE ? last : null;
}

/** Whether a process runs: signal 0 only looks (EPERM: it runs, as another user). */
export function processRuns(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/**
 * The rescue going on ({ pid, since, by, telegram }), or null: while its process runs (runs: a stand-in for the tests),
 * for the rescuer's limit and 5 minutes more at most; one the server claimed for an SOS (no pid yet) holds for LAUNCH_MS.
 */
export function rescueGoingOn(watch = readWatch(), at = Date.now(), settings = watchSettings(), runs = processRuns) {
  const r = watch.rescuing;
  if (!r?.since) return null;
  if (!r.pid) return age(r.since, at) < LAUNCH_MS ? r : null;
  return age(r.since, at) < (settings.maxMinutes + 5) * MINUTE && runs(r.pid) ? r : null;
}

/** Who called a rescue, in the owner's words. */
export function calledBy(by) {
  switch (by) {
    case 'app': return t("the app's SOS button");
    case 'shortcut': return t('the desktop shortcut');
    case 'telegram': return t('Telegram');
    case 'terminal': return t('a terminal');
    default: return t('the watchdog');
  }
}

/** A rescue's record in plain words, for the owner: its diagnosis, what its actions did and what needs them. */
export function rescueLines(r) {
  return [
    r.ok ? t('Diagnosis: {what}', { what: r.summary || t('the rescuer gave no summary.') }) : t('The rescuer could not act: {error}', { error: r.error ?? '?' }),
    r.done?.length ? t('What it did: {what}', { what: r.done.join(' ') }) : t('What it did: nothing.'),
    r.needs ? t('Needs you: {what}', { what: r.needs }) : t('Needs you: no.'),
  ];
}

/**
 * A rescue: the rescuer called on what was found, then the owner (a Windows notification; on Telegram too when a
 * "socorro" came for it: rescuing.telegram) and the manager hear what it found and did. by: "watchdog" (Chiefmate
 * stuck) or where the owner's SOS came from (CALLED_FROM). Kept in "rescues" with what its actions did, in plain words
 * ("done", from "acted"), and whether Chiefmate answers after it (/api/health: "answers"), which comes first in what
 * needs the owner when it doesn't, whatever the rescuer concluded. call, answers, notice, tell, warn: stand-ins for the
 * tests; onAction: each action, as it goes. Returns the record, with the rescuer's actions.
 */
export async function runRescue(found, { by = 'watchdog', config = loadConfig(), settings = watchSettings(config), call = callRescuer, onAction = null, answers = () => alive({ tries: 2, gap: 15_000, config }), notice = notify, tell = tellManager, warn = null } = {}) {
  const since = now();
  const before = readWatch();
  saveWatch({ ...before, rescuing: { pid: process.pid, since, by, telegram: !!before.rescuing?.telegram } });
  const rescue = await call(found, config, settings, { by, onAction }).catch(error => ({ ok: false, error: error.message, summary: '', needs: '', actions: [], report: '', log: null }));
  const up = await answers();
  const after = readWatch();
  const telegram = !!after.rescuing?.telegram;
  delete after.rescuing;
  const seen = found.problems.filter(p => p.level !== 'pending');
  const record = {
    since, at: now(), by, problems: seen.map(p => p.id), ok: rescue.ok, summary: rescue.summary, answers: up,
    needs: up ? rescue.needs : [t('Chiefmate still does not answer.'), rescue.needs].filter(Boolean).join(' '),
    done: (after.acted ?? []).filter(a => a.at >= since).map(a => a.text), report: rescue.report ?? '', log: rescue.log,
    ...(rescue.ok ? {} : { error: rescue.error ?? '?' }),
  };
  after.rescues = [...(after.rescues ?? []), record].slice(-30);
  saveWatch(after);
  const [said, , needs] = rescueLines(record);
  notice(by === 'watchdog' ? t('Chiefmate watchdog') : t('Chiefmate SOS'), [said, record.needs ? needs : ''].filter(Boolean).join(' '), 'chiefmate:operations', { urgent: !!record.needs || !rescue.ok });
  const what = by === 'watchdog' ? `The watchdog found Chiefmate stuck: ${seen.filter(p => p.level === 'stuck').map(p => p.text).join(' ')}` : `${config.owner || 'The owner'} called the rescuer (the SOS, from ${CALLED_FROM[by] ?? by}); the watchdog's checks found: ${seen.map(p => p.text).join(' ') || 'nothing'}.`;
  await tell(`${what} The rescuer ${rescue.ok ? 'acted' : `could not act (${rescue.error})`}: ${rescue.summary || '-'}${rescue.actions.length ? ` Its actions: ${rescue.actions.join('; ')}.` : ''} After it, Chiefmate ${up ? 'answers' : 'still does not answer'} on /api/health. Needs the owner: ${record.needs || 'no'}.${rescue.log ? ` Its full log: ${rescue.log}.` : ''}`, config);
  // The "socorro" sent on Telegram gets its answer there (src/escalation.mjs: every linked chat, else the e-mail).
  if (telegram) {
    try {
      await (warn ?? (await import('./escalation.mjs')).warnOwner)({ subject: t('Chiefmate: the rescuer finished'), text: rescueLines(record).join('\n') });
    } catch (error) {
      log(`could not answer on Telegram: ${clip(error.message, 200)}`);
    }
  }
  log(`rescue${by === 'watchdog' ? '' : ` (sos: ${by})`} ${record.problems.join(',') || '-'} ok=${rescue.ok} ${clip(rescue.summary || rescue.error, 200)}`);
  return { ...record, actions: rescue.actions };
}

/** The answer to the owner's "socorro" on Telegram (src/escalation.mjs), from what callRescuerNow did. */
export function sosReply(r) {
  if (r.refused) return r.refused;
  if (r.going) return t('The rescuer is already at work, since {time}: its summary comes here when it ends.', { time: formatDateTime(r.going.since) });
  if (r.answered) return [t('The rescuer already acted after your message, at {time}:', { time: formatDateTime(r.answered.at) }), ...rescueLines(r.answered)].join('\n');
  if (r.late) return t('Your message from {time} only arrived now: Chiefmate answers again. If you still need the rescuer, send "socorro" again.', { time: formatDateTime(r.late) });
  return t('Calling the rescuer: its summary comes here in a few minutes.');
}

/** Why the owner's SOS can't call the rescuer now, or null. */
export function sosRefusal(config = loadConfig()) {
  if (isLocked()) return t('In an emergency lockdown the rescuer is not called: release the lockdown first.');
  if (!watchSettings(config).rescuer) return t('The rescuer is turned off in the settings ("watchdog": { "rescuer": false }).');
  return null;
}

/**
 * Starts "node src/cli.mjs sos" with no window, apart from Chiefmate's process: through wscript (scripts/sos.vbs), which
 * ends at once, so the rescue is under no process of Chiefmate's (crewUnder) and a restart of Chiefmate doesn't stop it.
 */
export function launchSos(by) {
  const windows = process.platform === 'win32';
  const command = windows ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wscript.exe') : process.execPath;
  const args = windows ? [path.join(ROOT, 'scripts', 'sos.vbs'), by] : [path.join(ROOT, 'src', 'cli.mjs'), 'sos', '--from', by, '--claimed'];
  // A start that fails never takes the server down: the place held lapses in LAUNCH_MS.
  spawn(command, args, { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).on('error', error => log(`could not start the SOS: ${clip(error.message, 200)}`)).unref();
}

/**
 * The owner's SOS from the app or Telegram (src/server.mjs, src/escalation.mjs): the rescuer now, past the watchdog's
 * hourly limit, in a process of its own (launchSos). Never two at once: a call while one goes on gets that one's report
 * (on Telegram too). sentAt: when a Telegram message was sent; a rescue started since then answers it (Chiefmate may
 * have been down meanwhile), and one read over LATE_MS after it was sent calls none (late: Chiefmate answers again, the
 * owner sends it again if still needed). dryRun: only says what it would do. launch: a stand-in for the tests. Returns
 * { started } | { going } | { answered } | { late } | { refused }.
 */
export function callRescuerNow({ by = 'app', sentAt = null, dryRun = false, config = loadConfig(), launch = launchSos, at = Date.now() } = {}) {
  const refused = sosRefusal(config);
  if (refused) return { refused };
  const watch = readWatch();
  const going = rescueGoingOn(watch, at, watchSettings(config));
  if (going) {
    if (by === 'telegram' && !going.telegram && !dryRun) saveWatch({ ...watch, rescuing: { ...going, telegram: true } });
    return { going: { since: going.since, by: going.by } };
  }
  const last = watch.rescues?.at(-1);
  if (sentAt && last?.since && Date.parse(last.since) >= Date.parse(sentAt)) return { answered: last };
  if (sentAt && at - Date.parse(sentAt) > LATE_MS) return { late: sentAt };
  if (dryRun) return { started: false, dryRun: true };
  // The place is held before the process starts, so a second click doesn't start another.
  saveWatch({ ...watch, rescuing: { pid: null, since: new Date(at).toISOString(), by, telegram: by === 'telegram' } });
  launch(by);
  return { started: true };
}

/**
 * "node src/cli.mjs sos": the owner's SOS in this process (the desktop shortcut's window, a terminal, or launched by the
 * server: "claimed", the place it held). Refused in an emergency lockdown or with the rescuer off; with a rescue going
 * on, it waits for that one's report (and calls the rescuer itself when that one left none). A failure before its
 * rescue is recorded gives the place back. print: each line for the owner, in their language. Returns the record.
 */
export async function sosNow({ by = 'terminal', claimed = false, print = () => {}, config = loadConfig(), see = () => look(config, readWatch()), call = callRescuer, answers, notice, tell, warn } = {}) {
  const watch = readWatch();
  const settings = watchSettings(config);
  const going = rescueGoingOn(watch, Date.now(), settings);
  const ours = claimed && going && !going.pid;
  const refused = sosRefusal(config);
  if (refused) {
    if (ours) saveWatch({ ...watch, rescuing: null });
    print(refused);
    return { refused };
  }
  if (going && !ours) {
    print(t('The rescuer is already at work, since {time} (called by {who}): its report comes here when it ends.', { time: formatDateTime(going.since), who: calledBy(going.by) }));
    while (rescueGoingOn(readWatch(), Date.now(), settings)) await sleep(5000);
    const last = readWatch().rescues?.at(-1) ?? null;
    // No record since that place was taken (its process ended first, or a claimed place lapsed): this one calls it.
    if (!last || Date.parse(last.since ?? last.at) < Date.parse(going.since)) {
      print(t('That rescue ended with no report: calling the rescuer now.'));
      return sosNow({ by, print, config, see, call, answers, notice, tell, warn });
    }
    for (const line of rescueLines(last)) print(line);
    return last;
  }
  // The place is this process's from now on (looking takes up to a minute or two when Chiefmate doesn't answer).
  saveWatch({ ...watch, rescuing: { pid: process.pid, since: now(), by, telegram: !!(ours && going.telegram) } });
  try {
    print(t('Checking Chiefmate…'));
    const found = await see();
    print(found.health ? t('Chiefmate answers.') : t("Chiefmate doesn't answer."));
    const seen = found.problems.map(p => p.say || p.text);
    print(seen.length ? t('The checks found: {what}', { what: seen.join(' ') }) : t('The checks found no problem.'));
    print(t('Calling the rescuer: it takes a few minutes.'));
    const record = await runRescue(found, { by, config, settings, call, onAction: text => print(`  · ${text}`), ...(answers ? { answers } : {}), ...(notice ? { notice } : {}), ...(tell ? { tell } : {}), ...(warn ? { warn } : {}) });
    print('');
    for (const line of rescueLines(record)) print(line);
    if (record.report) print(`\n${record.report}`);
    return record;
  } catch (error) {
    // Recorded, the rescue gave its place back already; before that, it is given back here while it is still this process's.
    const after = readWatch();
    if (after.rescuing?.pid === process.pid) saveWatch({ ...after, rescuing: null });
    throw error;
  }
}

/** The end of a file: its last lines, at most about 4,000 characters ('' when there is none). */
function tailOf(file, lines = 40) {
  try {
    const size = statSync(file).size;
    const length = Math.min(size, 16 * 1024);
    const buffer = Buffer.alloc(length);
    const fd = openSync(file, 'r');
    try {
      readSync(fd, buffer, 0, length, size - length);
    } finally {
      closeSync(fd);
    }
    return buffer.toString('utf8').split(/\r?\n/).slice(-lines - 1).join('\n').trim().slice(-4000);
  } catch {
    return '';
  }
}

/** Chiefmate's state (its /api/state) in a few lines, for engineering. */
function stateLines(s) {
  const running = s.running ?? [];
  const u = s.update ?? {};
  const failing = s.manager?.failing;
  return [
    `- Chiefmate ${s.version ?? '?'}, started at ${s.started ?? '?'}; power: ${s.power?.mode ?? 'on'}${s.lockdown?.active ? `; in emergency lockdown since ${s.lockdown.since} (${s.lockdown.reason})` : ''}.`,
    `- Runs going on: ${running.map(r => `"${r.title}" [${r.id}] (${r.project}, step ${r.step ?? '-'}, ${r.agent ?? 'preparing'})`).join('; ') || 'none'}; queued: ${(s.queue ?? []).filter(r => r.status === 'queued').length}.`,
    `- Updates: ${u.installing ? `installing since ${u.installing.since} (stage ${u.installing.stage})` : u.waiting ? `${u.waiting} change(s) waiting${u.blocked ? `, blocked (${u.blocked})` : ''}` : 'none waiting'}.`,
    `- The manager: ${s.manager?.responding ? 'answering now' : 'free'}${failing ? `; its answers keep failing: ${failing.text ?? failing.error}` : ''}.`,
    `- Live sessions open: ${(s.sessions?.open ?? []).map(x => `"${x.name}" (${x.status})`).join('; ') || 'none'}.`,
  ];
}

/**
 * What "Call engineering" gives Chiefmate's team lead in "Work now" (src/worknow.mjs, "about"), the same from the app's
 * SOS button and from the notice of the manager failing: what the watchdog's checks see now (problems, from
 * findProblems), the state, the manager's failures (manager: managerIncident in src/manager.mjs), the end of the
 * server's log and the rescuer's last report.
 */
export function engineeringBrief({ owner = 'the owner', state = null, problems = [], manager = null, log = path.join(DATA, 'server.log'), watch = readWatch() } = {}) {
  const parts = [`${owner} called engineering ("Call engineering" in the app): something may be wrong with Chiefmate, whose team lead you are. What its emergency tools know now:`];
  parts.push(`What the watchdog's checks see now:\n${problems.map(p => `- [${p.level === 'pending' ? 'just seen' : p.level}] ${p.text}`).join('\n') || '- no problem'}`);
  if (state) parts.push(`The state:\n${stateLines(state).join('\n')}`);
  parts.push(manager ?? 'The manager: no failure of its answers in the last day.');
  const tail = tailOf(log);
  if (tail) parts.push(`The end of the server's log (data/server.log):\n${tail}`);
  const last = watch.rescues?.at(-1);
  parts.push(last
    ? [`The rescuer's last report (${formatDateTime(last.at)}, called by ${CALLED_FROM[last.by] ?? 'the watchdog'}${last.ok ? '' : `; it could not act: ${last.error ?? '?'}`}):`,
      `Summary: ${last.summary || '-'}`, `What its actions did: ${last.done?.join(' ') || 'nothing'}`, `Needs the owner: ${last.needs || 'no'}`,
      last.report ? `Its report:\n${last.report}` : '', last.log ? `Its full log: ${last.log}` : ''].filter(Boolean).join('\n')
    : 'The rescuer: not called yet.');
  parts.push(`Start with this: tell ${owner} in plain words what you see (what is wrong, if anything, and why) and how you would fix it; fix it once they agree, under the project's rules (its checks before anything goes in).`);
  return parts.join('\n\n');
}

/** The rescuer's instructions: what was found and the closed list of what it may do. by: who called it (runRescue). */
export function rescuePrompt(found, config = loadConfig(), by = 'watchdog') {
  const owner = config.owner || 'the owner';
  const language = languageName(config.language || 'en');
  const seen = found.problems.filter(p => by !== 'watchdog' || p.level !== 'pending').map(p => `- [${p.level === 'pending' ? 'just seen' : p.level}] ${p.text}`);
  const intro = by === 'watchdog'
    ? `Chiefmate (the command center for AI agents installed in this folder) seems stuck. The watchdog, a check that runs outside Chiefmate every 10 minutes, found:\n${seen.join('\n')}`
    : `${owner} called you by hand, from ${CALLED_FROM[by] ?? by} (the SOS): something may be wrong with Chiefmate (the command center for AI agents installed in this folder), even if the watchdog's checks, run just now, found nothing. They found:\n${seen.join('\n') || '- nothing'}`;
  return `You are Chiefmate's rescuer. ${intro}

Diagnose it, then fix it only with these safe actions, and only when they fit:
- node src/cli.mjs rescue restart: stops Chiefmate (and the crew's processes under it) and starts it again; with nothing on its port, it only starts it; runs going on start their step over. Not while an update installs.
- node src/cli.mjs rescue stop-orphans [<pid> ...]: stops orphan processes (git, Claude Code or Codex left behind with no parent). Only those it lists.
- node src/cli.mjs rescue resume <run>: resumes a paused or failed run, at most once a day per run.
To look: Read, Grep and Glob (the server's log is data/server.log, the watchdog's is data/watch/watch.log), node src/cli.mjs status | history | report <id> | ram | watch --dry-run, git status and git log.

Rules:
- Never change a file and never try anything outside this list. What needs more (code to fix, settings, a decision, a sign-in) is for ${owner}: say exactly what to do${by === 'watchdog' ? '' : ` (a fix in the code: "Call engineering", under the app's SOS button, opens it with Chiefmate's team lead and your report)`}.
- Don't act on a guess: if the evidence doesn't point to an action of the list, do nothing.
- Before you conclude, check whether Chiefmate answers with node src/cli.mjs watch --dry-run (it asks /api/health: "Chiefmate answers." or "Chiefmate doesn't answer."), never from data/server.log: its last lines may be from before it stopped.
- Be quick: a few minutes at most.

End with these lines, in ${language}, as plain text, in plain words for ${owner} (no code terms):
SUMMARY: <one sentence: what was wrong and what you did>
NEEDS OWNER: <no, or what ${owner} must do>
then, below, a short report of what you saw and did.`;
}

/**
 * Calls the rescuer (Claude Code, headless, with the closed list only). by: who called it (rescuePrompt); onAction: each
 * of its actions, in plain words, as it goes. Returns { ok, summary, needs, report, actions, log, error }.
 */
export async function callRescuer(found, config = loadConfig(), settings = watchSettings(config), { by = 'watchdog', onAction = null } = {}) {
  const { runClaude } = await import('./claude.mjs');
  const dir = watchDir();
  // Only the latest 20 rescues' logs are kept.
  const logs = readdirSync(dir).filter(f => /^rescue-.*\.jsonl$/.test(f)).sort();
  for (const f of logs.slice(0, Math.max(0, logs.length - 19))) rmSync(path.join(dir, f), { force: true });
  const file = path.join(dir, `rescue-${stamp()}.jsonl`);
  const cli = cmd => `Bash(node src/cli.mjs ${cmd})`;
  const actions = [];
  const job = runClaude({
    dir: ROOT,
    prompt: rescuePrompt(found, config, by),
    model: settings.model,
    maxMinutes: settings.maxMinutes,
    log: file,
    attribution: false,
    tools: ['Read', 'Grep', 'Glob', cli('rescue:*'), cli('status'), cli('history:*'), cli('report:*'), cli('ram'), cli('watch --dry-run:*'), 'Bash(git status:*)', 'Bash(git log:*)'],
    disallowed: [...denyRules(path.join(DATA, 'browser-profile')), ...denyRules(ownerKeyFile(), false), ...denyRules(secretsFolder()), 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Agent', 'Task'],
    env: { CHIEFMATE_RESCUER: '1' },
    onEvent: e => {
      if (e.type !== 'action') return;
      if (/rescue\s/.test(e.text)) actions.push(clip(e.text, 160));
      onAction?.(clip(e.text, 160));
    },
  });
  const r = await job.promise;
  return { ...readAnswer(r.text ?? ''), ok: r.ok, error: r.error ?? null, actions, log: file };
}

/** The rescuer's answer: its SUMMARY and NEEDS OWNER lines ("no" is none), and the report around them. */
export function readAnswer(text) {
  const pattern = name => new RegExp(`^\\s*\\**${name}\\**:\\s*(.+)$`, 'mi');
  const line = name => (text.match(pattern(name))?.[1] ?? '').trim();
  const needs = line('NEEDS OWNER');
  // the report keeps its lines (clip would make it one)
  const report = text.replace(pattern('SUMMARY'), '').replace(pattern('NEEDS OWNER'), '').replace(/\n{3,}/g, '\n\n').trim();
  return {
    summary: clip(line('SUMMARY') || text, 300),
    needs: /^(no|não|nao|none|nenhum|-)\.?$/i.test(needs) ? '' : clip(needs, 300),
    report: report.length > 2000 ? `${report.slice(0, 1999)}…` : report,
  };
}

// The rescuer's closed list ("node src/cli.mjs rescue ..."). Each action checks what it touches on its own.

/**
 * The process listening on Chiefmate's port, with its command line (empty when it can't be read); null when none: a
 * free port is no failure. Get-NetTCPConnection finding nothing is an error even with SilentlyContinue (PowerShell
 * then ends with code 1), so only that one ("ObjectNotFound") counts as nobody listening; any other failure throws.
 */
export async function listener(config) {
  if (process.platform !== 'win32') return null;
  const out = await powershell(`[Console]::OutputEncoding = [Text.Encoding]::UTF8; $c = $null; try { $c = Get-NetTCPConnection -LocalPort ${port(config)} -State Listen -ErrorAction Stop | Select-Object -First 1 } catch { if ($_.CategoryInfo.Category -ne 'ObjectNotFound') { throw } }; if ($c) { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"; [pscustomobject]@{ ProcessId = [int]$c.OwningProcess; CommandLine = $p.CommandLine } | ConvertTo-Json -Compress }; exit 0`);
  const p = out.trim() ? JSON.parse(out) : null;
  return p ? { pid: Number(p.ProcessId), cmd: p.CommandLine ?? '' } : null;
}

/** Everything under a process, through the parent ids. */
export function subtree(pid, list) {
  const out = new Set([pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of list) {
      if (out.has(p.pid) || !out.has(p.parent)) continue;
      out.add(p.pid);
      grew = true;
    }
  }
  out.delete(pid);
  return out;
}

export const stopPids = pids => (pids.length ? powershell(`Stop-Process -Id ${pids.map(Number).join(',')} -Force -ErrorAction SilentlyContinue`) : null);

/** The crew's processes (crewKind) under a process, Chiefmate's server: never a live session's or a development environment's window. */
export function crewUnder(pid, list) {
  const windows = list.filter(p => /cli\.mjs["']?\s+(session-run|dev-run)\b/i.test(p.cmd)).flatMap(p => [p.pid, ...subtree(p.pid, list)]);
  const under = subtree(pid, list);
  return list.filter(p => under.has(p.pid) && crewKind(p) && !windows.includes(p.pid));
}

/**
 * Restarts Chiefmate: stops the process on its port (only if it is Chiefmate's server) and the crew's processes under
 * it (crewKind; never a live session's or a development environment's window), then starts it as the sign-in does
 * (scripts/start-hidden.vbs). Refused while an update installs: that one restarts by itself.
 */
export async function rescueRestart({ dryRun = false, config = loadConfig() } = {}) {
  if (process.platform !== 'win32') throw new Error('The rescue actions are for Windows.');
  const state = await api('/api/state', null, { config, timeout: 20_000 }).catch(() => null);
  if (state?.update?.installing) throw new Error('An update is being installed: Chiefmate restarts by itself when it ends.');
  const server = await listener(config);
  if (server && !/cli\.mjs["']?\s+server\b/i.test(server.cmd)) throw new Error(`The port ${port(config)} belongs to another program (${clip(server.cmd, 120)}): nothing was stopped.`);
  const crew = server ? crewUnder(server.pid, await processList()) : [];
  const plan = { stop: server?.pid ?? null, crew: crew.map(p => `${p.name} ${p.pid}`), start: 'scripts/start-hidden.vbs' };
  if (dryRun) return { dryRun: true, ...plan };
  if (server) {
    await stopPids([server.pid]);
    await stopPids(crew.map(p => p.pid));
    for (let i = 0; i < 20 && (await listener(config)); i++) await sleep(1000);
  }
  const started = await startChiefmate(config);
  did(`rescue restart: stopped ${server?.pid ?? 'nothing'}${crew.length ? ` and ${crew.length} crew process(es)` : ''}; ${started ? 'started' : 'did not start'}`,
    started ? t('Restarted Chiefmate: it answers again.') : t('Restarted Chiefmate, but it did not answer within a minute.'));
  return { ...plan, started };
}

/**
 * Starts Chiefmate as the sign-in does (scripts/start-hidden.vbs; a Chiefmate already running stays the only one):
 * through its own sign-in task when there is one, so the new server is not part of the watchdog's task (Windows stops
 * what a task leaves running when it stops the task); else straight from here. Returns whether it answers within about
 * a minute (/api/health).
 */
export async function startChiefmate(config = loadConfig()) {
  const viaTask = await powershell("Start-ScheduledTask -TaskPath '\\Chiefmate\\' -TaskName 'Start at sign-in' -ErrorAction Stop").then(() => true, () => false);
  if (!viaTask) spawn(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wscript.exe'), [path.join(ROOT, 'scripts', 'start-hidden.vbs')], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return alive({ tries: 12, gap: 5000, config });
}

/** Stops orphan processes (orphansIn): all of them, or only the given pids among them. */
export async function rescueStopOrphans(pids = [], { dryRun = false } = {}) {
  let orphans = orphansIn(await processList());
  if (pids.length) orphans = orphans.filter(p => pids.map(Number).includes(p.pid));
  if (!dryRun) {
    await stopPids(orphans.map(p => p.pid));
    if (orphans.length) did(`rescue stop-orphans: ${orphans.map(p => `${p.name} ${p.pid}`).join(', ')}`, t('Stopped {count} process(es) the crew left behind ({names}).', { count: orphans.length, names: [...new Set(orphans.map(p => p.name))].join(', ') }));
  }
  return orphans.map(({ pid, name, ram, cmd }) => ({ pid, name, ram, command: clip(cmd, 160) }));
}

/** Resumes a paused or failed run, through the running Chiefmate: at most once a day per run. */
export async function rescueResume(id, { dryRun = false, config = loadConfig() } = {}) {
  const state = await api('/api/state', null, { config, timeout: 20_000 });
  const run = [...(state.queue ?? []), ...(state.history ?? [])].find(r => r.id === id);
  if (!run) throw new Error(`Run ${id} not found among the latest.`);
  if (!['paused', 'failed'].includes(run.status)) throw new Error(`Run ${id} is ${run.status}: only a paused or failed run is resumed.`);
  const watch = readWatch();
  if (age(watch.resumed?.[id], Date.now()) < 24 * 60 * MINUTE) throw new Error(`Run ${id} was already resumed by the rescuer today.`);
  if (dryRun) return { dryRun: true, run: id, status: run.status };
  const { status } = await api('/api/resume', { id }, { config });
  saveWatch({ ...readWatch(), resumed: { ...watch.resumed, [id]: now() } });
  did(`rescue resume ${id}: ${status}`, t('Resumed the run "{title}".', { title: run.title ?? id }));
  return { run: id, status };
}
