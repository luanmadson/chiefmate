// The app's translations. English is the source; ui/locales/<language>.json holds the other languages.
import { assistantLabels } from './assistant.js';

let labels = null;
let dictionary = {};
let current = 'en';

export async function setLanguage(code, assistant = false) {
  labels = null;
  current = code || 'en';
  dictionary = {};
  if (!current.startsWith('en')) {
    try {
      dictionary = await (await fetch(`/locales/${current}.json`, { cache: 'no-store' })).json();
    } catch {
      dictionary = {};
    }
  }
  labels = assistant ? assistantLabels(t) : null;
  document.documentElement.lang = current;
}

export const language = () => current;
export const locale = () => (current.startsWith('en') ? 'en-US' : current);

// {name:one|other}: the word for one, or the words for any other number; either may hold {name} itself.
export const CHOICE = /\{(\w+):((?:[^{}|]|\{\w+\})*)\|((?:[^{}|]|\{\w+\})*)\}/g;

// One only when it is the number 1 or the text "1": a formatted "1.000" reads as 1 to Number(), so text is not converted.
const isOne = value => (typeof value === 'string' ? value.trim() === '1' : value === 1);

/**
 * Fills a text: {name} takes values.name, and {name:one|other} picks by values.name, so a count reads
 * "1 file", "2 files" with no "(s)": '{count} {count:file|files}' with { count }. src/i18n.mjs keeps the same rule.
 */
export function fill(template, values = {}) {
  return template
    .replace(CHOICE, (match, key, one, other) => (key in values ? (isOne(values[key]) ? one : other) : match))
    .replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
}

/** t('Send'), or with values: t('On duty: {title}', { title }); a count picks its word as fill says. */
export function t(text, values = {}) {
  return fill(labels?.get(text) ?? dictionary[text] ?? text, values);
}

/**
 * Translates the page's fixed texts: data-t (the text), data-t-placeholder, data-t-title, data-t-label (aria-label) and
 * data-t-short (data-short: a short name the phone's style shows).
 */
export function translatePage(root = document) {
  for (const el of root.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of root.querySelectorAll('[data-t-placeholder]')) el.placeholder = t(el.dataset.tPlaceholder);
  for (const el of root.querySelectorAll('[data-t-title]')) el.title = t(el.dataset.tTitle);
  for (const el of root.querySelectorAll('[data-t-label]')) el.setAttribute('aria-label', t(el.dataset.tLabel));
  for (const el of root.querySelectorAll('[data-t-short]')) el.dataset.short = t(el.dataset.tShort);
}
