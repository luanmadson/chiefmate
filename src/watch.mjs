// The watchdog: Chiefmate checked from outside its own process, every 10 minutes, by the Windows task
// "\Chiefmate\Watchdog" (scripts/install.ps1 creates it; it runs "node src/cli.mjs watch"). Being apart from Chiefmate,
// it sees Chiefmate stopped, hung or stuck, during and after its updates too. The checks use no AI (findProblems).
// A server that went down with no stop from Chiefmate (crashed, or ended from outside) it starts again at once, by
// itself (wentDown, startAgain). What else it finds is for the owner, in a Windows notification (urgent when Chiefmate
// is stuck), and for the manager, through its news ("watchdog").
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, openSync, readSync, renameSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { reportEvent } from './news.mjs';
import { notify } from './notify.mjs';
import { aliveNote, offOnPurpose } from './power.mjs';
import { readState } from './store.mjs';
import { outOfUsage } from './switch.mjs';
import { clip, DATA, ensureDir, now, readJson, ROOT, writeJson } from './util.mjs';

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
// Chiefmate notes it is alive every minute (data/alive.json, beat in src/power.mjs): a note this old means no server
// has noted it twice in a row, which an update's restart (a minute or two) never does.
const BEAT_STALE_MS = 3 * MINUTE;
const watchDir = () => ensureDir(path.join(DATA, 'watch'));
const stateFile = () => path.join(DATA, 'watch', 'state.json');
export const readWatch = () => readJson(stateFile(), { seen: {}, notified: {} });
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
 * in src/runs.mjs), or null: "identity" (its runs wait for its sign-in: its "login.hold", src/identity.mjs),
 * "parallel" (its runs at once all going on), "five_hour" (its 5-hour window at the
 * session's start share, from which no new step starts, or its usage out), "seven_day" (its week at its pause, or used up) or "waiting" (one of its runs already waits for a
 * limit). account: from the state's "accounts" (accountsStatus in src/spending.mjs); going: its runs going on; waits:
 * its runs waiting for a limit.
 */
export function accountHold(account, { going = 0, waits = 0, at = Date.now() } = {}) {
  // its folder showing another identity, the same as another account's or no one: its runs wait for the manager
  if (account.login?.hold) return 'identity';
  // its plan's usage ran out (src/switch.mjs): nothing of it starts until the renewal
  const out = outOfUsage(account.usage ?? {}, at);
  if (out) return out.window;
  if (going >= (account.session?.parallel ?? Infinity)) return 'parallel';
  const five = account.usage?.five_hour;
  // a new run's step is held from the session's start share, below its pause (src/spending.mjs)
  const pause = account.session?.start ?? account.session?.limit;
  if (pause && typeof five?.used === 'number' && five.used >= pause && five.resets && Date.parse(five.resets) > at) return 'five_hour';
  if (account.week_holds) return 'seven_day';
  return waits > 0 ? 'waiting' : null;
}

/**
 * Why the queue holds a run on purpose (tick in src/queue.mjs), or null: "hold" (held by the owner or the manager, or
 * behind the owner's "Do now": its "hold" in the state), "focus" (its project paused, or out of the owner's focus: the
 * state's "steer", src/steer.mjs), "terminal" (the owner's free terminal open on its project and the crew not let go
 * on, src/terminal.mjs), "copy" (a paused run of its project keeps the working copy: its "waitsForCopy")
 * or "after" (another run's work it waits for, src/after.mjs: its "waitsAfter").
 * run: one of the state's queue; state: the /api/state.
 */
export function queueHold(run, state) {
  if (run.hold || run.onHold) return 'hold';
  if (run.waitsForCopy) return 'copy';
  if (run.waitsAfter?.length) return 'after';
  if ((state.steer?.projects ?? []).find(p => p.id === run.project)?.hold) return 'focus';
  if ((state.sessions?.open ?? []).some(s => s.terminal && s.project === run.project && !s.released)) return 'terminal';
  return null;
}

/**
 * The checks, with no AI. health: whether Chiefmate answered; state: its /api/state (null when it didn't);
 * memory: { free, total }; orphans: from orphansIn; seen: when each problem was first seen (by id), from the last
 * checks; lastCheck: when the last check ran; down: its server gone (wentDown). Returns [{ id, level: "stuck" (an
 * urgent notice) or "warn" (the owner and the manager hear of it), text (in English, for the manager), say (for the
 * owner) }].
 */
export function findProblems({ health, state, memory, orphans = [], seen = {}, lastCheck = null, at = Date.now(), off = false, down = null }) {
  const problems = [];
  const add = (id, level, text, say) => problems.push({ id, level, text, say });
  // A problem seen before the computer slept to save energy (src/energy.mjs) counts from when it woke: meanwhile nothing
  // could go on.
  const woke = state?.energy?.last?.wokeAt ?? null;
  const since = id => (seen[id] && woke && Date.parse(woke) > Date.parse(seen[id]) ? woke : seen[id]);
  const lasting = id => age(since(id), at) >= PERSIST_MS;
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
    // On standby (or stopping), and around a nap of energy saving, nothing starts on purpose.
    const held = (!!state.power && state.power.mode !== 'on') || !!state.energy?.holding;
    if (ready.length && !installing && !held && running.length < (state.parallel?.max ?? 3)) {
      const on = r => (accounts.length > 1 && accountOf(r.project) ? `, account ${accountOf(r.project).name ?? accountOf(r.project).id}` : '');
      const text = `The queue is stuck: ${ready.map(r => `"${r.title}" [${r.id}] (${r.project}${on(r)})`).join(', ')} ready to start, with room for it, and nothing starts.`;
      if (lasting('queue_stuck')) add('queue_stuck', 'stuck', text, t('The queue is stuck: {count} {count:run|runs} ready and nothing starts.', { count: ready.length }));
      else add('queue_stuck', 'pending', text, '');
    }
    // Runs that wait, not stuck: for the working copy a paused run of their project keeps, or for their account's
    // usage limit. Said as such (a warning once it lasts), never as a stuck queue.
    const out = account => (account?.usage ? outOfUsage(account.usage, at) : null);
    const waits = (state.queue ?? []).filter(r => r.status === 'queued' && (!r.notBefore || Date.parse(r.notBefore) <= at) && !running.some(x => x.project === r.project)
      && (queueHold(r, state) === 'copy' || (!queueHold(r, state) && out(accountOf(r.project)))));
    if (waits.length && !held) {
      const why = r => (r.waitsForCopy ? `waits for the working copy of ${r.project}, kept by its paused run ${r.waitsForCopy}` : `waits for the account ${accountOf(r.project).name ?? accountOf(r.project).id}, at its usage limit until ${out(accountOf(r.project)).until}`);
      const text = `The queue waits, it is not stuck: ${waits.map(r => `"${r.title}" [${r.id}] (${r.project}) ${why(r)}`).join('; ')}.`;
      add('queue_waits', lasting('queue_waits') ? 'warn' : 'pending', text, t('The queue is waiting, not stuck: {count} {count:run waits|runs wait} for the working copy of a paused run or for an account at its usage limit.', { count: waits.length }));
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
      if (age(since('update_waiting'), at) >= WAITING_MS) add('update_waiting', update.blocked ? 'warn' : 'stuck', text, t('An approved update has been waiting for hours.'));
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
    // The manager's answers keep failing (src/manager.mjs): a warning, for the owner and the manager.
    const failing = state.manager?.failing;
    if (failing) {
      const where = failing.where ? ` (${failing.where})` : '';
      add(`manager_failing:${failing.since}`, 'warn', `The manager's answers keep failing since ${failing.since}: ${failing.count >= 2 ? `${failing.count} in a row` : 'the same error again'}, the last at ${failing.at}: ${failing.error}${where}${failing.before ? ", in Chiefmate's own code before Claude Code got anything" : ''}. A fix in the code is for the owner ("Call engineering" on the app's notice).`, t('The manager is failing: {what}', { what: failing.text ?? failing.error }));
    }
    const ram = state.computer?.chiefmate?.ram ?? 0;
    if (ram >= CHIEFMATE_RAM) add('chiefmate_ram', 'warn', `Chiefmate itself uses ${Math.round(ram / 1024 ** 2)} MB of memory.`, t('Chiefmate itself uses {mb} MB of memory.', { mb: Math.round(ram / 1024 ** 2) }));
  }
  if (memory?.total && memory.free / memory.total < LOW_MEMORY) {
    add('memory_low', 'warn', `This computer has only ${Math.round((memory.free / memory.total) * 100)}% of its memory free.`, t('Only {percent}% of the memory is free.', { percent: Math.round((memory.free / memory.total) * 100) }));
  }
  if (orphans.length) {
    add('orphans', 'stuck', `Orphan processes left by the crew's work: ${orphans.map(p => `${p.name} ${p.pid} (${Math.round(p.ram / 1024 ** 2)} MB, since ${p.created})`).join(', ')}.`, t('{count} orphan {count:process|processes} left by the crew.', { count: orphans.length }));
  }
  return problems;
}

/**
 * Whether Chiefmate's server is gone (crashed, or ended from outside) rather than hung or restarting, once it doesn't
 * answer and is not off on purpose: nothing listens on its port (listening: listener's answer; undefined when the port
 * couldn't be read) and its note of being alive (note: data/alive.json, { at, pid }) is BEAT_STALE_MS old or more.
 * Returns { beat, pid } from that note, or null: a server still on its port, a recent note (an update's restart) and
 * no note at all are left to the checks (findProblems).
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

/** Tells the manager, through the running Chiefmate; when it doesn't answer, the news waits for its next start. */
async function tellManager(text, config) {
  try {
    await api('/api/watchdog', { text }, { config });
  } catch {
    reportEvent('watchdog', text, { config, later: true });
  }
}

/**
 * Chiefmate's server gone (look's "down"): the watchdog starts it again at once, as the sign-in does, and keeps it
 * in "downs" (data/watch/state.json, the latest 20) and its log. First it stops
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
    await tell(`Chiefmate's server went down with no stop from Chiefmate (${last}; nothing listened on its port): it crashed or was ended from outside. The watchdog started it again at once${crew}, and it answers on /api/health; the runs it cut off go back to the queue at its start.`, config);
  }
  return answers;
}

/**
 * One check ("node src/cli.mjs watch"): looks, starts again a server gone (startAgain), remembers when each problem was
 * first seen and tells the owner (urgent when Chiefmate is stuck) and the manager of what is new. dryRun: only looks
 * (nothing is saved, said or done). see, start, stop, notice, tell: stand-ins for the tests (the look, the start,
 * stopping processes, the owner's notification, the manager's news). Returns { problems, told }.
 */
export async function watchOnce({ dryRun = false, config = loadConfig(), see = () => look(config, readWatch(), { quick: dryRun }), start = startChiefmate, stop = stopPids, notice = notify, tell = tellManager } = {}) {
  const watch = readWatch();
  const at = Date.now();
  const seen = { ...(watch.seen ?? {}) };
  let result = await see();
  if (dryRun) return { ...result, told: [] };
  // Gone, not hung: started again at once, then a look again.
  if (result.down) {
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
  const checked = new Date(at).toISOString();
  // What is new: the owner and the manager hear of it (again after RENOTIFY_MS).
  const told = reportable.filter(p => !notified[p.id] || age(notified[p.id], at) >= RENOTIFY_MS);
  // Read again: startAgain kept its "downs" there.
  saveWatch({ ...readWatch(), seen, notified: { ...notified, ...Object.fromEntries(told.map(p => [p.id, checked])) }, last: { at: checked, problems: result.problems.map(p => p.id) } });
  if (told.length) {
    notice(t('Chiefmate watchdog'), told.map(p => p.say).join(' '), 'chiefmate:operations', { urgent: told.some(p => p.level === 'stuck') });
    await tell(`The watchdog found: ${told.map(p => p.text).join(' ')}`, config);
  }
  log(result.problems.length ? `problems ${result.problems.map(p => `${p.id}(${p.level})`).join(',')}${told.length ? ' told' : ''}` : 'ok');
  return { ...result, told: told.map(p => p.id) };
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
    `- Chiefmate ${s.version ?? '?'}, started at ${s.started ?? '?'}; power: ${s.power?.mode ?? 'on'}.`,
    `- Runs going on: ${running.map(r => `"${r.title}" [${r.id}] (${r.project}, step ${r.step ?? '-'}, ${r.agent ?? 'preparing'})`).join('; ') || 'none'}; queued: ${(s.queue ?? []).filter(r => r.status === 'queued').length}.`,
    `- Updates: ${u.installing ? `installing since ${u.installing.since} (stage ${u.installing.stage})` : u.waiting ? `${u.waiting} change(s) waiting${u.blocked ? `, blocked (${u.blocked})` : ''}` : 'none waiting'}.`,
    `- The manager: ${s.manager?.responding ? 'answering now' : 'free'}${failing ? `; its answers keep failing: ${failing.text ?? failing.error}` : ''}.`,
    `- Live sessions open: ${(s.sessions?.open ?? []).map(x => `"${x.name}" (${x.status})`).join('; ') || 'none'}.`,
  ];
}

/**
 * What "Call engineering" gives Chiefmate's team lead in "Work now" (src/worknow.mjs, "about"), from the app and from
 * the notice of the manager failing: what the watchdog's checks see now (problems, from findProblems), the state, the
 * manager's failures (manager: managerIncident in src/manager.mjs) and the end of the server's log.
 */
export function engineeringBrief({ owner = 'the owner', state = null, problems = [], manager = null, log = path.join(DATA, 'server.log') } = {}) {
  const parts = [`${owner} called engineering ("Call engineering" in the app): something may be wrong with Chiefmate, whose team lead you are. What Chiefmate knows now:`];
  parts.push(`What the watchdog's checks see now:\n${problems.map(p => `- [${p.level === 'pending' ? 'just seen' : p.level}] ${p.text}`).join('\n') || '- no problem'}`);
  if (state) parts.push(`The state:\n${stateLines(state).join('\n')}`);
  parts.push(manager ?? 'The manager: no failure of its answers in the last day.');
  const tail = tailOf(log);
  if (tail) parts.push(`The end of the server's log (data/server.log):\n${tail}`);
  parts.push(`Start with this: tell ${owner} in plain words what you see (what is wrong, if anything, and why) and how you would fix it; fix it once they agree, under the project's rules (its checks before anything goes in).`);
  return parts.join('\n\n');
}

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
