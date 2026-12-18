#!/usr/bin/node
// Git's sign-in for GitHub in a live session on Codex (codexGitEnvironment in src/sessions.mjs), run by git itself as
// its GIT_ASKPASS, the question as its only argument. The file for this turn is either a plain token or the same
// JSON file that gh uses on the dedicated account. Return the sign-in for GitHub only.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const question = String(process.argv[2] ?? '');
if (!/^(Username|Password) for 'https:\/\/([^@/']*@)?github\.com'/i.test(question)) process.exit(1);
if (/^Username/i.test(question)) {
  process.stdout.write('x-access-token\n');
  process.exit(0);
}
try {
  const file = String(process.env.CHIEFMATE_GIT_SIGNIN ?? '');
  const raw = readFileSync(file, 'utf8').trim();
  const token = path.basename(file) === 'hosts.yml' ? JSON.parse(raw)['github.com']?.oauth_token : raw;
  if (typeof token !== 'string' || !token || /[\r\n]/.test(token)) process.exit(1);
  process.stdout.write(`${token}\n`);
} catch {
  process.exit(1);
}
