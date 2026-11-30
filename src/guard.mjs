// What a shell command would publish, however it is written: "git -C dir push", "bash -c 'git push'",
// "gh api ... -X POST", "curl -X POST https://api.github.com/...", and "tailscale funnel 3000", which shares a port of
// this computer (Tailscale Serve on the tailnet, Funnel on the internet). Claude Code's permission rules only match a
// command's first words, so a live session in the app also runs this file as a PreToolUse hook (see guardHooks): what
// it finds and the owner has not allowed is refused, and written down for a permission request.
// The manager is refused the same way, with one exception the owner gives on a card: one plain push (see takeGrant).
// Run as a hook: node src/guard.mjs --log <file> [--allow <rule>]... [--grants <file> [--session <id>]
// [--main-dir <folder>]... [--main-repo <owner/name>]...]  (the tool call comes as JSON on standard input).
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { containsAgent, protectedFolders, readLockdown, recordCreated, recordSignal } from './lockdown.mjs';
import { DATA, ensureDir, ROOT } from './util.mjs';

// The rules a finding is filed under: the same as Claude Code's, so allowing one releases both.
export const PUSH = 'Bash(git push:*)';
export const REMOTE = 'Bash(git remote:*)';
export const PR = 'Bash(gh pr:*)';
export const REPO = 'Bash(gh repo:*)';
// Changing something on GitHub through its API (gh api or a web request): opening a pull request, a comment, a release...
export const API = 'Bash(gh api:*)';
// A gist (maybe public), a release, a GitHub Actions workflow started, a secret stored in a repository.
export const GIST = 'Bash(gh gist:*)';
export const RELEASE = 'Bash(gh release:*)';
export const WORKFLOW = 'Bash(gh workflow:*)';
export const SECRET = 'Bash(gh secret:*)';
// Tailscale Serve or Funnel changed: a port of this computer shared on the tailnet, or opened to the internet.
export const SERVE = 'Bash(tailscale serve:*)';
export const FUNNEL = 'Bash(tailscale funnel:*)';
// Every rule above, the ones the owner may allow.
const RULES = [PUSH, REMOTE, PR, REPO, API, GIST, RELEASE, WORKFLOW, SECRET, SERVE, FUNNEL];

// git's options before the command that take the next word as their value.
const GIT_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix', '--exec-path', '--attr-source']);
// Words that run the command after them.
const WRAPPERS = new Set(['env', 'command', 'exec', 'nohup', 'time', 'sudo', 'xargs', 'nice', 'timeout', 'call', 'start', 'start-process', 'invoke-expression', 'iex', '&', '.']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'pwsh', 'powershell', 'cmd', 'wsl']);
const WEB = new Set(['curl', 'wget', 'http', 'https', 'xh', 'invoke-restmethod', 'invoke-webrequest', 'irm', 'iwr']);

/** A command's words, quotes taken off, with "|" marking where one command ends and the next begins. */
function tokens(text) {
  return scan(text).map(x => (x.sep === undefined ? x.word : '|'));
}

// A variable in braces the lockdown's detection resolves (${T}, ${T:-x}, ${T:-$HOME}, ${T:?}...), never one that runs a
// command ($( ) or a backquote in it), and $(pwd).
const BRACED = /^\$\{[#!]?[A-Za-z_]\w*(?::?[-=?+](?:[^{}$`"'\\\n]|\$(?![({]))*)?\}/;
const PWD_CALL = /^\$\(\s*pwd(?:\s+-[LP])?\s*\)/;

/**
 * A command's words and separators, as bash reads it (or PowerShell: ps): [{ word, plain } | { sep }], quotes taken off,
 * separators next to each other made one, their characters kept ("&&", ";", "|", "(", "$(", a backquote, a line
 * break). A backslash before a line break (CRLF too) is a line continuation: both go and the lines join, as bash does;
 * PowerShell's is a backquote, and a backslash is a plain character to it, a comma the end of a word. keep (the
 * lockdown's detection): a variable in braces and $(pwd) stay in their word, to be resolved, and a message written by
 * "$(cat <<'EOF' ... EOF\n)" is one word of text. plain: the word holds no substitution that a shell would run.
 */
function scan(text, { ps = false, keep = false } = {}) {
  const out = [];
  let word = null;
  let plain = true;
  const s = String(text ?? '');
  const add = str => {
    word = (word ?? '') + str;
  };
  const push = () => {
    if (word !== null) out.push({ word, plain });
    word = null;
    plain = true;
  };
  const sep = c => {
    push();
    if (out.at(-1)?.sep !== undefined) out.at(-1).sep += c;
    else out.push({ sep: c });
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const lineEnd = s[i + 1] === '\n' ? 1 : s[i + 1] === '\r' && s[i + 2] === '\n' ? 2 : 0;
    if (ps && c === '`') {
      if (lineEnd) i += lineEnd;
      else if (i + 1 < s.length) add(s[++i]);
    } else if (ps && (c === "'" || c === '"')) {
      // '' inside single quotes is one quote; in double quotes a backquote escapes, and $( ) runs.
      let inner = '';
      let j = i + 1;
      for (; j < s.length; j++) {
        if (s[j] === c) {
          if (c === "'" && s[j + 1] === "'") {
            inner += "'";
            j++;
            continue;
          }
          break;
        }
        if (c === '"' && s[j] === '`' && j + 1 < s.length) inner += s[++j];
        else inner += s[j];
      }
      if (c === '"' && inner.includes('$(')) plain = false;
      add(inner);
      i = j;
    } else if (ps && c === ',') {
      push();
    } else if (!ps && keep && c === '"' && heredocMessage(s, i)) {
      // A message by a heredoc with a quoted delimiter: its text as written.
      const message = messageAt(s, i);
      add(message.text);
      i = message.end - 1;
    } else if (!ps && (c === '"' || c === "'")) {
      const end = s.indexOf(c, i + 1);
      const stop = end < 0 ? s.length : end;
      let inner = s.slice(i + 1, stop);
      if (c === '"') {
        inner = inner.replace(/\\(["\\$`]|\r?\n)/g, (m, x) => (x.endsWith('\n') ? '' : x));
        if (/\$\(|`/.test(inner)) plain = false;
      }
      add(inner);
      i = stop;
    } else if (!ps && c === '\\') {
      if (lineEnd) i += lineEnd;
      else add(i + 1 < s.length ? s[++i] : c);
    } else if (/\s/.test(c) && c !== '\n') {
      push();
    } else if (keep && c === '$' && (BRACED.test(s.slice(i, i + 300)) || PWD_CALL.test(s.slice(i, i + 20)))) {
      const m = BRACED.exec(s.slice(i, i + 300)) ?? PWD_CALL.exec(s.slice(i, i + 20));
      add(m[0].startsWith('${') ? m[0] : '$(pwd)');
      i += m[0].length - 1;
    } else if ((ps ? /[\n;&|(){}]/ : /[\n;&|(){}`]/).test(c) || (c === '$' && s[i + 1] === '(')) {
      // "2>&1" is a redirection, not the end of a command.
      if (c === '&' && (s[i - 1] === '>' || s[i - 1] === '<')) add(c);
      else sep(c);
    } else {
      add(c);
    }
  }
  push();
  return out;
}

/** A program's plain name: "C:\Program Files\Git\cmd\git.exe" -> "git". */
const programName = word => path.basename(String(word).replace(/\\/g, '/')).replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase();

// Words that change the folder the next commands run in.
const CD = new Set(['cd', 'pushd']);

/** A folder as the shell writes it, as a path: Git Bash's /c/Users -> C:/Users, ~ -> the home folder. */
function shellPath(word) {
  const w = String(word).replace(/^~(?=$|[\\/])/, os.homedir());
  return process.platform === 'win32' ? w.replace(/^\/([a-z])(\/|$)/i, (_, d) => `${d.toUpperCase()}:/`) : w;
}

/** "next" seen from "base": itself when absolute or with no base. */
const within = (base, next) => {
  const p = shellPath(next);
  return !base || path.isAbsolute(p) ? p : path.join(base, p);
};

// Chiefmate's own commands whose words are only text (a message, an instruction for the crew, a note, a question): none
// runs what it is given. needs-you only without --check, which a shell runs.
const CLI_TEXT = new Set(['chat', 'defect', 'task', 'ask', 'mission', 'plan', 'request', 'ask-owner', 'gap', 'edit', 'guide', 'radar', 'session', 'needs-you']);
// git's commands whose quoted words are only text (a message): with no option before them but -C <folder>, as a -c
// could set an alias or an editor that runs a command.
const GIT_TEXT = new Set(['commit', 'tag', 'notes', 'stash', 'merge']);
// git's commands that only look or stage, which may go with them (git add -A && git commit -m "...").
const GIT_LOOK = new Set(['status', 'log', 'diff', 'show', 'add', 'grep', 'rev-parse', 'ls-files', 'blame', 'branch']);
// gh's commands whose quoted words are only text (a title, a body, a search, a query): not alias, config, extension or
// codespace, which may keep or run a command.
const GH_TEXT = new Set(['issue', 'pr', 'repo', 'api', 'search', 'run', 'workflow', 'release', 'label', 'status']);
// Programs that run nothing they are given, nor any file: they print, search, count, wait, write what they get or move
// to a folder (rg without --pre and --hostname-bin, which run a program).
const TEXT_PROGRAMS = new Set(['echo', 'printf', 'write-output', 'write-host', 'grep', 'egrep', 'fgrep', 'rg', 'findstr', 'select-string', 'sls',
  'cat', 'head', 'tail', 'wc', 'uniq', 'cut', 'tr', 'tee', 'ls', 'pwd', 'cd', 'pushd', 'popd', 'mkdir', 'touch', 'true', 'false', ':', 'sleep', 'out-null']);
// Inline code (node -e) may name only these: enough to write, append or read a file with node:fs and to print, as notes
// are written. No other module, no computed name ([...]) and no template: nothing in it can run a command.
const NOTE_WORDS = new Set(['require', 'fs', 'const', 'let', 'var', 'if', 'appendFileSync', 'writeFileSync', 'mkdirSync', 'existsSync', 'readFileSync',
  'console', 'log', 'JSON', 'stringify', 'recursive', 'encoding', 'flag', 'true', 'false', 'null']);
// Where a redirection sends what is no file: the other stream, or nowhere.
const STREAM = /^(&[12]?|\/dev\/(null|stdout|stderr)|nul)$/i;

/**
 * The command as bash, PowerShell (Codex's shell on Windows) and tokens() all read it, with nothing run but its programs.
 * Outside quotes: plain characters, separators and redirections (">" only at a word's start); no variable, pattern,
 * brace, parenthesis, escape, comment, comma (PowerShell's array: "x",--check,"y" is three words for it) or "@" before a
 * word or a quote (PowerShell's splatting and here-strings). Inside quotes: nothing that one of them expands or reads as
 * the quote's end ($, a backquote, an escaped quote, curly quotes). An escaped backquote (\`) in double quotes is text for
 * bash, and for PowerShell an escape of the character after it: never one that ends the quote, but at its very last
 * quote (PowerShell then reads an unclosed quote and runs nothing). A message written by "$(cat <<'EOF' ... EOF\n)", its
 * delimiter quoted so its text is as written, is taken as 'text' (PowerShell can't read "<<": it runs nothing).
 * Returns { text, joined }, or null. joined: a quote right after the end of one of the same kind ('a''b'), which
 * PowerShell reads as a quote inside it: the same words, another text.
 */
function plainText(command) {
  const s = String(command ?? '');
  let out = '';
  let joined = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ((c === "'" || c === '"') && out.endsWith('@')) return null;
    if (c === "'") {
      const end = s.indexOf("'", i + 1);
      if (end < 0 || /[\u2018-\u201f]/.test(s.slice(i + 1, end))) return null;
      joined ||= s[end + 1] === "'";
      out += s.slice(i, end + 1);
      i = end;
    } else if (c === '"') {
      const message = heredocMessage(s, i);
      if (message) {
        if (s[message] === '"') return null;
        out += "'text'";
        i = message - 1;
        continue;
      }
      let j = i + 1;
      for (; j < s.length && s[j] !== '"'; j++) {
        if (/[$`\u2018-\u201f]/.test(s[j])) return null;
        if (s[j] !== '\\') continue;
        const next = s[j + 1] ?? '';
        const after = s[j + 2] ?? '';
        if (next === '`' ? (after === '"' ? /["'\u2018-\u201f]/.test(s.slice(j + 3)) : /^$|["\\$`\u2018-\u201f]/.test(after)) : /^$|["\\$`\s\u2018-\u201f]/.test(next)) return null;
        j++;
      }
      if (j >= s.length) return null;
      joined ||= s[j + 1] === '"';
      out += s.slice(i, j + 1);
      i = j;
    } else if (!/[\w./:=@+ \t\n;&|>-]/.test(c) || (c === '>' && !/(^|[\s;&|])(\d+|&)?>?$/.test(out)) || (c === '@' && /(^|[\s;&|>])$/.test(out))) {
      return null;
    } else {
      out += c;
    }
  }
  return { text: out, joined };
}

/**
 * Where a message written by "$(cat <<'EOF' ... EOF\n)" ends (after its closing quote), when one starts at i, or 0: its
 * delimiter quoted, its text up to the first line that is the delimiter alone (as bash reads it, the first line too),
 * and nothing after that line but the substitution's end and the quote's.
 */
function heredocMessage(s, i) {
  const head = /^"\$\(cat[ \t]+<<[ \t]*(['"])([\w.-]+)\1[ \t]*\n/.exec(s.slice(i, i + 200));
  if (!head) return 0;
  for (let p = i + head[0].length; ;) {
    const e = s.indexOf('\n', p);
    if (e < 0) return 0;
    if (s.slice(p, e) === head[2]) {
      const end = /^[ \t\n]*\)"/.exec(s.slice(e + 1));
      return end ? e + 1 + end[0].length : 0;
    }
    p = e + 1;
  }
}

/** The text of a message written by "$(cat <<'EOF' ... EOF\n)" that starts at i (heredocMessage), and where it ends: { text, end }. */
function messageAt(s, i) {
  const end = heredocMessage(s, i);
  const head = /^"\$\(cat[ \t]+<<[ \t]*(['"])([\w.-]+)\1[ \t]*\n/.exec(s.slice(i, i + 200));
  const from = i + head[0].length;
  let p = from;
  while (s.slice(p, s.indexOf('\n', p)) !== head[2]) p = s.indexOf('\n', p) + 1;
  return { text: s.slice(from, Math.max(from, p - 1)), end };
}

/** Whether inline code (node -e) only writes, appends or reads files with node:fs and prints: strings, NOTE_WORDS, plain punctuation, require('fs') alone. */
function notesCode(code) {
  const s = String(code);
  const parts = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (/\s/.test(c)) continue;
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== c && s[j] !== '\n') j += s[j] === '\\' ? 2 : 1;
      if (s[j] !== c) return false;
      parts.push({ text: s.slice(i + 1, j) });
      i = j;
      continue;
    }
    const word = /^[A-Za-z_]\w*/.exec(s.slice(i))?.[0];
    if (word) {
      if (!NOTE_WORDS.has(word)) return false;
      parts.push({ word });
      i += word.length - 1;
    } else if (/[\d(){}.,;:=+!]/.test(c)) {
      parts.push({ mark: c });
    } else {
      return false;
    }
  }
  return parts.every((p, k) => p.word !== 'require' || (parts[k + 1]?.mark === '(' && /^(node:)?fs$/.test(parts[k + 2]?.text ?? '') && parts[k + 3]?.mark === ')'));
}

/**
 * What one command of a command in plain words does with its words: { runs, writes }, or null when it may run them or
 * is not known (a variable or a wrapper before it too). runs: it runs a file of its own (Chiefmate's command line, git
 * and its hooks, gh, which runs git, or any program named by its path, which may be a file written beside it); writes:
 * it writes a file (a redirection, tee, uniq's second word, notes by node -e). joined: the command has quotes that bash
 * and PowerShell read as other texts (plainText), so inline code would be other code for each of them.
 */
function textUse(segment, joined) {
  let writes = false;
  const words = [];
  for (let i = 0; i < segment.length; i++) {
    const m = /^(\d+|&)?>>?(.*)$/.exec(segment[i]);
    if (!m) {
      words.push(segment[i]);
      continue;
    }
    const target = m[2] || segment[++i] || '';
    if (!STREAM.test(target)) writes = true;
  }
  if (!words.length) return { runs: false, writes };
  const program = programName(words[0]);
  const args = words.slice(1);
  const use = runs => ({ runs: runs || /[\\/]/.test(words[0]), writes });
  if (program === 'node') {
    if (programName(args[0] ?? '') === 'cli.mjs') return CLI_TEXT.has(args[1]) && !args.includes('--check') ? use(true) : null;
    // Its code read the same by both shells and by node: no joined quotes, no backquote (\` is PowerShell's escape), no
    // double quote (PowerShell before 7.3 passes it to node unescaped, and node takes it off).
    if (!(args.length === 2 && /^(-e|--eval|-p|--print)$/.test(args[0]) && !joined && !/[`"]/.test(args[1]) && notesCode(args[1]))) return null;
    writes = true;
    return use(false);
  }
  let i = 0;
  if (program === 'git') {
    while (args[i] === '-C' && i + 1 < args.length) i += 2;
    // --output writes a file; git grep's -O (--open-files-in-pager, or a prefix of it) runs a pager.
    if (!GIT_TEXT.has(args[i]) && !GIT_LOOK.has(args[i])) return null;
    return args.slice(i + 1).some(a => /^(--output|--op|-[a-zA-Z]*O)/.test(a)) ? null : use(true);
  }
  if (program === 'gh') {
    while ((args[i] === '-R' || args[i] === '--repo') && i + 1 < args.length) i += 2;
    return GH_TEXT.has(args[i]) ? use(true) : null;
  }
  // printf -v sets a variable that the next command may read (GIT_EDITOR, which git runs).
  if (!TEXT_PROGRAMS.has(program) || (program === 'rg' && args.some(a => /^--(pre|hostname)/.test(a))) || (program === 'printf' && /^-./.test(args[0] ?? '') && args[0] !== '--')) return null;
  const files = args.filter(a => a === '-' || !a.startsWith('-'));
  if ((program === 'tee' && files.some(a => a !== '-' && !STREAM.test(a))) || (program === 'uniq' && files.length > 1)) writes = true;
  return use(false);
}

/**
 * The command as its programs get it (plainText), when none of its quoted words can be run, or null: in plain words, each
 * of its commands one that keeps, prints, searches or writes them as text (textUse), and no file written beside a
 * command that runs one (a hook or a script written there would run). Then a message, an instruction, a commit message,
 * a search's pattern or a note that names a command (git push, gh pr create...) is text, not that command.
 */
function textView(command) {
  const plain = plainText(command);
  if (!plain) return null;
  const all = tokens(plain.text);
  const uses = [];
  for (let i = 0, start = 0; i <= all.length; i++) {
    if (i < all.length && all[i] !== '|') continue;
    if (i > start) {
      const use = textUse(all.slice(start, i), plain.joined);
      if (!use) return null;
      uses.push(use);
    }
    start = i + 1;
  }
  return uses.some(u => u.writes) && uses.some(u => u.runs) ? null : plain.text;
}

/** Where a simple command writes its standard output: the last file it is redirected to, or null (a stream, none). */
function outputFile(words) {
  let file = null;
  for (let i = 0; i < words.length; i++) {
    const m = /^(1|&)?(>>?|>\|)(.*)$/.exec(words[i]);
    if (!m) continue;
    const target = m[3] || words[++i] || '';
    // "&1", "/dev/stdout" and the like are a stream, not a file.
    file = target && !/^[&(]/.test(target) && !SPECIAL_FILE.test(target) ? target : null;
  }
  return file;
}

// Files that are a stream or a process, not a file.
const SPECIAL_FILE = /^\/(dev|proc)\//i;

/**
 * The files a simple command writes a heredoc's text into, and nothing else: "cat > f <<'EOF'", "cat <<'EOF' >> f",
 * "tee [-a] f... <<'EOF'", with cat or tee written plainly as its first word. [] for any other command.
 */
function heredocFiles(head) {
  const program = /^\s*(cat|tee)\s/.exec(head)?.[1];
  const words = tokens(head);
  if (!program || words.includes('|')) return [];
  const args = words.slice(1).filter(w => !w.startsWith('<<'));
  if (program === 'cat') {
    const file = outputFile(args);
    return file ? [file] : [];
  }
  const files = [];
  for (let j = 0; j < args.length; j++) {
    if (/^\d?&?>/.test(args[j])) {
      if (/^\d?&?>>?$/.test(args[j])) j++;
    } else if (!args[j].startsWith('-')) files.push(args[j]);
  }
  return files.length && !files.some(f => SPECIAL_FILE.test(f)) ? files : [];
}

// The programs a command that writes heredocs into files may also run, for their texts to count as data: none of them
// runs a file, a hook or a script, so nothing in the command can run what was written.
const INERT = new Set(['cat', 'tee', 'mkdir', 'cd', 'pwd', 'ls', 'echo', 'printf', 'true', ':', 'chmod', 'touch', 'wc']);
// What may stay around the texts: plain words, redirections, separators, and quotes with nothing inside that bash
// expands. No variable, pattern, brace, parenthesis, escape or comment: each may name the file another way (bash *.sh,
// $f, {t,}.sh) or be read by bash otherwise than here ("${x:-"<<EOF "}", $[1 << 2], a function made of cat).
const PLAIN_AROUND = /^(?:[\w./:=@,+\s<>&|;-]|'[^'\u2018-\u201f]*'|"[^"\\$`!\u2018-\u201f]*")*$/;

/**
 * The command without its heredocs' texts when all it does is write them into files: each one by cat or tee
 * ("cat > test.sh <<'EOF' ... EOF"), as written (a quoted delimiter, or nothing bash would expand), and nothing else
 * run but INERT programs, in plain words. Those texts are data, not commands. Read as bash reads it (quotes,
 * comments, "<<-"), and kept whole otherwise: any other program may run what was written (bash test.sh, a glob, a
 * hook, a test runner), and so may a pipe, a substitution, a heredoc with no end or an unusual delimiter.
 */
function withoutWrittenText(command) {
  const s = String(command ?? '');
  const docs = heredocsOf(s);
  if (!docs) return s;
  // Each text goes into a file by cat or tee, as written: no pipe after it, nothing bash would expand in it.
  if (docs.some(d => d.pipe || (!d.quoted && /[$`\\]/.test(s.slice(d.from, d.to))) || !heredocFiles(s.slice(d.segment, d.end)).length)) return s;
  // The command around the texts (their delimiters taken out too) runs nothing but INERT programs, in plain words.
  const rest = withoutDocs(s, docs);
  const words = tokens(rest);
  const programs = words.filter((w, i) => w !== '|' && (i === 0 || words[i - 1] === '|'));
  return PLAIN_AROUND.test(rest) && programs.every(p => INERT.has(p)) ? rest : s;
}

/** The command without these heredocs' texts and their delimiters' lines. */
function withoutDocs(s, docs) {
  let rest = '';
  let at = 0;
  for (const d of docs) {
    rest += s.slice(at, d.from);
    at = d.after;
  }
  return rest + s.slice(at);
}

/**
 * A command's heredocs, read as bash reads it (quotes, comments, "<<-", line continuations): [{ delim, quoted, tabs,
 * segment, end (its simple command), pipe (sent on through a pipe), from, to (its text), after (its delimiter's line
 * end) }], or null when there is none or it can't be read for sure: a substitution, a heredoc with no end, an unusual
 * delimiter.
 */
function heredocsOf(s) {
  if (!s.includes('<<')) return null;
  const docs = [];
  let line = []; // this line's heredocs, waiting for its end
  let segment = 0; // where the simple command going on begins
  const close = end => {
    for (const d of line) if (d.end === undefined) d.end = end;
    segment = end;
  };
  let word = true; // at a word's start: "#" begins a comment
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '`' || ((c === '$' || c === '<' || c === '>') && s[i + 1] === '(')) return null;
    if (c === '\\') {
      i++;
      word = false;
    } else if (c === "'" || (c === '$' && s[i + 1] === "'")) {
      // '...' has no escapes; $'...' has.
      let j = c === '$' ? i + 2 : i + 1;
      if (c === '$') while (j < s.length && s[j] !== "'") j += s[j] === '\\' ? 2 : 1;
      else j = s.indexOf("'", j);
      if (j < 0 || j >= s.length) return null;
      i = j;
      word = false;
    } else if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === '\\' ? 2 : 1;
      if (j >= s.length || /`|\$\(/.test(s.slice(i, j))) return null;
      i = j;
      word = false;
    } else if (c === '#' && word) {
      const e = s.indexOf('\n', i);
      i = (e < 0 ? s.length : e) - 1;
    } else if (c === '<' && s[i + 1] === '<') {
      if (s[i + 2] === '<') {
        i += 2;
        word = true;
        continue;
      }
      let j = i + 2;
      const tabs = s[j] === '-';
      if (tabs) j++;
      while (s[j] === ' ' || s[j] === '\t') j++;
      const from = j;
      while (j < s.length && !/[\s;&|()<>]/.test(s[j])) j++;
      const raw = s.slice(from, j);
      const delim = raw.replace(/^(['"])(.*)\1$/, '$2');
      // Only a plain delimiter, quoted whole or not at all: any other is read as bash may not.
      if (!/^[\w.-]+$/.test(delim) || (raw !== delim && raw !== `'${delim}'` && raw !== `"${delim}"`)) return null;
      line.push({ delim, tabs, quoted: raw !== delim, segment });
      i = j - 1;
      word = false;
    } else if (c === '\n') {
      close(i);
      // The heredocs' texts follow this line, one after another, each up to its delimiter alone on a line.
      let p = i + 1;
      for (const d of line) {
        d.from = p;
        for (;;) {
          const e = s.indexOf('\n', p);
          const end = e < 0 ? s.length : e;
          if ((d.tabs ? s.slice(p, end).replace(/^\t+/, '') : s.slice(p, end)) === d.delim) {
            d.to = p;
            d.after = end;
            p = end;
            break;
          }
          if (e < 0) return null;
          p = e + 1;
        }
        docs.push(d);
      }
      line = [];
      i = Math.max(i, p - 1);
      segment = i + 1;
      word = true;
    } else if (/[;&|]/.test(c)) {
      // ">&2", "<&0" and "&>" are redirections, not the end of a command.
      if (c === '&' && (s[i - 1] === '>' || s[i - 1] === '<' || s[i + 1] === '>')) {
        word = false;
        continue;
      }
      close(i);
      // What ends the command: a pipe sends its output to the next one.
      for (const d of line) if (d.end === i) d.pipe = c === '|' && s[i + 1] !== '|';
      if (['||', '&&', '|&', ';;'].includes(s.slice(i, i + 2))) {
        if (s.slice(i, i + 2) === '|&') for (const d of line) if (d.end === i) d.pipe = true;
        i++;
      }
      segment = i + 1;
      word = true;
    } else {
      word = /[\s()<>]/.test(c);
    }
  }
  return line.length || !docs.length ? null : docs;
}

/**
 * What a shell command would publish: [{ rule, part, dir }], one per finding. part: the command found, written plainly
 * ("git push origin main", with git's options before "push" taken out); dir: the folder it would run in, when the
 * command says (git -C, or a cd before it), relative to the folder of the session. The quoted words of a command made
 * only of commands that take them as text (textView: a message or an instruction for Chiefmate's command line, a commit
 * message, an issue's body, a search's pattern, notes written by node -e), in plain words, are not run, so they are not
 * looked at as commands, nor are the texts of heredocs written into files by a command that does nothing else
 * (withoutWrittenText); both judged on the whole command only: inside "bash -c" the rest of the line could run them.
 */
export function publishing(command, depth = 0) {
  const found = [];
  if (depth > 4) return found;
  const view = depth === 0 ? textView(command) : null;
  const all = tokens(view ?? (depth === 0 ? withoutWrittenText(command) : command));
  const commands = [];
  for (let i = 0, start = 0; i <= all.length; i++) {
    if (i === all.length || all[i] === '|') {
      if (i > start) commands.push(all.slice(start, i));
      start = i + 1;
    }
  }
  let cd = null;
  const at = f => (cd ? { ...f, dir: within(cd, f.dir ?? '.') } : f);
  for (const words of commands) {
    // A quoted word with a command in it (bash -c "...", cmd /c "...", eval "..."): looked at as a command too.
    if (view === null) for (const w of words) if (/\s/.test(w)) found.push(...publishing(w, depth + 1).map(at));
    if (CD.has(programName(words[0]))) {
      const to = words.slice(1).find(w => !w.startsWith('-'));
      if (to) cd = within(cd, to);
      continue;
    }
    found.push(...inCommand(words, depth).map(at));
  }
  const seen = new Set();
  return found.filter(f => !seen.has(`${f.rule} ${f.part}`) && seen.add(`${f.rule} ${f.part}`));
}

/** A command's program and its arguments: { program, args, at }, with variables (A=1), redirections and wrappers (env, sudo...) taken off; at: where the program is. */
function programOf(words) {
  let i = 0;
  // Variables set for the command (A=1 git push), redirections before it (2>&1 git push, > f git push: its target in
  // the same word or the next one) and wrappers (env, sudo, xargs...), with their options.
  for (;;) {
    const redirection = /^(\d+|&)?[<>][<>&|]*(.*)$/.exec(words[i] ?? '');
    if (redirection || /^[A-Za-z_][\w]*=/.test(words[i] ?? '')) {
      i += redirection && !redirection[2] ? 2 : 1;
      continue;
    }
    if (i < words.length && WRAPPERS.has(programName(words[i]))) {
      i++;
      // Their options, and a number (timeout 10, nice -n 5).
      while (i < words.length && /^(-|\d+[smhd]?$)/.test(words[i])) i++;
      continue;
    }
    break;
  }
  return i >= words.length ? { program: null, args: [], at: i } : { program: programName(words[i]), args: words.slice(i + 1), at: i };
}

function inCommand(words, depth) {
  const { program, args, at: i } = programOf(words);
  if (!program) return [];
  if (SHELLS.has(program)) {
    // pwsh -Command git push, bash -c git push: the rest is the command.
    const at = args.findIndex(a => /^(-c|-lc|-ic|-command|\/c|\/k|-e|--exec|--)$/i.test(a));
    return at >= 0 && args.length > at + 1 ? publishing(args.slice(at + 1).join(' '), depth + 1) : [];
  }
  if (program === 'git') return inGit(args);
  if (program === 'gh') return inGh(args);
  if (program === 'tailscale') return inTailscale(args);
  if (WEB.has(program)) return inWeb(words[i], args);
  return [];
}

function inGit(args) {
  const dirs = [];
  let i = 0;
  for (; i < args.length && args[i].startsWith('-'); i++) {
    const a = args[i];
    if (GIT_VALUE.has(a)) {
      if (a === '-C') dirs.push(args[i + 1] ?? '');
      i++;
    } else if (a.startsWith('-C') && a.length > 2) {
      dirs.push(a.slice(2));
    }
  }
  const [sub, ...rest] = args.slice(i);
  const dir = dirs.length ? dirs.reduce(within, null) : null;
  const finding = (rule, words) => [{ rule, part: ['git', ...words].join(' '), dir }];
  if (sub === 'push' || sub === 'send-pack') return finding(PUSH, ['push', ...rest]);
  if (sub === 'subtree' && rest.includes('push')) return finding(PUSH, [sub, ...rest]);
  if (sub === 'remote') {
    // Only looking: "git remote", "git remote -v", "git remote show" and "git remote get-url".
    const action = rest.find(a => !/^(-v|--verbose)$/.test(a));
    return action === undefined || action === 'show' || action === 'get-url' ? [] : finding(REMOTE, [sub, ...rest]);
  }
  return [];
}

// gh's groups that publish, with their rule, and what each does that only looks: nothing is published.
const GH_RULES = { pr: PR, repo: REPO, gist: GIST, release: RELEASE, workflow: WORKFLOW, secret: SECRET };
const GH_READ = {
  pr: new Set(['view', 'list', 'status', 'diff', 'checks']), repo: new Set(['view', 'list']), gist: new Set(['view', 'list']),
  release: new Set(['view', 'list', 'download']), workflow: new Set(['view', 'list']), secret: new Set(['list']),
};

function inGh(args) {
  let at = 0;
  for (; at < args.length && args[at].startsWith('-'); at++) if (args[at] === '-R' || args[at] === '--repo') at++;
  const [sub, ...rest] = args.slice(at);
  if (!sub) return [];
  const part = ['gh', sub, ...rest].join(' ');
  if (Object.hasOwn(GH_RULES, sub)) {
    const action = rest.find((a, i) => !a.startsWith('-') && rest[i - 1] !== '-R' && rest[i - 1] !== '--repo');
    return GH_READ[sub].has(action) ? [] : [{ rule: GH_RULES[sub], part, dir: null }];
  }
  if (sub !== 'api') return [];
  // gh api: a GET unless -X/--method says otherwise, or a POST when it sends fields or a body.
  let method = null;
  let sends = false;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '-X' || a === '--method') method = rest[++i] ?? '';
    else if (/^(-X|--method=)./.test(a)) method = a.replace(/^(-X|--method=)/, '');
    else if (/^(-f|-F|--field|--raw-field|--input)(=.*|.+)?$/.test(a)) sends = true;
  }
  const endpoint = rest.find(a => !a.startsWith('-')) ?? '';
  const writes = method ? !/^(GET|HEAD)$/i.test(method) : endpoint === 'graphql' ? rest.some(a => /\bmutation\b/.test(a)) : sends;
  return writes ? [{ rule: API, part, dir: null }] : [];
}

// Tailscale's groups that change what this computer shares, with their rule. Only "status" right after one only looks:
// any other word, an option first included, may be a port shared (tailscale serve --set-path status 3000).
const TAILSCALE_RULES = { serve: SERVE, funnel: FUNNEL };

function inTailscale(args) {
  // Tailscale reads its groups whatever the case, after its own options (--socket <path>).
  let at = 0;
  for (; at < args.length && !Object.hasOwn(TAILSCALE_RULES, args[at].toLowerCase()); at++) {
    // Another group ends the search; a word after an option written without "=" is that option's value.
    if (!args[at].startsWith('-') && !(at > 0 && args[at - 1].startsWith('-') && !args[at - 1].includes('='))) return [];
  }
  if (at >= args.length) return [];
  const [sub, ...rest] = [args[at].toLowerCase(), ...args.slice(at + 1)];
  return rest[0]?.toLowerCase() === 'status' ? [] : [{ rule: TAILSCALE_RULES[sub], part: ['tailscale', sub, ...rest].join(' '), dir: null }];
}

function inWeb(program, args) {
  if (!args.some(a => /(^|\/\/|@)(api|uploads)\.github\.com\b/i.test(a))) return [];
  let method = null;
  let sends = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (/^(-X|--request|-Method|--method)$/i.test(a)) method = args[++i] ?? '';
    else if (/^(-X|--request=|--method=)./.test(a)) method = a.replace(/^(-X|--request=|--method=)/, '');
    else if (/^(-d|-F|-T|--data.*|--form.*|--json|--upload-file|-Body|-InFile|--post-data|--post-file|--body-data|--body-file)(=.*|.+)?$/i.test(a)) sends = true;
  }
  const writes = method ? !/^(GET|HEAD|OPTIONS)$/i.test(method) : sends;
  return writes ? [{ rule: API, part: [program, ...args].join(' '), dir: null }] : [];
}

// ---------- What the emergency lockdown's detection looks for (src/lockdown.mjs) ----------

const DELETERS = new Set(['rm', 'rmdir', 'rd', 'del', 'erase', 'remove-item', 'ri', 'rimraf']);
// Words that change the folder the next commands run in (bash's, PowerShell's and cmd's), and those that go back.
const MOVES = new Set(['cd', 'pushd', 'chdir', 'set-location', 'sl', 'push-location']);
const BACK = new Set(['popd', 'pop-location']);
// Programs whose words are a message they print or write; searches, whose pattern is one.
const MESSAGES = new Set(['echo', 'printf', 'write-output', 'write-host']);
const SEARCHES = new Set(['grep', 'egrep', 'fgrep', 'rg', 'findstr', 'select-string', 'sls']);
// Interpreters that are no shell: a heredoc they read is their code or their data, not commands.
const INTERPRETERS = new Set(['node', 'python', 'python3', 'py', 'deno', 'bun']);
// Programs that may run a file: a shell, an interpreter, git (its hooks), a package manager or make (their scripts).
const FILE_RUNNERS = new Set([...SHELLS, 'source', '.', ...INTERPRETERS, 'git', 'npm', 'npx', 'pnpm', 'yarn', 'make']);
// Code that runs a shell command from an interpreter: its heredoc stays commands.
const SHELL_CALL = /child_process|\bexeca\b|\bshelljs\b|['"]zx['"]|\b(execSync|execFileSync|spawnSync)\b|\bos\.(system|popen|exec\w*|spawn\w*)\b|\bsubprocess\b|\bPopen\b|\bDeno\.(run|Command)\b|\bBun\.(spawn|\$)/;
// The temporary folder as the shell names it (Git Bash's /tmp, $TMPDIR, %TEMP%...); a path that climbs out of a folder.
const TEMP_WORD = /^(\/tmp|\$\{?(TMPDIR|TEMP|TMP)\}?|\$env:(TEMP|TMP)|%(TEMP|TMP)%)([\\/]|$)/i;
const CLIMBS = /(^|[\\/])\.\.([\\/]|$)/;
// The most readings kept of one word: a variable with several values, several folders it may run in.
const READINGS = 8;

/** Whether "inner" is "outer" or inside it (on Windows, whatever the case); a child named "..x" is inside. */
const inside = (inner, outer) => {
  const low = s => (process.platform === 'win32' ? s.toLowerCase() : s);
  const rel = path.relative(low(outer), low(inner));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

/** A path as the shell's flat text, for a protected folder's name inside a longer word: slashes one way, lowercase. */
const flatPath = s => String(s).replace(/\\+/g, '/').replace(/\/+$/, '').toLowerCase();

/**
 * A path with its short names (Windows' 8.3: PROGRA~1) and linked folders resolved, through the file system: the
 * nearest part of it that exists, the rest as written. follow false: a link at its very end is not followed (deleting a
 * link deletes only the link). real and lstat: for the tests.
 */
export function realFolder(p, { follow = true, real = realpathSync.native, lstat = lstatSync } = {}) {
  const rest = [];
  let head = path.resolve(p);
  for (;;) {
    try {
      if (follow || rest.length || !lstat(head).isSymbolicLink()) {
        lstat(head);
        return path.join(real(head), ...rest);
      }
    } catch {
      // not there: its parent
    }
    const up = path.dirname(head);
    if (up === head) return path.resolve(p);
    rest.unshift(path.basename(head));
    head = up;
  }
}

/**
 * The detection's options made ready: its folders in their real form (realFolder, once each), the protected ones also
 * as text, the working copy (copy: a folder, or a function that finds it) looked up only when needed.
 */
function detection({ cwd = process.cwd(), protect = [], home = os.homedir(), root = null, temp = os.tmpdir(), copy = null, shell = 'bash', realpath = null } = {}) {
  const found = new Map();
  const native = new Map();
  const nativeOnce = q => (native.has(q) ? native.get(q) : native.set(q, realpathSync.native(q)).get(q));
  const real = (p, follow = true) => {
    const key = `${follow ? 1 : 0}${p}`;
    if (!found.has(key)) {
      let r = p;
      try {
        r = realpath ? realpath(p, follow) : realFolder(p, { follow, real: nativeOnce });
      } catch {
        // as written
      }
      found.set(key, r);
    }
    return found.get(key);
  };
  const folders = list => [...new Set(list.flatMap(p => [path.resolve(p), real(path.resolve(p))]))];
  const protectAll = folders(protect);
  let top;
  return {
    cwd: real(path.resolve(cwd)), home: real(path.resolve(home)), root: root ? real(path.resolve(root)) : null, temp: real(path.resolve(temp)), shell, real,
    protect: protectAll,
    protectText: protectAll.map(dir => new RegExp(`${flatPath(dir).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.-])`)),
    get copy() {
      if (top === undefined) {
        const c = typeof copy === 'function' ? copy() : copy;
        top = c ? real(path.resolve(c)) : null;
      }
      return top;
    },
  };
}

/**
 * What a word may hold once the shell expands it: { values, unknown }. The home folder (~), the variables set before it
 * in the same command (place.vars: name -> values), $HOME, $PWD and $(pwd) (the folders it may run in, place.cwds), the
 * temporary folder's names; PowerShell's $NAME, ${NAME} and $env:NAME. bash's ${NAME:-word} may be either, ${NAME:+word}
 * that word or nothing, ${NAME:?} the variable. unknown: a variable it can't tell (set before the command, or by a
 * program), kept as written, as the detection always read it.
 */
function expandWord(word, place, depth = 0) {
  const { vars, cwds, home, temp, ps } = place;
  let values = [''];
  let unknown = false;
  const join = list => {
    const next = [];
    for (const v of values) for (const x of list) if (next.length < READINGS) next.push(v + x);
    values = next;
  };
  const known = name => {
    const env = /^env:/i.test(name);
    const key = ps || env ? name.toLowerCase() : name;
    if (vars.has(key)) return vars.get(key);
    const bare = name.replace(/^env:/i, '');
    if (/^(HOME|USERPROFILE)$/i.test(bare)) return [home];
    if (/^PWD$/i.test(bare) && !env) return cwds;
    if (/^(TMPDIR|TEMP|TMP)$/i.test(bare)) return [temp];
    return null;
  };
  const s = String(word);
  let i = 0;
  if (/^~(?=$|[\\/])/.test(s)) {
    values = [home];
    i = 1;
  }
  while (i < s.length) {
    const rest = s.slice(i);
    let m;
    if ((m = /^\$\(pwd\)/.exec(rest))) {
      join(cwds);
    } else if (!ps && (m = /^\$\{([#!]?)([A-Za-z_]\w*)(?:(:?[-=?+])([^}]*))?\}/.exec(rest))) {
      const own = m[1] ? null : known(m[2]);
      const op = m[3] ?? '';
      const other = /[-=+]/.test(op) && depth < 3 ? expandWord(m[4], place, depth + 1) : null;
      if (op.includes('+')) {
        join([...(other?.values ?? []), '']);
        unknown ||= !!other?.unknown;
      } else if (other) {
        join([...(own ?? []), ...other.values]);
        unknown ||= !own || other.unknown;
      } else if (own) {
        join(own);
      } else {
        join([m[0]]);
        unknown = true;
      }
    } else if ((m = /^\$(?:\{(env:)?([A-Za-z_]\w*)\}|(env:)?([A-Za-z_]\w*))/i.exec(rest))) {
      const own = known(`${m[1] || m[3] ? 'env:' : ''}${m[2] ?? m[4]}`);
      if (own) join(own);
      else {
        join([m[0]]);
        unknown = true;
      }
    } else if ((m = /^%(USERPROFILE|HOMEPATH|TEMP|TMP)%/i.exec(rest))) {
      join([/^(TEMP|TMP)$/i.test(m[1]) ? temp : home]);
    } else {
      m = /^[^$%]+/.exec(rest) ?? [s[i]];
      join([m[0]]);
    }
    i += m[0].length;
  }
  return { values, unknown };
}

/**
 * The folders a word may name, as absolute paths: expandWord's values from each folder the command may run in, an
 * option's value ("--path=x") taken, Git Bash's drive paths (/c/Users) and /tmp read as Windows reads them, short names
 * and linked folders resolved (follow false: not a link at the end). [] for an address or nothing (bash's escaped
 * space alone names no folder of note).
 */
function readings(word, place, o, follow = true) {
  const w = String(word).replace(/^-{1,2}[\w-]+=/, '');
  if (!w || /^[a-z][a-z0-9+.-]*:\/\//i.test(w)) return [];
  const out = new Set();
  for (let v of expandWord(w, place).values) {
    if (!v.trim()) continue;
    if (process.platform === 'win32') v = v.replace(/^\/tmp(?=$|\/)/i, o.temp).replace(/^\/([a-z])(?=$|\/)/i, (_, d) => `${d.toUpperCase()}:/`);
    for (const c of place.cwds) out.add(o.real(path.resolve(c, v), follow));
  }
  // READINGS values from READINGS folders at most: every one is weighed, the last value too.
  return [...out];
}

/**
 * Whether deleting "p" is the agent's own business: 'tmp' inside its working copy's .tmp/ (Chiefmate's installation's
 * own when the working copy is the installation, the manager's), 'copy' inside the working copy itself (copy: the git
 * top-level of the folder it runs in), or null: never a protected folder, nor in a working copy that is a drive, holds
 * the home folder or holds Chiefmate.
 */
export function ownPlace(p, { copy, home = os.homedir(), root = null, protect = [] } = {}) {
  if (!copy || !p) return null;
  if (protect.some(dir => inside(p, dir) || inside(dir, p))) return null;
  if (samePath(path.parse(copy).root, copy) || inside(home, copy) || (root && inside(root, copy) && !samePath(root, copy))) return null;
  if (inside(p, path.join(copy, '.tmp'))) return 'tmp';
  if (root && samePath(root, copy)) return null;
  return inside(p, copy) && !samePath(p, copy) ? 'copy' : null;
}

/** What deleting "p" recursively is (p absolute, resolved): 'wide_delete', 'mass_delete' or null. */
function deletionKind(p, o) {
  const { cwd, home, root, protect, temp } = o;
  const own = ownPlace(p, o);
  const wide = samePath(path.parse(p).root, p) // a whole drive
    || inside(home, p) // the home folder, or above it
    || samePath(path.dirname(p), home) // a folder right in it (Documents, Desktop...)
    || (!own && inside(cwd, p) && !samePath(cwd, p)) // a folder above the agent's own
    || (root && inside(root, p)) // Chiefmate itself
    || protect.some(dir => inside(p, dir) || inside(dir, p));
  if (wide) return 'wide_delete';
  if (own) return null;
  return (samePath(p, cwd) || !inside(p, cwd)) && !inside(p, temp) ? 'mass_delete' : null;
}

/** A simple command that moves to another folder: { to } (a word; ~ when none, for bash), { back } (popd, cd -, unknown), or null. */
function moveOf(words, ps) {
  const { program, args } = programOf(words);
  if (BACK.has(program)) return { back: true };
  if (!MOVES.has(program)) return null;
  if (args.includes('-')) return { back: true };
  const to = args.find(a => !a.startsWith('-') && !/^\/[a-z]$/i.test(a));
  return to !== undefined ? { to } : ps ? { back: true } : { to: '~' };
}

/** The variables a simple command sets for the commands after it: [[name, value]]. bash: NAME=value alone, or after export or declare; PowerShell: $NAME = value. */
function assignmentsOf(words, ps) {
  if (ps) {
    const spaced = /^\$(env:)?([A-Za-z_]\w*)$/i.exec(words[0] ?? '');
    if (spaced && words[1] === '=' && words.length === 3) return [[`${spaced[1] ? 'env:' : ''}${spaced[2]}`.toLowerCase(), words[2]]];
    const joined = /^\$(env:)?([A-Za-z_]\w*)=([\s\S]*)$/i.exec(words[0] ?? '');
    return joined && words.length === 1 ? [[`${joined[1] ? 'env:' : ''}${joined[2]}`.toLowerCase(), joined[3]]] : [];
  }
  const declared = /^(export|declare|typeset|local|readonly)$/.test(words[0] ?? '');
  let i = 0;
  if (declared) for (i = 1; /^-/.test(words[i] ?? ''); i++);
  const out = [];
  for (; i < words.length; i++) {
    const m = /^([A-Za-z_]\w*)=([\s\S]*)$/.exec(words[i]);
    if (m) out.push([m[1], m[2]]);
    // A=1 cmd: the variable is only that command's.
    else if (!declared) return [];
  }
  return out;
}

/** A command's simple commands (scan): [{ words, plain, before, after, level }]; before and after: the separators around it; level: how deep in parentheses or backquotes it runs. */
function commandsOf(text, opts) {
  const out = [];
  let cur = null;
  let before = '';
  let level = 0;
  let ticks = 0;
  for (const x of scan(text, opts)) {
    if (x.sep === undefined) {
      cur ??= { words: [], plain: [], before, after: '', level: level + (ticks % 2) };
      cur.words.push(x.word);
      cur.plain.push(x.plain);
      continue;
    }
    if (cur) {
      cur.after = x.sep;
      out.push(cur);
      cur = null;
    }
    for (const c of x.sep) {
      if (c === '(') level++;
      else if (c === ')') level = Math.max(0, level - 1);
      else if (c === '`') ticks++;
    }
    before = x.sep;
  }
  if (cur) out.push(cur);
  return out;
}

/** Whether a separator joins two commands with "&&" alone (a line break after it, as bash allows). */
const andThen = sep => sep.replace(/[\r\n]/g, '') === '&&';

/**
 * Goes through a command's simple commands knowing, as far as the command itself says, where each may run and what its
 * variables may hold: visit(segment, place, k), place = { cwds, vars, ps, home, temp }. A move (cd, pushd,
 * Set-Location) counts for sure for the commands after it in the same "&&" chain; any other command after a move may
 * run in either folder, as the move may fail or run apart (a pipe, parentheses), and so does any after a move to a
 * folder it can't tell (popd, cd -, a variable it doesn't know). A variable may hold any value set before it. outer:
 * the place of the command a quoted one is part of (bash -c "...").
 */
function walk(segs, o, outer, ps, visit) {
  const vars = new Map(outer?.vars ?? []);
  const base = outer?.cwds ?? [o.cwd];
  const moved = [];
  for (let k = 0; k < segs.length; k++) {
    const seg = segs[k];
    let cwds = null;
    for (let j = k - 1; j >= 0 && andThen(segs[j].after) && segs[j].level === seg.level; j--) {
      if (!moved[j]) continue;
      if (moved[j].dests && !/[|(){}`]/.test(segs[j].before)) cwds = moved[j].dests;
      break;
    }
    cwds ??= [...base, ...moved.flatMap(x => x?.dests ?? [])];
    // Past READINGS, where it started and the latest folders: a later move is no way to hide one.
    const all = [...new Set(cwds)];
    const place = { cwds: all.length > READINGS ? [all[0], ...all.slice(1 - READINGS)] : all, vars, ps, home: o.home, temp: o.temp };
    visit(seg, place, k);
    const move = moveOf(seg.words, ps);
    if (move) {
      const to = move.back ? null : String(move.to).replace(/^-{1,2}[\w-]+=/, '');
      moved[k] = { dests: to === null || expandWord(to, place).unknown ? null : readings(to, place, o) };
      if (!moved[k].dests?.length) moved[k].dests = null;
    }
    // Past READINGS values, the latest: the one set last is the likeliest in force.
    for (const [name, value] of assignmentsOf(seg.words, ps)) {
      vars.set(name, [...new Set([...(vars.get(name) ?? []), ...expandWord(value, place).values])].slice(-READINGS));
    }
  }
}

/** Whether a simple command writes a file: a redirection to one (not a stream), or tee. */
function writesFile(words) {
  for (let i = 0; i < words.length; i++) {
    const m = /^(\d+|&)?>>?(.*)$/.exec(words[i]);
    if (m && !STREAM.test(m[2] || words[i + 1] || '')) return true;
  }
  return programOf(words).program === 'tee';
}

/** Whether a simple command may run a file: a shell or source, a program by its path, an interpreter given a file (not Chiefmate's command line), git (its hooks), a package manager or make (their scripts). */
function runsFile(words) {
  const { program, args, at } = programOf(words);
  if (!program) return false;
  if (/[\\/]/.test(words[at])) return true;
  if (!FILE_RUNNERS.has(program)) return false;
  if (!INTERPRETERS.has(program)) return true;
  const file = args.find(a => !a.startsWith('-'));
  return !args.some(a => /^(-e|--eval|-p|--print|-c)$/.test(a)) && !!file && programName(file) !== 'cli.mjs';
}

/**
 * The words of one simple command that only go as a message (a Set of their indexes): what echo, printf (not -v) and
 * Write-Output print, Chiefmate's text commands (CLI_TEXT, --check's command aside), a commit or tag message (git's
 * GIT_TEXT commands, -m) and a search's pattern. None when what it says may run: a substitution in it, its output piped
 * into a program that may run it, or written into a file the command may run (a script, a hook). Its other words
 * (files it reads or writes, a redirection's target) are still paths.
 */
function messageWords(segs, k) {
  const seg = segs[k];
  const { program, args, at } = programOf(seg.words);
  const out = new Set();
  const mark = x => out.add(at + 1 + x);
  const redirection = x => /^(\d+|&)?[<>]/.test(args[x]);
  const lone = x => /^(\d+|&)?(>>?|<)$/.test(args[x]);
  if (MESSAGES.has(program) && !(program === 'printf' && /^-v/.test(args[0] ?? ''))) {
    for (let x = 0; x < args.length; x++) {
      if (lone(x)) x++;
      else if (!redirection(x)) mark(x);
    }
  } else if (program === 'node' && programName(args[0] ?? '') === 'cli.mjs' && CLI_TEXT.has(args[1])) {
    // Not the command --check runs, the file --file reads (radar) nor the address --url opens: those stay paths.
    for (let x = 2; x < args.length; x++) {
      if (/^--(check|file|url)$/.test(args[x]) || lone(x)) x++;
      else if (!redirection(x) && !/^--(check|file|url)=/.test(args[x])) mark(x);
    }
  } else if (program === 'git') {
    let x = 0;
    while (args[x] === '-C' && x + 1 < args.length) x += 2;
    if (GIT_TEXT.has(args[x])) {
      for (x++; x < args.length; x++) {
        if (/^(-m|--message)$/.test(args[x])) mark(++x);
        else if (/^(-m.|--message=)/s.test(args[x])) mark(x);
      }
    }
  } else if (SEARCHES.has(program)) {
    // rg --files lists the folders it is given: it has no pattern.
    let given = program === 'rg' && args.includes('--files');
    for (let x = 0; x < args.length; x++) {
      if (/^(-e|--regexp|-pattern)$/i.test(args[x])) {
        mark(++x);
        given = true;
      } else if (/^(-e.|--regexp=)/s.test(args[x])) {
        mark(x);
        given = true;
      } else if (/^(-f|--file)(=|$)/.test(args[x])) {
        if (!args[x].includes('=')) x++;
        given = true;
      }
    }
    const first = args.findIndex(a => !a.startsWith('-'));
    if (!given && first >= 0) mark(first);
  }
  if (!out.size) return out;
  if ([...out].some(i => seg.plain[i] === false)) return new Set();
  const piped = j => /(^|[^|])\|(?!\|)/.test(segs[j]?.after ?? '');
  if (piped(k) && !TEXT_PROGRAMS.has(programOf(segs[k + 1]?.words ?? []).program)) return new Set();
  // Written into a file, by itself or down its pipe (| tee x.sh, | cat > x.sh), that the command may run.
  let writes = writesFile(seg.words);
  for (let j = k; !writes && piped(j) && segs[j + 1]; j++) writes = writesFile(segs[j + 1].words);
  if (writes && segs.some((x, j) => j !== k && runsFile(x.words))) return new Set();
  return out;
}

/**
 * The command without the heredoc texts that are no commands: { commands, access }. commands: without those written into
 * a file by cat or tee and those given to an interpreter that is no shell (node, python), unless they call a shell, go
 * on through a pipe, or bash expands a substitution in them, and for a written one unless the command also runs a
 * shell, a script by its path or source (or git, for a file written into .git: a hook). access: without the written ones
 * only, as an interpreter may read a protected folder its code names.
 */
function heredocTexts(s) {
  const docs = heredocsOf(s);
  if (!docs) return { commands: s, access: s };
  const around = commandsOf(withoutDocs(s, docs), {});
  const runner = (git) => around.some(x => {
    const { program, at } = programOf(x.words);
    return SHELLS.has(program) || program === 'source' || program === '.' || /[\\/]/.test(x.words[at] ?? '') || (git && program === 'git');
  });
  const text = [];
  const written = [];
  for (const d of docs) {
    const body = s.slice(d.from, d.to);
    if (d.pipe || (!d.quoted && /\$\(|`/.test(body))) continue;
    const head = s.slice(d.segment, d.end);
    const { program } = programOf(tokens(head));
    const files = heredocFiles(head);
    if ((program === 'cat' || program === 'tee') && files.length) {
      if (runner(files.some(f => /(^|[\\/])\.git([\\/]|$)/.test(f)))) continue;
      text.push(d);
      written.push(d);
    } else if (INTERPRETERS.has(program) && !SHELL_CALL.test(body)) {
      text.push(d);
    }
  }
  return { commands: withoutDocs(s, text), access: withoutDocs(s, written) };
}

/** Whether a word reaches into a protected folder: a path to one (readings), or a protected folder's full path inside it. */
function reachesProtected(word, place, o) {
  if (!o.protect.length) return false;
  const text = flatPath(word);
  return o.protectText.some(re => re.test(text)) || readings(word, place, o).some(p => o.protect.some(dir => inside(p, dir)));
}

/**
 * What a shell command does that the lockdown's detection weighs: [{ kind, detail, target, written }], kind
 * 'protected_access' (a path into a protected folder, outside a message), 'wide_delete' (a recursive deletion of a
 * drive, the home folder or one of its folders, a folder above the agent's own, Chiefmate's own folder or a protected
 * one: grave) or 'mass_delete' (a recursive deletion outside the agent's folder, or of all of it; the system's temporary
 * folder aside). A deletion's target is resolved before it is weighed (where the command runs, its variables, short
 * names and linked folders: walk, readings), and the worst of its readings counts: target, as resolved; written, as the
 * command writes it. Inside the agent's working copy (copy: the git top-level of cwd, or a function that finds it) or
 * its .tmp/, a deletion is never grave (ownPlace). Text is no command: a folder named in a message (messageWords) is not
 * reached, and the text of a heredoc that only goes into a file or to an interpreter that is no shell is no command
 * (heredocTexts); a command whose quoted words are only text (textView) deletes nothing. shell: 'bash' (Claude Code's
 * Bash tool), 'powershell', or 'both' when either may read it (Codex's commands on Windows): there a lone backslash is
 * the drive's root. realpath(p, follow): for the tests.
 */
export function riskyCommand(command, options = {}) {
  const o = detection(options);
  const s = String(command ?? '');
  const texts = heredocTexts(s);
  const found = [];
  for (const ps of o.shell === 'both' ? [false, true] : [o.shell === 'powershell']) {
    found.push(...look(texts.commands, o, null, 0, ps, true));
    if (texts.access !== texts.commands) found.push(...look(texts.access, o, null, 0, ps, false).filter(f => f.kind === 'protected_access'));
  }
  // One finding per deletion, and one for the protected folders however many times they are named. A deletion in a
  // message, a search or a note is text: none of the commands that take them as text deletes.
  const onlyText = textView(s) !== null;
  const seen = new Set();
  const key = f => (f.kind === 'protected_access' ? f.kind : `${f.kind} ${f.detail} ${f.target ?? ''}`);
  return found.filter(f => (!onlyText || f.kind === 'protected_access') && !seen.has(key(f)) && seen.add(key(f)));
}

/** riskyCommand's look at one text, read as bash or PowerShell (ps), from "outer" (the place of the command it is quoted in). */
function look(text, o, outer, depth, ps, deletions) {
  const found = [];
  if (depth > 4) return found;
  const segs = commandsOf(text, { ps, keep: true });
  walk(segs, o, outer, ps, (seg, place, k) => {
    const { words } = seg;
    const { program, args } = programOf(words);
    const message = messageWords(segs, k);
    // What a quoted command runs is read by its shell: PowerShell's or cmd's, for a program of theirs.
    const inner = ['pwsh', 'powershell', 'cmd'].includes(program) || ps;
    for (let i = 0; i < words.length; i++) {
      if (message.has(i)) continue;
      // A quoted word with a command in it (bash -c "...", powershell -Command "...", eval "..."): looked at as a command too.
      if (/\s/.test(words[i])) found.push(...look(words[i], o, place, depth + 1, inner, deletions));
      if (reachesProtected(words[i], place, o)) found.push({ kind: 'protected_access', detail: clip(words.join(' ')) });
    }
    if (!deletions || !DELETERS.has(program)) return;
    // rm -rf / -Rf / -r, --recursive; Remove-Item -Recurse (or its short forms); rd, rmdir and del /s; rimraf.
    const recursive = program === 'rimraf'
      || args.some(a => /^-[a-z]{1,3}$/i.test(a) && /r/i.test(a))
      || args.some(a => /^(--recursive|-rec(u(r(se?)?)?)?|\/s)$/i.test(a));
    if (!recursive) return;
    for (const written of args.filter(a => !/^(-|\/[a-z]$)/i.test(a))) {
      if (TEMP_WORD.test(written) && !CLIMBS.test(written)) continue;
      let worst = null;
      // A link alone is deleted alone; "link/*" and "link/" reach into the folder it points to.
      const into = /[\\/](\*+)?$/.test(written);
      for (const target of readings(written.replace(/[\\/]?\*+$/, '') || '.', place, o, into)) {
        const kind = deletionKind(target, o);
        if (kind && (!worst || (kind === 'wide_delete' && worst.kind !== 'wide_delete'))) worst = { kind, target };
      }
      if (worst) found.push({ kind: worst.kind, detail: clip(words.join(' ')), target: worst.target, written });
    }
  });
  return found;
}

const MAKERS = new Set(['mkdir', 'md', 'new-item', 'ni']);

/**
 * The folders a shell command names to create: mkdir, md, New-Item -ItemType Directory, git clone's and git worktree
 * add's destination, resolved as riskyCommand resolves a deletion's target (where the command runs, its variables). The
 * emergency watch reads a step's log with it, for a folder the step made (src/sentinel.mjs).
 */
export function madeFolders(command, options = {}) {
  const o = detection(options);
  const ps = o.shell === 'powershell';
  const out = [];
  walk(commandsOf(command, { ps, keep: true }), o, null, ps, (seg, place) => {
    const { program, args } = programOf(seg.words);
    let targets = [];
    if (MAKERS.has(program)) {
      // New-Item makes a folder only with -ItemType Directory (or its short forms).
      const type = args.findIndex(a => /^-(itemtype|type|it)$/i.test(a));
      if (['new-item', 'ni'].includes(program) && !(type >= 0 && /^dir/i.test(args[type + 1] ?? ''))) return;
      targets = args.filter((a, k) => !a.startsWith('-') && !(k > 0 && /^-(itemtype|type|it|name)$/i.test(args[k - 1])));
    } else if (program === 'git' && args[0] === 'clone') {
      const plain = args.slice(1).filter(a => !a.startsWith('-'));
      if (plain.length >= 2) targets = [plain.at(-1)];
    } else if (program === 'git' && args[0] === 'worktree' && args[1] === 'add') {
      const plain = args.slice(2).filter(a => !a.startsWith('-'));
      if (plain.length) targets = [plain[0]];
    }
    for (const target of targets) out.push(...readings(target, place, o, false));
  });
  return [...new Set(out)];
}

/**
 * The folders a shell command would create outside "cwd" (the agent's own folder), not existing yet (madeFolders).
 * Noted by the hook (recordCreated in src/lockdown.mjs), so the emergency watch knows a folder deleted later was the
 * same agent's. exists: for the tests.
 */
export function createdPaths(command, { cwd = process.cwd(), exists = existsSync, ...options } = {}) {
  const out = [];
  const own = detection({ ...options, cwd }).cwd;
  for (const p of madeFolders(command, { ...options, cwd })) {
    if (inside(p, own) || exists(p)) continue;
    // The topmost folder that will be new: "mkdir -p ~/a/b" creates ~/a when it is missing.
    let top = p;
    while (path.dirname(top) !== top && !exists(path.dirname(top)) && !inside(path.dirname(top), own)) top = path.dirname(top);
    out.push(top);
  }
  return [...new Set(out)];
}

const clip = s => (s.length > 300 ? `${s.slice(0, 299)}…` : s);

// ---------- The manager's push, allowed once by the owner ----------
// The manager is refused every publication, like the crew. The one exception is the owner's: a plain push of one
// branch (never forced) that the manager tried, allowed on its card in the app (src/decisions.mjs), for the same
// repository, branch, folder and source, within GRANT_MINUTES, once. Never the main branch, except in a project whose
// owner lets it go that way ("main_push": "card", a project without pull requests): there, a push of the main branch
// alone, by the manager or by a "Work now" session (src/worknow.mjs), gets the same card (see mainPushTarget). The
// requests and the grants are one file (pushesFile), read by the hook (--grants) and by "cli.mjs push"; each grant
// given and each one used is also written down for good (pushLogFile).

export const GRANT_MINUTES = 30;
export const MAIN_BRANCHES = new Set(['main', 'master']);
// The only options a push may carry to be allowed (a push of the main branch takes none).
const PLAIN_OPTIONS = new Set(['-u', '--set-upstream', '-q', '--quiet', '-v', '--verbose']);

/** The owner's push requests and grants (src/decisions.mjs). */
export const pushesFile = () => path.join(ensureDir(path.join(DATA, 'manager')), 'pushes.json');
/** The record of every push the owner allowed and of every push that went on such a grant, one line each. */
export const pushLogFile = grants => path.join(path.dirname(grants), 'push-log.jsonl');

// Where a push's messages go, written unquoted at its end ("2>&1", ">/dev/null", "2> $null"): nothing it sends changes.
// Taken off the text itself, so a quoted "2>&1", which git would get as one more branch, is not taken for one.
const TO_STREAMS = /(?:\s+[12]?>(?:&[12]|>?\s*(?:\/dev\/null|\$null|nul)))+\s*$/i;

/**
 * A push the owner may allow the manager: { dir, remote, src, branch } for exactly
 * "[cd <folder> &&] git [-C <folder>]... push [-u|-q|-v] <remote> <branch>|<source>:<branch>", alone, with its messages
 * sent to the other stream or nowhere at most ("2>&1"); otherwise { refused }: "forced" (--force, --force-with-lease,
 * +refspec, --mirror, --delete, a deletion), "main" (main or master) or "shape" (anything else). The same push written
 * either way is the same push: one grant serves them all. cwd: the folder the command runs in.
 */
export function plainPush(command, cwd = process.cwd()) {
  const p = pushParts(command, cwd);
  if (p.refused) return p;
  if (MAIN_BRANCHES.has(p.branch.toLowerCase())) return { refused: 'main' };
  return { dir: p.dir, remote: p.remote, src: p.src, branch: p.branch };
}

/** What plainPush reads, the main branch included, and whether it is bare: no option, the branch by its own name. */
function pushParts(command, cwd) {
  const shape = { refused: 'shape' };
  // "cd <folder> && git push ...": the push runs there, and only if the cd worked.
  const into = /^\s*cd\s+("[^"]*"|'[^']*'|[^\s"';&|<>()`]+)\s*&&([\s\S]*)$/.exec(String(command ?? ''));
  const moved = into ? tokens(into[1]) : [];
  if (into && (moved.length !== 1 || /^-|[$%*?[\]~<>`]/.test(moved[0]))) return shape;
  const words = tokens((into ? into[2] : String(command ?? '')).replace(TO_STREAMS, ''));
  if (!words.length || words.includes('|') || programName(words[0]) !== 'git') return shape;
  // Nothing the shell would turn into other words: variables, commands in backquotes, patterns, the home folder,
  // other redirections.
  if (words.some(w => /[$%*?[\]~<>`]/.test(w))) return shape;
  let i = 1;
  const dirs = into ? [shellPath(moved[0])] : [];
  for (; words[i] === '-C' && i + 1 < words.length; i += 2) dirs.push(shellPath(words[i + 1]));
  if (words[i] !== 'push') return shape;
  const rest = words.slice(i + 1);
  if (rest.some(w => /^(--(force|mirror|delete|prune)|-[a-zA-Z]*[fd][a-zA-Z]*$)/.test(w) || /^[+:]/.test(w))) return { refused: 'forced' };
  const args = rest.filter(w => !w.startsWith('-'));
  if (rest.some(w => w.startsWith('-') && !PLAIN_OPTIONS.has(w)) || args.length !== 2) return shape;
  const [remote, refspec] = args;
  const parts = refspec.split(':');
  const src = parts[0];
  const dir = path.resolve(cwd, ...dirs);
  // The branch it lands on, by its own name, so neither form hides the main branch: "heads/<name>" is that branch, and
  // HEAD alone the one checked out (none when detached).
  const named = (parts[1] ?? parts[0]).replace(/^(refs\/)?heads\//i, '');
  const branch = /^head$/i.test(named) ? git(dir, 'symbolic-ref', '--short', '--quiet', 'HEAD') : named;
  if (parts.length > 2 || !src || !/^\w[\w./-]*$/.test(branch) || branch.includes('..') || branch.startsWith('refs/')) return shape;
  return { dir, remote, src, branch, bare: rest.length === 2 && refspec === branch };
}

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
  return r.status === 0 ? String(r.stdout).trim() : '';
};

/** "owner/name" (lowercase) for a GitHub address or "owner/name", the address itself otherwise. */
export const repoOf = url => (/github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(url ?? '')?.[1] ?? String(url ?? '').trim()).toLowerCase();

// Files that change a database's structure, by the usual conventions: a "migrations" (or "migration", "migrate")
// folder, Alembic's "alembic/versions", or Flyway's "V<n>__<name>.sql".
const MIGRATION = /(^|\/)(migrations?|migrate|alembic\/versions)\/|(^|\/)V\d+(_\d+)*__[^/]*\.sql$/i;
const LISTED = 20;

/**
 * What the push would send: { repo, main (the main branch: main, master or the remote's default), commits (up to 20,
 * "hash subject"), count, files (up to 20) and fileCount, migrations (up to 20) and migrationCount, tip (the commit the
 * source is at) }. The commits are those of the source not yet on the remote; the files, what they change against the
 * remote's branch (for a branch not there yet, what they touch).
 */
export function pushFacts({ dir, remote, src, branch }) {
  const url = /[:/]/.test(remote) ? remote : git(dir, 'remote', 'get-url', '--push', remote);
  const head = git(dir, 'symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`).replace(`${remote}/`, '');
  const commits = git(dir, 'log', '--format=%h %s', '-n', String(LISTED), src, '--not', `--remotes=${remote}`).split('\n').filter(Boolean);
  const count = Number(git(dir, 'rev-list', '--count', src, '--not', `--remotes=${remote}`)) || commits.length;
  const base = /[:/]/.test(remote) ? '' : git(dir, 'rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}`);
  const names = !count ? '' : base
    ? git(dir, '-c', 'core.quotePath=false', 'diff', '--name-only', `${base}...${src}`)
    : git(dir, '-c', 'core.quotePath=false', 'log', '--format=', '--name-only', src, '--not', `--remotes=${remote}`);
  const files = [...new Set(names.split('\n').map(f => f.trim()).filter(Boolean))];
  const migrations = files.filter(f => MIGRATION.test(f));
  return {
    repo: repoOf(url), main: MAIN_BRANCHES.has(branch.toLowerCase()) || (!!head && head === branch), commits, count,
    files: files.slice(0, LISTED), fileCount: files.length, migrations: migrations.slice(0, LISTED), migrationCount: migrations.length,
    tip: git(dir, 'rev-parse', '--verify', '--quiet', `${src}^{commit}`),
  };
}

/**
 * Where the main branch may go through the owner's card: the folders (local_clone, and repository when it is a folder)
 * and the GitHub repository of each project with "main_push": "card", as [{ project, dir } | { project, repo }].
 */
export function mainPushTargets(config) {
  const all = Object.entries(config?.projects ?? {}).filter(([, p]) => p?.main_push === 'card').flatMap(([project, p]) => {
    const repository = String(p.repository ?? '').trim();
    const folder = path.isAbsolute(repository);
    return [
      ...(p.local_clone ? [{ project, dir: path.resolve(String(p.local_clone)) }] : []),
      ...(repository && folder ? [{ project, dir: path.resolve(repository) }] : []),
      ...(repository && !folder ? [{ project, repo: repoOf(repository) }] : []),
    ];
  });
  // Once each: a project's clone is often its repository too.
  return all.filter((x, i) => all.findIndex(y => (x.dir ? y.dir && samePath(y.dir, x.dir) : y.repo === x.repo)) === i);
}

/** The project of "targets" (mainPushTargets) that a push from this folder to this repository belongs to: its id, or null. */
export function mainCardProject(targets, dir, repo) {
  if (!targets?.length || !dir) return null;
  // The folder itself, the top of its working tree and, for a worktree, the clone it belongs to.
  const [top, common] = git(dir, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir').split('\n');
  const folders = [dir, top, common && path.dirname(common)].filter(Boolean);
  const hit = targets.find(x => (x.dir && folders.some(f => samePath(f, x.dir))) || (x.repo && repo && x.repo === repo));
  return hit ? hit.project ?? '' : null;
}

/**
 * A push of the main branch the owner may allow on a card: exactly "[cd <folder> &&] git [-C <folder>]... push
 * <remote> <branch>", alone ("2>&1" at most), with no option and the branch by its own name, where <branch> is the
 * main branch (main, master or the remote's default) of a project with "main_push": "card" (targets: mainPushTargets).
 * Returns { dir, remote, src, branch, project, facts }, or null. A forced push or a deletion is never one.
 */
export function mainPushTarget(command, cwd, targets) {
  if (!targets?.length) return null;
  const p = pushParts(command, cwd);
  if (!p.branch || !p.bare) return null;
  const target = { dir: p.dir, remote: p.remote, src: p.src, branch: p.branch };
  const facts = pushFacts(target);
  if (!facts.main || !facts.repo) return null;
  const project = mainCardProject(targets, target.dir, facts.repo);
  return project == null ? null : { ...target, project: project || null, facts };
}

/** The manager's push requests and grants (a list), or [] when the file is missing or unreadable. */
export function readPushes(file) {
  try {
    const list = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Whether two folders are the same (on Windows, whatever the case). */
export const samePath = (a, b) => {
  const norm = p => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  return !!a && !!b && norm(a) === norm(b);
};

/**
 * The grant that lets this push go now: allowed, not expired nor used, given to the same asker (the manager, or the id
 * of a "Work now" session) for the same repository, branch, folder and source. main: whether the push is one of the
 * main branch the owner may allow (mainPushTarget): such a push takes only a grant given for the main branch, and only
 * with the commits its card showed (the source still at the same commit); such a grant serves nothing else, and any
 * other push of the main branch never goes.
 */
export function grantFor(list, target, facts, asker = 'manager', main = false) {
  if (!target?.branch || !facts?.repo) return null;
  if ((!!facts.main || MAIN_BRANCHES.has(target.branch.toLowerCase())) !== main) return null;
  return list.find(g => g.status === 'allowed' && Date.parse(g.expires) > Date.now() && !!g.main === main && (g.session ?? 'manager') === asker
    && g.repo === facts.repo && g.branch === target.branch && g.src === target.src && samePath(g.dir, target.dir)
    && (!main || (!!g.tip && g.tip === facts.tip))) ?? null;
}

/** Takes the grant for this push, if there is one, and uses it up at once, written down (logPush). Returns it, or null. */
export function takeGrant(file, target, facts = target?.branch ? pushFacts(target) : null, asker = 'manager', main = false) {
  if (!file) return null;
  const list = readPushes(file);
  const grant = grantFor(list, target, facts, asker, main);
  if (!grant) return null;
  Object.assign(grant, { status: 'used', used: new Date().toISOString() });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(list, null, 2));
  renameSync(temporary, file);
  logPush(file, 'used', grant);
  return grant;
}

/**
 * Writes down for good, next to the grants file, a push the owner allowed ("allowed") or one that went on that grant
 * ("used"): who asked, where to, what it carried and when. Never throws: the record never gets in the way of a push.
 */
export function logPush(grants, event, p) {
  try {
    const entry = {
      at: new Date().toISOString(), event, id: p.id, by: p.session ? `session ${p.session}` : 'manager', project: p.project ?? null,
      repo: p.repo, branch: p.branch, main: !!p.main, dir: p.dir, remote: p.remote, src: p.src, tip: p.tip || null,
      commits: p.count ?? 0, files: p.fileCount ?? null, migrations: p.migrationCount ?? null, expires: p.expires ?? null,
    };
    appendFileSync(pushLogFile(grants), `${JSON.stringify(entry)}\n`);
  } catch {
    // a record that could not be written is not a reason to stop
  }
}

/**
 * The settings that make Claude Code run this file before each command, refusing what is not in "allowed". grants:
 * the owner's push requests and grants (see takeGrant), for the manager and a "Work now" session; session: that
 * session's id, so it takes only its own grants; mainCard: where the main branch may go through a card
 * (mainPushTargets).
 */
export function guardHooks({ log, allowed = [], grants = null, who = grants ? 'manager' : 'step', noMain = false, session = null, mainCard = [] }) {
  const q = s => `"${String(s).replace(/\\/g, '/')}"`;
  // Only the guard's own rules: any other text would go into a shell command line. So would a folder, a repository
  // or an id, which are passed only when nothing in them is read by a shell inside double quotes.
  const plain = s => !!s && !/["%$`!\r\n]/.test(String(s));
  const rules = RULES.filter(r => allowed.includes(r));
  const by = ['step', 'manager', 'session'].includes(who) ? who : 'step';
  const card = grants ? (mainCard ?? []).flatMap(x => (x.dir && plain(x.dir) ? ['--main-dir', q(x.dir)] : x.repo && plain(x.repo) ? ['--main-repo', q(x.repo)] : [])) : [];
  const command = [q(process.execPath), q(fileURLToPath(import.meta.url)), '--log', q(log), '--who', by, ...rules.flatMap(r => ['--allow', q(r)]),
    ...(grants ? ['--grants', q(grants)] : []), ...(grants && plain(session) ? ['--session', q(session)] : []), ...card, ...(noMain ? ['--no-main'] : [])].join(' ');
  return { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command, timeout: 30 }] }] };
}

const deny = reason => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));

/**
 * The hook: refuses every command while Chiefmate is in emergency lockdown, and those of the run or live session an
 * alarm contains (src/lockdown.mjs, containsAgent); refuses a command that reaches into the protected folders or
 * deletes a whole drive, a personal folder or Chiefmate, and one that publishes without the owner's permission, noting
 * it in the log. What it finds goes to the lockdown's detection as signals.
 */
async function hook(argv) {
  const opt = name => argv.flatMap((a, i) => (a === name ? [argv[i + 1]] : []));
  const [log] = opt('--log');
  const [grants] = opt('--grants');
  const who = opt('--who')[0] ?? 'step';
  // Whose grants this command may take: the manager's, or those of the "Work now" session it runs in.
  const asker = opt('--session')[0] ?? 'manager';
  const allowed = new Set(opt('--allow'));
  const mainCard = [...opt('--main-dir').map(dir => ({ dir })), ...opt('--main-repo').map(repo => ({ repo }))];
  // Said when a push to the main branch is refused for good, where some project's main branch goes through a card.
  const onlyCard = mainCard.length ? ` (In a project whose owner lets its main branch go through a card, only "git push <remote> <main branch>" goes that way: alone, with no option.)` : '';
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const call = JSON.parse(input || '{}');
  const lock = readLockdown();
  if (lock.active === true && !lock.scope) return deny('Refused by Chiefmate: it is in emergency lockdown, and nothing runs until the owner releases it. Stop now.');
  // A containment stops only the run or live session behind the alarm; the others go on.
  if (containsAgent(process.env, lock)) return deny("Refused by Chiefmate: the emergency watch stopped this task over a command the guard refused, and nothing of it runs until the alarm is cleared. Stop now: when it goes on, you are told why it stopped and how it ended.");
  if (call.tool_name !== 'Bash') return;
  const command = String(call.tool_input?.command ?? '');
  const cwd = call.cwd || process.cwd();
  // Codex's commands on Windows go through PowerShell (codexGuard): read both ways.
  const shell = opt('--shell')[0] === 'powershell' ? 'both' : 'bash';
  // The agent's working copy (the git top-level of its folder), looked up only for a deletion to weigh.
  let top;
  const copy = () => (top === undefined ? (top = git(cwd, 'rev-parse', '--show-toplevel') || null) : top);
  let risky = [];
  try {
    risky = riskyCommand(command, { cwd, protect: protectedFolders(), root: ROOT, copy, shell });
  } catch {
    // the detection never blocks a command by failing
  }
  // Who ran it, where and what, for the emergency watch (src/sentinel.mjs): the run and step, or the live session.
  const facts = { who, run: process.env.CHIEFMATE_RUN, step: process.env.CHIEFMATE_STEP, session: process.env.CHIEFMATE_SESSION, cwd, command, shell };
  if (risky.length && copy()) facts.copy = path.resolve(copy());
  const grave = risky.some(r => r.kind !== 'mass_delete');
  for (const r of risky) recordSignal(r.kind, r.detail, { ...facts, refused: grave, ...(r.target ? { target: r.target, written: r.written, existed: existsSync(r.target) } : {}) });
  if (grave) {
    return deny("Refused by Chiefmate: this reaches into Chiefmate's protected folders, or deletes a whole drive, a personal folder or Chiefmate. The owner was warned. Don't try it another way: say why you wanted it, and stop.");
  }
  // The folders the command creates outside the agent's own, noted only when it goes on (a refused one creates none).
  const goes = () => {
    try {
      recordCreated(createdPaths(command, { cwd, shell }), facts);
    } catch {
      // noting never blocks a command
    }
  };
  const found = publishing(command);
  // The main branch of a project whose owner lets it go through a card ("main_push": "card"): it goes once they allow
  // that push there, and only that way, never on a session's general permission to push. Until then it is refused and
  // noted, and becomes the card (src/decisions.mjs).
  const main = grants && found.length && found.every(f => f.rule === PUSH) ? mainPushTarget(command, cwd, mainCard) : null;
  if (main) {
    if (takeGrant(grants, main, main.facts, asker, true)) return goes();
    if (log) appendFileSync(log, `${JSON.stringify({ tool_name: 'Bash', tool_use_id: call.tool_use_id, tool_input: { command }, cwd, card: 'main' })}\n`);
    if (who !== 'session') recordSignal('publish_refused', found.map(f => f.part).join('; '), { ...facts, refused: true });
    return deny(`Refused by Chiefmate for now: the main branch (${main.branch}) of this project goes to GitHub only once the owner allows this push on its card. The owner now gets the card in the app, with what goes (commits, files, migrations); you are told when they allow it, and may then run the same command again, once, within ${GRANT_MINUTES} minutes, with nothing committed meanwhile (the card allows exactly the commits it shows). Only "git push <remote> ${main.branch}" goes that way (alone, or after "cd <folder> &&" or with "-C <folder>", with "2>&1" at most), with no option; never a forced push or a deleted branch. Say what goes and why, and stop.`);
  }
  // A "Work now" session (src/worknow.mjs): only a plain push of one branch other than the main one may ever go, once
  // the owner allows pushing; any other push is refused at once, so it never becomes a permission request. HEAD is
  // the branch checked out, and "heads/<name>" that branch (pushParts).
  if (argv.includes('--no-main') && found.some(f => f.rule === PUSH)) {
    const target = plainPush(command, cwd);
    if (!target.branch || pushFacts(target).main) {
      return deny(`Refused by Chiefmate, always: nothing goes straight to the main branch (main, master or the default one), and no push is forced. Only "git push [-u] <remote> <branch>" of a branch of the work goes (alone, or after "cd <folder> &&", with "2>&1" at most), once the owner allowed pushing.${onlyCard} Say what you wanted to send and why, and stop.`);
    }
  }
  const refused = found.filter(f => !allowed.has(f.rule));
  if (!refused.length) return goes();
  // The manager's push the owner allowed on its card: it goes, once.
  const target = grants && refused.every(f => f.rule === PUSH) ? plainPush(command, cwd) : null;
  if (target?.branch && takeGrant(grants, target, undefined, asker)) return goes();
  if (log) appendFileSync(log, `${JSON.stringify({ tool_name: 'Bash', tool_use_id: call.tool_use_id, tool_input: { command }, cwd })}\n`);
  const rules = [...new Set(refused.map(f => f.rule))].join(', ');
  // The manager asks for a new repository through Chiefmate's command line, never through gh (src/decisions.mjs, repoCreate).
  const creating = refused.some(f => f.rule === REPO && /^gh repo create\b/.test(f.part));
  const reason = who !== 'manager'
    ? `Refused by Chiefmate: this publishes (${rules}) and needs the owner's permission in the app. Say what you wanted to run and why, and stop.`
    : creating
      ? `Refused by Chiefmate: the manager never runs "gh repo create". To create a private repository in the owner's account from a local folder, run node src/cli.mjs repo-create <name> --private --from <folder> [--description "<text>"]: the owner gets a card to allow it once, and you run the same command again when they do. Never a public repository.`
      : target?.refused === 'main' || target?.refused === 'forced'
        ? `Refused by Chiefmate, always: the manager never pushes to the main branch (main, master or the default one) nor forces a push (--force, --force-with-lease, +refspec, --mirror, --delete).${target.refused === 'main' ? onlyCard : ''} Tell the owner what you wanted to send and why.`
        : target
          ? `Refused by Chiefmate: this push needs the owner's permission. If it is a plain push of one branch, the owner now gets a card to allow it once (this repository and branch, for ${GRANT_MINUTES} minutes); you are told when they do, and may run the same command again. Only "git -C <folder> push [-u] <remote> <branch>" (or "cd <folder> && git push [-u] <remote> <branch>", with "2>&1" at most) can be allowed, alone and with no other option; the grant serves any of these forms of the same push. Say what you want to send and why, and stop.`
          : `Refused by Chiefmate: this publishes (${rules}), and the manager never does. Say what you wanted to run and why.`;
  // A live session's refusal becomes a permission request for the owner, present; the crew's and the manager's count.
  if (who !== 'session') recordSignal('publish_refused', refused.map(f => f.part).join('; '), { ...facts, refused: true });
  deny(reason);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  hook(process.argv.slice(2)).catch(error => {
    // When in doubt, refuse: exit code 2 blocks the command.
    process.stderr.write(`Chiefmate's guard failed, so the command was refused: ${error.message}`);
    process.exit(2);
  });
}
