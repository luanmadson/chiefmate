// GitHub through gh in Claude Code's permission rules: what only reads pull requests and repositories, and what writes.
// The manager's conversation (src/manager.mjs) and the live sessions (src/sessions.mjs) share them.

// "gh pr" and "gh repo", by action: those that write on GitHub or change a folder (merges and closes go through
// Chiefmate's merge and close-pr, new repositories through repo-create). The rest only reads: gh pr view, list, diff,
// checks, status; gh repo view, list. An option before the action ("gh pr -R o/r merge 1") would slip past the
// actions' rules, so that form counts as a write too.
export const GH_WRITES = [
  ...['create', 'merge', 'close', 'reopen', 'edit', 'comment', 'review', 'ready', 'lock', 'unlock', 'update-branch', 'revert', 'checkout'].map(a => `Bash(gh pr ${a}:*)`),
  ...['create', 'delete', 'edit', 'rename', 'archive', 'unarchive', 'fork', 'sync', 'deploy-key', 'set-default', 'autolink', 'clone'].map(a => `Bash(gh repo ${a}:*)`),
  'Bash(gh pr -*)', 'Bash(gh repo -*)',
];

// gh api reads with GET; one of these options makes it write (another method, fields, a body). Claude Code's rules take
// "*" anywhere and read the words without their quotes, so each catches the option wherever it comes ("-XPOST",
// "--method=PATCH", "-f body=x" after the address). gh takes short options grouped ("-iX PUT", "-if body=x",
// "-iFbody=x"), so the short ones are caught as their letter anywhere after a "-": a read with such a letter after a
// "-" (a --jq naming a field with an "f") asks too. "-*f*" covers --field and --raw-field as well.
const API_WRITE_OPTIONS = ['-*X', '-*f', '-*F', '--method', '--input'];
export const GH_API_WRITES = API_WRITE_OPTIONS.map(o => `Bash(gh api* ${o}*)`);

// The reads a live session runs without asking: pull requests' state, checks and changes, and gh api (with
// GH_API_WRITES asked, where gh api is allowed this way).
export const GH_READS = [...['view', 'list', 'diff', 'checks', 'status'].map(a => `Bash(gh pr ${a}:*)`), 'Bash(gh api:*)'];

/**
 * Whether the owner's permissions in a session cover a rule: the rule itself, or a broader one given before the rules
 * went by action ("Bash(gh pr:*)" covers "Bash(gh pr merge:*)").
 */
export const allowedIn = (allowed, rule) => allowed.some(a => a === rule || (a.endsWith(':*)') && rule.startsWith(`${a.slice(0, -3)} `)));

/** A command line's words, quotes taken off. */
export const commandWords = text => (String(text).match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(w => w.replace(/^(["'])(.*)\1$/, '$2'));

/** The parts of a command line Claude Code checks one by one ("cd x && git push": "cd x", "git push"). */
export const commandParts = command => String(command).split(/&&|\|\||[;|\n]/).map(p => p.trim()).filter(Boolean);

/**
 * Whether a rule of Claude Code covers one part of a command, as Claude Code reads it: "Bash" covers every command;
 * "Bash(gh pr view:*)" the words "gh pr view" alone or followed by more; "Bash(gh api* -X*)" is a pattern where "*"
 * stands for anything. Any other tool's rule covers nothing here.
 */
export function ruleCovers(rule, part) {
  if (rule === 'Bash') return true;
  const inner = /^Bash\((.*)\)$/s.exec(rule)?.[1];
  if (inner === undefined) return false;
  const line = commandWords(part).join(' ');
  if (inner.endsWith(':*')) {
    const prefix = inner.slice(0, -2);
    return line === prefix || line.startsWith(`${prefix} `);
  }
  const pattern = inner.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${pattern}$`, 's').test(line) || (inner.endsWith(' *') && line === inner.slice(0, -2));
}

/**
 * What Claude Code does with a Bash command under these rules: "refused" (a part a deny rule covers), "asks" (a part an
 * ask rule covers, or one no allow rule covers in a mode that asks), or "runs". mode: "dontAsk" refuses what it would
 * ask (Chiefmate's turns in the app), "default" asks the owner. Claude Code also runs some read-only commands (ls,
 * cat...) by itself: left out here.
 */
export function bashDecision(command, { allow = [], ask = [], deny = [], mode = 'default' } = {}) {
  const parts = commandParts(command);
  const covered = rules => parts.some(p => rules.some(r => ruleCovers(r, p)));
  if (covered(deny)) return 'refused';
  const asked = covered(ask) || !parts.every(p => allow.some(r => ruleCovers(r, p)));
  return asked ? (mode === 'dontAsk' ? 'refused' : 'asks') : 'runs';
}

/**
 * The rule of every live session's standing instructions: check where a pull request, a branch or the main branch
 * stands before stating it, since summaries, notes and memory say what was known when they were written. shell: the
 * session runs commands (gh, git); the agent in charge has none, and checks a public repository through GitHub's API.
 */
export function checkBeforeStating(owner, { shell = true } = {}) {
  const how = shell
    ? 'check it now, on GitHub (`gh pr view <n> --json state,mergedAt,closedAt`, `gh pr list`, `gh api repos/<owner>/<repo>/pulls/<n>`) and in git (`git fetch`, then `git log origin/main`).'
    : "take it from the newest reading you have (the open matters read from GitHub, then the changes each turn of the conversation brings), and say from when it is; for a public repository you may check it now with WebFetch on GitHub's API (`https://api.github.com/repos/<owner>/<repo>/pulls/<n>`: state, merged_at).";
  return `## Where work stands: check before you state it\n\nBefore you tell ${owner} where a pull request, a branch or the main branch stands (open, waiting for review, merged, closed, in conflict), ${how} Summaries of earlier sessions, notes, the board and memory say what was known when they were written: a pull request they call open may have been merged or closed since. When you cannot check, say so, and where and from when your information is.`;
}
