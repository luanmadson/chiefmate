// What energy saving (src/energy.mjs) reads from Windows and asks of it: whether the computer may sleep and wake by
// itself, whether it is in use, the alarm (a scheduled task of its own) and the sleep. Chiefmate changes no Windows
// setting. Everything is read without depending on Windows' language.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { IN_USE_SCRIPT } from './usagepage.mjs';
import { ROOT } from './util.mjs';

/** The alarm's scheduled task, apart from "Wake for missions" (scripts/install.ps1), which is never touched. */
export const ALARM_TASK = 'Wake from energy saving';
const TASK_PATH = '\\Chiefmate\\';
// The alarm's own time, read back, may differ from the one asked by this much (its seconds).
const ALARM_SLACK_MS = 2 * 60_000;

function powershell(script, { timeout = 30_000, signal } = {}) {
  if (process.platform !== 'win32') return Promise.reject(new Error('Windows only'));
  return new Promise((resolve, reject) =>
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout, signal, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) =>
      (error ? reject(new Error(error.name === 'AbortError' ? 'stopped' : String(stderr || error.message).trim().split(/\r?\n/)[0])) : resolve(String(stdout)))),
  );
}

const quoted = text => `'${String(text).replaceAll("'", "''")}'`;

const READ_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  IN_USE_SCRIPT,
  "Add-Type -Namespace ChiefmateWin -Name Power -MemberDefinition '[DllImport(\"powrprof.dll\")] public static extern uint CallNtPowerInformation(int level, IntPtr input, uint inputSize, byte[] output, uint outputSize);'",
  // SystemPowerCapabilities (4): byte 5 is S3, byte 20 is S0 low power (AoAc). SystemExecutionState (16): what keeps it awake.
  '$caps = New-Object byte[] 76; $r1 = [ChiefmateWin.Power]::CallNtPowerInformation(4, [IntPtr]::Zero, 0, $caps, 76)',
  '$exec = New-Object byte[] 4; $r2 = [ChiefmateWin.Power]::CallNtPowerInformation(16, [IntPtr]::Zero, 0, $exec, 4)',
  '"caps $r1 $($caps[5]) $($caps[20])"',
  '"exec $r2 $([BitConverter]::ToUInt32($exec, 0))"',
  'Add-Type -AssemblyName System.Windows.Forms; $p = [System.Windows.Forms.SystemInformation]::PowerStatus',
  '"power $([int]$p.PowerLineStatus) $([int]$p.BatteryChargeStatus)"',
  "\"signin $((Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon' -Name AutoAdminLogon -ErrorAction SilentlyContinue).AutoAdminLogon)\"",
  "'rtcwake:'", 'powercfg /qh SCHEME_CURRENT SUB_SLEEP RTCWAKE',
  "'unattended:'", 'powercfg /qh SCHEME_CURRENT SUB_SLEEP UNATTENDSLEEP',
  'exit 0',
].join('; ');

/** The last two 0x values powercfg prints of a setting (plugged in, on battery), whatever its language; null without them. */
export function powercfgValues(text) {
  const found = String(text ?? '').match(/0x[0-9a-f]+/gi) ?? [];
  return found.length < 2 ? null : found.slice(-2).map(Number);
}

/**
 * What READ_SCRIPT printed, as { idleMs, sleep, awake, battery (running on it), hasBattery, wakeTimers (0 off, 1 on, 2
 * important only), unattendedSleep (seconds, 0: never), autoSignIn }. What could not be read is null, never a guess. With
 * a battery in the computer, the worse of the plugged in and the battery values counts.
 */
export function parseReading(text) {
  const out = String(text ?? '');
  const line = name => out.match(new RegExp(`^${name} (.*)$`, 'm'))?.[1].trim().split(/\s+/) ?? [];
  const num = v => (/^-?\d+$/.test(v ?? '') ? Number(v) : null);
  const idle = out.match(/^(\d+) (\d+)\r?$/m);
  const [r1, s3, s0] = line('caps').map(num);
  const [r2, exec] = line('exec').map(num);
  const [ac, charge] = line('power').map(num);
  const [rtcText, unattendedText] = (out.split(/^rtcwake:\r?$/m)[1] ?? '').split(/^unattended:\r?$/m);
  // BatteryChargeStatus: 128 no battery, 255 not known. PowerLineStatus: 1 plugged in, 0 on battery, 255 not known.
  const hasBattery = charge == null ? null : charge !== 128;
  const worst = (text, pick) => {
    const v = powercfgValues(text);
    return v && (hasBattery === false ? v[0] : pick(v));
  };
  return {
    idleMs: idle ? Number(idle[2]) : null,
    sleep: r1 === 0 ? s3 === 1 || s0 === 1 : null,
    // 1 the system, 2 the screen, 0x40 away mode: what a program asked Windows to keep on
    awake: r2 === 0 && exec != null ? (exec & 0x43) !== 0 : null,
    battery: ac == null ? null : ac === 1 ? false : ac === 0 ? true : hasBattery === false ? false : null,
    hasBattery,
    wakeTimers: worst(rtcText, v => v.find(x => x !== 1) ?? 1),
    unattendedSleep: worst(unattendedText, v => Math.max(...v)),
    autoSignIn: line('signin')[0] === '1',
  };
}

/** Reads Windows now (a few seconds, read only). */
export const readWindows = async () => parseReading(await powershell(READ_SCRIPT));

/**
 * Looks at the keyboard and the mouse for "ms": { used: true } as soon as one is used, { used: false } at the end. One
 * PowerShell for the whole wait.
 */
export async function watchInput(ms, { signal } = {}) {
  const script = [
    IN_USE_SCRIPT,
    '$from = [Environment]::TickCount',
    '$used = $false',
    `while ($true) { Start-Sleep -Milliseconds 250; $gone = [Environment]::TickCount - $from; $l.size = 8; if (-not [ChiefmateWin.Input]::GetLastInputInfo([ref]$l)) { exit 1 }; $now = [long][Environment]::TickCount -band 4294967295; if (((($now - $l.tick) + 4294967296) % 4294967296) -lt $gone) { $used = $true; break }; if ($gone -ge ${Math.max(0, Math.round(ms))}) { break } }`,
    '"used $used"',
  ].join('; ');
  const out = await powershell(script, { timeout: ms + 30_000, signal });
  if (!/^used (True|False)/m.test(out)) throw new Error('no answer about the keyboard and the mouse');
  return { used: /^used True/m.test(out) };
}

/** The PowerShell that registers the alarm for "at" (ms) and prints what Windows kept of it. task: its name (the tests). */
export function alarmScript(at, { task = ALARM_TASK, root = ROOT } = {}) {
  const name = quoted(task);
  const wscript = "(Join-Path $env:SystemRoot 'System32\\wscript.exe')";
  return [
    "$ErrorActionPreference = 'Stop'",
    `$at = [DateTimeOffset]::FromUnixTimeMilliseconds(${Math.round(at)}).LocalDateTime`,
    `$action = New-ScheduledTaskAction -Execute ${wscript} -Argument ${quoted(`"${path.join(root, 'scripts', 'start-hidden.vbs')}"`)} -WorkingDirectory ${quoted(root)}`,
    '$trigger = New-ScheduledTaskTrigger -Once -At $at',
    '$settings = New-ScheduledTaskSettingsSet -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew',
    `Register-ScheduledTask -TaskPath '${TASK_PATH}' -TaskName ${name} -Action $action -Trigger $trigger -Settings $settings -Description 'Wakes the computer from energy saving, for the next work.' -Force | Out-Null`,
    `$task = Get-ScheduledTask -TaskPath '${TASK_PATH}' -TaskName ${name}`,
    `$next = (Get-ScheduledTaskInfo -TaskPath '${TASK_PATH}' -TaskName ${name}).NextRunTime`,
    '"wake $($task.Settings.WakeToRun)"',
    '"enabled $($task.Settings.Enabled)"',
    'if ($next) { "next $(([DateTimeOffset]$next).ToUnixTimeMilliseconds())" }',
  ].join('; ');
}

/** Whether what alarmScript printed says Windows kept the alarm for "at": { ok, at, why }. */
export function checkAlarm(text, at) {
  const out = String(text ?? '');
  const next = Number(out.match(/^next (\d+)/m)?.[1] ?? NaN);
  if (!/^wake True/m.test(out) || !/^enabled True/m.test(out)) return { ok: false, at: null, why: 'the task does not wake the computer' };
  if (!Number.isFinite(next)) return { ok: false, at: null, why: 'the task has no next run time' };
  if (Math.abs(next - at) > ALARM_SLACK_MS) return { ok: false, at: next, why: 'the task has another time' };
  return { ok: true, at: next, why: null };
}

/** Registers the alarm and reads it back: { ok, at, why }. */
export const setAlarm = async (at, options = {}) => checkAlarm(await powershell(alarmScript(at, options)), at);

/** Removes the alarm (nothing when there is none). */
export const clearAlarm = ({ task = ALARM_TASK } = {}) => powershell(`$t = Get-ScheduledTask -TaskPath '${TASK_PATH}' -TaskName ${quoted(task)} -ErrorAction SilentlyContinue; if ($t) { $t | Unregister-ScheduledTask -Confirm:$false -ErrorAction Stop }; exit 0`);

/**
 * Puts the computer to sleep: never hibernates, never forces, and the alarms stay on (the last $false). Not rundll32
 * powrprof.dll,SetSuspendState, which may hibernate. The answer may come only after the computer wakes.
 */
export const SUSPEND_SCRIPT = "Add-Type -AssemblyName System.Windows.Forms; \"slept $([System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false))\"";
export async function suspend({ signal } = {}) {
  const out = await powershell(SUSPEND_SCRIPT, { timeout: 0, signal });
  return /slept True/.test(out) ? { ok: true } : { ok: false, why: 'Windows refused to sleep' };
}
