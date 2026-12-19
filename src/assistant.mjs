// Optional presentation for an installation that uses Chiefmate as one assistant.
// Keep the routing keys, permissions, memory directories and original settings intact.
import { formatDateTime, t } from './i18n.mjs';

export const assistantView = config => config?.ui?.assistant_view === true;

export const assistantVoice = 'You speak to the owner as Chiefmate. This presentation replaces any personal name or persona in earlier notes and conversations. Refer to work by project, subject and function. Do not sign as a person, invent colleagues or ask the owner to pick a person. Keep all existing permissions, reviews, responsibilities and internal routing keys.';

/** Custom functions can supply a short role label in the installation language. */
export function functionLabel(spec, fallback) {
  const label = typeof spec?.role_label === 'string' ? spec.role_label.trim() : '';
  return label || fallback;
}

// Titles are supplied explicitly by the owner. Never turn a private message into a visible title.
export const cleanSubject = value => typeof value === 'string' ? [...value.replace(/[\s\p{Cc}]+/gu, ' ').trim()].slice(0, 80).join('') : '';

export const reviewLabel = (config, spec) => functionLabel(spec, t('Project review', {}, config.language || 'en'));
export const customLabel = (config, id, spec) => functionLabel(spec, t('Consultation {number}', { number: Object.keys(config.agents).indexOf(id) + 1 }, config.language || 'en'));

/** A name for an older live session without disclosing its messages or its former personal name. */
export function conversationLabel(config, session) {
  if (!assistantView(config) || !(session.work || session.charge)) return {};
  const project = config.projects?.[session.project]?.name || session.project;
  const since = session.started || session.created;
  const subject = session.charge ? t('Project planning') : session.work.subject || (since ? formatDateTime(since) : t('Project work'));
  return { name: [project, subject].filter(Boolean).join(' · '), subject, customSubject: session.work?.subject || '', memberName: 'Chiefmate' };
}
