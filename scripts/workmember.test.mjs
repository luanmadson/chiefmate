// Tests of "Work now" with any agent of a project's crew (src/worknow.mjs): the profile id that names the member and
// still reads the old ones, the member checked against the project's active crew, the first message naming the member
// chosen with its own instructions and memory, one session per project (the { switch } question, and the old one ended
// with its summary on the owner's yes), a member at work on a task routed to that task's conversation, the memory the
// agent returns kept, the list of agents the app offers, and the instructions for live sessions only, never a step's
// (CH-771). A stand-in Claude Code answers the turns. Everything is made
// up, in its own data folder: CHIEFMATE_DATA when given (run twice on the same one, they pass again), else a temporary one.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-member-'));
process.env.CHIEFMATE_SMOKE = '1'; // no news to a manager, no GitHub
const temp = process.env.CHIEFMATE_DATA;
// The owner's clone and a stand-in Claude Code that writes down each turn's input; asked to, it returns its memory.
const clone = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-member-clone-'));
const calls = path.join(clone, '..', `${path.basename(clone)}-calls.jsonl`);
const fake = path.join(clone, '..', `${path.basename(clone)}-fake-claude.mjs`);
writeFileSync(fake, [
  "import { appendFileSync } from 'node:fs';",
  'const args = process.argv.slice(2);',
  "const id = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : args[args.indexOf('--session-id') + 1];",
  "const streamed = args.includes('--input-format');",
  "let raw = '';",
  'let done = false;',
  'const go = prompt => {',
  '  if (done) return;',
  '  done = true;',
  `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ session: process.env.CHIEFMATE_SESSION, prompt }) + '\\n');`,
  "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
  "  const text = prompt.includes('REMEMBER') ? 'Noted.\\n\\n~~~agent-memory\\n- Mira likes short pages\\n~~~' : 'Read it.';",
  "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
  "  say({ type: 'assistant', message: { content: [{ type: 'text', text }] } });",
  "  setTimeout(() => say({ type: 'result', subtype: 'success', result: 'done', session_id: id, num_turns: 1 }), 100);",
  '};',
  // never left running (a call with its prompt as an argument gets no end of its input), so the folders can go
  "setTimeout(() => go(args.at(-1) ?? ''), 1500).unref();",
  'setTimeout(() => process.exit(0), 4000).unref();',
  "process.stdin.on('data', d => {",
  '  raw += d;',
  "  if (streamed && raw.includes('\\n')) {",
  "    try { const c = JSON.parse(raw.slice(0, raw.indexOf('\\n'))).message.content; go(typeof c === 'string' ? c : c.map(b => b.text ?? '').join('')); } catch { go(raw); }",
  '  }',
  '});',
  "process.stdin.on('end', () => go(raw));",
].join('\n'));
process.env.CHIEFMATE_CLAUDE = fake;

const work = await import('../src/worknow.mjs');
const sessions = await import('../src/sessions.mjs');
const { agentKey, readAgentMemory, saveAgentMemory } = await import('../src/agents.mjs');
const { loadConfig, projectCrew, redactConfig } = await import('../src/config.mjs');

after(async () => {
  // a stand-in still ending its turn keeps its folder busy for a moment
  await new Promise(r => setTimeout(r, 4500));
  const gone = { recursive: true, force: true, maxRetries: 10, retryDelay: 300 };
  rmSync(clone, gone);
  rmSync(fake, gone);
  rmSync(calls, gone);
  if (own) rmSync(temp, gone);
});

let count = Number(String(Date.now()).slice(-8));
const id = name => `${name}-${++count}`;
const minutesAgo = m => new Date(Date.now() - m * 60_000).toISOString();
const folder = path.join(temp, 'sessions');
mkdirSync(folder, { recursive: true });

/**
 * A project of its own per test (so a second run on the same data folder starts clean), with a crew of its own: the
 * generalist (in charge, the first), the designer (with the installation's and the project's notes), a writer made
 * inactive and an agent of the settings, "rosa", on market research.
 */
function project() {
  const key = id('site');
  const config = {
    owner: 'Mira', language: 'en', default_model: 'some-model',
    crew: { designer: { extra_instructions: 'Installation note for the designer: mind the contrast.' } },
    agents: { rosa: { name: 'Rosa', base: 'promoter', specialty: 'Market research', projects: [key] } },
    projects: {
      [key]: {
        name: `Site ${count}`, about: 'A made-up site.', local_clone: clone,
        crew: { generalist: { name: 'Teo' }, designer: { name: 'Lia', extra_instructions: 'Project note for Lia: the brand is green.' }, writer: { name: 'Bea', status: 'inactive' } },
        agent_notes: { designer: 'Agent note: the logo stays left.' },
      },
      other: { name: 'Other', crew: { writer: { name: 'Gil' } } },
    },
  };
  return { key, config };
}

/** A "Work now" session's record, open in the app (made up). */
function openRecord(key, member, memberName, fields = {}) {
  const s = {
    id: id(`2026-12-04-1900-project-${key}-work`), profile: work.workProfileId(key), name: `Site: ${memberName}`, tool: 'claude', mode: 'app', status: 'open', project: key,
    cwd: clone, started: minutesAgo(20), created: minutesAgo(20), toolSession: randomUUID(), turns: 0, model: 'm', queue: [], requests: [],
    member, memberName, memberRole: '', work: { copy: false, held: [], crew: [] }, ...fields,
  };
  writeFileSync(path.join(folder, `${s.id}.json`), JSON.stringify(s));
  return s;
}
const turnsOf = sid => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(c => c.session === sid) : []);
async function idle(sid) {
  for (let i = 0; i < 150 && (sessions.turnOf(sid) || (sessions.readSession(sid)?.queue ?? []).length); i++) await new Promise(r => setTimeout(r, 100));
}

test('profile ids: the old ones still read as the agent in charge; a member chosen is named in the id and read back', () => {
  const { key, config } = project();
  assert.equal(work.workProfileId(key), `project-${key}-work`);
  assert.equal(work.workProfileId(key, 'codex'), `project-${key}-work-codex`);
  assert.equal(work.workProfileId(key, 'claude', 'designer'), `project-${key}-work~designer`);
  for (const [profileId, member, tool] of [[`project-${key}-work`, null, 'claude'], [`project-${key}-work-codex`, null, 'codex'], [`project-${key}-work~designer`, 'designer', 'claude'], [`project-${key}-work-codex~rosa`, 'rosa', 'codex']]) {
    assert.equal(work.workProject(profileId), key, profileId);
    assert.equal(work.workMemberOf(profileId), member, profileId);
    const profile = work.findWorkProfile(config, profileId);
    assert.equal(profile.id, profileId);
    assert.equal(profile.tool, tool);
    assert.equal(profile.member, member ?? 'generalist');
  }
  // A project id with dashes and "work" in it, and ids that are not "Work now"'s.
  assert.equal(work.workProject('project-a-work-b-work~lead'), 'a-work-b');
  assert.equal(work.workMemberOf('project-a-work-b-work~lead'), 'lead');
  assert.equal(work.workProject(`project-${key}-claude`), null);
  assert.equal(work.workProject(`project-${key}-charge`), null);
  // The agent in charge chosen by name is the same session as with no name.
  assert.equal(work.workProfile(config, key, 'claude', [], 'generalist').id, `project-${key}-work`);
  const lia = work.workProfile(config, key, 'claude', [], `designer@${key}`);
  assert.deepEqual([lia.member, lia.memberName, lia.chosen, lia.lead, lia.model], ['designer', 'Lia', true, false, 'claude-opus-5-5']);
});

test('member checked: unknown, of another project, inactive and the manager refused in plain words; the default unchanged', () => {
  const { key, config } = project();
  assert.throws(() => work.workMember(config, key, 'nobody'), /nobody is not an agent of the crew of Site/);
  assert.throws(() => work.workMember(config, key, 'writer@other'), /is not an agent of the crew/);
  assert.throws(() => work.workMember(config, key, 'manager'), /is not an agent of the crew/);
  assert.throws(() => work.workMember(config, key, 'writer'), /Bea is inactive and takes no work/);
  assert.throws(() => work.workMember(config, 'nowhere', 'designer'), /Unknown project/);
  const charge = work.workMember(config, key);
  assert.deepEqual([charge.id, charge.inCharge], ['generalist', true]);
  assert.equal(work.workMember(config, key, 'rosa').key, 'rosa');
  assert.equal(work.workMember(config, key, '@designer').id, 'designer');
  // The general crew, taken for a project with a crew of its own, is callable too.
  assert.equal(work.workMember(config, key, 'curator').general, true);
});

test("the first message names the member chosen and its specialty; its standing instructions, its own instructions, notes and memory", () => {
  const { key, config } = project();
  saveAgentMemory(`designer@${key}`, key, '- Mira prefers big buttons');
  const profile = work.workProfile(config, key, 'claude', [], 'designer');
  const opening = work.workContext(config, key, profile, { dir: clone, copy: false, crew: [] });
  const text = `${opening}\n\n${work.workStanding(config, profile)}`;
  assert.ok(!opening.includes('## Your instructions as a member of the crew') && !opening.includes('Agent note: the logo stays left.'), 'the rules are in the first message too');
  assert.match(text, /^## You: Lia \(Design and experience\), working now with Mira/);
  assert.match(text, /chose you for it/);
  assert.match(text, /\(the agent in charge of the project is Teo: Mira chose you instead\)/);
  assert.match(text, /Your specialty: Improves the site or app/);
  assert.ok(!text.includes('the agent in charge of Site'), 'the member chosen is called the agent in charge');
  assert.match(text, /## Your instructions as a member of the crew/);
  assert.ok(text.includes('Installation note for the designer: mind the contrast.') && text.includes('Project note for Lia: the brand is green.'), 'its instructions miss the notes for it');
  assert.ok(text.includes('Agent note: the logo stays left.'), "the project's note for the member is missing");
  assert.match(text, /## Your memory, in five drawers \(Lia's; kept whole, nothing is cut\)/);
  assert.match(text, /### Your pitfalls in Site \d+ \(Lia's own\)\n- Mira prefers big buttons/);
  assert.match(text, /~~~agent-memory\ndecision: /);
  // An agent of the settings: its own identity in its instructions.
  const rosaProfile = work.workProfile(config, key, 'claude', [], 'rosa');
  assert.match(work.workContext(config, key, rosaProfile, { dir: clone, copy: false, crew: [] }), /You are Rosa, a member of Site \d+'s crew/);
  assert.match(work.workStanding(config, rosaProfile), /In this crew you are Rosa \(`rosa`\)/);
  // With no member: the agent in charge, as before, with its own memory now.
  const plain = work.workContext(config, key, work.workProfile(config, key), { dir: clone, copy: false, crew: [] });
  assert.match(plain, /You are Teo, the agent in charge of Site/);
  assert.ok(!plain.includes('chose you'), plain.slice(0, 400));
  assert.match(work.workStanding(config, work.workProfile(config, key)), /### Your pitfalls in Site \d+ \(Teo's own\)\n\(empty\)/);
});

test('one session per project: another member asks first ({ switch }); the same one, or no member, gives the open one', async () => {
  const { key, config } = project();
  const open = openRecord(key, 'generalist', 'Teo');
  const asked = await work.openWork(key, { member: 'designer', config });
  assert.deepEqual(asked.switch, { id: open.id, member: 'generalist', memberName: 'Teo', to: 'designer', toName: 'Lia' });
  assert.equal(sessions.readSession(open.id).status, 'open', 'the question ended the open session');
  for (const member of [null, 'generalist', `generalist@${key}`]) {
    const back = await work.openWork(key, { member, config });
    assert.equal(back.id, open.id);
    assert.equal(back.existing, true);
  }
  // A plan of the switch opens and ends nothing.
  const dry = await work.openWork(key, { member: 'designer', replace: true, dryRun: true, config });
  assert.deepEqual([dry.dryRun, dry.replaced, dry.member, dry.profile], [true, open.id, 'designer', `project-${key}-work~designer`]);
  assert.match(dry.prompt, /## Another agent's session ended for this one\nMira was working on Site \d+ with Teo/);
  assert.equal(sessions.readSession(open.id).status, 'open');
  await assert.rejects(work.openWork(key, { member: 'writer', config }), /inactive/);
});

test("the owner's yes: the old session ends with its summary and the new one opens with the member chosen", async () => {
  const { key, config } = project();
  const open = openRecord(key, 'generalist', 'Teo');
  writeFileSync(path.join(folder, `${open.id}.jsonl`), `${JSON.stringify({ at: minutesAgo(10), kind: 'owner', text: 'Fix the footer.' })}\n${JSON.stringify({ at: minutesAgo(9), kind: 'say', text: 'Footer fixed in footer.css.' })}\n`);
  const opened = await work.openWork(key, { member: 'designer', replace: true, config });
  assert.equal(opened.replaced, open.id);
  assert.deepEqual([opened.member, opened.memberName, opened.profile], ['designer', 'Lia', `project-${key}-work~designer`]);
  assert.equal(sessions.readSession(open.id).status, 'ended');
  const note = work.readWorkNotes(key, 1)[0];
  assert.deepEqual([note.session, note.member, note.memberName], [open.id, 'generalist', 'Teo']);
  assert.match(sessions.sessionHistory(open.id).items.map(e => e.text).join('\n'), /You chose to work with Lia now/);
  await idle(opened.id);
  const first = turnsOf(opened.id)[0]?.prompt ?? '';
  assert.match(first, /chose you for it/);
  assert.match(first, /From the earlier "Work now" session with Teo/);
  // The list of sessions names the member.
  const listed = sessions.sessionsState(config, { sessions: [] }).open.find(s => s.id === opened.id);
  assert.deepEqual([listed.member, listed.memberName], ['designer', 'Lia']);
  await sessions.endSession(opened.id);
});

test('the memory the agent returns in a "Work now" turn is kept, and the owner never reads the block', async () => {
  const { key, config } = project();
  const open = openRecord(key, 'designer', 'Lia', { profile: work.workProfileId(key, 'claude', 'designer') });
  await sessions.sayToSession(open.id, 'REMEMBER this: short pages.');
  await idle(open.id);
  // The turn reads the installation's settings (where this made-up project is not): its key as they give it.
  assert.equal(readAgentMemory(agentKey(loadConfig(), key, 'designer'), key), '- Mira likes short pages');
  const said = sessions.sessionHistory(open.id).items.filter(e => e.kind === 'say').map(e => e.text);
  assert.deepEqual(said, ['Noted.']);
  assert.ok(sessions.sessionHistory(open.id).items.some(e => e.kind === 'note' && /updated its memory/.test(e.text)));
  // A team lead keeps the project's memory, never one of its own here; outside "Work now", nothing is taken.
  assert.deepEqual(work.keepWorkMemory(config, { work: {}, project: key, member: 'lead' }, 'x\n~~~agent-memory\n- y\n~~~').saved, null);
  assert.equal(work.keepWorkMemory(config, { project: key, member: 'designer' }, 'x\n~~~agent-memory\n- y\n~~~').text, 'x\n~~~agent-memory\n- y\n~~~');
  assert.equal(work.keepWorkMemory({ ...config, agent_memory: false }, { work: {}, project: key, member: 'designer' }, 'x\n~~~agent-memory\n- y\n~~~').saved, null);
  await sessions.endSession(open.id);
});

test("a member at work on a task goes to that task's conversation; several of its tasks, a choice; others' tasks don't count", async () => {
  const { key, config } = project();
  const target = (run, agent, extra = {}) => ({ run, title: `Task ${run}`, step: 1, agent, state: 'working', on: false, fallback: null, tool: 'claude', ...extra });
  const targets = { targets: [target('r1', 'generalist'), target('r2', 'designer'), target('r3', 'rosa'), target('r4', 'rosa'), target('r5', 'curator', { fallback: 'codex' })], queued: [] };
  const lia = await work.taskConversation(key, { dryRun: true, config, targets, member: 'designer' });
  assert.equal(lia.talk.run, 'r2');
  const rosa = await work.taskConversation(key, { dryRun: true, config, targets, member: 'rosa' });
  assert.deepEqual(rosa.choose.map(x => x.run), ['r3', 'r4']);
  const none = await work.taskConversation(key, { dryRun: true, config, targets, member: 'researcher' });
  assert.deepEqual(none, { notes: [] });
  const codex = await work.taskConversation(key, { dryRun: true, config, targets, member: 'curator' });
  assert.equal(codex.notes.length, 1);
  // With no member, as before: every task counts.
  const all = await work.taskConversation(key, { dryRun: true, config, targets });
  assert.equal(all.choose.length, 4);
  const chosen = await work.taskConversation(key, { dryRun: true, config, targets, member: 'designer', run: 'r1' });
  assert.equal(chosen.talk.run, 'r1');
});

test('the agents the app offers: the active crew, the agent in charge first, with their tasks and the open session', () => {
  const { key, config } = project();
  const open = { id: 's1', work: {}, project: key, mode: 'app', status: 'open', member: 'designer' };
  const list = work.callableAgents(config, key, { targets: [{ run: 'r2', title: 'Hero', agent: 'designer', state: 'working', fallback: null }], sessions: [open] });
  assert.equal(list[0].member, 'generalist');
  assert.equal(list[0].inCharge, true);
  const keys = list.map(a => a.key);
  assert.ok(keys.includes(`designer@${key}`) && keys.includes('rosa') && keys.includes('curator'), keys.join());
  assert.ok(!keys.some(k => k.startsWith('writer') || k === 'manager'), keys.join());
  const lia = list.find(a => a.member === 'designer');
  assert.deepEqual([lia.name, lia.role, lia.seed, lia.session, lia.tasks], ['Lia', 'Design and experience', `designer@${key}`, 's1', [{ run: 'r2', title: 'Hero', state: 'working', talk: true }]]);
  assert.equal(list.find(a => a.member === 'curator').general, true);
  assert.equal(list.find(a => a.member === 'generalist').session, null);
  assert.deepEqual(work.callableAgents(config, 'nowhere'), []);
});

test("the first answer follows the owner's rules on form: no fixed count of lines in its order", () => {
  const { key, config } = project();
  config.crew.generalist = { extra_instructions: 'WRITING TO MIRA: one lettered subject per matter (A., B.), its points numbered (A1, A2).' };
  const where = { dir: clone, copy: false, crew: [] };
  const plain = work.workContext(config, key, work.workProfile(config, key), where);
  const called = work.workContext(config, key, work.workProfile(config, key), { ...where, about: 'The manager hit an error.' });
  assert.match(work.workStanding(config, work.workProfile(config, key)), /WRITING TO MIRA/);
  for (const text of [plain, called]) {
    const now = text.slice(text.lastIndexOf('## Now'));
    assert.match(now, /answer Mira briefly/);
    assert.match(now, /The rules you were given on how to write to Mira, their layout included, hold for this answer too\./);
    assert.ok(!/\b(five|\d+) (short )?lines\b/.test(now), now);
  }
  assert.match(plain, /answer Mira briefly: where the project stands and what is open\. The rules you were given .+ Then wait for what Mira wants to do\.$/);
});

test('the standing instructions carry the instructions, the notes and the memory whole, however long, as the steps get them', () => {
  const { key, config } = project();
  const long = (words, last) => `${'Keep the pages short and the links plain. '.repeat(words)}${last}`;
  config.crew.designer.extra_instructions = long(500, 'LAST RULE: fetch the main first.');
  config.projects[key].notes = long(150, 'LAST PROJECT NOTE: the brand is green.');
  config.projects[key].agent_notes.designer = long(60, 'LAST AGENT NOTE: the logo stays left.');
  const text = work.workStanding(config, work.workProfile(config, key, 'claude', [], 'designer'));
  assert.ok(config.crew.designer.extra_instructions.length > 20_000, 'the rules are long enough to have been cut');
  for (const last of ['LAST RULE: fetch the main first.', 'LAST PROJECT NOTE: the brand is green.', 'LAST AGENT NOTE: the logo stays left.']) assert.ok(text.includes(last), `${last} was cut`);
});

test("on Claude Code the agent's rules go in the standing instructions, kept past a summary; on Codex they stay in the first message", () => {
  const { key, config } = project();
  config.language = 'pt-BR';
  config.crew.designer.extra_instructions = 'PDFS: follow the model in _modelos/pdf-antes-e-depois, looking at its pages as images.';
  config.projects[key].notes = 'Project note: the site is green.';
  saveAgentMemory(`designer@${key}`, key, '- Mira prefers big buttons');
  const session = openRecord(key, 'designer', 'Lia', { memberRole: 'Design and experience' });
  // Each turn's instructions (src/sessions.mjs appInstructions): the agent, its language and its rules, whole.
  const standing = sessions.appInstructions(config, session, { servers: {} });
  assert.match(standing, /You are Lia \(Design and experience\), of the crew of Site \d+, working live with Mira on it \("Work now"\)\. Talk to Mira in Brazilian Portuguese/);
  for (const rule of ['PDFS: follow the model in _modelos/pdf-antes-e-depois', 'Project note for Lia: the brand is green.', 'Agent note: the logo stays left.', 'Project note: the site is green.', '- Mira prefers big buttons', '## The rules that still hold', '~~~agent-memory']) {
    assert.ok(standing.includes(rule), `${rule} is not in the standing instructions`);
  }
  // The first message: the state, not the rules again.
  const profile = work.workProfile(config, key, 'claude', [], 'designer');
  const opening = work.workContext(config, key, profile, { dir: clone, copy: false, crew: [] });
  for (const rule of ['PDFS:', 'Project note: the site is green.', 'Mira prefers big buttons', '## The rules that still hold']) assert.ok(!opening.includes(rule), `${rule} is in the first message too`);
  assert.match(opening, /are in your standing instructions, for the whole session/);
  assert.match(opening, /## Now\nRead the documentation's index \(your standing instructions say where/);
  // Codex takes its instructions on the command line: there they stay in the first message, as before.
  const codex = work.workProfile(config, key, 'codex', [], 'designer');
  const first = work.workContext(config, key, codex, { dir: clone, copy: false, crew: [] });
  for (const rule of ['PDFS:', 'Project note: the site is green.', 'Mira prefers big buttons', '## The rules that still hold', 'Talk in Brazilian Portuguese']) assert.ok(first.includes(rule), `${rule} is missing from Codex's first message`);
  assert.equal(work.workStanding(config, { ...session, tool: 'codex' }), `You are Lia (Design and experience), of the crew of ${config.projects[key].name}, working live with Mira on it ("Work now"). The project's context came with your first message.`);
  // A member gone from the crew: the project's rules still, with no error.
  const gone = work.workStanding(config, { ...session, member: 'nobody', memberName: 'Ana' });
  assert.ok(gone.includes('Project note: the site is green.') && !gone.includes('PDFS:'), gone.slice(0, 300));
});

test('instructions for live sessions only reach "Work now", on Claude Code and on Codex, never a step; the redacted copy drops them (CH-771)', () => {
  const { key, config } = project();
  config.crew.generalist = { extra_instructions: 'EVERYWHERE: write plainly.', live_instructions: 'LIVE ONLY: fetch first, then say what is behind, {{owner}}.' };
  const standing = work.workStanding(config, work.workProfile(config, key, 'claude', [], 'generalist'));
  assert.match(standing, /## Your instructions for live sessions\n[^\n]*Your steps in Chiefmate's runs don't get them\.\n\nLIVE ONLY: fetch first, then say what is behind, Mira\./);
  assert.ok(standing.includes('EVERYWHERE: write plainly.'));
  const codex = work.workContext(config, key, work.workProfile(config, key, 'codex', [], 'generalist'), { dir: clone, copy: false, crew: [] });
  assert.ok(codex.includes('LIVE ONLY: fetch first'), "missing from Codex's first message");
  // A step sends the member's instructions (src/runs.mjs): with the rules for everywhere, without the live ones.
  const teo = projectCrew(config, key).generalist;
  assert.ok(teo.instructions.includes('EVERYWHERE: write plainly.'));
  assert.ok(!teo.instructions.includes('LIVE ONLY') && !JSON.stringify(teo.instructionParts).includes('LIVE ONLY'), "a step's instructions carry the live ones");
  // Another member, on another base: none.
  const lia = work.workStanding(config, work.workProfile(config, key, 'claude', [], 'designer'));
  assert.ok(!lia.includes('LIVE ONLY') && !lia.includes('## Your instructions for live sessions'));
  assert.equal(redactConfig(config).crew.generalist.live_instructions, '[removed from this copy]');
});

test('a project on GitHub: the session links the board item whose work goes into a pull request; a local folder or a push by card, no such rule (CH-873)', () => {
  const { key, config } = project();
  const rule = /link them at once: node \S*src\/cli\.mjs plan set <item> --pr <its address>\. The item closes by itself once that pull request is merged/;
  const standing = () => work.workStanding(config, work.workProfile(config, key));
  assert.doesNotMatch(standing(), rule, 'a project with no repository on GitHub got the rule');
  Object.assign(config.projects[key], { repository: 'https://github.com/acme/site', deliver: 'local', merge_by_owner: false });
  assert.match(standing(), rule, 'a project on GitHub whose runs deliver locally has no rule to link the item');
  config.projects[key].main_push = 'card';
  assert.doesNotMatch(standing(), rule, 'a project with no pull requests got the rule');
});
