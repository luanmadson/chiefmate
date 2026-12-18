// Chiefmate's guard for the steps on Codex. Codex runs it before each shell command of a step (a PreToolUse hook given
// on its command line, src/tools.mjs codexStepArgs), with the call as JSON on standard input and the step's rules file
// as its argument. It refuses what Claude Code's deny rules refuse a step there: the commands that would publish (the
// words of GROK_DENY, src/tools.mjs, which ALWAYS_DISALLOWED's of src/runs.mjs are part of), the agent's own command
// rules ("Bash(git commit:*)" for a team lead) and the folders the step may not read (src/access.mjs stepAccess:
// Chiefmate's data/, other projects' working copies, the libraries' private folders). Exit code 2, with the reason on
// standard error, refuses the command and Codex tells the model why; 0 lets it run. A rules file missing or unreadable,
// a call it can't read or one with no command refuses it: the guard never fails open. Codex itself lets a call through
// when the guard doesn't start or answer, so Chiefmate tries it before each step (src/tools.mjs guardWorks).
// Like Claude Code's rules, it reads the command as written: a script that publishes, or a folder reached in a way the
// command doesn't spell out, passes it; the step's git also has no address to push to (codexStepArgs).
// A live session on Codex (src/sessions.mjs, "session": true) has it too, with a live session's rules: what Claude Code
// asks the owner for there ("asks", ASK_FIRST: a push, a pull request's or a repository's change, a remote) is refused
// until the owner allows it in the app ("allowed"), and each refusal is written down ("refusals") for Chiefmate to show
// the owner its card.
import { appendFileSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { browserKind } from './defaultbrowser.mjs';
import { allowedIn, commandParts, ruleCovers } from './ghrules.mjs';

// The commands that publish (GROK_DENY's, src/tools.mjs): a program and its subcommand, or a word alone (a host).
export const PUBLISHING = [
  ['git', 'push'], ['send-pack'], ['git', 'remote'], ['gh', 'pr'], ['gh', 'repo'], ['gh', 'api'], ['gh', 'gist'], ['gh', 'release'],
  ['gh', 'workflow'], ['gh', 'secret'], ['api.github.com'], ['uploads.github.com'], ['tailscale', 'serve'], ['tailscale', 'funnel'],
];
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The command Chiefmate tries the guard with before a step or a turn (src/tools.mjs guardWorks): always refused.
export const GUARD_PROBE = 'chiefmate-guard-probe';
// Between a program and its subcommand, only its options ("git -C <folder> -c <key=value> --no-pager push"): a search
// for the word (git grep push, git log --grep=remote) or another command (git ls-remote) is not that command.
const VALUE = `(?:"[^"]*"|'[^']*'|[^\\s"']+)`;
const OPTIONS = `(?:\\s+(?:-[A-Za-z]\\s+${VALUE}|--?[\\w-]+(?:=${VALUE})?))*`;
const word = w => `(?<![A-Za-z0-9_-])${escape(w)}(?:\\.exe)?["']?(?![A-Za-z0-9_-])`;

/** The rule for a command, as words: a program and its subcommands (options between each), or one word anywhere. */
export function commandRule(words) {
  const [program, ...rest] = words;
  if (!rest.length) return new RegExp(`(?<![A-Za-z0-9_])${escape(program)}(?![A-Za-z0-9_])`, 'i');
  return new RegExp(`${word(program)}${rest.map(w => `${OPTIONS}\\s+["']?${escape(w)}["']?(?![A-Za-z0-9_-])`).join('')}`, 'i');
}
const PUBLISHING_RULES = PUBLISHING.map(words => ({ words, rule: commandRule(words) }));

/**
 * The commands an agent's own deny rules refuse ("Bash(git commit:*)"), as words. A rule for an option before the action
 * ("Bash(gh pr -*)", src/ghrules.mjs) is left out: the actions' own rules already take options between their words
 * (commandRule), and the reads with an option ("gh pr -R o/r view") stay reads.
 */
export const deniedCommands = (disallowed = []) =>
  disallowed.map(rule => String(rule).match(/^Bash\((.+)\)$/)?.[1]).filter(inner => inner && !/\s-\*$/.test(inner))
    .map(inner => inner.replace(/:?\*+$/, '').trim().split(/\s+/).filter(Boolean)).filter(words => words.length);

/**
 * The rule of "asks" (in their order) a part of a command falls under, for a live session on Codex and its owner's card
 * (permissionOf in src/sessions.mjs): Claude Code's reading of it (ruleCovers), else the rule's words with options
 * between them ("git -C x push" under "Bash(git push:*)"); null for none.
 */
export function askedRule(asks, part) {
  return asks.find(rule => ruleCovers(rule, part)) ?? asks.find(rule => {
    const [words] = deniedCommands([rule]);
    return words && commandRule(words).test(part);
  }) ?? null;
}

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
 * and cwd); rules: { paths, commands } from the step's rules file; a live session's: { session: true, owner, paths,
 * asks (the rules that wait for the owner's yes), allowed (those they gave), refusals }.
 */
export function guardVerdict(call, rules, home = os.homedir(), platform = process.platform) {
  if (!rules || !Array.isArray(rules.paths)) return "Chiefmate's guard has no rules for this step, so it refuses every command.";
  const given = call?.tool_input?.command;
  const command = Array.isArray(given) ? given.join(' ') : given;
  // Codex gives the guard its shell commands only (matcher "Bash"): one with no command to read is refused too.
  if (typeof command !== 'string' || !command.trim()) return "Chiefmate's guard found no command to check in this call, so it refuses it.";
  if (command.trim() === GUARD_PROBE) return "Refused by Chiefmate's guard: it answers.";
  if (rules.session && platform === 'win32' && (/\b(?:CHIEFMATE_GIT_SIGNIN|GH_CONFIG_DIR)\b/i.test(command)
    || showToken.test(command) || (authStatus.test(command) && /--show-token\b/i.test(command)))) return SIGNIN_REFUSAL;
  // A direct headless Chromium launch can crash on the owner's desktop, even with a blank page. Refuse recognizable
  // launches, including the PowerShell form that first resolves the executable into a variable. Leave file searches,
  // Playwright scripts and version checks alone. As with the other rules, this cannot see inside an arbitrary script.
  if (platform === 'win32' && directBrowser(command)) {
    return BROWSER_REFUSAL;
  }
  if (rules.session) {
    const owner = rules.owner || 'the owner';
    const asks = (Array.isArray(rules.asks) ? rules.asks : []).map(String);
    const allowed = (Array.isArray(rules.allowed) ? rules.allowed : []).map(String);
    const waiting = commandParts(command).find(part => {
      const rule = askedRule(asks, part);
      return rule && !allowedIn(allowed, rule);
    });
    if (waiting) {
      return `Refused by Chiefmate until ${owner} allows it: "${waiting.slice(0, 200)}" sends something out of this computer or changes where it goes. Chiefmate now shows ${owner} a card in the app with this command: that card is their yes, so don't ask for it in the conversation. Say in a line what it sends and end your turn; when ${owner} allows it, Chiefmate tells you, and you run the same command again.`;
    }
  } else {
    const publishing = PUBLISHING_RULES.find(r => r.rule.test(command));
    if (publishing) {
      return `Refused by Chiefmate: "${publishing.words.join(' ')}" publishes or changes GitHub or this computer's network access, and only Chiefmate does that, when the run ends. Leave that command out, or say in your report what is left to publish.`;
    }
    const own = (Array.isArray(rules.commands) ? rules.commands : []).find(words => Array.isArray(words) && words.length && commandRule(words.map(String)).test(command));
    if (own) return `Refused by Chiefmate: "${own.join(' ')}" is not for this step (your agent's own rules).`;
  }
  const text = spelledOut(command, home);
  const named = namedPaths(command, call?.cwd, home);
  for (const denied of rules.paths.map(plain).filter(Boolean)) {
    const written = new RegExp(`${escape(denied)}(?![\\w.-])`).test(text);
    if (written || named.some(p => p === denied || p.startsWith(`${denied}/`))) {
      if (rules.session) return `Refused by Chiefmate: no live session reads or lists ${denied} (${rules.owner || 'the owner'}'s key, Chiefmate's secrets or its guard), whatever is allowed.`;
      return `Refused by Chiefmate: this step may not read or list ${denied} (Chiefmate's data, another project's working copy or a private folder). Work with the folders the step was given; if the task truly needs it, ask the manager.`;
    }
  }
  return null;
}

const BROWSER_REFUSAL = 'Chiefmate stopped a direct browser launch that can open Windows error dialogs. Use Playwright for a local preview if available. Do not retry the executable or change sandbox settings. Report any missing visual checks.';
const SIGNIN_REFUSAL = 'The temporary GitHub sign-in is private. Use gh auth status without showing the token.';
const showToken = commandRule(['gh', 'auth', 'token']);
const authStatus = commandRule(['gh', 'auth', 'status']);
const headlessProgram = /(?:^|[\\/])(?:chrome-headless-shell|headless_shell)(?:\.exe)?$/i;
const browserFlags = /(?:^|[\s'"(,])--(?:headless|dump-dom|screenshot|remote-debugging-port|print-to-pdf|no-sandbox)(?:[=\s'"),]|$)/i;
function directBrowser(command) {
  return commandParts(command).some(part => {
    const launch = part.replace(/^(?:&\s*|Start-Process\s+(?:-FilePath\s+)?)/i, '');
    const match = launch.match(/^(?:"([^"]+)"|'([^']+)'|(\S+))\s*(.*)$/);
    if (!match) return false;
    const program = match[1] || match[2] || match[3];
    const args = match[4];
    if (headlessProgram.test(program)) return !/^--(?:version|help)$/i.test(args);
    if (['chromium', 'edge'].includes(browserKind(program))) return browserFlags.test(args);
    return launch !== part && program.startsWith('$') &&
      (browserFlags.test(args) || (/\b(?:chromium_headless_shell|chrome-headless-shell)\b/i.test(command) && /@\w+/.test(args)));
  });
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
  // A live session's refusal, written down for Chiefmate to show the owner (src/sessions.mjs): never the probe's.
  if (reason && reason !== BROWSER_REFUSAL && reason !== SIGNIN_REFUSAL && rules?.session && rules.refusals && call?.tool_input?.command !== GUARD_PROBE) {
    try {
      const given = call.tool_input.command;
      appendFileSync(rules.refusals, `${JSON.stringify({ id: call.tool_use_id ?? null, command: Array.isArray(given) ? given.join(' ') : String(given ?? ''), at: new Date().toISOString() })}\n`);
    } catch {}
  }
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
