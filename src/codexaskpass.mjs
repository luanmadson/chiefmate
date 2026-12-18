#!/usr/bin/node
// Git's sign-in for GitHub in a live session on Codex (codexGitEnvironment in src/sessions.mjs), run by git itself as
// its GIT_ASKPASS, the question as its only argument. Git for Windows starts it with "node" (the first line above), not
// through its own shell (sh.exe), which Codex's sandbox on Windows can't start; nor can a program started there start
// another (gh), so Chiefmate takes gh's sign-in before the turn, outside the sandbox, and leaves it in a file named by
// CHIEFMATE_GIT_SIGNIN: a token's user name and the token, for GitHub only.
import { readFileSync } from 'node:fs';

const question = String(process.argv[2] ?? '');
if (!/^(Username|Password) for 'https:\/\/([^@/']*@)?github\.com'/i.test(question)) process.exit(1);
if (/^Username/i.test(question)) {
  process.stdout.write('x-access-token\n');
  process.exit(0);
}
try {
  const token = readFileSync(String(process.env.CHIEFMATE_GIT_SIGNIN ?? ''), 'utf8').trim();
  if (!token) process.exit(1);
  process.stdout.write(`${token}\n`);
} catch {
  process.exit(1);
}
