// Chiefmate's guard for the steps on Codex. Codex runs it before each shell command of a step (a PreToolUse hook given
// on its command line, src/tools.mjs codexStepArgs), with the call as JSON on standard input and the step's rules file
// as its argument. It refuses what Claude Code's deny rules refuse a step there: the commands that would publish (the
// words of GROK_DENY, src/tools.mjs, which ALWAYS_DISALLOWED's of src/runs.mjs are part of) and the folders the step may
// not read (src/access.mjs stepAccess: Chiefmate's data/, other projects' working copies, the libraries' private
// folders). Exit code 2, with the reason on standard error, refuses the command and Codex tells the model why; 0 lets
// it run. A rules file missing or unreadable, or a call it can't read, refuses the command: the guard never fails open.
// Like Claude Code's rules, it reads the command as written: a script that runs git push, or a folder reached in a way
// the command doesn't spell out, passes it; the step's git also has no address to publish to (codexStepArgs).
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// The words that publish, in order in the command (GROK_DENY's, src/tools.mjs), each a whole word (git.exe counts as git).
export const PUBLISHING = [
  ['git', 'push'], ['send-pack'], ['git', 'remote'], ['gh', 'pr'], ['gh', 'repo'], ['gh', 'api'], ['gh', 'gist'], ['gh', 'release'],
  ['gh', 'workflow'], ['gh', 'secret'], ['api.github.com'], ['uploads.github.com'], ['tailscale', 'serve'], ['tailscale', 'funnel'],
];
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PUBLISHING_RULES = PUBLISHING.map(words => ({
  words,
  rule: new RegExp(words.map(w => `(?<![A-Za-z0-9_])${escape(w)}(?:\\.exe)?(?![A-Za-z0-9_])`).join('[\\s\\S]*?'), 'i'),
}));

/** The folders and files a step's deny rules keep it from reading (src/access.mjs denyRules: "Read(//c/x/**)"), as paths. */
export function deniedPaths(denied = []) {
  const paths = denied
    .map(rule => String(rule).match(/^Read\((.+)\)$/)?.[1])
    .filter(Boolean)
    .map(p => p.replace(/\/\*\*$/, '').replace(/^\/\/([a-z])\//i, (_, drive) => `${drive.toUpperCase()}:/`));
  return [...new Set(paths)];
}

// A path as the guard compares it: forward slashes, lower case, no slash at the end ("/c/x" written as "c:/x").
const plain = p => String(p).replaceAll('\\', '/').replace(/^\/([a-z])\//i, '$1:/').replace(/\/+$/, '').toLowerCase();

/** A command with its home folder written out (~, $HOME, $env:USERPROFILE, %USERPROFILE%), its slashes forward, in lower case. */
function spelledOut(command, home) {
  const h = home.replaceAll('\\', '/');
  return String(command)
    .replace(/\$env:(USERPROFILE|HOME)\b|%(USERPROFILE|HOME)%|\$\{?HOME\}?\b|(?<![\w.~-])~(?=[\\/]|$|\s)/gi, h)
    .replaceAll('\\', '/')
    .replace(/(^|[\s'"=(,;|&])\/([a-z])\//gi, '$1$2:/')
    .toLowerCase();
}

/** The paths the command names in words of their own (quotes taken off), relative ones read from its folder. */
function namedPaths(command, cwd, home) {
  const words = String(command).match(/"[^"]*"|'[^']*'|[^\s"'|&;<>()]+/g) ?? [];
  return words
    .map(w => w.replace(/^["']|["']$/g, '').replace(/^[A-Za-z-]+[:=](?=[.~\\/])/, ''))
    .filter(w => /[\\/]/.test(w) || w === '..' || w === '~')
    .map(w => plain(path.resolve(cwd || '.', spelledOut(w, home))));
}

/**
 * The guard's verdict on one call: null to let it run, else why it is refused. call: what Codex sends (tool_input.command
 * and cwd); rules: { paths } from the step's rules file.
 */
export function guardVerdict(call, rules, home = os.homedir()) {
  if (!rules || !Array.isArray(rules.paths)) return "Chiefmate's guard has no rules for this step, so it refuses every command.";
  const command = call?.tool_input?.command;
  if (typeof command !== 'string') return Array.isArray(command) ? guardVerdict({ ...call, tool_input: { command: command.join(' ') } }, rules, home) : null;
  const publishing = PUBLISHING_RULES.find(r => r.rule.test(command));
  if (publishing) {
    return `Refused by Chiefmate: "${publishing.words.join(' ')}" publishes or changes GitHub or this computer's network access, and only Chiefmate does that, when the run ends. Leave those words out of the command (a search or a commit message too), or say in your report what is left to publish.`;
  }
  const text = spelledOut(command, home);
  const named = namedPaths(command, call?.cwd, home);
  for (const denied of rules.paths.map(plain).filter(Boolean)) {
    const written = new RegExp(`${escape(denied)}(?![\\w.-])`).test(text);
    if (written || named.some(p => p === denied || p.startsWith(`${denied}/`))) {
      return `Refused by Chiefmate: this step may not read or list ${denied} (Chiefmate's data, another project's working copy or a private folder). Work with the folders the step was given; if the task truly needs it, ask the manager.`;
    }
  }
  return null;
}

/** The hook itself: reads the call, says no on standard error with exit code 2, or lets it run (exit code 0). */
export function guard(rulesFile, input, home = os.homedir()) {
  let rules = null;
  try {
    rules = JSON.parse(readFileSync(rulesFile, 'utf8'));
  } catch {}
  let call = null;
  try {
    call = JSON.parse(input);
  } catch {
    return { code: 2, reason: "Chiefmate's guard couldn't read this call, so it refuses it." };
  }
  const reason = guardVerdict(call, rules, home);
  return reason ? { code: 2, reason } : { code: 0, reason: null };
}

// Run by Codex: any error of its own refuses the call too (Codex lets a call through when its hook fails).
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  let verdict;
  try {
    verdict = guard(process.argv[2], readFileSync(0, 'utf8'));
  } catch (error) {
    verdict = { code: 2, reason: `Chiefmate's guard failed (${error.message}), so it refuses this call.` };
  }
  if (verdict.reason) process.stderr.write(verdict.reason);
  process.exit(verdict.code);
}
