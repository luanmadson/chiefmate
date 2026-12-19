// Only these record changes can leave the Codex manager's private working directory. The CLI and the
// server share the same operations. The caller supplies the role separately, never in the request.
import { addAgentLesson, addRunLesson, findAgent, removeAgentLesson } from './agents.mjs';
import { loadConfig, projectLead } from './config.mjs';
import { changeExpense } from './costs.mjs';
import { addMemoryLine, readMemory, removeMemoryLine } from './leads.mjs';
import { cleanReason, noteInstruction, readEntries, reviewMayNote } from './instructions.mjs';
import { addDecision, removeDecision } from './memory.mjs';
import { archiveItem } from './planning.mjs';
import { addReminder, closeReminder, moveReminder } from './reminders.mjs';
import { readRun } from './store.mjs';

function required(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Missing or invalid ' + field + '.');
  return value;
}

function line(value) {
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) throw new Error('Expected a positive line number.');
  return Number(value);
}

function project(config, id) {
  if (typeof id !== 'string' || !Object.hasOwn(config.projects ?? {}, id)) throw new Error('Unknown project: ' + id);
  return id;
}

// Only the server supplies the authenticated review. Never accept an author, a run id or a different project.
export function reviewRecord(body, run, config = loadConfig()) {
  const allowed = {
    'show-memory': ['project'], 'add-memory': ['project', 'text'], 'remove-memory': ['project', 'id'],
    instructions: [], 'note-instruction': ['id', 'reason'],
  };
  if (!run?.review || run.review.agent !== 'manager' || run.review.tool !== 'codex' || run.review.status !== 'running' ||
      !body || typeof body.action !== 'string' || !Object.hasOwn(allowed, body.action) ||
      Object.keys(body).some(k => k !== 'action' && (!allowed[body.action].includes(k) || typeof body[k] !== 'string'))) {
    throw new Error('Invalid review request.');
  }
  const where = project(config, run.project);
  if (body.action.endsWith('-memory')) {
    if (body.project !== where) throw new Error('A review stays in its project.');
    if (body.action === 'show-memory') return readMemory(where);
    return changeManagerRecord(body, { config, review: run.id });
  }
  // Return only the identifiers and summaries needed to explain a change, never its private text.
  const changes = readEntries().filter(e => e.scope?.project === where && reviewMayNote(e, run) &&
    !e.noted && !e.reason && e.by !== 'owner' && (!e.ref?.run || e.ref.run === run.id));
  if (body.action === 'instructions') return changes.slice(-20).reverse().map(({ id, summary }) => ({ id, summary }));
  if (!cleanReason(body.reason) || !changes.some(e => e.id === body.id)) throw new Error('This change cannot be annotated by this review.');
  return noteInstruction(body.id, { reason: body.reason, run: run.id, by: 'manager' }).id;
}

export function changeManagerRecord(body, { by = 'manager', review = null, config = loadConfig() } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid record change.');
  const { action, id, text, source, note } = body;
  for (const [name, value] of Object.entries(body)) {
    if (value == null || name === 'projects' || (name === 'quiet' && typeof value === 'boolean')) continue;
    if (name === 'by' || name === 'review') throw new Error('The record author is assigned by Chiefmate.');
    if (typeof value !== 'string') throw new Error('Invalid field: ' + name);
  }
  const lessonSource = by === 'manager' ? 'manager, from the owner' : 'owner';
  switch (action) {
    case 'remind':
      if (body.project != null) project(config, body.project);
      return addReminder({ when: required(body.when, 'time'), text: required(text, 'reminder'), project: body.project,
        plan: body.plan, run: body.run, quiet: body.quiet === true, by });
    case 'move-reminder':
      return moveReminder(required(id, 'reminder id'), required(body.when, 'time'));
    case 'finish-reminder':
    case 'cancel-reminder':
      return closeReminder(required(id, 'reminder id'), { status: action === 'finish-reminder' ? 'done' : 'canceled', note, by });
    case 'add-memory':
    case 'remove-memory': {
      const where = project(config, body.project);
      const lead = projectLead(config, where);
      if (lead) throw new Error(where + ' has a team lead (' + (lead.name ?? lead.id) + '), who keeps its memory: send it what to remember.');
      if (action === 'remove-memory') return removeMemoryLine(where, line(id), { by: review ? 'manager, run ' + review : by });
      return addMemoryLine(where, required(text, 'project memory'), { source: source ?? (review ? 'run ' + review : by === 'owner' ? 'owner' : null) });
    }
    case 'add-decision': {
      if (!Array.isArray(body.projects)) throw new Error('Expected a list of projects.');
      const projects = body.projects.map(p => project(config, p));
      return addDecision(required(text, 'decision'), { project: projects.length ? projects : 'all', by: source ? by + ', ' + source : by });
    }
    case 'remove-decision':
      return removeDecision(line(id), { by });
    case 'add-lesson':
    case 'remove-lesson': {
      const where = project(config, body.project);
      const agent = findAgent(config, required(body.key, 'agent'), where);
      if (!agent || (agent.kind === 'member' && !agent.projects.includes(where))) throw new Error('Unknown agent in ' + where + '.');
      if (action === 'remove-lesson') return removeAgentLesson(agent.key, where, line(id));
      return addAgentLesson(agent.key, where, required(text, 'lesson'), { source: lessonSource });
    }
    case 'run-lesson': {
      const runId = required(body.run, 'run id');
      if (!/^[\w.-]+$/.test(runId) || runId.includes('..')) throw new Error('Invalid run id.');
      const run = readRun(runId);
      if (!run || run.id !== runId) throw new Error('Unknown run: ' + runId);
      project(config, run.project);
      return addRunLesson(config, run, required(text, 'lesson'), { source: lessonSource });
    }
    case 'add-expense':
      return changeExpense({ action: 'add', project: project(config, body.project), name: body.name,
        amount: body.amount, currency: body.currency, frequency: body.frequency, due: body.due }, { projects: config.projects, by });
    case 'remove-expense':
      return changeExpense({ action: 'remove', id: required(id, 'expense id') }, { projects: config.projects, by });
    case 'archive-item':
    case 'unarchive-item':
      return archiveItem(required(id, 'item id'), action === 'archive-item');
    default:
      throw new Error('Unknown manager record action.');
  }
}
