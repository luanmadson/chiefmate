// Sections: the owner's way to list some projects together in the app (setting "project_sections"). Only how the app
// lists them: each project keeps its own folder, crew, memory and runs, and none gains a team lead from it.
// (Not the pulse's "group", which says focus/queued/rest, nor a run's consumption "area".)

const ID = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const NAME_MAX = 60;

/**
 * The setting [{ id, name, projects: [project id, ...] }] as the app uses it:
 * { list: [{ id, name, projects }], of: Map(project id → { id, name, index, at }), problems: [{ code, section?, project? }] }.
 * Unknown project ids are left out, a project in two sections stays in the first, a repeated or invalid section is
 * ignored: each one is reported in "problems" and the rest goes on. No setting: everything empty.
 */
export function readSections(config) {
  const raw = config?.project_sections;
  const out = { list: [], of: new Map(), problems: [] };
  if (raw == null) return out;
  if (!Array.isArray(raw)) {
    out.problems.push({ code: 'not_a_list' });
    return out;
  }
  const known = config.projects ?? {};
  raw.forEach((s, i) => {
    const id = typeof s?.id === 'string' ? s.id.trim() : '';
    if (!ID.test(id)) return out.problems.push({ code: 'bad_id', section: String(s?.id ?? `#${i + 1}`).slice(0, 40) });
    if (out.list.some(x => x.id === id)) return out.problems.push({ code: 'repeated_section', section: id });
    const name = (typeof s.name === 'string' ? s.name.trim() : '').slice(0, NAME_MAX) || id;
    const index = out.list.length;
    const projects = [];
    for (const p of Array.isArray(s.projects) ? s.projects : []) {
      if (typeof p !== 'string' || !Object.hasOwn(known, p)) {
        out.problems.push({ code: 'unknown_project', section: id, project: String(p).slice(0, 60) });
      } else if (out.of.has(p)) {
        out.problems.push({ code: 'in_two_sections', section: id, project: p, first: out.of.get(p).id });
      } else {
        out.of.set(p, { id, name, index, at: projects.length });
        projects.push(p);
      }
    }
    out.list.push({ id, name, projects });
  });
  return out;
}

/** A problem in words, for the log and the app. */
export function sectionProblemText({ code, section, project, first }) {
  switch (code) {
    case 'not_a_list': return 'The setting "project_sections" must be a list; it was ignored.';
    case 'bad_id': return `A section in "project_sections" has no valid id (${section}): it was ignored.`;
    case 'repeated_section': return `The section "${section}" is listed twice: the first one counts.`;
    case 'unknown_project': return `The section "${section}" lists "${project}", which is not a project in the settings: ignored.`;
    default: return `The project "${project}" is in the sections "${first}" and "${section}": the first one counts.`;
  }
}

const told = new Set();
/** Writes each problem to the log once while this process lives (the state is read often). */
export function logSectionProblems(problems, log = console.error) {
  for (const p of problems) {
    const text = sectionProblemText(p);
    if (told.has(text)) continue;
    told.add(text);
    log(`Project sections: ${text}`);
  }
}

/** What the app reads: nothing at all (null) with no setting, so the state stays as it was. */
export function sectionsState(config) {
  const read = readSections(config);
  if (config?.project_sections == null) return { read, state: null };
  return { read, state: { list: read.list, problems: read.problems.map(p => ({ ...p, text: sectionProblemText(p) })) } };
}
