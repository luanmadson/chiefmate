// Translation of what you see: notifications, run notes, the logbook and pull request texts.
// English is the source. The dictionaries live in ui/locales/<language>.json and are shared with the app.
import path from 'node:path';
import { settingsLanguage } from './config.mjs';
import { readJson, ROOT } from './util.mjs';

const dictionaries = {};

/** The owner's language from the settings ("en" without one), kept for a second (src/config.mjs, settingsLanguage). */
export const language = () => settingsLanguage();

function dictionary(code) {
  if (code.startsWith('en')) return {};
  dictionaries[code] ??= readJson(path.join(ROOT, 'ui', 'locales', `${code}.json`), {});
  return dictionaries[code];
}

// A count's choice, {name:one|other}, as fill in ui/i18n.js: the same rule, kept here because some copies of the
// server run with no ui/ folder (the smoke test's).
const CHOICE = /\{(\w+):((?:[^{}|]|\{\w+\})*)\|((?:[^{}|]|\{\w+\})*)\}/g;

// One only when it is the number 1 or the text "1": a formatted "1.000" reads as 1 to Number(), so text is not converted.
const isOne = value => (typeof value === 'string' ? value.trim() === '1' : value === 1);

/** Fills a text: {name} takes values.name, {name:one|other} the first form when values.name is 1, the second otherwise. */
export function fill(template, values = {}) {
  return template
    .replace(CHOICE, (match, key, one, other) => (key in values ? (isOne(values[key]) ? one : other) : match))
    .replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
}

/** t('Ready for your review'), with values t('{title}: {result}', { title, result }), or in a given language. */
export function t(text, values = {}, lang = language()) {
  return fill(dictionary(lang)[text] ?? text, values);
}

export const locale = () => (language() === 'en' ? 'en-US' : language());

export function formatDateTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat(locale(), { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
}

export function formatDate(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat(locale(), { dateStyle: 'short' }).format(new Date(value));
}

export const formatMoney = value => new Intl.NumberFormat(locale(), { style: 'currency', currency: 'USD' }).format(value ?? 0);

export const formatNumber = value => new Intl.NumberFormat(locale()).format(value ?? 0);

export const formatPercent = value => (typeof value === 'number' ? `${Math.round(value * 100)}%` : '—');

export function formatDuration(ms) {
  if (!ms && ms !== 0) return '';
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return t('less than 1 min');
  if (minutes < 60) return t('{minutes} min', { minutes });
  return t('{hours} h {minutes} min', { hours: Math.floor(minutes / 60), minutes: String(minutes % 60).padStart(2, '0') });
}
