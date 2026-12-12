// Tests of what a step and a consultation may read (src/access.mjs): the other projects' own clones kept out of reach
// around the caller's folder (a project of Chiefmate has Chiefmate's own clone, which holds every working copy and
// library: denied whole, it took the caller's own folder with it), and the files of other projects a task cites, given
// as text from their main branch, never opened. Real git, in a temporary folder of its own.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-access-data-'));
process.env.CHIEFMATE_TEST = '1';
const { attachedLines, ATTACH_CHARS, citedProjectFiles, cloneRules, rulePath } = await import('../src/access.mjs');

const root = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-access-'));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const write = (file, text = 'x') => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

/** Whether a rule of the list denies reading a path (a folder's "/**" or the file itself). */
const blocks = (rules, p) => {
  const target = rulePath(p).toLowerCase();
  return rules.some(r => {
    const m = /^Read\((.+)\)$/.exec(r);
    if (!m) return false;
    const rule = m[1].toLowerCase();
    return rule.endsWith('/**') ? target === rule.slice(0, -3) || target.startsWith(rule.slice(0, -2)) : target === rule;
  });
};

test("another project's clone that holds the caller's folder is denied around it, not whole", () => {
  // Chiefmate's own clone (a project of Chiefmate) with its code, its records and the crew's copies inside.
  const chiefmate = path.join(root, 'chiefmate');
  for (const f of ['src/server.mjs', 'config/chiefmate.json', 'data/runs/r.json', 'workspaces/acme/index.html', 'workspaces/other/index.html',
    'workspaces/.library/lib/docs/acme/guide.md', 'workspaces/.library/lib/private/note.md']) write(path.join(chiefmate, f));
  const shop = path.join(root, 'shop-clone');
  write(path.join(shop, 'README.md'));
  const config = { projects: { acme: {}, chiefmate: {}, shop: {} } };
  const cloneOf = p => (p === config.projects.chiefmate ? chiefmate : p === config.projects.shop ? shop : null);
  const copy = path.join(chiefmate, 'workspaces', 'acme');
  const docs = path.join(chiefmate, 'workspaces', '.library', 'lib', 'docs', 'acme');
  const rules = cloneRules(config, 'acme', [copy, docs], cloneOf);
  // what the caller reads stays open
  for (const p of [copy, path.join(copy, 'index.html'), docs, path.join(docs, 'guide.md')]) assert.ok(!blocks(rules, p), p);
  // the rest of that clone, and the other clone, stay closed
  for (const p of ['src/server.mjs', 'config/chiefmate.json', 'data/runs/r.json', 'workspaces/other/index.html', 'workspaces/.library/lib/private/note.md']) {
    assert.ok(blocks(rules, path.join(chiefmate, p)), p);
  }
  assert.ok(blocks(rules, path.join(shop, 'README.md')), "a clone that holds nothing of the caller's is denied whole");
  assert.ok(rules.includes(`Read(${rulePath(shop)}/**)`) && rules.includes(`Edit(${rulePath(shop)}/**)`));
  // the caller's own project is never among them, nor a clone that is the caller's folder itself
  assert.deepEqual(cloneRules({ projects: { acme: {}, chiefmate: {} } }, 'chiefmate', [chiefmate], cloneOf), []);
  assert.deepEqual(cloneRules(config, 'acme', [shop], p => (p === config.projects.shop ? shop : null)), []);
});

test("the files of other projects a task cites: their text from the main branch, never a sensitive project's nor a secret", () => {
  const workspaces = path.join(root, 'ws');
  // Letra's copy: a page on main, then work going on that is not on main.
  const letra = path.join(workspaces, 'letra');
  mkdirSync(letra, { recursive: true });
  git(letra, 'init', '-q', '-b', 'main');
  write(path.join(letra, 'src', 'privacy.md'), 'Privacy, as published.\n');
  write(path.join(letra, '.env'), 'KEY=1\n');
  write(path.join(letra, 'docs', 'long.md'), 'y'.repeat(ATTACH_CHARS + 50));
  git(letra, 'add', '-A');
  git(letra, 'commit', '-qm', 'first');
  write(path.join(letra, 'src', 'privacy.md'), 'Privacy, half rewritten.\n');
  const vault = path.join(workspaces, 'vault');
  mkdirSync(vault, { recursive: true });
  git(vault, 'init', '-q', '-b', 'main');
  write(path.join(vault, 'notes.md'), 'Private.\n');
  git(vault, 'add', '-A');
  git(vault, 'commit', '-qm', 'first');
  const config = {
    projects: {
      acme: {},
      letra: { name: 'Letra', repository: 'someone/letra-site', main_branch: 'main' },
      vault: { name: 'Vault', sensitive: true },
    },
  };
  const files = citedProjectFiles(['Follow `letra/src/privacy.md` as the model, the long one in letra-site/docs/long.md, and letra/src/gone.md.'], { config, projectId: 'acme', workspaces });
  const by = Object.fromEntries(files.map(f => [f.name, f]));
  assert.deepEqual(files.map(f => f.name), ['letra/src/privacy.md', 'letra/docs/long.md', 'letra/src/gone.md']);
  assert.equal(by['letra/src/privacy.md'].status, 'attached');
  assert.equal(by['letra/src/privacy.md'].text, 'Privacy, as published.\n', 'the work going on in the copy is not what the main branch has');
  assert.equal(by['letra/src/privacy.md'].ref, 'main');
  assert.match(by['letra/src/privacy.md'].commit, /^[0-9a-f]{7,}$/);
  assert.deepEqual([by['letra/docs/long.md'].cut, by['letra/docs/long.md'].text.length], [true, ATTACH_CHARS], 'cited by the repository\'s name, and clipped');
  assert.equal(by['letra/src/gone.md'].status, 'missing');
  // never a secret's file, a folder, a name with no extension that is not there, its own project's nor a sensitive project's text
  const more = citedProjectFiles(['letra/.env, letra/src (a folder), letra/notes, acme/own.md and vault/notes.md'], { config, projectId: 'acme', workspaces });
  assert.deepEqual(more.map(f => [f.name, f.status, f.text ?? null]), [['vault/notes.md', 'private', null]]);
  // an absolute path in the project's copy, too
  const absolute = citedProjectFiles([`See ${path.join(letra, 'src', 'privacy.md')}.`], { config, projectId: 'acme', workspaces });
  assert.deepEqual(absolute.map(f => [f.name, f.status]), [['letra/src/privacy.md', 'attached']]);
  // its own project's files are the step's already
  assert.deepEqual(citedProjectFiles(['letra/src/privacy.md'], { config, projectId: 'letra', workspaces }), []);

  const lines = attachedLines([...files, ...more], config).join('\n');
  assert.match(lines, /## Files of other projects this task cites\nChiefmate put each one here as it is on that project's main branch/);
  assert.match(lines, /### `letra\/src\/privacy\.md` \(Letra, main at [0-9a-f]{7,}\)\n~~~\nPrivacy, as published\.\n~~~/);
  assert.match(lines, new RegExp(`only its first ${ATTACH_CHARS} characters`));
  assert.match(lines, /`vault\/notes\.md`: Vault is kept apart \(a sensitive project\)/);
  assert.match(lines, /`letra\/src\/gone\.md`: not on Letra's main branch/);
  assert.deepEqual(attachedLines([]), []);
  // a text with its own fence gets a longer one
  const fenced = attachedLines([{ project: 'letra', name: 'letra/a.md', status: 'attached', ref: 'main', commit: 'abc1234', text: 'a\n~~~\nb' }], config);
  assert.ok(fenced.includes('~~~~') && fenced.at(-1) === '~~~~');
});

test("a cited file with a route's parameter in brackets in its name is attached; brackets in plain text are not a path", () => {
  const workspaces = path.join(root, 'ws-brackets');
  const site = path.join(workspaces, 'passatempos');
  mkdirSync(site, { recursive: true });
  git(site, 'init', '-q', '-b', 'main');
  write(path.join(site, 'functions', 'api', 'audiencia', '[chave].js'), 'export const onRequest = () => new Response("ok");\n');
  write(path.join(site, 'app', '[...slug]', 'page.tsx'), 'export default function Page() {}\n');
  git(site, 'add', '-A');
  git(site, 'commit', '-qm', 'first');
  const config = { projects: { editais: {}, passatempos: { name: 'Passatempos', main_branch: 'main' } } };
  // The real case (defect #175): cited with no backticks, at the end of a sentence; and a catch-all route.
  const files = citedProjectFiles(['Siga o padrão de passatempos/functions/api/audiencia/[chave].js. Veja também passatempos/app/[...slug]/page.tsx [Now: PR #12].'], { config, projectId: 'editais', workspaces });
  assert.deepEqual(files.map(f => [f.name, f.status]), [['passatempos/functions/api/audiencia/[chave].js', 'attached'], ['passatempos/app/[...slug]/page.tsx', 'attached']]);
  assert.match(files[0].text, /onRequest/);
  // Words in brackets with a slash inside, or a link's label, are no file of the project.
  assert.deepEqual(citedProjectFiles(['[ver passatempos/x] e [link](passatempos/nada.md)'], { config, projectId: 'editais', workspaces }).map(f => [f.name, f.status]), [['passatempos/nada.md', 'missing']]);
});
