// The Context section (ui/agentcontext.js, GET /api/agent-context): each agent's rules in force, the manager first, so
// the owner sees at a glance what each one is told and what changed in it. For each agent, the layers of its
// instructions in the order they reach it, each with where it comes from (Chiefmate's base text, the installation's
// settings, a project, or what the agent keeps itself), its approximate size and its latest change (the instructions'
// history, src/instructions.mjs, new or not for the owner; a memory's file date), its instructions for live sessions
// only (out of its steps, and of the size of its rules); then what each of its projects adds.
// Everything a step gets in one project, put together, is that project's Context tab (src/context.mjs).
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { agentCraftFile, agentKey, agentMemoryFile, agentNowFile, roster } from './agents.mjs';
import { loadAgents, loadConfig, projectLead } from './config.mjs';
import { liveText } from './consult.mjs';
import { tokens } from './context.mjs';
import { t } from './i18n.mjs';
import { changesSeen, labelOf } from './instructions.mjs';
import { decisionsFile, scopesOf } from './memory.mjs';
import { standingRulesLine } from './rules.mjs';
import { steerManagerLine } from './steer.mjs';
import { DATA } from './util.mjs';

const notesFile = () => path.join(DATA, 'manager', 'notes.md');

// Where each part of an agent's instructions (instructionParts, src/config.mjs) comes from, for its color in the app.
const CATEGORY = {
  agent: 'base', 'agent-identity': 'base', 'lead-role': 'base',
  installation: 'settings', 'agent-own': 'settings',
  'project-member': 'project', 'lead-notes': 'project',
};

/** A file's text and date, or null when there is none (or it can't be read). */
function fileOf(file) {
  try {
    if (!existsSync(file)) return null;
    return { text: readFileSync(file, 'utf8').trim(), at: statSync(file).mtime.toISOString() };
  } catch {
    return null;
  }
}

/** The newest change of each source in the history: Map(source -> { id, at, by, via, new }). */
function lastBySource(changes) {
  const last = new Map();
  for (const e of changes) last.set(e.source, { id: e.id, at: e.at, by: e.by, via: e.via, new: e.new });
  return last;
}

/** One layer, as the app shows it: { key, category, label, source, text, tokens, last }. */
function layer(key, category, label, source, text, last = null) {
  const body = String(text ?? '').replace(/^\n+/, '');
  return { key, category, label, source, text: body, tokens: tokens(body), last };
}

/** The label of one of an agent's instruction parts, in the owner's words. */
function partLabel(p, agent, config) {
  const project = agent.project ?? null;
  const projectName = project ? config.projects?.[project]?.name ?? project : '';
  switch (p.key) {
    case 'agent': return labelOf('base', { agent: p.source.replace(/^agents\/|\.md$/g, '') }, config);
    case 'installation': return labelOf('extra', { agent: p.source.split('.')[1] }, config);
    case 'agent-identity': return t('Who {agent} is in the crew', { agent: agent.name ?? agent.id });
    case 'agent-own': return labelOf('agent', { agent: agent.id }, config);
    case 'project-member': return labelOf('extra', { project, agent: agent.id }, config);
    case 'lead-role': return t('The team lead role in {project}', { project: projectName });
    case 'lead-notes': return labelOf('lead', { project }, config);
    default: return p.source;
  }
}

/** The layers of an agent's own instructions (its system prompt), in their order. */
const partLayers = (agent, config, last) => (agent.instructionParts ?? [{ key: 'agent', source: agent.file ?? '', text: agent.instructions ?? '' }])
  .map(p => layer(p.key, CATEGORY[p.key] ?? 'settings', partLabel(p, agent, config), p.source, p.text, last.get(p.source) ?? null));

/** What a project adds to one of its agents: its notes for it and the agent's memory there (its pitfalls and its fronts of work, src/memory.mjs). */
function projectLayers(config, projectId, memberId, base, last) {
  const project = config.projects?.[projectId] ?? {};
  const layers = [];
  const noteKey = project.agent_notes?.[memberId] != null ? memberId : base;
  const notes = project.agent_notes?.[noteKey];
  if (typeof notes === 'string' && notes.trim()) {
    const source = `projects.${projectId}.agent_notes.${noteKey}`;
    layers.push(layer('agent-notes', 'project', labelOf('agent-notes', { project: projectId, agent: noteKey }, config), source, notes, last.get(source) ?? null));
  }
  const decisions = fileOf(decisionsFile());
  const own = decisions?.text.split('\n').filter(l => l.trim() && !scopesOf(l).includes('all') && scopesOf(l).includes(projectId)).join('\n');
  if (own) layers.push(layer('decisions', 'memory', t('Your decisions for {project}', { project: project.name ?? projectId }), 'data/owner-decisions.md', own, { at: decisions.at, by: '' }));
  const key = agentKey(config, projectId, memberId);
  const memory = key ? fileOf(agentMemoryFile(key, projectId)) : null;
  if (memory?.text) {
    layers.push(layer('agent-memory', 'memory', t('Its pitfalls in {project}', { project: project.name ?? projectId }), `data/agents/${key}/memory/${projectId}.md`, memory.text, { at: memory.at, by: 'agent' }));
  }
  const now = key ? fileOf(agentNowFile(key, projectId)) : null;
  if (now?.text) {
    layers.push(layer('agent-now', 'memory', t('Its fronts of work in {project}', { project: project.name ?? projectId }), `data/agents/${key}/memory/${projectId}.now.md`, now.text, { at: now.at, by: 'agent' }));
  }
  return layers;
}

/** The manager's rules: its instructions, the projects' standing rules and the owner's focus (in every answer), its notes. */
function managerLayers(config, agents, last) {
  const manager = agents.manager;
  const layers = manager ? partLayers({ ...manager, id: 'manager' }, config, last) : [];
  const rules = standingRulesLine(config);
  if (rules) layers.push(layer('standing-rules', 'project', t("The projects' standing rules"), 'projects.<id>.standing_rules', rules));
  layers.push(layer('focus', 'settings', t('Your focus'), 'state.steer', steerManagerLine(config)));
  const notes = fileOf(notesFile());
  if (notes?.text) layers.push(layer('notes', 'memory', t("The manager's notes"), 'data/manager/notes.md', notes.text, { at: notes.at, by: 'manager' }));
  return layers;
}

/** Every agent shown: the manager, the crew (src/agents.mjs, roster) and each project's team lead. */
function everyAgent(config, agents) {
  const list = [];
  if (agents.manager) list.push({ key: 'manager', id: 'manager', kind: 'manager', name: agents.manager.name ?? 'manager', role: t('Manager'), projects: [], status: 'active', agent: agents.manager });
  for (const e of roster(config, agents)) {
    list.push({ key: e.key, id: e.id, kind: e.kind, name: e.name, role: e.specialty ?? null, projects: e.projects, status: e.status, base: e.base, agent: e.member });
  }
  for (const [id, p] of Object.entries(config.projects ?? {})) {
    if (!p?.lead) continue;
    const lead = projectLead(config, id, agents);
    if (lead) list.push({ key: `lead@${id}`, id: 'lead', kind: 'lead', name: lead.name ?? t('Team lead'), role: t('Team lead of {project}', { project: p.name ?? id }), projects: [id], status: 'active', agent: { ...lead, project: id } });
  }
  return list;
}

/** One agent's rules: { layers (its own, in order), projects: [{ id, name, layers }] (what each adds) }. */
function rulesOf(entry, config, agents, last) {
  if (entry.kind === 'manager') return { layers: managerLayers(config, agents, last), projects: [] };
  const own = { ...entry.agent, id: entry.id, name: entry.name, project: entry.kind === 'member' || entry.kind === 'lead' ? entry.projects[0] : null };
  const layers = partLayers(own, config, last);
  // Its instructions for live sessions only ("crew.<base>.live_instructions", src/config.mjs): never in its steps.
  const live = liveText(own);
  if (live) {
    const from = entry.kind === 'lead' ? own.base : entry.base ?? entry.id;
    const source = `crew.${from}.live_instructions`;
    layers.push(layer('live', 'settings', labelOf('live', { agent: from }, config), source, live, last.get(source) ?? null));
  }
  // Its craft (one per agent, in every project) and the owner's decisions for the whole crew (src/memory.mjs).
  const craft = entry.kind === 'lead' ? null : fileOf(agentCraftFile(entry.key));
  if (craft?.text) layers.push(layer('agent-craft', 'memory', t('Its craft, in every project'), `data/agents/${String(entry.key).split('@')[0]}/craft.md`, craft.text, { at: craft.at, by: 'agent' }));
  const decisions = fileOf(decisionsFile());
  const general = decisions?.text.split('\n').filter(l => l.trim() && scopesOf(l).includes('all')).join('\n');
  if (general) layers.push(layer('decisions', 'memory', t('Your decisions, for the whole crew'), 'data/owner-decisions.md', general, { at: decisions.at, by: '' }));
  const projects = entry.kind === 'lead' ? [] : entry.projects
    .map(p => ({ id: p, name: config.projects?.[p]?.name ?? p, layers: projectLayers(config, p, entry.id, entry.base ?? entry.id, last) }))
    .filter(p => p.layers.length);
  return { layers, projects };
}

// The manager's notes are not in every answer (it reads them when it needs to, and gets them whole when its conversation
// is renewed), nor an agent's instructions for live sessions (only there): its size leaves them out.
const sum = layers => layers.filter(l => !['notes', 'live'].includes(l.key)).reduce((n, l) => n + l.tokens, 0);

/** The changes of an agent's key, as the app's history below it filters them (ui/agentcontext.js, historyFilter): "<id>@<project>" for a project's member or team lead. */
function changesOf(changes, key) {
  const [agent, project] = String(key).split('@');
  return changes.filter(e => e.scope?.agent === agent && (!project || e.scope?.project === project));
}

/**
 * GET /api/agent-context: every agent with the size of its rules (in every answer) and how many of its changes are new for the owner,
 * { agents: [{ key, name, kind, role, status, projects, tokens, new }] }. With agent (its key): that agent whole,
 * { agent, layers, projects }; null when there is no such agent.
 */
export function agentContext({ agent = null, config = loadConfig(), changes = changesSeen() } = {}) {
  const agents = loadAgents(config);
  const last = lastBySource(changes);
  const list = everyAgent(config, agents);
  const view = entry => {
    const rules = rulesOf(entry, config, agents, last);
    const head = { key: entry.key, name: entry.name, kind: entry.kind, role: entry.role, status: entry.status, projects: entry.projects, tokens: sum(rules.layers), new: changesOf(changes, entry.key).filter(e => e.new).length };
    return { head, rules };
  };
  if (agent == null) return { agents: list.map(e => view(e).head) };
  const entry = list.find(e => e.key === agent);
  if (!entry) return null;
  const { head, rules } = view(entry);
  const tool = entry.agent?.tool ?? 'claude';
  return { agent: { ...head, tool, model: entry.agent?.model ?? config.default_model ?? null }, ...rules };
}
