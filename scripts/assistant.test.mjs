// Assistant presentation never moves memory, rewrites an old message or changes an authorization.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { assistantLabels } from '../ui/assistant.js';
import { removeTestFolder } from './fixtures.mjs';

const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-assistant-'));
process.env.CHIEFMATE_DATA = temp;
process.env.CHIEFMATE_SMOKE = '1';
after(() => removeTestFolder(temp));

const { assistantView, assistantVoice, cleanSubject, conversationLabel } = await import('../src/assistant.mjs');
const { loadAgents, projectCrew } = await import('../src/config.mjs');
const { workMemoryKey, openWork, workStanding } = await import('../src/worknow.mjs');
const { sessionsState, readSession, updateWork, sessionView } = await import('../src/sessions.mjs');
const { ownerOnly } = await import('../src/server.mjs');
const classic = {
  language: 'en',
  crew: { manager: { name: 'Pat' }, generalist: { name: 'Jordan', effort: 'high', extra_instructions: 'Keep the schedule.' } },
  agents: { ux: { name: 'Morgan', role_label: 'Interface review', projects: ['shop'], base: 'designer' } },
  projects: { shop: { name: 'Store', local_clone: temp }, news: { name: 'News', crew: { editor: { agent: 'writer', name: 'Alex', role_label: 'Editing' } }, lead: { name: 'Lee' } } },
};
const single = { ...classic, ui: { assistant_view: true } };

test('assistant view is reversible, preserving permissions, effort, instructions, keys and memory', () => {
  const original = structuredClone(single);
  assert.equal(assistantView(classic), false);
  const agents = loadAgents(single);
  assert.equal(agents.manager.name, 'Chiefmate');
  assert.equal(agents.generalist.name, 'Generalist');
  assert.equal(agents.generalist.effort, 'high');
  assert.match(agents.generalist.instructions, /Keep the schedule/);
  assert.ok(agents.manager.instructions.endsWith(assistantVoice));
  assert.equal(projectCrew(single, 'shop').ux.name, 'Interface review');
  const news = projectCrew(single, 'news');
  assert.equal(news.editor.name, 'Editing');
  assert.equal(news.lead.name, 'Project review');
  assert.deepEqual(news.lead.disallowed, projectCrew(classic, 'news').lead.disallowed);
  for (const [project, member] of [['shop', 'generalist'], ['news', 'editor'], ['shop', 'ux']]) {
    const ref = { project, member };
    const key = workMemoryKey(single, ref);
    assert.ok(key);
    assert.equal(key, workMemoryKey(classic, ref));
  }
  assert.deepEqual(single, original);
  assert.equal(loadAgents(classic).manager.name, 'Pat');
  assert.equal(projectCrew(classic, 'news').editor.name, 'Alex');
  assert.equal(projectCrew(classic, 'shop').ux.name, 'Morgan');
});

test('only work and planning conversations have derived labels, with no message content', () => {
  const s = { name: 'original profile', project: 'shop', said: 'a private message', created: '2025-01-01T12:00:00Z' };
  assert.deepEqual(conversationLabel(single, s), {});
  assert.deepEqual(conversationLabel(classic, { ...s, work: {} }), {});
  assert.equal(conversationLabel(single, { ...s, charge: true }).name, 'Store · Project planning');
  assert.doesNotMatch(conversationLabel(single, { ...s, work: {} }).name, /private|original/);
  assert.equal(cleanSubject('  One\n\t Two  '), 'One Two');
  assert.equal(cleanSubject('🍏'.repeat(100)), '🍏'.repeat(80));
  assert.equal(cleanSubject({}), '');
  assert.equal(ownerOnly('/api/session/subject'), true);
  assert.equal(ownerOnly('/api/work-now'), true);
});

test('an open conversation keeps its id, folder, approvals and transcript through renaming', async () => {
  const id = 'shop-project';
  const dir = path.join(temp, 'sessions');
  mkdirSync(dir, { recursive: true });
  const started = new Date().toISOString();
  const s = { id, profile: 'project-shop-work-codex', name: 'Store · Jordan', memberName: 'Jordan', member: 'generalist',
    project: 'shop', mode: 'app', tool: 'codex', status: 'open', started, created: started, work: { copy: false, held: ['prior-task'] },
    cwd: temp, allowed: ['allowed-in-this-session'], queue: [], turns: 2, toolSession: 'existing-tool-session' };
  const history = path.join(dir, id + '.jsonl');
  const line = JSON.stringify({ at: started, kind: 'say', text: 'Pat and Jordan in an old message.' }) + '\n';
  writeFileSync(history, line);
  writeFileSync(path.join(dir, id + '.json'), JSON.stringify(s));
  const opened = await openWork('shop', { dryRun: true, tool: 'codex', config: single, subject: 'Other subject' });
  assert.equal(opened.existing, true);
  assert.equal(opened.id, id);
  assert.deepEqual(readSession(id), s);
  updateWork(id, { subject: 'Stock' });
  const shown = sessionsState(single, {}).open.find(x => x.id === id);
  assert.equal(shown.name, 'Store · Stock');
  assert.equal(shown.memberName, 'Chiefmate');
  assert.match(workStanding(single, s), /^You are Chiefmate/);
  assert.doesNotMatch(workStanding(single, s), /Jordan/);
  assert.equal(sessionView(id, null, single).session.subject, 'Stock');
  const saved = readSession(id);
  assert.deepEqual({ ...saved, updated: undefined, work: { ...saved.work, subject: undefined } },
    { ...s, updated: undefined, work: { ...s.work, subject: undefined } });
  assert.equal(readFileSync(history, 'utf8'), line);
  assert.equal(sessionsState(classic, {}).open.find(x => x.id === id).name, 'Store · Jordan');
});

test('only known interface labels change', () => {
  const labels = assistantLabels(text => text);
  assert.equal(labels.get('Manager'), 'Chiefmate');
  assert.equal(labels.get('Ask the crew to do it'), 'Add a task');
  assert.equal(labels.has('Project Manager'), false);
});
