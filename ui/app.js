// The Chiefmate app: fetches the state every 2.5 seconds (once a minute with the tab hidden) and redraws only what changed.
import { accountReading, agenda, boardSignal, dependencies, needsTotal, noticeWindow, pullRequestLabel, queueOverview, resultLine, resultOf, runFacts, searchWords, suspendedMission, windowReading } from './workflow.js';
import { compareAdjustments } from './adjustview.js';
import { adjustmentOptions, showAdjustments } from './filepreview.js';
import { appPath, offered, onThisComputer } from './afar.js';
import { fileMoveOffer, reviewMoves } from './filemoves.js';
import { face as portrait, faceColor, faceStates, keepFaces } from './faces.js';
import { language, locale, setLanguage, t, translatePage } from './i18n.js';
import { resetLabel, spare } from './countdown.js';
import { energyControls } from './energy.js';
import { Dictation, recognizer } from './voice.js';
import { asksHtml, keepFolds, newFolds, toggleFold } from './asks.js';
import { channelHtml, flowerOf } from './channel.js';
import { consultCardHtml, crewMatches, mentionLabel, mentionListHtml, mentionQuery, mentionTarget } from './consults.js';
import {
  announce, blinkTitle, callKey, callLine, callOfLink, callsLayout, callStack, callsOf, chime, keepChoice, keepsAnswer, NOTIFY_KEY, notifyCalls, notifyState, SOUND_KEY, soundOn, waitLine,
} from './calls.js';
import { eventTone, strongest, takeMark, toneBadge, toneIcon, toneOf } from './tones.js';
import { docImage, mdTable } from './docs.js';
import { clamped, markMore, STRIPS } from './strips.js';
import { discreet, sectionBlocks, TAB_MARKS } from './tabs.js';
import { Sidebar, activeWork, activityTitle, projectActivity, shortActivity, stateWords, turnGroups } from './sidebar.js';
import { areaHead, groupBySection, optionGroups } from './sections.js';
import { closedMeanwhile, decisionChanges, decisionFacts, KIND_ICONS, kindOf, kindWord, needsLine, needsOrder, nextPlace, refOf, signsHtml } from './needs.js';
import { callOutcomes, cardOutcomes } from './outcomes.js';
import { crewLine, FOLD_DEFAULTS, isFolded, projectLine, projectsLine, readFolds, sessionsLine } from './folds.js';
import { bandLine, barWork, inBand, panelReading, PanelReader, presenceNamesWork } from './notices.js';
import { helpHtml } from './help.js';
import { archiveFold, archivedName, archivedProjects, splitArchived, standingBadge } from './archive.js';
import { choiceHtml, menuKey, profileItems } from './choose.js';
import { tableViewHtml } from './charts.js';
import { briefHtml, compareLinks, Deliveries, deliveriesProject } from './deliveries.js';
import { Instructions, instructionsAddress, instructionsHash } from './instructions.js';
import { AgentContext, historyFilter as contextHistoryFilter, rulesAddress } from './agentcontext.js';
import { Audience, audienceAddress } from './audience.js';
import { clearedFilters, NO_TRACK, RADAR_KEY, radarView, readRadarFilters, reviewTag, scoreCell, trackOf } from './radar.js';
import { IMAGE_TYPES, imageUrl, MAX_IMAGE_BYTES, MAX_IMAGES, pastedImages, resizeTo } from './images.js';
import { callableAgent, callableOf, cardActionHtml, pickArrowHtml, pickListHtml, switchTexts } from './workwith.js';
import { longPress, msgAttrs, quoteHtml, replyBarHtml, replyButtonHtml, replyOf, replyPayload } from './reply.js';
import { readingBar } from './reading.js';
import { follower, keepScroll } from './follow.js';
import { frontLine, frontMenuItems, frontNowText, frontsKey, frontTag, joinsProject, keptHtml, overlapWords, runCountText } from './fronts.js';
import { applyBase, BASE_KEY, baseOf, basesHtml } from './bases.js';
import { andList, bareTitle, icon, metaItems, projectHue, runKind, runLead, shortName, stateMark, stepsHtml, tileHtml, whenAt } from './marks.js';
import { matterGroupsHtml, matterHash, matterKey, matterList, matterMarks, matterOfHash, matterOptions, matterSentHtml, mattersHtml, matterState, showsStatus, taskRef, threadHtml } from './matters.js';

const $ = selector => document.querySelector(selector);
// The conversations and live feeds keep the reader's place (ui/follow.js; the feeds it watches are under "Scrolling").
const follow = follower({ scrollerOf: feed => scrollerOf(feed), t, typing: () => document.documentElement.classList.contains('typing') });
let state = null;
const assistant = () => state?.ui?.assistant_view === true;
const face = (agent, ...args) => assistant() ? icon(agent?.id === 'manager' ? 'anchor' : 'run') : portrait(agent, ...args);
let online = false;
let started = false;
let serverStarted = null; // when the Chiefmate that served this app started
const signatures = {};
let selectedRun = null;
let detail = null;

// The owner's local key (src/owner.mjs), kept in this browser for the app's own address: the commands that are the
// owner's carry it on this computer. The app gets it once, in a window Chiefmate opens with a pairing code.
const OWNER_KEY = 'chiefmate-owner-key';
let windowAsked = false;

async function api(route, body) {
  const owner = body && onThisComputer() ? localStorage.getItem(OWNER_KEY) : null;
  const r = await fetch(
    route,
    body
      ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-chiefmate': '1', ...(owner ? { 'x-chiefmate-owner': owner } : {}) }, body: JSON.stringify(body) }
      : { cache: 'no-store' },
  );
  return answerOf(r, owner);
}

/** An image attached in a conversation ("manager", or "session/<id>"), sent as it is: { id, size, mime }. */
async function uploadImage(conversation, blob) {
  const owner = onThisComputer() ? localStorage.getItem(OWNER_KEY) : null;
  const r = await fetch(`/api/attachments?conversation=${encodeURIComponent(conversation)}`, {
    method: 'POST', headers: { 'content-type': blob.type || 'application/octet-stream', 'x-chiefmate': '1', ...(owner ? { 'x-chiefmate-owner': owner } : {}) }, body: blob,
  });
  return answerOf(r, owner);
}

/** A file the owner returns (src/returns.mjs on the server), kept there until the message goes: { id, name, project }. */
async function uploadReturn(file) {
  const owner = onThisComputer() ? localStorage.getItem(OWNER_KEY) : null;
  const r = await fetch(`/api/returns/upload?name=${encodeURIComponent(file.name)}`, {
    method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-chiefmate': '1', ...(owner ? { 'x-chiefmate-owner': owner } : {}) }, body: file,
  });
  return answerOf(r, owner);
}

/** A command's answer: its data, or the error to show (without the owner's key here, a window to pair opens). */
async function answerOf(r, owner) {
  const data = await r.json().catch(() => ({}));
  if (r.status === 403 && data.owner) {
    // No key here, or one Chiefmate no longer has: a window with a new pairing code opens.
    if (owner) localStorage.removeItem(OWNER_KEY);
    askOwnerWindow();
    throw Object.assign(new Error(t('This is yours to do: Chiefmate is opening the app again to recognize you. Try again in the new window.')), { status: r.status, data });
  }
  if (!r.ok) throw Object.assign(new Error(data.error || t('Error {code}', { code: r.status })), { status: r.status, data });
  return data;
}

/** Asks Chiefmate for a window of the app with a pairing code, once per page, on this computer only. */
function askOwnerWindow() {
  if (windowAsked || !onThisComputer()) return;
  windowAsked = true;
  api('/api/owner/window', { section: location.hash.slice(1) }).catch(() => {});
}

/** Trades the pairing code of a window Chiefmate opened ("?pair=") for the key; without a key, asks for such a window. */
async function pairOwner() {
  if (!onThisComputer()) return;
  const code = new URLSearchParams(location.search).get('pair');
  if (!code) {
    if (!localStorage.getItem(OWNER_KEY)) askOwnerWindow();
    return;
  }
  history.replaceState(null, '', location.pathname + location.hash);
  windowAsked = true; // a window opened to pair never asks for another
  try {
    localStorage.setItem(OWNER_KEY, (await api('/api/owner/pair', { code })).key);
  } catch (error) {
    toast(error.message);
  }
}

function toast(text) {
  const box = $('#toast');
  box.textContent = text;
  box.classList.add('visible');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove('visible'), 4000);
}

/** A confirmation; "final" says, apart and in red, what can't be undone afterwards (a merge, a push). */
function confirmDialog(title, text, yes, final = '') {
  const dialog = $('#confirm');
  $('#confirm-title').textContent = title;
  $('#confirm-text').textContent = text;
  $('#confirm-final').textContent = final;
  $('#confirm-final').hidden = !final;
  $('#confirm-yes').textContent = yes ?? t('Close');
  $('#confirm button[value="no"]').hidden = yes == null;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true }));
}

// ---------- Strong confirmation: hold the button for HOLD_MS, or type the word (stop, shut down, restart, delete) ----------

const HOLD_MS = 2000;
const plainWord = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
let holdTimer = null;

function strongConfirm(title, text, yes, word) {
  const dialog = $('#strong-confirm');
  $('#strong-title').textContent = title;
  $('#strong-text').textContent = text;
  $('#strong-hold-label').textContent = t('Hold for 2 seconds: {action}', { action: yes });
  $('#strong-type-label').textContent = t('Or type {word} and confirm', { word });
  $('#strong-word').value = '';
  $('#strong-yes').textContent = yes;
  $('#strong-yes').disabled = true;
  dialog.dataset.word = plainWord(word);
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => {
    stopHold();
    resolve(dialog.returnValue === 'yes');
  }, { once: true }));
}

function startHold() {
  if (holdTimer) return;
  $('#strong-hold').classList.add('holding');
  holdTimer = setTimeout(() => {
    holdTimer = null;
    $('#strong-confirm').close('yes');
  }, HOLD_MS);
}

function stopHold() {
  clearTimeout(holdTimer);
  holdTimer = null;
  $('#strong-hold').classList.remove('holding');
}

{
  const hold = $('#strong-hold');
  const holdKey = e => e.key === ' ' || e.key === 'Enter';
  hold.addEventListener('pointerdown', event => {
    event.preventDefault();
    hold.setPointerCapture?.(event.pointerId);
    startHold();
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) hold.addEventListener(name, stopHold);
  // A long press on a phone opens no menu; a key held down counts once, from its first press.
  hold.addEventListener('contextmenu', event => event.preventDefault());
  hold.addEventListener('keydown', event => {
    if (!holdKey(event)) return;
    event.preventDefault();
    if (!event.repeat) startHold();
  });
  hold.addEventListener('keyup', event => holdKey(event) && stopHold());
  hold.addEventListener('blur', stopHold);
  const word = $('#strong-word');
  word.addEventListener('input', () => {
    $('#strong-yes').disabled = plainWord(word.value) !== $('#strong-confirm').dataset.word;
  });
  word.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!$('#strong-yes').disabled) $('#strong-confirm').close('yes');
  });
}

// ---------- Undo: "Done: <what> — Undo" for UNDO_MS after a decision (undoDecision in src/decisions.mjs) ----------

const UNDO_MS = 10_000;

/** A decision's state in words, for the undo band and the history. */
const decisionWord = code => ({
  pending: t('pending'), open: t('open'), later: t('left for later'), postponed: t('back to Planning, as Future'), approved: t('approved'), discarded: t('discarded'), dismissed: t('discarded'),
  answered: t('answered'), done: t('done'), allowed: t('allowed'), refused: t('refused'), merged: t('merged'), future: t('later'),
  triaged: t('waiting for you'), proposed: t('proposed'), todo: t('to do'), queued: t('queued'), in_progress: t('in progress'), closed: t('closed'), preview_asked: t('preview asked'), review_started: t('final review requested'),
}[code] ?? code);

/**
 * Shows the undo band for a decision on record ("id"): "Done: <action> · <title>" and Undo, in place of the toast.
 * It waits while the pointer or the focus is on it; Ctrl+Z (outside a text field) clicks its Undo.
 */
function showUndo(id, action, title = '') {
  if (!id) return;
  const bar = $('#undo-bar');
  const what = title ? `${action} · ${title}` : action;
  $('#toast').classList.remove('visible');
  bar.innerHTML = `<span class="undo-text">${esc(t('Done: {what}', { what }))}</span><button type="button" class="button small" data-undo="${esc(id)}">${esc(t('Undo'))}</button>`;
  bar.hidden = false;
  undoLater(UNDO_MS);
}

function undoLater(ms) {
  clearTimeout(showUndo.timer);
  showUndo.timer = setTimeout(() => ($('#undo-bar').hidden = true), ms);
}

{
  const bar = $('#undo-bar');
  const hold = () => clearTimeout(showUndo.timer);
  const resume = () => !bar.hidden && !bar.matches(':hover, :focus-within') && undoLater(4000);
  bar.addEventListener('pointerenter', hold);
  bar.addEventListener('focusin', hold);
  bar.addEventListener('pointerleave', resume);
  bar.addEventListener('focusout', () => setTimeout(resume));
  document.addEventListener('keydown', event => {
    if (bar.hidden || event.key.toLowerCase() !== 'z' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
    if (event.target.closest('input, textarea, select, [contenteditable]')) return;
    event.preventDefault();
    bar.querySelector('[data-undo]')?.click();
  });
}

/**
 * After a switch in the app (away mode, the focus, the usage modes, the autopilot, a hold): the band with its Undo,
 * which puts back the state before it (src/modeundo.mjs); with no Undo (nothing changed), the toast.
 */
function doneUndo(r, what, fallback = what) {
  if (r?.undo) showUndo(r.undo, what);
  else toast(fallback);
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-undo]');
  if (!button) return;
  button.disabled = true;
  button.blur(); // a list with the focus inside isn't drawn again (the board's Decide block)
  let back = null;
  try {
    back = await api('/api/undo', { id: button.dataset.undo });
    toast({ request: t('Undone: the call is open again, at the top of the page.'), plan: t('Undone: the item is back on the board as it was.'), mode: t('Undone: back to how it was before.') }[back.kind] ?? t('Undone: it is back for your decision.'));
  } catch (error) {
    toast(error.message);
  }
  // Undone or no longer possible, the band goes; the history says which.
  $('#undo-bar').hidden = true;
  await refresh();
  // From the history, the card back for a new answer is at the top of Decisions.
  if (back && button.closest('#decisions')) $('#view-decisions')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
});

// ---------- Text and formats ----------

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** A hint in one line, the rest of it behind its "?" (ui/help.js). */
const hintHelp = (line, more, options = {}) => helpHtml({ line, more, ...options }, { esc });

// A file's path in a text, which opens the viewer: absolute (C:\… or C:/…, with spaces inside `code`), or relative with
// a folder and a known extension (from the project, or from your user folder: Documents\…, ~\…), with "/" or "\", any
// letter (accents too) and an optional ":line"; inside `code`, a file's name alone too.
const FILE_EXT = 'png|jpe?g|gif|webp|svg|bmp|avif|ico|pdf|md|markdown|txt|log|csv|tsv|xlsx|xlsm|json|jsonl|ya?ml|xml|html?|css|m?js|cjs|tsx?|jsx|py|ps1|sh|toml|ini|sql|docx?|pptx?|zip';
const LINE = '(?::\\d+(?:-\\d+)?)?';
const PART = '[\\p{L}\\p{N}_@.-]+';
const REL = `(?:[.~][\\\\/])?(?:${PART}[\\\\/])+${PART}\\.(?:${FILE_EXT})${LINE}`;
const ABS_PATH = /^[A-Za-z]:[\\/](?![\\/])(?:[^<>"'`|*?\n]*[^\s<>"'`|*?])?$/;
const REL_PATH = new RegExp(`^${REL}$`, 'iu');
const NAME_PATH = new RegExp(`^${PART}\\.(?:${FILE_EXT})${LINE}$`, 'iu');
const ABS_IN_TEXT = /(^|[\s(“"'])([A-Za-z]:[\\/](?![\\/])[^\s<>"'`|*?]+)/g;
const REL_IN_TEXT = new RegExp(`(^|[\\s(“"'])(${REL})(?=$|[\\s),.;:!?”"'])`, 'giu');
const fileLink = (p, label) => `<a class="file-link" role="button" tabindex="0" data-file="${esc(p)}">${label}</a>`;

/**
 * A document's image (md() with "doc", in the viewer): from the same copy or run branch through the viewer; one on the
 * web is never loaded, only linked (nothing leaves the computer unless the owner opens it); any other scheme is plain text.
 */
function docImageHtml(alt, src, doc) {
  const where = docImage(src, doc);
  if (where?.remote) return `<a class="doc-remote" href="${esc(where.remote)}" target="_blank" rel="noopener noreferrer">${esc(t('Image on the web, not loaded: {name}', { name: alt || baseName(where.remote) }))}</a>`;
  if (!where) return `<span class="hint">[${esc(alt || src)}]</span>`;
  return `<img class="doc-image" loading="lazy" src="${esc(fileUrl('raw', where.ref))}" alt="${esc(alt)}">`;
}

/**
 * A web address in a text (already escaped), as a link. One to a file or a preview of the app written with this
 * computer's address (127.0.0.1, localhost) opens from wherever the app was opened (appPath in ui/afar.js), its path shown.
 */
function webLink(label, href) {
  const local = appPath(href.replace(/&(amp|lt|gt|quot|#39);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]));
  return local ? `<a href="${esc(local)}" target="_blank" rel="noopener">${label === href ? esc(local) : label}</a>`
    : `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
}

/** Escaped text's bare web addresses as links (webLink), a sentence's closing punctuation left out of them. */
const bareLinks = html => html.replace(/(^|[\s(])(https?:\/\/[^\s<)\u0000]+)/g, (m, before, url) => {
  const tail = url.match(/[.,;:!?]+$/)?.[0] ?? '';
  const href = url.slice(0, url.length - tail.length);
  return `${before}${webLink(href, href)}${tail}`;
});

/** Plain text with its web addresses as links: an agent's request, a call. */
const linked = s => bareLinks(esc(s));

/** A line's formatting: code, paths, links, bold; doc (a document's place in the viewer): its images too. */
function inline(s, doc = null) {
  // Code and paths first, kept aside so the rest of the formatting doesn't touch them.
  const kept = [];
  const keep = html => `\u0000${kept.push(html) - 1}\u0000`;
  const text = String(s ?? '').replace(/\u0000/g, '')
    .replace(doc ? /!\[([^\]\n]*)\]\(\s*(<[^>\n]+>|[^\s)]+)(?:\s+"[^"\n]*")?\s*\)/g : /(?!)/g, (m, alt, src) => keep(docImageHtml(alt, src, doc)))
    .replace(/`([^`]+)`/g, (m, c) => keep(ABS_PATH.test(c) || REL_PATH.test(c) || NAME_PATH.test(c) ? fileLink(c, `<code>${esc(c)}</code>`) : `<code>${esc(c)}</code>`))
    .replace(/\[([^\]\n\u0000]+)\]\((#(?:log|project)\/(?:[\w.-]|%[\da-f]{2})+)\)/gi, (_, label, href) => keep(`<a href="${esc(href)}">${esc(label)}</a>`))
    .replace(ABS_IN_TEXT, (m, before, p) => {
      const tail = p.match(/[.,;:!?)\]]+$/)?.[0] ?? '';
      const file = p.slice(0, p.length - tail.length);
      return `${before}${keep(fileLink(file, esc(file)))}${tail}`;
    })
    .replace(REL_IN_TEXT, (m, before, p) => `${before}${keep(fileLink(p, esc(p)))}`);
  // A web address never takes in a kept piece: its HTML would land inside the href.
  return bareLinks(esc(text)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)\u0000]+)\)/g, (m, label, href) => webLink(label, href)))
    .replace(/\u0000(\d+)\u0000/g, (m, i) => kept[Number(i)]);
}

/** Simple markdown: paragraphs, headings, lists, code and tables (shown as fixed text).
 * doc (a document in the viewer: its { path } or { run, file }): headings by level, tables as tables, and its images. */
function md(text, { doc = null } = {}) {
  const parts = [];
  let paragraph = [];
  let list = null;
  let code = null;
  let table = null;
  const closeParagraph = () => {
    if (paragraph.length) parts.push(`<p>${paragraph.map(l => inline(l, doc)).join('<br>')}</p>`);
    paragraph = [];
  };
  const closeList = () => {
    if (list) parts.push(`<${list.tag}>${list.items.map(i => `<li>${inline(i, doc)}</li>`).join('')}</${list.tag}>`);
    list = null;
  };
  const closeTable = () => {
    const read = table && mdTable(table);
    if (table) parts.push(docTableHtml(doc && read, doc) ?? `<pre>${esc(table.join('\n'))}</pre>${read ? tableCards(read) : ''}`);
    table = null;
  };
  for (const line of String(text ?? '').replace(/\r/g, '').split('\n')) {
    if (code) {
      if (line.startsWith('```')) {
        parts.push(`<pre>${esc(code.join('\n'))}</pre>`);
        code = null;
      } else code.push(line);
      continue;
    }
    if (line.startsWith('```')) {
      closeParagraph(); closeList(); closeTable();
      code = [];
      continue;
    }
    if (/^\s*\|/.test(line)) {
      closeParagraph(); closeList();
      (table ??= []).push(line);
      continue;
    }
    closeTable();
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      closeParagraph(); closeList();
      const level = doc ? Math.min(line.match(/^#+/)[0].length + 1, 5) : 4; // "#" -> h2 ... "####" and deeper -> h5
      parts.push(`<h${level}>${inline(heading[1], doc)}</h${level}>`);
      continue;
    }
    const item = line.match(/^\s*(?:[-*]|(\d+)[.)])\s+(.*)$/);
    if (item) {
      closeParagraph();
      const tag = item[1] ? 'ol' : 'ul';
      if (list && list.tag !== tag) closeList();
      (list ??= { tag, items: [] }).items.push(item[2]);
      continue;
    }
    if (!line.trim()) {
      closeParagraph(); closeList();
      continue;
    }
    if (/^-{3,}$/.test(line.trim())) {
      closeParagraph(); closeList();
      parts.push('<hr>');
      continue;
    }
    closeList();
    paragraph.push(line);
  }
  if (code) parts.push(`<pre>${esc(code.join('\n'))}</pre>`);
  closeParagraph(); closeList(); closeTable();
  return parts.join('');
}

/** A table of a message as cards, one per row, each value after its column's name: on phones, in the fixed text's place. */
const tableCards = table => `<div class="md-cards">${table.rows.map(r => `<div class="md-card">${r.map((c, i) => (c.trim() ? `<div><span class="md-th">${inline(table.head[i])}</span> ${inline(c)}</div>` : '')).join('')}</div>`).join('')}</div>`;

/** A document's table (mdTable in ui/docs.js) in a box of its own that scrolls sideways on a narrow screen; null: none. */
function docTableHtml(table, doc) {
  if (!table) return null;
  const cell = (tag, c, i) => `<${tag}${table.align[i] ? ` class="align-${table.align[i]}"` : ''}>${inline(c, doc)}</${tag}>`;
  return `<div class="doc-table"><table><thead><tr>${table.head.map((c, i) => cell('th', c, i)).join('')}</tr></thead><tbody>${table.rows.map(r => `<tr>${r.map((c, i) => cell('td', c, i)).join('')}</tr>`).join('')}</tbody></table></div>`;
}

const clockTime = iso => (iso ? new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : '');
const shortDate = iso =>
  iso ? new Date(iso).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '') : '—';
const percent = v => (typeof v === 'number' ? `${Math.round(v * 100)}%` : '—');
function bytes(n) {
  const mb = (n ?? 0) / 1024 ** 2;
  return mb >= 1024 ? `${(mb / 1024).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} GB` : `${Math.round(mb)} MB`;
}
// The tool a member's steps run on (Claude Code, Codex or Grok), as a mark beside its model.
const TOOL_LABELS = { claude: 'Claude', codex: 'Codex', grok: 'Grok' };
function toolTitle(a) {
  const name = TOOL_LABELS[a.tool] ?? a.tool;
  if (a.toolReason === 'expired') return t('{tool} was available until {date}: back on Claude Code', { tool: TOOL_LABELS[a.toolAsked] ?? a.toolAsked, date: a.toolUntil });
  if (a.toolReason === 'off' || a.toolReason === 'unknown') return t('{tool} is not available: on Claude Code', { tool: TOOL_LABELS[a.toolAsked] ?? a.toolAsked });
  return a.toolUntil ? t('Runs on {tool} until {date}', { tool: name, date: a.toolUntil }) : t('Runs on {tool}', { tool: name });
}
const toolBadge = a => (a?.tool ? `<span class="tool-mark" data-tool="${esc(a.tool)}" title="${esc(toolTitle(a))}">${esc(TOOL_LABELS[a.tool] ?? a.tool)}</span>` : '');
/** The tools other than Claude Code a run's crew works (or will work) on, as "on Codex". */
const runToolsLabel = r => (r?.tools ?? []).map(x => t('on {tool}', { tool: TOOL_LABELS[x] ?? x }));
// Each agent's effort (docs/effort.md): a colored mark and a picker. A change counts from the next step.
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const effortName = level => ({ low: t('effort low'), medium: t('effort medium'), high: t('effort high'), xhigh: t('effort xhigh'), max: t('effort max') })[level] ?? t('effort default');
function effortFromLabel(from, project) {
  return ({
    project: t('set for {project} only', { project: projectName(project) }),
    member: t("set in this project's crew"),
    installation: t('set for this installation'),
    agent: t("the agent's own"),
    none: t("Claude Code's default for the model"),
  })[from] ?? '';
}
const effortBadge = (level, title = '') => `<span class="effort-mark" data-effort="${esc(level ?? 'default')}"${title ? ` title="${esc(title)}"` : ''}>${esc(level ?? t('default'))}</span>`;
/** The mark and its picker for a member: chat, the manager's conversation; project, that project only. */
function effortPick(a, { project = null, chat = false } = {}) {
  const level = chat ? a.chatEffort ?? null : a.effort ?? null;
  const title = chat ? t("Effort of the conversation with you: {level}", { level: effortName(level) }) : `${effortName(level)} · ${effortFromLabel(a.effortFrom, project)}`;
  const options = [`<option value="default"${level ? '' : ' selected'}>${esc(t('default'))}</option>`, ...EFFORTS.map(e => `<option value="${e}"${e === level ? ' selected' : ''}>${esc(e)}</option>`)];
  return `<span class="effort-pick">${effortBadge(level, title)}<select class="effort-select" data-effort-member="${esc(a.id)}"${project ? ` data-effort-project="${esc(project)}"` : ''}${chat ? ' data-effort-chat="1"' : ''} aria-label="${esc(chat ? t('Change the effort of the conversation') : t('Change the effort of {agent}', { agent: t(a.name ?? a.id) }))}" title="${esc(t('Counts from the next step'))}">${options.join('')}</select></span>`;
}
/** An effort picker of this place has the focus: it is not drawn again under the owner's hand (its list would close). */
const pickingEffort = selector => !!document.activeElement?.matches?.('.effort-select') && !!$(selector)?.contains(document.activeElement);
/** A recorded effort change in one line: when, who, the member, from and to. */
function effortChangeHtml(e) {
  const who = e.by === 'manager' ? t('Manager') : t('You');
  return `<div class="effort-change"><span class="num">${shortDate(e.at)}</span> ${esc(who)}: ${esc(agentName(e.member, e.project))}${e.chat ? ` (${esc(t('conversation'))})` : ''}${e.project ? ` · ${esc(projectName(e.project))}` : ''} ${effortBadge(e.from)} → ${effortBadge(e.to)}</div>`;
}

/** A model's short name; none: the tool's own default. */
const modelLabel = a => (a.model ? shortModel(a.model) : t('default model'));

const shortModel = m =>
  String(m ?? '').replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-(\d+)$/, ' $1').replace(/^\w/, c => c.toUpperCase());

function relative(iso) {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  const format = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  if (Math.abs(minutes) < 1) return t('now');
  if (Math.abs(minutes) < 60) return format.format(minutes, 'minute');
  if (Math.abs(minutes) < 1440) return format.format(Math.round(minutes / 60), 'hour');
  return format.format(Math.round(minutes / 1440), 'day');
}

function elapsed(from, to = Date.now()) {
  if (!from) return '—';
  const minutes = Math.max(0, Math.floor((new Date(to).getTime() - new Date(from).getTime()) / 60000));
  if (minutes < 60) return t('{minutes} min', { minutes });
  return t('{hours} h {minutes} min', { hours: Math.floor(minutes / 60), minutes: String(minutes % 60).padStart(2, '0') });
}

/** A stopwatch that counts live: 4:07, 1:02:09. Marked with data-since, it is updated every second by tickClocks(). */
let skew = 0; // the server's clock minus this one, so the count matches the server's times
function stopwatch(from) {
  const s = Math.max(0, Math.floor((Date.now() + skew - new Date(from).getTime()) / 1000));
  const two = n => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
const ticking = from => (from ? `<span class="num" data-since="${esc(from)}">${stopwatch(from)}</span>` : '—');
function tickClocks() {
  for (const el of document.querySelectorAll('[data-since]')) el.textContent = stopwatch(el.dataset.since);
  // Countdowns (the computer shutting down): the seconds left, on the server's clock.
  for (const el of document.querySelectorAll('[data-until]')) el.textContent = String(Math.max(0, Math.ceil((Date.parse(el.dataset.until) - Date.now() - skew) / 1000)));
}

function runState(status) {
  switch (status) {
    case 'queued': return [t('Queued'), 'info'];
    case 'running': return [t('Running'), 'info'];
    case 'waiting': return [t('Waiting for the limit'), 'warn'];
    case 'paused': return [t('Paused'), 'warn'];
    case 'done': return [t('Done'), 'ok'];
    case 'failed': return [t('Failed'), 'error'];
    case 'canceled': return [t('Canceled'), 'neutral'];
    case 'pending': return [t('Pending'), 'neutral'];
    case 'skipped': return [t('Skipped'), 'neutral'];
    default: return [status ?? '', 'neutral'];
  }
}

/** A run's state, with "Waiting for you" while one of its steps waits for the owner. */
const runLabel = r => (r?.needsYou && ['running', 'queued', 'waiting', 'paused'].includes(r.status) ? [t('Waiting for your action'), 'warn'] : runState(r?.status));

const factsForRun = r => runFacts(r, decisionsNow(), decisionLogNow(), managerSettles);
function historyLabel(r) {
  const facts = factsForRun(r);
  if (r.status === 'done' && facts.merged && !facts.failed) return [t('Integrated'), 'ok'];
  if (facts.failed) return [r.status === 'failed' ? t('Failed') : t('Failed step'), 'error'];
  return resultOf({ ...r, merged: facts.merged, discarded: facts.discarded }, decisionsNow(), managerSettles, t) ?? runLabel(r);
}
const stateHtml = ([label, kind]) => `<span class="state state-${kind}">${esc(label)}</span>`;

/** A final summary (of a step or a run): what was done, what changes for you, and whether you are needed. */
function outcomeHtml(o) {
  if (!o) return '';
  return `<div class="outcome">
      <div><span class="label">${esc(t('What was done'))}</span>${o.done?.length ? `<ul>${o.done.map(d => `<li>${inline(d)}</li>`).join('')}</ul>` : '<p>—</p>'}</div>
      <div><span class="label">${esc(t('What changes for you'))}</span><p>${inline(o.change || '—')}</p></div>
      <div><span class="label">${esc(t('Needs you?'))}</span><p>${o.needs ? `${stateHtml([t('Yes'), 'warn'])} ${esc(o.needs)}` : esc(t('No'))}</p></div>
    </div>`;
}

/** A before and after's buttons (ui/deliveries.js compareLinks): a page or a PDF in its own tab, a README in the viewer. */
const compareButtons = (items, cls = 'button secondary') => compareLinks(items, t).map(c => (c.href
  ? `<a class="${cls}" href="${esc(c.href)}" target="_blank" rel="noopener" title="${esc(c.path ?? c.name)}">${esc(c.label)}<span class="out" aria-hidden="true">↗</span></a>`
  : `<a class="${cls} file-link" role="button" tabindex="0" title="${esc(c.path ?? c.name)}" ${c.ref.file ? `data-run-file="${esc(c.ref.file)}"` : `data-file="${esc(c.ref.path)}"`}>${esc(c.label)}</a>`)).join('');

/**
 * A delivery's card in Needs you, under its title: its brief first (src/deliveries.mjs runBrief), then what opens it,
 * in words: its pull request, its before and after, its run's full report.
 */
function deliveredHtml(c, { withBrief = true, withPr = true } = {}) {
  const brief = withBrief && c.brief?.lines?.length ? briefHtml({ brief: c.brief }, { t, esc }) : '';
  const links = [
    withPr && c.url && /^https?:\/\//i.test(c.url) ? `<a class="button secondary small" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(t('See the PR'))}<span class="out" aria-hidden="true">↗</span></a>` : '',
    compareButtons(c.compare, 'button secondary small'),
    c.run ? `<a class="button secondary small" href="#log/${encodeURIComponent(c.run)}">${esc(t('Full report'))}</a>` : '',
  ].join('');
  return `${brief}${links ? `<div class="brief-links"${c.run ? ` data-files-run="${esc(c.run)}"` : ''}>${links}</div>` : ''}`;
}

/** A run's summary, one line under its title in the lists (whole on hover). */
const summaryLine = r => (r.summary && r.summary.trim() !== r.title?.trim() ? `<span class="secondary run-line" title="${esc(r.summary)}">${esc(r.summary)}</span>` : '');

/** A run's title for a link (the planning board's items), from the runs the app knows; else its id. */
const runTitle = id => allRuns().find(r => r.id === id)?.title ?? id;

function originLabel(origin) {
  switch (origin) {
    case 'app': return t('From the app');
    case 'manager': return t('Asked by the manager');
    case 'schedule': return t('Scheduled');
    case 'schedule-late': return t('Scheduled (late)');
    case 'conflict': return t('Fix of a conflict, by Chiefmate');
    default: return origin ?? '';
  }
}

const projectName = id => state?.projects.find(p => p.id === id)?.name ?? id;
// Each project's code (src/matters.mjs), before its tasks' numbers; a task by its reference, "AP-682".
const projectCodes = () => Object.fromEntries((state?.projects ?? []).map(p => [p.id, p.code]));
const itemRef = item => taskRef(item, projectCodes());
/** A project's tile: its code in its color ("sm" in a line of text, "big" at the head of its page). */
const projectTile = (id, cls = '') => tileHtml(state?.projects.find(p => p.id === id)?.code ?? '', projectHue(id, state?.projects), esc, cls);
/** The attribute that gives a part of the page its project's color (--pc), or ''. */
const projectStyle = id => { const hue = projectHue(id, state?.projects); return hue ? ` style="--pc:${hue}"` : ''; };
/** A sentence already translated, its words escaped and each {place} given as HTML. */
const put = (said, html = {}) => esc(said).replace(/\{(\w+)\}/g, (m, k) => (k in html ? html[k] : m));
/** A task's page: "#task/<its number>". */
const taskHash = id => `#task/${encodeURIComponent(id)}`;
/** A project's section in the owner's setting project_sections (ui/sections.js), or nothing. */
const projectSection = id => state?.projects.find(p => p.id === id)?.section;

// ---------- The archive: the projects set aside (hibernated or retired, src/standing.mjs; ui/archive.js) ----------
// What is theirs leaves each screen's default view and its counts for one folded section at the screen's end.
let archivedMemo = [undefined, new Map()];
/** The projects set aside now: Map id -> { state, since, reason } (read once per state). */
const archivedNow = () => {
  const list = online ? state?.projects : null;
  if (archivedMemo[0] !== list) archivedMemo = [list, archivedProjects(list ?? [])];
  return archivedMemo[1];
};
/** Whether a project is set aside. */
const archived = id => !!id && archivedNow().has(id);
const dayDate = iso => new Date(iso).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
/** A project's badge (Hibernated, Retired) with since when and why on a tap; "plain" inside a link. Empty when active. */
const projectBadge = (id, plain = false) => standingBadge(archivedNow().get(id), { t, esc, date: dayDate, plain });
/** [active, archived] of a list, "projectOf" telling each one's project. */
const splitAside = (list, projectOf = x => x.project) => splitArchived(list, projectOf, archivedNow());
/** The screen's one folded section of what is archived (ui/archive.js); "label" where "Archived" is taken. */
const asideFold = (key, count, html, label = null) => archiveFold(key, count, html, { t, esc, label });
/** A select's section of a project: an archived one goes to the end, under "Archived" (optionGroups in ui/sections.js). */
const optionSection = id => (archived(id) ? { id: 'archived', name: t('Archived'), index: Number.MAX_SAFE_INTEGER, at: 0 } : projectSection(id));

/**
 * Draws a place again when its content changed. An answer being written ([data-reply], its text kept in replyDrafts)
 * is never replaced while it has the focus (keepsAnswer in ui/calls.js): the drawing waits for a reading after the field
 * is left, unless the field's call or card is gone or "force" (the owner's own click) redraws it, giving back the focus
 * and the cursor within the tap.
 */
function draw(selector, signature, html, { force = false } = {}) {
  if (signatures[selector] === signature) return false;
  const box = $(selector);
  const field = document.activeElement;
  const typing = field?.dataset?.reply && box.contains(field) ? { key: field.dataset.reply, start: field.selectionStart, end: field.selectionEnd } : null;
  if (typing && !force && keepsAnswer(html, typing.key)) return false;
  signatures[selector] = signature;
  // What the owner opened ([data-keep-open] details) stays open when the content is drawn again.
  const opened = [...box.querySelectorAll('details[data-keep-open][open]')].map(d => d.dataset.keepOpen);
  const faces = faceStates(box);
  box.innerHTML = html;
  keepFaces(box, faces); // the portraits keep their movement, and show a change of state
  for (const d of box.querySelectorAll('details[data-keep-open]')) if (opened.includes(d.dataset.keepOpen)) d.open = true;
  for (const area of box.querySelectorAll('[data-reply]')) fitField(area);
  const again = typing && [...box.querySelectorAll('[data-reply]')].find(x => x.dataset.reply === typing.key);
  if (again) {
    again.focus({ preventScroll: true });
    again.setSelectionRange(typing.start, typing.end);
  }
  moreSoon();
  return true;
}

// Phones (ui/strips.js): the boxes that scroll sideways say where there is more, and a long text cut to its first lines
// gets "See more" under it. Looked at after a drawing, a scroll of such a box or another width.
let moreFrame = 0;
function moreSoon() {
  moreFrame ||= requestAnimationFrame(() => {
    moreFrame = 0;
    markMore();
  });
}
document.addEventListener('scroll', event => event.target.matches?.(STRIPS) && moreSoon(), { capture: true, passive: true });
window.addEventListener('resize', moreSoon);
new MutationObserver(moreSoon).observe($('#viewer-body'), { childList: true, subtree: true });
const readWhole = new Set(); // the long texts opened whole, by key
const longText = (key, html, kind = '') => clamped(key, html, readWhole.has(key), { t, esc }, kind);
document.addEventListener('click', event => {
  const button = event.target.closest('[data-clamp]');
  if (!button) return;
  const whole = !readWhole.delete(button.dataset.clamp);
  if (whole) readWhole.add(button.dataset.clamp);
  button.previousElementSibling.classList.toggle('whole', whole);
  button.setAttribute('aria-expanded', String(whole));
  button.textContent = whole ? t('See less') : t('See more');
  if (!whole) button.previousElementSibling.scrollIntoView({ block: 'nearest' });
});

function meter(label, value, text, extra = '') {
  const v = Math.min(1, Math.max(0, value ?? 0));
  const level = v >= 0.85 ? 'critical' : v >= 0.6 ? 'high' : '';
  return `<div class="meter"><div class="meter-top"><span>${esc(label)}</span><span class="num">${esc(text)}</span></div><div class="track"><span class="${level}" style="width:${Math.round(v * 100)}%"></span></div>${extra ? `<div class="hint">${extra}</div>` : ''}</div>`;
}

/** How full a conversation's context is: a bar with the share, then the tokens and the compactions. */
function contextMeter(label, c, more = []) {
  const measured = c?.used > 0 && c.window > 0;
  const tokens = n => Number(n ?? 0).toLocaleString(locale());
  const hint = [
    measured ? t('{used} of {window} tokens', { used: tokens(c.used), window: tokens(c.window) }) : t('not measured yet'),
    t('{count} {count:compaction|compactions}', { count: c?.compactions ?? 0 }),
    ...more,
  ];
  return meter(label, measured ? c.used / c.window : 0, measured ? percent(c.used / c.window) : '—', esc(hint.join(' · ')));
}

/** When the manager's conversation renews (a summary in a new session), in words. */
function managerRenewal(c) {
  if (c.renewing) return t('writing the summary to renew it…');
  if (c.renewed && !c.used) return t('renewed {when}, with a summary', { when: relative(c.renewed) });
  return t('renews above {percent}', { percent: percent(c.renewAt) });
}

/**
 * The manager's context in one line: at the top of the Conversation on a computer, and in In progress's block on a
 * phone (whose Conversation header is one thin line); the tokens and compactions on its tip.
 */
function managerContextLine() {
  const c = online ? state?.manager.context ?? {} : null;
  if (!c) return '';
  const measured = c.used > 0 && c.window > 0;
  const tokens = n => Number(n ?? 0).toLocaleString(locale());
  const tip = [measured ? t('{used} of {window} tokens', { used: tokens(c.used), window: tokens(c.window) }) : t('not measured yet'), t('{count} {count:compaction|compactions}', { count: c.compactions ?? 0 })].join(' · ');
  return `<span title="${esc(tip)}">${esc(t('Context: Chiefmate'))} <span class="num">${measured ? percent(c.used / c.window) : '—'}</span> · ${esc(managerRenewal(c))}</span>`;
}
function drawChatContext() {
  const html = managerContextLine();
  draw('#chat-context', html, html);
}

const agentContextMeter = a => contextMeter(t('Context: {agent}', { agent: agentName(a.agent, a.project) }), a.context, [projectName(a.project)]);

// ---------- The crew ----------

const FALLBACK_MANAGER = { id: 'manager', name: 'Chiefmate', title: 'Manager', color: '#c9a45d', look: { features: 'strong', head: 'square', kit: 'cap' }, status: 'idle' };
function member(id, project) {
  const team = project ? state?.teams?.find(x => x.project === project) : null;
  return (team?.lead?.id === id ? team.lead : null)
    ?? team?.members.find(a => a.id === id)
    ?? state?.crew.find(a => a.id === id)
    ?? state?.teams?.flatMap(x => x.members).find(a => a.id === id)
    ?? (id === 'manager' ? FALLBACK_MANAGER : { id, name: id });
}
const agentName = (id, project) => (id ? t(member(id, project).name ?? id) : ''); // none: an item with no agent yet
/**
 * An agent's portrait at the start of a line, its name in the tooltip. Hidden from screen readers where the line's text
 * names the agent; "named" (a line that does not) makes the portrait say the name.
 */
const faceChip = (id, project, size = 20, { named = false } = {}) => {
  if (!id) return '';
  if (assistant()) return '';
  const name = esc(agentName(id, project));
  const a11y = named ? `role="img" aria-label="${name}"` : 'aria-hidden="true"';
  return `<span class="face-chip" title="${name}" ${a11y}>${face(member(id, project), 'still', size)}</span>`;
};
const faceState = agent => (online ? agent.status ?? 'idle' : 'offline');
const stepFace = step => ({
  running: step.review || step.role === 'review' ? 'reviewing' : step.role === 'plan' ? 'planning' : 'working', done: 'done', failed: 'failed', pending: 'queued',
})[step.status] ?? 'still';
/**
 * A step's role, said after its agent's name: the final review (skipped when the team lead's was the final one), a
 * team lead's planning, first review or final review (delegated review, with its round), or a fix it sent back.
 */
const stepRole = s => (s.review ? (s.delegated ? t('review, left to the team lead') : t('review'))
  : s.role === 'plan' ? t('planning')
    : s.role === 'review' ? (s.final ? t('final review, round {round}', { round: s.round ?? 1 }) : t('first review'))
      : s.fix ? t('fix asked by the team lead') : '');

/** Why the manager reviews a run its team lead reviewed first (ESCALATIONS in src/leads.mjs; the same words as the server's). */
const escalationText = why => ({
  lead: t('the team lead asked for it'), checks: t("the project's checks failed"), rounds: t('{count} rounds of fixes were not enough', { count: state?.leadRounds ?? 2 }),
  level: t('the run is no longer level 1'), failed: t("the team lead's review failed"), unclear: t("the team lead's review gave no clear decision"),
})[why] ?? why;

/** Who reviewed a run (reviewedBy in src/leads.mjs), in words: the team lead in a delegated review, or the manager. */
function reviewerText(r) {
  const b = r.reviewedBy;
  if (!b) return t('No review');
  const who = agentName(b.agent, r.project);
  if (b.agent === 'lead') {
    return b.delegated ? t('{lead}, final review of a level 1 run ({count} {count:round|rounds})', { lead: who, count: b.rounds }) : t('{lead}, first review only', { lead: who });
  }
  if (b.why) return t('{manager}, after {lead}: {why}', { manager: who, lead: agentName('lead', r.project), why: escalationText(b.why) });
  return b.rounds ? t('{manager}, after the first review by {lead}', { manager: who, lead: agentName('lead', r.project) }) : who;
}
/** What kind of run: a mission, a request to a project's team lead, or a one-off task. */
const kindLabel = kind => (kind === 'mission' ? t('Mission') : kind === 'ask' ? t('Request') : t('Task'));

/** Whom a step waiting its turn waits for: the agent at work on its run, or the project of the run ahead of it. */
const waitingWho = w => (w.agent ? agentName(w.agent, w.project) : projectName(w.project));

/** The attribute that opens the agent's panel on a click, for a member at work on a run. */
const opensPanel = runId => (runId ? ` data-agent-run="${esc(runId)}" title="${esc(t('Click to watch live and talk to the agent'))}"` : '');

function agentStatus(agent) {
  if (!online) return [t('Offline'), 'error'];
  switch (agent.status) {
    case 'working': return [t('Working'), 'info'];
    case 'reviewing': return [t('Reviewing'), 'info'];
    case 'planning': return [t('Planning tasks'), 'info'];
    case 'thinking': return [t('Thinking'), 'info'];
    case 'queued': return [agent.waitingFor ? t('Waiting for {who}: {task}', { who: waitingWho(agent.waitingFor), task: agent.waitingFor.task }) : t('Next in line'), 'neutral'];
    case 'waiting': return [t('Waiting for the limit'), 'warn'];
    case 'offline': return [t('Offline'), 'error'];
    default: return [agent.id === 'manager' ? t('Waiting for you') : t('Standing by'), 'ok'];
  }
}

function agentDetail(agent) {
  if (!online) return t('No connection to Chiefmate');
  switch (agent.status) {
    case 'working':
    case 'planning':
    case 'reviewing': return t('On {title}', { title: agent.run ?? '' });
    case 'thinking': return t('Answering you');
    case 'queued': return t('Next: {title}', { title: agent.run ?? '' });
    case 'waiting': return t("Waiting for the account's limit to reset");
    case 'offline': return t('Claude Code not found');
    default:
      if (!agent.last) return t('No work yet');
      return agent.last.chat ? t('Last answer {when}', { when: relative(agent.last.at) }) : t('Last work {when}', { when: relative(agent.last.at) });
  }
}

// ---------- Speech bubbles (src/speech.mjs) ----------

/** A bubble's state in words and level: working, calling you (the step waits for you), waiting, stuck or done. */
function speechState(s) {
  switch (s) {
    case 'calling': return [t('Calling you'), 'urgent'];
    case 'waiting': return [t('Waiting'), 'warn'];
    case 'stuck': return [t('Stuck'), 'error'];
    case 'done': return [t('Part done'), 'ok'];
    default: return [t('Working'), 'info'];
  }
}

/** "Name (Role)", as the bubbles' history names a member. */
function memberLabel(id, project) {
  const m = member(id, project);
  return m.title ? `${t(m.name ?? id)} (${t(m.title)})` : t(m.name ?? id);
}

/** A line's words: the agent's own, or who asked it for something ("Name (Role) asked: …"). */
function speechText(line, project) {
  if (line.by === 'manager' || line.by === 'lead') return t('{who} asked: {text}', { who: memberLabel(line.by, project), text: line.text });
  if (line.by === 'owner') return t('You asked: {text}', { text: line.text });
  return line.text;
}

/**
 * The bubble of a crew member: its line now in a run going on, its last line in a run going on where its part is done
 * (quiet), or its last line in a paused or waiting run. Null when it has nothing going on.
 */
function speechFor(agentId, project = null) {
  if (!online || !state) return null;
  const mine = r => !project || r.project === project;
  const live = going().find(r => mine(r) && r.agent === agentId && r.speech?.now);
  if (live) return { run: live, line: live.speech.now, quiet: false };
  const goingIds = new Set(going().map(r => r.id));
  for (const r of [...going(), ...(state.queue ?? [])].filter(mine)) {
    const line = (r.speech?.lines ?? []).filter(x => x.agent === agentId).at(-1);
    if (!line) continue;
    // A run in the queue is not at work: a line of it that says nothing of its state shows as waiting.
    const still = !goingIds.has(r.id) && (!line.state || line.state === 'working');
    return { run: r, line: still ? { ...line, state: 'waiting' } : line, quiet: line.state === 'done' };
  }
  return null;
}

/** The bubble: the line, its state (color and word), its time and, when Chiefmate wrote it, "automatic". A click opens the run's history. */
function speechBubble(found) {
  if (!found) return '';
  const { run, line, quiet } = found;
  const [label, level] = speechState(line.state);
  const auto = line.auto || line.by === 'auto';
  return `<button type="button" class="speech${quiet ? ' quiet' : ''}" data-level="${level}" data-speech-run="${esc(run.id)}" title="${esc(t('See what was said in this run'))}">`
    + `<span class="speech-text">${esc(speechText(line, run.project))}</span>`
    + `<span class="speech-meta">${stateHtml([label, level])}${line.at ? `<time>${clockTime(line.at)}</time>` : ''}${auto ? `<span class="speech-auto" title="${esc(t('Written by Chiefmate from what the agent is doing'))}">${esc(t('automatic'))}</span>` : ''}</span>`
    + '</button>';
}

/** The run whose speech history is open, if any. */
let speechRun = null;

function openSpeech(runId) {
  speechRun = runId;
  delete signatures['#speech-list'];
  follow.toEnd($('#speech-list')); // newest first: its top
  drawSpeechDialog();
  $('#speech-dialog').showModal();
}

/** The history of a run's speech, newest first, with the automatic line of now on top. Redrawn while open. */
function drawSpeechDialog() {
  if (!speechRun) return;
  const run = [...going(), ...(state?.queue ?? [])].find(r => r.id === speechRun);
  const lines = [...(run?.speech?.lines ?? [])].reverse();
  const now = run?.speech?.now;
  if (now?.auto && now.by === 'auto') lines.unshift({ ...now, current: true });
  // A line's state shows only when it says something new: waiting, stuck, done, or the line of now.
  const item = x => {
    const shown = x.current || (x.state && x.state !== 'working');
    const [label, level] = speechState(x.state);
    const auto = x.auto || x.by === 'auto';
    return `<li${shown ? ` data-level="${level}"` : ''}>${face(member(x.agent, run.project), 'still', 24)}<div>`
      + `<div class="speech-who"><strong>${esc(memberLabel(x.agent, run.project))}</strong>${x.at ? `<time>${clockTime(x.at)}</time>` : ''}${shown ? stateHtml([label, level]) : ''}${auto ? `<span class="speech-auto">${esc(x.current ? t('automatic, now') : t('automatic'))}</span>` : ''}</div>`
      + `<div class="speech-said">${esc(speechText(x, run.project))}</div></div></li>`;
  };
  $('#speech-run').textContent = run ? `${run.title} · ${projectName(run.project)}` : t('This run has ended: its reports are in In progress, under History.');
  const empty = run ? `<li class="hint">${esc(t('Nothing said yet.'))}</li>` : '';
  draw('#speech-list', JSON.stringify([speechRun, !!run, lines.map(x => [x.id, x.at, x.text, x.state])]), lines.map(item).join('') || empty);
}

const nextMission = () => agenda(splitAside(state.missions)[0]).scheduled[0];

/** The queue in the order it runs, as the server keeps it (the owner's moves included); a run waiting for a time says so. */
const queueOrder = () => state.queue ?? [];


/** A mission run missed while Chiefmate was off or on standby (src/schedule.mjs): "late, runs now", with when it was due. */
const lateTag = r => (r?.due ? `<span class="tag late" title="${esc(t('Due at {when}', { when: shortDate(r.due) }))}">${esc(t('Late, runs now'))}</span>` : '');

/** A run's pass past the limits in words: who allowed it, when, and the one step it lets run (src/queue.mjs, passMark). */
function passText(p) {
  const who = p.by === 'owner' ? t('Allowed by you') : p.by === 'manager' ? t('Allowed by the manager') : p.by === 'agent' ? t('Allowed by an agent') : t('Allowed before Chiefmate kept who');
  const what = p.step ? t('only step {n} runs past the limits', { n: p.step }) : t('only the step it resumes runs past the limits');
  return [who, p.at ? shortDate(p.at) : '', what].filter(Boolean).join(' · ');
}
/** A run whose agent is in a live conversation with you (src/talk.mjs), in a line of its own: white while it waits for your message. */
function liveTalkLine(r) {
  if (!r?.liveTalk) return '';
  const [words, level] = liveTalkLook(r.liveTalk.state) ?? [t('Working on the task'), 'info'];
  return `<div class="live-talk-line">${stateHtml([`${t('Live conversation')} · ${words}`, level])}</div>`;
}
/** A run going past the limits this once: its tag, the facts in its title. */
const passTag = r => (r?.pastLimits ? `<span class="tag past-limits" title="${esc(passText(r.pastLimits))}">${esc(t('Past the limits'))}</span>` : '');
/** The same facts in a line of their own, for where a title can't be read (a phone). */
const passLine = (r, tag = 'span') => (r?.pastLimits ? `<${tag} class="past-limits-why">${esc(passText(r.pastLimits))}</${tag}>` : '');

/** The runs going on now, oldest first (runs of different projects go on at the same time). */
const going = () => (online && state ? state.running ?? (state.current ? [state.current] : []) : []);
const stepLine = a => t('{title}: {agent} (step {n} of {total})', { title: a.title, agent: a.agent ? agentName(a.agent, a.project) : t('preparing'), n: a.step ?? 1, total: a.steps.length });
const toolName = tool => (tool === 'codex' ? 'Codex' : 'Claude Code');

// ---------- Navigation ----------

// A project's page is "#project/<id>", and each of its tabs "#project/<id>/<tab>"; the prompt builder is "#builder",
// or "#builder/<id>" for a project; the Crew section "#crew", or "#crew/<id>" opened on a project.
const VIEWS = ['manager', 'decisions', 'operations', 'planning', 'radar', 'missions', 'crew', 'rules', 'projects', 'deliveries', 'builder', 'log', 'audience', 'usage', 'system', 'project', 'matter', 'task', 'session', 'manager-page', 'channel'];
// The manager's page, opened from its state in the title bar: "#manager-page", and each of its tabs "#manager-page/<tab>".
const MANAGER_TABS = ['talk', 'decided', 'needs', 'queue', 'usage'];
const managerPage = () => /^#manager-page(\/|$)/.test(location.hash);
const managerTab = () => {
  const tab = managerPage() ? location.hash.split('/')[1] : null;
  return MANAGER_TABS.includes(tab) ? tab : 'talk';
};
const pageProject = () => (location.hash.startsWith('#project/') ? decodeURIComponent(location.hash.slice('#project/'.length).split('/')[0]) : null);
const PROJECT_TABS = ['overview', 'talk', 'missions', 'team', 'live', 'tasks', 'files', 'context'];
const pageTab = () => {
  const tab = location.hash.startsWith('#project/') ? location.hash.slice('#project/'.length).split('/')[1] : null;
  return PROJECT_TABS.includes(tab) ? tab : 'overview';
};
const builderHash = () => /^#builder(\/|$)/.test(location.hash);
const builderProjectOf = () => (location.hash.startsWith('#builder/') ? decodeURIComponent(location.hash.slice('#builder/'.length)) : '');
// The project the prompt builder is shown for (null: hidden).
const builderTarget = () => (builderHash() ? builderProjectOf() : null);
const crewProject = () => (location.hash.startsWith('#crew/') ? decodeURIComponent(location.hash.slice('#crew/'.length)) : null);
// "#task/<id>": a task's page, by its number on the board.
const pageTask = () => (/^#task\/\d+$/.test(location.hash) ? Number(location.hash.slice('#task/'.length)) : null);
// "#matter/<project>/<name>": a matter's page (ui/matters.js).
const pageMatter = () => matterOfHash(location.hash);
// What the page read of its matter (GET /api/matter, src/thread.mjs): { for (the page's address), name, events }; the
// rest is the state's. seen: what the state said of the matter when it was last read (read again when that changes).
// show: what a phone shows, its tasks or its conversation.
const matterPage = { data: null, loading: false, again: false, seen: '', show: 'tasks' };
// "#projects/<id>": the Projects section with that project's row opened on its processes (from its page's status line).
const computerProject = () => (location.hash.startsWith('#projects/') ? decodeURIComponent(location.hash.slice('#projects/'.length)) : null);

/**
 * The project's tabs that went (part 2 of the simpler app) keep their addresses, each opening the place its content
 * moved to: Crew the Crew section on the project, In charge the agent in charge's conversation in Live, Manager the
 * Conversation about the project, Planning the board filtered by it, Builder the Builder on it. The new address, or null.
 */
function movedAddress(hash) {
  const m = /^#project\/([^/]+)\/(crew|charge|manager|planning|builder)(?:\/.*)?$/.exec(hash);
  if (!m) return null;
  const [, key, tab] = m;
  const id = decodeURIComponent(key);
  if (tab === 'crew') return `#crew/${key}`;
  if (tab === 'manager') {
    chatAbout = id;
    return '#manager';
  }
  if (tab === 'planning') {
    planFilter.project = id;
    return '#planning';
  }
  if (tab === 'builder') return `#builder/${key}`;
  leadAsked = id; // the Live tab opens on its conversation once the state says which (drawProjectLive)
  return `#project/${key}/live`;
}
let leadAsked = null;
/** An old address is replaced by its new one in place (no step back to it); true when it was. */
function followMoved() {
  const to = movedAddress(location.hash);
  if (!to) return false;
  history.replaceState(null, '', to);
  return true;
}
// A live session's conversation: "#project/<id>/live/<session>" for a project's, "#session/<id>" for the others.
const pageSession = () => (location.hash.startsWith('#session/') ? decodeURIComponent(location.hash.slice('#session/'.length)) : null);
const pageLiveSession = () => (location.hash.startsWith('#project/') ? decodeURIComponent(location.hash.slice('#project/'.length).split('/')[2] ?? '') : '');
const pageRun = () => /^#log\/([\w-]+)$/.exec(location.hash)?.[1] ?? null;
// The sections' names as addresses too: "#needs-you" is Needs you (#decisions), "#in-progress" In progress (#operations).
const VIEW_ALIASES = { 'needs-you': 'decisions', 'in-progress': 'operations' };
const hashView = () => VIEW_ALIASES[location.hash.slice(1)] ?? location.hash.slice(1);
const channelPage = () => /^#channel(\/|$)/.test(location.hash);
const currentView = () => (channelPage() ? 'channel' : pageProject() ? 'project' : pageMatter() ? 'matter' : pageTask() != null ? 'task' : managerPage() ? 'manager-page' : pageSession() ? 'session' : pageRun() ? 'log' : builderHash() ? 'builder' : crewProject() ? 'crew' : computerProject() ? 'projects' : deliveriesProject(location.hash) || instructionsAddress(location.hash) ? 'deliveries'
  : audienceAddress(location.hash) ? 'audience' : rulesAddress(location.hash) !== undefined ? 'rules' : VIEWS.includes(hashView()) ? hashView() : 'manager');
// The deliveries' view, its counter and the card on a project's At a glance (ui/deliveries.js); its list stays out of
// the way while the section shows its Instructions tab.
const deliveries = new Deliveries({
  api, t, esc, locale, draw, toast, openFile, view: () => (instructionsAddress(location.hash) ? 'instructions' : currentView()), faceChip: (id, project) => faceChip(id, project),
  project: () => (pageProject() && pageTab() === 'overview' ? pageProject() : null),
  trail: id => workLinks(id, { page: 'deliveries' }),
  taskLink: entry => {
    const item = entry.run && planItemsNow().find(i => i.project === entry.project && i.run === entry.run);
    return item ? tidHtml(item) : '';
  },
  cardChanged: () => state && currentView() === 'project' && pageTab() === 'overview' && drawProjectPage(),
  archived: id => archived(id), projectBadge: (id, plain) => projectBadge(id, plain),
});
// The instructions' history (ui/instructions.js): Deliveries' Instructions tab, and a project's in its Context tab.
const narrowQuery = matchMedia('(max-width: 999px)'); // the list and a change open take turns on the screen
const instructionsUi = {
  api, t, esc, locale, draw, toast, openFile, agentName, projectName,
  face: (id, project, size) => face(member(id, project), faceState(member(id, project)), size),
  look: (id, project) => (id ? faceState(member(id, project || null)) : ''),
  run: id => {
    const r = [...(state?.history ?? []), ...(state?.queue ?? [])].find(x => x.id === id);
    return r ? { title: r.title, pr: r.pullRequest } : null;
  },
  phone: () => phoneQuery.matches, narrow: () => narrowQuery.matches,
};
const instructions = new Instructions(instructionsUi, {
  box: '#instructions-view', counter: '#counter-instructions', routed: true, shown: () => currentView() === 'deliveries' && !!instructionsAddress(location.hash),
});
const contextInstructions = new Instructions(instructionsUi, {
  box: '#context-instructions', get project() { return pageProject(); }, shown: () => currentView() === 'project' && pageTab() === 'context' && !!$('#context-instructions'),
});
// The Context section (ui/agentcontext.js, #rules[/<agent>]): each agent's rules in force and, below the one open, its
// changes in the instructions' history.
const agentInstructions = new Instructions(instructionsUi, {
  box: '#rules-changes',
  get agent() { return contextHistoryFilter(agentContext.key()).agent; },
  get project() { return contextHistoryFilter(agentContext.key()).project; },
  get empty() { return t("No change to this agent's instructions yet: each one shows here, with the lines that changed."); },
  shown: () => currentView() === 'rules' && !!$('#rules-changes'),
});
const agentContext = new AgentContext({
  api, t, esc, locale, draw, relative, box: '#rules-view',
  agentName: id => agentName(id, null),
  forget: selector => delete signatures[selector],
  narrow: () => narrowQuery.matches,
  shown: () => currentView() === 'rules',
  changes: () => state && agentInstructions.draw(state.instructions),
});
/** Both places of the instructions' history, and the Deliveries tab's own counter (the side nav's). */
function drawInstructions() {
  if (!state) return;
  instructions.draw(state.instructions);
  contextInstructions.draw(state.instructions);
  const n = $('#counter-deliveries')?.dataset.count ?? '';
  draw('#counter-deliveries-tab', n, n);
}
// The Audience section (ui/audience.js, #audience[/<id>]) and its card on a project's At a glance.
const audience = new Audience({
  api, t, esc, locale, draw, relative, inTime, applyFolds, box: '#audience',
  shown: () => currentView() === 'audience',
  cardProject: () => (pageProject() && pageTab() === 'overview' ? pageProject() : null),
  cardChanged: () => state && currentView() === 'project' && pageTab() === 'overview' && drawProjectPage(),
});
const touchScreen = () => matchMedia('(pointer: coarse)').matches;
const phoneQuery = matchMedia('(max-width: 600px)'); // the phone layout of ui/style.css
/** In a message field, Enter sends and Shift+Enter starts a new line; on a touch screen, Enter starts a new line and the Send button sends. */
const enterSends = event => event.key === 'Enter' && !event.shiftKey && !event.isComposing && !touchScreen();
/** The fields' hints: "Enter sends" only where there is a keyboard to press it (not on a touch screen nor a phone's layout). */
function drawPlaceholders() {
  $('#pending-search').placeholder = phoneQuery.matches ? t('Search pending items') : t('Subject, project or code');
  const touch = touchScreen() || phoneQuery.matches || (navigator.maxTouchPoints > 0 && matchMedia('(hover: none)').matches);
  $('#message').placeholder = touch ? t('Write to the manager.') : t('Write to the manager. Enter sends; Shift+Enter starts a new line.');
  // a session of a project: "@" calls someone in its crew (ui/consults.js)
  const crew = (liveChat.data?.crew ?? []).length > 0;
  const brief = phoneQuery.matches ? (assistant() ? t('Message or @function') : t('Message or @name')) : t('Write to the agent, or @ and a name.');
  $('#live-text').placeholder = crew ? (touch ? brief : t('Write to the agent, or @ and a name to ask someone in the crew. Enter sends; Shift+Enter starts a new line.'))
    : touch ? t('Write to the agent.') : t('Write to the agent. Enter sends; Shift+Enter starts a new line.');
  $('#agent-form').text.placeholder = touch ? t('Write to the agent.') : t('Write to the agent. Enter sends, Shift+Enter breaks the line.');
}
// Focus mode: the conversation alone, on the whole window (html.chat-focus). The other sections only show, on one
// thin line above it, the ones that need you, with their marks; Esc or "Leave focus" brings everything back.
const FOCUS_KEY = 'chiefmate.focus';
const focusMode = () => document.documentElement.classList.contains('chat-focus');
function setFocusMode(on) {
  document.documentElement.classList.toggle('chat-focus', on);
  $('#focus-mode').setAttribute('aria-pressed', String(on));
  try {
    if (on) localStorage.setItem(FOCUS_KEY, '1');
    else localStorage.removeItem(FOCUS_KEY);
  } catch {
    // no storage (a private window): the mode lasts until the page is reloaded
  }
  if (state) {
    drawAlerts();
    drawFocusBar();
  }
  if (on && !touchScreen()) $('#message').focus();
}
$('#focus-mode').addEventListener('click', () => setFocusMode(!focusMode()));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && focusMode() && !document.querySelector('dialog[open]') && !agentPanel.run) setFocusMode(false);
});
$('#focus-bar').addEventListener('click', event => {
  if (event.target.closest('[data-focus-leave]')) return setFocusMode(false);
  if (event.target.closest('a[href]')) setFocusMode(false); // a section that needs you: it opens, with everything back
});

// Phones: the Conversation's fixed blocks fold with one tap, each choice kept on this device (html.fold-<name>, at the
// end of ui/style.css). "top": the header (the title bar, the notices and the section's header; in focus mode, its
// line) becomes one thin line with the manager's state and the marks of what needs you. "queue": the messages waiting
// for the manager, or for a live session's agent, become one line, "N in the queue", until opened. "calls": the call
// bar, on every page, becomes one line until opened (callLine in ui/calls.js). The field to write never folds.
// Elsewhere (ui/folds.js): "project", a project's header inside its tabs; "crew:<id>", a project's crew in the Crew section;
// "steer", the Focus panel's cards; "lives", a project's list of live sessions.
const FOLDS_KEY = 'chiefmate.folds';
let folds = { ...FOLD_DEFAULTS };
try {
  folds = readFolds(JSON.parse(localStorage.getItem(FOLDS_KEY) ?? '{}'));
} catch {
  // no storage, or a value spoiled by hand: the defaults
}
function applyFolds() {
  for (const name of Object.keys(FOLD_DEFAULTS)) document.documentElement.classList.toggle(`fold-${name}`, folds[name]);
  for (const toggle of document.querySelectorAll('[data-fold]')) toggle.setAttribute('aria-expanded', String(!isFolded(folds, toggle.dataset.fold)));
}
function setFold(name, on) {
  folds[name] = on;
  try {
    localStorage.setItem(FOLDS_KEY, JSON.stringify(folds));
  } catch {
    // no storage (a private window): the choice lasts until the page is reloaded
  }
  applyFolds();
  if (state) drawAlerts();
}
applyFolds();
document.addEventListener('click', event => {
  const toggle = event.target.closest('[data-fold]');
  if (!toggle) return;
  const name = toggle.dataset.fold;
  setFold(name, !isFolded(folds, name));
  if (toggle.matches('.fold-line')) toggle.scrollIntoView({ block: 'nearest' }); // closed from the middle of its block
  // The control may go with its block: the focus moves to the one that brings it back.
  if (document.activeElement === toggle && !toggle.offsetParent) [...document.querySelectorAll(`[data-fold="${name}"]`)].find(x => x.offsetParent)?.focus();
});
/** The header is folded where the fold applies: on a phone, in the Conversation. */
const topFolded = () => folds.top && phoneQuery.matches && currentView() === 'manager';
const FOLD_UP = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 10.5 8 6l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
const FOLD_DOWN = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';

/** The places and sections that need you, with their marks (System's by each of its sections): the Conversation's own notices too, since focus mode hides its band. */
// System already supplies the task and memory marks in focus mode.
const focusSections = () => navSections().filter(x => x.mark && x.view !== 'system' && !x.a.classList.contains('assistant-link'));

/**
 * The focus mode's line: the manager's state, the sections that need you (each with its mark) and the way out. The
 * folded header's line is drawn with it, from the same state.
 */
function drawFocusBar() {
  drawChatTop();
  if (!focusMode()) return draw('#focus-bar', '', '');
  const chips = focusSections().map(x => `<a class="focus-chip" href="#${x.view}">${x.mark}<span>${esc(x.name)}</span></a>`).join('');
  const html = `<span class="focus-bar-state">${stateHtml(presence().slice(0, 2))}</span>
    <span class="focus-chips">${chips || `<span class="hint">${esc(t('Nothing needs you now.'))}</span>`}</span>
    <button type="button" class="button secondary small" data-focus-leave title="Esc"><span class="long">${esc(t('Leave focus'))}</span><span class="short">${esc(t('Leave'))}</span></button>
    <button type="button" class="button secondary small fold-button" data-fold="top" aria-label="${esc(t('Minimize the header'))}" title="${esc(t('Minimize the header'))}">${FOLD_UP}</button>`;
  // Its aria-expanded is set apart, so a fold alone doesn't redraw the line (and take the focus off its button)
  if (draw('#focus-bar', html, html)) applyFolds();
}

/**
 * The folded header's thin line: the manager's state and the marks of what the header holds that needs you (in focus
 * mode, the sections of its line; otherwise the notices of the band, which the nav's marks don't cover). Never hidden.
 */
function drawChatTop() {
  const marks = focusMode() ? focusSections().map(x => x.mark).join('') : attnMark(bandItems('manager'), t('Conversation'));
  const html = `<span class="chat-top-state">${stateHtml(presence().slice(0, 2))}</span><span class="chat-top-marks">${marks}</span>
    <span class="chat-top-toggle">${FOLD_DOWN}</span><span class="visually-hidden">${esc(t('Show the header'))}</span>`;
  draw('#chat-top', html, html);
}

let logTop = 0; // where the Log's list was, on a phone, when a run was opened from it
let previousView = null;
let boardTop = 0;
function showView() {
  if (previousView === 'planning') boardTop = $('#view-planning').scrollTop;
  if (previousView === 'manager' || previousView === 'manager-page') chatReading.leave();
  previousView = currentView();
  followMoved();
  const view = currentView();
  if (view === 'usage' && started) drawProjectCosts();
  const run = pageRun();
  if (run && selectedRun !== run) {
    selectedRun = run;
    if (state) {
      drawLog();
      refreshDetail();
    }
  }
  if (view !== 'manager' && focusMode()) setFocusMode(false);
  if (!(view === 'manager-page' && managerTab() === 'talk')) placeChat();
  if (view !== 'manager-page') giveBack();
  if (view !== 'session' && !(view === 'project' && pageTab() === 'live')) stopLive();
  if (view === 'session' && state) drawSessionPage();
  if (view === 'channel' && state) drawChannel(true);
  if (state) deliveries.draw(state.deliveries);
  // Deliveries' two tabs: the delivered work, and the changes to the instructions (#instructions)
  const tab = instructionsAddress(location.hash) ? 'instructions' : 'deliveries';
  $('#view-deliveries').classList.toggle('instructions-on', tab === 'instructions');
  for (const a of document.querySelectorAll('[data-deliveries-tab]')) {
    a.classList.toggle('active', a.dataset.deliveriesTab === tab);
    if (a.dataset.deliveriesTab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  drawInstructions();
  // In progress's two tabs: Now (#operations) and History (#log, the Log as it was, a run's page too)
  const progress = view === 'log' ? 'history' : 'now';
  for (const a of document.querySelectorAll('[data-progress-tab]')) {
    a.classList.toggle('active', a.dataset.progressTab === progress);
    if (a.dataset.progressTab === progress) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  for (const v of VIEWS) $(`#view-${v}`).classList.toggle('active', v === view);
  audience.draw();
  // in the app's language and with the agents' names: once the state is read
  if (state) agentContext.draw();
  drawActiveSection(view);
  // Another page: the call bar folds back to its first call (an answer being written keeps its draft).
  [callsOpen, callAnswer] = [false, null];
  if (phoneQuery.matches) attnOpen = false; // and, on a phone, the notices to their line
  // A run's page on a phone takes the list's place, from its top ("All runs" goes back to it).
  const log = $('#view-log');
  if (log.classList.contains('run-open') !== !!run) {
    if (run) logTop = log.scrollTop;
    log.classList.toggle('run-open', !!run);
    requestAnimationFrame(() => (log.scrollTop = run ? 0 : logTop)); // once it is on the screen
  } else log.classList.toggle('run-open', !!run);
  if (state) drawAlerts();
  if (state) drawNavProjects();
  if (state && view === 'log') drawLog();
  if (state && (view === 'decisions' || managerTab() === 'needs')) drawDecisions();
  if (view === 'decisions' && state) drawToday();
  if (view === 'projects' && state) drawProjectsList();
  moreSoon();
  // Not on a touch screen: the keyboard would cover half of it at every visit.
  if (view === 'manager' && !touchScreen()) setTimeout(() => $('#message').focus(), 0);
  drawChatAbout();
  if (view === 'crew' && state) showCrewOf(crewProject());
  else if (view !== 'crew') crewShown = null;
  if (view === 'projects' && state) showProcessesOf(computerProject());
  else if (view !== 'projects') processesShown = null;
  if (view === 'project' && state) {
    if ($('#view-project').dataset.filesProject !== pageProject()) $('#view-project').scrollTop = 0;
    if (projectPage.data?.id !== pageProject()) projectPage.data = null;
    drawProjectPage();
    refreshProjectPage();
    // The Context tab is read again each time it is opened (not on every refresh of the app).
    if (pageTab() === 'context') openProjectContext(pageProject());
  }
  if (view === 'builder' && state) {
    openBuilder(builderProjectOf());
  }
  // A matter's page: drawn from the state, its thread read again.
  if (view === 'matter' && state) {
    matterPage.seen = '';
    drawMatterPage();
  }
  if (view === 'task' && state) drawTaskPage();
  if (view === 'planning' && state) {
    drawPlanning();
    $('#view-planning').scrollTop = boardTop;
  }
  if (view === 'system' && state) drawSystem();
  if (view === 'manager-page' && state) enterManagerPage();
  else if (view !== 'manager-page') managerShown = null;
  // Coming into a project's Live tab: its conversation is brought into view, ready to write.
  const charge = view === 'project' && pageTab() === 'live' && state ? `${pageProject()}/${pageTab()}/${pageLiveSession() ?? ''}` : null;
  if (charge && charge !== chargeShown) showChargeChat();
  chargeShown = charge;
  if (state && (view === 'manager' || managerTab() === 'talk')) drawChatFilters();
}

let chargeShown = null; // the project's conversation on screen (project/tab/session), brought into view once

/**
 * A project's live conversation in view and its field focused: with the tabs above it on a wide screen; on a phone,
 * the conversation's column (its height is the visible area's) down to its field.
 */
function showChargeChat() {
  const body = $('#live-body');
  if (body.hidden || body.parentElement?.id !== 'project-live') return;
  const behavior = calm() ? 'auto' : 'smooth';
  if (phoneQuery.matches) body.querySelector('.chat-column').scrollIntoView({ block: 'end', behavior });
  else $('#project-tabs').scrollIntoView({ block: 'start', behavior });
  // Not on a touch screen: the keyboard would cover the conversation it just brought up.
  if (!touchScreen()) $('#live-text').focus({ preventScroll: true });
}

// The project the next messages to the manager are about ("About: <project>" over the Conversation's field; its ×
// takes it off): set by "Talk to the manager about it" on a project's page, or the old address of its Manager tab.
let chatAbout = null;
function drawChatAbout() {
  const id = chatAbout && state?.projects.some(p => p.id === chatAbout) ? chatAbout : null;
  const name = id ? projectName(id) : '';
  const html = id ? `<span class="about-tag"><span>${esc(t('About: {project}', { project: name }))}</span><button type="button" class="about-off" data-about-off aria-label="${esc(t('Take off the tag about {project}', { project: name }))}" title="${esc(t('Take off the tag about {project}', { project: name }))}">×</button></span>` : '';
  draw('#manager-about', html, html);
  $('#manager-about').hidden = !id;
}
$('#manager-about').addEventListener('click', event => {
  if (!event.target.closest('[data-about-off]')) return;
  chatAbout = null;
  drawChatAbout();
  $('#message').focus();
});

/** The conversation with the manager lives in the Conversation; the manager's page borrows it. home: where it goes (the Conversation when none). */
function placeChat(home = $('#view-manager')) {
  const column = $('#manager-form').closest('.chat-column');
  if (column.parentElement !== home) {
    home.append(column);
    follow.keep($('#chat')); // a box moved in the page loses its scroll: the place comes back
  }
  column.classList.toggle('in-project', home.id !== 'view-manager');
}

// ---------- The manager's page (#manager-page): its conversation and what it does across the projects ----------

// The parts of other sections the manager's page shows in place: each goes back where it was (a mark left there) when
// the page closes or another of its tabs opens. They keep their own listeners, drawn as always by their sections' code.
const lent = new Map();
function lend(selector, home) {
  const node = $(selector);
  if (!lent.has(node)) {
    const mark = document.createComment(selector);
    node.before(mark);
    lent.set(node, mark);
  }
  if (node.parentElement !== home) home.append(node);
}
/** Gives back what was lent, but the parts in "keep" (moving a part would take the focus off a field in it). */
function giveBack(keep = []) {
  for (const [node, mark] of lent) {
    if (keep.some(selector => node.matches(selector))) continue;
    mark.replaceWith(node);
    lent.delete(node);
  }
}

let managerShown = null; // the manager page's conversation on screen (its address), brought into view once
/** The manager's page drawn; coming into its conversation (from another page, or at the first reading), it is brought into view. */
function enterManagerPage() {
  drawManagerPage();
  const talk = managerTab() === 'talk' ? location.hash : null;
  if (talk && talk !== managerShown) showManagerTalk();
  managerShown = talk;
}
/** Coming into the manager page's conversation: on a phone, its column down to the field; elsewhere, the field focused. */
function showManagerTalk() {
  const column = $('#manager-form').closest('.chat-column');
  if (column.parentElement !== $('#mpage-talk')) return;
  if (phoneQuery.matches) column.scrollIntoView({ block: 'end', behavior: calm() ? 'auto' : 'smooth' });
  if (!touchScreen()) $('#message').focus({ preventScroll: true });
}

/** What the manager decided without the owner, from the record of decisions (src/decisions.mjs): newest first. */
const managerDecisions = () => decisionLogNow().filter(e => e.by !== 'owner');

/**
 * The manager's page, in a project page's shape: who it is and how it is, then its tabs. The conversation (the
 * Conversation's own, borrowed: placeChat), what it decided by itself, what waits for the owner (the Needs you cards), the queue of
 * every project and the accounts' usage.
 */
function drawManagerPage() {
  if (!state || !managerPage()) return;
  const manager = member('manager');
  const [text, kind, look] = presence();
  const title = `${face(manager, look, 72, `${t(manager.name)}: ${text}`)}<div><h1>${esc(t('Manager'))}</h1>
    <p>${esc(t('{name} talks with you, hands the work out across the projects and reports back.', { name: t(manager.name) }))}</p></div>`;
  draw('#mpage-title', JSON.stringify([online, look, manager.name, manager.look, manager.color, language()]), title);
  const needs = needsItems().length;
  const queued = queuedCount();
  const runs = going().length;
  const status = [
    `<span class="project-status-run">${stateHtml([text, kind])}</span>`,
    `<span>${esc(t('Model'))} <span class="num">${esc(shortModel(manager.model))}</span></span>`,
    runs ? `<span>${esc(t('{count} running', { count: runs }))}</span>` : '',
  ].filter(Boolean).join('<span class="sep" aria-hidden="true">·</span>');
  draw('#mpage-status', status, status);
  const decided = managerDecisions();
  const tab = managerTab();
  const count = n => (n ? ` <span class="counter">${n}</span>` : '');
  const tabs = [['talk', t('Conversation')], ['decided', t('Decided by itself'), decided.length], ['needs', t('Needs you'), needs], ['queue', t('Queue'), queued], ['usage', t('Accounts and usage')]]
    .map(([key, label, n]) => `<a href="#manager-page${key === 'talk' ? '' : `/${key}`}" class="tab${key === tab ? ' active' : ''}"${key === tab ? ' aria-current="page"' : ''}>${esc(label)}${count(n)}</a>`).join('');
  if (draw('#mpage-tabs', tabs, tabs)) {
    const strip = $('#mpage-tabs');
    const open = strip.querySelector('.active');
    if (open) strip.scrollLeft = open.offsetLeft - strip.offsetLeft - (strip.clientWidth - open.offsetWidth) / 2;
  }
  for (const key of MANAGER_TABS) $(`#mpage-${key}`).hidden = key !== tab;
  giveBack({ needs: ['#needs-line', '#decisions'], usage: ['#usage'] }[tab] ?? []);
  if (tab === 'talk') {
    placeChat($('#mpage-talk'));
    drawChat();
  } else placeChat();
  if (tab === 'decided') {
    const html = `<p class="hint">${esc(t('What was settled without you in the last day, by the manager, the autopilot or Chiefmate itself, newest first. What has had no effect yet can still be undone.'))}</p>
      ${decided.length ? `<ol class="mpage-decided">${decided.map(historyRowHtml).join('')}</ol>` : `<div class="panel empty">${esc(t('Nothing was settled without you in the last day.'))}</div>`}`;
    draw('#mpage-decided', JSON.stringify([decided, language()]), html);
  } else if (tab === 'needs') {
    lend('#needs-line', $('#mpage-needs'));
    lend('#decisions', $('#mpage-needs'));
  } else if (tab === 'queue') {
    drawQueue();
  } else if (tab === 'usage') {
    lend('#usage', $('#mpage-usage'));
  }
}
window.addEventListener('hashchange', showView);
// On the desktop the assistant has shortcuts to some of System's sections.
function drawActiveSection(view) {
  const shortcut = view === 'log' ? 'operations' : view;
  const section = assistant() && !phoneQuery.matches && ['operations', 'crew', 'planning', 'deliveries'].includes(shortcut) ? shortcut : navHome(view);
  for (const a of document.querySelectorAll('.nav a[data-view]')) {
    const current = a.dataset.view === section;
    a.classList.toggle('active', current);
    if (current) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  }
}

phoneQuery.addEventListener('change', () => {
  drawPlaceholders();
  if (state) {
    const view = currentView();
    controlsOpen(false);
    drawActiveSection(view);
    if (view === 'project') drawProjectPage();
    if (view === 'decisions') drawToday();
    drawAlerts();
    drawPresence();
    drawStatusbar();
    drawChatQueue(); // its head folds only on a phone
    drawLive(); // its queue's too
  }
});

/** A project's name that opens its page; any other name (an old board's project, a library) stays plain text. */
const projectLink = (id, label = projectName(id)) =>
  state?.projects.some(p => p.id === id) ? `<a class="project-link" href="#project/${encodeURIComponent(id)}" title="${esc(t("Open the project's page"))}">${esc(label)}</a>` : esc(label);

// ---------- A project's state in words (src/pulse.mjs): the menu's rows, the Projects page and its own page ----------

/**
 * A project's tab in words: [the mark, the short word on the tab, the whole sentence for its label and title]. The mark
 * shows the work going on (an agent working, the owner's turn) even when something also waits for the owner, whose
 * count the tab shows apart.
 */
function projectCount(needs) {
  const total = t('{count} pending for you', { count: needsTotal(needs) });
  return needs?.quiet ? `${total} · ${t('{count} highlighted', { count: needs.count })}` : total;
}

function tabLook(p) {
  const a = projectActivity(state, p);
  const labels = shortActivity(p, a, t).map(([, word]) => word);
  const mark = a.counts.active ? 'working' : a.counts.owner ? 'yours' : p.needs.count ? 'needs'
    : a.queue.length ? 'queued' : p.hold || a.counts.paused ? 'paused' : 'idle';
  if (p.needs.urgent) labels.unshift(t('Urgent'));
  const word = labels.join(' · ') || (p.needs.count ? t('Needs you') : t('Idle'));
  const sentence = [p.name, word, activityTitle(a, t), ...discreet(p, t).map(([text]) => text)].filter(Boolean).join(' · ');
  return [mark, word, sentence];
}

// ---------- Fixed parts: presence, counters and the status bar ----------

/** The manager's presence in words: [text, kind, the face's look]. */
function presence() {
  let text, kind, look;
  if (!online) [text, kind, look] = [t('No connection to Chiefmate'), 'error', 'offline'];
  // beside the focus line, which names the work, only the state (ui/notices.js)
  else if (going().length && !presenceNamesWork({ focus: focusMode(), phone: phoneQuery.matches })) [text, kind, look] = [t('On duty'), 'info', 'working'];
  else if (going().length > 1) [text, kind, look] = [t('On duty: {count} runs at once', { count: going().length }), 'info', 'working'];
  else if (going().length) [text, kind, look] = [t('On duty: {title}', { title: going()[0].title }), 'info', 'working'];
  else if (state.manager.responding) [text, kind, look] = [t('Thinking…'), 'info', 'thinking'];
  else [text, kind, look] = [t('Online · waiting for you'), 'ok', 'idle'];
  return [text, kind, look];
}

/** The manager's state in the title bar, which opens its page (what it decided by itself, its queue, its usage). */
function drawPresence() {
  const [text, kind, look] = presence();
  $('#presence').setAttribute('aria-label', text);
  $('#presence').dataset.status = kind;
  const label = phoneQuery.matches && kind === 'ok' ? t('Online') : text;
  const html = `${face(member('manager'), look, 28, text)}${stateHtml([label, kind])}`;
  draw('#presence', html, html);
  $('#presence').title = `${t('Manager')}: ${text}`;
}

// ---------- Message boxes (src/messagebox.mjs, ui/channel.js) ----------

/** The flower in the title bar: hidden with no box; it blinks while a message is new (the style's .flower[data-new]). */
function drawFlower() {
  const link = $('#channel-flower');
  const f = flowerOf(online ? state?.channels : [], { t, esc });
  link.hidden = f.hidden;
  if (f.hidden) return;
  draw('#channel-flower', f.html, f.html);
  link.href = f.href;
  link.title = f.title;
  link.setAttribute('aria-label', f.title);
  link.toggleAttribute('data-new', f.unread > 0);
  link.toggleAttribute('data-failing', f.failing);
}

// The conversations as last read (/api/channels), the summary they were read for, and the project shown ("" for all).
const channelView = { boxes: null, key: '', project: '', reading: false };

/** The box on screen: "#channel/<box>", else the one with something new, else the first. */
function channelShown() {
  const summary = state?.channels ?? [];
  const asked = decodeURIComponent(location.hash.split('/')[1] ?? '');
  return summary.find(b => b.id === asked) ?? summary.find(b => b.unread) ?? summary[0] ?? null;
}

// The projects filter of the conversation (when it speaks of more than one).
document.addEventListener('click', event => {
  const chip = event.target.closest('[data-channel-project]');
  if (!chip) return;
  channelView.project = chip.dataset.channelProject;
  drawChannel();
});

/** The conversation page: read again when a message came or went (the summary changed); what is new is then seen. */
async function drawChannel(force = false) {
  const summary = state?.channels ?? [];
  const key = JSON.stringify(summary.map(b => [b.id, b.last, b.failing]));
  if ((force || !channelView.boxes || channelView.key !== key) && !channelView.reading) {
    channelView.reading = true;
    try {
      channelView.boxes = (await api('/api/channels')).boxes;
      channelView.key = key;
    } catch {
      return;
    } finally {
      channelView.reading = false;
    }
  }
  const shown = channelShown();
  const box = channelView.boxes?.find(b => b.id === shown?.id) ?? null;
  $('#channel-title').textContent = box ? t('Channel with {name}', { name: box.name }) : t('Messages from outside');
  $('#channel-about').textContent = box ? t('What {name} wrote and what the manager sent, oldest first. Only the manager writes here: tell it what to say.', { name: box.name }) : '';
  const tabs = $('#channel-boxes');
  tabs.hidden = summary.length < 2;
  if (!tabs.hidden) draw('#channel-boxes', JSON.stringify([summary, shown?.id]), summary.map(b => `<a href="#channel/${encodeURIComponent(b.id)}" class="tab${b.id === shown?.id ? ' active' : ''}"${b.id === shown?.id ? ' aria-current="page"' : ''}>${esc(b.name)}${b.unread ? ` <span class="count">${b.unread}</span>` : ''}</a>`).join(''));
  const day = iso => new Date(iso).toLocaleDateString(locale(), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
  const html = channelHtml(box, { t, esc, projectName, time: clockTime, day, manager: t(member('manager').name), project: channelView.project });
  const list = $('#channel-body');
  const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
  if (draw('#channel-body', JSON.stringify([box, channelView.project, language()]), html) && (atEnd || force)) list.scrollTop = list.scrollHeight;
  // Seen: only with the page in front of the owner.
  if (shown?.unread && currentView() === 'channel' && document.visibilityState === 'visible') {
    api('/api/channels/seen', { box: shown.id }).then(() => refresh()).catch(() => {});
  }
}

// One copy of each control, in a disclosure on the phone.
const controlsButton = $('#phone-controls');
const controlsOpen = on => controlsButton.setAttribute('aria-expanded', String(on));
controlsButton.addEventListener('click', () => controlsOpen(controlsButton.getAttribute('aria-expanded') !== 'true'));
document.addEventListener('click', e => {
  if (!controlsButton.contains(e.target)) controlsOpen(false);
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || controlsButton.getAttribute('aria-expanded') !== 'true') return;
  e.preventDefault();
  controlsOpen(false);
  controlsButton.focus();
}, true);

// ---------- Away mode (src/news.mjs) ----------

let pendingAwayPace = null; // the mode being saved from the notice's selector

/** The away button and, while away, the notice with the autopilot's pace and a selector to change it. */
function drawAway() {
  const button = $('#away');
  const notice = $('#away-notice');
  const away = state?.away;
  const autopilot = state?.autopilot;
  button.hidden = !online;
  notice.hidden = !online || !away || !autopilot;
  if (!online) return;
  const since = $('#away-since');
  const sinceText = away ? t('Since {time}', { time: clockTime(away.since) }) : '';
  const help = !away ? t('Stepping away? The team keeps working as configured, and the manager summarizes notices that can wait when you return.')
    : away.by === 'energy' ? t('Away since {time}, turned on with energy saving. Notices that can wait are held ({count} so far). Using the app again, or turning energy saving off, brings you back with a summary from the manager.', { time: clockTime(away.since), count: away.held })
      : away.by === 'manager' ? t('Away since {time}, turned on by the manager at your request. Notices that can wait are held ({count} so far). Click when you are back, or tell the manager, to get a summary.', { time: clockTime(away.since), count: away.held })
      : t('Away since {time}. Notices that can wait are held ({count} so far). Click when you are back to get a summary from the manager.', { time: clockTime(away.since), count: away.held });
  button.setAttribute('aria-pressed', String(!!away));
  // the name stays when narrow screens show the icon only
  button.setAttribute('aria-label', away ? `${t('Away mode')} · ${sinceText}` : t('Away mode'));
  button.title = help;
  since.hidden = !away;
  since.textContent = sinceText;
  if (notice.hidden) return;
  $('#away-pace-label').textContent = autopilot.enabled ? t('Autopilot pace') : t('Autopilot pace (off)');
  const custom = $('#away-custom-pace');
  custom.hidden = autopilot.mode !== 'custom';
  if (!custom.hidden) custom.textContent = t('Custom target {target}', { target: percent(autopilot.week_pace) });
  const pace = pendingAwayPace ?? autopilot.mode;
  const select = $('#away-pace');
  if (select.value !== pace) select.value = pace;
}

$('#away').addEventListener('click', async () => {
  const on = !state?.away;
  const button = $('#away');
  button.disabled = true;
  try {
    const r = await api('/api/away', { on });
    if (on) doneUndo(r, t('Away mode on'), t('You are away. The team keeps working as configured, and the manager holds notices for your return.'));
    else {
      doneUndo(r, t("Away mode off: you're back"), t('Welcome back: the manager is writing the summary of the time away.'));
      location.hash = '#manager';
    }
    await refresh();
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});

// Back by using the app: the away mode energy saving turned on ends with a press or a key after
// RETURN_GAP_MS without any on this page (the page reading by itself is no use). The click that turned it on and the
// ones right after it are the same sitting; the button's own away waits for its click (backOnUse in src/news.mjs).
const RETURN_GAP_MS = 5 * 60_000;
let lastUse = 0;
let returning = false;
async function usedApp(event) {
  const at = Date.now();
  const gap = at - lastUse;
  lastUse = at;
  // the away button itself says "I'm back" with its own click
  if (event?.target?.closest?.('#away')) return;
  if (!online || state?.away?.by !== 'energy' || returning || gap < RETURN_GAP_MS) return;
  returning = true;
  try {
    const r = await api('/api/away', { on: false, use: true });
    if (!r?.back) return;
    doneUndo(r, t("Away mode off: you're back"), t('Welcome back: the manager is writing the summary of the time away.'));
    await refresh();
  } catch {
    // a lost connection: the next use tries again
    lastUse = 0;
  } finally {
    returning = false;
  }
}
for (const type of ['pointerdown', 'keydown']) globalThis.document?.addEventListener(type, usedApp, { capture: true, passive: true });

$('#away-pace').addEventListener('change', async event => {
  if (pendingAwayPace) {
    event.target.value = pendingAwayPace;
    return;
  }
  pendingAwayPace = event.target.value;
  try {
    // "Spend all" asks first; refused, the list shows the pace in force again (drawAway)
    await setAutopilotMode(pendingAwayPace);
    await refresh();
  } catch (error) {
    toast(error.message);
  } finally {
    pendingAwayPace = null;
    drawAway();
  }
});

// ---------- Power modes (src/power.mjs): standby, stop Chiefmate, shut the computer down ----------

// The power symbol in line art.
const POWER_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8v6M4.6 4.2a5 5 0 1 0 6.8 0" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="square"/></svg>';

// The last mode seen: once Chiefmate has stopped, the top says "Off" instead of only "no connection".
let lastPower = null;

/** The mode at the top, always visible: [label, kind, the one-click action's html]. */
function powerLook() {
  const p = online ? state.power ?? { mode: 'on' } : null;
  if (p) lastPower = p;
  if (!p) return lastPower?.mode === 'stopping' ? [t('Off'), 'neutral', ''] : null;
  if (p.mode === 'standby') return [t('On standby'), 'warn', `<button type="button" class="button small" data-power="on">${esc(t('Resume'))}</button>`];
  if (p.mode === 'stopping') {
    const cancel = p.stage === 'closing' ? '' : `<button type="button" class="button danger small" data-power="cancel">${esc(t('Cancel'))}</button>`;
    const label = p.stage === 'countdown'
      ? `${p.target === 'reboot' ? t('Restarting') : t('Shutting down')} · <span class="num" data-until="${esc(p.countdownUntil)}"></span> s`
      : esc(p.target === 'reboot' ? t('Restarting…') : p.target === 'shutdown' ? t('Shutting down…') : t('Stopping…'));
    return [label, 'error', cancel, true];
  }
  return [t('On'), 'ok', ''];
}

function drawPower() {
  const look = powerLook();
  $('.titlebar').classList.toggle('power-alert', !!look && look[1] !== 'ok');
  const box = $('#power');
  box.hidden = !look;
  if (!look) return;
  const [label, kind, action, html] = look;
  const help = t('Power: standby, stop Chiefmate or shut the computer down');
  const chip = `<button type="button" class="power-chip" data-power-open title="${esc(help)}" aria-label="${esc(help)}">${POWER_ICON}<span class="state state-${kind}">${html ? label : esc(label)}</span></button>`;
  if (draw('#power', JSON.stringify([label, kind, action]), chip + action)) tickClocks();
}

/** What each mode does, in one line, and its confirmation. */
const POWER_MODES = () => ({
  standby: { title: t('Standby'), line: t('Nothing new starts; what is running pauses at a safe point; live sessions go on.'), yes: t('Go on standby') },
  on: { title: t('Back on'), line: t('The queue goes on, the paused runs first; each mission missed meanwhile runs once.'), yes: t('Turn back on') },
  stop: { title: t('Stop Chiefmate'), line: t("Pauses everything at a safe point, closes the crew's browsers and ends Chiefmate; the next start resumes the work."), yes: t('Stop Chiefmate') },
  shutdown: { title: t('Shut the computer down'), line: t('As stopping Chiefmate, then Windows shuts down after a 60-second countdown you can cancel.'), yes: t('Shut down') },
});

function openPowerDialog() {
  const p = state?.power ?? { mode: 'on' };
  const modes = POWER_MODES();
  const ids = p.mode === 'standby' ? ['on', 'stop', 'shutdown'] : ['standby', 'stop', 'shutdown'];
  const now = p.mode === 'standby' ? t('On standby since {time}: nothing new starts.', { time: clockTime(p.since) })
    : p.mode === 'stopping' ? t('Chiefmate is stopping: cancel it at the top.') : t('On: the queue, the missions and the autopilot work as usual.');
  $('#power-now').textContent = now;
  $('#power-modes').innerHTML = ids.map(id => `<button type="button" class="power-mode${id === 'shutdown' ? ' danger' : ''}" data-power="${id}"${p.mode === 'stopping' ? ' disabled' : ''}>
      <strong>${esc(modes[id].title)}</strong><span>${esc(modes[id].line)}</span></button>`).join('');
  $('#power-dialog').showModal();
}

/** The confirmation of a mode, with what the owner should know first (runs, live sessions, changes not saved). */
async function confirmPower(action) {
  const mode = POWER_MODES()[action];
  const notSent = $('#message').value.trim() !== '' || $('#agent-form').text.value.trim() !== '';
  let preview = { runs: [], sessions: [], unsaved: [] };
  try {
    preview = await api('/api/power', { action: 'preview' });
  } catch (error) {
    toast(error.message);
    return false;
  }
  const lines = [mode.line];
  if (preview.runs.length) lines.push(t('Pause at a safe point: {runs}.', { runs: preview.runs.map(r => r.title).join('; ') }));
  if (['stop', 'shutdown'].includes(action)) {
    if (preview.sessions.length) {
      lines.push(action === 'shutdown'
        ? t('Live sessions open: {names}. Their turns pause; a session in its own window ends with the computer.', { names: preview.sessions.map(s => s.name).join('; ') })
        : t('Live sessions open: {names}. Their turns pause and carry on at the next start.', { names: preview.sessions.map(s => s.name).join('; ') }));
    }
    if (preview.unsaved.length) lines.push(t('Changes not committed: {folders}.', { folders: preview.unsaved.map(u => t('{folder} ({count} {count:file|files})', { folder: u.folder, count: u.files })).join('; ') }));
    if (notSent) lines.push(t('There is text not sent in the app: it will be lost.'));
  }
  // Stopping Chiefmate and shutting down take a strong confirmation: no accidental click.
  if (['stop', 'shutdown'].includes(action)) return strongConfirm(mode.title, lines.join('\n\n'), mode.yes, t('SHUT DOWN'));
  return confirmDialog(mode.title, lines.join('\n\n'), mode.yes);
}

async function setPower(action) {
  if (!['on', 'cancel'].includes(action) && !(await confirmPower(action))) return;
  try {
    const p = await api('/api/power', { action });
    if (action === 'standby') toast(t('On standby: nothing new starts until you resume.'));
    else if (action === 'on') toast(t('Back on: the queue goes on.'));
    else if (action === 'cancel') toast(p.mode === 'on' ? t('Canceled: the paused work goes on.') : t('Canceled: still on standby.'));
    else toast(action === 'shutdown' ? t('Shutting down: the work pauses at a safe point, then the countdown starts.') : t('Stopping: the work pauses at a safe point, then Chiefmate ends.'));
    refresh();
  } catch (error) {
    toast(error.message);
  }
}

document.addEventListener('click', event => {
  if (event.target.closest('[data-power-open]')) return openPowerDialog();
  const button = event.target.closest('[data-power]');
  if (!button || button.disabled) return;
  if (button.closest('#power-dialog')) $('#power-dialog').close();
  setPower(button.dataset.power);
});

// ---------- Energy saving (ui/energy.js; src/energy.mjs on the server): the button, its panel and the countdown's notice ----------

const energyUi = energyControls({
  $, api, draw, toast, esc, t, clockTime, shortDate,
  refresh: () => refresh(), tick: () => tickClocks(), state: () => state, online: () => online, here: () => onThisComputer(), skew: () => skew,
});

/** The project in focus: the run going on now, else the next one in the queue. */
function drawFocus() {
  const f = online ? state.focus : null;
  const live = online && !f ? turnGroups([], activityNow().sessions).working : [];
  $('#focus').classList.toggle('idle-focus', !f && !live.length && !(online && steerMode()));
  // the owner's focus (src/steer.mjs), when it holds a project: a mark that opens the Focus panel
  const label = `<span class="label">${esc(t('Focus'))}</span>${online ? steerChip() : ''}`;
  // A run going on in focus: a click opens the panel of its agent at work.
  if (f?.state === 'running') $('#focus').dataset.agentRun = f.run;
  else delete $('#focus').dataset.agentRun;
  if (live.length) {
    const { session } = live[0];
    const name = projectName(session.project) || t('No project');
    const subject = session.subject || session.name || t('Live conversation');
    const detail = [t('Live conversation'), TOOL_LABELS[session.tool] ?? session.tool,
      session.turn?.since && t('started {when}', { when: clockTime(session.turn.since) }),
      live.length > 1 && t('and {count} more', { count: live.length - 1 })].filter(Boolean).join(' · ');
    const html = `${label}<span class="focus-project">${projectLink(session.project, name)}</span>
      <a class="focus-title" href="${esc(sessionHash(session))}">${esc(subject)}</a><span class="focus-detail">${esc(detail)}</span>`;
    $('#focus').title = [name, subject, detail].join(' · ');
    draw('#focus', html, html);
    return;
  }
  if (!f) {
    // with the owner's focus on, "no project in focus" would contradict its mark: nothing runs, that's all
    const text = online ? (steerMode() ? t('Nothing running') : t('No project in focus')) : '—';
    const html = `${label}<span class="focus-none">${esc(text)}</span>`;
    $('#focus').title = text;
    draw('#focus', html, html);
    return;
  }
  const running = f.state === 'running';
  const title = running ? f.title : t('Next in the queue');
  const parts = [];
  if (running) {
    const run = going().find(r => r.id === f.run);
    if (run?.steps?.length > 1) parts.push(t('step {n} of {total}', { n: run.step ?? 1, total: run.steps.length }));
    if (f.doing) parts.push(f.doing);
    parts.push(t('for {time}', { time: elapsed(f.since) }), f.agent ? agentName(f.agent, f.project) : t('preparing'), kindLabel(f.kind));
  } else {
    parts.push(f.title, kindLabel(f.kind));
    if (f.agent) parts.push(agentName(f.agent, f.project));
    if (f.notBefore && new Date(f.notBefore).getTime() > Date.now()) parts.push(t('not before {when}', { when: shortDate(f.notBefore) }));
  }
  const others = f.others ?? [];
  if (others.length) parts.push(t('and {count} more: {list}', { count: others.length, list: others.map(o => o.projectName).join(', ') }));
  const html = `${label}<span class="focus-project">${projectLink(f.project, f.projectName)}</span>
    <span class="focus-title">${esc(title)}</span><span class="focus-detail">${parts.map(esc).join(' · ')}</span>`;
  $('#focus').title = [f.projectName, title, ...parts, f.summary].filter(Boolean).join(' · ');
  draw('#focus', html, html);
}

// ---------- The owner's focus (src/steer.mjs): the Focus panel at the top of Operations ----------

// The "Focus on…" picker (open, and the projects ticked) and the "until when" choice for the next change.
const steerPick = { open: false, chosen: new Set() };
let steerUntil = '';

/** The mode in a few words, for the mark at the top; none with no restriction. */
function steerMode(s = state?.steer) {
  if (!s) return null;
  const names = ids => ids.map(projectName).join(', ');
  if (s.mode === 'paused-all') return { text: t('Everything paused'), level: 'warn' };
  if (s.mode === 'focus') return { text: s.only.length ? t('Only {list}', { list: names(s.only) }) : t('Nothing starts'), level: 'accent' };
  if (s.paused.length) return { text: t('{count} paused', { count: s.paused.length }), level: 'warn' };
  return null;
}

$('#focus').addEventListener('click', event => {
  if (!event.target.closest('.steer-chip')) return;
  $('.focus-controls').open = true;
  requestAnimationFrame(() => $('#view-operations').scrollTop = 0);
});

function steerChip() {
  const m = steerMode();
  return m ? `<a class="steer-chip state-${m.level}" href="#operations" title="${esc(state.steer.line)}">${esc(m.text)}</a>` : '';
}

// Before 8:00 the next 8:00 is today's: a choice made after midnight lasts the night, not a day more.
const beforeEight = () => new Date().getHours() < 8;

/** When a change ends by itself: in 1, 2 or 4 hours, or at the next 8:00. */
function steerUntilIso(choice = steerUntil) {
  if (!choice) return null;
  const d = new Date();
  if (choice === 'at8') {
    if (!beforeEight()) d.setDate(d.getDate() + 1);
    d.setHours(8, 0, 0, 0);
    return d.toISOString();
  }
  return new Date(d.getTime() + Number(choice) * 3600_000).toISOString();
}

/** A project's activity: who works there now, its live sessions open (its pulse), its queue and its memory. */
function steerActivity(id) {
  const runs = going().filter(a => a.project === id);
  const queued = (state.queue ?? []).filter(r => r.project === id).length;
  const machine = state.computer?.projects.find(p => p.id === id);
  const live = liveOf(id);
  return { runs, queued, live, ram: machine?.ram ?? 0, session: live.length > 0 || !!machine?.session, measured: !!state.computer?.supported };
}

/** The card's state, in words and color: working (the crew, or an agent's turn live), your turn live, paused by you, waiting for the focus, queued or stopped. */
function steerState(p, act) {
  if (act.runs.length || act.live.some(agentsTurn)) return [t('Working now'), 'ok', 'working'];
  if (act.live.some(s => s.turn === 'owner')) return [t('Your turn'), 'accent', 'live'];
  if (act.live.length) return [t('Live session'), 'accent', 'live'];
  if (p.hold === 'hibernated' || p.hold === 'retired') return [t(p.hold === 'retired' ? 'Retired' : 'Hibernated'), 'neutral', 'paused']; // set aside (src/standing.mjs)
  if (p.hold === 'paused') return [t('Paused by you'), 'warn', 'paused'];
  if (p.hold === 'all') return [t('Paused: everything is paused'), 'warn', 'paused'];
  if (p.hold === 'focus') return [t('Waiting for the focus to end'), 'neutral', 'waiting'];
  if (act.queued) return [t('In the queue: {count}', { count: act.queued }), 'info', 'queued'];
  return [t('Stopped'), 'neutral', 'idle'];
}

function steerCard(p) {
  const act = steerActivity(p.id);
  const [label, level, kind] = steerState(p, act);
  // what waits for you there, as its tab says: a way to Needs you, and to Planning for the board's items
  const pulse = pulseOf(p.id);
  const needs = needsTotal(pulse?.needs);
  const quiet = pulse?.needs.quiet ? `<span class="hint">${esc(t('Including {count} less prominent', { count: pulse.needs.quiet }))}</span>` : '';
  const board = pulse?.board ? `<a class="steer-needs quiet" href="#planning">${esc(t('On the board, waiting for you: {count}', { count: pulse.board }))}</a>` : '';
  const who = act.runs.map(a => {
    const m = member(a.agent, p.id);
    const role = a.agent && m.title ? ` (${t(m.title)})` : '';
    return `<div class="steer-who"${opensPanel(a.id)}>${faceChip(a.agent, p.id, 36)}<strong>${esc(a.agent ? agentName(a.agent, p.id) : t('preparing'))}</strong>${esc(role)}<span class="hint"> · ${esc(a.title)}</span></div>`;
  }).concat(act.live.map(s => `<div class="steer-who"><a href="${esc(sessionHash({ ...s, project: p.id }))}">${esc(liveLine(s))}</a><span class="hint"> · ${esc(s.name)}</span></div>`))
    .join('') || `<div class="steer-who hint">${esc(t('Nobody working'))}</div>`;
  const meta = [];
  // what waits behind the work going on, and what happens to it
  if (act.runs.length && act.queued) meta.push(t('In the queue: {count}', { count: act.queued }));
  else if (!act.runs.length && act.queued && p.hold) meta.push(t('{count} waiting in the queue', { count: act.queued }));
  if (act.runs.length && p.hold) meta.push(t('Finishes what it is doing, then waits'));
  meta.push(act.measured ? t('Memory: {size}', { size: bytes(act.ram) }) : t('Memory: not measured'));
  if (act.session) meta.push(t('Your live session is open (never held)'));
  const waits = state.steer.mode !== 'free';
  const buttons = [
    ['active', waits ? t('Waits') : t('Active'), waits ? t('Not paused: it works when the focus or the pause ends') : t('Works normally')],
    ['paused', t('On pause'), t('Starts nothing new until you resume it')],
    ['focus', t('Focus'), t('Only the projects in focus start new work')],
  ].map(([to, text, title]) => `<button type="button" class="steer-option" data-to="${to === 'active' && waits ? 'waits' : to}" data-steer-project="${esc(p.id)}" data-steer-to="${to}" aria-pressed="${p.control === to}" title="${esc(title)}">${esc(text)}</button>`).join('');
  return `<article class="steer-card" data-state="${kind}">
    <div class="steer-card-head"><span class="steer-name">${projectLink(p.id)}</span><span class="state state-${level}">${esc(label)}</span></div>
    ${who}
    ${needs ? `<a class="steer-needs" href="#needs-you">${esc(t('Needs you: {count}', { count: needs }))}</a>` : ''}${quiet}${board}
    <div class="steer-meta hint">${meta.map(esc).join(' · ')}</div>
    <div class="steer-options" role="group" aria-label="${esc(t('{project}: active, paused or in focus', { project: projectName(p.id) }))}">${buttons}</div>
  </article>`;
}

function drawSteer() {
  const s = online ? state.steer : null;
  $('.focus-controls').hidden = !s;
  if (!s) {
    draw('#steer', 'off', '');
    return;
  }
  const modes = [
    ['free', t('No restriction'), s.mode === 'free' && !s.paused.length],
    ['focus', t('Focus on…'), s.mode === 'focus' || steerPick.open],
    ['pause-all', t('Pause all'), s.mode === 'paused-all'],
  ].map(([action, text, on]) => `<button type="button" class="steer-mode" data-steer-mode="${action}" aria-pressed="${on}"${action === 'focus' ? ` aria-expanded="${steerPick.open}"` : ''}>${esc(text)}</button>`).join('');
  const until = [['', t('No end')], ['1', t('For 1 hour')], ['2', t('For 2 hours')], ['4', t('For 4 hours')], ['at8', beforeEight() ? t('Until today at 8:00') : t('Until tomorrow at 8:00')]]
    .map(([value, text]) => `<option value="${value}"${value === steerUntil ? ' selected' : ''}>${esc(text)}</option>`).join('');
  // the owner's sections (ui/sections.js): their projects together, under the section's name; an archived project (held
  // whatever the focus) out of the cards and the choice: In progress lists it in its folded section (drawOperations)
  const [awake] = splitAside(s.projects, p => p.id);
  const areas = groupBySection(awake, p => projectSection(p.id));
  const pickItem = p => `<label class="steer-pick-item"><input type="checkbox" data-steer-pick="${esc(p.id)}"${steerPick.chosen.has(p.id) ? ' checked' : ''}> ${esc(projectName(p.id))}</label>`;
  const pick = steerPick.open
    ? `<div class="steer-pick"><span class="hint">${esc(t('Only these start new work; the others wait, their missions kept for after the focus.'))}</span>
      <div class="steer-pick-list">${areas.map(({ section, items }) => (section ? `<span class="steer-pick-area">${esc(section.name)}</span>` : '') + items.map(pickItem).join('')).join('')}</div>
      <div class="steer-pick-actions"><button type="button" class="button" data-steer-apply${steerPick.chosen.size ? '' : ' disabled'}>${esc(t('Focus on these'))}</button><button type="button" class="button secondary" data-steer-cancel>${esc(t('Cancel'))}</button></div></div>`
    : '';
  const mode = steerMode(s);
  const focus = [t('Focus'), mode?.text || t('No restriction')].join(' · ');
  draw('#focus-summary', focus, esc(focus));
  const line = `<div class="steer-line"><span class="state state-${mode?.level ?? 'ok'}">${esc(s.line)}</span>${s.back ? `<span class="hint">${esc(t('then back to: {state}', { state: s.back }))}</span>` : ''}</div>`;
  const changes = s.changes.length
    ? `<details class="steer-history" data-keep-open="steer-history"><summary>${esc(t('Latest changes ({count})', { count: s.changes.length }))}</summary><ul>${s.changes.map(c => `<li><span class="hint">${esc(shortDate(c.at))}</span> ${esc(c.text)}<span class="hint">, ${esc(c.who)}${c.until ? `, ${esc(t('until {time}', { time: shortDate(c.until) }))}` : ''}</span></li>`).join('')}</ul></details>`
    : '';
  const top = `<div class="steer-head"><div class="label">${esc(t('Focus'))}</div>${line}</div>
    <div class="steer-controls"><div class="steer-modes" role="group" aria-label="${esc(t('Which projects may work'))}">${modes}</div>
    <label class="steer-until"><span class="hint">${esc(t('Until when'))}</span><select id="steer-until">${until}</select></label></div>${pick}`;
  // three parts drawn apart, so the memory read every few seconds never redraws the controls in use
  if (draw('#steer', 'on', '<div id="steer-top"></div><div id="steer-line"></div><div id="steer-cards" class="steer-cards"></div><div id="steer-foot"></div>')) {
    for (const key of ['#steer-top', '#steer-line', '#steer-cards', '#steer-foot']) delete signatures[key];
  }
  const grouping = areas.map(({ section, items }) => [section?.name, items.map(p => p.id)]);
  draw('#steer-top', JSON.stringify([s.line, s.back, s.mode, s.only, s.paused, s.projects, steerPick.open, steerUntil, beforeEight(), grouping]), top);
  // Phones: the projects in one line until opened, so what is running is not far down the page (ui/folds.js).
  const busy = new Set(going().map(a => a.project));
  const named = areas.filter(({ section }) => section).map(({ section, items }) => [section.name, items.length]);
  const folded = projectsLine({ projects: awake.length, working: awake.filter(p => busy.has(p.id)).length, paused: awake.filter(p => p.control === 'paused').length, areas: named }, { t, esc });
  if (draw('#steer-line', folded, folded)) applyFolds();
  const cards = areas.map(({ section, items }) => (section ? areaHead(section, items.length, { t, esc }) : '') + items.map(steerCard).join('')).join('');
  draw('#steer-cards', JSON.stringify([s.mode, [...archivedNow()], s.projects, grouping, state.pulse?.projects.map(p => [p.id, p.live, p.needs.count, p.needs.quiet, p.board]), going().map(a => [a.id, a.project, a.agent, a.title, faceChip(a.agent, a.project)]), (state.queue ?? []).map(r => r.project), state.computer?.projects.map(p => [p.id, Math.round((p.ram ?? 0) / 2 ** 20), p.session])]), cards);
  const foot = `<div class="hint steer-note">${esc(t('Your live sessions and the conversation with the manager are never held.'))}</div>${changes}`;
  draw('#steer-foot', JSON.stringify(s.changes), foot);
}

/** Sends a change; when it would hold work going on, the owner chooses first: let it finish or pause it now. */
async function changeSteer(body) {
  try {
    const full = { ...body, until: steerUntilIso() };
    const { held } = await api('/api/steer', { ...full, preview: true });
    if (held.length) {
      const names = [...new Set(held.map(h => projectName(h.project)))].join(', ');
      const choice = await steerChoice(t('{list}: work going on now. What should happen to it?', { list: names }));
      if (!choice) return;
      full.running = choice;
    }
    const r = await api('/api/steer', full);
    const line = r.paused.length ? t('{line}. The work going on pauses at a safe point.', { line: r.steer.line }) : r.steer.line;
    // the band says the new state in a few words (the latest change first, src/steer.mjs steerView)
    doneUndo(r, r.steer.changes[0]?.text ?? r.steer.line, line);
    steerPick.open = false;
    refresh();
  } catch (error) {
    toast(error.message);
  }
}

function steerChoice(text) {
  const dialog = $('#steer-dialog');
  $('#steer-dialog-text').textContent = text;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(['finish', 'pause'].includes(dialog.returnValue) ? dialog.returnValue : null), { once: true }));
}

document.addEventListener('click', event => {
  const option = event.target.closest('[data-steer-to]');
  if (option) {
    if (option.getAttribute('aria-pressed') !== 'true') changeSteer({ action: 'project', project: option.dataset.steerProject, to: option.dataset.steerTo });
    return;
  }
  const mode = event.target.closest('[data-steer-mode]');
  if (mode) {
    if (mode.dataset.steerMode === 'focus') {
      steerPick.open = !steerPick.open;
      steerPick.chosen = new Set(state.steer.mode === 'focus' ? state.steer.only : []);
      drawSteer();
    } else changeSteer({ action: mode.dataset.steerMode });
    return;
  }
  if (event.target.closest('[data-steer-apply]')) changeSteer({ action: 'focus', projects: [...steerPick.chosen] });
  else if (event.target.closest('[data-steer-cancel]')) {
    steerPick.open = false;
    drawSteer();
  }
});

document.addEventListener('change', event => {
  if (deliveries.change(event) || instructions.change(event)) return;
  if (event.target.id === 'steer-until') steerUntil = event.target.value;
  const pick = event.target.closest('[data-steer-pick]');
  if (!pick) return;
  if (pick.checked) steerPick.chosen.add(pick.dataset.steerPick);
  else steerPick.chosen.delete(pick.dataset.steerPick);
  // the ticks stay as they are (no redraw): only the button follows them
  $('[data-steer-apply]').disabled = !steerPick.chosen.size;
});

// Operations on a short screen takes over for the hidden status bar.
function drawProgressUsage() {
  const a = online && state.usage?.account ? primaryAccount() : null;
  const text = a && !a.credit ? accountTitle(a, accountReading(a, Date.now() + skew)) : '';
  const html = text ? `${esc(text)} <a href="#usage">${esc(t('See Usage'))}</a>` : '';
  draw('#progress-usage', html, html);
}

/** The runs in the queue the counters, the title and the icon count: those of an archived project left out. */
const queuedCount = () => (online ? (state?.queue ?? []).filter(r => !archived(r.project)).length : 0);

function drawCounters() {
  drawProgressUsage();
  const runs = going().length;
  const count = queuedCount();
  const waiting = count ? t('{count} in the queue', { count }) : '';
  draw('#counter-operations', waiting, esc(waiting));
  const work = [runs ? t('{count} running', { count: runs }) : '', waiting].filter(Boolean).join(' · ');
  draw('#nav-work', work, esc(work));
  const link = $('#counter-operations').parentElement;
  link.classList.toggle('running', !!runs);
  link.title = [runs ? t('{count} running', { count: runs }) : '', waiting].filter(Boolean).join(' · ');
  const speaking = online && state.manager.responding ? t('Replying') : '';
  draw('#sidebar-reply', speaking, esc(speaking));
  if (!online) return;
  draw('#counter-manager', String(state.manager.responding), state.manager.responding ? '…' : '');
}

/** The window's title and icon, to see from afar: ● while a run goes on, ○ with runs only waiting in the queue. */
const baseIcon = new Image();
baseIcon.src = '/icon-32.png';
let iconMode = '';
function drawFavicon(mode) {
  // Not loaded yet, or broken (drawImage would throw and stop the rest of the refresh): try again next time.
  if (mode === iconMode || (mode && !(baseIcon.complete && baseIcon.naturalWidth))) return;
  const links = document.querySelectorAll('link[rel="icon"]');
  let href = '';
  if (mode) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const g = canvas.getContext('2d');
    g.drawImage(baseIcon, 0, 0, 32, 32);
    g.fillStyle = '#0b0d10';
    g.fillRect(17, 17, 15, 15);
    // The colors of the attention levels (style.css): urgent red, important amber, info grey; work going on in white.
    g.fillStyle = g.strokeStyle = mode === 'urgent' ? '#ff4438' : mode === 'important' ? '#ffb224' : mode === 'info' ? '#9d9d9d' : '#ffffff';
    if (mode === 'running') g.fillRect(19, 19, 11, 11);
    else if (mode === 'info') g.fillRect(21, 21, 7, 7);
    else if (mode === 'urgent' || mode === 'important') {
      g.fillRect(17, 17, 15, 15);
      g.fillStyle = '#0b0d10';
      g.fillRect(23, 19, 3, 7);
      g.fillRect(23, 28, 3, 2);
    } else {
      g.lineWidth = 2;
      g.strokeRect(20, 20, 9, 9);
    }
    href = canvas.toDataURL('image/png');
  }
  for (const link of links) {
    link.dataset.href ??= link.getAttribute('href');
    link.href = href || link.dataset.href;
  }
  iconMode = mode;
}

// The title as drawTitle makes it, and the call it blinks with while the app is out of sight (announceCalls).
let baseTitle = 'Chiefmate';
let blinkLine = '';
let blinkOn = false;
const setTitle = () => {
  const title = blinkTitle(baseTitle, blinkLine, blinkOn);
  if (document.title !== title) document.title = title;
};
// Every second, the call and the title in turn, until the owner is back on the app.
setInterval(() => {
  if (!blinkLine) return;
  if (!document.hidden && document.hasFocus()) [blinkLine, blinkOn] = ['', false];
  else blinkOn = !blinkOn;
  setTitle();
}, 1000);

function drawTitle() {
  const runs = going();
  const a = runs[0];
  const count = queuedCount();
  const waiting = count ? t('{count} in the queue', { count }) : '';
  let title = 'Chiefmate';
  if (runs.length > 1) title = `● ${[t('{count} running', { count: runs.length }), waiting, 'Chiefmate'].filter(Boolean).join(' · ')}`;
  else if (a) title = `● ${[`${a.agent ? agentName(a.agent, a.project) : t('preparing')} ${a.step ?? 1}/${a.steps.length}`, waiting, 'Chiefmate'].filter(Boolean).join(' · ')}`;
  else if (count) title = `○ ${waiting} · Chiefmate`;
  // What waits for the owner in Needs you, the most urgent first: "!!" when urgent, "!" when important, and how many more
  // wait there. Only Needs you, as its menu mark counts it (needsItems): a notice that asks nothing, or a card of level 1
  // that the manager settles, never marks the title, the icon or the badge.
  const yours = needsItems();
  const level = topLevel(yours);
  const first = yours.find(i => i.level === level);
  if (level === 'urgent' || level === 'important') {
    const more = yours.length - 1;
    title = `${level === 'urgent' ? '!!' : '!'} ${first.title}${more > 0 ? ` (+${more})` : ''} · ${title.replace(/^[●○] /, '')}`;
  }
  baseTitle = title;
  setTitle();
  // An urgent notice with no card (the manager failing, low memory, a run paused or failed) still turns the icon red, with
  // no count: its section's mark in the menu, and the band of Usage, say what it is.
  const carded = cardedIds();
  const alarm = unseen(attnItems()).some(i => i.level === 'urgent' && !ownerNeed(i) && !carded.has(i.id));
  drawFavicon(level === 'urgent' || alarm ? 'urgent' : level === 'important' ? level : a ? 'running' : count ? 'queued' : '');
  // The badge on the app's icon in the taskbar, where the browser supports it: what waits in Needs you, as its mark.
  const needs = yours.length;
  if (needs !== drawTitle.badge && 'setAppBadge' in navigator) {
    (needs ? navigator.setAppBadge(needs) : navigator.clearAppBadge()).catch(() => {});
    drawTitle.badge = needs;
  }
}

/**
 * A step's request, answered from the app: a question has one button per option (the recommended one filled in white), an
 * action the owner takes outside the app has "I did it".
 */
function requestButtons(run, q, size = '') {
  if (!q.options?.length) return `<button type="button" class="button${size}" data-needs-done="${esc(run)}" data-request="${esc(q.id)}">${esc(t('I did it'))}</button>`;
  const option = o => {
    const recommended = o === q.recommend;
    const marks = recommended ? ` title="${esc(t('Recommended by the agent'))}" aria-label="${esc(t('{option} (recommended)', { option: o }))}"` : '';
    return `<button type="button" class="button${recommended ? '' : ' secondary'}${size}" data-needs-done="${esc(run)}" data-request="${esc(q.id)}" data-answer="${esc(o)}"${marks}>${esc(o)}</button>`;
  };
  return `<span class="request-options">${q.options.map(option).join('')}</span>`;
}

// What the owner writes to a question ("Explain / another answer"), by field ("req:<id>", "card:<id>"): it survives
// the lists being drawn again, and goes with the option clicked or alone with "Send".
const replyDrafts = new Map();
const replyText = key => (replyDrafts.get(key) ?? '').trim();
document.addEventListener('input', event => {
  const key = event.target.dataset?.reply;
  if (!key) return;
  replyDrafts.set(key, event.target.value);
  // the same answer's field in another place (the call bar, Needs you) shows it too
  for (const x of document.querySelectorAll('[data-reply]')) if (x !== event.target && x.dataset.reply === key) x.value = event.target.value;
  fitField(event.target); // phones: it grows with the text, up to five lines
});

/** The field to write an answer, with its "Send" button ("send": the button's attributes; "label": what it asks for). */
const replyField = (key, send, size = '', label = t('Explain / another answer (optional)')) => `<div class="reply">
    <textarea data-reply="${esc(key)}" rows="1" maxlength="2000" placeholder="${esc(label)}" aria-label="${esc(label)}">${esc(replyDrafts.get(key) ?? '')}</textarea>
    <button type="button" class="button secondary${size}" ${send} data-reply-send>${esc(t('Send'))}</button>
  </div>`;

/**
 * A step's question with its field to write: under the question's text (the notices and the run's report). A notice's
 * request carries no status: only open requests become notices.
 */
const requestReply = (run, q, size = '') => (q?.options?.length && (q.status ?? 'open') === 'open'
  ? replyField(`req:${q.id}`, `data-needs-done="${esc(run)}" data-request="${esc(q.id)}"`, size)
  : '');

/** A question's recommendation and its reason, in one line ("Recommends: Resend. Simpler to set up."). */
const requestWhy = q => (q?.options?.length && (q.recommend || q.why)
  ? `<span class="request-why">${esc([q.recommend ? t('Recommends: {what}', { what: q.recommend }) : '', q.why ?? ''].filter(Boolean).join('. '))}</span>`
  : '');

/** A request's buttons: a step's (requestButtons), "I did it" (Codex to sign in), or Allow, Refuse and See (a session's permission). */
function needsButtons(n, size, card = false) {
  if (n.kind === 'permission') {
    const see = `<a class="button secondary${size}" href="${esc(sessionHash({ id: n.session, project: n.project }))}">${esc(card ? t('Open the session') : t('See'))}</a>`;
    const refuse = `<button type="button" class="button secondary${size}" data-needs-refuse="${esc(n.session)}" data-request="${esc(n.id)}">${esc(t('Refuse'))}</button>`;
    const allow = `<button type="button" class="button${size}" data-needs-session="${esc(n.session)}" data-request="${esc(n.id)}">${esc(t('Allow'))}</button>`;
    return card ? allow + refuse + see : `<span class="compose-buttons">${see}${refuse}${allow}</span>`;
  }
  if (n.session) return `<button type="button" class="button${size}" data-needs-session="${esc(n.session)}" data-request="${esc(n.id)}">${esc(t('I did it'))}</button>`;
  return requestButtons(n.run, n, size);
}

/** A permission asked, in plain words: where, what changes, whether it can be undone and the risk; the command folded. */
function permissionFacts(x, id = '') {
  if (!x) return '';
  const risk = { low: t('Low risk'), medium: t('Medium risk'), high: t('High risk') }[x.risk] ?? t('Unknown risk');
  const fact = (label, text) => (text ? `<dt>${esc(label)}</dt><dd>${text}</dd>` : '');
  return `<div class="perm">
      <dl class="perm-facts">${fact(t('Where'), esc(x.where))}${fact(t('What changes'), esc(x.change))}${fact(t('Can it be undone?'), esc(x.undo))}${fact(t('Risk'), `<span class="perm-risk" data-risk="${esc(x.risk ?? 'unknown')}">${esc(risk)}</span> ${esc(x.why ?? '')}`)}</dl>
      <span class="hint">${esc(t('Allowed, it is told to go ahead; the permission lasts for this session.'))}</span>
      ${x.command ? `<details class="perm-command" data-keep-open="${esc(id)}"><summary>${esc(t('See the command'))}</summary><pre>${esc(x.command)}</pre></details>` : ''}
    </div>`;
}

// ---------- Attention: what needs you, in three levels ----------
// One component for the whole app (the mark and the notice, styled by "data-level"): urgent (bright red, a soft
// pulse), important (amber) and info (discreet). The server decides the level (src/attention.mjs).

const LEVELS = ['urgent', 'important', 'info'];
const levelName = level => ({ urgent: t('Urgent'), important: t('Important'), info: t('For your information') })[level] ?? '';
// A notice whose matter another one's card already shows ("covered", src/attention.mjs) is never shown besides it.
// The notices of an archived project ("standing", src/attention.mjs) are left out of every list and count; In progress
// shows them in its folded section (attnAside).
const attnItems = () => (online ? (state?.attention?.items ?? []).filter(i => !i.covered && !i.standing) : []);
const attnAside = () => (online ? (state?.attention?.items ?? []).filter(i => !i.covered && i.standing) : []);
const unseen = list => list.filter(i => !i.seen);
const topLevel = list => LEVELS.find(l => list.some(i => i.level === l && !i.seen)) ?? null;
const ofProject = (id, name) => i => i.project === id || (name && i.project === name);

/** The mark: how many notices wait, in the color of the highest level. */
function attnMark(list, label = '') {
  const level = topLevel(list);
  if (!level) return '';
  const n = unseen(list).length;
  const text = [levelName(level), label, n > 1 ? t('{count} notices', { count: n }) : ''].filter(Boolean).join(' · ');
  return `<span class="attn-mark" data-level="${level}" role="img" aria-label="${esc(text)}" title="${esc(text)}">${n}</span>`;
}

/** A notice's assisted sign-in of its account: in its own folder, or in a folder of its own for one on the terminal's. */
function assistButton(i) {
  const shared = (state.accounts ?? []).find(a => a.id === i.account)?.login?.folder === 'shared';
  const label = shared ? t('Move to a folder of its own') : i.signedOut ? t('Sign in') : t('Renew the sign-in');
  return `<button type="button" class="button small" data-account-assist="${esc(i.account)}"${shared ? ' data-move' : ''}>${esc(label)}</button>`;
}

/**
 * A notice: its level, what happened, where and when, and what to do (act, open, or mark as seen). "brief" (the band at
 * the top): a permission asked without its facts nor Allow, only the way to the page that shows them.
 */
function attnNotice(i, brief = false) {
  const r = i.request;
  // an account's alarm or switch the manager handles (src/attention.mjs) says so: it comes after what needs the owner
  const where = [i.manager ? t('The manager handles it') : '', r?.agent ? agentName(r.agent, i.project) : '', i.project ? projectName(i.project) : '', i.at ? cameWhen(i.at) : ''].filter(Boolean).join(' · ');
  const links = [
    r?.url ? `<a href="${esc(appPath(r.url) ?? r.url)}" target="_blank" rel="noopener">${esc(t('Open the address'))}</a>` : '',
    r?.openError ? esc(r.openError) : '',
    i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(t('Open the pull request'))}</a>` : '',
  ].filter(Boolean);
  const open = i.view === 'log' && i.run ? `href="#log" data-select="${esc(i.run)}"` : `href="#${esc(i.view)}"`;
  // A notice with a decision card: "Decide" opens it in Decisions.
  const decide = !r && currentView() !== 'decisions' && decisionsNow().some(c => c.id === i.id);
  // In the band at the top, a question leads to Operations, where its options come with the recommendation and its reason.
  const actions = r && brief && r.kind === 'permission'
    ? `<a class="button small" href="${esc(sessionHash({ id: r.session, project: i.project }))}">${esc(t('See'))}</a>`
    : r && brief && r.options?.length ? `<a class="button small" href="#${esc(i.view)}">${esc(t('Answer'))}</a>`
    : r ? needsButtons({ ...r, project: i.project }, ' small')
    : decide ? `<a class="button small" href="#decisions">${esc(t('Decide'))}</a>`
    // an account on the terminal's folder to move: its assisted sign-in (src/signin.mjs), on this computer
    : i.id.startsWith('account-shared:') && i.account && offered('account-assist') ? `${assistButton(i)}${i.seenable && !i.seen ? `<button type="button" class="button secondary small" data-attn-seen="${esc(i.id)}">${esc(t('Mark as seen'))}</button>` : ''}`
    : `${currentView() === i.view ? '' : `<a class="button secondary small" ${open}>${esc(['account', 'account-switch'].includes(i.kind) ? t('See the account') : t('Open'))}</a>`}${i.seenable && !i.seen ? `<button type="button" class="button secondary small" data-attn-seen="${esc(i.id)}">${esc(t('Mark as seen'))}</button>` : ''}`;
  return `<div class="attn" data-level="${i.level}"${i.seen ? ' data-seen' : ''}>
      <span class="attn-level"><span class="attn-mark" data-level="${i.level}" aria-hidden="true"></span>${esc(i.seen ? t('Seen') : levelName(i.level))}</span>
      <div class="attn-text">${faceChip(r?.agent, i.project, 28)}<span class="attn-title">${esc(i.title)}</span> ${esc(i.text)}${brief ? '' : requestWhy(r)}${brief || !r?.run ? '' : requestReply(r.run, r, ' small')}${where || links.length ? `<span class="hint">${[esc(where), ...links].filter(Boolean).join(' · ')}</span>` : ''}${brief ? '' : permissionFacts(r?.explain, r?.id)}</div>
      <div class="attn-actions">${actions}</div>
    </div>`;
}

/** The small link to what no longer needs you ("Archived (N)"), opening the archive; empty with nothing archived. */
const attnArchivedLink = () => {
  const n = online ? state?.attention?.archived ?? 0 : 0;
  return n ? `<button type="button" class="attn-archived" data-attn-archived>${esc(t('Archived ({count})', { count: n }))}</button>` : '';
};

/**
 * A list of notices under a label ("Waiting for you"), for a section or a project; empty when there are none, unless
 * "archived" asks for the link to the archive even then.
 */
function attnList(list, label, { archived = false } = {}) {
  const link = archived ? attnArchivedLink() : '';
  if (!list.length) return link ? `<div class="attn-archived-only">${link}</div>` : '';
  const head = `<div class="attn-head">${attnMark(list)}<span class="label">${esc(t('{label} ({count})', { label, count: unseen(list).length }))}</span>${link}</div>`;
  return `<div class="attn-list"${topLevel(list) === 'urgent' ? ' role="alert"' : ''}>${head}${list.map(i => attnNotice(i)).join('')}</div>`;
}

/**
 * The same notices folded into one line (the mark, the count per level) and grouped by level once opened, so a long
 * list doesn't push what is under it down. "key" keeps it open across redraws.
 */
function attnFold(list, label, key) {
  if (!list.length) return '';
  const named = { urgent: n => t('{count} urgent', { count: n }), important: n => t('{count} important', { count: n }), info: n => t('{count} for your information', { count: n }) };
  const fresh = unseen(list);
  // Each count in its level's color; the seen ones stay grey.
  const counts = [...LEVELS.map(l => [fresh.filter(i => i.level === l).length, named[l], l]), [list.length - fresh.length, n => t('{count} seen', { count: n }), '']]
    .filter(([n]) => n).map(([n, name, level]) => `<span${level ? ` data-level="${level}"` : ''}>${esc(name(n))}</span>`).join(' · ');
  const groups = [...LEVELS.map(l => [levelName(l), list.filter(i => !i.seen && i.level === l)]), [t('Seen'), list.filter(i => i.seen)]]
    .filter(([, items]) => items.length)
    .map(([name, items]) => `<div class="attn-group"><span class="label">${esc(t('{label} ({count})', { label: name, count: items.length }))}</span></div>${items.map(i => attnNotice(i)).join('')}`).join('');
  const fold = `<details class="attn-list attn-fold" data-keep-open="${esc(key)}">
      <summary class="attn-head">${attnMark(list)}<span class="label">${esc(label)}</span><span class="attn-counts">${counts}</span><span class="attn-toggle"><span class="when-closed">${esc(t('See all'))}</span><span class="when-open">${esc(t('Hide'))}</span></span></summary>
      ${groups}
    </details>`;
  // The alert goes around it: a details element takes no other role.
  return topLevel(list) === 'urgent' ? `<div role="alert">${fold}</div>` : fold;
}

/** Why a notice went to the archive (src/attention.mjs). */
const archivedWhy = reason => ({
  merged: t('Pull request merged'), closed: t('Pull request closed'), branch: t('Branch already merged'), deleted: t('Local branch deleted'),
  seen: t('Seen'), expired: t('A day went by'), resolved: t('No longer needed'),
})[reason] ?? '';

/** The archive's notices: what each was, where, when it was archived and why. */
function archiveHtml(items) {
  if (!items.length) return `<div class="attn" data-level="info"><div class="attn-text">${esc(t('Nothing archived yet.'))}</div></div>`;
  return items.map(i => {
    const hint = [i.project ? projectName(i.project) : '', i.at ? relative(i.at) : '', `${archivedWhy(i.reason)} · ${t('archived {when}', { when: relative(i.archived) })}`].filter(Boolean).map(esc);
    if (i.url) hint.push(`<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(t('Open the pull request'))}</a>`);
    return `<div class="attn" data-level="${esc(i.level)}" data-seen>
      <span class="attn-level"><span class="attn-mark" data-level="${esc(i.level)}" aria-hidden="true"></span>${esc(levelName(i.level))}</span>
      <div class="attn-text"><span class="attn-title">${esc(i.title)}</span> ${esc(i.text)}<span class="hint">${hint.join(' · ')}</span></div>
    </div>`;
  }).join('');
}

// ---------- Calls: a step of the crew needs you (src/needs.mjs, ui/calls.js) ----------
// The call bar, at the top of every page (focus mode and phones too), above the notices' band: who calls (the agent's
// face, name and role), the project and the task, what it needs and where its step stands, with Open (the agent's
// panel), I did it, Answer here (the answer written in the bar: a question's options or the owner's own words) and Not
// now (left for later: the step stops waiting and goes on). Several calls stack: the first in full, the others counted,
// opening into all of them. A new call also blinks the title while the app is out of sight, shows the browser's
// notification there and, when turned on, plays a short sound.

let callsOpen = false; // every call shown, not only the first
let callAnswer = null; // "<run>:<id>": the call whose answer is open in the bar (shown in full, even if not the first)
const callsWhole = new Set(); // the calls whose text is shown whole ("See more")
// a call of an archived project ("standing", src/standing.mjs) stays out of the bar, the sound and the notifications:
// Needs you keeps it, answerable, in its folded section (callsAside)
const callsNow = () => (online ? callsOf(state?.needs).filter(c => !c.standing) : []);
const callsAside = () => (online ? callsOf(state?.needs).filter(c => c.standing) : []);
const callerName = c => (c.agent ? agentName(c.agent, c.project) : t('A step'));

/** A call in the bar: its mark, the agent, the project and task, what it needs, its step's wait and the buttons. */
function callHtml(c, count) {
  const key = callKey(c);
  const answering = callAnswer === key;
  const question = !!c.options?.length;
  const where = [c.project ? projectName(c.project) : '', c.title].filter(Boolean).join(' · ');
  const meta = esc([waitLine(c, { t, clockTime }), t('called at {time}', { time: clockTime(c.at) })].join(' · '));
  const address = c.url ? ` · <a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(t('Open the address'))}</a>` : '';
  const answer = !answering ? '' : `<div class="call-answer">
      ${question ? `${requestWhy(c)}${requestButtons(c.run, c, ' small')}` : `<span class="hint">${esc(t('What you write goes to the agent as your answer, and the call closes.'))}</span>`}
      ${replyField(`req:${c.id}`, `data-needs-done="${esc(c.run)}" data-request="${esc(c.id)}"`, ' small', question ? undefined : t('Your answer to the agent'))}
    </div>`;
  const buttons = [
    `<button type="button" class="button secondary small" data-call-open="${esc(c.run)}" title="${esc(t("The agent's panel: what it is doing, its request and your conversation with it"))}">${esc(t('Open'))}</button>`,
    question ? '' : `<button type="button" class="button small" data-needs-done="${esc(c.run)}" data-request="${esc(c.id)}">${esc(t('I did it'))}</button>`,
    `<button type="button" class="button${question && !answering ? '' : ' secondary'} small" data-call-answer="${esc(key)}" aria-expanded="${answering}">${esc(t('Answer here'))}</button>`,
    `<button type="button" class="button secondary small" data-call-later="${esc(c.run)}" data-request="${esc(c.id)}" title="${esc(t('It stays in Needs you for later; the agent stops waiting and goes on with what it can.'))}">${esc(t('Not now'))}</button>`,
  ].join('');
  // A long text shows its first lines; "See more" (shown by markLongCalls when the text is cut) opens it whole.
  const whole = callsWhole.has(key);
  return `<div class="call">
      <span class="call-level"><span class="attn-mark" data-level="urgent" aria-hidden="true">${count > 1 ? count : ''}</span>${esc(t('Calling you'))}</span>
      <span class="call-face" aria-hidden="true">${face(member(c.agent ?? 'manager', c.project), 'waiting', 48)}</span>
      <div class="call-body">
        <div class="call-head"><span class="call-who">${esc(c.agent ? memberLabel(c.agent, c.project) : t('A step'))}</span>${where ? `<span class="call-where">${esc(where)}</span>` : ''}</div>
        <div class="call-what${whole ? ' whole' : ''}">${linked(c.what)}</div>
        <button type="button" class="call-more" data-call-more="${esc(key)}" aria-expanded="${whole}" hidden>${esc(whole ? t('See less') : t('See more'))}</button>
        <div class="call-meta">${meta}${address}</div>
        ${answer}
      </div>
      <div class="call-actions">${buttons}</div>
    </div>`;
}

/** Phones: the call bar in one line, unless opened: by the fold, by a call to answer or by "See all". */
const callsFolded = () => phoneQuery.matches && folds.calls && !callAnswer && !callsOpen;

/** The page that lists the calls itself (drawDecisions), in view: not while the conversation alone is (focus mode). */
const callsListed = () => currentView() === 'decisions' && !focusMode();

/** The call bar, or '' with no call: the first call in full, then how many more (who and where), opening into all. */
function callsBar() {
  const calls = callsNow();
  // Needs you lists them whole, with their buttons and answer: never twice on one screen.
  if (!calls.length || callsListed()) return '';
  const { shown, more, count } = callsLayout(calls, callsOpen, callAnswer);
  const who = c => [callerName(c), c.project ? projectName(c.project) : ''].filter(Boolean).join(', ');
  const stack = callStack(calls, { shown, more, count }, { open: callsOpen, t, esc, who, chip: c => faceChip(c.agent ?? 'manager', c.project, 28) });
  const label = count > 1 ? t('Calling you ({count})', { count }) : t('Calling you');
  if (callsFolded()) return `<section class="call-bar folded" role="alert" aria-label="${esc(label)}">${callLine(shown[0], count, { t, esc, who: callerName })}</section>`;
  const fold = phoneQuery.matches ? `<button type="button" class="call-fold" data-calls-fold="1" aria-expanded="true" aria-label="${esc(t('Minimize the calls'))}" title="${esc(t('Minimize the calls'))}">${FOLD_UP}</button>` : '';
  return `<section class="call-bar" role="alert" aria-label="${esc(label)}">
      ${fold}${shown.map((c, i) => callHtml(c, i === 0 && !callsOpen ? count : 1)).join('')}
      ${stack}
    </section>`;
}

/** The notices the call bar shows: a crew step's call not left for later. One left for later waits in Needs you. */
const inCallBar = i => i.kind === 'needs' && !!i.request?.run && !i.request.deferred;
const callLater = i => i.kind === 'needs' && !!i.request?.run && !!i.request.deferred;

// The calls already announced in this page (null before the first reading, whose calls the bar shows unannounced).
let knownCalls = null;
let audio = null; // the sound's AudioContext, made on the owner's first click (browsers keep sound off until then)
const wakeAudio = () => {
  if (!soundOn(localStorage) || !('AudioContext' in window)) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume().catch(() => {});
};
document.addEventListener('pointerdown', wakeAudio, { capture: true });
document.addEventListener('keydown', wakeAudio, { capture: true });

/** A new call: the sound when turned on; out of sight, the blinking title and the browser's notification. */
function announceCalls() {
  const calls = callsNow();
  const { fresh, known } = announce(calls, knownCalls);
  knownCalls = known;
  if (callAnswer && !calls.some(c => callKey(c) === callAnswer)) callAnswer = null;
  if (!calls.length) blinkLine = '';
  if (!fresh.length) return;
  if (soundOn(localStorage)) {
    wakeAudio();
    chime(audio);
  }
  if (!document.hidden && document.hasFocus()) return;
  const newest = fresh.at(-1);
  if (!calm()) blinkLine = t('Calling you: {who}', { who: callerName(newest) });
  if (notifyState({ Notification: window.Notification, here: onThisComputer(), storage: localStorage }) !== 'on') return;
  const text = c => ({ title: t('{who} is calling you', { who: c.agent ? memberLabel(c.agent, c.project) : t('A step') }), body: [c.project ? projectName(c.project) : '', c.what].filter(Boolean).join(': ') });
  const more = n => ({ title: t('Calling you'), body: t('{count} more calls are waiting in the app.', { count: n }) });
  swReady().then(registration => notifyCalls(fresh, { Notification: window.Notification, registration, text, more, answer: t('Answer') }));
}

// A tap on a call's notification, or its Answer button (ui/sw.js): the app opens on that call, its answer ready in the
// bar (a question's options, a request's field), with no keyboard until the owner taps the field. Opened by it, the
// app reads the call from its address ("?call=") once Chiefmate is read; already open, it gets it from the worker.
let linkedCall = callOfLink(location.search);
if (linkedCall) history.replaceState(null, '', location.pathname + location.hash);
function openCall(key) {
  if (!key) return;
  if (key === 'all') callsOpen = true;
  else [callsOpen, callAnswer] = [false, key];
  if (agentPanel.run) closeAgentPanel(); // the bar would stay under it
  if (state) drawAlerts(true);
  if (!state || !callsListed()) return;
  drawDecisions(); // the call just read may not be in the list yet
  showCard(key === 'all' ? null : `call:${key}`);
}
navigator.serviceWorker?.addEventListener('message', event => event.data?.type === 'chiefmate-call' && openCall(event.data.call));

/** The service worker that shows the notifications (ui/sw.js; phones need one), or null where there is none. */
function swReady() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return Promise.resolve(null);
  return navigator.serviceWorker.register('/sw.js')
    .then(() => Promise.race([navigator.serviceWorker.ready, new Promise(resolve => setTimeout(() => resolve(null), 3000))]))
    .catch(() => null);
}

// The line opens the bar and the arrow in it minimizes it, the focus on the control that takes it back. A press doesn't
// take the focus: the keyboard of an answer being written would close, and the arrow move away from under the finger.
document.addEventListener('mousedown', event => event.target.closest('[data-calls-fold]') && event.preventDefault());
document.addEventListener('click', event => {
  const on = event.target.closest('[data-calls-fold]')?.dataset.callsFold;
  if (!on) return;
  [callsOpen, callAnswer] = [false, null];
  if (on !== '1') attnOpen = false; // the calls and the notices open one at a time on a phone (see data-attn-more)
  setFold('calls', on === '1');
  drawAlerts(true);
  document.querySelector('#alerts [data-calls-fold]')?.focus({ preventScroll: true });
});

let attnOpen = false; // the band shows every notice, not only the most urgent
/**
 * The band at the top: the most urgent notice and how many others, opening into all of them. Nothing is paused.
 * "force": drawn for the owner's own click, even over an answer being written (see draw).
 */
function drawAlerts(force = false) {
  const html = alertsHtml();
  // The call bar and the open band scroll on a phone, and are drawn anew: the place in them is kept.
  if (keepScroll($('#alerts'), ['.call-bar', '.attn-band'], () => draw('#alerts', html, html, { force }))) markLongCalls();
}

/**
 * "See more" under each call whose text is cut to its first lines in the bar, "See less" under one shown whole. While a
 * call is answered its text shows whole (scrolling on a computer), except as the keyboard is open on a phone.
 */
function markLongCalls() {
  for (const what of document.querySelectorAll('#alerts .call-what')) {
    const more = what.nextElementSibling;
    const head = phoneQuery.matches ? what.previousElementSibling : what; // on a phone, who calls and where are cut too
    if (more?.dataset.callMore === undefined) continue;
    const cuts = !what.closest('.call').querySelector('.call-answer') || document.documentElement.classList.contains('typing-call');
    more.hidden = !cuts || (!what.classList.contains('whole') && ![what, head].some(x => x.scrollHeight > x.clientHeight + 1));
  }
}
window.addEventListener('resize', markLongCalls);

function usageNotices(items) {
  const now = Date.now() + skew;
  if (!items.length) return items;
  const primary = primaryAccount();
  const notices = items.flatMap(i => {
    const a = i.account ? state.accounts?.find(x => x.id === i.account) : primary;
    const w = noticeWindow(i, a, now);
    if (w === undefined) return [i];
    if (w === null) return [];
    const label = w.key === 'five_hour' ? t('5 h') : t('Week');
    const title = `${a.name} · ${label} ${percent(w.used)}`;
    const read = readingFor(a, now);
    const held = w.key === 'five_hour' ? read.status === 'session' : read.status === 'week';
    const limit = held ? t('Tasks paused') : w.pause ? t('Pause at {share}', { share: percent(w.pause) }) : '';
    const reset = resetLabel(w.resets, now, { t, locale: locale() });
    const text = [limit, read.older && readingTime(read), reset].filter(Boolean).join(' · ');
    return [{ ...i, title, text: text ? `· ${text}` : '', at: read.older ? null : read.updated }];
  });
  // Within each severity and read state, bring a sign-in or other
  // owner request ahead of passive usage warnings.
  const asks = i => !i.manager && ['account', 'reader-login', 'needs'].includes(i.kind);
  return notices.sort((a, b) => a.level === b.level && !!a.seen === !!b.seen ? Number(asks(b)) - Number(asks(a)) : 0);
}

function alertsHtml() {
  // A permission asked shows there without its facts, as a way to them. The crew's calls have their bar, on every page,
  // in focus mode and under the folded header too. The band of notices shows on Usage only: what waits for the owner is
  // in Needs you, and the notices that ask nothing wait there, out of the way of every other page (their sections still
  // list them and mark them in the menu).
  const band = callsBar();
  if (focusMode() || topFolded() || currentView() !== 'usage') return band;
  const list = usageNotices(bandItems());
  const fresh = unseen(list);
  if (!fresh.length && !attnOpen) return band;
  // one notice; the others a quiet link away (ui/notices.js)
  const { shown, more } = bandLine(list, attnOpen);
  const toggle = attnOpen ? `<button type="button" class="button secondary small" data-attn-more aria-expanded="true">${esc(t('Show less'))}</button>`
    : list.length > 1 ? `<button type="button" class="attn-rest" data-attn-more aria-expanded="false">${esc(more ? t('{count} more', { count: more }) : t('See all'))}</button>`
    : '';
  const all = fresh.some(i => i.seenable) ? `<button type="button" class="button secondary small" data-attn-seen="${esc(fresh.filter(i => i.seenable).map(i => i.id).join(' '))}">${esc(t('Mark all as seen'))}</button>` : '';
  return `${band}<div class="attn-band" data-level="${topLevel(list) ?? 'info'}"${topLevel(list) === 'urgent' ? ' role="alert"' : ''}>
      ${shown.map(i => attnNotice(i, true)).join('') || `<div class="attn" data-level="info"><div class="attn-text">${esc(t('No notices now.'))}</div></div>`}
      ${toggle || (attnOpen && all) ? `<div class="attn-more">${attnOpen ? attnArchivedLink() : ''}${toggle}${attnOpen ? all : ''}</div>` : ''}
    </div>`;
}

/**
 * The notices of the band on a page (this one by default). Those with a decision card are left to the Decisions tab,
 * those a page lists (Operations, Planning, a project) to that page, and the crew's calls to the call bar above it. The
 * conversation shows only its own notices (the others mark their tabs). On a phone, the band keeps its room for what
 * needs the owner: the info notices stay in each section's list. The band itself shows on Usage only (alertsHtml),
 * where it gathers the notices no other page lists, info ones too on a phone, since they have no other place.
 */
function bandItems(view = currentView()) {
  const phone = phoneQuery.matches && view !== 'usage';
  const carded = cardedIds();
  const listed = { operations: ['operations', 'log'], planning: ['planning'], usage: ['operations', 'log', 'planning'] }[view] ?? [];
  const skip = i => (view === 'manager' ? i.view !== 'manager' : listed.includes(i.view) || (view === 'decisions' && (ownerNeed(i) || boardWait(i))) || (view === 'project' && ofProject(pageProject())(i)));
  const now = Date.now() + skew;
  return attnItems().filter(i => !carded.has(i.id) && !inCallBar(i) && !callLater(i) && !(phone && i.level === 'info') && !skip(i) && inBand(i, now));
}

/**
 * A notice listed in Needs you with no card: a call (left for later or not) or a live session's request. In Progress
 * leaves them there; the call bar still shows the calls everywhere.
 */
const ownerNeed = i => i.kind === 'needs';
/** A board item waiting for you with no card: Planning counts it; Needs you lists it, not counted. */
const boardWait = i => i.view === 'planning' && i.kind !== 'decision';

/** The notices that have a decision card: they count in the Needs you tab, not in their own section's. */
const cardedIds = () => new Set(decisionsNow().map(c => c.id));

// ---------- The menu: Today, the Manager, the projects and System ----------

/** System's sections (#system), out of the day's way: each one a row there, with what of it needs you. */
const SYSTEM_VIEWS = ['operations', 'planning', 'deliveries', 'missions', 'crew', 'rules', 'builder', 'usage', 'audience', 'radar'];

/**
 * The place of the menu a view is under: a project's page and its matters' under Projects (the project's own row
 * marked, drawNavProjects); the manager's page under the Manager; System's sections, the Log (In progress's History)
 * and a session with no project under System.
 */
const navHome = view => (SYSTEM_VIEWS.includes(view) || view === 'log' || view === 'session' ? 'system'
  : { project: 'projects', matter: 'projects', 'manager-page': 'manager', channel: 'manager' }[view] ?? view);

function activityButton(p) {
  if (!p || p.standing || !online) return '';
  const a = projectActivity(state, p);
  const news = sidebar.news(p.id);
  const parts = shortActivity(p, a, t).map(([kind, word]) =>
    `<span class="watch-${kind}">${kind === 'active' ? icon('run', 'spin') : ''}${esc(word)}</span>`);
  const failed = news.some(e => e.kind === 'failed');
  if (news.length) parts.unshift(`<span class="watch-${failed ? 'failed' : 'new'}">${esc(failed ? t('Failed') : t('{count} new', { count: news.length }))}</span>`);
  if (!parts.length) return '';
  const title = activityTitle(a, t);
  return `<button class="activity-link${news.length ? ' has-news' : ''}${failed ? ' has-failure' : ''}" type="button"
    aria-haspopup="dialog" data-activity="${esc(p.id)}"><span class="sr-only">${esc(t('See activity in {name}', { name: p.name }))}</span>
    <span class="activity-copy"><span class="activity-words">${parts.join('')}</span>${title ? `<span class="activity-topic">${esc(title)}</span>` : ''}</span>
    <span aria-hidden="true">›</span></button>`;
}

function activityNow() {
  const mine = x => !archived(x.project);
  const runs = going().filter(mine);
  const sessions = online ? state.sessions.open.filter(x => mine(x) && x.mode === 'app' && x.status !== 'ended') : [];
  return { runs, sessions };
}

function drawActivityAccess() {
  const news = sidebar.news();
  const link = $('.nav-projects-head');
  const failures = news.filter(e => e.kind === 'failed').length;
  const other = news.length - failures;
  const failed = failures ? t('{count} {count:failure|failures}', { count: failures }) : '';
  const fresh = other ? t('{count} new', { count: other }) : '';
  const updates = failed && other ? `${failed} +${other}` : failed || fresh;
  link.classList.toggle('has-news', !!news.length);
  link.classList.toggle('has-failure', !!failures);
  $('#project-news').textContent = updates;
  const button = $('#phone-now');
  button.hidden = !online;
  if (!online) return;
  const { runs, sessions } = activityNow();
  const { count: active, projects } = activeWork(runs, sessions);
  const label = active ? t('{count} active', { count: active }) : t('Now');
  const names = projects.map(projectName).join(' · ');
  const summary = [t('Activity and updates'), label, names, failed, fresh].filter(Boolean).join(' · ');
  button.setAttribute('aria-label', summary);
  button.title = summary;
  button.classList.toggle('has-news', !!updates);
  button.classList.toggle('has-failure', !!failures);
  const html = `<span class="activity-count">${icon(active ? 'run' : 'clock', active ? 'spin' : '')}${esc(label)}</span>
    ${names ? `<span class="activity-names">${esc(names)}</span>` : ''}
    ${updates ? `<span class="activity-unread">${esc(updates)}</span>` : ''}`;
  draw('#phone-now', html, html);
}

function drawNavProjects() {
  $('#nav-projects').inert = !online;
  sidebar.draw(online && state?.pulse ? state : null, pageProject() ?? pageMatter()?.project ?? null);
  drawActivityAccess();
}

/** Refresh unread indicators immediately, including reads in another tab. */
function onActivityRead() {
  if (!online || !state) return;
  drawActivityAccess();
  if (currentView() === 'log') drawLog();
  if (currentView() === 'decisions') drawToday();
  if (currentView() === 'projects') drawProjectsList();
  if (currentView() === 'project') drawProjectStatus(pageProject(), projectPage.data);
}

/**
 * Each place of the menu and each section of System with what needs you there: everything that waits for you for
 * Today, the notices for the others (a failed run's, of the Log, in In progress); System's own, those of all its
 * sections.
 */
function navSections() {
  const carded = cardedIds();
  const list = attnItems().filter(i => !carded.has(i.id) && !ownerNeed(i));
  const viewOf = i => (i.view === 'log' ? 'operations' : i.view);
  return [...document.querySelectorAll('.nav a[data-view], .system-places a[data-view]')].map(a => {
    const view = a.dataset.view;
    const name = a.querySelector('.nav-name, .system-name')?.textContent ?? '';
    // Today counts everything that waits for you, as the projects in the menu do (the pulse's needs, src/pulse.mjs): the
    // cards (not those of level 1, the manager's to settle, nor one with no Approve now, waiting for its fix), the calls
    // and a live session's requests, discreet or not. The board's items waiting for your action count in Planning.
    const items = view === 'decisions' ? needsItems()
      : list.filter(i => (view === 'system' ? SYSTEM_VIEWS.includes(viewOf(i)) : viewOf(i) === view));
    return { a, view, name, items, level: topLevel(items), mark: attnMark(items, name) };
  });
}

/** Everything that waits for you, from the projects' pulse (plus what has no project; never a level 1 card), each with its level for the mark. */
function needsItems() {
  const pulse = online ? state?.pulse : null;
  if (!pulse) return decisionsNow().filter(c => !c.seen && !managerSettles(c) && !c.hold && (!c.thirdParty || toSend(c)));
  return [...pulse.projects.flatMap(p => p.needs.items), ...pulse.other.items];
}

/** A mark beside each place of the menu and each section of System: the color of its most urgent notice and how many there are (urgent pulses). */
function drawNavAttention() {
  for (const { a, mark: all, level, items } of navSections()) {
    const tasks = a.dataset.view === 'operations';
    const count = unseen(items).length;
    const reading = a.querySelector('.sidebar-notices');
    if (reading) reading.textContent = count ? t('{count} {count:notice|notices}', { count }) : '';
    const notices = level && (a.closest('.system-places') || (tasks && level !== 'info'));
    const label = notices ? t('{count} {count:notice|notices}', { count: unseen(items).length }) : '';
    const mark = a.matches('.nav a[data-view="system"]') ? '' : notices
      ? `<span class="state state-${level === 'urgent' ? 'error' : level === 'important' ? 'warn' : 'neutral'}">${esc(label)}</span>`
      : tasks ? '' : all;
    let slot = a.querySelector('.nav-attn');
    if (!slot) a.append((slot = Object.assign(document.createElement('span'), { className: 'nav-attn' })));
    if (slot.innerHTML !== mark) slot.innerHTML = mark;
    if (level && mark) a.dataset.level = level;
    else delete a.dataset.level;
  }
  drawFocusBar();
}

// ---------- Today (#decisions): what waits for you, and beside it what runs now, what ended since yesterday and the next missions ----------

/** Show this many queue entries before the expandable remainder. */
const TODAY_ROWS = 6;
document.addEventListener('click', event => {
  const tile = event.target.closest?.('[data-jump]');
  if (!tile) return;
  const part = document.getElementById(tile.dataset.jump);
  if (!part) return;
  part.tabIndex = -1;
  part.focus({ preventScroll: true });
  part.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
});

/** The long messages you opened whole (by their id), kept whole when their thread is drawn again. */
const readWholeMessages = new Set();
document.addEventListener('click', event => {
  const more = event.target.closest?.('[data-read-all]');
  if (!more) return;
  if (more.dataset.readAll) readWholeMessages.add(more.dataset.readAll);
  more.previousElementSibling?.classList.remove('clamp');
  more.remove();
});

/** When, short, for a row's right column (ui/marks.js): the hour today, else yesterday, tomorrow, a weekday or the date. */
const whenShort = iso => whenAt(iso, { t, locale: locale(), now: Date.now() + skew });

/** A person's square: the manager's in the accent, yours in the line's gray, an agent's in its color; its initial. */
function avatarHtml(id, project, cls = '') {
  if (assistant() && id !== 'owner') return '<span class="av g" aria-hidden="true">' + icon('anchor') + '</span>';
  const more = cls ? ` ${cls}` : '';
  const initial = name => esc(shortName(name).charAt(0).toLocaleUpperCase(locale()) || '?');
  if (!id || id === 'manager') return `<span class="av g${more}" aria-hidden="true">${initial(t(member('manager').name ?? 'Chiefmate'))}</span>`;
  if (id === 'owner') return `<span class="av me${more}" aria-hidden="true">${initial(typeof state?.owner === 'string' ? state.owner : t('You'))}</span>`;
  const m = member(id, project);
  const color = /^#[0-9a-f]{6}$/i.test(m.color ?? '') ? m.color : faceColor(m);
  return `<span class="av${more}" style="--c:${esc(color)}" aria-hidden="true">${initial(t(m.name ?? id))}</span>`;
}

/** The task a run does, from the board (by its run). */
const runItem = r => planItemsNow().find(i => i.run === r.id) ?? null;
/** A run's steps as the design's track (ui/marks.js). */
const runSteps = r => stepsHtml(r.steps, { esc, t, name: agent => agentName(agent, r.project) });
/** A title in its project's place (a card, a row under its project): without the project's name before it. */
const titleIn = (title, project) => bareTitle(title, project ? projectName(project) : '', locale());

/**
 * A run going on, on Today: who does its step and what, its step of how many, its task and title, where it is and
 * since when, and its steps' track. It opens the run.
 */
function nowCardHtml(r, kind) {
  const item = runItem(r);
  const at = r.steps?.findIndex(s => s.status === 'running') ?? -1;
  const step = at >= 0 ? at + 1 : (r.steps?.filter(s => s.status === 'done').length ?? 0);
  const agent = r.steps?.[at]?.agent ?? r.agent ?? null;
  const who = agent ? shortName(agentName(agent, r.project)) : t('The crew');
  const active = kind === 'active';
  const doing = active ? r.doing : '';
  const label = active && step && r.steps?.length ? t('Step {step} of {count}', { step, count: r.steps.length }) : stateWords(kind, t);
  const since = r.started ? t('started {when}', { when: whenShort(r.started) }) : '';
  return `<a class="now" data-row href="#log/${esc(r.id)}"${projectStyle(r.project)}>
      <span class="now-meta">${r.project ? projectTile(r.project, 'sm') : icon('run')}<strong>${esc(projectName(r.project) || t('No project'))}</strong>
        <span class="watch-${kind}">${active ? icon('run', 'spin') : ''}${esc(label)}</span></span>
      <p class="t">${item ? `<span class="tid">${esc(itemRef(item))}</span>` : ''}${esc(titleIn(r.title, r.project))}</p>
      <div class="who">${avatarHtml(agent, r.project)}<span><b>${esc(who)}</b>${doing ? ` · ${esc(doing)}` : ''}</span></div>
      ${item?.matter || since ? `<div class="ctx">${esc(item?.matter ?? '')}<span class="w">${esc(since)}</span></div>` : ''}
      ${active ? runSteps(r) : ''}
    </a>`;
}

// A dependency belongs to the owner only if its delivery has a decision to open.
const ownerDecides = card => !card.hold && !managerSettles(card) && (!card.thirdParty || toSend(card));
const waitLinks = waits => dependencyLinks(dependencies(waits, decisionsNow()));

function dependencyLinks(waits, compact = false) {
  return waits.map(({ card, id, title, state: status }) => {
    const linked = card && ownerDecides(card);
    const where = linked ? `href="#decisions" data-prerequisite="${esc(card.id)}"` : `href="#log/${encodeURIComponent(id)}"`;
    const label = linked ? (compact ? t('See the delivery') : t('Waiting for your decision · See delivery')) : status === 'failed' ? t('Previous run failed')
      : card && managerSettles(card) ? t('With the manager')
        : card?.thirdParty ? t('Waiting for a third-party review') : t('Waiting for earlier work');
    const item = planItemsNow().find(i => i.run === id);
    return `<a class="wait-link" ${where}>${icon('clock')}<span><b>${esc(label)}</b> · ${item ? esc(itemRef(item)) + ' ' : ''}${esc(title)}</span><span class="wait-arrow" aria-hidden="true">→</span></a>`;
  }).join('');
}

// Report the other constraint alongside the delivery, when both apply. Ready
// means no visible wait, never a guarantee that the scheduler will start it.
function otherQueueWait(r) {
  return queueStart(r, () => {
    if (r.needsYou) return t('Waiting for your action');
    if (state.update?.installing) return t('Updating Chiefmate');
    if (state.power?.mode === 'standby') return t('On standby');
    if (state.power?.mode === 'stopping') return t('Stopping…');
    const busy = going().filter(run => run.project === r.project).length;
    if (r.frontWait || (busy && !joinsProject(r, busy))) return t('when the run of its project ends');
    if (going().length >= (state.parallel?.max ?? 1)) return t('when a run ends');
    return '';
  }, { includeDelivery: false });
}

function queueRowHtml({ run: r, waits, kind, reason }) {
  const item = runItem(r);
  const label = kind === 'decision' ? t('Needs your decision') : kind === 'ready' ? t('Ready in queue') : t('Blocked');
  const since = r.created ? t('in the queue since {when}', { when: whenShort(r.created) }) : '';
  return `<div class="queue-entry">
    <a class="now-queue" data-row href="#log/${esc(r.id)}"${projectStyle(r.project)}>
      <span class="now-meta">${r.project ? projectTile(r.project, 'sm') : icon('clock')}<strong>${esc(projectName(r.project) || t('No project'))}</strong><span class="queue-${kind}">${esc(label)}</span></span>
      <span class="t">${item ? `<span class="tid">${esc(itemRef(item))}</span>` : ''}${esc(titleIn(r.title, r.project))}</span>
      <span class="d">${esc([item?.matter, since].filter(Boolean).join(' · '))}</span>
      ${reason ? `<span class="queue-reason">${esc(reason)}</span>` : ''}
    </a>${dependencyLinks(waits, true)}
  </div>`;
}

function turnHtml({ run, session: s, kind }) {
  if (run) return nowCardHtml(run, kind);
  const active = kind === 'active';
  const time = active ? s.turn?.since : s.lastTurn?.at;
  const detail = [s.consulting?.name, TOOL_LABELS[s.tool] ?? s.tool, time && (active ? t('started {when}', { when: whenShort(time) }) : whenShort(time))];
  const title = s.subject || s.name || t('Live conversation open');
  return `<a class="now-session" data-row href="${esc(sessionHash(s))}">
    <span class="now-meta">${s.project ? projectTile(s.project, 'sm') : icon('msg')}<strong>${esc(projectName(s.project) || t('No project'))}</strong>
      <span class="watch-${kind}">${active ? icon('run', 'spin') : ''}${esc(stateWords(kind, t))}</span></span>
    <span class="now-topic">${esc(title)}<span class="d">${esc(detail.filter(Boolean).join(' · '))}</span></span>
  </a>`;
}

/** A run that ended, in its project's group on Today: its mark (done, failed, canceled), its task and title, when. */
const endedRowHtml = r => {
  const item = runItem(r);
  const [label, tone] = historyLabel(r);
  const lead = r.status !== 'done' ? runLead(r.status) : `<span class="lead state-${tone}">${icon(tone === 'ok' ? 'check' : tone === 'warn' ? 'flag' : 'info')}</span>`;
  return `<a class="row" data-row href="#log/${esc(r.id)}"${projectStyle(r.project)}>${lead}<span class="main"><span class="t">${item ? `<span class="tid">${esc(itemRef(item))}</span>` : ''}${esc(titleIn(r.title, r.project))}</span><span class="d">${esc([unreadRun(r) && t('New'), label, resultLine(r)].filter(Boolean).join(' · '))}</span></span><span class="w">${esc(whenShort(r.ended))}</span></a>`;
};

/** A part's head (the design's): its icon, its name, how many it holds and, at its right, the section with all of it. */
function todayTitle(selector, { icon: name, spin = false, title, count = null, href, more }) {
  const id = `${selector.slice(1).replace(/-title$/, '')}-name`;
  const html = `${icon(name, spin ? 'spin' : '')}<h2 id="${id}">${esc(title)}</h2>${count != null ? `<span class="n">${count}</span>` : ''}${href ? `<a class="more" href="${href}">${esc(more)}</a>` : ''}`;
  draw(selector, html, html);
}

// The counters jump to their own list, including on a narrow screen where
// the activity column follows the cards. Keep focus on refresh.
function drawStats({ working, opening, waiting }, { rows, counts }, ended) {
  const needs = needsItems();
  const urgent = needs.filter(n => n.urgent ?? n.level === 'urgent').length;
  const deliveries = needs.filter(n => n.kind === 'merge').length;
  const tasks = working.filter(x => x.run).length;
  const chats = working.length - tasks;
  const permissions = waiting.filter(x => x.kind === 'permission').length;
  const login = waiting.some(x => x.kind === 'login');
  const heldTasks = waiting.filter(x => x.run).length;
  const heldChats = waiting.length - heldTasks;
  const paused = waiting.filter(x => x.kind === 'paused').length;
  const showSources = !permissions && !login && !paused;
  const failed = ended.filter(x => factsForRun(x).failed).length;
  const stat = (key, n, name, label, notes, target) => {
    const note = notes.filter(Boolean).join(' · ');
    const highlight = key === 'queue' && counts.decision ? ' has-decisions' : '';
    return `<button type="button" class="stat ${key}${highlight}${n ? '' : ' zero'}" data-jump="${target}" aria-controls="${target}">
      <span class="stat-title">${icon(name, key === 'run' && n ? 'spin' : '')}${esc(label)}</span>
      <b>${n}</b>${note ? `<span class="stat-note">${esc(note)}</span>` : ''}
    </button>`;
  };
  const stats = [
    stat('you', needs.length, 'flag', t('Needs you'), [
      urgent && t('{count} urgent', { count: urgent }), deliveries && t('{count} {count:delivery|deliveries}', { count: deliveries }),
    ], 'today-you'),
    stat('run', working.length, 'run', t('Active now'), [
      tasks && t('{count} {count:task|tasks}', { count: tasks }), chats && t('{count} {count:conversation|conversations}', { count: chats }),
      opening.length && t('{count} preparing', { count: opening.length }),
    ], 'today-now-part'),
    stat('queue', rows.length, 'clock', t('In the queue'), [
      rows.length && t('{count} ready', { count: counts.ready }), counts.decision && t('{count} awaiting your decision', { count: counts.decision }),
      counts.blocked && t('{count} blocked', { count: counts.blocked }),
    ], rows.length ? 'today-queued' : 'today-now-part'),
    stat('wait', waiting.length, 'pause', t('On hold'), [
      permissions && (permissions === 1 ? t('1 permission') : t('{count} permissions', { count: permissions })),
      login && t('Sign in'), paused && t('{count} paused turns', { count: paused }),
      showSources && heldTasks && t('{count} {count:task|tasks}', { count: heldTasks }),
      showSources && heldChats && t('{count} {count:conversation|conversations}', { count: heldChats }),
    ], waiting.length ? 'today-waiting' : 'today-now-part'),
    stat('ok', ended.length, 'hoje', t('Since yesterday'), [
      failed ? t('{count} {count:failure|failures}', { count: failed }) : t('Last 24 hours'),
    ], 'today-done-part'),
  ].join('');
  const index = [...$('#today-stats').children].indexOf(document.activeElement);
  if (draw('#today-stats', stats, stats) && index >= 0) $('#today-stats').children[index]?.focus({ preventScroll: true });
  draw('#needs-count', String(needs.length), needs.length ? String(needs.length) : '');
}

/** Today: Needs you beside current work, the queue, waiting turns and recent results. */
function drawToday() {
  if (!state) return;
  const day = new Date(Date.now() + skew).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  draw('#today-date', day, esc(day.charAt(0).toLocaleUpperCase(locale()) + day.slice(1)));
  const mine = r => !archived(r.project);
  const empty = text => `<p class="panel empty">${esc(text)}</p>`;
  // Keep the last confirmed overview readable during reconnection. Its
  // controls must not act on an old task or jump to an obsolete decision.
  $('#today-stats').inert = $('#today-now').inert = !online;
  if (!online) return;
  const { runs, sessions } = activityNow();
  const turns = turnGroups(runs, sessions);
  const { working, opening, waiting } = turns;
  const queue = queueOverview(queueOrder().filter(mine), decisionsNow(), ownerDecides, otherQueueWait);
  const { rows } = queue;
  todayTitle('#today-now-title', { icon: 'run', spin: !!working.length, title: t('Now'), href: '#operations', more: t('In progress') });
  const groupHtml = (id, title, count, html) => `<div id="${id}" class="now-group" tabindex="-1" role="group" aria-label="${esc(title)}">
    <h3>${esc(title)} <span>${count}</span><button type="button" class="to-stats" data-jump="today-stats" aria-controls="today-stats">↑ ${esc(t('Back to top'))}</button></h3>${html}</div>`;
  const current = [...working, ...opening].map(turnHtml).join('');
  const queued = rows.slice(0, TODAY_ROWS).map(queueRowHtml).join('');
  const more = rows.length > TODAY_ROWS ? `<details class="fold" data-keep-open="today-queue">
    <summary>${esc(t('and {count} more', { count: rows.length - TODAY_ROWS }))}</summary>
    ${rows.slice(TODAY_ROWS).map(queueRowHtml).join('')}</details>` : '';
  const now = current + (queued ? groupHtml('today-queued', t('Queue'), rows.length, queued + more) : '')
    + (waiting.length ? groupHtml('today-waiting', t('On hold'), waiting.length, waiting.map(turnHtml).join('')) : '');
  const nowHtml = now ? `<div class="panel flush">${now}</div>` : empty(t('Nothing running nor in the queue.'));
  const focused = $('#today-now').contains(document.activeElement) && document.activeElement;
  if (draw('#today-now', nowHtml, nowHtml) && focused) {
    const next = [...document.querySelectorAll('#today-now a, #today-now summary, #today-now button')].find(a =>
      a.tagName === focused.tagName && a.href === focused.href && a.dataset.prerequisite === focused.dataset.prerequisite
        && (a.href || a.closest('.now-group')?.id === focused.closest('.now-group')?.id));
    (next ?? document.getElementById(focused.id))?.focus({ preventScroll: true });
  }
  // Keep project order. Surface failures, pending decisions and unseen results before ordinary completions.
  const since = Date.now() + skew - 86_400_000;
  const ended = (state.history ?? []).filter(r => mine(r) && r.ended && Date.parse(r.ended) >= since).sort((a, b) => Date.parse(b.ended) - Date.parse(a.ended));
  todayTitle('#today-done-title', { icon: 'clock', title: t('Since yesterday'), count: ended.length, href: '#log', more: t('History') });
  const order = (state.projects ?? []).map(p => p.id);
  const groups = [...new Set(ended.map(r => r.project))].sort((a, b) => (order.indexOf(a) + 1 || 1e3) - (order.indexOf(b) + 1 || 1e3));
  const group = id => {
    const priority = r => factsForRun(r).attention ? 0 : unreadRun(r) ? 1 : 2;
    const list = ended.filter(r => r.project === id).sort((a, b) => priority(a) - priority(b));
    const name = id ? projectName(id) : t('No project');
    const head = id ? `${projectTile(id)}<a href="${esc(projectHash(id))}">${esc(name)}</a>` : `${icon('sistema')}<span>${esc(name)}</span>`;
    const more = list.length > 3 ? `<a class="more-row" href="${esc(id ? projectHash(id, 'tasks') : '#log')}">${esc(t('and {count} more in the project', { count: list.length - 3 }))}</a>` : '';
    return `<div class="pg"${projectStyle(id)}><div class="pg-h">${head}<span class="n">${esc(t('{count} {count:run|runs}', { count: list.length }))}</span></div>${list.slice(0, 3).map(endedRowHtml).join('')}${more}</div>`;
  };
  const doneHtml = ended.length ? `<div class="panel flush">${groups.map(group).join('')}</div>` : empty(t('Nothing ended since yesterday.'));
  draw('#today-done', doneHtml, doneHtml);
  // The next missions, the soonest first; none scheduled, the part stays out.
  const { scheduled: missions } = agenda(splitAside(state.missions ?? [])[0]);
  todayTitle('#today-missions-title', { icon: 'rep', title: t('Next missions'), href: '#missions', more: t('Missions') });
  $('#today-missions').closest('.today-part').hidden = !missions.length;
  const mission = m => `<a class="row" data-row href="#missions"${projectStyle(m.project)}><span class="lead">${icon('rep')}</span><span class="main"><span class="t">${esc(m.name)}</span><span class="d">${m.project ? `${projectTile(m.project, 'sm')} ${esc(projectName(m.project))}` : ''}${m.schedule ? esc(`${m.project ? ', ' : ''}${String(m.schedule).toLocaleLowerCase(locale())}`) : ''}</span></span><span class="w">${esc(whenShort(m.next))}</span></a>`;
  const missionsHtml = missions.length ? `<div class="panel flush rows">${missions.slice(0, 5).map(mission).join('')}</div>` : '';
  draw('#today-missions', missionsHtml, missionsHtml);
  drawStats(turns, queue, ended);
}

// The usage returned separately by the server belongs to the default
// account. A weekly-only plan has no five-hour reading to wait for.
function primaryAccount() {
  const accounts = state?.accounts ?? [];
  return accounts.find(a => a.default) ?? (accounts.length === 1 ? accounts[0] : { name: t('Claude'), usage: state?.usage?.account });
}

function readingFor(a, now) {
  return accountReading(a, now, { weeklyOnly: a === state.codex && !a.usage?.five_hour });
}

const accountKey = a => `usage-account-${encodeURIComponent(a.id ?? 'default')}`;

function usageStatus(read, compact = false) {
  switch (read.status) {
    case 'login': return compact ? t('Sign-in') : t('Check sign-in');
    case 'standby': return t('On standby');
    case 'week': return compact ? t('Paused') : t('Weekly pause');
    case 'session': return compact ? t('5 h paused') : t('5-hour pause');
    case 'high': return compact && read.week.used < 0.9 ? t('High 5 h usage') : t('High usage');
    default: return '';
  }
}

function readingTime(read, compact = false) {
  if (!read.updated) return read.measured ? t('Time unknown') : '';
  const sameDay = new Date(read.updated).toDateString() === new Date(Date.now() + skew).toDateString();
  const when = sameDay ? clockTime(read.updated) : shortDate(read.updated);
  if (compact && (read.older || !sameDay)) {
    const minutes = Math.floor((Date.now() + skew - Date.parse(read.updated)) / 60_000);
    if (minutes < 60) return minutes <= 0 ? t('now') : t('{minutes} min ago', { minutes });
    const hours = Math.floor(minutes / 60);
    return hours < 48 ? t('{hours} h ago', { hours }) : t('{days} d ago', { days: Math.floor(hours / 24) });
  }
  if (read.older) return t('Old reading · {when}', { when });
  return compact ? when : t('Read {when}', { when });
}

function accountTitle(a, read) {
  const window = w => w.past ? t('Renewed, no new reading yet') : w.used == null ? t('No reading') : percent(w.used);
  const weekly = a === state.codex && !a.usage?.five_hour;
  return [a.name, !weekly && `${t('5 h')} ${window(read.five)}`, `${t('Week')} ${window(read.week)}`,
    usageStatus(read), readingTime(read)].filter(Boolean).join(' · ');
}

// Each shortcut opens its own account. Only weekly shares go on a phone.
function usageShortcut(a, now, phone) {
  const key = accountKey(a);
  if (a.credit) {
    const title = t('{account}: API credit of the month.', { account: a.name });
    return `<a href="#usage" class="usage-shortcut" data-goto="${key}" title="${esc(title)}"><strong>${esc(a.name)}</strong><span>${esc(t('Credit'))} ${percent(a.credit.share)}</span></a>`;
  }
  const read = readingFor(a, now);
  const weekly = a === state.codex && !a.usage?.five_hour;
  const title = accountTitle(a, read);
  const single = !phone && a !== state.codex && (state.accounts?.length ?? 0) <= 1;
  const share = (label, w, raw) => {
    const reset = single && !w.past ? resetLabel(raw?.resets, now, { t, locale: locale() }) : '';
    const value = !phone && w.used == null ? `<b class="uncertain">${esc(w.past ? t('Renewed') : t('No reading'))}</b>`
      : `<b class="num">${percent(w.used)}</b>`;
    return `<span class="usage-window">${label ? esc(label) + ' ' : ''}${value}${reset ? ' · ' + esc(reset) : ''}</span>`;
  };
  const shares = phone ? share('', read.week) : [!weekly && share(t('5 h'), read.five, a.usage?.five_hour),
    share(t('Week'), read.week, a.usage?.seven_day)].filter(Boolean).join(' ');
  const status = usageStatus(read, phone);
  const missing = phone ? read.week.used == null : read.missing;
  const gap = phone && missing ? (read.week.past ? t('Renewed') : t('No reading')) : '';
  const when = !read.measured || (phone && missing) ? '' : readingTime(read, phone);
  const note = [status, gap].filter(Boolean).join(' · ');
  const time = phone && read.older && when ? icon('clock') : '';
  const stamp = (note ? `<strong>${esc(note)}</strong>` : '') + (when ? `<span class="sample-time">${time}${esc(when)}</span>` : '');
  return `<a href="#usage" class="usage-shortcut" data-goto="${key}" data-status="${read.status}" title="${esc(title)}" aria-label="${esc(title)}">
    <span class="usage-values"><strong>${esc(a.name)}</strong> ${shares}</span>
    <span class="usage-stamp${read.older || missing ? ' uncertain' : ''}">${stamp}</span>
  </a>`;
}

function drawStatusbar() {
  $('#statusbar').classList.toggle('offline', !online); // a lost connection shows on phones even while typing
  if (!online) {
    const text = t('No connection to Chiefmate. Trying again…');
    draw('#statusbar', `off ${text}`, `<div class="group">${stateHtml([text, 'error'])}</div>`);
    return;
  }
  const now = Date.now() + skew;
  const phone = phoneQuery.matches;
  const list = accountList();
  const account = primaryAccount();
  const { claude } = state.ai;
  const work = barWork(going().length > 0, state.queue.filter(r => !archived(r.project)));
  const left = work?.kind === 'waiting' ? stateHtml([t("Waiting for the account's limit to reset"), 'warn'])
    : work ? stateHtml([t('{count} in the queue', { count: work.count }), 'info']) : '';
  const read = readingFor(account, now);
  const free = !account.credit && !read.older && read.five.used != null && (!read.status || read.status === 'high')
    ? spare(account.usage?.five_hour, now, t) : null;
  const summary = list.map(a => usageShortcut(a, now, phone)).join('');
  const compact = phone && (list.length > 3 || list.some(a => a.credit));
  const links = compact ? `<a class="usage-shortcut" href="#usage">${esc(t('Accounts and usage'))} ${icon('clock')}</a>`
    : `${phone ? `<span class="usage-week">${esc(t('Week'))}</span>` : ''}${summary}`;
  const html = `<div class="sb-run">${left}</div>
    <span class="sb-desk">${claude.found ? `Claude Code <span class="num">${esc(claude.version ?? '')}</span>` : esc(claude.found === false ? t('Claude Code not found') : t('Checking Claude Code…'))}</span>
    ${free ? `<span class="sb-spare">${esc(account.name)} · ${esc(t('{free} spare, renews in {left}', { free: percent(free.free), left: free.left }))} · <a href="#usage" data-goto="spending">${esc(t('Session'))}</a></span>` : ''}
    <div class="sb-usage">${links}</div>
    <span class="sb-desk">${esc(t('Free memory'))} <span class="num">${percent(state.computer.memory.free / state.computer.memory.total)}</span></span>`;
  const key = $('#statusbar').contains(document.activeElement) && document.activeElement.dataset.goto;
  if (draw('#statusbar', html, html) && key) {
    [...document.querySelectorAll('#statusbar [data-goto]')].find(a => a.dataset.goto === key)?.focus({ preventScroll: true });
  }
}
// Wait for showView to make Usage visible before jumping to an account or the session controls.
$('#statusbar').addEventListener('click', e => {
  const link = e.target.closest('a[data-goto]');
  if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const go = () => {
    const panel = document.getElementById(link.dataset.goto) ?? $('#usage');
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
  };
  if (location.hash === link.hash) return go();
  addEventListener('hashchange', go, { once: true });
  location.hash = link.hash;
});

function drawClock() {
  $('#clock').textContent = new Date().toLocaleString(locale(), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// ---------- Decisions: what waits for your decision, as cards ----------
// Built by the server (src/decisions.mjs) from the notices: a pull request or branch to merge, a proposal the manager
// triaged, a question the manager asked, something only you can do. They have a tab of their own (Decisions), as compact cards: what it is, where,
// the recommendation's verdict and one button per outcome, each with its line of what happens (ui/outcomes.js); what
// changes, the risk and the rest folded under Details. "Not now" fades a card to the end, under "Left for later"; a
// proposal's "Later" sends its item back to Planning as later.

let observedChanges = new Map();
const decisionsNow = () => (online ? state?.decisions ?? [] : []);
const decisionKind = c => (c.kind === 'cleanup'
  ? { archive: t('Archive repository'), private: t('Make private'), delete: t('Delete repository'), trash: t('Folder to the Recycle Bin') }[c.action] ?? ''
  : c.sessionPr && !c.bySession ? t('Pull request with no task') : kindWord(kindOf(c), t));
// The approval level the manager gave a card (src/decisions.mjs): 1 is the manager's to settle, 2 and 3 are yours. The
// fix of a conflict whose work you already approved is the manager's to merge too. A question asked to you, or a pull
// request that is no task's, is yours whatever its level; work someone else reviews is nobody's here to settle (the same
// rule as managerSettles in src/pulse.mjs).
const managerSettles = c => !c.thirdParty && ((c.approval === 1 && c.kind !== 'question' && !c.sessionPr) || !!c.approvedBefore);
// A delivery of someone else's project not sent yet (src/pulse.mjs toSend): only the owner's OK sends it to GitHub, after
// the manager's preview, so it waits for the owner. The screens list it in its project and matter's group (sendGroupHtml).
const toSend = c => c.kind === 'merge' && !!c.thirdParty && c.followUp?.state === 'unsent' && !!c.send;

// A merge card with no Approve (its "hold": an Approve that failed, or a conflict found first): where the fix of its
// conflict stands, in the place of the button, with a link to the fix's run.
function fixProgress(h) {
  const label = {
    queued: t('Fix queued'), running: t('Fix in progress'), ready: t('Fix ready'), merged: t('Fix merged'),
    stopped: t('Fix stopped; waiting for the manager'), session: t('Waiting for its session'),
  }[h.progress] ?? t('Waiting for the manager');
  const link = h.fix ? `: <a href="#log" data-select="${esc(h.fix.run)}">${esc(h.fix.title)}</a>` : '';
  return `<p class="decision-progress" data-state="${esc(h.progress)}"><span>${esc(label)}${link}</span></p>`;
}

/** Separate recorded facts from changes observed while this page has been open. */
function changedHtml(c) {
  const update = c.update;
  const observed = observedChanges.get(c.id);
  const stamp = at => at ? `<time datetime="${esc(at)}">${esc(shortDate(at))}</time>` : '';
  const section = (title, at, body) => `<div class="decision-changed"><div><strong>${esc(title)}</strong>${stamp(at)}</div>${body}</div>`;
  const blocks = [];
  if (update) {
    blocks.push(section(t('Task update'), update.at,
      `<p>${esc(update.note)}</p><p><b>${esc(t('Impact on the decision'))}</b> ${esc(update.reason)}</p>`));
  }
  if (observed) {
    const labels = { risk: t('Risk'), change: t('What changes'), recommend: t('Recommendation'), head: t('Version'), title: t('Title') };
    const fields = observed.fields.map(k => labels[k]).join(' · ');
    const old = observed.previous.map((v, i) => v ? `<p><b>${esc(labels[observed.fields[i]])}</b> ${esc(v)}</p>` : '').join('');
    const previous = old ? `<details data-keep-open="before-${esc(c.id)}"><summary>${esc(t('Previous wording'))}</summary>${old}</details>` : '';
    blocks.push(section(t('Change detected'), observed.at,
      `<p>${esc(t('Review before deciding: {fields}.', { fields }))}</p>${previous}`));
  }
  if (c.changed?.length) {
    const edited = c.editedAt ? `<p>${esc(t('Question edited at {time}', { time: shortDate(c.editedAt) }))}</p>` : '';
    blocks.push(section(t('Since it was asked'), null, edited + `<ul>${c.changed.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`));
  }
  return blocks.join('');
}

/** An action card's button ("act", src/actions.mjs): the app's own for it, with its confirmation; '' when it has none here. */
function actButton(c, act, kind) {
  const account = c.account ? ` data-account="${esc(c.account)}"` : '';
  const button = (attributes, text, kind) => `<button type="button" class="button${kind}" ${attributes}>${esc(text)}</button>`;
  const make = {
    resume: kind => button(`data-resume="${esc(c.run)}"`, t('Resume'), kind),
    'resume-past': () => button(`data-resume="${esc(c.run)}" data-ignore`, t('Resume past the limit'), ' secondary'),
    cancel: () => button(`data-cancel="${esc(c.run)}"${c.shelved ? ' data-shelved="1"' : ''}`, t('Cancel'), ' danger'),
    spend: kind => button(`data-session-boost="on"${account}`, t('Spend all until {time}', { time: clockTime(c.until) }), kind),
    'window-reset': kind => button(`data-window-reset-use="${esc(c.account)}"`, t('Use one window reset now'), kind),
    'reset-used': kind => (c.reset ? button(`data-reset-used="${esc(c.reset)}"`, t('Mark used'), kind) : ''),
    'sign-in': () => (c.account && offered('account-assist') ? assistButton(c) : ''),
    'reader-login': kind => button(`data-reader="login"${account}`, t('Open the sign-in window'), kind),
    engineering: kind => (c.project ? button(`data-call-engineering="${esc(c.project)}"`, t('Call engineering'), kind) : ''),
    'pull-request': kind => (c.url ? `<a class="button${kind}" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(t('Open the pull request'))}</a>` : ''),
    // Work someone else reviews: its pull request on GitHub, with the reminder copied for the owner to paste there.
    remind: kind => (c.url ? `<a class="button${kind}" href="${esc(c.url)}" target="_blank" rel="noopener" data-remind="${esc(c.followUp?.remind ?? '')}">${esc(t('Remind on GitHub'))}</a>` : ''),
    open: kind => (c.view ? `<a class="button${kind}" href="#${esc(c.view)}">${esc(c.action === 'account' ? t('See the account') : t('Open'))}</a>` : ''),
    'spare-later': kind => button(`data-spending-dismiss${account}`, t('Not now'), kind),
  };
  return make[act]?.(kind) ?? '';
}

/**
 * A card's outcomes (ui/outcomes.js): one row per button, with its line of what happens beside it; the recommended one
 * filled in white, with its tag. "button(row, kind)" draws a row's button; a question's free options share one row and line.
 */
/**
 * A card's outcomes (ui/outcomes.js) in one row of buttons, each with its line of what happens as its title; "button(row,
 * kind)" draws a row's button (a question's free options too, each a button of the row). top: what goes before them
 * (where a fix stands); more: the buttons after them (Talk about this).
 */
const QUIET_OUTCOMES = new Set(['later', 'call-later', 'spare-later']);
/** A button's line of what it does, as its title (a button drawn without one). */
const withLine = (html, line) => (html && line && !/^<(button|a)\b[^>]*\stitle=/.test(html) ? html.replace(/^<(button|a)\b/, `$& title="${esc(line)}"`) : html);
/** An outcome's label: the recommended one with its check. */
const outcomeLabel = r => `${r.recommended ? icon('check') : ''}${esc(r.label)}`;
function outcomesHtml(rows, button, top = '', more = '') {
  // The recommended one amber, with its check; what sets the card aside quiet (Discard, Not now); the rest raised.
  const style = r => (r.recommended ? ' you' : r.style === 'danger' ? ' quiet danger' : QUIET_OUTCOMES.has(r.action ?? r.act) ? ' quiet' : ' secondary');
  const html = rows.map(r => (r.options
    ? r.options.map(o => button({ option: o.option, label: o.option, recommended: o.recommended, line: r.line }, o.recommended ? ' you' : ' secondary')).join('')
    : withLine(button(r, style(r)), r.line))).join('');
  return html || top || more ? `${top}<div class="opts">${html}${more}</div>` : '';
}

/** When something came: its time (with the day, before today) and how long ago ("21:25 · 5 minutes ago"). */
function cameWhen(at, asked = false) {
  const time = new Date(at).toDateString() === new Date(Date.now() + skew).toDateString() ? clockTime(at) : shortDate(at);
  return `${time} · ${asked ? t('asked {when}', { when: relative(at) }) : relative(at)}`;
}
/** When a card came, brought up to date without drawing it again (agesNow). */
const ageHtml = (at, asked = false) => (at ? `<time data-age="${esc(at)}"${asked ? ' data-asked' : ''} title="${esc(shortDate(at))}">${esc(cameWhen(at, asked))}</time>` : '');
function agesNow(box) {
  for (const x of box.querySelectorAll('[data-age]')) {
    const text = cameWhen(x.dataset.age, 'asked' in x.dataset);
    if (x.textContent !== text) x.textContent = text;
    if ('asked' in x.dataset) x.classList.toggle('old-question', Date.now() + skew - Date.parse(x.dataset.age) >= 7 * 86_400_000);
  }
}

/**
 * Where a card is: its project's tile and name, › its task's matter (its page), when it came at the right. matter: {
 * name, href }; none: what the server calls it (label), with no tile. inMatter: on the matter's page, its name alone.
 */
/** The project whose page draws the cards now (its matters, a task's): their place line names only the matter. */
let cardsIn = null;

function whereHtml({ project = null, label = '', matter = null, age = '', inMatter = false }) {
  inMatter ||= !!project && project === cardsIn;
  const place = inMatter ? (matter ? `${icon('pasta')}<a href="${esc(matter.href)}">${esc(matter.name)}</a>` : '')
    : project ? `${projectTile(project)}<a href="${esc(projectHash(project))}">${esc(projectName(project))}</a>${matter ? `<span aria-hidden="true">›</span><a href="${esc(matter.href)}">${esc(matter.name)}</a>` : ''}`
      : `${icon('sistema')}<span>${esc(label || 'Chiefmate')}</span>`;
  return place || age ? `<div class="where">${place}${age ? `<span class="age">${age}</span>` : ''}</div>` : '';
}

/** A card's kind before its question: its icon and word (a pull request's number, linked); "" for a question. */
function kindHtml(kind, word, url = '') {
  if (!word || kind === 'question') return '';
  const inner = `${icon(KIND_ICONS[kind] ?? 'flag')}${esc(word)}`;
  return url && /^https?:\/\//i.test(url) ? `<a class="kind" href="${esc(url)}" target="_blank" rel="noopener">${inner}</a>` : `<span class="kind">${inner}</span>`;
}

/** A task's number in its project's color, linked to its page. */
const tidHtml = item => (item ? `<a class="tid" href="${esc(taskHash(item.id))}">${esc(itemRef(item))}</a>` : '');

/** The board item a card is about (src/matters.mjs): by its item, its run or its pull request; null when none. */
function cardItem(c, items = planItemsNow()) {
  return (c.item != null && items.find(i => i.id === c.item)) || (c.run && items.find(i => i.run === c.run)) || (c.url && items.find(i => i.pr === c.url)) || null;
}

/** A card's task matter, a link to the matter's page; null when its task has none. */
const cardMatter = item => (item?.matter && item.project ? { name: item.matter, href: matterHash(item.project, item.matter) } : null);

/** A crew's call in Needs you, with the call bar's buttons and the field to answer. */
function callCardHtml(c) {
  const key = callKey(c);
  const question = !!c.options?.length;
  const who = c.agent ? memberLabel(c.agent, c.project) : t('A step');
  const address = c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(t('Open the address'))}</a>` : '';
  // Its outcomes: the agent's options (its recommended one amber) or I did it, and Not now; then the agent's panel.
  const on = `data-request="${esc(c.id)}"`;
  const open = `<button type="button" class="button quiet" data-call-open="${esc(c.run)}" title="${esc(t("The agent's panel: what it is doing, its request and your conversation with it"))}">${esc(t('Open the agent'))}</button>`;
  const outcomes = outcomesHtml(callOutcomes(c, t), (r, kind) => (r.option != null
    ? `<button type="button" class="button${kind}" data-needs-done="${esc(c.run)}" ${on} data-answer="${esc(r.option)}"${r.recommended ? ` aria-label="${esc(t('{option} (recommended)', { option: r.option }))}"` : ''}>${outcomeLabel(r)}</button>`
    : r.act === 'done' ? `<button type="button" class="button${kind}" data-needs-done="${esc(c.run)}" ${on}>${outcomeLabel(r)}</button>`
      : `<button type="button" class="button${kind}" data-call-later="${esc(c.run)}" ${on}>${outcomeLabel(r)}</button>`), '', open);
  const item = cardItem({ run: c.run });
  return `<article class="decision ask" tabindex="-1" data-level="urgent" data-kind="call" data-card="call:${esc(key)}" aria-label="${esc(`${t('Calling you')}: ${who}`)}"${projectStyle(c.project)}>
      ${whereHtml({ project: c.project, label: who, matter: cardMatter(item), age: ageHtml(c.at) })}
      <p class="q">${icon('run')}${tidHtml(item)}<span>${esc(who)}</span></p>
      <div class="why open call-text">${longText(`call:${key}`, linked(c.what))}</div>
      ${question ? requestWhy(c) : ''}
      <p class="eff">${esc([c.title, waitLine(c, { t, clockTime })].filter(Boolean).join(' · '))}${address ? ` · ${address}` : ''}</p>
      ${outcomes}
      ${replyField(`req:${c.id}`, `data-needs-done="${esc(c.run)}" data-request="${esc(c.id)}"`, '', question ? undefined : t('Your answer to the agent'))}
    </article>`;
}

/** A live session's request in Needs you: a permission with its facts, never allowed unread, or a sign-in. */
function requestCardHtml(i) {
  const r = i.request;
  const permission = r.kind === 'permission';
  const word = permission ? t('Permission') : t('To do');
  const address = r.url ? `<a href="${esc(appPath(r.url) ?? r.url)}" target="_blank" rel="noopener">${esc(t('Open the address'))}</a>` : '';
  return `<article class="decision ask" tabindex="-1" data-level="${esc(i.level)}" data-kind="permission" data-card="${esc(i.id)}" aria-label="${esc(`${word}: ${i.text}`)}"${projectStyle(i.project)}>
      ${whereHtml({ project: i.project, label: t('Live session'), age: ageHtml(i.at) })}
      <p class="q">${kindHtml(permission ? 'permission' : 'action', word)}${esc(i.text)}</p>
      ${permissionFacts(r.explain, r.id)}
      ${address || r.openError ? `<p class="eff">${[address, esc(r.openError ?? '')].filter(Boolean).join(' · ')}</p>` : ''}
      <div class="opts">${needsButtons({ ...r, project: i.project }, '', true)}</div>
    </article>`;
}

/** How long work someone else reviews has waited, in words ("waiting for 9 days"). */
function waitedFor(since) {
  const hours = Math.floor((Date.now() - Date.parse(since)) / 3600_000);
  if (!(hours >= 1)) return t('waiting for less than an hour');
  if (hours < 24) return hours === 1 ? t('waiting for 1 hour') : t('waiting for {count} hours', { count: hours });
  const days = Math.floor(hours / 24);
  return days === 1 ? t('waiting for 1 day') : t('waiting for {count} days', { count: days });
}

/**
 * An entry of "Waiting for someone else's review" (src/decisions.mjs thirdPartyCard): nothing asked of you, so no level,
 * no kind word and no attention color. At a glance: the project and its number, its state on GitHub (with its mark),
 * who reviews it and how long it has waited; the delivery's brief and links (deliveredHtml); the opinion written for the reviewer folded, its verdict in the summary;
 * then your own outcomes (remind on GitHub, close).
 */
function followCardHtml(c, { outcomes, links }) {
  const f = c.followUp ?? {};
  const state = f.state ?? 'unknown';
  const words = {
    open: t('Waiting for the review on GitHub'), changes_requested: t('Changes requested on GitHub'), approved: t('Approved on GitHub, waiting for the merge'),
    merged: t('Merged on GitHub'), closed: t('Closed on GitHub'), unsent: t('Not sent yet: it waits for your OK'),
  };
  // Accepted by the reviewer's own flow, or a send that waits for another pull request: the server's line, with who
  // accepted it or what it waits for (src/decisions.mjs thirdPartyCard).
  const line = f.say ?? words[state] ?? t('Not read from GitHub yet');
  const who = f.reviewer ? t('Reviewer: {name}', { name: f.reviewer }) : t('Reviewer: nobody named on GitHub');
  const facts = [esc(who), f.since ? esc(waitedFor(f.since)) : ''].filter(Boolean).join(' · ');
  const summary = c.opinion?.short
    ? `${esc(t('Opinion for the reviewer'))}: <strong>${esc(c.opinion.short)}</strong>` : esc(t('Details'));
  const body = [
    signsHtml(c.signs?.filter(s => !s.send && s.text !== line && !Object.values(words).includes(s.text)), esc),
    c.detail ? `<div class="decision-detail-body">${md(c.detail)}</div>` : '',
    links.length ? `<div class="hint">${links.join(' · ')}</div>` : '',
  ].join('');
  const item = cardItem(c);
  const ref = refOf(c, projectCodes());
  const kind = f.overdue || state === 'changes_requested' ? 'gap' : state === 'merged' || state === 'approved' ? 'ok' : 'ext';
  return `<article class="decision ask quiet follow" tabindex="-1" data-level="info" data-kind="third-party" data-card="${esc(c.id)}" data-follow="${esc(state)}" aria-label="${esc(`${line}: ${c.title}`)}"${projectStyle(c.project)}>
      ${whereHtml({ project: c.project, label: c.label, matter: cardMatter(item), age: f.since ? esc(waitedFor(f.since)) : '' })}
      <p class="q">${kindHtml('third-party', ref, c.url)}${tidHtml(item)}${esc(titleIn(c.title, c.project))}</p>
      <div class="mis big">${stateMark(kind, line, esc)}<span class="mi">${icon('team')}${facts}</span></div>
      ${f.overdue ? `<p class="eff">${esc(t('Waiting for over a week: a reminder may help.'))}</p>` : ''}
      ${signsHtml(c.signs?.filter(s => s.send), esc)}
      ${deliveredHtml(c)}
      ${outcomes}
      <details class="decision-detail fold follow-opinion" data-detail="${esc(c.id)}"><summary>${summary}</summary>${body}</details>
    </article>`;
}

// ---------- Deliveries to send: someone else's work not sent yet, by project and matter (toSend) ----------

/** The deliveries to send in their groups: by project and by its task's matter, in the cards' order. */
function sendGroups(cards) {
  const groups = new Map();
  for (const c of cards) {
    const matter = cardItem(c)?.matter ?? '';
    const key = `${c.project}:${matter}`;
    if (!groups.has(key)) groups.set(key, { project: c.project, matter, cards: [] });
    groups.get(key).cards.push(c);
  }
  return [...groups.values()];
}

/** Where a delivery's send stands, under its title in its group: its preview ready, its last try failed, the text asked, or why its preview is no longer good. */
function sendState(c) {
  const { preview: p, failed, asked, needsPreview } = c.send ?? {};
  if (p?.state === 'ready') return t('Preview ready until {time}', { time: clockTime(p.until) });
  if (failed) return t('Not sent: {why}', { why: failed.why ?? '' });
  if (asked) return t('Text asked of the manager');
  if (p) return { expired: t('Preview expired: ask again'), changed: t('The branch changed after the preview: ask again'), used: t('Preview already used: ask again') }[p.state] ?? '';
  return needsPreview ? t('No text from the manager yet') : '';
}

/**
 * A project and matter's deliveries to send, in one card ("inMatter": on the matter's page, where both go without
 * saying): a row each, with its task, its title, where its send stands and Send; "Send the N" for them all. Each send
 * shows its preview first (openSendPreview). Their own cards (the review's opinion, Discard) are folded under it.
 */
function sendGroupHtml(g, { inMatter = false } = {}) {
  const n = g.cards.length;
  const key = `${g.project}:${g.matter}`;
  const title = t('{count} {count:delivery|deliveries} ready on your computer', { count: n });
  const level = g.cards.some(c => c.level === 'urgent') ? 'urgent' : 'important';
  const oldest = g.cards.map(c => c.at).filter(Boolean).sort()[0];
  const matter = g.matter ? { name: g.matter, href: matterHash(g.project, g.matter) } : null;
  const row = c => {
    const item = cardItem(c);
    const sub = sendState(c);
    return `<div class="drow send-row" data-send-row="${esc(c.id)}">${tidHtml(item)}<span class="dt">${esc(c.title)}${sub ? `<small class="ds">${esc(sub)}</small>` : ''}</span><button type="button" class="button secondary small" data-send="${esc(c.id)}" aria-label="${esc(t('Send: {title}', { title: c.title }))}">${esc(t('Send'))}</button></div>`;
  };
  const rest = g.cards.slice(4);
  const more = rest.length ? `<details class="fold send-more" data-detail="send-more:${esc(key)}"><summary>${esc(rest.length === 1 ? t('See the other one') : t('See the other {count}', { count: rest.length }))}</summary>${rest.map(row).join('')}</details>` : '';
  return `<article class="decision ask send-group" tabindex="-1" data-level="${level}" data-kind="send" data-card="${esc(`send:${key}`)}" aria-label="${esc(`${t('To send')}: ${title}`)}"${projectStyle(g.project)}>
      ${whereHtml({ project: g.project, matter, inMatter, age: oldest ? ageHtml(oldest) : '' })}
      <p class="q">${icon('pc')}${esc(title)}</p>
      <p class="why">${esc(n === 1 ? t('It goes only with your OK, after the preview of the title and the text the manager writes.') : t('Each one goes only with your OK, after the preview of the title and the text the manager writes.'))}</p>
      <div class="drows send-rows">${g.cards.slice(0, 4).map(row).join('')}${more}</div>
      ${n > 1 ? `<div class="opts send-all"><button type="button" class="button secondary" data-send="${esc(g.cards.map(c => c.id).join(','))}">${esc(t('Send the {count}', { count: n }))}</button></div>` : ''}
      <details class="decision-detail fold send-cards" data-detail="send-cards:${esc(key)}"><summary>${esc(n === 1 ? t('See the delivery') : t('See each delivery'))}</summary>${g.cards.map(decisionCardHtml).join('')}</details>
    </article>`;
}

// A short verdict alone can omit a condition. Keep the actual recommendation
// beside the decision, even when it comes from a review of an earlier version.
function decisionSummary(c, facts) {
  const row = (label, text, kind) => text ? `<div class="decision-fact ${kind}"><dt>${esc(label)}</dt><dd>${esc(text)}</dd></div>` : '';
  const approval = c.kind === 'merge' && !c.approve ? t('What changes') : t('If you approve');
  const verdict = c.update ? t('Recorded recommendation')
    : c.kind === 'merge' && !c.approve ? t('Review verdict') : t('Recommendation');
  const lines = [
    row(t('Watch out'), facts.risk, 'caution'),
    row(t('Needs you'), facts.needs, 'caution'),
    row(approval, facts.change, 'effect'),
    row(verdict, facts.recommendation, 'advice'),
  ].join('');
  const none = c.kind === 'merge' && !c.localReview && !facts.recommendation && !c.sessionPr && !c.hold
    ? c.reviewedBy ? t('No recommendation: the review wrote none. Read its verdict in the details.') : t('No recommendation: the manager has not reviewed this delivery yet.') : '';
  return (lines ? `<dl class="decision-facts">${lines}</dl>` : '')
    + (none ? `<p class="rec none">${icon('eye')}${esc(none)}</p>` : '');
}

function decisionCardHtml(c) {
  // Keep the report and comparison links available before the decision buttons.
  const merge = c.kind === 'merge';
  const links = [
    c.url && !merge ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(t('Open the pull request'))}</a>` : '',
    c.run && !merge ? `<a href="#log" data-select="${esc(c.run)}">${esc(t('See the run'))}</a>` : '',
    c.item ? `<a href="${esc(taskHash(c.item))}">${esc(t('See the task'))}</a>` : '',
  ].filter(Boolean);
  // The click carries what the card showed (a question's revision, a pull request's commit): an old one is refused.
  const shown = `${c.rev ? ` data-rev="${esc(c.rev)}"` : ''}${c.head ? ` data-head="${esc(c.head)}"` : ''}`;
  const button = (action, text, kind = '', extra = '') => `<button type="button" class="button${kind}" data-decide="${esc(action)}" data-card="${esc(c.id)}"${shown}${extra}>${text}</button>`;
  // Talk about this: the conversation with the manager, the card quoted (quiet, at the row's end).
  const talk = button('talk', esc(t('Talk about this')), ' quiet');
  // Its outcomes (ui/outcomes.js) in one row, the recommended one amber; a merge card with no Approve shows where its
  // fix stands first, in the place of the button.
  const prerequisite = c.kind === 'decision' ? waitLinks(cardItem(c)?.after) : '';
  const outcomes = outcomesHtml(cardOutcomes(c, t), (r, kind) => {
    if (prerequisite && r.action === 'approve') r.label = t('Approve for the queue');
    if (r.act) return actButton(c, r.act, kind);
    const option = r.option != null ? ` data-option="${esc(r.option)}"` : '';
    const marked = r.recommended && r.option != null ? ` aria-label="${esc(t('{option} (recommended)', { option: r.option }))}"` : '';
    const label = c.kind === 'question' && marked
      ? `${icon('check')}<span class="suggested">${esc(t('Suggested answer'))}</span> ${esc(r.label)}` : outcomeLabel(r);
    return button(r.action ?? 'answer', label, kind, option + marked);
  }, c.hold ? fixProgress(c.hold) : '', talk);
  // A question also takes an answer in the owner's words: with the option clicked, or alone with "Send".
  const reply = c.question ? replyField(`card:${c.id}`, `data-decide="answer" data-card="${esc(c.id)}"${shown}`) : '';
  // Its task (by its item, its run or its pull request) and matter, its pull request's number.
  const item = cardItem(c);
  const ref = refOf(c, projectCodes());
  const age = ageHtml(c.created ?? c.at, c.kind === 'question');
  // Work someone else reviews: an entry of its own follow-up fold, with the opinion for its reviewer.
  if (c.thirdParty) return followCardHtml(c, { outcomes, links });
  const facts = decisionFacts(c, t, !!prerequisite);
  const question = c.kind === 'question';
  const brief = merge && c.brief?.lines?.length ? briefHtml({ brief: c.brief }, { t, esc }) : '';
  const what = c.what && c.what !== c.title ? c.what : '';
  const explanation = what && !brief && !prerequisite && !question
    ? `<div class="decision-explanation">${longText(`explain:${c.id}`, linked(what))}</div>` : '';
  const detail = [
    brief,
    what && !explanation ? `<p class="decision-what">${linked(what)}</p>` : '',
    prerequisite && c.change ? `<p class="decision-what">${esc(c.change)}</p>` : '',
    c.facts?.length ? `<ul class="decision-glance">${c.facts.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '',
    c.detail ? `<div class="decision-detail-body">${md(c.detail)}</div>` : '',
    links.length ? `<div class="hint">${links.join(' · ')}</div>` : '',
  ].join('');
  const fold = (key, title, body) => body ? `<details class="decision-detail fold" data-detail="${esc(key)}" data-keep-open="${esc(key)}">
    <summary>${esc(title)}</summary>${body}</details>` : '';
  const caution = [
    facts.stale && [facts.stale, c.reviewAt && shortDate(c.reviewAt)].filter(Boolean).join(' '),
    facts.incomplete && t('The saved review may be incomplete. Check the pull request before deciding.'),
    merge && c.run && facts.risk.endsWith('…') && t('The warning ends in an ellipsis. Check the full report before deciding.'),
  ].filter(Boolean).join(' ');
  const review = signsHtml(c.signs, esc);
  const linkedPr = merge && ref && !c.hold && c.url && /^https?:\/\//i.test(c.url);
  const proof = merge ? deliveredHtml(c, { withBrief: false, withPr: !linkedPr }) : '';
  const waiting = merge && c.run ? queueOrder().filter(r => !archived(r.project) && r.waitsAfter?.some(w => (w.run ?? w) === c.run)) : [];
  const dependents = waiting.length ? `<div class="decision-waits">${icon('clock')}<strong>${esc(t('{count} {count:task waits|tasks wait} for this delivery', { count: waiting.length }))}</strong>
    ${waiting.map(r => `<a href="#log/${encodeURIComponent(r.id)}">${esc(r.title)}</a>`).join('')}</div>` : '';
  const detailLabel = question && what ? t('Question context') : brief && c.reviewedBy ? t('Summary and review') : t('Details');
  const details = fold(c.id, detailLabel, detail);
  // A card with no Approve now says so in red: its mark and what happened, in place of its kind.
  const word = c.hold ? (c.hold.kind === 'failed' ? t('Approve failed') : t('In conflict')) : decisionKind(c);
  const kind = kindOf(c);
  const head = c.hold ? `<span class="kind">${icon('warn')}${esc(word)}</span>` : kindHtml(kind, linkedPr ? t('View {ref}', { ref }) : merge ? ref || word : word, merge ? c.url : '');
  return `<article class="decision ask decision-card${c.hold ? ' fail' : ''}" tabindex="-1" data-level="${esc(c.level)}" data-kind="${esc(kind)}" data-card="${esc(c.id)}"${c.seen ? ' data-seen' : ''}${c.hold ? ` data-hold="${esc(c.hold.kind)}"` : ''} aria-label="${esc(`${word}: ${c.title}`)}"${projectStyle(c.project)}>
      ${whereHtml({ project: c.project, label: c.label, matter: cardMatter(item), age })}
      <p class="q">${head}${tidHtml(item)}${c.question != null ? `<span class="question-no">${esc(t('Question #{id}', { id: c.question }))}</span> ` : ''}${esc(titleIn(c.title, c.project))}</p>
      ${prerequisite}
      ${c.hold ? `<p class="decision-hold">${esc(c.hold.text)}</p>` : ''}
      ${c.moved ? `<p class="decision-moved">${esc(c.moved)}</p>` : ''}
      ${caution ? `<p class="decision-moved">${esc(caution)}</p>` : ''}
      ${changedHtml(c)}
      ${dependents}
      ${c.approvedBefore ? `<p class="decision-approved">${esc(c.approvedBefore.text)}</p>` : ''}
      ${explanation}
      ${decisionSummary(c, facts)}
      ${review || facts.quiet ? `<div class="decision-review">${review}${facts.quiet ? `<span>${esc(facts.quiet)}</span>` : ''}</div>` : ''}
      ${proof || details ? `<div class="decision-sources">${proof}${details}</div>` : ''}
      ${prerequisite ? fold(`options:${c.id}`, t('Proposal options'), outcomes) : outcomes}
      ${reply}
    </article>`;
}

// The owner's place in the section: the button focused, kept when the cards are drawn again (its card gone, the next
// card takes it). Never a field: focusing one by script would bring a phone's keyboard up. The cards decided here.
let needsPlace = null; // { card, index, text }
const needsMine = new Set();
const needsButtonsOf = card => [...card.querySelectorAll('button, a[href], summary')];
// The cards in sight: one moved into a closed fold (left for later) has left the list.
const inSight = card => !card.closest('details:not([open])');
const cardIds = box => [...box.querySelectorAll('.decision')].filter(inSight).map(x => x.dataset.card);
$('#decisions').addEventListener('focusin', ({ target }) => {
  const card = target.closest('.decision');
  needsPlace = !card || target.matches('textarea, input') ? null : { card: card.dataset.card, index: needsButtonsOf(card).indexOf(target), text: target.textContent };
});
for (const type of ['focusin', 'pointerdown']) document.addEventListener(type, ({ target }) => { if (!target.closest?.('#decisions, dialog')) needsPlace = null; });

/** A card brought into view with the focus on it, or the section's top. */
function showCard(id) {
  const found = id && [...document.querySelectorAll('#decisions .decision')].find(x => x.dataset.card === id);
  // A delivery to send: its group, where its row is (its own card is folded in it).
  const card = found && !inSight(found) ? found.closest('.send-group') ?? found : found;
  card?.focus({ preventScroll: true });
  (card ?? $('#view-decisions .view-header')).scrollIntoView({ block: 'start' });
}

/** The focus back where it was before the cards were drawn again. */
function keepPlace(box, before) {
  const away = document.activeElement;
  if (!needsPlace || currentView() !== 'decisions' || document.querySelector('dialog[open]') || (away !== document.body && !box.contains(away))) return;
  const { keep, next } = nextPlace({ card: needsPlace.card, before, after: cardIds(box) });
  const card = [...box.querySelectorAll('.decision')].find(x => x.dataset.card === (keep ?? next) && inSight(x));
  const button = keep && card && needsButtonsOf(card)[needsPlace.index];
  const to = button && button.textContent === needsPlace.text ? button : card ?? $('#needs-line');
  to.focus({ preventScroll: true });
}

/** A question closed by the manager, or by itself, with your answer half written: said with its reason, not lost in silence. */
function tellClosed(cards) {
  const drafts = [...replyDrafts].filter(([key, text]) => key.startsWith('card:') && text.trim()).map(([key]) => key.slice(5));
  for (const id of closedMeanwhile(drafts, cards.map(c => c.id), needsMine)) {
    const closed = decisionLogNow().find(e => e.kind === 'question' && e.ref === id && e.to === 'closed');
    replyDrafts.delete(`card:${id}`);
    if (closed) toast(t('The question you were answering was closed: {reason}', { reason: closed.answer ?? '' }));
  }
}

/**
 * The Needs you section: one list, the most urgent first (the crew's calls, the live sessions' requests, then the cards,
 * needsOrder in ui/needs.js), what waits for a fix, then the folds: left for later (the calls too), the level 1 ones,
 * the manager's to settle, and the board's items waiting for your action (not counted).
 */
/**
 * What of the archived projects waits in a screen's folded section: each project under its name and badge, its things
 * ("htmlOf" draws one) in the list's order.
 */
function asideByProject(list, htmlOf) {
  const ids = [...new Set(list.map(x => x.project))];
  return ids.map(id => `<div class="archive-project"><span class="archive-project-name">${projectLink(id)}</span>${projectBadge(id)}</div>${list.filter(x => x.project === id).map(htmlOf).join('')}`).join('');
}

/**
 * A card's group in Needs you: a run paused for you calls you like a step; the manager failing, the memory and the
 * backups are alarms; pushes, cleanups and the rest of the actions (sign in, a file in quarantine, what the manager asks
 * you to do outside) are what only you can do; the rest (proposals, questions, deliveries) are decisions.
 */
const CALLING_ACTIONS = new Set(['paused']);
const ALARM_ACTIONS = new Set(['manager-failing', 'memory', 'backup']);
const cardGroup = c => (c.kind === 'action'
  ? (c.question == null && CALLING_ACTIONS.has(c.action) ? 'calls' : c.question == null && ALARM_ACTIONS.has(c.action) ? 'alarms' : 'only')
  : c.kind === 'push' || c.kind === 'cleanup' ? 'only' : 'decisions');
const groupName = key => ({ calls: t('Steps calling you'), alarms: t('Failures and alarms'), decisions: t('Decisions'), send: t('Deliveries to send'), only: t('Only you can do') })[key];

// Filter the owner's cards without hiding urgent calls, permission requests or alarms.
// Leave the history and the manager's own folds available even when filtering.
const pending = { project: '', kind: '', query: '', changed: false };
const changedCard = c => !c.seen && ownerDecides(c) && (c.update || c.changed?.length || c.moved || observedChanges.has(c.id)
  || (c.sessionPr && decisionFacts(c, t).stale));
$('#changed-only').addEventListener('click', () => {
  pending.changed = !pending.changed;
  drawDecisions();
});
$('#pending-toggle').addEventListener('click', ({ currentTarget: button }) => {
  button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
});

function filterCards(cards) {
  const projects = [...new Set(cards.map(c => c.project).filter(Boolean))];
  const kinds = [...new Set(cards.map(kindOf))];
  const options = (selector, list, first, label, value) => {
    const values = [...new Set([...list, value].filter(Boolean))];
    const html = planOptions([['', first], ...values.map(k => [k, label(k)])], value);
    if ($(selector) !== document.activeElement) draw(selector, html, html);
  };
  options('#pending-project', projects, t('All projects'), projectName, pending.project);
  options('#pending-kind', kinds, t('All types'), k => kindWord(k, t), pending.kind);
  const changes = cards.filter(changedCard).length;
  if (!changes) pending.changed = false;
  const button = $('#changed-only');
  button.hidden = !changes;
  button.setAttribute('aria-pressed', String(pending.changed));
  button.textContent = t('With changes ({count})', { count: changes });
  const extra = Number(!!pending.project) + Number(!!pending.kind);
  $('#pending-toggle').textContent = extra ? t('Filters ({count})', { count: extra }) : t('Filters');
  const filtering = currentView() === 'decisions' && !!(pending.project || pending.query || pending.kind || pending.changed);
  $('#pending-reset').hidden = !filtering;
  $('#pending-results').hidden = !filtering;
  if (!filtering) return cards;
  const matches = searchWords(pending.query);
  const keep = cards.filter(c => {
    if (c.level === 'urgent' || ['alarms', 'calls'].includes(cardGroup(c))) return true;
    if (pending.changed && !changedCard(c)) return false;
    const item = cardItem(c);
    return (!pending.project || c.project === pending.project) && (!pending.kind || kindOf(c) === pending.kind)
      && matches([c.title, c.what, c.label, c.update?.note, c.update?.reason, c.project, projectName(c.project), item?.matter, item && itemRef(item), refOf(c, projectCodes()), c.question != null ? `#${c.question}` : '']);
  });
  const count = keep.filter(c => !managerSettles(c) && !c.seen && !c.hold && (!c.thirdParty || toSend(c))).length;
  $('#pending-results').textContent = t('{count} pending after filtering. Calls and urgent notices stay visible.', { count });
  return keep;
}

function setPending(project = '') {
  Object.assign(pending, { project, kind: '', query: '', changed: false });
  $('#pending-search').value = '';
  $('#pending-kind').value = '';
  $('#pending-project').value = project;
  if (state) drawDecisions();
}
$('#pending-tools').addEventListener('input', () => {
  pending.query = $('#pending-search').value.trim();
  pending.kind = $('#pending-kind').value;
  pending.project = $('#pending-project').value;
  drawDecisions();
});
$('#pending-reset').addEventListener('click', () => setPending());
document.addEventListener('click', event => {
  const target = event.target.closest('[data-prerequisite],[data-pending-project]');
  if (!target || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  const reveal = () => {
    setPending(target.dataset.pendingProject);
    const id = target.dataset.prerequisite;
    if (!id) {
      $('#view-decisions').scrollTop = 0;
      return;
    }
    const card = [...document.querySelectorAll('#decisions article[data-card]')].find(c => c.dataset.card === id);
    if (!card) return toast(t('This delivery is no longer pending.'));
    for (let parent = card.parentElement; parent; parent = parent.parentElement) {
      if (parent.matches('details')) parent.open = true;
    }
    showCard(id);
  };
  if (currentView() === 'decisions') reveal();
  else {
    window.addEventListener('hashchange', reveal, { once: true });
    location.hash = '#decisions';
  }
});

function drawDecisions() {
  // a card of an archived project ("standing"): in the folded section at the end, with its buttons, never counted
  const every = decisionsNow();
  const cards = filterCards(every.filter(c => !c.standing));
  const box = $('#decisions');
  // Work someone else reviews waits for that person: its own fold, after the rest, never counted (countedCard). Changes
  // asked or a week waiting first (a reminder may help), then the oldest. What of it is not sent yet waits for the owner
  // instead: in its project and matter's group of deliveries to send (toSend), after the cards.
  const sending = cards.filter(toSend);
  const stirs = c => Number(c.followUp?.state === 'changes_requested' || !!c.followUp?.overdue);
  const elsewhere = cards.filter(c => c.thirdParty && !toSend(c)).sort((a, b) => stirs(b) - stirs(a) || String(a.followUp?.since ?? '').localeCompare(String(b.followUp?.since ?? '')));
  const yours = cards.filter(c => !managerSettles(c) && !c.thirdParty);
  const { now: fresh, held } = needsOrder(yours.filter(c => !c.seen));
  const later = yours.filter(c => c.seen);
  const managers = cards.filter(managerSettles);
  const laterCalls = attnItems().filter(callLater);
  const fold = (key, title, list, notices = [], intro = '') => (list.length + notices.length ? `<details class="decisions-later fold" data-detail="${key}"><summary>${title}</summary>${intro}${notices.map(i => attnNotice(i)).join('')}${list.map(decisionCardHtml).join('')}</details>` : '');
  // Work someone else reviews: what may call for a reminder (changes asked, a week waiting) said in its fold's title.
  const asked = elsewhere.filter(c => c.followUp?.state === 'changes_requested').length;
  const overdue = elsewhere.filter(c => c.followUp?.overdue).length;
  const thirdTitle = [esc(t("Waiting for someone else's review ({count})", { count: elsewhere.length })),
    ...[asked && t('{count} with changes requested', { count: asked }), overdue && t('{count} waiting for over a week', { count: overdue })].filter(Boolean).map(x => `<span class="follow-sum">${esc(x)}</span>`)].join(' · ');
  const thirdIntro = `<p class="follow-intro">${esc(t('Someone else reviews and merges these pull requests: nothing here waits for you. Remind the reviewer if it takes long; closing one is up to you.'))}</p>`;
  const rest = fold('later', esc(t('Left for later ({count})', { count: later.length + laterCalls.length })), later, laterCalls)
    + fold('manager', esc(t('The manager will settle it ({count})', { count: managers.length })), managers)
    + fold('third', thirdTitle, elsewhere, [], thirdIntro);
  const log = decisionLogNow();
  const carded = cardedIds();
  const others = attnItems().filter(i => ownerNeed(i) && !carded.has(i.id) && !inCallBar(i) && !callLater(i));
  const board = attnItems().filter(i => boardWait(i) && !carded.has(i.id));
  const calls = callsNow();
  // By group (cardGroup), each under its title when there is more than one: the steps and sessions that call you, the
  // failures and alarms (first when one is urgent, else last), the decisions, the deliveries to send, what only you can do.
  const groups = { calls: [...calls.map(callCardHtml), ...others.map(requestCardHtml)], alarms: [], decisions: [], send: sendGroups(sending).map(g => sendGroupHtml(g)), only: [] };
  for (const c of fresh) groups[cardGroup(c)].push(decisionCardHtml(c));
  const urgentAlarm = fresh.some(c => cardGroup(c) === 'alarms' && c.level === 'urgent');
  const shown = ['calls', ...(urgentAlarm ? ['alarms'] : []), 'decisions', 'send', 'only', ...(urgentAlarm ? [] : ['alarms'])].filter(k => groups[k].length);
  const list = shown.map(k => `${shown.length > 1 ? `<p class="tg">${esc(groupName(k))}</p>` : ''}${groups[k].join('')}`).join('');
  const empty = list ? '' : !$('#pending-results').hidden ? `<div class="panel empty">${esc(t('No item matches these filters.'))}</div>` : `<div class="panel empty">${esc(held.length || later.length || managers.length || elsewhere.length || board.length
    ? t('Nothing needs your decision now.') : t('Nothing waits for you. What the manager can decide alone stays with the manager.'))}</div>`;
  const waits = held.length ? `<p class="tg needs-held">${esc(t('On hold, waiting for a fix ({count})', { count: held.length }))}</p>${held.map(decisionCardHtml).join('')}` : '';
  // the archived projects' cards, calls, requests and board items, one section for all
  const asideNotices = attnAside().filter(i => (ownerNeed(i) || boardWait(i)) && !carded.has(i.id) && !inCallBar(i));
  const asideCalls = callsAside();
  const asideCards = every.filter(c => c.standing);
  const asideList = [...asideCalls.map(c => ({ project: c.project, html: () => callCardHtml(c) })), ...asideNotices.map(i => ({ project: i.project, html: () => (ownerNeed(i) && !callLater(i) ? requestCardHtml(i) : attnNotice(i)) })), ...asideCards.map(c => ({ project: c.project, html: () => decisionCardHtml(c) }))];
  const aside = online ? asideFold('needs', asideList.length, asideByProject(asideList, x => x.html())) : '';
  const html = (online ? list + empty + waits : '') + rest
    + fold('board', esc(t('On the board, waiting for your action ({count})', { count: board.length })), [], board)
    + aside
    + decisionHistoryHtml(log);
  // How many wait, above: read out when it changes.
  const line = needsLine(needsItems().map(n => {
    const c = every.find(x => x.id === n.id);
    return { kind: c ? kindOf(c) : n.kind, urgent: n.urgent ?? n.level === 'urgent' };
  }), { t, esc });
  draw('#needs-line', line, line);
  // What you opened stays open when the cards are drawn again.
  const opened = [...box.querySelectorAll('details[open]')].map(d => d.dataset.detail);
  const before = cardIds(box);
  if (online) tellClosed(every);
  const chips = [...every.map(c => faceChip(c.agent ?? c.reviewedBy ?? 'manager', c.project)), ...others.map(i => faceChip(i.request?.agent, i.project)), ...calls.map(c => faceChip(c.agent ?? 'manager', c.project))];
  const context = [...every, ...calls].map(c => {
    const item = cardItem(c);
    return [item?.matter, item?.after];
  });
  const waiting = queueOrder().filter(r => r.waitsAfter?.length && !archived(r.project)).map(r => [r.id, r.title, r.waitsAfter]);
  const signature = [online, every, waiting, cards.map(c => c.id), $('#pending-results').hidden, others, board, calls, laterCalls, asideNotices, asideCalls, log, language(), chips, context];
  if (draw('#decisions', JSON.stringify(signature), html)) {
    for (const d of box.querySelectorAll('details')) if (opened.includes(d.dataset.detail)) d.open = true;
    keepPlace(box, before);
  }
  agesNow(box);
}

// Your recent decisions (src/decisions.mjs, recentDecisions), under the cards: each on record (when, what, from what to
// what, who and where), with Undo or Change answer while it has had no effect, else why not.

const decisionLogNow = () => (online ? state?.decisionLog ?? [] : []);
const decisionBy = e => ({ owner: t('you'), manager: t('the manager'), autopilot: t('the autopilot'), chiefmate: t('Chiefmate, by itself') })[e.by] ?? e.by;
const decisionVia = e => ({ app: t('in the app'), remote: t('through the remote access'), cli: t('from the command line'), auto: t('automatically'), manager: t('in your conversation with the manager') })[e.via] ?? e.via;
const undoBlockWord = block => ({
  final: t("can't be undone"), undone: t('undone'), read: t('already read'), started: t('its task started'), used: t('permission used'),
  expired: t('expired'), ended: t('the run ended'), changed: t('changed since'), gone: t('no longer exists'),
})[block] ?? '';

function historyRowHtml(e) {
  // An answer (to a question, a request) is answered again; the rest is undone.
  const answer = ['question', 'request'].includes(e.kind) && e.to === 'answered';
  const action = e.canUndo
    ? `<button type="button" class="button secondary small" data-undo="${esc(e.id)}">${esc(answer ? t('Change answer') : t('Undo'))}</button>`
    : `<span class="history-block">${esc(undoBlockWord(e.block))}</span>`;
  const change = `${decisionWord(e.from)} → ${decisionWord(e.to)}`;
  const today = new Date(e.at).toDateString() === new Date().toDateString();
  const facts = [
    e.title ? esc(e.label) : '',
    esc(e.undoes ? t('undo: {change}', { change }) : change),
    e.answer ? `"${esc(e.answer)}"` : '',
    esc(`${decisionBy(e)}, ${decisionVia(e)}`),
  ].filter(Boolean).join(' · ');
  return `<li class="history-row"${e.undone ? ' data-undone' : ''}>
      <span class="history-when num" title="${esc(shortDate(e.at))}">${esc(today ? clockTime(e.at) : shortDate(e.at))}</span>
      <div class="history-text"><span class="primary">${esc(firstLine(e.title) || e.label)}</span><span class="hint">${facts}</span></div>
      <div class="history-action">${action}</div>
    </li>`;
}

function decisionHistoryHtml(log) {
  if (!log.length) return '';
  const open = log.filter(e => e.canUndo).length;
  const title = open
    ? t('Your recent decisions ({count}) · {open} can still change', { count: log.length, open })
    : t('Your recent decisions ({count})', { count: log.length });
  return `<details class="decision-history fold" data-detail="history"><summary>${esc(title)}</summary>
      ${hintHelp(t('The last day, newest first.'), t('What has had no effect yet (a task not started, an answer the agent has not read) can be undone or answered again; a merge cannot.'), { key: 'decision-history' })}
      <ol>${log.map(historyRowHtml).join('')}</ol></details>`;
}

/** "Talk about this": the conversation with the manager, your message started with the item quoted. */
function talkAbout(c) {
  if (currentView() !== 'manager') location.hash = '#manager';
  const box = $('#message');
  const quote = t('About {what} ("{title}"): ', { what: c.label, title: c.title });
  if (!box.value.includes(quote)) box.value = `${quote}${box.value}`;
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
}

// "Remind on GitHub": the link opens the pull request; the reminder goes to the clipboard, to paste there.
$('#decisions').addEventListener('click', ({ target }) => {
  const link = target.closest('[data-remind]');
  const text = link?.dataset.remind;
  if (!text || !navigator.clipboard?.writeText) return;
  navigator.clipboard.writeText(text).then(() => toast(t('Reminder copied: paste it on GitHub.')), () => null);
});

/** A click on a card's button, in Sua vez or on a matter's page. */
// ---------- The send preview: what goes to GitHub, before the owner's OK (src/localpr.mjs, previewOf) ----------

/** Whether a send can be confirmed now: the manager's preview good now, or, in the owner's own repository with none, the delivery's own text. */
const sendReady = c => c.send?.preview?.state === 'ready' || (!!c.send && !c.send.preview && !c.send.needsPreview);

/** Why a send can't be confirmed now, in its preview's place. */
function previewWhy(c) {
  const p = c.send.preview;
  if (c.send.asked) return t('Asked of the manager {when}.', { when: relative(c.send.asked) });
  if (p?.state === 'expired') return t("The manager's preview was good until {time}. Ask again.", { time: clockTime(p.until) });
  if (p?.state === 'changed') return t("The branch changed after the manager's preview, which was of commit {tip}. Ask again.", { tip: p.tip.slice(0, 7) });
  if (p?.state === 'used') return t('This preview already went with a send. Ask again.');
  return t('Not written by the manager yet.');
}

/** One send in the preview: where it goes, the commit the OK covers, its title and its text, or why they aren't there. */
function sendBlockHtml(c, one) {
  const s = c.send;
  const p = s.preview?.state === 'ready' ? s.preview : null;
  const ready = sendReady(c);
  // A translation with code in it: its values marked, then each mark in its code.
  const mark = k => `\u0001${k}\u0001`;
  const coded = (html, values) => Object.entries(values).reduce((h, [k, v]) => h.replace(mark(k), `<code>${esc(v)}</code>`), html);
  const facts = [
    [t('Repository'), `<code>${esc(s.repo)}</code>`],
    [t('Branch'), coded(esc(t('{branch} into {base}', { branch: mark('branch'), base: mark('base') })), { branch: s.branch, base: p?.base ?? s.base })],
    p ? [t('Commit'), coded(esc(t('{tip}, the tip of the branch, which your OK covers', { tip: mark('tip') })), { tip: p.tip.slice(0, 7) })] : null,
    [t('Title'), ready ? esc(p?.title ?? s.title) : `<span class="send-tbd">${esc(s.preview ? t('Comes with the new preview.') : t('Not written yet.'))}</span>`],
  ].filter(Boolean);
  const text = p ? md(p.body) : ready ? `<p>${esc(t("The delivery's own text: its summary and the review's report."))}</p>` : `<p>${esc(previewWhy(c))}</p>`;
  return `<section class="send-block">${one ? '' : `<h3>${esc(c.title)}</h3>`}<dl class="send-facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>
    <p class="send-text-label">${esc(p ? t('Text of the pull request, good until {time}', { time: clockTime(p.until) }) : t('Text of the pull request'))}</p><div class="send-text${ready ? '' : ' send-tbd'}">${text}</div></section>`;
}

// A Confirm or an Ask on its way: no other preview opens meanwhile.
let sendBusy = false;

/**
 * The preview of one or more sends, before anything goes: for each, where it goes, the commit the owner's OK covers and
 * the title and the text the manager wrote for whoever reviews, while good (an hour, one send, that commit); else where
 * its preview stands. Confirm sends the ready ones, each the owner's OK bound to the preview shown here (the server
 * refuses one changed since); Ask asks the manager for the rest.
 */
async function openSendPreview(list) {
  const dialog = $('#send-preview');
  if (dialog.open || sendBusy) return;
  const ready = list.filter(sendReady);
  const missing = list.filter(c => !sendReady(c));
  const one = list.length === 1;
  const own = list.every(c => !c.send.preview && !c.send.needsPreview);
  const lead = own ? t("It goes to your own repository with the delivery's own title and text. Your confirmation is kept as your OK for this send.")
    : !missing.length ? (one ? t('The manager wrote the title and the text for whoever reviews. The send goes only with your confirmation, kept as your OK for this commit, with this title and this text.')
      : t('The manager wrote the titles and the texts for whoever reviews. The sends go only with your confirmation, kept as your OK for each commit, with these titles and texts.'))
      : !ready.length ? (one ? t("This pull request has no title and text from the manager that are good now. Without them, the send can't be confirmed.")
        : t("These pull requests have no titles and texts from the manager that are good now. Without them, the sends can't be confirmed."))
        : t("Only {count} {count:send has|sends have} a title and a text from the manager that are good now, and only {count:it|they} can be confirmed.", { count: ready.length });
  $('#send-preview-title').textContent = one ? t('Preview of the pull request') : t('Preview of the {count} pull requests', { count: list.length });
  $('#send-preview-lead').textContent = lead;
  $('#send-preview-list').innerHTML = list.map(c => sendBlockHtml(c, one)).join('');
  $('#send-preview-final').hidden = !ready.length;
  const ask = $('#send-preview-ask');
  ask.hidden = !missing.length;
  ask.classList.toggle('secondary', !!ready.length);
  ask.textContent = missing.length === 1 ? t('Ask the manager for the text') : t('Ask the manager for the {count} texts', { count: missing.length });
  const yes = $('#send-preview-yes');
  yes.hidden = !ready.length;
  yes.textContent = ready.length === 1 ? t('Confirm the send') : t('Confirm the {count} sends', { count: ready.length });
  dialog.returnValue = '';
  dialog.showModal();
  dialog.scrollTop = 0;
  const answer = await new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }));
  sendBusy = answer === 'yes' || answer === 'ask';
  try {
    if (answer === 'yes') await confirmSends(ready);
    else if (answer === 'ask') await askPreviews(missing);
  } finally {
    sendBusy = false;
  }
}

/** The owner's Confirm: each send, one after the other, with the preview the dialog showed ("none": it showed none). */
async function confirmSends(list) {
  let sent = 0;
  const notes = [];
  for (const c of list) {
    needsMine.add(c.id);
    try {
      const r = await api('/api/decide', { card: c.id, action: 'send', preview: c.send.preview?.at ?? 'none' });
      if (r.done === 'pr_opened') sent++;
      else notes.push(t('Not sent: {why}', { why: r.why ?? '' }));
    } catch (error) {
      notes.push(error.message);
    }
  }
  toast([sent === 1 ? t('Sent: the pull request is open on GitHub.') : sent ? t('{count} sent: their pull requests are open on GitHub.', { count: sent }) : '', ...notes].filter(Boolean).join(' '));
  await refresh();
}

/** The owner's Ask: the manager writes each send's title and text and runs its dry run, which the card then shows. */
async function askPreviews(list) {
  let asked = 0;
  const notes = [];
  for (const c of list) {
    try {
      await api('/api/decide', { card: c.id, action: 'ask-preview' });
      asked++;
    } catch (error) {
      notes.push(error.message);
    }
  }
  toast([asked === 1 ? t('Asked: the manager writes the text, and the card shows it for you to confirm.')
    : asked ? t('Asked: the manager writes the {count} texts, and the cards show them for you to confirm.', { count: asked }) : '', ...notes].filter(Boolean).join(' '));
  await refresh();
}

// The review stays off the approval path. Check the branch even when an opinion is already on file.
async function openLocalReview(c, button) {
  button.disabled = true;
  const ask = (action, shown) => api('/api/decide', { card: c.id, action, head: shown?.head, rev: shown?.rev });
  try {
    let result = await ask('check-review');
    if (result.done === 'review_preview') {
      const text = [
        c.title,
        result.changed ? t('The version changed. Request a new review.') : '',
        t('The manager will read the request, reports and local changes for version {version} using {tool} on {account}.', {
          version: result.head.slice(0, 10), tool: result.tool, account: result.account,
        }),
        t('This uses the account plan once. It does not repeat the task, approve, send or merge anything.'),
      ].filter(Boolean).join('\n\n');
      if (!await confirmDialog(t('Request final review'), text, t('Request review'))) return;
      result = await ask('request-review', result);
    }
    if (result.done === 'review_saved') {
      const label = { ready: t('Ready for a decision'), changes: t('Changes needed'), uncertain: t('Insufficient evidence') }[result.verdict];
      const version = t('Independent opinion on version {version} · {time}', { version: result.head.slice(0, 10), time: shortDate(result.at) });
      await confirmDialog(version, [c.title, label, result.reason].join('\n\n'), null);
    } else if (result.done === 'review_started') toast(t('Review requested. The opinion will appear on this card.'));
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
    await refresh();
  }
}

async function onDecide(event) {
  const button = event.target.closest('[data-decide]');
  if (!button) return;
  const c = decisionsNow().find(x => x.id === button.dataset.card);
  if (!c) return;
  const action = button.dataset.decide;
  if (action === 'check-review') return openLocalReview(c, button);
  if (action === 'talk') return talkAbout(c);
  // Merging and closing a pull request are confirmed, saying they can't be undone: the click is your authorization (src/merge.mjs).
  const how = c.url ? t('Chiefmate merges the pull request on GitHub.') : t('Chiefmate merges the branch into the branch checked out in your clone; nothing is sent to GitHub.');
  if (c.kind === 'merge' && action === 'approve' && !(await confirmDialog(t('Approve and merge'), [`${c.label}: ${c.title}. ${how}`, c.sessionPr ? t('Nobody of the crew reviewed it.') : '', c.checksFailed ? c.risk : ''].filter(Boolean).join(' '), t('Approve'), t("A merge can't be undone from Chiefmate.")))) return;
  // Sending a local delivery to GitHub as a pull request: its preview first, where the owner's Confirm is their OK for
  // that commit, title and text (openSendPreview); what reaches GitHub stays there.
  if (c.kind === 'merge' && action === 'send' && c.send) return openSendPreview([c]);
  if (c.kind === 'merge' && action === 'retry' && !(await confirmDialog(t('Try the merge again'), `${c.label}: ${c.title}. ${c.hold?.text ?? ''} ${how}`, t('Try again'), t("A merge can't be undone from Chiefmate.")))) return;
  const closes = c.sessionPr ? t('The pull request is closed on GitHub, without merging it; its branch stays, and it can be reopened there.')
    : c.url ? t('The pull request is closed on GitHub; it can be reopened there.') : t('The branch stays in your clone, not merged.');
  // Work someone else reviews: closing it is yours alone, and whoever reviews it sees it closed.
  if (c.kind === 'merge' && action === 'discard' && c.thirdParty && c.url
    && !(await confirmDialog(t('Close this pull request'), `${c.label}: ${c.title}. ${closes} ${t('Whoever reviews it sees it closed, with nothing merged.')}`, t('Close'), t("This can't be undone from Chiefmate.")))) return;
  if (c.kind === 'merge' && action === 'discard' && !(c.thirdParty && c.url) && !(await confirmDialog(t('Discard this work'), `${c.label}: ${c.title}. ${closes}`, t('Discard'), t("This can't be undone from Chiefmate.")))) return;
  // Allowing a main-branch push is confirmed too: it lets the manager send that branch to GitHub once, with its risk.
  // The permission can be taken back until it is used; what is sent stays sent.
  const used = t('You can take the permission back until it is used; what is sent to GitHub then stays there.');
  if (c.kind === 'push' && action === 'approve' && !(await confirmDialog(t('Allow this push'), `${c.title}. ${c.what} ${c.change} ${c.risk ?? ''}`.trim(), t('Allow push'), used))) return;
  // And a cleanup: archiving or making a repository private is confirmed; deleting one or moving a folder to the
  // Recycle Bin (level 3) takes a strong confirmation. The permission can be taken back until the manager uses it.
  if (c.kind === 'cleanup' && action === 'approve') {
    const back = t('You can take the permission back until the manager uses it.');
    const sure = c.approval === 3
      ? await strongConfirm(t('Allow this change'), [c.title, c.what, c.change, c.risk, `${back} ${c.after}`].filter(Boolean).join('\n\n'), t('Allow once'), c.action === 'trash' ? t('RECYCLE') : t('DELETE'))
      : await confirmDialog(t('Allow this change'), `${c.title}. ${c.what} ${c.change}`, t('Allow once'), `${back} ${c.after}`);
    if (!sure) return;
  }
  // Restarting the computer takes a strong confirmation, as shutting it down: no accidental click.
  if (c.restartYes && action === 'answer' && button.dataset.option === c.restartYes
    && !(await strongConfirm(t('Restart the computer'), [c.title, c.what].filter(Boolean).join('\n\n'), c.restartYes, t('RESTART')))) return;
  // What the owner wrote goes with the answer; "Send" needs something written.
  const note = action === 'answer' ? replyText(`card:${c.id}`) : '';
  if (button.hasAttribute('data-reply-send') && !note) return toast(t('Write your answer first.'));
  needsMine.add(c.id);
  const card = button.closest('.decision');
  for (const b of card.querySelectorAll('button')) b.disabled = true;
  try {
    const r = await api('/api/decide', { card: c.id, action, option: button.dataset.option, note, rev: button.dataset.rev, head: button.dataset.head });
    if (r.done === 'answered') replyDrafts.delete(`card:${c.id}`);
    // What can be undone gets the band ("Done: … Undo"); the rest (a merge, a discard, a restart) only the toast.
    const answer = [r.answer, r.note].filter(Boolean).join(' — ');
    const word = r.done === 'answered' ? t('answered "{answer}"', { answer }) : decisionWord(r.done);
    if (r.logged) showUndo(r.logged, word, c.title);
    else {
      toast({
        merged: [t('Merged.'), r.merge?.copiesNote].filter(Boolean).join(' '), discarded: c.thirdParty && c.url ? t('Closed on GitHub.') : t('Discarded.'),
        already_merged: c.sessionPr ? t('It was already merged.') : t('Branch already merged'), branch_deleted: t('Local branch deleted'),
        already_closed: t('It was already closed on GitHub.'), changed: t('It changed since it was shown: nothing was merged. Look at it again.'),
        waiting_fix: c.sessionPr ? t('Nothing was merged: see why on the card.') : t('Already approved: nothing was merged again. The card shows how its fix goes.'),
        approved: t('Approved: it becomes a task for its agent, in its turn.'), postponed: t('Back to Planning, as Future: nothing was lost.'),
        allowed: t('Allowed: the manager may send it once now.'),
        pr_opened: t('Sent: the pull request is open on GitHub.'), send_failed: t('Not sent: {why}', { why: r.why ?? '' }),
        refused: t('Refused: the manager is told.'), answered: t('Answer sent to the manager: {answer}', { answer }),
      }[r.done] ?? word);
    }
  } catch (error) {
    toast(error.message);
    for (const b of card.querySelectorAll('button')) b.disabled = false;
  }
  await refresh();
}
$('#decisions').addEventListener('click', onDecide);
$('#matter-needs').addEventListener('click', onDecide);
$('#project-you').addEventListener('click', onDecide);
$('#task-needs').addEventListener('click', onDecide);
// A delivery's Send in its group, and Send the N: the preview first (openSendPreview).
function onSend(event) {
  const button = event.target.closest('[data-send]');
  if (!button) return;
  const ids = button.dataset.send.split(',');
  const list = decisionsNow().filter(c => ids.includes(c.id) && c.send);
  if (list.length) openSendPreview(list);
}
$('#decisions').addEventListener('click', onSend);
$('#matter-needs').addEventListener('click', onSend);
$('#project-you').addEventListener('click', onSend);
$('#task-needs').addEventListener('click', onSend);

// ---------- Manager ----------

// The events Chiefmate tells the manager about (src/news.mjs), as the app names them.
const newsEvent = kind => ({
  run_finished: t('run finished'), run_failed: t('run failed'), run_paused: t('run paused'), pr_ready: t('pull request ready'), merged: t('merged'),
  merge_failed: t('merge failed'), needs_you: t('needs you'), update_installed: t('update installed'), update_blocked: t('update blocked'),
  memory_alert: t('memory alert'), usage_alert: t('usage alert'), session_ended: t('live session ended'), plan_proposed: t('new proposal'),
  idle: t('empty queue'), autopilot_report: t('autopilot report'), watchdog: t('watchdog'),
  away: t('away mode on'), back: t('back from away mode'), owner_decided: t('your decision'), push_allowed: t('push allowed'), cleanup_allowed: t('cleanup allowed'), owner_request: t('request from an agent in charge'), power: t('power mode'),
  owner_working: t('you working now'), defect: t('defect reported'), agent_message: t('message from an agent'), focus: t('focus changed'),
  run_parked: t('run parked'), quarantine: t('antivirus quarantine'), session_spare: t('session with usage to spare'),
  conflict: t('pull request in conflict'), question_closed: t('question closed by itself'),
  lead_forward: t('passed on by a team lead'), window_reset: t('window reset'), summary: t('summary of the day'), older: t('earlier events'),
  pr_accepted: t('pull request accepted outside GitHub'), send_unblocked: t('send no longer waiting'),
  reminder: t("manager's reminder"),
}[kind] ?? kind);

// Who wrote an agent's message to the manager (a live session or a step of a run, from the command line).
const senderName = s => {
  if (assistant()) return s?.kind === 'session' ? t('Project conversations') : t('Tasks');
  const agent = s?.agent ?? t('An agent');
  if (s?.kind === 'session') return t('{agent} · session {name}', { agent, name: s.name ?? s.id });
  if (s?.kind === 'step') return t('{agent} · step {step} of {run}', { agent, step: s.step ?? '?', run: s.name ?? s.id });
  return agent;
};

const IMAGE_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="1.5" y="2.5" width="13" height="11" rx="1"/><circle cx="5.5" cy="6" r="1.3"/><path d="M1.5 12.5l4-4 3 3 2-2 4 4"/></svg>';

/**
 * The thumbnails of a message's images (conversation: "manager" or "session/<id>"), each opening the image whole in the
 * app's viewer (a new tab with Ctrl or the middle button). One deleted after 30 days becomes a short line in its place
 * (see the "error" listener below).
 */
function imagesHtml(conversation, ids) {
  if (!ids?.length) return '';
  return `<div class="msg-images">${ids.map(id => `<a class="msg-image" href="${esc(imageUrl(conversation, id))}" target="_blank" rel="noopener" data-attachment title="${esc(t('Open the image'))}"><img src="${esc(imageUrl(conversation, id))}" alt="${esc(t('Attached image'))}" loading="lazy"></a>`).join('')}</div>`;
}

/** An attached image, whole, in the file viewer (#viewer): fit to the screen or at its size, and a tab of its own. */
function openAttachment(link) {
  viewer.token++;
  releaseLocalPdf();
  Object.assign(viewer, { info: { kind: 'image', name: t('Attached image'), ref: {} }, zoom: false, sheet: 0, gallery: [], index: -1 });
  $('#viewer-name').textContent = t('Attached image');
  $('#viewer-name').title = '';
  $('#viewer-facts').textContent = link.closest('.msg')?.querySelector('.msg-meta')?.textContent ?? '';
  $('#viewer-tools').innerHTML = `<button type="button" class="button secondary small" data-viewer="zoom" aria-pressed="false">${esc(t('Actual size'))}</button><a class="button secondary small" href="${esc(link.href)}" target="_blank" rel="noopener">${esc(t('Open in a tab'))}</a>`;
  const body = $('#viewer-body');
  body.dataset.kind = 'image';
  body.innerHTML = `<div class="viewer-stage"><img src="${esc(link.href)}" alt="${esc(t('Attached image'))}" data-viewer="zoom"></div>`;
  if (!$('#viewer').open) $('#viewer').showModal();
}

document.addEventListener('click', event => {
  const link = event.target.closest?.('a[data-attachment]');
  // Ctrl, Shift or the middle button: the browser's own new tab or window.
  if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  openAttachment(link);
});

// ---------- Images attached to a message (ui/images.js; src/attachments.mjs on the server) ----------

// Each message field's images before it goes: its conversation, and the chips { key, url, status, id, error }. Each
// image goes up as soon as it is chosen, pasted or dropped; the message then carries the ids.
const attachments = {
  manager: { field: '#message', conversation: () => 'manager', list: [], box: null },
  live: { field: '#live-text', conversation: () => (liveChat.id ? `session/${liveChat.id}` : null), list: [], box: null },
};
let imageKeys = 0;

/** The image as it goes: reduced when its long side is over IMAGE_SIDE (a PNG stays PNG); refused when unreadable. */
async function fitImage(file) {
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    // Not one the browser draws: one of the kinds taken goes as it is (the server checks its bytes).
    if (IMAGE_TYPES.includes(file.type)) return file;
    throw new Error(t('Only PNG, JPEG, WebP and GIF images can be attached.'));
  }
  const target = resizeTo(bitmap.width, bitmap.height, file.type);
  if (!target) {
    bitmap.close?.();
    return file;
  }
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: target.width, height: target.height });
  const context = canvas.getContext('2d');
  if (target.type === 'image/jpeg') {
    context.fillStyle = '#fff'; // JPEG has no transparency
    context.fillRect(0, 0, target.width, target.height);
  }
  context.drawImage(bitmap, 0, 0, target.width, target.height);
  bitmap.close?.();
  const blob = await new Promise(resolve => canvas.toBlob(resolve, target.type, 0.88));
  if (!blob) throw new Error(t('Only PNG, JPEG, WebP and GIF images can be attached.'));
  return blob;
}

/** Adds images, or files to return, to a message field (which: "manager" or "live"), up to MAX_IMAGES, each sent up at once. */
async function addImages(which, files) {
  const a = attachments[which];
  const conversation = a.conversation();
  if (!conversation) return;
  for (const file of files) {
    if (conversation !== a.conversation()) break;
    if (a.list.length >= MAX_IMAGES) {
      toast(t('At most {count} images per message.', { count: MAX_IMAGES }));
      break;
    }
    if (!String(file.type).startsWith('image/')) {
      if (!state?.returns?.length) toast(t('Only PNG, JPEG, WebP and GIF images can be attached.'));
      else await addReturn(which, file, conversation);
      continue;
    }
    const chip = { key: `i${++imageKeys}`, url: URL.createObjectURL(file), status: 'uploading', id: null, error: null };
    a.list.push(chip);
    drawImageChips(which);
    try {
      const blob = await fitImage(file);
      if (blob.size > MAX_IMAGE_BYTES) throw new Error(t('The image is too big: at most {size} MB.', { size: MAX_IMAGE_BYTES / 1024 / 1024 }));
      const saved = await uploadImage(conversation, blob);
      Object.assign(chip, { status: 'ready', id: saved.id });
    } catch (error) {
      Object.assign(chip, { status: 'error', error: error.message });
      toast(error.message);
    }
    // Taken out meanwhile, or the field moved to another session's conversation: it stays out.
    if (a.list.includes(chip) && a.conversation() === conversation) drawImageChips(which);
  }
}

/** Adds a file the owner returns to a message field: it is saved in its project only when the message goes. */
async function addReturn(which, file, conversation) {
  const a = attachments[which];
  const chip = { key: `i${++imageKeys}`, url: null, name: file.name, status: 'uploading', id: null, error: null };
  a.list.push(chip);
  drawImageChips(which);
  try {
    const saved = await uploadReturn(file);
    Object.assign(chip, { status: 'ready', id: saved.id, name: saved.name, project: saved.project });
  } catch (error) {
    Object.assign(chip, { status: 'error', error: error.message });
    toast(error.message);
  }
  if (a.list.includes(chip) && a.conversation() === conversation) drawImageChips(which);
  else if (chip.id && ![...liveDrafts.values()].some(d => d.list.includes(chip))) api('/api/returns', { remove: chip.id }).catch(() => {}); // taken out meanwhile
}

/** The attach buttons, once there are files that may be returned: their name, and the files the picker shows. */
function drawAttachButtons() {
  const names = (state?.returns ?? []).map(r => r.name);
  const [word, long, wordShown, longShown] = names.length
    ? ['Attach', 'Attach images, or a file you return', t('Attach'), t('Attach images, or a file you return')]
    : ['Image', 'Attach images', t('Image'), t('Attach images')];
  const accept = ['image/*', ...new Set(names.map(n => n.slice(n.lastIndexOf('.'))).filter(x => x.startsWith('.')))].join(',');
  for (const { button, input } of Object.values(attachments)) {
    if (!button || (button.dataset.tTitle === long && input.accept === accept)) continue;
    input.accept = accept;
    Object.assign(button.dataset, { tLabel: long, tTitle: long });
    button.setAttribute('aria-label', longShown);
    button.title = longShown;
    const span = button.querySelector('span');
    span.dataset.t = word;
    span.textContent = wordShown;
  }
}

const toReturn = which => attachments[which].list.filter(c => !c.url && c.status === 'ready');

/**
 * Saves the files to return of a message field in their projects. Returns what came of each one, in words ([] with none
 * attached), or null when they could not go (they stay attached).
 */
async function sendReturned(which) {
  const a = attachments[which];
  const chips = toReturn(which);
  if (!chips.length) return [];
  for (const c of chips) c.status = 'uploading';
  drawImageChips(which);
  try {
    const { results } = await api('/api/returns', { ids: chips.map(c => c.id) });
    // The live field may have switched conversations while this request was in flight.
    for (const chip of chips) {
      const list = [a.list, ...[...liveDrafts.values()].map(d => d.list)].find(items => items.includes(chip));
      if (list) list.splice(list.indexOf(chip), 1);
    }
    return results.map(r => r.text);
  } catch (error) {
    for (const c of chips) c.status = 'ready';
    toast(error.message);
    return null;
  } finally {
    drawImageChips(which);
  }
}

/** The ids of the images ready to go with the message, or null (with a word) while one is still going up. */
function readyImages(which) {
  const list = attachments[which].list;
  if (list.some(c => c.status === 'uploading')) {
    toast(list.some(c => c.status === 'uploading' && !c.url) ? t('Wait: the file is still being sent.') : t('Wait: an image is still being sent.'));
    return null;
  }
  return list.filter(c => c.status === 'ready' && c.url).map(c => c.id);
}

function clearImages(which) {
  const a = attachments[which];
  for (const c of a.list) if (c.url) URL.revokeObjectURL(c.url);
  a.list = [];
  drawImageChips(which);
}

const removeLabel = c => (c.url ? t('Remove image') : t('Remove the file'));

/** The chips of the images (and of the files to return) about to go, each with its state in words (going up, not sent and why) and a button to take it out. */
function drawImageChips(which) {
  const a = attachments[which];
  if (!a.box) return;
  a.box.hidden = !a.list.length;
  const state = c => (c.status === 'uploading' ? `<span class="image-state">${esc(c.url ? t('Sending the image…') : t('Sending the file…'))}</span>`
    : c.status === 'error' ? `<span class="image-state"><strong>${esc(t('Not sent:'))}</strong> ${esc(c.error)}</span>` : '');
  a.box.innerHTML = a.list.map(c => `<span class="image-chip ${c.status}">
      ${c.url ? `<span class="image-thumb"><img src="${esc(c.url)}" alt="${esc(t('Attached image'))}"></span>` : `<span class="image-state"><b>${esc(c.name)}</b>${c.status === 'ready' ? `<br>${esc(t('It is saved in {project} when you send.', { project: projectName(c.project) }))}` : ''}</span>`}${state(c)}
      <button type="button" class="image-remove" data-image-remove="${esc(c.key)}" aria-label="${esc(removeLabel(c))}" title="${esc(removeLabel(c))}">×</button></span>`).join('');
}

// An image that no longer loads: in a message (deleted after 30 days), its placeholder; in a chip (a file that is no
// image), a plain frame instead of the browser's broken picture.
document.addEventListener('error', event => {
  if (event.target?.tagName !== 'IMG') return;
  const thumb = event.target.closest('.image-thumb');
  if (thumb) {
    thumb.classList.add('broken');
    thumb.innerHTML = IMAGE_ICON;
    return;
  }
  const link = event.target.closest('[data-attachment]');
  if (!link) return;
  const gone = document.createElement('span');
  gone.className = 'msg-image gone';
  gone.innerHTML = `${IMAGE_ICON}<span>${esc(t('Image deleted after 30 days.'))}</span>`;
  link.replaceWith(gone);
}, true);

// A message's id in the conversation, for a reply to it: its own, or (an older one, kept before ids) its time.
const chatId = m => m.id ?? (m.at ? `at:${m.at}` : null);

function drawChat() {
  const g = state.manager;
  const manager = member('manager');
  let html = g.messages.length ? '' : `<div class="msg system">${esc(t('No messages yet. Ask the manager how things are going, or ask for a job.'))}</div>`;
  for (const m of g.messages) {
    // Each message's kind (ui/tones.js): its color, icon and badge; Chiefmate's own lines are gray.
    const tone = toneOf(m);
    const badge = tone ? toneBadge(tone, { t, esc }) : '';
    if (m.who === 'system') {
      // An answer cut off by the usage limit stands out: when it comes back.
      const ref = { id: chatId(m), who: t('Chiefmate'), at: m.at, from: 'other' };
      html += `<div class="msg system${m.cut ? ' cut' : ''}" data-tone="system"${msgAttrs(ref, { esc })}>${badge}<span class="msg-text">${esc(m.text)}</span>${replyButtonHtml(ref, { t, esc })}</div>`;
      continue;
    }
    // An agent's message (chat say from a session or a step): never shown as yours.
    if (m.who === 'agent') {
      const about = [clockTime(m.at), m.sender?.project ?? '', m.sender?.tool ?? ''].filter(Boolean).join(' · ');
      const ref = { id: chatId(m), who: senderName(m.sender), at: m.at, from: 'other' };
      html += `<div class="msg agent"${msgAttrs(ref, { esc })}><div class="msg-head"><span class="msg-author">${esc(senderName(m.sender))}</span><span class="msg-meta">${esc(about)}</span><span class="tag">${esc(t('agent, not you'))}</span>${replyButtonHtml(ref, { t, esc })}</div><div class="msg-body">${md(m.text)}</div></div>`;
      continue;
    }
    const you = m.who === 'you';
    const meta = [
      clockTime(m.at),
      m.queued ? t('delivered {time}', { time: clockTime(m.delivered) }) : '',
      m.edited ? t('edited') : '',
      m.model ? shortModel(m.model) : '',
    ].filter(Boolean).join(' · ');
    // What the manager wrote before a message of yours reached it in the middle of the answer, then that message.
    const mark = m.interrupted ? t('interrupted') : m.cut ? t('cut off') : m.partial ? t('partial') : m.midAnswer ? t('received mid-answer') : '';
    const tag = mark ? `<span class="tag">${esc(mark)}</span>` : '';
    // A notice: the manager's own news to you, after something happened (it was not an answer to a message of yours).
    const news = !you && m.news ? `<span class="tag news">${esc(t('notice'))}</span><span class="msg-events">${esc(m.news.map(newsEvent).join(' · '))}</span>` : '';
    // The manager's mark is not shown: its kind is.
    const text = you ? m.text : takeMark(m.text).text;
    // Any message can be answered (ui/reply.js); one sent as a reply shows the message it answers over its text.
    const ref = { id: chatId(m), who: you ? t('You') : t(manager.name), at: m.at, from: you ? 'owner' : 'recipient' };
    // A long answer shows its first lines, with Read it all (kept whole once opened).
    const long = !you && text.length > 520 && !readWholeMessages.has(ref.id);
    html += `<div class="msg ${you ? 'you' : 'manager'}${news ? ' news' : ''}${m.error ? ' error' : ''}"${tone ? ` data-tone="${tone}"` : ''}${msgAttrs(ref, { esc })} data-about="${esc(m.about?.project ?? '')}">${avatarHtml(you ? 'owner' : 'manager', m.about?.project ?? null)}<div class="msg-head"><span class="msg-author">${esc(you ? t('You') : t(manager.name))}</span><span class="msg-meta">${esc(meta)}</span>${m.about?.project ? aboutTag(m.about) : `<span class="msg-about lab">${esc(t('General'))}</span>`}${badge}${news}${tag}${replyButtonHtml(ref, { t, esc })}</div>${quoteHtml(m.replyTo, { t, esc })}<div class="msg-body${long ? ' clamp' : ''}">${md(text)}</div>${long ? `<button type="button" class="link msg-more" data-read-all="${esc(ref.id ?? '')}">${esc(t('Read it all'))}</button>` : ''}${you ? imagesHtml('manager', m.images) : ''}</div>`;
  }
  const renewing = !!g.context?.renewing;
  if (g.responding) {
    // The manager's own part (quiet news): what it writes goes in the next summary, not here.
    const waiting = renewing ? t('Writing a short summary to renew the conversation…') : g.quiet ? t('Handling routine news: it goes in the next summary.') : t('Looking at the situation…');
    const doing = g.interrupting ? t('interrupting…') : renewing ? t('renewing the conversation…') : g.pausing ? t('taking your message at the next safe point…') : t('answering…');
    html += `<div class="msg manager typing"><div class="msg-head">${face(manager, 'thinking', 36)}<span class="msg-author">${esc(t(manager.name))}</span><span class="msg-meta">${esc(doing)}${g.since ? ` · ${ticking(g.since)}` : ''}</span></div><div class="msg-body">${g.partial && !renewing ? md(takeMark(g.partial).text) : `<span class="hint">${esc(waiting)}</span>`}</div><div class="live-last" id="manager-last"></div></div>`;
  }
  const signature = JSON.stringify([g.messages.length, g.messages.at(-1)?.at, g.responding, renewing, g.interrupting, g.pausing, g.since, g.partial]);
  const drawn = draw('#chat', signature, html);
  if (drawn) delete signatures['#manager-last'];
  drawChatFilters();
  // What the manager is doing now, redrawn alone, like the last action of the crew at work.
  if (g.responding) draw('#manager-last', JSON.stringify([g.lastAction?.at, g.lastAction?.text]), managerLastAction(g));
  $('#suggestions').classList.toggle('started', !!g.messages.length || !!g.responding); // on a phone, only before the first message
  $('#send').disabled = !online;
  // While it answers, what you send reaches it at its next safe point (midAnswer): it doesn't queue for the end.
  $('#send').textContent = g.cut || (g.responding ? !g.midAnswer : g.pending?.length) ? t('Add to the queue') : t('Send');
  $('#interrupt').hidden = !online || !g.responding;
  $('#interrupt').disabled = !!g.interrupting;
  // It acts at once, so what it does is on the button itself.
  const waiting = g.pending?.length ?? 0;
  $('#interrupt').title = `${t('The manager stops what it is doing now. The conversation goes on in the same session, and your next message tells it the answer was interrupted.')}${waiting ? ` ${t('{count:The message in the queue goes|The {count} messages in the queue go} right after.', { count: waiting })}` : ''}`;
  // The queue and Interrupt beside the field change the conversation's height: its place is kept (ui/follow.js).
  drawChatQueue();
  drawQuote('manager');
}

/** What the conversation shows: 'all', 'general' (what is about no project) or a project's id. */
let chatFilter = 'all';

/** The filters over the conversation: All, General and each project something was said about (in the settings' order). */
function drawChatFilters() {
  const said = new Set(state.manager.messages.map(m => m.about?.project).filter(Boolean));
  const projects = state.projects.filter(p => said.has(p.id));
  if (chatFilter !== 'all' && chatFilter !== 'general' && !said.has(chatFilter)) chatFilter = 'all';
  const button = (key, label, project = null) => `<button type="button" class="button small secondary${chatFilter === key ? ' on' : ''}" data-chat-filter="${esc(key)}" aria-pressed="${chatFilter === key}"${project ? projectStyle(project) : ''}>${project ? projectTile(project, 'sm') : ''}${esc(label)}</button>`;
  const html = [button('all', t('All')), button('general', t('General')), ...projects.map(p => button(p.id, p.name ?? p.id, p.id))].join('');
  const opts = [['all', t('All')], ['general', t('General')], ...projects.map(p => [p.id, p.name ?? p.id])];
  const compact = `<select aria-label="${esc(t('Show'))}" data-filter-chat>${planOptions(opts, chatFilter)}</select>`;
  draw('#chat-filters', html + compact, html + compact);
  $('#chat-filters').hidden = !projects.length;
  for (const m of document.querySelectorAll('#chat > .msg')) {
    const about = m.dataset.about ?? '';
    m.hidden = chatFilter !== 'all' && (chatFilter === 'general' ? !!about : about !== chatFilter);
  }
  const subject = chatFilter === 'all' ? t('Conversation') : chatFilter === 'general' ? t('General') : projectName(chatFilter);
  const phase = !online ? t('No connection to Chiefmate') : state.manager.responding ? t('Replying')
    : state.manager.pending?.length ? t('In the queue') : t('Your turn');
  if (currentView() === 'manager' || (currentView() === 'manager-page' && managerTab() === 'talk')) {
    chatReading.update(chatFilter, subject, phase);
  }
}
$('#chat-filters').addEventListener('click', event => {
  const b = event.target.closest('[data-chat-filter]');
  if (!b) return;
  chooseChatFilter(b.dataset.chatFilter);
});
$('#chat-filters').addEventListener('change', event => {
  if (event.target.matches('[data-filter-chat]')) chooseChatFilter(event.target.value);
});
function chooseChatFilter(key) {
  chatReading.leave();
  chatFilter = key;
  // A project's part of the conversation: what you write goes about it; All or General, about nothing in particular.
  chatAbout = chatFilter === 'all' || chatFilter === 'general' ? null : chatFilter;
  drawChatAbout();
  drawChatFilters();
}

function managerLastAction(g) {
  const p = g.lastAction;
  const text = p ? p.text : t('No action yet: reading your message and the situation.');
  return `<span class="label">${esc(t('Last action'))}</span><time>${p ? clockTime(p.at) : ''}</time><span class="text" title="${esc(text)}">${esc(text)}</span>`;
}

/** Whether Interrupt delivers the queue at once: the manager answers and no update or stop holds it (held() in src/manager.mjs). */
const interruptSendsNow = () => !!state?.manager?.responding && !state.update?.installing && state.power?.mode !== 'stopping';

// The messages waiting for the manager. While you edit one, the list is not redrawn under you. True when it was drawn.
let editingPending = null;
/**
 * The head of a conversation's queue: what it is and when it goes. On a phone it is the fold's line, "N in the queue",
 * opening into the messages (html.fold-queue).
 */
function queueHead(count, when) {
  const hint = `<span class="hint">${esc(when)}</span>`;
  return phoneQuery.matches
    ? `<button type="button" class="chat-queue-head" data-fold="queue" aria-expanded="${!folds.queue}"><span class="label">${esc(t('{count} in the queue', { count }))}</span>${hint}<span class="attn-toggle"><span class="when-closed">${esc(t('See all'))}</span><span class="when-open">${esc(t('Hide'))}</span></span></button>`
    : `<div class="chat-queue-head"><span class="label">${esc(t('In the queue'))}</span>${hint}</div>`;
}

function drawChatQueue() {
  const g = state.manager;
  const list = g.pending ?? [];
  if (editingPending) {
    if (list.some(m => m.id === editingPending)) return;
    editingPending = null;
    toast(t('The message you were editing is no longer in the queue: it was delivered or removed.'));
  }
  $('#chat-queue').hidden = !list.length;
  // Before a turn or after an answer cut off by the limit, the queue waits for usage. The time comes
  // first: on a phone the head is one line, and its end may not fit.
  const cutUntil = g.cut?.until;
  const today = cutUntil && new Date(cutUntil).toDateString() === new Date().toDateString();
  const waiting = g.cut?.before ? t('Usage resets {time}. The manager will answer automatically when available.', {
    time: new Date(cutUntil).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }),
  }) : cutUntil && (today
    ? t('They go at {time}, when the usage renews, after the answer that was cut off.', { time: clockTime(cutUntil) })
    : t('They go on {time}, when the usage renews, after the answer that was cut off.', { time: `${new Date(cutUntil).toLocaleDateString(locale(), { weekday: 'short' }).replace(/\.$/, '')} ${clockTime(cutUntil)}` }));
  // Yours reach the answer going on at its next safe point; the news and the agents' messages wait for its end.
  const yours = list.filter(m => !m.from).length;
  // After an answer that broke before Claude Code got anything, the queue goes again at a set time, or with your message.
  const retrying = !g.responding && g.retry && t('The manager failed before it could answer: they go again at {time}, or at once with your next message.', { time: clockTime(g.retry) });
  const when = retrying ? retrying : !g.responding ? t('Being delivered…')
    : g.midAnswer && yours ? (yours === list.length ? t('They reach the manager at its next safe point, in this answer.') : t('Yours reach the manager at its next safe point; the rest go when it finishes this answer.'))
      : interruptSendsNow() ? t('They go together, in order, when the manager finishes this answer, or at once if you click Interrupt.')
        : t('They go together, in order, when the manager finishes this answer.');
  const head = queueHead(list.length, waiting || when);
  const items = list.map(m => (m.from === 'chiefmate'
    // Chiefmate's news for the manager: not a message of yours, so it can't be edited (only removed). Its rule and each
    // event's icon in their kind's color (ui/tones.js), as the notice will be.
    ? `<div class="queued-msg news" data-pending="${esc(m.id)}" data-tone="${strongest((m.events ?? []).map(e => eventTone(e.kind))) ?? 'info'}">
      <div class="msg-head"><span class="tag news">${esc(t('news for the manager'))}</span><span class="msg-meta">${esc(clockTime(m.at))}</span>
        <span class="queued-actions"><button type="button" class="button danger small" data-pending-remove="${esc(m.id)}">${esc(t('Remove'))}</button></span></div>
      <div class="msg-body">${(m.events ?? []).map(e => `<div class="news-event" data-tone="${eventTone(e.kind)}"><time>${esc(clockTime(e.at))}</time> ${toneIcon(eventTone(e.kind))}${esc(newsEvent(e.kind))}</div>`).join('')}</div>
    </div>`
    : m.from === 'agent'
    // An agent's message: not yours, so it can't be edited (only removed).
    ? `<div class="queued-msg agent" data-pending="${esc(m.id)}">
      <div class="msg-head"><span class="tag">${esc(t('from an agent'))}</span><span class="msg-meta">${esc([clockTime(m.at), senderName(m.sender)].join(' · '))}</span>
        <span class="queued-actions"><button type="button" class="button danger small" data-pending-remove="${esc(m.id)}">${esc(t('Remove'))}</button></span></div>
      <div class="msg-body">${md(m.text)}</div>
    </div>`
    : `<div class="queued-msg" data-pending="${esc(m.id)}" data-msg-id="${esc(m.id)}">
      <div class="msg-head"><span class="tag">${esc(g.responding && g.midAnswer ? t('on its way') : t('queued'))}</span><span class="msg-meta">${esc([clockTime(m.at), m.edited ? t('edited') : ''].filter(Boolean).join(' · '))}</span>
        <span class="queued-actions"><button type="button" class="button secondary small" data-pending-edit="${esc(m.id)}">${esc(t('Edit'))}</button><button type="button" class="button danger small" data-pending-remove="${esc(m.id)}">${esc(t('Remove'))}</button></span></div>
      ${quoteHtml(m.replyTo, { t, esc })}<div class="msg-body">${md(m.text)}</div>${imagesHtml('manager', m.images)}
    </div>`));
  return draw('#chat-queue', JSON.stringify([list, g.responding, g.midAnswer, cutUntil, g.cut?.before, interruptSendsNow(), language(), phoneQuery.matches]), list.length ? head + items.join('') : '');
}

function drawSuggestions() {
  const list = [
    [t('Overview'), t('How are things going?')],
    [t('Last mission'), t('How did the last mission go? Summarize what the crew did.')],
    [t('Usage'), t('How much have we used this week, and how is my account doing?')],
  ];
  $('#suggestions').innerHTML = list.map(([label, text]) => `<button type="button" class="suggestion" data-suggestion="${esc(text)}">${esc(label)}</button>`).join('');
}

/**
 * Beside In progress, one block: the manager, Claude Code's state and Chiefmate's version, with "Update now" when an
 * update waits. The rest is elsewhere: the usage in the bottom bar and Usage, the contexts on each run's block and the
 * Conversation's header, the next mission in Missions, each agent's state in Crew.
 */
function drawBridge() {
  const manager = member('manager');
  const status = agentStatus(manager);
  const claude = state?.ai.claude ?? {};
  let claudeLine = t('Claude Code not found');
  if (!online) claudeLine = t('No connection to Chiefmate');
  else if (claude.found === null) claudeLine = t('Checking Claude Code…');
  else if (claude.found) claudeLine = t('Claude Code {version}, ready', { version: claude.version ?? '' });
  const update = state?.update ?? {};
  let updateLine = online ? t('Chiefmate {version}, up to date', { version: state.version }) : '';
  // Out of the main branch: the approved updates don't come in until it goes back (src/update.mjs).
  if (online && update.offMain) updateLine = update.offMain.gone
    ? t('Updates stopped: Chiefmate is on the branch {branch}, which is not on GitHub', update.offMain)
    : t('Updates stopped: Chiefmate is on the branch {branch}, not on {main}', update.offMain);
  else if (online && update.waiting && update.blocked === 'changes') updateLine = t('Update waiting: files were changed by hand here');
  else if (online && update.waiting && update.blocked === 'checks') updateLine = t('Update not installed: the new version failed its checks');
  else if (online && update.waiting && update.blocked === 'merge') updateLine = t("Update waiting: this installation's branch has commits of its own");
  else if (online && update.waiting && update.browserWait) updateLine = t('Automatic update waiting for you in the browser until {time} at the latest.', { time: clockTime(update.browserWait.until) });
  else if (online && update.waiting && update.mode === 'wait') updateLine = t('Update approved: it installs when the crew is free');
  else if (online && update.waiting) updateLine = t('Update approved: it installs on the next check, pausing the work going on');
  // An update going on: what it is doing now. Waiting for the manager, the owner may interrupt its answer.
  const job = online ? update.installing : null;
  if (job) {
    const paused = job.paused?.length ? ` ${t('{count} {count:run|runs} paused for it {count:resumes|resume} after the restart.', { count: job.paused.length })}` : '';
    // Pausing: the runs it still waits for, each with what it is doing (a download, a step's action).
    const waiting = (job.waitingFor ?? []).map(w => (w.doing ? `${w.title ?? w.run} (${w.doing})` : w.title ?? w.run));
    if (job.stage === 'pausing' && waiting.length) updateLine = t('Updating: waiting for {runs} to pause at a safe point…', { runs: waiting.join('; ') }) + paused;
    else if (job.stage === 'pausing') updateLine = t('Updating: pausing the work going on at a safe point…') + paused;
    else if (job.stage === 'manager') updateLine = (job.interruptManager ? t("Updating: interrupting the manager's answer…") : t("Updating: waiting for the manager's answer to end…")) + paused;
    else updateLine = t('Updating: checking the new version; Chiefmate restarts by itself…') + paused;
  }
  let updateButton = '';
  if (job?.stage === 'manager' && !job.interruptManager) updateButton = `<button type="button" class="button secondary small" data-update-now="interrupt" title="${esc(t('The manager stops its answer now, so the update can go in. The conversation goes on in the same session after the restart, and your next message tells it the answer was interrupted.'))}">${esc(t("Interrupt the manager's answer"))}</button>`;
  else if (online && !job && update.waiting && !['changes', 'merge'].includes(update.blocked)) updateButton = `<button type="button" class="button small" data-update-now="now">${esc(t('Update now'))}</button>`;
  const html = `
    <div class="bridge-head">${face(manager, faceState(manager), 72, `${t(manager.name)}: ${status[0]}`)}
      <div><div class="bridge-name">${esc(t(manager.name))}</div>
        <div class="hint">${esc(t(manager.title ?? 'Manager'))} · <span class="model">${esc(shortModel(manager.model))}</span></div>
        ${stateHtml(status)}</div></div>
    ${online ? `<p class="bridge-context hint">${managerContextLine()}</p>` : ''}
    <div class="connection hint">${esc(claudeLine)}${updateLine ? `<br>${esc(updateLine)}` : ''}${updateButton ? `<div class="actions left update-actions">${updateButton}</div>` : ''}</div>`;
  draw('#bridge', html, html);
}

// ---------- Operations ----------

// ---------- The queue's controls: the owner moves, holds and releases runs, "Do now" and cancel (src/queue.mjs) ----------

const CHEVRON = { up: 'M2.5 7.5 6 4l3.5 3.5', down: 'M2.5 4.5 6 8l3.5-3.5' };
const chevron = dir => `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="${CHEVRON[dir]}" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;

/** Who holds a run and until when, in a tag: by you, by the manager, or by your "Do now" of another run. */
const holdTag = h => `<span class="tag held" title="${esc(holdWhy(h))}">${esc(h.by === 'owner' ? t('Held by you') : t('Held by the manager'))}</span>`;

/** Why a held run waits, in one line: the reason given, or the run to do now. */
const holdWhy = h => (h.doNow ? t('Waits for “{title}” to end (Do now)', { title: h.doNow.title })
  : h.reason ? t('Why: {reason}', { reason: h.reason }) : h.by === 'owner' ? t('No reason given') : t('Held by the manager, no reason given'));

/** Why a run waits for its Claude account (src/identity.mjs, identityHold), in one line a phone shows too. */
function accountHoldWhy(h) {
  const account = (state.accounts ?? []).find(a => a.id === h.account)?.name ?? h.account;
  return h.state === 'signing_in' ? t('Waits for your sign-in to {account} to be checked', { account })
    : h.state === 'signed_out' ? t('No one is signed in to {account}: it waits for the sign-in', { account })
      : t('The folder of {account} shows another account: it waits for the manager', { account });
}

/** The paused run whose working copy a run of the queue waits for (src/queue.mjs, copyWait), in one line. */
const copyWhy = r => t('Waits for the paused run “{title}”: it keeps the project’s working copy until it resumes and ends', { title: r.copyOf ?? r.waitsForCopy });

/** The runs whose work a run of the queue waits for (--after, src/after.mjs), each with where it stands, in one line. */
const afterWhy = r => t('Waits for the work of {runs} to be merged', {
  runs: r.waitsAfter.map(w => `“${w.title}” (${{ going: t('not done yet'), failed: t('it failed'), delivery: t('waiting for approval') }[w.state] ?? w.state})`).join(', '),
});

/** A run's marks in the queue: do now, held (by whom), waiting for its account's sign-in, resumes first, past the limits. */
const queueTags = r => `${frontTag(r, { t, esc })}${r.doNow ? `<span class="tag do-now">${esc(t('Do now'))}</span>` : ''}${r.hold ? holdTag(r.hold) : ''}${r.accountHold ? `<span class="tag held" title="${esc(t("Its Claude account's folder shows another account, the same as another one's, or no one signed in: it starts once the manager confirms it."))}">${esc(t('Waiting for its account'))}</span>` : ''}${r.first ? `<span class="tag first" title="${esc(t("It keeps its project's working copy as its step left it, so it goes first."))}">${esc(t('Resumes first'))}</span>` : ''}${passTag(r)}`;

/**
 * A queued run's controls: up and down (within the list shown: prev and next, or the whole queue), Release when held,
 * and the menu with the rest (to the top, Do now, hold, cancel). list: the whole queue, for the place at the top.
 */
function queueControls(r, { prev = null, next = null, list = queueOrder(), key = 'all' } = {}) {
  const id = esc(r.id);
  const firsts = list.filter(x => x.first).length;
  const top = !r.first && list.indexOf(r) > firsts;
  const move = (dir, target) => {
    const where = key === 'all' ? `data-where="${dir}"` : `data-where="${dir === 'up' ? 'before' : 'after'}" data-other="${esc(target?.id ?? '')}"`;
    const label = dir === 'up' ? t('Move “{title}” up', { title: r.title }) : t('Move “{title}” down', { title: r.title });
    const off = r.first || !target || target.first;
    return `<button type="button" class="button secondary small queue-move" data-queue="move" data-id="${id}" ${where} aria-label="${esc(label)}" title="${esc(dir === 'up' ? t('Up one place') : t('Down one place'))}"${off ? ' disabled' : ''}>${chevron(dir)}</button>`;
  };
  const item = (action, label, extra = '') => `<button type="button" class="menu-item${action === 'cancel' ? ' danger' : ''}" data-queue="${action}" data-id="${id}" ${extra}>${esc(label)}</button>`;
  const held = r.hold && !r.hold.doNow;
  const items = [
    top ? item('move', t('Move to the top'), 'data-where="top"') : '',
    r.doNow ? item('do-now-end', t('Release the others')) : item('do-now', t('Do now…')),
    frontMenuItems(r, item, { t }),
    r.waitsAfter?.length ? item('no-wait', t('Start without waiting…')) : '',
    held ? item('release', t('Release it')) : r.keepsCopy || r.doNow ? '' : item('hold', r.hold ? t('Hold until you release it…') : t('Hold…')),
    item('cancel', t('Cancel…')),
  ].join('');
  return `${move('up', prev)}${move('down', next)}${held ? `<button type="button" class="button secondary small" data-queue="release" data-id="${id}">${esc(t('Release it'))}</button>` : ''}<details class="menu queue-menu" data-keep-open="queue-menu-${key}-${id}"><summary class="button secondary small" aria-label="${esc(t('Actions for “{title}”', { title: r.title }))}">${esc(t('Actions'))}</summary><div class="menu-list">${items}</div></details>`;
}

/** What canceling a paused run deletes, said before it is confirmed. */
const shelfLoss = () => t('What its agent had not committed yet is deleted; its commits stay.');

/** When a queued run is expected to start, given what holds it (the owner, the manager, a "Do now", the focus). */
function queueStart(r, expected, { includeDelivery = true } = {}) {
  const steer = state.steer?.projects.find(p => p.id === r.project)?.hold ?? null;
  if (r.hold) return r.hold.doNow ? t('after the “Do now” run') : r.hold.by === 'owner' ? t('when you release it') : t('when the manager releases it');
  if (r.waitsForCopy) return t('after the paused run of its project');
  if (includeDelivery && r.waitsAfter?.length) return t('After the previous delivery is resolved');
  if (r.accountHold) return { signing_in: t('once the sign-in is checked'), signed_out: t('once someone signs in to it') }[r.accountHold.state] ?? t('when the manager confirms its account');
  if (steer) return { paused: t('when you resume its project'), all: t('when you resume the work'), focus: t('when the focus ends') }[steer];
  if (r.notBefore && new Date(r.notBefore).getTime() > Date.now() + skew) return `${shortDate(r.notBefore)} (${relative(r.notBefore)})`;
  return expected();
}

/** Why the "Do now" run can't start yet (src/queue.mjs, doNowBlock) and what lets it start, in one sentence; the others go on. */
function doNowBlocked(d) {
  const b = d.blocked;
  const account = id => (state.accounts ?? []).find(a => a.id === id)?.name ?? id;
  if (b.why === 'copy') return t('it can’t start yet: “{title}” is paused and keeps the working copy of {project}. It starts once that run resumes and ends; the other runs go on meanwhile.', { title: b.title ?? b.run, project: projectName(d.project) });
  if (b.why === 'limit') return t('it can’t start yet: its Claude account is at its usage limit until {time}. It starts then by itself; the other runs go on meanwhile.', { time: shortDate(b.until) });
  if (b.why === 'network') return t('it can’t start yet: it waits for the connection to the AI service and tries again at {time} by itself (cancel and resume it to try now); the other runs go on meanwhile.', { time: shortDate(b.until) });
  if (b.why === 'sign_in') return t('it can’t start yet: the Claude account {account} waits for a sign-in. It starts once the sign-in is checked; the other runs go on meanwhile.', { account: account(b.account) });
  return t('it can’t start yet: your free terminal is open on {project}. It starts once you close it or let the crew go on; the other runs go on meanwhile.', { project: projectName(d.project) });
}

/** The owner's "Do now" in force: which run goes first, which wait, and the button that lets them go now. */
function doNowBand() {
  const d = state.queueControl?.doNow;
  if (!d) return '';
  const waits = d.scope === 'all' ? t('every other run waits until it ends') : t('the other runs of {project} wait until it ends', { project: projectName(d.project) });
  const text = d.blocked ? doNowBlocked(d) : `${waits}, ${t('then they go on by themselves.')}`;
  return `<div class="do-now-band" role="status"><span class="tag do-now">${esc(t('Do now'))}</span>
    <span class="do-now-text"><strong>${esc(d.title)}</strong> · ${esc(projectName(d.project))}: ${esc(text)}</span>
    <button type="button" class="button secondary small" data-queue="do-now-end">${esc(t('Release the others'))}</button></div>`;
}

/** A change to the queue, in words: who moved, held, released, chose to do now or canceled which run. */
function queueChangeText(c) {
  const who = c.by === 'owner' ? t('You') : c.by === 'manager' ? t('The manager') : 'Chiefmate';
  const title = c.title ?? c.run;
  switch (c.action) {
    case 'move': return c.to === 'top' ? t('{who} moved “{title}” to the top', { who, title }) : c.to === 'up' ? t('{who} moved “{title}” up', { who, title })
      : c.to === 'down' ? t('{who} moved “{title}” down', { who, title }) : t('{who} moved “{title}” to place {place}', { who, title, place: c.place });
    case 'hold': return c.reason ? t('{who} held “{title}”: {reason}', { who, title, reason: c.reason }) : t('{who} held “{title}”', { who, title });
    case 'release': return t('{who} released “{title}”', { who, title });
    case 'do-now': return c.scope === 'all' ? t('{who} chose “{title}” to do now; every other run waits', { who, title }) : t('{who} chose “{title}” to do now; the others of its project wait', { who, title });
    case 'do-now-end': return t('{who} released the runs held for “{title}”', { who, title });
    case 'do-now-ended': return t('“{title}” ended: the runs it held went on by themselves', { title });
    case 'cancel': return t('{who} canceled “{title}”', { who, title });
    case 'no-wait': return t('{who} let “{title}” start without waiting for other work', { who, title });
    default: return `${who}: ${c.action} “${title}”`;
  }
}

// A drag of a row of the queue going on (a mouse or a pen): the queue is not drawn again meanwhile (at most a minute, in
// case the row went away with the drag).
let queueDrag = null;
// What the queue was last drawn with of the parallel fronts (frontsKey).
let queueFronts = '';

/** The queue, numbered in the order it will run, with the next run marked, what holds each run and the controls. */
function drawQueue() {
  if (queueDrag && Date.now() - queueDrag.at < 60_000) return;
  queueDrag = null;
  const list = queueOrder();
  // Runs of different projects go on at once, up to the limit; within a project, one at a time.
  const busy = new Set(going().map(a => a.project));
  let room = (state.parallel?.max ?? 1) - going().length;
  // a project the owner's focus holds (src/steer.mjs) starts nothing: its runs wait, and none of them is next; nor a
  // run held in the queue
  const steerHold = id => state.steer?.projects.find(p => p.id === id)?.hold ?? null;
  // a parallel front may start beside the runs of its project going on, up to its max_fronts (ui/fronts.js)
  const goingIn = project => going().filter(a => a.project === project).length;
  const expected = r => () => {
    if (busy.has(r.project) && !joinsProject(r, goingIn(r.project))) return t('when the run of its project ends');
    busy.add(r.project);
    return room-- > 0 ? t('in a moment') : t('when a run ends');
  };
  // the run the server starts next (focus in src/queue.mjs): the first free one ready now, else the one that waits the least
  const startable = list.filter(r => !steerHold(r.project) && !r.hold && !r.waitsForCopy && !r.waitsAfter?.length && !r.accountHold);
  const soon = r => !r.notBefore || new Date(r.notBefore).getTime() <= Date.now() + skew;
  const next = startable.find(soon) ?? [...startable].sort((x, y) => x.notBefore.localeCompare(y.notBefore))[0];
  const row = (r, i) => `<tr class="${r === next ? 'next' : ''}" data-queue-row="${esc(r.id)}"${r.hold ? ` data-held="${r.hold.doNow ? 'do-now' : r.hold.by}"` : ''}${r.first ? ' data-pinned' : ''}>
      <td class="num queue-place"${r.first ? '' : ` draggable="true" title="${esc(t('Drag to change the order'))}"`}><span class="queue-grip" aria-hidden="true"></span>${i + 1}</td>
      <td>${r === next ? `<span class="tag">${esc(t('Next'))}</span>` : ''}${lateTag(r)}${queueTags(r)}<span class="primary">${crewChips(r)}${esc(r.title)}</span>${summaryLine(r)}<span class="secondary">${esc([projectName(r.project), ...runTask(r), ...runToolsLabel(r), r.note].filter(Boolean).join(' · '))}</span>${r.hold ? `<span class="queue-why">${esc(holdWhy(r.hold))}</span>` : ''}${r.waitsForCopy ? `<span class="queue-why">${esc(copyWhy(r))}</span>` : ''}${waitLinks(r.waitsAfter)}${r.accountHold ? `<span class="queue-why">${esc(accountHoldWhy(r.accountHold))}</span>` : ''}${passLine(r)}${frontLine(r, state.fronts, { t, esc, withTag: false })}</td>
      <td class="queue-start">${r.status !== 'queued' || r.needsYou ? `${stateHtml(runLabel(r))}<br>` : ''}${esc(queueStart(r, expected(r)))}</td>
      <td class="row-actions queue-actions"><div class="queue-buttons">${queueControls(r, { prev: list[i - 1], next: list[i + 1], list })}</div></td>
    </tr>`;
  // the runs of an archived project (held while it is set aside) in the folded section at the end, their places kept
  const [mine, aside] = splitAside(list.map((r, i) => [r, i]), ([r]) => r.project);
  const rows = mine.map(([r, i]) => row(r, i));
  const table = trs => `<table class="table queue"><thead><tr><th>#</th><th>${esc(t('Run'))}</th><th>${esc(t('Expected start'))}</th><th><span class="visually-hidden">${esc(t('Actions'))}</span></th></tr></thead><tbody>${trs.join('')}</tbody></table>`;
  const asideRows = aside.length ? table(aside.map(([r, i]) => row(r, i))) : '';
  // a parallel front's mark, wait or files in common changed (ui/fronts.js): the queue is drawn again
  const fronts = frontsKey(list, state.fronts);
  if (fronts !== queueFronts) delete signatures['#op-queue'];
  queueFronts = fronts;
  const changes = state.queueControl?.changes ?? [];
  const history = changes.length
    ? `<details class="steer-history queue-history" data-keep-open="queue-history"><summary>${esc(t('Latest changes to the queue ({count})', { count: changes.length }))}</summary><ul>${changes.map(c => `<li><span class="hint">${esc(shortDate(c.at))}</span> ${esc(queueChangeText(c))}</li>`).join('')}</ul></details>`
    : '';
  const html = list.length || state.queueControl?.doNow || state.fronts?.kept?.length
    ? `<div class="label" style="margin-top:24px">${esc(t('Queue'))}</div>${doNowBand()}${keptHtml(state.fronts?.kept, { t, esc, projectName })}
    ${rows.length ? table(rows) : aside.length ? `<div class="hint">${esc(t('Nothing in the queue'))}</div>` : ''}${history}`
    : history ? `<div class="label" style="margin-top:24px">${esc(t('Queue'))}</div><div class="hint">${esc(t('Nothing in the queue'))}</div>${history}` : '';
  const signature = [list.map(r => waitLinks(r.waitsAfter)), going().map(a => a.project), state.parallel, [...archivedNow().keys()], list.map(r => [r.id, r.title, crewChips(r), r.summary, r.status, r.notBefore, r.note, r.tools, r.due, r.needsYou, steerHold(r.project), r.hold, r.first, r.keepsCopy, r.doNow, r.pastLimits, r.accountHold, r.waitsForCopy, r.copyOf, r.shelved, r.waitsAfter]), state.queueControl, Math.floor(Date.now() / 60000)];
  if (draw('#op-queue', JSON.stringify(signature), html)) restoreQueueFocus();
  // the same queue on the manager's page, when its tab is open, its archived runs in its own folded section
  if (currentView() === 'manager-page' && managerTab() === 'queue' && draw('#mpage-queue', JSON.stringify(signature), (html || `<div class="panel empty">${esc(t('Nothing in the queue'))}</div>`) + asideFold('mpage-queue', aside.length, asideRows))) restoreQueueFocus();
  return { rows: asideRows, count: aside.length, signature };
}

// After a move with ▲ or ▼, the focus stays on the same button of the run moved, so the keyboard can go on (for the
// redraws of the next few seconds: the list is drawn again once the move is saved).
let queueFocus = null;

/** The portraits of a run's crew, in order, once each (its final review left out). */
const crewChips = r => [...new Set((r.steps ?? []).filter(s => !s.review).map(s => s.agent))].slice(0, 4).map(id => faceChip(id, r.project, 22, { named: true })).join('');

function restoreQueueFocus() {
  if (!queueFocus) return;
  if (Date.now() - queueFocus.at > 4000) {
    queueFocus = null;
    return;
  }
  // the same arrow, or the other one once the run reached the end of the list
  const { id, where } = queueFocus;
  const buttons = [...document.querySelectorAll('[data-queue="move"]')].filter(b => b.dataset.id === id && !b.disabled && b.dataset.where !== 'top' && b.offsetParent); // the queue on screen (it is on the manager's page too)
  const button = buttons.find(b => b.dataset.where === where) ?? buttons[0];
  if (button && document.activeElement !== button) button.focus({ preventScroll: true });
}

/** "Do now": which runs wait until it ends (those of its project, or all the others), or null when the owner gives up. */
function doNowChoice(r) {
  const dialog = $('#do-now-dialog');
  const name = projectName(r.project);
  $('#do-now-text').textContent = t('“{title}” goes to the top of the queue. Which runs wait until it ends? Then they go on by themselves.', { title: r.title });
  const notes = [];
  if (going().some(a => a.project === r.project)) notes.push(t('{project} has a run going on now: it finishes first, then this one starts.', { project: name }));
  if (state.steer?.projects.find(p => p.id === r.project)?.hold) notes.push(t('Its project is held in Focus: it starts only once you free it there.'));
  if (r.waitsAfter?.length) notes.push(t('It no longer waits for the work of other runs: it may start without it.'));
  const current = state.queueControl?.doNow;
  if (current && current.run !== r.id) notes.push(t('It takes the place of “{title}” as the run to do now: the runs held for it go on.', { title: current.title }));
  $('#do-now-note').textContent = notes.join(' ');
  $('#do-now-note').hidden = !notes.length;
  $('#do-now-project').textContent = t('Only those of {project}', { project: name });
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(['project', 'all'].includes(dialog.returnValue) ? dialog.returnValue : null), { once: true }));
}

/**
 * "Do now in parallel" (ui/fronts.js): what it does and the files the run may have in common with the others of its
 * project, confirmed first (it uses more of the account); then the run is marked and goes first.
 */
async function frontNowAsk(r) {
  const { overlap } = await api('/api/run/front', { action: 'preview', id: r.id });
  const text = frontNowText(r, { busy: going().filter(a => a.project === r.project).length, overlap, project: projectName(r.project), t });
  if (!(await confirmDialog(t('Do now in parallel'), text, t('Do now in parallel')))) return;
  const run = await api('/api/run/front', { action: 'now', id: r.id });
  const common = overlapWords(run.overlap, { t });
  toast(`${t('“{title}” goes first, as a parallel front.', { title: r.title })}${common ? ` ${common}.` : ''}`);
  await refresh();
}

/** Hold: the reason the owner gives (it shows in the queue), '' for none, or null when they give up. */
function holdChoice(r) {
  const dialog = $('#hold-dialog');
  const field = $('#hold-reason');
  $('#hold-text').textContent = t('“{title}” keeps its place in the queue and doesn’t start until you release it.', { title: r.title });
  field.value = r.hold?.reason ?? '';
  dialog.returnValue = '';
  dialog.showModal();
  field.focus();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'hold' ? field.value.trim() : null), { once: true }));
}

// Enter in the reason holds (the form's first button is Cancel).
document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.id === 'hold-reason') {
    event.preventDefault();
    $('#hold-dialog').close('hold');
  }
});

/** Sends a change to the queue (the owner's key goes with it) and shows the queue as it is now. */
async function changeQueue(body, done, band = null) {
  const r = await api('/api/queue', body);
  // a hold or a release: the band with its Undo ("band": the action and the run's title)
  if (band && r?.undo) showUndo(r.undo, ...band);
  else if (done) toast(done);
  await refresh();
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-queue]');
  if (!button || button.disabled) return;
  const { queue: action, id = '', where, other } = button.dataset;
  const r = queueOrder().find(x => x.id === id);
  try {
    if (action === 'move') {
      const body = { action: 'move', id, ...(where === 'before' || where === 'after' ? { [where]: other } : { [where]: true }) };
      if (where !== 'top') queueFocus = { id, where, at: Date.now() };
      await changeQueue(body, where === 'top' ? t('“{title}” is now at the top of the queue.', { title: r?.title ?? '' }) : '');
    } else if (action === 'release') {
      await changeQueue({ action: 'release', id }, t('Released: “{title}” waits for its turn again.', { title: r?.title ?? '' }), [t('released'), r?.title ?? '']);
    } else if (action === 'hold' && r) {
      const reason = await holdChoice(r);
      if (reason === null) return;
      await changeQueue({ action: 'hold', id, reason }, t('Held: “{title}” keeps its place until you release it.', { title: r.title }), [t('held'), r.title]);
    } else if (action === 'do-now' && r) {
      const scope = await doNowChoice(r);
      if (!scope) return;
      await changeQueue({ action: 'do-now', id, scope }, t('Do now: “{title}” goes first.', { title: r.title }));
    } else if (action === 'front-now' && r) {
      await frontNowAsk(r);
    } else if (action === 'front-off' && r) {
      await api('/api/run/front', { action: 'off', id });
      toast(t('“{title}” waits for its project’s turn again.', { title: r.title }));
      await refresh();
    } else if (action === 'do-now-end') {
      await changeQueue({ action: 'do-now-end' }, t('The runs held for “Do now” go on.'));
    } else if (action === 'no-wait' && r) {
      const ok = await confirmDialog(t('Start without waiting'), `${afterWhy(r)}. ${t('It starts in its turn without that work, so it may have to redo or conflict with it.')}`, t('Start without waiting'));
      if (!ok) return;
      await changeQueue({ action: 'no-wait', id }, t('“{title}” no longer waits for other work.', { title: r.title }));
    } else if (action === 'cancel' && r) {
      const ok = await confirmDialog(t('Cancel run'), t('“{title}” leaves the queue without running. You can resume it later from its page in In progress, under History.', { title: r.title }) + (r.shelved ? ` ${shelfLoss()}` : ''), t('Cancel run'));
      if (!ok) return;
      await changeQueue({ action: 'cancel', id }, t('Canceled.'));
    }
  } catch (error) {
    queueFocus = null;
    toast(error.message);
  }
});

// Dragging a row of the queue by its place (a mouse or a pen): a white line shows where it goes, and the drop moves it.
const dropMarks = () => document.querySelectorAll('[data-queue-row][data-drop]');

function endQueueDrag() {
  for (const row of dropMarks()) delete row.dataset.drop;
  document.querySelector('[data-queue-row].dragging')?.classList.remove('dragging');
  queueDrag = null;
}

document.addEventListener('dragstart', event => {
  const handle = event.target.closest?.('.queue-place[draggable="true"]');
  const row = handle?.closest('[data-queue-row]');
  if (!row) return;
  queueDrag = { id: row.dataset.queueRow, at: Date.now() };
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', queueDrag.id);
  event.dataTransfer.setDragImage(row, 16, 16);
  row.classList.add('dragging');
});

document.addEventListener('dragover', event => {
  if (!queueDrag) return;
  const row = event.target.closest?.('[data-queue-row]');
  for (const marked of dropMarks()) if (marked !== row) delete marked.dataset.drop;
  if (!row || row.dataset.queueRow === queueDrag.id || row.hasAttribute('data-pinned')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  const box = row.getBoundingClientRect();
  row.dataset.drop = event.clientY > box.top + box.height / 2 ? 'after' : 'before';
});

document.addEventListener('drop', async event => {
  if (!queueDrag) return;
  const row = event.target.closest?.('[data-queue-row][data-drop]');
  const { id } = queueDrag;
  const where = row?.dataset.drop;
  const other = row?.dataset.queueRow;
  endQueueDrag();
  if (!row) return;
  event.preventDefault();
  try {
    await changeQueue({ action: 'move', id, [where]: other }, '');
  } catch (error) {
    toast(error.message);
  }
});

document.addEventListener('dragend', () => {
  if (!queueDrag) return;
  endQueueDrag();
  drawQueue();
});

/** A run going on: who is at work, the step out of how many, the time counting and the last action, all live. */
/** A run's board item (src/planning.mjs), by its reference and matter: ["AP-682", "Busca da capa"], or [] with none. */
function runTask(run) {
  const item = planItemsNow().find(i => i.run === run.id);
  return item ? [itemRef(item), item.matter].filter(Boolean) : [];
}

function liveCard(a, key) {
  const working = a.agent ? member(a.agent, a.project) : member('manager');
  const look = a.agent ? faceState(working) : online ? 'working' : 'offline';
  const step = a.steps[(a.step ?? 1) - 1];
  const who = a.agent ? agentName(a.agent, a.project) : t('Chiefmate, preparing the working copy');
  const segments = a.steps.map((s, i) => `<span class="${s.status}" title="${esc(`${i + 1}. ${agentName(s.agent, a.project)}: ${runState(s.status)[0]}`)}"></span>`);
  return `<div class="panel live${online ? '' : ' stalled'}"${a.agent ? opensPanel(a.id) : ''}>
      ${face(working, look, 72, `${who}: ${t('Running')}`)}
      <div class="live-main">
        <div class="live-label"><span class="label">${esc(t('Running now'))}</span>${lateTag(a)}${passTag(a)}</div>
        <div class="live-title" title="${esc(a.title)}">${esc(a.title)}</div>
        ${a.summary ? `<div class="live-summary" title="${esc(a.summary)}">${esc(a.summary)}</div>` : ''}
        <div class="hint">${esc([projectName(a.project), ...runTask(a), kindLabel(a.kind), ...runToolsLabel(a), t('started at {time}', { time: clockTime(a.started) })].join(' · '))}</div>
        ${passLine(a, 'div')}
        ${frontLine(a, state.fronts, { t, esc, tag: 'div' })}
        ${liveTalkLine(a)}
      </div>
      <div class="live-clock"><span class="label">${esc(t('Elapsed'))}</span><strong>${ticking(a.started)}</strong></div>
      <div class="live-speech" id="${key}-speech"></div>
      <div class="live-progress">
        <div class="live-step"><strong>${esc(t('Step {n} of {total}', { n: a.step ?? 1, total: a.steps.length }))}</strong> · ${esc(who)}${step && stepRole(step) ? ` · ${esc(stepRole(step))}` : ''}${a.agent && a.stepStarted ? ` · ${ticking(a.stepStarted)} ${esc(t('on this step'))}` : ''}</div>
        <div class="live-steps">${segments.join('')}</div>
      </div>
      <div class="live-last" id="${key}-last"></div>
    </div>`;
}

/** What the agent is doing now, in plain words; the last action itself shows on hover and in the logbook. */
function lastAction(a) {
  const p = a.actions.at(-1);
  const text = a.doing || (p ? p.text : t('Preparing…'));
  return `<span class="label">${esc(t('Doing now'))}</span><time>${p ? clockTime(p.at) : ''}</time><span class="text" title="${esc(p ? `${t('Last action')}: ${p.text}` : text)}">${esc(text)}</span>`;
}

// Operations is drawn in parts, each with its own signature (all with ids starting "op-"): what changes often (the
// last action, the logbook) is redrawn alone, so the animations of the rest run on without starting over. Each run
// going on has its own parts, named after it.
const opKey = id => `op-run-${String(id).replace(/[^\w-]/g, '_')}`;

function runBlock(a) {
  const k = opKey(a.id);
  return `<div class="run-block">
      <div id="${k}-live"></div>
      <div class="operations-grid">
        <div class="panel">
          <div class="label">${esc(t('Steps'))}</div>
          <ol class="steps" id="${k}-steps"></ol>
          <div id="${k}-lead"></div>
          <div id="${k}-context"></div>
          <div class="actions"><button type="button" class="button secondary small" data-agent-run="${esc(a.id)}">${esc(t('Watch and talk'))}</button><button type="button" class="button danger small" data-cancel="${esc(a.id)}">${esc(t('Cancel run'))}</button></div>
        </div>
        <div>
          <div class="logbook-head" id="${k}-head"></div>
          <div class="logbook" id="${k}-logbook"></div>
        </div>
      </div>
    </div>`;
}

function drawRun(a) {
  const k = opKey(a.id);
  // A run waiting for you stands out with the urgent level.
  const block = $(`#${k}-live`)?.closest('.run-block');
  if (block && block.dataset.level !== (a.needsYou ? 'urgent' : '')) block.dataset.level = a.needsYou ? 'urgent' : '';
  const statuses = a.steps.map(s => s.status);
  const working = a.agent ? member(a.agent, a.project) : null;
  if (draw(`#${k}-live`, JSON.stringify([online, a.title, a.summary, a.step, a.agent, a.stepStarted, statuses, working?.status, a.pastLimits, a.liveTalk?.state, frontsKey([a], state.fronts)]), liveCard(a, k))) {
    delete signatures[`#${k}-last`];
    delete signatures[`#${k}-speech`];
  }
  const said = a.agent && a.speech?.now ? speechBubble({ run: a, line: a.speech.now, quiet: false }) : '';
  draw(`#${k}-speech`, said, said);
  const last = a.actions.at(-1);
  draw(`#${k}-last`, JSON.stringify([last?.at, last?.text, a.doing]), lastAction(a));
  const steps = a.steps.map((s, i) => `<li${s.status === 'running' ? opensPanel(a.id) : ''}>${face(member(s.agent, a.project), online ? stepFace(s) : 'offline', 44)}<div><div class="name">${i + 1}. ${esc(agentName(s.agent, a.project))}${stepRole(s) ? `, ${esc(stepRole(s))}` : ''}</div><div class="hint">${esc(runState(s.status)[0])}${s.status === 'running' && a.stepStarted ? ` · ${ticking(a.stepStarted)}` : ''}</div></div></li>`);
  draw(`#${k}-steps`, JSON.stringify([online, statuses, a.stepStarted]), steps.join(''));
  draw(`#${k}-lead`, JSON.stringify([a.request, a.lead, statuses, faceChip('lead', a.project)]), leadPlan(a));
  draw(`#${k}-context`, JSON.stringify([a.agent, a.context]), a.agent ? `<div class="step-context">${agentContextMeter(a)}</div>` : '');
  const head = `${working ? face(working, faceState(working), 36) : ''}<div class="label">${esc(working ? t('Logbook: {agent} at work', { agent: t(working.name) }) : t('Logbook: preparing the working copy'))}</div>`;
  draw(`#${k}-head`, head, head);
  follow.watch($(`#${k}-logbook`), { news: 'activity', transient: true });
  const lines = a.actions.map(p => `<div><time>${clockTime(p.at)}</time><span class="${p.type === 'say' ? 'say' : ''}">${esc(p.text)}</span></div>`);
  // The server sends the last 80 actions: the signature looks at the newest one, not only at how many there are.
  draw(`#${k}-logbook`, JSON.stringify([a.actions.length, last?.at, last?.text]), lines.join('') || `<div><time></time><span>${esc(t('Preparing…'))}</span></div>`);
}

/**
 * What a project's team lead decided in a run: the request, the tasks it planned for the crew (with what it left out
 * and why), its final review's rounds in a level 1 run (delegated review) and its opinion or last review. Empty for a
 * run without a lead.
 */
function leadPlan(a) {
  const plan = a.lead?.plan;
  const planning = a.steps.some(s => s.role === 'plan' && s.status === 'running');
  if (!a.request && !a.lead) return '';
  const who = agentName('lead', a.project);
  // A task or a mission has no planning step: only a request (or a plan already made) has a plan to show.
  const parts = a.request || plan ? [`<div class="label">${faceChip('lead', a.project)}${esc(t("{lead}'s plan", { lead: who }))}</div>`] : [];
  if (a.request) parts.push(`<p class="lead-request">${esc(a.request)}</p>`);
  if (plan) {
    parts.push(plan.tasks.length
      ? `<ol class="lead-tasks">${plan.tasks.map(x => `<li>${face(member(x.agent, a.project), 'still', 20)}<div><span class="name">${esc(agentName(x.agent, a.project))}</span><span class="hint">${esc(x.part)}</span></div></li>`).join('')}</ol>`
      : `<div class="hint">${esc(t('No task planned.'))}</div>`);
    if (plan.note) parts.push(`<div class="hint">${esc(plan.note)}</div>`);
    if (plan.error) parts.push(`<div class="hint">${esc(t('Problem with the plan: {error}', { error: plan.error }))}</div>`);
    if (plan.dropped?.length) parts.push(`<div class="hint">${esc(t('Left out: {list}', { list: plan.dropped.join('; ') }))}</div>`);
  } else if (a.request) parts.push(`<div class="hint">${esc(planning ? t('Planning the request into tasks for the crew…') : t('The plan comes after the planning step.'))}</div>`);
  // Its final review in a level 1 run (delegated review): each round's decision, and why the manager took it over.
  const reviews = a.lead?.reviews ?? [];
  if (reviews.length) {
    const decided = r => (r.decision === 'approve' ? t('approved: it goes to you without the manager\'s review, once the checks pass')
      : r.decision === 'return' ? t('sent back to the crew: {list}', { list: r.fixes.map(x => `${agentName(x.agent, a.project)} (${x.part})`).join('; ') })
        : r.decision === 'escalate' ? t('handed to the manager') : t('no clear decision'));
    parts.push(`<div class="label">${esc(t("{lead}'s final review", { lead: who }))}</div><ol class="lead-tasks">${reviews.map(r => `<li><span class="num">${esc(String(r.round))}</span><div><span class="hint">${esc(decided(r))}${r.note ? ` · ${esc(r.note)}` : ''}</span></div></li>`).join('')}</ol>`);
  }
  if (a.lead?.escalated) parts.push(`<div class="hint">${esc(t('The manager reviews it after all: {why}', { why: escalationText(a.lead.escalated.why) }))}</div>`);
  if (a.lead?.opinion) parts.push(`<div class="label">${esc(reviews.length ? t("{lead}'s last review", { lead: who }) : t("{lead}'s opinion", { lead: who }))}</div><div class="hint lead-opinion">${esc(a.lead.opinion)}</div>`);
  return `<div class="lead-plan">${parts.join('')}</div>`;
}

function drawOperations() {
  drawSteer();
  const runs = going();
  const parallel = state.parallel?.max ?? 1;
  const head = runs.length > 1 || (runs.length && parallel > 1)
    ? `<div class="hint run-count">${esc(runCountText(runs, parallel, { t }))}</div>`
    : '';
  // With several runs, each logbook is shorter, so every run fits in view one after another.
  const skeleton = `<div id="op-attention"></div>${head}${runs.length ? `<div class="runs${runs.length > 1 ? ' several' : ''}">${runs.map(runBlock).join('')}</div>` : '<div class="panel" id="op-idle"></div>'}<div id="op-queue"></div><div id="op-sessions"></div><div id="op-notices"></div><div id="op-aside"></div>`;
  if (draw('#operations', JSON.stringify([runs.map(a => a.id), parallel]), skeleton)) {
    for (const key of Object.keys(signatures)) if (key.startsWith('#op-')) delete signatures[key];
  }
  // What needs you in the crew's work (requests, failed runs, pull requests, finished tasks), above the runs.
  // the pull requests, calls and requests waiting for you are in Needs you
  const carded = cardedIds();
  const alerts = attnItems().filter(i => ['operations', 'log'].includes(i.view) && !carded.has(i.id) && !ownerNeed(i));
  const important = alerts.filter(i => i.level !== 'info');
  const notices = important.length ? attnList(important, t('Notices')) : '';
  draw('#op-attention', notices, notices);
  const info = alerts.filter(i => i.level === 'info');
  const latest = `<details class="fold" data-keep-open="info"><summary>${esc(t('Activity notices ({count})', { count: info.length }))}</summary>${attnList(info, t('Notices'), { archived: true })}</details>`;
  draw('#op-notices', latest, latest);
  const queued = drawQueue();
  drawSessions();
  // The archived projects (out of the Focus' cards), their notices and their runs in the queue: one folded section at
  // the end, named apart from the notices' own archive ("Archived (N)" above).
  const asideNotices = attnAside().filter(i => ['operations', 'log'].includes(i.view) && !carded.has(i.id) && !ownerNeed(i));
  const asleep = (state.steer?.projects ?? []).filter(p => archived(p.id));
  const asideCount = asleep.length + asideNotices.length + (queued?.count ?? 0);
  const asideHtml = asideFold('operations', asideCount, [
    asleep.length ? `<ul class="archive-projects">${asleep.map(p => `<li>${projectLink(p.id)}${projectBadge(p.id)}</li>`).join('')}</ul>` : '',
    asideNotices.map(i => attnNotice(i)).join(''),
    queued?.rows ?? '',
  ].join(''), t('From archived projects ({count})', { count: asideCount }));
  if (queued) draw('#op-aside', JSON.stringify([[...archivedNow()], asideNotices, queued?.signature]), asideHtml);
  if (!runs.length) {
    const next = nextMission();
    const crewLine = state.crew.map(x => `<span class="crew-chip">${face(x, faceState(x), 36, t(x.name))}<span class="hint">${esc(t(x.name))}</span></span>`).join('');
    const nextLine = next ? `<div class="hint">${esc(t('Next scheduled mission: {name}, {when} ({relative}).', { name: next.name, when: shortDate(next.next), relative: relative(next.next) }))}</div>` : '';
    const html = `<div class="empty">${esc(t('Nothing running. The crew is standing by.'))}</div>${nextLine}<div class="crew-line" style="margin-top:14px">${crewLine}</div>`;
    draw('#op-idle', JSON.stringify([online, state.crew.map(x => x.status), next?.next, Math.floor(Date.now() / 60000)]), html);
    return;
  }
  for (const a of runs) drawRun(a);
}

// ---------- Live sessions ----------

function sessionState(x) {
  if (x.status === 'login') return [t('Waiting for you to sign in'), 'warn'];
  // A wait the agent set up (a sign-in, a page): how long, at a glance.
  if (x.mode === 'app' && x.phase === 'working' && x.turn?.waiting) return [t('Waiting for {time}', { time: elapsed(x.turn.waiting.since) }), 'warn'];
  // a member of the crew answering a question of this conversation (src/consult.mjs)
  if (x.mode === 'app' && x.consulting && ['working', 'waiting'].includes(x.phase)) return [t('{name} is answering', { name: x.consulting.name }), 'info'];
  if (x.mode === 'app') {
    return {
      usage: [t('Waiting for Codex usage'), 'warn'],
      working: [t('Working'), 'info'], paused: [t('Paused for an update'), 'info'], permission: [t('Asks your permission'), 'warn'], waiting: [t('Your turn'), 'ok'], ended: [t('Ended'), 'neutral'],
    }[x.phase] ?? [t('Open'), 'ok'];
  }
  if (x.alive) return [t('Open'), 'ok'];
  if (x.status === 'starting' || x.status === 'open') return [t('Opening…'), 'info'];
  return [t('Ended'), 'neutral'];
}

const sessionWhere = x => (x.project ? projectName(x.project) : x.folder ?? x.cwd ?? '');

/** The messages waiting in a session's queue, as a tag beside its state ('' with none). */
const queueTag = x => (x.queued ? ` <span class="tag">${esc(t('{count} in the queue', { count: x.queued }))}</span>` : '');
// What the draw keys need so a session's wait shows its minutes as they pass.
const waitKey = x => [x.turn?.waiting ? [x.turn.waiting.since, elapsed(x.turn.waiting.since), !!x.turn.reaching] : !!x.turn?.reaching, x.consulting?.name ?? null];

/** What the owner's free terminal does to the crew of its project (src/terminal.mjs), in one line, or ''. */
function terminalCrewLine(x) {
  if (!x.terminal || !x.project) return '';
  const text = x.released ? t('The crew goes on in this project.')
    : x.held?.length ? t('Paused while it is open: {tasks}. The crew waits in this project until you close it.', { tasks: (x.heldTitles ?? x.held).map(v => `"${v}"`).join(', ') })
      : t('The crew waits in this project until you close it.');
  return `<span class="secondary">${esc(text)}</span>`;
}

/**
 * Who is in a session of a project's own agent: its conversation with the one in charge, or "Work now" (the member the
 * owner chose; an older session, the agent in charge).
 */
const sessionAgent = x => (x.work && x.member) || ((x.charge || x.work) && state.charge?.[x.project]?.agent) || null;
const sessionChip = (x, size = 22, named = false) => faceChip(sessionAgent(x), x.project, size, { named });
/** The agent of a "Work now" session, by its first name. */
const workerName = x => assistant() ? x.subject || t('Project work') : (x.memberName ? t(x.memberName) : agentName(sessionAgent(x), x.project)).split(' (')[0];

/** The sessions open, as a table (or a line saying there is none): in the app (with its conversation) or in a window. */
function sessionTable(open) {
  const rows = open.map(x => `<tr>
      <td><span class="primary">${sessionChip(x, 22, true)}${x.mode === 'app' ? `<a href="${esc(sessionHash(x))}">${esc(x.name)}</a>` : esc(x.name)}</span><span class="secondary">${esc([toolName(x.tool), x.mode === 'app' ? t('in the app') : t('in a window'), x.terminal ? t('free: you approve each action') : '', sessionWhere(x), x.missing?.length ? t('not in the prompt builder: {list}', { list: x.missing.join(', ') }) : ''].filter(Boolean).join(' · '))}</span>${terminalCrewLine(x)}</td>
      <td>${stateHtml(sessionState(x))}${queueTag(x)}</td>
      <td class="num" data-th="${esc(t('Open for'))}">${x.status === 'login' ? '—' : ticking(x.started)}</td>
      <td class="num${x.ram ? '' : ' nothing'}" data-th="${esc(t('Memory'))}">${x.ram ? bytes(x.ram) : '—'}</td>
      <td class="row-actions">${x.mode === 'app' ? `<a class="button secondary small" href="${esc(sessionHash(x))}">${esc(t('Conversation'))}</a> ` : ''}${x.terminal && x.project && !x.released ? `<button type="button" class="button secondary small" data-terminal-release="${esc(x.id)}">${esc(t('Let the crew go on'))}</button> ` : ''}<button type="button" class="button danger small" data-session-end="${esc(x.id)}">${esc(x.status === 'login' ? t('Cancel') : t('End'))}</button></td>
    </tr>`);
  return rows.length
    ? `<table class="table"><thead><tr><th>${esc(t('Session'))}</th><th>${esc(t('Status'))}</th><th>${esc(t('Open for'))}</th><th>${esc(t('Memory'))}</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table>`
    : `<div class="empty">${esc(t('No session open.'))}</div>`;
}

/** The profiles, each with its Open button. */
const profileCards = profiles => profiles.map(p => `<div class="session-profile">
      <div><div class="name">${esc(p.name)}</div><div class="hint">${esc([toolName(p.tool), p.project ? projectName(p.project) : p.folder ?? '', p.blocks.length ? t('{count} {count:block|blocks} of the prompt builder', { count: p.blocks.length }) : '', p.auto ? t('automatic, in your clone') : ''].filter(Boolean).join(' · '))}</div></div>
      <button type="button" class="button secondary small" data-session-open="${esc(p.id)}" title="${esc(p.blocks.join(', '))}">${esc(t('Open'))}</button>
    </div>`).join('');

function drawSessions() {
  const s = state.sessions ?? { profiles: [], open: [] };
  // The automatic profiles of the projects are opened from each project's page.
  const profiles = s.profiles.filter(p => !p.auto);
  const html = `<div class="label" style="margin-top:24px">${esc(t('Live sessions'))}</div>
    <div class="panel sessions">
      ${hintHelp(t('Claude Code or Codex here in the app, for work you do together.'), t('The crew goes on working in the background. Each session starts with the blocks of the prompt builder its profile names.'), { key: 'sessions' })}
      ${sessionTable(s.open)}
      ${profiles.length ? `<div class="session-profiles">${profileCards(profiles)}</div>` : `<p class="hint">${esc(t('No session profiles yet: add them under "sessions" in the settings (see the README).'))}</p>`}
    </div>`;
  draw('#op-sessions', JSON.stringify([s.open.map(x => [x.id, x.status, x.phase, x.alive, Math.round(x.ram / 1048576), x.started, x.released, x.held, x.queued, waitKey(x), language(), sessionChip(x)]), profiles]), html);
}

// ---------- A live session's conversation, in the app ----------

// The conversation shown: its session, its history (read in pieces, from "next" on) and the timer that follows it.
// opened: the consultations whose long answer is unfolded; mention: the "@" list, while it shows ({ list, active }).
const liveChat = { id: null, items: [], next: 0, data: null, timer: null, loading: false, firstOpen: false, opened: new Set(), mention: null };

const sessionHash = x => (!x.project || !state?.projects.some(p => p.id === x.project) ? `#session/${encodeURIComponent(x.id)}`
  : `#project/${encodeURIComponent(x.project)}/live/${encodeURIComponent(x.id)}`);
const allSessions = () => [...(state?.sessions?.open ?? []), ...(state?.sessions?.recent ?? [])];
/** A project's sessions in the app (not its talk with the agent in charge, pinned apart): those open first, then the latest ended ones. */
const liveSessionsOf = id => allSessions().filter(x => x.project === id && x.mode === 'app' && !x.charge);
/** The project's conversation with its agent in charge (the one open, else the latest), or null when there is none yet. */
function leadSession(id) {
  const sid = state?.charge?.[id]?.session;
  if (!sid) return null;
  return allSessions().find(x => x.id === sid) ?? { id: sid, project: id, charge: true, mode: 'app', status: 'ended', phase: 'ended', tool: 'claude' };
}

/** The conversation lives in a project's Live tab or in the session's own view: it is moved to where it is shown. */
function placeLive(home) {
  const body = $('#live-body');
  if (body.parentElement !== home) home.append(body);
  body.hidden = false;
  follow.keep($('#live-feed'));
}

// Unsent text and attachments stay on this device, in their own conversation, until sent or the tab closes.
const liveDrafts = new Map();
function saveLiveDraft() {
  if (!liveChat.id) return;
  const field = $('#live-text');
  stopDictation(field);
  if (field.value || attachments.live.list.length) liveDrafts.set(liveChat.id, { text: field.value, list: attachments.live.list });
  else liveDrafts.delete(liveChat.id);
  attachments.live.list = [];
  field.value = '';
}

function restoreLiveDraft(id) {
  const draft = liveDrafts.get(id);
  liveDrafts.delete(id);
  $('#live-text').value = draft?.text ?? '';
  attachments.live.list = draft?.list ?? [];
  fitField($('#live-text'));
  drawImageChips('live');
}

function stopLive() {
  liveReading.leave();
  closeLiveOptions();
  saveLiveDraft();
  clearInterval(liveChat.timer);
  Object.assign(liveChat, { id: null, items: [], next: 0, data: null, timer: null, firstOpen: false, opened: new Set() });
  closeMention();
  $('#live-body').hidden = true;
}

/** Shows a session's conversation and follows it every 1.5 seconds. */
function openLive(id) {
  if (liveChat.id !== id) {
    liveReading.leave();
    closeLiveOptions();
    saveLiveDraft();
    clearInterval(liveChat.timer);
    Object.assign(liveChat, { id, items: [], next: 0, data: null, firstOpen: false, opened: new Set() });
    follow.toEnd($('#live-feed')); // another conversation opens at its end
    for (const part of ['#live-head', '#live-feed', '#live-asks', '#live-queue']) delete signatures[part];
    restoreLiveDraft(id);
    closeMention();
    liveChat.timer = setInterval(pollLive, 1500);
    pollLive();
  }
  drawLive();
}

async function pollLive() {
  const id = liveChat.id;
  if (!id || liveChat.loading || document.hidden) return;
  liveChat.loading = true;
  try {
    const data = await api(`/api/session/${encodeURIComponent(id)}${liveChat.data ? `?from=${liveChat.next}` : ''}`);
    if (liveChat.id !== id) return;
    liveChat.items = [...liveChat.items, ...data.history.items].slice(-600);
    liveChat.next = data.history.next;
    liveChat.data = data;
    drawLive();
  } catch (error) {
    if (liveChat.id === id) liveChat.data = { error: error.message };
    drawLive();
  } finally {
    liveChat.loading = false;
  }
}

/** A session's phase, in words, for the line above the conversation. */
function liveUsageRetry(x) {
  return x.usageWait?.until && t('Automatic retry by {time} on Codex.', {
    time: new Date(x.usageWait.until).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }),
  });
}

function livePhaseLine(x) {
  if (x.phase === 'usage') return t('Codex reached its limit. The queue resumes here automatically when usage is available.');
  if (x.status === 'login') return t('Sign in to Codex ("codex login" in a terminal): the session starts by itself afterwards.');
  const turn = x.phase === 'working' ? x.turn ?? {} : {};
  if (turn.waiting) {
    // its last period off: the sentence around it ends with one
    const why = String(turn.waiting.said || turn.waiting.action || '').replace(/\s+/g, ' ').trim().replace(/\.$/, '');
    return t('The agent has been waiting for {time}: "{why}". If it waits for you (a sign-in, for example), do it and say so here: your message reaches it at once.', { time: elapsed(turn.waiting.since), why: why.length > 200 ? `${why.slice(0, 199)}…` : why });
  }
  if (turn.reaching) return t('Your message is on its way: it reaches the agent as soon as the action under way finishes, in this same turn. If that action passes 2 minutes, it is interrupted.');
  // Your own "@Name" question going on: the agent waits for you meanwhile.
  if (x.consulting && x.phase === 'waiting') return t('{name} is answering your question: the answer shows in the conversation. Meanwhile you can write to the agent.', { name: x.consulting.name });
  // Its answer given, the agent left something running in the background (a local site): a message stops it first.
  const left = ['waiting', 'permission'].includes(x.phase) && x.turn?.background ? ` ${t('What it left running in the background (a local site, for example) is still on: your message or your answer stops it, and the agent starts it again if it still needs it.')}` : '';
  return `${{
    working: x.tool === 'codex' ? t('The agent is working. Your messages wait in the queue and go when it finishes this turn.') : t('The agent is working. A message you send reaches it at its next safe point, once the action under way finishes.'),
    paused: t('Paused at a safe point for an update of Chiefmate: the agent carries on by itself after the restart. Your messages wait in the queue.'),
    permission: t('The agent asks your permission for something: see below.'),
    waiting: t('Your turn: the agent waits for your message.'),
    ended: x.resumable ? t('Ended. Resume, or simply write: it carries on in the same conversation.') : t('Ended.'),
  }[x.phase] ?? ''}${left}`;
}

function liveFeedHtml(x) {
  // the agent's name on its messages: a "Work now" session's own member (the one the owner chose), else the agent in charge
  const agent = assistant() && (x.work || x.charge) ? t('Chiefmate') : x.work && x.memberName ? t(x.memberName) : (x.charge || x.work) && state.charge?.[x.project] ? t(state.charge[x.project].name) : toolName(x.tool);
  let html = '';
  let actions = [];
  const flush = () => {
    if (actions.length) html += `<div class="live-actions">${actions.join('')}</div>`;
    actions = [];
  };
  // A consultation of a crew member has an entry as it starts and one as it ends: once ended, only the second shows.
  const ended = new Set(liveChat.items.filter(e => e.kind === 'consult' && e.status !== 'running').map(e => e.consult));
  // The owner's own consultations reach the agent with their next message: until then, the card says so.
  const lastOwner = liveChat.items.findLastIndex(e => e.kind === 'owner');
  // Each message's marks for a reply to it (ui/reply.js): the owner's keep the queue's id, the rest their place in the history.
  const mark = (e, who, from) => ({ id: (e.kind === 'owner' && e.id) || `h${e.n}`, who, at: e.sent ?? e.at, from });
  const chiefmate = e => mark(e, t('Chiefmate'), 'other');
  for (const [i, e] of liveChat.items.entries()) {
    if (e.kind === 'consult' && e.status === 'running' && ended.has(e.consult)) continue;
    if (e.kind === 'action') {
      actions.push(`<div class="live-action${e.failed ? ' failed' : ''}"${e.outcome ? ` data-outcome="${esc(e.outcome)}"` : ''}><time>${esc(clockTime(e.at))}</time><span>${esc(e.text)}</span></div>`);
      continue;
    }
    flush();
    if (e.kind === 'owner' && e.first) {
      html += `<details class="msg you first" data-live-first${liveChat.firstOpen ? ' open' : ''}><summary class="msg-head"><span class="msg-author">${esc(t('You'))}</span><span class="msg-meta">${esc(`${clockTime(e.at)} · ${t('first message, {count} characters', { count: e.text.length })}`)}</span></summary><div class="msg-body">${md(e.text)}</div></details>`;
    } else if (e.kind === 'owner') {
      const author = e.by === 'manager' ? t('Manager, at your request') : e.by === 'reply' ? t("Manager's answer to the agent") : t('You');
      const m = mark(e, author, e.by ? 'other' : 'owner');
      html += `<div class="msg you"${msgAttrs(m, { esc })}><div class="msg-head"><span class="msg-author">${esc(author)}</span><span class="msg-meta">${esc([clockTime(e.sent ?? e.at), e.midTurn ? t('reached it in the middle of its work') : ''].filter(Boolean).join(' · '))}</span>${replyButtonHtml(m, { t, esc })}${copyButtonHtml()}</div>${quoteHtml(e.replyTo, { t, esc })}<div class="msg-body">${md(e.text)}</div>${imagesHtml(`session/${x.id}`, e.images)}</div>`;
    } else if (e.kind === 'say') {
      const m = mark(e, agent, 'recipient');
      html += `<div class="msg manager"${msgAttrs(m, { esc })}><div class="msg-head">${sessionChip(x, 36)}<span class="msg-author">${esc(agent)}</span><span class="msg-meta">${esc(clockTime(e.at))}</span>${replyButtonHtml(m, { t, esc })}${copyButtonHtml()}</div><div class="msg-body">${x.work ? fileMoveOffer(e, { md, t, esc, here: offered('file-moves') }) : md(e.text)}</div></div>`;
    } else if (e.kind === 'consult') {
      html += consultHtml(e, x, agent, e.by === 'owner' && i > lastOwner && x.status !== 'ended');
    } else if (e.kind === 'request') {
      const m = mark(e, agent, 'recipient');
      html += e.status && e.status !== 'pending' ? requestAnswerHtml(e, x.project) : `<div class="msg system ask"${msgAttrs(m, { esc })}><span class="msg-text">${esc(e.text)}</span>${replyButtonHtml(m, { t, esc })}</div>`;
    } else if (e.kind === 'permission') {
      const said = { open: t('The agent asked your permission: {what}', { what: e.text }), done: t('You allowed: {what}', { what: e.text }), refused: t('You refused: {what}', { what: e.text }) }[e.status] ?? e.text;
      html += `<div class="msg system ask">${esc(said)}</div>`;
    } else if (e.by === 'system') {
      html += `<div class="msg system${e.error ? ' error' : ''}"${msgAttrs(chiefmate(e), { esc })}>${esc(t('Chiefmate system notice'))} · <span class="msg-text">${esc(e.text)}</span>${replyButtonHtml(chiefmate(e), { t, esc })}</div>`;
    } else if (e.news) {
      // The project's changes while the session is open (src/sessionnews.mjs): the agent reads them with its next turn.
      html += `<div class="msg system news"${msgAttrs(chiefmate(e), { esc })}>${esc(t('Project update'))} · <span class="msg-text">${esc(e.text)}</span>${replyButtonHtml(chiefmate(e), { t, esc })}</div>`;
    } else {
      html += `<div class="msg system${e.error ? ' error' : ''}"${msgAttrs(chiefmate(e), { esc })}><span class="msg-text">${esc(e.text)}</span>${replyButtonHtml(chiefmate(e), { t, esc })}</div>`;
    }
  }
  flush();
  if (!liveChat.items.length && x.phase !== 'usage') html += `<div class="msg system">${esc(liveChat.data ? t('No messages yet. Write below to start.') : t('Loading…'))}</div>`;
  if (x.phase === 'working') {
    const last = x.turn?.last;
    const wait = x.turn?.waiting;
    html += `<div class="msg manager typing"><div class="msg-head">${sessionChip(x, 36)}<span class="msg-author">${esc(agent)}</span><span class="msg-meta">${esc(wait ? t('waiting…') : t('working…'))} · ${ticking(wait?.since ?? x.turn?.since)}</span></div><div class="live-last"><span class="label">${esc(t('Last action'))}</span><time>${esc(last ? clockTime(last.at) : '')}</time><span class="text">${esc(last ? last.text : t('No action yet: reading your message.'))}</span></div></div>`;
  }
  return html;
}

/** A member of a session's crew, as the app draws it (its portrait): from the crew the session gives, by its key. */
function crewMember(key, project, name) {
  const c = (liveChat.data?.crew ?? []).find(m => m.key === key);
  const id = c?.id ?? String(key ?? '').split('@')[0];
  const found = member(id, project);
  return found.look || found.color ? found : { id: key, name: name ?? id };
}

/**
 * A consultation of a crew member in a session (src/consult.mjs), as its own card (ui/consults.js): the member's portrait
 * and name, who asked and what, then its answer, "thinking" while it goes on, or why it failed. agent: the session's
 * agent, in words; waits: the owner's consultation, not yet with the agent.
 */
function consultHtml(e, x, agent, waits) {
  const who = crewMember(e.agent, x.project, e.name);
  return consultCardHtml(e, {
    asker: e.by === 'owner' ? t('You') : agent, agent, waits, open: liveChat.opened.has(e.consult),
    portrait: state => face(who, state, 40), when: clockTime(e.at), since: ticking(e.at),
  }, { t, esc, md });
}

// ---------- The "@" list of a live session's field: whom of the crew to ask (ui/consults.js) ----------

function closeMention() {
  liveChat.mention = null;
  const box = $('#mention-list');
  if (!box) return;
  box.hidden = true;
  box.innerHTML = '';
  const field = $('#live-text');
  field.setAttribute('aria-expanded', 'false');
  field.removeAttribute('aria-activedescendant');
}

/** Opens, filters or closes the list after what is written before the cursor: "@" at the start of the message. */
function updateMention() {
  const field = $('#live-text');
  const crew = liveChat.data?.crew ?? [];
  const query = crew.length && document.activeElement === field && field.selectionStart === field.selectionEnd ? mentionQuery(field.value, field.selectionStart) : null;
  if (query === null) {
    if (liveChat.mention) closeMention();
    return;
  }
  const list = crewMatches(crew, query, 8, t);
  const was = liveChat.mention;
  const kept = was ? list.findIndex(c => c.key === was.list[was.active]?.key) : -1; // the crew is read again every 1.5 s
  const active = Math.max(0, kept);
  liveChat.mention = { list, active };
  drawMention();
}

function drawMention() {
  const m = liveChat.mention;
  if (!m) return;
  const box = $('#mention-list');
  const x = liveChat.data?.session;
  box.innerHTML = mentionListHtml(m.list, m.active, { portrait: c => face(crewMember(c.key, x?.project, c.name), 'still', 28) }, { t, esc })
    + (x?.consulting ? `<p class="mention-busy">${esc(t('{name} is still answering: ask again once the answer comes.', { name: x.consulting.name }))}</p>` : '');
  box.hidden = false;
  placeMention();
  const field = $('#live-text');
  field.setAttribute('aria-expanded', 'true');
  if (m.list.length) {
    field.setAttribute('aria-activedescendant', `mention-${m.active}`);
    box.querySelector(`#mention-${m.active}`)?.scrollIntoView({ block: 'nearest' });
  } else field.removeAttribute('aria-activedescendant');
}

/** The list as tall as the room between the top of what shows (the conversation's or the keyboard's) and the field. */
function placeMention() {
  const box = $('#mention-list');
  if (box.hidden) return;
  const top = Math.max($('#live-feed').getBoundingClientRect().top, window.visualViewport?.offsetTop ?? 0);
  box.style.maxHeight = `${Math.round(Math.max(120, Math.min(340, $('#live-form').getBoundingClientRect().top - top - 4)))}px`;
}
window.visualViewport?.addEventListener('resize', () => liveChat.mention && placeMention());
window.visualViewport?.addEventListener('scroll', () => liveChat.mention && placeMention());

/** The member chosen: "@Name " in place of what was written after "@", the cursor after it. */
function pickMention(i) {
  const m = liveChat.mention;
  const c = m?.list[i];
  if (!c) return;
  const field = $('#live-text');
  const at = field.value.indexOf('@');
  const end = field.selectionStart;
  const label = `@${mentionLabel(liveChat.data?.crew ?? [], c)} `;
  field.value = field.value.slice(0, at) + label + field.value.slice(end).replace(/^\S*\s?/, '');
  field.focus({ preventScroll: true });
  field.setSelectionRange(at + label.length, at + label.length);
  closeMention();
  fitField(field);
  drawLiveSend();
}

/** Send says where the message goes: to the member it calls by name, to the queue, or to the agent. */
/** What Interrupt does, the same in both conversations (a live session's and a step's): its title and hint. */
const INTERRUPT_HINT = () => t('Interrupt stops the agent now; the conversation goes on.');

/** A message's Copy button, the same in both conversations: its text goes to the clipboard (data-copy-msg). */
const copyButtonHtml = () => `<button type="button" class="button secondary small msg-copy" data-copy-msg title="${esc(t('Copy the message'))}" aria-label="${esc(t('Copy the message'))}">${esc(t('Copy'))}</button>`;
document.addEventListener('click', event => {
  const button = event.target.closest('[data-copy-msg]');
  if (!button) return;
  const text = button.closest('.msg, .talk')?.querySelector('.msg-body, .talk-text')?.innerText.trim();
  const failed = () => toast(t("Couldn't copy: select the text instead."));
  if (!text || !navigator.clipboard?.writeText) return failed();
  navigator.clipboard.writeText(text).then(() => toast(t('Message copied.')), failed);
});

// ---------- Replying to a message (ui/reply.js) ----------

// The message each conversation's next one answers, by conversation: the manager's, a live session's, a run's talk.
// Kept while the owner writes and moves around, until it is sent or canceled.
const quotes = new Map();
const QUOTE_PLACES = {
  manager: { bar: '#manager-quote', field: () => $('#message'), key: () => 'manager' },
  live: { bar: '#live-quote', field: () => $('#live-text'), key: () => (liveChat.id ? `live:${liveChat.id}` : null) },
  agent: { bar: '#agent-quote', field: () => $('#agent-form').text, key: () => (agentPanel.run ? `agent:${agentPanel.run}` : null) },
};
const quoteOf = which => quotes.get(QUOTE_PLACES[which].key()) ?? null;
/** The conversation an element is in: "manager", "live", "agent", or null. */
const conversationOf = el => (el.closest('#agent-talk, #agent-form') ? 'agent' : el.closest('#live-feed, #live-queue, #live-form') ? 'live' : el.closest('#chat, #chat-queue, #manager-form') ? 'manager' : null);

/** The band above a conversation's message box: the message being answered, with X; hidden with none. */
function drawQuote(which) {
  const place = QUOTE_PLACES[which];
  const reply = quoteOf(which);
  $(place.bar).hidden = !reply;
  draw(place.bar, JSON.stringify([reply, language()]), replyBarHtml(reply, { t, esc }));
}

/** Sets (or, with null, cancels) the message a conversation's next one answers; key: its conversation's, when not the one shown. */
function setQuote(which, reply, key = QUOTE_PLACES[which].key()) {
  if (!key) return;
  if (reply) quotes.set(key, reply);
  else quotes.delete(key);
  drawQuote(which);
}

/** A message's text, as the quote takes it: its body, or (a line of Chiefmate's) its words without the buttons. */
function messageText(el) {
  const body = el.querySelector(':scope > .msg-body, :scope > .talk-text, :scope > .msg-text');
  if (body) return body.innerText;
  const copy = el.cloneNode(true);
  for (const part of copy.querySelectorAll('button, .msg-head, time, .tag')) part.remove();
  return copy.textContent;
}

/** Answers a message: the band shows it above the box, and the box takes the focus (a long press: as the finger lifts). */
function replyToMessage(el, { focus = true } = {}) {
  const which = conversationOf(el);
  const reply = which ? replyOf(el.dataset, messageText(el)) : null;
  if (!reply) return;
  setQuote(which, reply);
  if (!focus) return;
  const field = QUOTE_PLACES[which].field();
  field.focus({ preventScroll: true });
  // With a mouse, the band, the box and Send come into view when the page had them below its edge (a live session's
  // column under its head); a phone's keyboard brings them up by itself (fit()), with nothing moving under the finger.
  if (!matchMedia('(pointer: coarse)').matches) field.closest('form')?.scrollIntoView({ block: 'nearest' });
}

/** The message a quote stands for, brought into view and lit for a moment; one no longer shown says so. */
function jumpToQuoted(button) {
  const id = button.dataset.quoteJump;
  const zone = button.closest('.chat-column, #agent-panel') ?? document;
  const target = [...zone.querySelectorAll('[data-msg-id]')].find(e => e.dataset.msgId === id && !e.contains(button));
  if (!target) return toast(t('The message answered is no longer among those shown in this conversation.'));
  target.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  target.classList.remove('quote-target');
  void target.offsetWidth; // the light starts again on a second tap
  target.classList.add('quote-target');
  setTimeout(() => target.classList.remove('quote-target'), 2400); // the light's length (ui/style.css quote-lit)
}

document.addEventListener('click', event => {
  const reply = event.target.closest('[data-msg-reply]');
  const jump = event.target.closest('[data-quote-jump]');
  const cancel = event.target.closest('[data-quote-cancel]');
  if (reply) {
    const message = reply.closest('[data-msg-id]');
    if (message) replyToMessage(message);
  } else if (jump) jumpToQuoted(jump);
  else if (cancel) {
    const which = conversationOf(cancel);
    if (!which) return;
    setQuote(which, null);
    QUOTE_PLACES[which].field().focus({ preventScroll: true });
  }
});
// While the owner types, a tap on Reply, on a quote or on X keeps the box's focus (and a phone's keyboard): nothing
// moves under the finger before the tap lands.
document.addEventListener('mousedown', event => {
  if (event.target.closest?.('[data-msg-reply], [data-quote-jump], [data-quote-cancel]')) event.preventDefault();
});
// On a phone, a long press on a message answers it too.
for (const feed of [$('#chat'), $('#live-feed'), $('#agent-talk')]) {
  longPress(feed, message => {
    navigator.vibrate?.(12);
    replyToMessage(message, { focus: false });
  }, { onRelease: message => QUOTE_PLACES[conversationOf(message)]?.field().focus({ preventScroll: true }) });
}
// Esc in the box cancels the reply (before anything else Esc does there: the "@" list goes first).
for (const [which, place] of Object.entries(QUOTE_PLACES)) {
  place.field().addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || !quoteOf(which) || (which === 'live' && liveChat.mention)) return;
    event.preventDefault();
    event.stopPropagation();
    setQuote(which, null);
  });
}

function drawLiveSend() {
  const x = liveChat.data?.session;
  if (!x) return;
  const send = $('#live-send');
  const called = !attachments.live.list.length ? mentionTarget(liveChat.data?.crew ?? [], $('#live-text').value) : null;
  const queue = liveChat.data?.queue ?? [];
  send.textContent = called ? t('Ask {name}', { name: t(called.name).split(' (')[0] })
    : x.phase === 'working' || queue.length || x.status === 'login' ? t('Add to the queue') : x.status === 'ended' ? t('Resume and send') : t('Send');
  if (!phoneQuery.matches) $('#live-hint').textContent = called ? t("It goes straight to {name}, with no turn of the agent; the agent gets the answer with your next message.", { name: t(called.name) }) : x.phase === 'working' ? INTERRUPT_HINT() : '';
}

// The folds of the band of what the session asks (ui/asks.js), kept while its conversation is shown.
let askFolds = newFolds(null);
const askFacts = r => (r.explain ? permissionFacts(r.explain, r.id)
  : `<span class="ask-full">${esc(t('The agent asks to: {what}', { what: r.what }))}</span><span class="hint">${esc(t('Allowed, it is told to go ahead; the permission lasts for this session.'))}</span>`);

// Session actions open above the conversation, outside its message layout.
function closeLiveOptions() {
  if ($('#live-options').open) $('#live-options').close();
}
$('#live-options').addEventListener('click', event => {
  if (event.target.closest('button, a')) closeLiveOptions();
});
phoneQuery.addEventListener('change', closeLiveOptions);

function phoneLiveHead(x, stop, paused) {
  const subject = x.subject || x.name;
  const project = x.project && projectName(x.project);
  const back = project ? `<button type="button" class="button secondary live-room-close" data-live-close
    aria-label="${esc(t('Back to the project'))} · ${esc(project)}"><span aria-hidden="true">←</span><b>${esc(project)}</b></button>` : '';
  const options = `<button type="button" class="button secondary" data-live-options aria-haspopup="dialog" aria-controls="live-options">${esc(t('Options'))}</button>`;
  // Permissions and logins take precedence over quiet time. The full reason and
  // release action remain available in the details, even when the screen is short.
  const attention = ['login', 'permission', 'usage'].includes(x.phase) || x.status === 'login' || x.turn?.waiting;
  const status = x.turn?.waiting ? [t('Waiting'), 'warn'] : !attention && paused && x.held?.length ? [t('Task paused'), 'warn']
    : !attention && paused && x.stale ? [t('Next message starts a new chat'), 'warn']
      : !attention && paused && x.quiet ? [t('Quiet since {time}', { time: clockTime(x.quiet) }), 'neutral'] : sessionState(x);
  return `<div class="live-mobile">${back}${stop}${options}</div>
    <div class="live-topic"><b>${esc(subject)}</b>${stateHtml(status)}${queueTag(x)}</div>
    ${x.usageWait ? `<div class="hint">${esc(liveUsageRetry(x))}</div>` : ''}`;
}

function drawLive() {
  const d = liveChat.data;
  if (!liveChat.id) return;
  if (d?.error) {
    closeLiveOptions();
    const html = `<div class="empty">${esc(d.error)}</div>`;
    draw('#live-head', html, html);
    return;
  }
  // The session from the app's state (memory, from the latest reading) or, until it has it, from the conversation.
  const x = { ...(d?.session ?? {}), ...(allSessions().find(s => s.id === liveChat.id) ?? {}), ...(d?.session ? { phase: d.session.phase, turn: d.session.turn, usageWait: d.session.usageWait } : {}) };
  if (!x.id) return;
  const ended = x.status === 'ended';
  const system = openSystem(state?.projects?.find(p => p.id === x.project)?.devUrl);
  const actions = [
    system,
    x.separateTree && !x.released && !x.continuedBy ? `<button type="button" class="button secondary small" data-live-review="${esc(x.id)}">${esc(t('Review changes'))}</button>` : '',
    x.separateTree && ended && !x.released && !x.continuedBy ? `<button type="button" class="button secondary small" data-clean-copy="${esc(x.id)}">${esc(t('Release clean copy'))}</button>` : '',
    assistant() && x.work ? `<button type="button" class="button secondary small" data-rename-session="${esc(x.id)}">${esc(t('Rename conversation'))}</button>` : '',
    ended && x.resumable ? `<button type="button" class="button small" data-live-resume="${esc(x.id)}">${esc(t('Resume'))}</button>` : '',
    !ended ? `<button type="button" class="button danger small" data-session-end="${esc(x.id)}">${esc(x.work ? t('End and summarize') : t('End'))}</button>` : '',
  ].join('');
  const stop = x.phase === 'working' && online ? `<button type="button" class="button danger small live-head-interrupt convo-interrupt" data-live-interrupt title="${esc(INTERRUPT_HINT())}">${esc(t('Interrupt'))}</button>` : '';
  const back = `<button type="button" class="button secondary small live-room-close" data-live-close title="Esc">${icon('pasta')}${esc(t('Back to the project'))}</button>`;
  const work = x.work ? ` <span class="tag">${esc(assistant() ? t('Live') : t('Work now'))}</span>${x.separateTree ? ` <span class="hint">${esc(x.released ? t('Copy released') : t('Separate copy from {base}', { base: x.base }))}</span>` : x.copy ? ` <span class="hint">${esc(t('In a separate copy: the crew goes on in the project.'))}</span>` : ''}` : '';
  // The crew's task paused for this session: what it is, that it resumes at the end, and "Let it go on" meanwhile.
  const paused = x.work && !ended && x.held?.length ? `<div class="live-phase">${esc(t('Paused while you work: {tasks}. It resumes by itself when you end, or after 30 minutes with no activity.', { tasks: (x.heldTitles ?? x.held).map(v => `"${v}"`).join(', ') }))} <button type="button" class="button secondary small" data-work-release="${esc(x.id)}" title="${esc(t("The crew's task goes on now in its own working copy; you keep working in your clone."))}">${esc(t('Let it go on'))}</button></div>`
    // Quiet for a day: the next message starts a new conversation. Gone quiet: the crew went back to work in the project.
    : x.work && !ended && x.stale ? `<div class="live-phase">${esc(t('Quiet for over a day: your next message ends this conversation with its summary and starts a new one, with the project as it is now.'))}</div>`
      : x.work && !ended && x.quiet ? `<div class="live-phase">${esc(t('Quiet since {time}: the crew is free to work on this project meanwhile. When you write again, its task here pauses at a safe point, once the agent answers.', { time: shortDate(x.quiet) }))}</div>` : '';
  const facts = `<div class="live-title"><span class="primary">${sessionChip(x, 28, true)}${esc(x.name)}${work}</span><span class="secondary">${esc([toolName(x.tool), sessionWhere(x), x.cwd ?? '', x.model ?? ''].filter(Boolean).join(' · '))}</span></div>
    <div class="live-facts">${stateHtml(sessionState(x))}${queueTag(x)}<span>${esc(t('Memory'))} <span class="num">${x.ram ? bytes(x.ram) : '—'}</span></span><span>${esc(t('Open for'))} ${ended ? '—' : ticking(x.started)}</span><span>${esc(t('{count} {count:turn|turns}', { count: x.turns ?? 0 }))}</span><span class="compose-buttons">${phoneQuery.matches ? actions : stop + actions + back}</span></div>
    <div class="live-phase${['permission', 'login', 'usage'].includes(x.phase) || x.status === 'login' || (x.phase === 'working' && x.turn?.waiting) ? ' warn' : ''}">${esc(livePhaseLine(x))}</div>`;
  const phone = phoneQuery.matches;
  const head = phone ? phoneLiveHead(x, stop, paused) : facts + paused;
  const key = JSON.stringify([phone, x.id, x.name, x.subject, x.status, x.phase, x.released, x.ram, x.turns, x.resumable, x.work, x.copy, x.held, x.quiet, x.stale, x.queued, waitKey(x), online, system, language(), sessionChip(x)]);
  draw('#live-head', phone ? head : key, head);
  const address = [x.project && projectName(x.project), x.subject || x.name].filter(Boolean).join(' · ');
  draw('#live-writing-to', address, esc(address));
  if (phone) draw('#live-option-body', key, facts + paused);
  draw('#live-feed', JSON.stringify([x.id, liveChat.next, liveChat.items.length, x.phase, x.status, x.turn?.since, x.turn?.last?.at, x.turn?.waiting?.since, !!d, language(), sessionChip(x), [...liveChat.opened], (d?.crew ?? []).map(c => c.key)]), liveFeedHtml(x));

  if (d?.history) liveReading.update(x.id, x.subject || x.name, sessionState(x)[0]);
  drawQuote('live');

  // What the agent asks of you: a compact band (ui/asks.js), each permission with Allow and Refuse.
  const asks = (d?.requests ?? []).filter(r => r.kind === 'permission');
  if (askFolds.session !== x.id) askFolds = newFolds(x.id);
  askFolds = keepFolds(askFolds, asks);
  draw('#live-asks', JSON.stringify([x.id, asks, askFolds, language()]), asksHtml(asks, askFolds, { t, esc, facts: askFacts }));

  const queue = d?.queue ?? [];
  $('#live-queue').hidden = !queue.length;
  const reachesNow = x.tool !== 'codex' && x.phase === 'working';
  const retry = liveUsageRetry(x);
  const queued = `${queueHead(queue.length, retry || (reachesNow ? t('They reach the agent together, in order, at its next safe point, without waiting for the end of this turn.') : t('They go together, in order, when the agent finishes this turn.')))}${queue.map(m => `<div class="queued-msg" data-msg-id="${esc(m.id)}">
      <div class="msg-head"><span class="tag">${esc(m.first ? t('first message') : m.by === 'system' ? t('Chiefmate system notice') : t('queued'))}</span><span class="msg-meta">${esc(clockTime(m.at))}</span>
        ${m.first || m.by === 'system' ? '' : `<span class="queued-actions"><button type="button" class="button danger small" data-live-unqueue="${esc(m.id)}">${esc(t('Remove'))}</button></span>`}</div>
      ${quoteHtml(m.replyTo, { t, esc })}<div class="msg-body">${m.first ? esc(t('{count} characters', { count: m.text.length })) : m.by === 'system' ? esc(m.text) : md(m.text)}</div>${imagesHtml(`session/${x.id}`, m.images)}</div>`).join('')}`;
  draw('#live-queue', JSON.stringify([x.id, queue, reachesNow, retry, language(), phoneQuery.matches]), queue.length ? queued : '');

  const working = x.phase === 'working';
  $('#live-send').disabled = !online;
  drawLiveSend();
  $('#live-interrupt').hidden = !online || !working;
  const crew = (d?.crew ?? []).length > 0;
  if (crew !== liveChat.crewShown) {
    liveChat.crewShown = crew;
    drawPlaceholders();
  }
  if (liveChat.mention) drawMention();
}

/**
 * A project's Live tab: the conversation with its agent in charge pinned first (its open requests to the manager above
 * it), its sessions in the app and in a window, a new one with each profile, and the conversation of the one chosen.
 */
function drawProjectLive(id) {
  const c = state.charge?.[id];
  const lead = leadSession(id);
  // the old In charge tab's address: its conversation, once the state says which
  if (leadAsked === id && state.charge) {
    leadAsked = null;
    if (lead && !pageLiveSession()) history.replaceState(null, '', sessionHash(lead));
  }
  const sessions = liveSessionsOf(id);
  const open = sessions.filter(x => x.status !== 'ended');
  const earlier = sessions.filter(x => x.status === 'ended').filter((x, i) => i < 4 || (x.separateTree && !x.released && !x.continuedBy));
  const chosen = (lead && pageLiveSession() === lead.id ? lead : null) ?? sessions.find(x => x.id === pageLiveSession()) ?? open[0] ?? null;
  const profiles = (state.sessions?.profiles ?? []).filter(p => p.project === id && !open.some(x => x.profile === p.id));
  // the sessions in a window of their own (and your free terminal): no conversation here, but End
  const windows = (state.sessions?.open ?? []).filter(x => x.project === id && x.mode !== 'app');
  const noClone = noCloneAttr(projectPage.data?.id === id ? projectPage.data : null);
  // A "Work now" session says whose it is: the agent's face and name.
  const card = x => `<a class="live-card${chosen?.id === x.id ? ' active' : ''}" href="${esc(sessionHash(x))}">
      <span class="primary">${x.work ? `${sessionChip(x)}${esc(`${assistant() ? workerName(x) : t('Work now with {name}', { name: workerName(x) })} · ${toolName(x.tool)}`)}` : esc(toolName(x.tool))}</span>${stateHtml(sessionState(x))}${queueTag(x)}
      <span class="hint">${esc([x.separateTree && !x.continuedBy ? (x.released ? t('Copy released') : t('Separate copy')) : '', x.status === 'ended' ? t('ended {when}', { when: relative(x.ended) }) : t('open since {time}', { time: clockTime(x.started) }), x.ram ? bytes(x.ram) : ''].filter(Boolean).join(' · '))}</span></a>`;
  const windowCard = x => `<div class="live-card live-window">
      <span class="primary">${sessionChip(x)}${esc(x.name ?? toolName(x.tool))}</span>${stateHtml(sessionState(x))}
      <span class="hint">${esc([toolName(x.tool), x.terminal ? t('free: you approve each action') : t('in a window'), t('open since {time}', { time: clockTime(x.started) })].join(' · '))}</span>
      <span class="live-window-actions">${x.terminal && !x.released ? `<button type="button" class="button secondary small" data-terminal-release="${esc(x.id)}">${esc(t('Let the crew go on'))}</button>` : ''}<button type="button" class="button danger small" data-session-end="${esc(x.id)}">${esc(x.status === 'login' ? t('Cancel') : t('End'))}</button></span>
    </div>`;
  // The agent in charge's conversation, pinned first: what it is is said in its tip.
  const pinnedName = c && assistant() ? t('Plan a task') : c ? t(c.name) : '';
  const pin = c && assistant() ? t('Planning') : c ? (c.lead ? t('Team lead · pinned') : t('In charge · pinned')) : '';
  const about = c && assistant() ? t('A planning conversation can read and propose tasks. Changes require a work conversation.') : c ? `${c.lead ? t('The team lead of this project, with its memory.') : t("The main member of this project's crew.")} ${t('Talk, ask and plan here. It changes nothing by itself: what is to be done goes to the manager as a request, and the manager authorizes it, asks to wait or brings it to you.')}` : '';
  const pinned = !c ? ''
    : lead ? `<a class="live-card live-pinned${chosen?.id === lead.id ? ' active' : ''}" href="${esc(sessionHash(lead))}" title="${esc(about)}">
        <span class="live-pin">${esc(pin)}</span>
        <span class="primary">${faceChip(c.agent, id, 22)}${esc(pinnedName)}</span>${stateHtml(sessionState(lead))}${queueTag(lead)}
        <span class="hint">${esc(lead.status === 'ended' ? (lead.ended ? t('ended {when}', { when: relative(lead.ended) }) : t('Ended')) : t('open since {time}', { time: clockTime(lead.started) }))}</span></a>`
      : `<button type="button" class="live-card live-pinned" data-charge-open="${esc(id)}" title="${esc(about)}">
        <span class="live-pin">${esc(pin)}</span>
        <span class="primary">${faceChip(c.agent, id, 22)}${esc(pinnedName)}</span>
        <span class="hint">${esc(t('Start the conversation'))}</span></button>`;
  // Its requests to the manager: those still open always, above it; the answered ones with its conversation open.
  const asks = chargeOpen(id);
  const answered = chosen && chosen === lead ? (c?.requests ?? []).filter(r => !asks.includes(r)) : [];
  const requests = asks.length || answered.length ? `<div class="live-requests"><div class="label">${esc(t('Requests to the manager'))}</div>
      ${asks.length ? `<div class="charge-requests">${asks.map(requestRow).join('')}</div>` : ''}
      ${answered.length ? `<details class="charge-earlier"${asks.length ? '' : ' open'}><summary>${esc(t('Answered ({count})', { count: answered.length }))}</summary><div class="charge-requests">${answered.map(requestRow).join('')}</div></details>` : ''}</div>` : '';
  // Phones: with a session on the screen, the list is one line until opened; another session's state shows in it.
  const all = lead && lead.status !== 'ended' ? [lead, ...open] : open;
  const nameOf = x => (x === lead ? (assistant() ? t('Planning') : t(c.name).split(' (')[0]) : x.work ? workerName(x) : toolName(x.tool));
  const line = chosen ? sessionsLine({ open: all.length, earlier: earlier.length, others: all.filter(x => x !== chosen).map(x => ({ name: nameOf(x), word: sessionState(x)[0], waits: sessionState(x)[1] === 'warn' })) }, { t, esc }) : '';
  // One "New session": the profile itself when there is one, else a menu naming each profile (ui/choose.js); on this
  // computer, each profile opens in the app or in a window of its own.
  const here = onThisComputer();
  const items = profileItems(profiles, { t, esc, toolName, shortModel }).map(x => (here ? { ...x, ways: [{ attrs: x.attrs, name: t('In the app') }, { attrs: `${x.attrs} data-window="1"`, name: t('In a window') }] } : x));
  const off = noClone ? t('No clone of yours on this computer: set "local_clone" in its settings.') : '';
  const html = `${line}${requests}<div class="live-list">
      ${assistant() && c ? newChatButton(noClone) : ''}${pinned}${open.map(card).join('')}${windows.map(windowCard).join('')}
      ${choiceHtml({ label: assistant() ? t('Other session options') : t('New session'), one: profiles.length ? t('New session: {tool}', { tool: toolName(profiles[0].tool) }) : '', items, key: `new-session:${id}`, off }, { esc })}
    </div>
    ${earlier.length ? `<div class="live-earlier"><span class="label">${esc(t('Earlier'))}</span>${earlier.map(card).join('')}</div>` : ''}
    ${sessions.length || lead ? '' : hintHelp(t('Claude Code or Codex here in the app, in your clone of the project.'), t("You see what it says and each action (commands, files read and edited) as it happens. It starts with the project's blocks of the prompt builder."), { key: 'live-intro' })}`;
  const who = c ? member(c.agent, id) : null;
  const signature = [id, sessions.map(x => [x.id, x.name, x.status, x.phase, x.released, Math.round(x.ram / 1048576), x.queued, waitKey(x)]), lead && [lead.id, lead.status, lead.phase, lead.queued, waitKey(lead)],
    windows.map(x => [x.id, x.status, x.phase, x.released]), c?.requests, who && [faceState(who), who.name], chosen?.id, profiles.map(p => [p.id, p.name, p.model]), here, !!noClone, language(), line];
  // An open menu stays as it is under the pointer or the keyboard; the list is drawn again once it closes.
  if (!$('#project-live-list details.menu[open]') && draw('#project-live-list', JSON.stringify(signature), html) && line) applyFolds();
  if (!chosen) {
    stopLive();
    return;
  }
  placeLive($('#project-live'));
  openLive(chosen.id);
}

/** A session's own view ("#session/<id>"), for the sessions outside the projects (a library folder, a folder of their own). */
function drawSessionPage() {
  const id = pageSession();
  const x = allSessions().find(s => s.id === id);
  const html = `<div class="view-header"><div><h1>${esc(x?.name ?? t('Live session'))}</h1><p>${esc(t('A conversation with the agent, here in the app.'))} <a href="#operations">${esc(t('All the sessions, in the In progress section'))}</a></p></div></div>`;
  draw('#session-page', JSON.stringify([id, x?.name, language()]), html);
  placeLive($('#view-session'));
  openLive(id);
}

async function sendLive() {
  const text = $('#live-text').value;
  const images = readyImages('live');
  if (!images || (!text.trim() && !images.length && !toReturn('live').length) || !liveChat.id) return;
  stopDictation($('#live-text'));
  $('#live-send').disabled = true;
  try {
    // A file returned is saved in its project first; the agent is told what came of it.
    const id = liveChat.id;
    const returned = await sendReturned('live');
    if (!returned || liveChat.id !== id) return;
    const m = await api('/api/session/say', { id, text: returned.length ? [text.trim(), ...returned].filter(Boolean).join('\n\n') : text, ...(images.length ? { images } : {}), ...replyPayload(quotes.get(`live:${id}`)) });
    if (liveChat.id !== id) {
      const draft = liveDrafts.get(id);
      if (draft?.text === text) draft.text = '';
      if (draft) draft.list = draft.list.filter(c => !images.includes(c.id));
      if (!m.consult) quotes.delete(`live:${id}`);
      return;
    }
    if ($('#live-text').value === text) $('#live-text').value = '';
    fitField($('#live-text'));
    clearImages('live');
    // The reply went with it; a question to a member of the crew ("@Name") keeps it for the message to the agent.
    if (!m.consult) setQuote('live', null, `live:${id}`);
    follow.toEnd($('#live-feed')); // what you sent comes into view, also after replying to a message far up
    // A "Work now" conversation quiet for a day started again clean with this message: the new one is shown.
    if (m.session) {
      toast(t('This conversation had been quiet for over a day: it ended with its summary, and your message opens a new one, with the project as it is now.'));
      await refresh();
      location.hash = sessionHash(m.session);
      return;
    }
    // "@Name ...": a member of the crew was asked, with no turn of the agent (src/consult.mjs).
    if (m.consult) toast(t('Asked {name}: the answer shows here, and the agent gets it with your next message.', { name: m.consult.name }));
    else if (m.usageWait) toast(t('Codex reached its limit. The queue resumes here automatically when usage is available.'));
    else if (m.midTurn) toast(t('On its way: it reaches the agent at its next safe point, in the middle of its work.'));
    else if (m.queued) toast(t('In the queue: it goes when the agent finishes this turn.'));
    await pollLive();
    refresh();
  } catch (error) {
    toast(error.message);
  } finally {
    $('#live-send').disabled = !online;
  }
}

// ---------- Missions ----------

/**
 * The missions: those of an archived project (hibernated or retired) in the folded section at the end, with its
 * project's badge; a mission suspended on its own in an active project stays in its place, with its "Suspended" badge.
 */
function drawMissions() {
  const [active, aside] = splitAside(state.missions);
  const badge = m => (archived(m.project) ? projectBadge(m.project) : m.standing === 'suspended' ? standingBadge({ state: 'suspended', since: m.suspended?.at, reason: m.suspended?.reason }, { t, esc, date: dayDate }) : '');
  const { scheduled, days, manual, suspended } = agenda(active);
  const card = m => `
    <details data-keep-open="mission:${esc(m.id)}" class="panel mission"${m.standing && m.standing !== 'active' ? ` data-standing="${esc(m.standing)}"` : ''}>
      <summary class="mission-summary">
        <span class="num">${m.next ? esc(clockTime(m.next)) : icon('rep')}</span>
        <span><b>${esc(m.name)}</b><small>${esc(projectName(m.project))} · ${esc(m.schedule)}</small></span>
      </summary>
      <div class="mission-top">
        <div>${m.late ? lateTag(m.late) : ''}${badge(m)}<div class="hint">${esc(m.description ?? '')}</div></div>
        <button type="button" class="button${suspendedMission(m) || archived(m.project) ? ' secondary' : ''}" data-run="${esc(m.id)}">${esc(t('Run now'))}</button>
      </div>
      <dl class="facts">
        <dt>${esc(t('Project'))}</dt><dd>${projectLink(m.project)}</dd>
        <dt>${esc(t('Crew, in order'))}</dt><dd><div class="crew-line">${m.crew.map(id => `<span class="crew-chip">${face(member(id, m.project), 'still', 22)}${esc(agentName(id, m.project))}</span>`).join('<span class="arrow">→</span>')}</div></dd>
        <dt>${esc(t('Schedule'))}</dt><dd>${esc(m.schedule)}</dd>
        <dt>${esc(t('Next run'))}</dt><dd class="num">${m.next ? `${shortDate(m.next)} (${esc(relative(m.next))})` : '—'}</dd>
        <dt>${esc(t('Last run'))}</dt><dd>${m.last ? `${stateHtml(historyLabel(m.last))} <span class="num hint">${shortDate(m.last.created)}</span>${m.last.pullRequest ? ` · <a href="${esc(m.last.pullRequest)}" target="_blank" rel="noopener">${esc(t('pull request'))}</a>` : ''}` : '—'}</dd>
      </dl>
    </details>`;
  const group = (id, title, list) => list.length ? `<details class="fold mission-group" data-keep-open="missions:${id}"><summary>${esc(title)} (${list.length})</summary>${list.map(card).join('')}</details>` : '';
  const heading = day => new Date(day).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const html = state.missions.length ? [
    `<p class="mission-next">${esc(t('{count} scheduled', { count: scheduled.length }))} · ${esc(t('{count} on demand', { count: manual.length }))} · ${esc(t('{count} suspended', { count: suspended.length }))} · ${esc(t('Archived ({count})', { count: aside.length }))}</p>`,
    ...days.map(day => `<h2 class="agenda-day">${esc(heading(day[0].next))}</h2>${day.map(card).join('')}`),
    group('manual', t('On demand'), manual),
    group('suspended', t('Suspended'), suspended),
    asideFold('missions', aside.length, aside.map(card).join('')),
  ].join('') : `<div class="empty">${esc(t('No missions yet. Add one in config/chiefmate.json, or ask the manager.'))}</div>`;
  draw('#missions', html, html);
}

// ---------- Crew ----------

function drawCrew() {
  const cards = state.crew.map(a => {
    // A base agent deactivated (src/agents.mjs) takes no new work in the projects of the general crew.
    const status = a.inactive ? [t('Deactivated'), 'neutral'] : agentStatus(a);
    const busy = online && a.status !== 'idle';
    let last = t('No work yet');
    if (a.last) last = a.last.chat ? t('Answered you {when}', { when: relative(a.last.at) }) : t('{when}: {title}', { when: relative(a.last.at), title: a.last.title });
    return `<article class="crew-card${a.inactive ? ' inactive' : ''}" style="--agent:${esc(faceColor(a))}"${online ? opensPanel(a.runs?.[0]) : ''}>
      ${face(a, faceState(a), 88, `${t(a.name)}: ${status[0]}`)}
      <div>
        <div class="crew-top"><div><h2>${esc(t(a.name))}</h2><div class="hint">${esc(t(a.title ?? ''))}</div></div><span class="marks">${toolBadge(a)}<span class="model" title="${esc(a.model ?? '')}">${esc(modelLabel(a))}</span></span></div>
        ${stateHtml(status)}
        ${busy ? `<div class="crew-now">${esc(agentDetail(a))}</div>` : ''}
        ${speechBubble(speechFor(a.id))}
        <p class="crew-role">${esc(t(a.role ?? ''))}</p>
        <dl class="facts">
          <dt>${esc(t('Last work'))}</dt><dd>${esc(last)}</dd>
          <dt>${esc(t('This week'))}</dt><dd>${esc(a.id === 'manager' ? t('{count} {count:answer|answers} · {steps} {steps:review|reviews}', { count: a.week.answers, steps: a.week.steps }) : t('{count} {count:step|steps} · {minutes} min', { count: a.week.steps, minutes: a.week.minutes }))}</dd>
          <dt>${esc(t('Time limit'))}</dt><dd class="num">${a.maxMinutes ? esc(t('{minutes} min per step', { minutes: a.maxMinutes })) : '—'}</dd>
          <dt>${esc(a.id === 'manager' ? t('Effort (reviews)') : t('Effort'))}</dt><dd>${effortPick(a)}</dd>
          ${a.id === 'manager' ? `<dt>${esc(t('Effort (conversation)'))}</dt><dd>${effortPick(a, { chat: true })}</dd>` : ''}
        </dl>
        <div class="actions left">${a.id === 'manager' ? `<a href="#manager" class="button secondary small">${esc(t('Talk'))}</a>` : a.inactive ? `<button type="button" class="button secondary small" data-agent-status="${esc(a.id)}" data-to="active">${esc(t('Reactivate'))}</button>` : `<button type="button" class="button secondary small" data-assign="${esc(a.id)}">${esc(t('Give a task'))}</button>`}</div>
      </div>
    </article>`;
  });
  const changes = state.effortHistory ?? [];
  const html = `<div class="crew-grid">${cards.join('')}</div>
    <details class="effort-history" data-keep-open="effort-history"><summary>${esc(t('Effort changes ({count})', { count: changes.length }))}</summary>${changes.map(effortChangeHtml).join('') || `<div class="hint">${esc(t('No effort change recorded.'))}</div>`}<p class="hint">${esc(t('A change counts from the next step and shows in the report of the runs going on. Guide: docs/effort.md.'))}</p></details>`;
  const settings = assistant() ? `<details class="panel" data-keep-open="base-settings"><summary>${esc(t('Function settings and history'))}</summary>${html}</details>` : html;
  if (!pickingEffort('#crew')) draw('#crew', settings, settings);
  drawTeamSummary();
  drawTeams();
  if (currentView() === 'crew') showCrewOf(crewProject()); // "#crew/<id>" read before the first state
  drawCallsSettings();
}

/** A project's team lead, above its crew: its base agent, its memory and what it is doing. */
function teamLead(a, project, bubbles = false) {
  const facts = [
    t('Team lead'),
    a.base && a.base !== a.id ? t('Based on {agent}', { agent: agentName(a.base) }) : '',
    a.extra ? t('with instructions for this project') : '',
    a.memory ? t('memory: {count} {count:line|lines}, updated {when}', { count: a.memory.lines, when: relative(a.memory.updated) }) : t('no memory yet'),
    // Its review: the final one of level 1 runs (delegated review) or a first one; and what its crew wrote to it.
    a.delegated ? t('final review of level 1 runs') : t('first review only'),
    a.open ? t('{count} open from the crew', { count: a.open }) : '',
  ];
  // the team lead has no card: its Work now (or Talk with, on its task) sits under its facts
  const info = state.projects.find(p => p.id === project);
  const work = online ? cardActionHtml(callableAgent(callableOf(state, project), a.key ?? a.id), project, { t, esc, noClone: info?.clone === false ? noCloneAttr(info) : '' }) : '';
  return `<div class="team-member team-lead"${online ? opensPanel(a.runs?.[0]) : ''}>${face(a, faceState(a), 48)}<div><div class="name">${esc(t(a.name))} <span class="model" title="${esc(a.model ?? '')}">${esc(modelLabel(a))}</span></div><div class="hint">${esc(facts.filter(Boolean).join(' · '))}</div>${bubbles ? speechBubble(speechFor(a.id, project)) : ''}${work ? `<div class="actions left">${work}</div>` : ''}</div><div class="team-side">${effortPick(a, { project })}${stateHtml(agentStatus(a))}</div></div>`;
}

/** A member's row as it was before the agents had cards: for one the state does not list among the agents. */
const plainRow = (a, project, bubbles) => `<div class="team-member"${online ? opensPanel(a.runs?.[0]) : ''}>${face(a, faceState(a), 44)}<div><div class="name">${esc(t(a.name))} <span class="model" title="${esc(a.model ?? '')}">${esc(modelLabel(a))}</span></div><div class="hint">${esc([a.base && a.base !== a.id ? t('Based on {agent}', { agent: agentName(a.base) }) : t(a.title ?? ''), a.extra ? t('with instructions for this project') : '', (a.mcp ?? []).length ? t('tools: {list}', { list: a.mcp.join(', ') }) : ''].filter(Boolean).join(' · '))}</div>${bubbles ? speechBubble(speechFor(a.id, project)) : ''}</div><div class="team-side">${effortPick(a, { project })}${stateHtml(agentStatus(a))}</div></div>`;

// ---------- The agents (src/agents.mjs, docs/crew.md): the org chart by project and each agent's card ----------

/** An agent the state lists (state.agents), by its key ("ana", "writer", "generalist@site"). */
const agentByKey = key => (state?.agents?.list ?? []).find(a => a.key === key) ?? null;
const share = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '—');
const dayLabel = day => (day ? new Date(`${day}T12:00:00`).toLocaleDateString(locale()) : '—');

/** A record in one short line: how many tasks (what happened, never a grade: the agents have no ranks). */
const recordShort = s => (s?.count ? t('{count} {count:task|tasks}', { count: s.count }) : t('No task recorded yet'));

/** The whole record in words: tasks, approved with no correction, corrected by the review, failed and the mean time. */
function recordLong(s) {
  if (!s?.count) return t('No task recorded yet');
  const mean = s.meanMs ? t('{minutes} min', { minutes: Math.max(1, Math.round(s.meanMs / 60000)) }) : '—';
  return t('{count} {count:task|tasks}: {clean} approved with no correction, {corrected} corrected by the review, {failed} failed; mean time {mean}', {
    count: s.count, clean: s.clean, corrected: s.corrected, failed: s.failed, mean,
  });
}

/** The record by the model and effort the steps ran with, one line each: tasks, with no correction, mean time and tokens. */
const levelsHtml = list => list.map(x => `<div>${esc(t('{model} · {effort}: {count} {count:task|tasks}, {rate} with no correction, {minutes} min, {tokens} tokens', {
  model: x.model ?? t('default'), effort: x.effort ?? t('default'), count: x.count, rate: share(x.clean, x.count),
  minutes: x.meanMs ? Math.max(1, Math.round(x.meanMs / 60000)) : '—', tokens: x.meanTokens ? `${Math.round(x.meanTokens / 1000)}k` : '—',
}))}</div>`).join('');

/** Where an agent comes from, in words. */
function agentOrigin(a) {
  if (a.kind === 'agent') return a.hired_at ? t('your own agent, hired on {date}', { date: dayLabel(a.hired_at) }) : t('your own agent');
  if (a.kind === 'member') return t("a member of this project's own crew");
  return t('the general crew (agents/{id}.md)', { id: a.id });
}

// An agent's memory, read when the owner opens it: "<key>|<project>": { text, updated }.
const memoryTexts = {};

/** An agent's memory in a project, folded: its size and date, and the text once opened. */
function memoryHtml(a, project) {
  const info = a.memory?.[project] ?? null;
  const id = `${a.key}|${project}`;
  const known = memoryTexts[id];
  const label = info ? t('Memory in this project: {lines} {lines:pitfall line|pitfall lines}, {fronts} {fronts:front|fronts} of work, updated {when}', { lines: info.lines, fronts: info.fronts ?? 0, when: relative(info.updated) }) : t('Memory in this project: none yet');
  const empty = state.agents?.memoryOn === false
    ? t('The memory is off in this installation ("agent_memory": false).')
    : t("It starts at the end of its next task here: its pitfalls and fronts of work in this project, which never go to another one. Your decisions and the project's notes are shared by the whole crew.");
  return `<details class="agent-memory" data-keep-open="memory:${esc(id)}" data-memory="${esc(a.key)}" data-memory-project="${esc(project)}">
      <summary>${esc(label)}</summary>
      ${info ? `<pre class="agent-memory-text">${esc(known && known.updated === info.updated ? known.text : t('Reading…'))}</pre>` : `<p class="hint">${esc(empty)}</p>`}
    </details>`;
}

/** An agent's card, folded under its row: facts, record, latest tasks, memory and the actions. */
function agentCard(a, m, project) {
  const inactive = a.status === 'inactive';
  const here = a.projects.length > 1 ? a.record.byProject?.[project] ?? { count: 0 } : null;
  const facts = [
    [t('Specialty'), esc(a.specialty ? t(a.specialty) : '—')],
    [t('Based on'), `${esc(agentName(a.base))} <span class="hint">· ${esc(agentOrigin(a))}</span>`],
    [t('Works on'), `${toolBadge(a)} <span class="model" title="${esc(a.model ?? '')}">${esc(modelLabel(a))}</span> ${m && !inactive ? effortPick(m, { project }) : effortBadge(a.effort)}`],
    [t('Track record'), esc(recordLong(a.record.all))],
    ...(here ? [[t('In this project'), esc(recordShort(here))]] : []),
    ...(a.record.byLevels?.length ? [[t('By model and effort'), levelsHtml(a.record.byLevels)]] : []),
    ...(a.record.defects ? [[t('Defects found'), esc(t('{count} {count:defect|defects} of Chiefmate reported', { count: a.record.defects }))]] : []),
    [t('Last activity'), esc(a.record.all.last ? relative(a.record.all.last) : '—')],
  ];
  const latest = a.record.latest ?? [];
  const mark = x => stateHtml(x.status === 'failed' ? runState('failed') : x.corrected ? [t('Corrected'), 'warn'] : x.clean ? [t('No correction'), 'ok'] : runState(x.status));
  // Work now with it in this project (or Talk with it on its task, or back to its session): an active agent the owner
  // can call there (state.charge.<project>.work.agents); the button is off with no clone of the owner's, as on the project's page.
  const info = state.projects.find(p => p.id === project);
  const work = inactive || !online ? '' : cardActionHtml(callableAgent(callableOf(state, project), a.key), project, { t, esc, noClone: info?.clone === false ? noCloneAttr(info) : '' });
  const actions = [
    work,
    online && m?.runs?.[0] ? `<button type="button" class="button secondary small" data-agent-run="${esc(m.runs[0])}">${esc(t('Watch live'))}</button>` : '',
    inactive ? '' : `<button type="button" class="button secondary small" data-assign="${esc(a.id)}" data-assign-project="${esc(project)}">${esc(t('Give a task'))}</button>`,
    `<button type="button" class="button secondary small" data-agent-adjust="${esc(a.key)}">${esc(t('Adjust'))}</button>`,
    // what was changed in what it is told, wherever it was (ui/instructions.js)
    `<a class="button secondary small" href="${esc(instructionsHash({ agent: a.id }))}">${esc(t('Changes to the instructions'))}</a>`,
    `<button type="button" class="button secondary small" data-agent-status="${esc(a.key)}" data-to="${inactive ? 'active' : 'inactive'}">${esc(inactive ? t('Reactivate') : t('Deactivate'))}</button>`,
  ];
  return `<div class="agent-card">
      <dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>
      ${latest.length ? `<details class="agent-latest" data-keep-open="latest:${esc(a.key)}|${esc(project)}"><summary>${esc(t('Latest tasks ({count})', { count: latest.length }))}</summary><ul>${latest.map(x => `<li>${mark(x)} <a href="#log/${encodeURIComponent(x.run)}">${esc(x.task)}</a> <span class="hint">· ${esc([projectName(x.project), x.at ? relative(x.at) : '', x.note].filter(Boolean).join(' · '))}</span></li>`).join('')}</ul></details>` : ''}
      ${assistant() ? '' : memoryHtml(a, project)}
      <div class="actions left wrap">${actions.join('')}</div>
    </div>`;
}

/** An agent's row in a project's org chart (summary first: name, specialty, record, state), its card folded. */
function agentRow(a, m, project, bubbles) {
  const inactive = a.status === 'inactive';
  const who = m ?? { ...a, status: 'idle' };
  const status = inactive ? [t('Deactivated'), 'neutral'] : m ? agentStatus(m) : [t('Standing by'), 'ok'];
  return `<details class="agent-row${inactive ? ' inactive' : ''}" data-keep-open="agent:${esc(project)}:${esc(a.key)}">
      <summary class="team-member">${face(who, inactive ? 'still' : faceState(who), 44)}<div><div class="name">${esc(t(a.name))}</div><div class="hint">${esc([a.specialty ? t(a.specialty) : '', recordShort(a.record.all)].filter(Boolean).join(' · '))}</div>${bubbles && m ? speechBubble(speechFor(m.id, project)) : ''}</div><div class="team-side">${stateHtml(status)}</div></summary>
      ${agentCard(a, m, project)}
    </details>${assistant() && inactive ? memoryHtml(a, project) : ''}`;
}

/**
 * Who answers to whom in a project: its crew to its team lead, when it has one, the lead to the manager, the manager
 * to you; with who reviews and who hears the crew first.
 */
function teamChain(team) {
  const manager = t(member('manager').name ?? 'Manager');
  const links = [t('Crew'), ...(team.lead ? [t(team.lead.name)] : []), manager, t('You')];
  const how = !team.lead ? t('No team lead: the crew writes to the manager, who reviews its work.')
    : team.lead.delegated ? t('The team lead hears the crew first and does the final review of level 1 runs; the manager reviews the rest and decides the merges with you.')
      : t('The team lead hears the crew first and reviews its work first; the manager does the final review.');
  return `<div class="team-chain"><span class="label">${esc(t('Who answers to whom'))}</span><span class="chain">${links.map(x => `<span>${esc(x)}</span>`).join('<span class="arrow" aria-hidden="true">→</span>')}</span><div class="hint">${esc(how)}</div></div>`;
}

/** What the crew wrote to its team lead (the open ones first), and what the lead did with it. */
function leadInbox(team) {
  const lead = team.lead;
  if (!lead) return '';
  const state = x => ({
    open: [t('Waiting for the lead'), 'warn'], answered: [t('Answered by the lead'), 'ok'], forwarded: [t('Passed on to the manager'), 'info'], taken: [t('Taken by the manager'), 'neutral'],
  })[x.status] ?? [x.status, 'neutral'];
  const items = (lead.inbox ?? []).map(x => `<li>
      <div>${faceChip(x.agent, team.project)}${stateHtml(state(x))} <span class="hint">${esc([x.kind === 'defect' ? t('defect') : t('message'), agentName(x.agent, team.project), shortDate(x.at)].filter(Boolean).join(' · '))}</span></div>
      <div class="inbox-text">${esc(x.text)}</div>
      ${x.answer ? `<div class="hint">${esc(t('Answer: {text}', { text: x.answer }))}</div>` : ''}${x.forward ? `<div class="hint">${esc(t('To the manager: {text}', { text: x.forward }))}</div>` : ''}
    </li>`);
  return `<div class="lead-inbox"><div class="label">${esc(t('Messages from the crew to {lead} ({count} open)', { lead: t(lead.name), count: lead.open ?? 0 }))}</div>${items.length
    ? `<ul>${items.join('')}</ul>`
    : `<div class="hint">${esc(t('Nothing yet: what the crew writes to the manager comes here first, and the lead answers it at its next step.'))}</div>`}</div>`;
}

/**
 * A project's org chart: who answers to whom first (teamChain), then the manager, the team lead, then the agents, each row with its card folded (with bubbles: their speech bubbles too). The
 * deactivated agents of the project come last.
 */
function teamBody(team, bubbles = false) {
  const list = state.agents?.list ?? [];
  const rows = team.members.map(m => ({ m, a: list.find(a => a.key === (m.key ?? m.id)) ?? null }));
  const off = list.filter(a => a.status === 'inactive' && a.projects.includes(team.project) && !rows.some(r => r.a?.key === a.key));
  const row = r => (r.a ? agentRow(r.a, r.m, team.project, bubbles) : plainRow(r.m, team.project, bubbles));
  if (assistant()) {
    const memory = rows.filter(r => r.a).map(({ a }) => `<div class="project-memory"><strong>${esc(t(a.name))}</strong>${memoryHtml(a, team.project)}</div>`).join('');
    return `<div class="function-list">${memory}
      <a href="${esc(projectHash(team.project, 'context'))}">${esc(t('Project context'))}</a>
      <details data-keep-open="functions:${esc(team.project)}"><summary>${esc(t('Execution settings'))}</summary>
        ${team.lead ? teamLead(team.lead, team.project, bubbles) : ''}
        ${rows.map(row).join('')}${off.map(a => agentRow(a, null, team.project, bubbles)).join('')}
      </details>
    </div>`;
  }
  const chief = member('manager');
  return `<div class="org">
      ${teamChain(team)}
      <div class="org-top">${face(chief, faceState(chief), 36)}<span>${esc(t(chief.name ?? 'Chiefmate'))}</span><span class="hint">${esc(team.lead?.delegated ? t('Manager: reviews the runs its team lead does not review, and talks to you') : t('Manager: reviews every run and talks to you'))}</span></div>
      <div class="org-level org-leads">
        ${team.lead ? teamLead(team.lead, team.project, bubbles) : ''}
      </div>
      <div class="org-level org-members">
        ${rows.map(row).join('')}${off.map(a => agentRow(a, null, team.project, bubbles)).join('')}
        ${rows.length || off.length ? '' : `<div class="hint">${esc(t('No members.'))}</div>`}
      </div>
    </div>`;
}

/** The summary first: how many agents, and Hire. */
function drawTeamSummary() {
  const v = state.agents;
  if (!v) return draw('#team-summary', '', '');
  const active = v.list.filter(a => a.status === 'active');
  const off = v.list.length - active.length;
  const counts = [
    t('{count} active {count:agent|agents} in {projects} {projects:project|projects}', { count: active.length, projects: new Set(active.flatMap(a => a.projects)).size }),
    off ? t('{count} deactivated', { count: off }) : '',
  ].filter(Boolean).join(' · ');
  const html = `<div class="panel team-summary">
      <div class="team-counts">${esc(assistant() ? t('Open a project to check its memory or adjust how tasks run.') : counts)}</div>
      <div class="actions left"><button type="button" class="button small" data-agent-hire>${esc(t('Hire an agent'))}</button></div>
    </div>`;
  draw('#team-summary', html, html);
}

// The agent the dialog adjusts (null: hiring one) and its own settings as they were read.
let agentDialog = null;

/** Adjust an agent (its own settings, read from Chiefmate) or hire one (key null). */
async function openAgentDialog(key = null) {
  const current = key ? await api(`/api/agents/settings?key=${encodeURIComponent(key)}`) : null;
  agentDialog = { key, current };
  const s = current?.settings ?? {};
  const kind = current?.kind ?? 'agent';
  const option = (value, label, chosen) => `<option value="${esc(value)}"${chosen ? ' selected' : ''}>${esc(label)}</option>`;
  const text = (name, label, value, extra = '') => `<label><span>${esc(label)}</span><input name="${name}" type="text" value="${esc(value ?? '')}" autocomplete="off" ${extra}></label>`;
  const fields = [];
  if (!key) fields.push(text('id', t('Id: lowercase letters, digits, - or _'), '', 'required pattern="[a-z][a-z0-9_\\-]{1,31}" maxlength="32"'));
  if (!assistant()) fields.push(text('name', t('Name'), s.name, 'maxlength="40"'));
  fields.push(text('specialty', t('Specialty, in one line'), s.specialty, 'maxlength="160"'));
  if (kind !== 'role') {
    const base = s.base ?? current?.base ?? 'generalist';
    fields.push(`<label><span>${esc(t('Based on'))}</span><select name="base">${state.crew.filter(a => a.id !== 'manager').map(a => option(a.id, t(a.name), base === a.id)).join('')}</select></label>`);
  }
  fields.push(`<label><span>${esc(t('Tool'))}</span><select name="tool">${option('', t("Its base's (Claude Code by default)"), !s.tool)}${Object.entries(TOOL_LABELS).map(([x, name]) => option(x, name, s.tool === x)).join('')}</select></label>`);
  fields.push(text('model', t("Model (empty: its base's)"), s.model, 'maxlength="60"'));
  fields.push(`<label><span>${esc(t('Effort'))}</span><select name="effort">${option('', t('default'), !s.effort)}${EFFORTS.map(e => option(e, e, s.effort === e)).join('')}</select></label>`);
  fields.push(`<label><span>${esc(t("Minutes per step (empty: its base's)"))}</span><input name="max_minutes" type="number" min="5" max="1440" step="1" value="${esc(s.max_minutes ?? '')}"></label>`);
  if (kind === 'agent') {
    fields.push(`<fieldset class="agent-projects"><legend>${esc(t('Projects it works in'))}</legend>${state.projects.map(p => `<label class="option"><input type="checkbox" name="projects" value="${esc(p.id)}"${(s.projects ?? []).includes(p.id) ? ' checked' : ''}> ${esc(p.name)}</label>`).join('')}</fieldset>`);
  }
  fields.push(`<label class="wide"><span>${esc(kind === 'agent' ? t('Its own instructions') : t('Instructions for this installation'))}</span><textarea name="instructions" rows="5" maxlength="4000">${esc(s.instructions ?? '')}</textarea></label>`);
  $('#agent-dialog-title').textContent = key ? t('Adjust {name}', { name: t(current.name) }) : t('Hire an agent');
  $('#agent-dialog-text').textContent = assistant() ? t('These settings apply to new tasks. The project keeps its memory.') : !key
    ? t('A new agent, based on one of the base agents, with its own name, specialty, memory and record.')
    : kind === 'role' ? t('An agent of the general crew: what you change applies to it in every project without a crew of its own.')
      : kind === 'member' ? t("A member of this project's own crew: what you change applies to it in this project.")
        : t('Your own agent: what you change applies from its next step.');
  $('#agent-fields').innerHTML = fields.join('');
  $('#agent-dialog').returnValue = '';
  $('#agent-dialog').showModal();
  $('#agent-fields').querySelector('input')?.focus();
}

/**
 * Saves what changed in the dialog: only the fields the owner changed ("" clears one, back to its base's). true once
 * saved (or nothing changed); false with the reason in a toast, the dialog still open to correct it.
 */
async function saveAgentDialog() {
  const form = $('#agent-dialog form');
  const data = new FormData(form);
  const { key, current } = agentDialog ?? {};
  const s = current?.settings ?? {};
  const fields = {};
  for (const f of ['name', 'specialty', 'base', 'tool', 'model', 'effort', 'max_minutes', 'instructions']) {
    if (!form.elements[f]) continue;
    const value = String(data.get(f) ?? '').trim();
    const before = f === 'base' ? s.base ?? current?.base ?? '' : String(s[f] ?? '');
    if (key ? value !== before : value) fields[f] = value;
  }
  if (form.querySelector('[name="projects"]')) {
    const chosen = data.getAll('projects').map(String);
    if (!key || chosen.join(',') !== (s.projects ?? []).join(',')) fields.projects = chosen;
  }
  try {
    if (!key) {
      const id = String(data.get('id') ?? '').trim();
      await api('/api/agents', { action: 'add', key: id, fields });
      toast(t('{name} was hired: it takes work from now on.', { name: fields.name || id }));
    } else if (Object.keys(fields).length) {
      await api('/api/agents', { action: 'set', key, fields });
      toast(t('{name} was adjusted: it counts from its next step.', { name: t(current.name) }));
    }
    await refresh();
    return true;
  } catch (error) {
    toast(error.message);
    return false;
  }
}

// Save closes the dialog only once Chiefmate took the change; Cancel closes it at once.
$('#agent-dialog form').addEventListener('submit', async event => {
  if (event.submitter?.value !== 'save') return;
  event.preventDefault();
  $('#agent-save').disabled = true;
  try {
    if (await saveAgentDialog()) $('#agent-dialog').close('save');
  } finally {
    $('#agent-save').disabled = false;
  }
});

// Enter in a field of the dialog saves it (its first button is Cancel), once the fields are valid.
document.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || !event.target.matches?.('#agent-fields input')) return;
  event.preventDefault();
  $('#agent-dialog form').requestSubmit($('#agent-save'));
});

// An agent's memory is read only when the owner opens it (the details' toggle does not bubble: caught on the way down).
document.addEventListener('toggle', async event => {
  const box = event.target;
  if (!box.matches?.('details.agent-memory') || !box.open) return;
  const pre = box.querySelector('.agent-memory-text');
  const id = `${box.dataset.memory}|${box.dataset.memoryProject}`;
  if (!pre || (memoryTexts[id] && pre.textContent === memoryTexts[id].text)) return;
  try {
    const m = await api(`/api/agents/memory?key=${encodeURIComponent(box.dataset.memory)}&project=${encodeURIComponent(box.dataset.memoryProject)}`);
    const drawers = [[t('Its pitfalls in this project'), m.text], [t('Its fronts of work in this project'), m.now], [t('Its craft, in every project'), m.craft]];
    memoryTexts[id] = { text: drawers.map(([title, text]) => `${title}\n${text || t('(empty)')}`).join('\n\n'), updated: m.info?.updated ?? null };
    pre.textContent = memoryTexts[id].text;
  } catch (error) {
    pre.textContent = error.message;
  }
}, true);

// The agents' actions: hire, adjust, deactivate or reactivate.
document.addEventListener('click', async event => {
  const b = event.target.closest('[data-agent-hire],[data-agent-adjust],[data-agent-status]');
  if (!b || b.disabled) return;
  try {
    if (b.dataset.agentHire !== undefined) return await openAgentDialog();
    if (b.dataset.agentAdjust) return await openAgentDialog(b.dataset.agentAdjust);
    const key = b.dataset.agentStatus;
    const name = t(agentByKey(key)?.name ?? state.crew.find(a => a.id === key)?.name ?? key);
    const off = b.dataset.to === 'inactive';
    if (off && !(await confirmDialog(t('Deactivate {name}?', { name }), t('{name} takes no new work: tasks, missions, requests and the board stop offering it. What is already in the queue still runs. Its memory and record stay, and you can bring it back with Reactivate.', { name }), t('Deactivate')))) return;
    await api('/api/agents', { action: off ? 'deactivate' : 'activate', key });
    toast(off ? t('{name} takes no new work now.', { name }) : t('{name} is back to work.', { name }));
    await refresh();
  } catch (error) {
    toast(error.message);
  }
});

function drawTeams() {
  // the owner's sections (ui/sections.js): their crews together, under the section's name; an archived project's crew
  // in the folded section at the end
  const [teams, aside] = splitAside(state.teams ?? []);
  const teamHtml = team => `
    <div class="team" data-team="${esc(team.project)}"${archived(team.project) ? ' data-standing' : ''}>
      ${crewLine({ project: team.project, name: team.name, agents: team.members.length + (team.lead ? 1 : 0), pulse: online ? state.pulse?.projects.find(p => p.id === team.project) : null, nameOf: a => agentName(a, team.project) }, { t, esc })}
      <div class="team-top"><h3>${projectLink(team.project, team.name)}</h3>${projectBadge(team.project)}<a class="team-open" href="${esc(projectHash(team.project))}">${esc(t("Open the project's page"))}</a><span class="hint">${esc(team.own ? t('Own crew') : t('General crew'))}</span></div>
      ${teamBody(team)}${leadInbox(team)}
    </div>`;
  const html = `<div class="teams">${groupBySection(teams, team => projectSection(team.project)).map(({ section, items }) => (section ? areaHead(section, items.length, { t, esc }) : '') + items.map(teamHtml).join('')).join('')}</div>${asideFold('teams', aside.length, `<div class="teams">${aside.map(teamHtml).join('')}</div>`)}`;
  if (!pickingEffort('#teams') && draw('#teams', html, html)) applyFolds();
}

/**
 * "#crew/<id>" (a project's Crew now, or its old Crew tab's address): the Crew section with that project's crew
 * unfolded and brought into view, once per visit.
 */
let crewShown = null;
function showCrewOf(id) {
  if (!id || crewShown === location.hash) return;
  crewShown = location.hash;
  if (isFolded(folds, `crew:${id}`)) setFold(`crew:${id}`, false);
  requestAnimationFrame(() => [...document.querySelectorAll('#teams [data-team]')].find(x => x.dataset.team === id)?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' }));
}

/** This browser's notification of the calls (ui/calls.js): "on", "off", "ask", "blocked", "windows" or "none". */
const callsNotify = () => notifyState({ Notification: window.Notification, here: onThisComputer(), storage: localStorage });

/**
 * The Calls panel (Crew): how long a step waits for you (the settings' needs_you.max_wait_minutes), that away mode
 * doesn't wait, and this browser's notification and sound (kept in the browser).
 */
function drawCallsSettings() {
  const c = state.calls;
  if (!c) return draw('#calls-settings', '', '');
  const notify = callsNotify();
  const sound = soundOn(localStorage);
  const choices = [...new Set([...c.choices, c.maxWaitMinutes])].sort((a, b) => a - b);
  const wait = `<select data-call-wait aria-label="${esc(t('Longest wait with you here'))}">${choices.map(m => `<option value="${m}"${m === c.maxWaitMinutes ? ' selected' : ''}>${esc(t('{count} min', { count: m }))}</option>`).join('')}</select>`;
  const notifyText = {
    on: t('On in this browser, while the app is open.'), off: t('Off in this browser.'), ask: t('Not allowed yet in this browser.'),
    blocked: t("Blocked in this browser's settings: allow notifications for this site there."), windows: t('On this computer, Windows already notifies each call.'),
    none: t('This browser has no notifications.'),
  }[notify];
  const notifyButton = { ask: ['allow', t('Allow notifications')], on: ['off', t('Turn off')], off: ['on', t('Turn on')] }[notify];
  const html = `<div class="panel calls-panel">
      <div class="label">${esc(t('Calls from the crew'))}</div>
      ${hintHelp(t('When a step needs you, a bar at the top of every page calls you.'), t("It shows the agent and its role, the project and what it needs, with Open, I did it, Answer here and Not now. Out of sight, the window's title blinks and the browser notifies you; the sound is optional."), { key: 'calls' })}
      <dl class="facts">
        <dt>${esc(t('Longest wait with you here'))}</dt><dd>${wait} <span class="hint">${esc(t('then the step goes on with what it can, and the call stays open.'))}</span></dd>
        <dt>${esc(t('In away mode'))}</dt><dd>${esc(t('No wait: the call stays open and the step goes on with what it can.'))}</dd>
        <dt>${esc(t("This browser's notification"))}</dt><dd>${esc(notifyText)}${notifyButton ? ` <button type="button" class="button secondary small" data-calls-notify="${notifyButton[0]}">${esc(notifyButton[1])}</button>` : ''}</dd>
        <dt>${esc(t("This browser's sound"))}</dt><dd>${esc(sound ? t('On: a short chime for each new call.') : t('Off: no sound.'))} <button type="button" class="button secondary small" data-calls-sound="${sound ? 'off' : 'on'}" aria-pressed="${sound}">${esc(sound ? t('Turn off') : t('Turn on'))}</button> <button type="button" class="button secondary small" data-calls-sound="test">${esc(t('Test'))}</button></dd>
      </dl>
    </div>`;
  draw('#calls-settings', JSON.stringify([c, notify, sound, language()]), html);
}

document.addEventListener('change', async event => {
  const select = event.target.closest('select[data-call-wait]');
  if (!select) return;
  try {
    const calls = await api('/api/needs-you/settings', { max_wait_minutes: Number(select.value) });
    toast(t('A step now waits for you at most {count} min.', { count: calls.maxWaitMinutes }));
    refresh();
  } catch (error) {
    toast(error.message);
  }
});

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-calls-notify],[data-calls-sound]');
  if (!button) return;
  const { callsNotify: notify, callsSound: sound } = button.dataset;
  if (notify === 'allow') {
    // A promise in today's browsers; nothing in older ones, which then keep the permission as it was.
    const answer = await Promise.resolve(window.Notification?.requestPermission?.()).catch(() => 'default') ?? window.Notification?.permission;
    if (answer === 'granted') {
      keepChoice(localStorage, NOTIFY_KEY, true);
      swReady();
      toast(t('Notifications allowed: a new call shows here while the app is out of sight.'));
    } else toast(t('The browser did not allow notifications.'));
  } else if (notify) keepChoice(localStorage, NOTIFY_KEY, notify === 'on');
  else if (sound === 'test') {
    audio ??= 'AudioContext' in window ? new AudioContext() : null;
    await audio?.resume?.().catch(() => {});
    if (!chime(audio)) toast(t('This browser played no sound.'));
  } else if (sound) {
    keepChoice(localStorage, SOUND_KEY, sound === 'on');
    if (sound === 'on') wakeAudio();
  }
  drawCallsSettings();
});

// ---------- Log ----------

function allRuns() {
  const list = [...going(), ...state.queue, ...state.history];
  const seen = new Set();
  return list.filter(r => !seen.has(r.id) && seen.add(r.id)).sort((x, y) => (y.created ?? '').localeCompare(x.created ?? ''));
}

const unreadRun = r => sidebar.news(r.project).some(e => e.type === 'run' && e.id === r.id);
let historyFilter = 'all';
const historySearch = $('#history-search');
const historyProject = $('#history-project');
historySearch.addEventListener('input', () => drawLog());
historyProject.addEventListener('change', () => drawLog());
$('#history-filters').addEventListener('click', e => {
  const key = e.target.closest('[data-history-filter]')?.dataset.historyFilter;
  if (!key) return;
  historyFilter = key;
  drawLog();
  $('#history-filters .active')?.focus({ preventScroll: true });
});
$('#history-clear').addEventListener('click', () => {
  historySearch.value = historyProject.value = '';
  historyFilter = 'all';
  drawLog();
});

document.addEventListener('click', event => {
  const link = event.target.closest('a[data-log-project]');
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  historyFilter = 'all';
  historySearch.value = '';
  const id = link.dataset.logProject;
  if (![...historyProject.options].some(o => o.value === id)) historyProject.add(new Option(projectName(id), id));
  historyProject.value = id;
  drawLog();
  logTop = 0;
  $('#view-log').scrollTop = 0;
});

function drawLog() {
  if (!state) return;
  const runs = allRuns();
  const projects = [...new Set(runs.map(r => r.project).filter(Boolean))].sort((a, b) => projectName(a).localeCompare(projectName(b), locale()));
  const chosen = historyProject.value;
  if (chosen && !projects.includes(chosen)) projects.push(chosen);
  const options = [['', t('All projects')], ...projects.map(id => [id, projectName(id)])];
  const menu = planOptions(options, chosen);
  if (!historyProject.matches(':focus')) draw('#history-project', menu, menu);
  const match = searchWords(historySearch.value);
  const items = new Map(planItemsNow().filter(i => i.run).map(i => [i.run, i]));
  const rows = [];
  for (const r of runs) {
    if (chosen && r.project !== chosen) continue;
    const i = items.get(r.id);
    if (!match([r.id, r.title, r.summary, resultLine(r), r.project, projectName(r.project), i && itemRef(i), i?.matter])) continue;
    const f = factsForRun(r);
    rows.push({ r, i, ...f, fresh: unreadRun(r), unreviewed: r.status === 'done' && !f.reviewed });
  }
  const filters = [['all', t('All')], ['attention', t('Needs attention')], ['fresh', t('Unread results')], ['delivered', t('Deliveries')], ['unreviewed', t('No review recorded')]];
  const chips = filters.map(([key, label]) => {
    const n = key === 'all' ? rows.length : rows.filter(x => x[key]).length;
    return `<button type="button" class="tab${key === historyFilter ? ' active' : ''}" aria-pressed="${key === historyFilter}" data-history-filter="${key}">${esc(label)} <b class="num">${n}</b></button>`;
  }).join('');
  draw('#history-filters', chips, chips);
  $('#history-clear').hidden = !chosen && !historySearch.value && historyFilter === 'all';
  const body = rows.filter(x => historyFilter === 'all' || x[historyFilter]).map(({ r, i, fresh, reviewed }) => {
    const review = r.status === 'done' ? (reviewed ? t('Review completed') : t('No review recorded')) : '';
    const metadata = [kindLabel(r.kind), ...runToolsLabel(r), originLabel(r.origin)].filter(Boolean).join(' · ');
    const project = r.project ? `${projectTile(r.project, 'sm')} ${esc(projectName(r.project))}` : esc(t('No project'));
    const selected = pageRun() === r.id;
    const line = resultLine(r) || r.summary;
    return `<tr class="history-entry${selected ? ' selected' : ''}"${projectStyle(r.project)}><td>
      <button class="history-open" type="button" data-select="${esc(r.id)}" title="${esc(metadata)}"${selected ? ' aria-current="page"' : ''}>
        <span class="history-meta">${project}${i ? `<span class="tid">${esc(itemRef(i))}</span>` : ''}${fresh ? `<strong>${esc(t('New'))}</strong>` : ''}<time>${esc(shortDate(r.ended || r.started || r.created))}</time></span>
        <span class="history-title">${esc(titleIn(r.title, r.project))}</span>
        ${line && line !== r.title ? `<span class="history-line">${esc(line)}</span>` : ''}
        <span class="history-verdict">${stateHtml(historyLabel(r))}${review ? `<span>${esc(review)}</span>` : ''}${r.started ? `<span class="num">${esc(elapsed(r.started, r.ended ?? Date.now()))}</span>` : ''}</span>
      </button></td></tr>`;
  }).join('');
  const html = body ? `<table class="table history-table"><tbody>${body}</tbody></table>`
    : `<div class="empty">${esc(runs.length ? t('No item matches these filters.') : t('No runs yet.'))}</div>`;
  draw('#log-list', html, html);
}

async function refreshDetail(force = false) {
  if (!selectedRun) {
    draw('#log-detail', 'none', `<div class="empty">${esc(t("Pick a run to see each step's report."))}</div>`);
    return;
  }
  const brief = allRuns().find(r => r.id === selectedRun);
  const stale = force || !detail || detail.id !== selectedRun || ['running', 'queued', 'waiting'].includes(brief?.status) || detail.status !== brief?.status;
  if (stale) {
    try {
      detail = await api(`/api/run/${encodeURIComponent(selectedRun)}`);
    } catch (error) {
      draw('#log-detail', 'error', `<div class="empty">${esc(error.message)}</div>`);
      return;
    }
  }
  const r = detail;
  if (r.id !== selectedRun) return;
  const steps = [...r.steps, ...(r.review ? [{ ...r.review, review: true }] : [])];
  const canResume = ['paused', 'waiting', 'failed', 'canceled'].includes(r.status);
  const canCancel = ['running', 'queued', 'waiting', 'paused'].includes(r.status);
  const reports = steps.map((s, i) => {
    const chosen = s.status === 'pending' && !s.review && !['manager', 'lead'].includes(s.agent) ? s.toolAsked ?? r.tool : null;
    const facts = [s.tool && s.tool !== 'claude' ? TOOL_LABELS[s.tool] ?? s.tool : chosen && chosen !== 'claude' ? t('to run on {tool}', { tool: TOOL_LABELS[chosen] ?? chosen }) : '', s.model ? shortModel(s.model) : '', s.status !== 'pending' && 'effort' in s ? effortName(s.effort) : '', s.durationMs ? t('{minutes} min', { minutes: Math.round(s.durationMs / 60000) }) : '', s.turns ? t('{count} agent {count:turn|turns}', { count: s.turns }) : '', s.subagents ? t('{count} {count:subagent|subagents}', { count: s.subagents }) : ''].filter(Boolean);
    let body = s.report || s.error;
    if (!body) body = s.status === 'pending' ? t('Not started yet.') : s.status === 'running' ? t('Working…') : t('No report.');
    return `
      <div class="report">
        <div class="report-top"><div class="report-who">${face(member(s.agent, r.project), stepFace(s), 26)}<strong>${i + 1}. ${esc(agentName(s.agent, r.project))}${stepRole(s) ? `, ${esc(stepRole(s))}` : ''}</strong></div>${stateHtml(runState(s.status))}</div>
        <div class="hint num">${facts.map(esc).join(' · ')}${s.status !== 'pending' ? ` · <button type="button" class="button secondary small" data-context="${esc(r.id)}" data-step="${i + 1}">${esc(t('Context received'))}</button>` : ''}</div>
        ${s.outcome
          ? `${outcomeHtml(s.outcome)}<details class="report-full"><summary>${esc(t('Full report'))}</summary><div class="body">${md(body)}</div></details>`
          : `<div class="body">${md(body)}</div>`}
      </div>`;
  });
  // What the crew asked of the owner during the run.
  const requests = (r.requests ?? []).length
    ? `<div class="report"><div class="report-top"><strong>${esc(t('Asked of you'))}</strong></div>${r.requests.map(q => {
      const status = q.status === 'closed' ? [t('No longer needed'), 'neutral']
        : q.status === 'open' ? [t('Waiting for your action'), 'warn'] : [t('Done'), 'ok'];
      // Parked while it waited, or marked done by the manager on the owner's words in the conversation.
      const parked = q.status === 'open' && r.parked?.request === q.id ? ` · ${esc(t('Parked: it resumes first once you answer'))}` : '';
      const done = q.resolved ? ` · ${esc(t('Settled by the manager: {what}', { what: q.resolved.what }))}`
        : q.ownerSaid ? ` · ${esc(t('Marked done by the manager on your words: "{words}"', { words: q.ownerSaid }))}`
        : q.answer || q.note ? ` · ${esc(t('Your answer: {answer}', { answer: [q.answer, q.note].filter(Boolean).join(' — ') }))}` : '';
      return `<div>${stateHtml(status)} ${esc(q.what)}${q.url ? ` · <a href="${esc(appPath(q.url) ?? q.url)}" target="_blank" rel="noopener">${esc(t('Open the address'))}</a>` : ''}${parked}${q.status === 'open' ? `${requestWhy(q)} ${requestButtons(r.id, q, ' small')}${requestReply(r.id, q, ' small')}` : done}</div>`;
    }).join('')}</div>`
    : '';
  // The effort changes made while the run went on (they count from the step after them).
  const efforts = (r.efforts ?? []).length
    ? `<div class="report"><div class="report-top"><strong>${esc(t('Effort changed during the run'))}</strong></div>${r.efforts.map(effortChangeHtml).join('')}</div>`
    : '';
  const checks = r.checks?.length
    ? `<div class="report"><div class="report-top"><strong>${esc(t('Checks'))}</strong></div>${r.checks.map(c => `<div>${stateHtml(c.ok ? [t('Passed'), 'ok'] : [t('Failed'), 'error'])} <code>${esc(c.command)}</code></div>`).join('')}</div>`
    : '';
  const branchDeleted = r.discarded?.by === 'outside' && r.discarded.how === 'local';
  // Its before and after files: a page or a PDF in its own tab, a README in the viewer.
  const compare = compareButtons(r.compare);
  // A run that delivered something: its brief first, then its buttons; the request and the final summary after them
  // (the final summary folded: the brief says it short).
  const inShort = r.brief?.lines?.length ? briefHtml({ brief: r.brief }, { t, esc }).replace('<div class="brief">', `<div class="brief run-brief"><div class="label">${esc(t('In short'))}</div>`) : '';
  const branchLine = r.delivered && !r.pullRequest && r.branch && !r.merged && !branchDeleted
    ? `<p class="hint run-branch">${esc(t('Branch {branch}, in your clone.', { branch: r.branch }))} ${esc(t('Chiefmate merges the branch into the branch checked out in your clone; nothing is sent to GitHub.'))}</p>` : '';
  const actions = `<div class="actions left wrap run-actions">
      ${r.pullRequest ? `<a class="button" href="${esc(r.pullRequest)}" target="_blank" rel="noopener">${esc(t('Open pull request'))}</a>` : ''}
      ${compare}
      ${r.status === 'done' && (r.pullRequest || r.delivered) && !r.merged && !branchDeleted ? `<button type="button" class="button secondary" data-merge="${esc(r.id)}">${esc(t('Merge'))}</button>` : ''}
      ${branchDeleted ? `<span class="hint">${esc(t('Local branch deleted'))}</span>` : ''}
      ${r.merged ? `<span class="hint">${stateHtml([t('Merged'), 'ok'])} <span class="num">${shortDate(r.merged.at)}</span> · ${esc(r.merged.by === 'manager' ? t('by the manager, with your authorization') : r.merged.by === 'outside' ? (r.merged.how === 'pr' ? t('on GitHub') : t('in your clone')) : t('by you'))}</span>` : ''}
      ${canResume ? `<button type="button" class="button secondary" data-resume="${esc(r.id)}">${esc(t('Resume'))}</button>` : ''}
      ${r.status === 'paused' ? `<button type="button" class="button secondary" data-resume="${esc(r.id)}" data-ignore>${esc(t('Resume past the limit'))}</button>` : ''}
      ${canCancel ? `<button type="button" class="button danger" data-cancel="${esc(r.id)}"${r.shelf && r.status !== 'running' ? ' data-shelved="1"' : ''}>${esc(t('Cancel'))}</button>` : ''}
    </div>`;
  const final = !r.outcome ? '' : inShort
    ? `<details class="report-full"><summary>${esc(t('Final summary'))}</summary>${outcomeHtml(r.outcome)}</details>`
    : `<div class="label">${esc(t('Final summary'))}</div>${outcomeHtml(r.outcome)}`;
  const html = `
    <h2>${esc(r.title)}</h2>
    ${workLinks(r.project, { run: r.id, task: runItem(r), page: 'report' })}
    ${inShort ? `${inShort}${actions}${branchLine}` : ''}
    ${r.summary && r.summary.trim() !== r.title?.trim() ? `<p class="run-summary">${esc(r.summary)}</p>` : ''}
    <div class="hint">${stateHtml(historyLabel({ ...r, needsYou: (r.requests ?? []).filter(x => x.status === 'open').length }))} · <span class="num">${shortDate(r.created)}</span> · ${esc(projectName(r.project))}${(brief?.tools ?? []).length ? ` · ${esc(runToolsLabel(brief).join(' · '))}` : ''} · ${esc(originLabel(r.origin))}${r.started ? ` · <span class="num">${esc(elapsed(r.started, r.ended ?? Date.now()))}</span>` : ''}${brief?.reviewedBy ? ` · ${esc(t('Reviewed by: {who}', { who: reviewerText(brief) }))}` : ''}</div>
    ${r.result ? `<p>${esc(r.result)}</p>` : ''}${r.note ? `<p class="hint">${esc(r.note)}</p>` : ''}
    ${final}
    ${r.instruction ? `<details class="report-full"><summary>${esc(t('Full instruction'))}</summary><p class="hint">${esc(r.instruction)}</p></details>` : ''}
    ${inShort ? '' : actions}
    ${runFilesHtml(r)}${keptFilesHtml(r)}${requests}${efforts}${reports.join('')}${checks}`;
  $('#log-detail').dataset.filesRun = r.id; // the paths in its reports are looked for in the run's files first
  draw('#log-detail', html, html);
}

// ---------- Usage ----------

/**
 * An account's window resets of claude.ai (src/windowreset.mjs), in its card while the reading is on: how many the last
 * reading saw and until when, the owner's switch of the automatic mode, "Use one now" and the last try.
 */
function windowResetHtml(a) {
  const w = a?.windowReset;
  if (!w || !state.plan?.reader?.enabled) return '';
  const r = w.resets ?? {};
  const s = w.settings ?? {};
  const seen = r.seen == null ? t('Window resets: none seen on claude.ai yet.')
    : r.models?.length ? t('Window resets ({models}): {count} left, read {when}.', { models: r.models.join(', '), count: r.count, when: shortDate(r.read_at) })
    : t('Window resets: {count} left, read {when}.', { count: r.count, when: shortDate(r.read_at) });
  const until = r.seen != null && r.expires ? ` ${t('Valid until {when}.', { when: shortDate(r.expires) })}` : '';
  const auto = s.auto
    ? t('Automatic: on. It uses one when work waits for the 5-hour window (or it passes {window}), with the week below {week} and more than {minutes} min before it renews.', { window: percent(s.atWindow), week: percent(s.belowWeek), minutes: s.minMinutes })
    : t('Automatic: off. When work waits for the 5-hour window, you get an urgent notice to use one.');
  const last = !w.last ? '' : w.last.used
    ? (w.last.left == null ? t('Last used {when}.', { when: shortDate(w.last.at) }) : t('Last used {when}: {count} left.', { when: shortDate(w.last.at), count: w.last.left }))
    : t('Last try {when}, not used: {reason}', { when: shortDate(w.last.at), reason: w.last.reason ?? '' });
  const held = w.held ? ` ${t('Not using one now: {why}.', { why: w.held })}` : '';
  return `<div class="hint">${esc(seen + until)}</div>
      <div class="hint">${esc(auto + held)}${last ? ` ${esc(last)}` : ''}</div>
      <div class="actions left">
        <button type="button" class="button secondary small" data-window-auto="${s.auto ? 'off' : 'on'}" data-account="${esc(a.id)}">${esc(s.auto ? t('Turn the automatic mode off') : t('Turn the automatic mode on'))}</button>
        ${r.count > 0 ? `<button type="button" class="button secondary small" data-window-reset-use="${esc(a.id)}"${w.using ? ' disabled' : ''}>${esc(w.using ? t('Using one…') : t('Use one now'))}</button>` : ''}
      </div>`;
}

/** Who is signed in to a folder, in a few words: "a***@example.com · Example Team · team". */
const whoText = id => (id ? [id.email, id.org, id.plan].filter(Boolean).join(' · ') : '');

/**
 * An account's state at a glance (who is signed in to its folder, src/identity.mjs, and its sign-in's end): its label
 * and color, a line on what it means ("yours": what only the owner can do), and its action, the assisted sign-in
 * (src/signin.mjs) in its own folder or, for one on the terminal's folder, in a folder of its own ("move").
 */
function accountState(a, list = []) {
  const login = a.login ?? {};
  const shared = login.folder === 'shared';
  const assist = login.assist;
  const w = login.warning;
  const sign = label => ({ label: shared ? t('Move to a folder of its own and sign in') : label, move: shared });
  if (assist?.status === 'waiting') {
    const expected = whoText(assist.expect);
    return {
      label: t('Waiting for your sign-in'), kind: 'accent', yours: true, action: null,
      note: expected ? t('Sign in with {expected} in the private window that opened on the computer, then click Authorize. Chiefmate checks it by itself.', { expected })
        : t('Sign in with the account of {account} in the private window that opened on the computer, then click Authorize. Chiefmate checks it by itself.', { account: a.name }),
    };
  }
  if (login.state === 'changed' || login.state === 'duplicate') {
    const other = list.find(x => x.id === login.hold?.other)?.name ?? login.hold?.other ?? '';
    return {
      label: login.state === 'duplicate' && other ? t('The same account as {other}', { other }) : t('Another account signed in'), kind: 'urgent', action: sign(t('Sign in with the right account')),
      note: t('Its folder shows another account than its own. Its crew waits; the manager checks it and asks for your sign-in if needed.'),
    };
  }
  if (login.state === 'signed_out' || login.signedOut) {
    return login.hold
      ? { label: t('Signed out'), kind: 'error', yours: true, action: sign(t('Sign in')), note: t('No one is signed in to its folder any more, and its crew waits. Only you can sign it in again.') }
      : { label: t('Not signed in yet'), kind: 'warn', yours: true, action: sign(t('Sign in')), note: t("No one signed in to this account yet: its projects don't run.") };
  }
  if (w?.step === 'expired') return { label: t('Sign-in expired'), kind: 'error', yours: true, action: sign(t('Renew the sign-in')), note: t('Its work stops until you sign in again. Only you can.') };
  if (w) {
    return {
      label: w.step === '1d' ? t('Sign-in about to end') : t('Sign-in ending soon'), kind: w.step === '1d' ? 'urgent' : 'warn', yours: true, action: sign(t('Renew the sign-in')),
      note: t('It ends {when} at the latest, maybe earlier. Renew it before then: only you can.', { when: shortDate(w.expires) }),
    };
  }
  // the last assisted sign-in, for a day after it ended: checked, or the wrong account (nothing was switched)
  const recent = assist && Date.now() - Date.parse(assist.ended ?? assist.since) < 24 * 3600_000 ? assist : null;
  const lastSignIn = recent?.status === 'wrong' ? t('The last sign-in brought {who}, the wrong account: nothing was switched.', { who: whoText(recent.seen) || '—' })
    : recent?.status === 'verified' ? t('Signed in and checked {when}.', { when: shortDate(recent.ended ?? recent.since) }) : '';
  const note = [shared ? t('Signing in to another account in your terminal would replace it here too, until it has a folder of its own.') : '', lastSignIn].filter(Boolean).join(' ');
  if (login.state === 'unknown') return { label: t('Not checked yet'), kind: 'neutral', note, action: shared ? sign('') : null };
  return { label: t('All good'), kind: 'ok', note, action: shared ? sign('') : null };
}

/** A switch of the manager (src/switch.mjs) in the owner's words: what moved, from when, and the reason. */
function accountSwitchText(s, list = []) {
  const name = id => (id ? list.find(a => a.id === id)?.name ?? id : '—');
  const facts = { from: name(s.from), to: name(s.to), project: s.project ? projectName(s.project) : '' };
  const moved = s.what === 'manager' ? t("The manager's conversation goes from {from} to {to}", facts)
    : s.what === 'sessions' ? (s.project ? t('New sessions of {project} go from {from} to {to}', facts) : t('New sessions go from {from} to {to}', facts))
      : t('The project {project} goes from {from} to {to}', facts);
  const when = { after_answer: ` (${t('once its answer ends')})`, next_step: ` (${t('from its next step')})` }[s.applies] ?? '';
  return `${moved}${when}. ${s.by === 'owner' ? t('Your reason: {why}', { why: s.why }) : t("The manager's reason: {why}", { why: s.why })}`;
}

/**
 * The Claude accounts (src/accounts.mjs), side by side, when the settings list more than one: each with its 5-hour
 * window and week in colored bars, when each renews, what the session will leave unused, its mode (its own buttons),
 * its runs going on, its projects, its free resets and its sign-in.
 */
function accountsPanel() {
  // an API account's month (src/credit.mjs): the plan's monthly API credit, in place of the windows and the session
  const creditCard = a => {
    const c = a.credit;
    const money = v => new Intl.NumberFormat(locale(), { style: 'currency', currency: 'USD' }).format(v ?? 0);
    if (c.problem) return `<div class="hint" data-tone="error">${esc(c.problem)}</div>`;
    return `${meter(t('API credit of the month'), c.share, percent(c.share), esc(t('{spent} of {credit}; renews {when}. Used up, its projects wait until then.', { spent: money(c.spent), credit: money(c.credit), when: shortDate(c.end) })))}
      ${c.refused ? `<div class="hint">${esc(t('Anthropic refused it for lack of credit; tried again {when}.', { when: shortDate(c.refused) }))}</div>` : ''}
      <div class="hint">${esc(t("Only its projects' steps use it: never the manager nor live sessions. Running now: {running}.", { running: a.running ?? 0 }))}</div>`;
  };
  const list = state.accounts ?? [];
  const names = new Map((state.projects ?? []).map(p => [p.id, p.name || p.id]));
  const now = Date.now() + skew;
  const card = a => {
    const u = a.usage ?? {};
    const read = readingFor(a, now);
    const f = read.five.used != null && !read.older ? a.forecast : null;
    const s = a.session ?? {};
    const mode = s.boost ? t('Spend all until {time}', { time: clockTime(s.boost.until) }) : s.configured?.mode === 'custom' ? t('Custom') : SESSION_MODES().find(m => m[0] === s.mode)?.[1] ?? s.mode;
    const spare = f ? t('About {left} of the window left unused at the renewal, at this pace.', { left: percent(f.left) }) : '';
    const login = a.login ?? {};
    const st = accountState(a, list);
    const resets = (state.plan?.resets ?? []).filter(g => g.available && g.account === a.id);
    const tabs = SESSION_MODES().map(([key, label, about]) =>
      `<button type="button" class="tab${key === s.configured?.mode ? ' active' : ''}" aria-pressed="${key === s.configured?.mode}" data-session-mode="${key}" data-account="${esc(a.id)}" title="${esc(about)}">${esc(label)}</button>`).join('');
    // its folder, who is signed in (and who should be, when another one is), until when, and whether its crew waits
    const facts = [
      [t('Folder'), login.folder === 'shared' ? t('Shared with your terminal: the manager moves it to a folder of its own') : t('Its own'), login.folder === 'shared' ? 'warn' : ''],
      [t('Signed in'), whoText(login.identity) || (login.state === 'unknown' ? t('Not read yet') : t('No one')), ''],
      ...(['changed', 'duplicate'].includes(login.state) && login.pinned ? [[t('Expected'), whoText(login.pinned), '']] : []),
      [t('Sign-in'), login.expires ? `${t('valid until {when}', { when: shortDate(login.expires) })} (${relative(login.expires)})` : '—', login.warning?.step === 'expired' ? 'error' : login.warning ? 'warn' : ''],
      ...(login.hold ? [[t('Crew'), login.hold.state === 'signing_in' ? t('waits for the sign-in to be checked') : login.hold.state === 'signed_out' ? t('waits for the sign-in') : t('waits for the manager'), 'error']] : []),
    ];
    const action = st.action && offered('account-assist')
      ? `<button type="button" class="button account-action" data-account-assist="${esc(a.id)}"${st.action.move ? ' data-move' : ''}>${esc(st.action.label)}</button>`
      : st.action ? `<div class="hint account-elsewhere">${esc(t('To sign in, open the app on the computer where Chiefmate runs.'))}</div>` : '';
    const switches = (state.accountSwitches ?? []).filter(s => s.from === a.id || s.to === a.id).slice(0, 5);
    return `<div class="account-card" id="${accountKey(a)}" tabindex="-1" data-state="${esc(st.kind)}">
      <div class="account-head"><strong>${esc(a.name)}</strong>${a.credit ? `<span class="tag">${esc(t('API'))}</span>` : ''}${a.default ? `<span class="tag">${esc(t('default'))}</span>` : ''}<span class="account-state">${stateHtml([st.kind === 'ok' ? t('Sign-in OK') : st.label, st.kind])}</span></div>
      ${a.credit ? '' : accountStamp(a, read)}
      ${st.note ? `<div class="account-note"${st.yours ? ' data-yours' : ''}>${esc(st.note)}</div>` : ''}
      <dl class="account-facts">${facts.map(([k, v, tone]) => `<dt>${esc(k)}</dt><dd${tone ? ` data-tone="${tone}"` : ''}>${esc(v)}</dd>`).join('')}</dl>
      ${action}
      ${a.credit ? creditCard(a) : `${usageMeter(t('5-hour window'), u.five_hour, now, spare)}
      ${usageMeter(t("Plan's week"), u.seven_day, now, a.week_pause ? t('Pause at {share}', { share: percent(a.week_pause) }) : '')}
      <div class="tabs autopilot-modes" role="group" aria-label="${esc(t('Session mode'))}">${tabs}</div>
      <div class="hint">${esc(t('{mode}: {count} {count:run|runs} at a time, pausing at {pause}. Running now: {running}.', { mode, count: s.parallel ?? '—', pause: percent(s.limit), running: a.running ?? 0 }))}</div>
      ${startLine(s)}`}
      <div class="hint">${esc(t('Projects: {list}', { list: (a.projects ?? []).map(id => names.get(id) ?? id).join(', ') || t('none') }))}</div>
      ${resets.length ? `<div class="hint">${esc(t('Free resets: {count}, the first until {when}', { count: resets.length, when: resets[0].expires ? shortDate(resets[0].expires) : '—' }))}</div>` : ''}
      ${a.credit ? '' : windowResetHtml(a)}
      ${switches.length ? `<details class="account-switches" data-keep-open="account-switches-${esc(a.id)}"><summary>${esc(t('Latest switches ({count})', { count: switches.length }))}</summary><ul>${switches.map(s => `<li><span class="hint">${esc(shortDate(s.at))}</span> ${esc(accountSwitchText(s, list))}</li>`).join('')}</ul></details>` : ''}
    </div>`;
  };
  return `<div class="panel accounts-panel">
      <div class="label">${esc(t('Your Claude accounts'))}</div>
      ${hintHelp(t('Each project works only on its own account.'), t('One account running out holds only its projects. The manager switches a project to another account when needed, with a reason, and tells you.'), { key: 'accounts' })}
      <div class="accounts">${list.map(card).join('')}</div>
    </div>`;
}

// Keep the site reader distinct from the measurements reported by the tool.
// A failed web read must not turn a dated site snapshot into a current share.
function accountStamp(a, read) {
  const status = usageStatus(read);
  const reader = a !== state.codex && state.plan?.reader?.enabled && ((state.plan.readers ?? []).find(r => r.account === a.id)
    ?? (state.accounts?.length === 1 ? state.plan.reader : null));
  const label = readingTime(read) || t('No reading');
  const signIn = reader?.signIn;
  const web = reader?.status;
  const source = a === state.codex ? 'Codex' : 'Claude Code';
  const stamp = `<div class="account-stamp" data-status="${read.status}">
    ${status ? `<strong>${esc(status)}</strong>` : ''}
    <span class="${read.older ? 'uncertain' : ''}">${esc(source)} · ${esc(label)}</span>
  </div>`;
  if (signIn) return stamp + `<div class="reader-issue">${esc(t('claude.ai: the reading needs you to sign in with this account.'))}
    <button type="button" class="button secondary small" data-reader="login" data-account="${esc(a.id)}">${esc(t('Open the sign-in window'))}</button></div>`;
  if (!web?.read_at && !web?.error && !web?.warning) return stamp;
  const history = web.read_at ? t('claude.ai read {when}: session {session}, week {week}.', { when: shortDate(web.read_at), session: percent(web.five_hour), week: percent(web.seven_day) }) : '';
  const problem = web.error ? t('The last attempt failed ({when}): {error}', { when: shortDate(web.attempted), error: web.error }) : web.warning;
  const title = web.error ? t('Website reading failed') : web.warning ? t('Website reading warning') : t('Website reading');
  return stamp + `<details class="reader-source" data-keep-open="source-${accountKey(a)}">
    <summary${problem ? ' class="uncertain"' : ''}>${esc(title)} · ${esc(shortDate(web.attempted ?? web.read_at))}</summary>
    ${problem ? `<p>${esc(problem)}</p>` : ''}${history ? `<p>${esc(history)}</p>` : ''}
  </details>`;
}

function usageMeter(label, w, now, extra = '') {
  const { used, past } = windowReading(w, now);
  const dated = Number.isFinite(Date.parse(w?.resets));
  const timing = past ? dated ? t('Renewed {when}, no new reading yet.', { when: shortDate(w.resets) }) : t('Renewed, no new reading yet')
    : dated ? t('Resets {when} ({relative}).', { when: shortDate(w.resets), relative: relative(w.resets) }) : '';
  const hint = [timing, extra].filter(Boolean).join(' ');
  if (used == null) return `<div class="meter no-reading"><div class="meter-top"><span>${esc(label)}</span><strong>${esc(t('No reading'))}</strong></div>
    ${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</div>`;
  return meter(label, used, percent(used), esc(hint));
}

/** A plan's window by its length: the 5-hour window, the week, or its days or hours. */
function windowLabel(minutes) {
  if (!minutes) return t('Usage limit');
  if (minutes === 300) return t('5-hour window');
  if (minutes === 10080) return t("Plan's week");
  if (minutes % 1440 === 0) return t('{count}-day window', { count: minutes / 1440 });
  return t('{count}-hour window', { count: Math.round(minutes / 60) });
}

/** A panel with the plan of Codex or Grok, as the tool last read it (src/tools.mjs): a window already reset shows no share. */
function toolPlanPanel(name, reading, hint, account = null) {
  const now = Date.now() + skew;
  const plan = reading?.plan ? ` · ${reading.plan.charAt(0).toUpperCase()}${reading.plan.slice(1)}` : '';
  const meters = (reading?.windows ?? []).map(w => usageMeter(windowLabel(w.minutes), w, now));
  const target = account ? ` id="${accountKey(account)}" tabindex="-1"` : '';
  return `<div class="panel"${target}>
      <div class="label">${esc(name + plan)}</div>
      ${account ? accountStamp(account, readingFor(account, now)) : ''}
      ${meters.join('')}
      ${account && reading?.updated ? '' : `<div class="hint">${esc(hint)}</div>`}
    </div>`;
}

function drawUsage() {
  const { limits: l, account: u, tools = {} } = state.usage;
  const now = Date.now() + skew;
  const primary = primaryAccount();
  const steps = (tools.steps ?? []).map(s => `<tr><td>${esc(s.name)}</td><td class="num" data-th="${esc(t('Today'))}">${s.today}</td><td class="num" data-th="${esc(t('Last 7 days'))}">${s.week}</td></tr>`);
  const many = (state.accounts ?? []).length > 1 || !!primary.credit || readingFor(primary, now).status === 'login';
  const html = `${many ? accountsPanel() : ''}<div class="usage-grid">
    ${many ? '' : `<div class="panel" id="${accountKey(primary)}" tabindex="-1">
      <div class="label">${esc(primary.name || t('Your Claude account'))}</div>
      ${accountStamp(primary, readingFor(primary, now))}
      ${usageMeter(t('5-hour window'), u.five_hour, now)}
      ${usageMeter(t("Plan's week"), u.seven_day, now)}
      ${windowResetHtml(state.accounts?.[0])}
    </div>`}
    ${toolPlanPanel(tools.codex?.plan ? 'Codex · ChatGPT' : 'Codex', tools.codex, tools.codex?.updated
      ? t("Read {when}, from what Codex last reported on this computer, in your sessions or the crew's steps.", { when: shortDate(tools.codex.updated) })
      : t('Not measured yet: Codex reports its plan once it runs on this computer.'), state.codex)}
    ${toolPlanPanel('Grok', tools.grok, tools.grok?.updated
      ? t('Read {when}, from what Grok last wrote in its log: it checks its plan when you open it in a terminal.', { when: shortDate(tools.grok.updated) })
      : t('Not measured yet: Grok writes its plan in its log once you open it in a terminal.'))}
    <div class="panel">
      <div class="label">${esc(t('Steps by tool'))}</div>
      <table class="table"><thead><tr><th>${esc(t('Tool'))}</th><th class="num">${esc(t('Today'))}</th><th class="num">${esc(t('Last 7 days'))}</th></tr></thead><tbody>${steps.join('')}</tbody></table>
      <div class="hint">${esc(t("The crew's steps, final reviews included, by the tool they ran on."))}</div>
    </div>
    <div class="panel">
      <div class="label">${esc(t('How Chiefmate looks after your plan'))}</div>
      ${helpHtml({ line: t('Before every step, Chiefmate checks the limits: {window} of the session and {week} of the week.', { window: percent(state.spending?.session?.limit ?? 0.85), week: l.pause_at_plan_week ? percent(l.pause_at_plan_week) : t('none') }), moreHtml: `<p>${esc(t("The session's limit follows its mode, below. A run paused by these limits returns to the queue after the reset or when you raise the limit enough for the current usage."))}</p><p>${esc(t('If the account runs out in the middle of a step, that step starts over after the reset. Each step also has a time limit, in case an agent gets stuck.'))}</p>`, key: 'limits' }, { esc })}
    </div>
  </div>`;
  draw('#usage', html, html);
  const form = $('#limits-form');
  if (!form.contains(document.activeElement) && !form.dataset.filled) {
    form.week.value = Math.round((l.pause_at_plan_week ?? 0.9) * 100);
    form.dataset.filled = '1';
  }
}

// ---------- Appearance: the color bases (ui/bases.js), the choice kept on this device ----------

function savedBase() {
  try {
    return localStorage.getItem(BASE_KEY);
  } catch {
    return null; // no storage: Graphite
  }
}
const baseNow = () => baseOf(savedBase());

function drawBases() {
  const html = basesHtml(baseNow(), { t, esc });
  draw('#bases', html, html);
  $('#zoom-now').textContent = percent(zoomNow());
}

// ---------- The text size, kept on this device (ui/bases-first.js puts it on the page first) ----------

const ZOOM_KEY = 'chiefmate.zoom';
const ZOOMS = [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4];
function zoomNow() {
  let saved = NaN;
  try {
    saved = Number(localStorage.getItem(ZOOM_KEY));
  } catch {}
  return ZOOMS.includes(saved) ? saved : 1;
}
$('#view-system').addEventListener('click', event => {
  const b = event.target.closest('[data-zoom]');
  if (!b) return;
  const step = Number(b.dataset.zoom);
  const at = ZOOMS.indexOf(zoomNow());
  const zoom = step ? ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, at + step))] : 1;
  try {
    localStorage.setItem(ZOOM_KEY, String(zoom));
  } catch {
    // no storage: it lasts until the page reloads
  }
  document.documentElement.style.setProperty('--z', String(zoom));
  $('#zoom-now').textContent = percent(zoom);
});

/**
 * System's accounts, missions and crew: each account's 5-hour window and week as meters, with when each renews; the
 * missions as rows (the suspended ones folded); each project's crew in one row, opening its team.
 */
function accountList() {
  const accounts = state.accounts?.length ? [...state.accounts] : [{ name: t('Claude'), usage: state.usage?.account }];
  if (state.codex && !accounts.some(a => a.id === state.codex.id)) accounts.push(state.codex);
  return accounts;
}

function drawSystem() {
  const now = Date.now() + skew;
  const meter = (w, what) => {
    const { used, past } = windowReading(w, now);
    const width = Math.max(0, Math.min(100, Math.round((used ?? 0) * 100)));
    const renews = past ? t('Renewed, no new reading yet') : w?.resets ? t('renews {when}', { when: whenShort(w.resets) }) : '';
    const value = what(used == null ? t('No reading') : percent(used));
    const bar = used == null ? '' : `<div class="bar${used >= 0.9 ? ' hi' : ''}"><i style="width:${width}%"></i></div>`;
    return `<div>${bar}<small>${esc([value, renews].filter(Boolean).join(' · '))}</small></div>`;
  };
  const accounts = accountList();
  const account = a => {
    const five = a.usage?.five_hour;
    const week = a.usage?.seven_day;
    const read = readingFor(a, now);
    const status = a.credit ? '' : usageStatus(read);
    const when = a.credit ? '' : readingTime(read) || t('No reading');
    const title = `<span class="lb" data-status="${read.status}">${esc(a.name)}${status ? `<small class="account-note">${esc(status)}</small>` : ''}${when ? `<small class="${read.older ? 'uncertain' : ''}">${esc(when)}</small>` : ''}</span>`;
    if (a.credit) return `${title}<div><div class="bar"><i style="width:${Math.min(100, Math.round((a.credit.share ?? 0) * 100))}%"></i></div><small>${esc(t('{share} of the API credit of the month', { share: percent(a.credit.share) }))}</small></div><div></div>`;
    const short = a === state.codex && !five ? '' : meter(five, share => t('{share} of the 5-hour window', { share }));
    return title + (short || '<div class="no-window"></div>') + meter(week, share => t('{share} of the week', { share }));
  };
  const accountsHtml = online ? `<section class="part"><div class="sh">${icon('clock')}<h2>${esc(t('Accounts'))}</h2><a class="more" href="#usage">${esc(t('Usage'))}</a></div><div class="panel pad"><div class="acct">${accounts.map(account).join('')}</div></div></section>` : '';
  draw('#system-accounts', accountsHtml, accountsHtml);
  // The missions: the active ones by their next run, the suspended ones folded.
  const off = suspendedMission;
  const list = (state.missions ?? []).filter(m => !archived(m.project));
  const { scheduled, manual, suspended } = agenda(list);
  const active = [...scheduled, ...manual];
  const row = m => `<a class="row" data-row href="#missions"${projectStyle(m.project)}><span class="lead">${icon(off(m) ? 'pause' : 'rep')}</span><span class="main"><span class="t">${esc(m.name)}</span><span class="d">${m.project ? `${projectTile(m.project, 'sm')} ${esc(projectName(m.project))}, ` : ''}${esc(m.schedule ?? '')}</span></span><span class="w">${esc(off(m) ? t('Suspended') : m.next ? whenShort(m.next) : '—')}</span></a>`;
  const missions = list.length ? `<section class="part"><div class="sh">${icon('rep')}<h2>${esc(t('Missions'))}</h2><span class="n">${esc(t('{active} active, {suspended} suspended', { active: active.length, suspended: suspended.length }))}</span><a class="more" href="#missions">${esc(t('All missions'))}</a></div>
    ${active.length ? `<div class="panel flush rows">${active.map(row).join('')}</div>` : ''}${suspended.length ? `<details class="fold"><summary>${icon('pause')}${esc(t('Suspended'))}, ${suspended.length}</summary><div class="panel flush rows">${suspended.map(row).join('')}</div></details>` : ''}</section>` : '';
  draw('#system-missions', missions, missions);
  // Each project's crew, in the settings' order: its lead and members by their short names.
  const teams = (state.teams ?? []).filter(x => !archived(x.project) && (x.lead || x.members?.length));
  const crewRow = x => `<a class="row" data-row href="${esc(projectHash(x.project, 'team'))}"${projectStyle(x.project)}><span class="lead">${projectTile(x.project)}</span><span class="main"><span class="t">${esc(projectName(x.project))}</span><span class="d">${esc(andList([...(x.lead ? [x.lead] : []), ...(x.members ?? [])].map(a => shortName(t(a.name))), locale()))}</span></span><span class="w">${esc(x.own ? t('its own crew') : t('the general crew'))}</span></a>`;
  const crew = teams.length ? `<section class="part"><div class="sh">${icon('team')}<h2>${esc(t('Crew'))}</h2><a class="more" href="#crew">${esc(t('See the crew'))}</a></div><div class="panel flush rows">${teams.map(crewRow).join('')}</div></section>` : '';
  draw('#system-crew', crew, crew);
}

// ui/bases-first.js put the base on the page already; this sets the browser's bar to its frame as well.
applyBase(document, baseNow());
$('#bases').addEventListener('click', event => {
  const id = event.target.closest('[data-base-choice]')?.dataset.baseChoice;
  if (!id) return;
  try {
    localStorage.setItem(BASE_KEY, id);
  } catch {
    // no storage: it lasts until the page reloads
  }
  applyBase(document, id);
  drawBases();
});

// ---------- Spending: the session and the week ----------

// The session's modes (src/spending.mjs, SESSION_MODES): each one's sentence says what it does.
const SESSION_MODES = () => [
  ['save', t('Save usage'), t('One run at a time, with no early pause: the crew stops only at the {safety} safety margin, which leaves you room to work live.', { safety: percent(state.spending?.safety ?? 0.85) })],
  ['normal', t('Normal'), t("The settings' defaults: {count} runs at a time, pausing at {pause} of the session.", { count: state.spending?.modes?.normal?.parallel ?? 3, pause: percent(state.spending?.modes?.normal?.pause ?? 0.85) })],
  ['all', t('Spend all'), t('{count} runs at a time, pausing at {pause}: the session is spent almost to the end.', { count: state.spending?.modes?.all?.parallel ?? 4, pause: percent(state.spending?.modes?.all?.pause ?? 0.97) })],
];
const SESSION_PAUSES = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.97, 1];

/** What holds in the session now, in one sentence (a boost, a mode, or the custom pair). */
function sessionSentence(sp) {
  const s = sp.session;
  const pause = p => (p == null ? t('no early pause (only the {safety} safety margin)', { safety: percent(sp.safety) }) : t('pausing at {pause}', { pause: percent(p) }));
  const mode = name => (name === 'custom' ? t('Custom') : SESSION_MODES().find(m => m[0] === name)?.[1] ?? name);
  if (s.boost) {
    return t('Spend all until {time} ({who}): {count} runs at a time, pausing at {pause}. Then back to {mode} by itself.', {
      time: clockTime(s.boost.until), who: s.boost.by === 'away' ? t('Chiefmate, while you were away') : t('your choice'),
      count: s.parallel, pause: percent(s.limit), mode: mode(s.configured.mode),
    });
  }
  const own = SESSION_MODES().find(m => m[0] === s.mode);
  return own ? own[2] : t('Custom: {count} {count:run|runs} at a time, {pause}.', { count: s.parallel, pause: pause(s.pause) });
}

/** From what share no new step starts (src/spending.mjs, startShare), when below the pause: why a run waits at 72%. */
const startLine = s => (s?.start != null && s.limit != null && s.start < s.limit
  ? `<div class="hint">${esc(t('No new step starts from {start} of the window; a step going on goes on up to the pause at {pause}.', { start: percent(s.start), pause: percent(s.limit) }))}</div>`
  : '');

/** What will be left of the session when it renews, roughly (src/spending.mjs, forecast). */
function sessionEstimate(f, week) {
  if (!f) return t('The estimate of what will be left comes once the session is measured (every run reports it).');
  const at = { left: percent(f.left), time: clockTime(f.resets), all: percent(f.all.left) };
  // the plan's week at its pause holds the crew: nothing more to spend
  if (week) return t("At this pace, about {left} of the session will go unused when it renews at {time}. The plan's week is at its pause, so spending all would change nothing.", at);
  return f.all.runs
    ? t('At this pace, about {left} of the session will go unused when it renews at {time}; spending all, about {all}.', at)
    : t('At this pace, about {left} of the session will go unused when it renews at {time}. With no work queued, spending all would change nothing.', at);
}

function drawSpending() {
  const sp = state.spending;
  const a = state.autopilot;
  if (!sp || !a) return;
  const s = sp.session;
  const c = s.configured;
  // the session: its shortcuts (and "Custom" when the pair is none of them), its two settings and what holds now
  const tabs = (list, active, attr) => list.map(([key, label, about]) =>
    `<button type="button" class="tab${key === active ? ' active' : ''}" aria-pressed="${key === active}" ${attr}="${key}" title="${esc(about)}">${esc(label)}</button>`).join('');
  const custom = c.mode === 'custom' ? `<span class="tab active" aria-current="true">${esc(t('Custom'))}</span>` : '';
  const counts = [...new Set([1, 2, 3, 4, c.parallel])].sort((x, y) => x - y);
  const pauses = [...new Set([...SESSION_PAUSES, ...(c.pause == null ? [] : [c.pause])])].sort((x, y) => x - y);
  const pauseValue = p => (p == null ? 'off' : String(p));
  // with several Claude accounts, these controls are the default account's: named, so it is never ambiguous
  const whose = (state.accounts ?? []).length > 1 && sp.account?.name ? ` · ${sp.account.name}` : '';
  const session = `<div>
      <div class="label">${esc(t('Session (5 hours)'))}${esc(whose)}</div>
      <div class="tabs autopilot-modes" role="group" aria-label="${esc(t('Session mode'))}">${tabs(SESSION_MODES(), c.mode, 'data-session-mode')}${custom}</div>
      <div class="fields">
        <label><span>${esc(t('Runs at a time'))}</span><select data-session-parallel>${counts.map(n => `<option value="${n}"${n === c.parallel ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <label><span>${esc(t('Pause the crew at'))}</span><select data-session-pause>
          <option value="off"${c.pause == null ? ' selected' : ''}>${esc(t('Off (only the {safety} safety margin)', { safety: percent(sp.safety) }))}</option>
          ${pauses.map(p => `<option value="${p}"${pauseValue(c.pause) === String(p) ? ' selected' : ''}>${esc(percent(p))}</option>`).join('')}
        </select></label>
      </div>
      <p class="autopilot-now">${esc(sessionSentence(sp))}${s.boost ? ` <button type="button" class="button secondary small" data-session-boost="off">${esc(t('End now'))}</button>` : ''}</p>
      ${startLine(s)}
      <p class="hint">${esc(sessionEstimate(sp.forecast, sp.week_holds))}</p>
      ${sp.offer ? `<p class="hint state-warn">${esc(t('Little time is left and much of the session would go unused.'))}</p>
      <div class="actions left"><button type="button" class="button small" data-session-boost="on">${esc(t('Spend all until {time}', { time: clockTime(sp.offer.until) }))}</button><button type="button" class="button secondary small" data-spending-dismiss>${esc(t('Not now'))}</button></div>` : ''}
    </div>`;
  // the week: the autopilot's pace (src/autopilot.mjs, MODES)
  const modes = AUTOPILOT_MODES();
  const mode = modes.find(m => m[0] === a.mode);
  const week = `<div>
      <div class="label">${esc(t('Week'))}</div>
      <div class="tabs autopilot-modes" role="group" aria-label="${esc(t('Spending mode'))}">${tabs(modes, a.mode, 'data-autopilot-mode')}${mode ? '' : `<span class="tab active" aria-current="true">${esc(t('Custom'))}</span>`}</div>
      <p class="autopilot-now">${esc(mode ? mode[2] : t('Custom pace: it ends the week at {target} (set on the command line or in the settings).', { target: percent(a.week_pace) }))}</p>
      <p class="hint">${esc(a.enabled ? t("The week's pace guides the autopilot: above it, nothing new goes on the queue by itself.") : t("The week's pace guides the autopilot, which is off: it holds once you turn it on."))}</p>
      ${a.reset && a.mode !== 'all' ? `<p class="hint state-warn">${esc(a.reset.expires
        ? t('You have a free reset of the plan until {when}: "Spend all" uses the whole week before it.', { when: shortDate(a.reset.expires) })
        : t('You have a free reset of the plan: "Spend all" uses the whole week before it.'))}
        <button type="button" class="button small" data-autopilot-mode="all">${esc(t('Use "Spend all"'))}</button></p>` : ''}
    </div>`;
  const html = `<div class="label">${esc(t('Spending'))}</div>
    ${hintHelp(t('Saving means going slower, not stopping.'), t('Each part has its shortcuts; change a value by hand and the mode shows as Custom.'), { key: 'spending' })}
    <div class="usage-grid spending-grid">${session}${week}</div>`;
  // not redrawn while one of its lists is open
  if (!$('#spending').contains(document.activeElement) || document.activeElement.tagName !== 'SELECT') draw('#spending', html, html);
}

async function setSession(body, message) {
  try {
    doneUndo(await api('/api/spending', body), message);
    refresh();
  } catch (error) {
    toast(error.message);
  }
}

$('#spending').addEventListener('change', event => {
  const select = event.target.closest('select');
  select?.blur(); // the panel is not redrawn under an open list
  if (select?.hasAttribute('data-session-parallel')) setSession({ parallel: Number(select.value) }, t('Runs at a time: {count}.', { count: select.value }));
  else if (select?.hasAttribute('data-session-pause')) setSession({ pause: select.value === 'off' ? 'off' : Number(select.value) }, select.value === 'off' ? t('No early pause: only the safety margin.') : t('The crew pauses at {pause} of the session.', { pause: percent(Number(select.value)) }));
});

// ---------- The autopilot ----------

/** Why the autopilot waits now (src/autopilot.mjs, blockInfo). */
function autopilotWait(b) {
  switch (b?.reason) {
    case 'standby': return t('Waiting: Chiefmate is on standby.');
    case 'updating': return t('Waiting: Chiefmate is installing an update.');
    case 'quiet': return t('Waiting: quiet hours ({hours}).', { hours: b.quiet });
    case 'window': return t('Waiting: the 5-hour window is at {used}, and the autopilot stops at {limit}.', { used: percent(b.used), limit: percent(b.limit) });
    case 'week_full': return t("Waiting: the plan's week is used up ({used}); it starts again {when}.", { used: percent(b.used), when: b.resets ? shortDate(b.resets) : '—' });
    case 'week': return t("Waiting: the plan's week is at {used} with {elapsed} of it gone, ahead of the pace that ends it at {target}.", { used: percent(b.used), elapsed: percent(b.elapsed), target: percent(b.target) });
    default: return '';
  }
}

/** The card's "Now" line: working, or stopped and the exact reason (src/autopilot.mjs, autopilotNow). */
function autopilotNowLine(n) {
  const going = n.running ? ' ' + t('Runs going on: {count}.', { count: n.running }) : '';
  if (n.state === 'working') return t('Now: working ({count} {count:run|runs} going on).', { count: n.running });
  if (n.state === 'ready') return t('Ready to queue eligible or approved tasks.');
  const why = n.reason === 'off' ? t('Now: stopped, because the autopilot is off.')
    : n.reason === 'limits' ? t('Now: stopped, because the queue pauses every run at {limit} of {window} (Limits, above), and it is at {used}.', { limit: percent(n.limit), used: percent(n.used), window: n.which === '5h' ? t('the 5-hour window') : t("the plan's week") })
    : n.reason === 'nothing' ? t('No eligible or approved tasks are waiting.')
    : n.reason === 'news_off' ? t('Now: stopped, because the "empty queue" news is off in manager_updates.')
    : n.reason === 'quiet' ? t('Now: stopped during the quiet hours ({hours}).', { hours: n.quiet })
    : t('Now: stopped, because {why}', { why: autopilotWait(n).replace(/^[^:]+:\s*/, '') });
  return why + going;
}

// The spending modes: the week's pace (src/autopilot.mjs, MODES).
const AUTOPILOT_MODES = () => [
  ['save', t('Save usage'), t('Paces the week to end it at about 90% of the plan.')],
  ['normal', t('Normal'), t('Paces the week to end it at 100% of the plan.')],
  ['all', t('Spend all'), t("No week's pace: only the 5-hour window and a used-up week stop it.")],
];

/**
 * "Spend all" asks first, for the week or the session: it starts more work and may use the plan up (false: refused).
 * The other modes go at once, with an Undo.
 */
function confirmSpendAll(which, about) {
  return confirmDialog(which === 'week' ? t('Spend all this week') : t('Spend all in this session'), `${about} ${t('You can go back to Save usage or Normal at any time.')}`, t('Spend all'));
}

async function setAutopilotMode(mode) {
  if (mode === 'all' && !(await confirmSpendAll('week', AUTOPILOT_MODES()[2][2]))) return;
  const name = AUTOPILOT_MODES().find(m => m[0] === mode)?.[1] ?? mode;
  doneUndo(await api('/api/autopilot', { mode }), t('Spending mode for the week: {mode}', { mode: name }), t('Spending mode: {mode}.', { mode: name }));
}

/** Who changed the autopilot ("by" in src/autopilot.mjs, recordChange). */
function autopilotWho(by) {
  if (by === 'app') return t('you, in the app');
  if (by?.startsWith('remote:')) return t('you, through the remote access ({login})', { login: by.slice(7) });
  if (by === 'cli') return t('the command line');
  if (by === 'manager') return t('the manager');
  if (by === 'away') return t('Chiefmate, while you were away');
  if (by?.startsWith('step:')) return t('a step of run {run}', { run: by.slice(5) });
  return by ?? '';
}

// a setting missing from the settings shows its default (src/autopilot.mjs, autopilotSettings)
const AUTOPILOT_DEFAULTS = { enabled: false, week_pace: 1, stop_at_5h_window: 0.85, daily_report: '08:00' };
const autopilotValue = (key, v) => {
  if (v === null || v === undefined) v = AUTOPILOT_DEFAULTS[key] ?? '';
  if (key === 'enabled' || key === 'all_eligible') return v ? t('on') : t('off');
  if (key === 'projects' || key === 'excluded_projects') return Array.isArray(v) && v.length ? v.map(id => projectName(id)).join(', ') : t('none');
  if (v === '' || v === false) return t('none');
  if (key === 'week_pace') return v === 'all' ? t('Spend all') : v === 0.9 ? t('Save usage') : v === 1 ? t('Normal') : percent(Number(v));
  if (key === 'stop_at_5h_window') return percent(Number(v));
  return String(v);
};
// the session's changes (src/spending.mjs, changeSession) share the list
const sessionValue = (key, v) => {
  if (key === 'pause_at_5h_window') return v == null ? t('off') : percent(Number(v));
  if (key === 'session_boost') return v == null ? t('off') : t('until {time}', { time: clockTime(v) });
  return String(v ?? '');
};
const changeValue = (key, v) => (['max_parallel', 'pause_at_5h_window', 'session_boost'].includes(key) ? sessionValue(key, v) : autopilotValue(key, v));
const AUTOPILOT_KEYS = () => ({
  projects: t('Projects for automatic level 1 tasks'),
  all_eligible: t('All eligible projects'), excluded_projects: t('Exceptions'),
  enabled: t('switch'), week_pace: t('mode'), stop_at_5h_window: t('5-hour window'), quiet_hours: t('quiet hours'), daily_report: t('daily report'),
  max_parallel: t('runs at a time'), pause_at_5h_window: t('session pause'), session_boost: t('spend all until the renewal'),
});

function autopilotItemState(status) {
  if (status === 'archived') return [t('Archived item'), 'neutral'];
  if (status === 'removed') return [t('Off the board'), 'neutral'];
  return planState(status);
}

function drawDelegationOptions(a, all) {
  const checked = new Set(a.projects ?? []);
  $('#autopilot-project-hint').textContent = all
    ? t('Check only the exceptions. New eligible projects are included automatically.')
    : t('Check each project to delegate. New projects stay out.');
  $('#autopilot-projects').innerHTML = (a.eligible ?? []).map(id => {
    const selected = all ? a.all_eligible && !checked.has(id) : !a.all_eligible && checked.has(id);
    return `<label class="option"><input type="checkbox" name="delegated" value="${esc(id)}" ${selected ? 'checked' : ''}><span>${esc(projectName(id))}</span></label>`;
  }).join('');
}

function delegationChoice(form) {
  const list = new FormData(form).getAll('delegated');
  return form.elements.scope.value === 'eligible' ? { all_eligible: true, excluded_projects: list } : { projects: list };
}

// While off, show exactly what the activation button will save, including edits
// that have not been submitted. While on, show only the active delegation.
function drawDelegationScope() {
  const a = state.autopilot;
  const choice = a.enabled ? a : delegationChoice($('#autopilot-form'));
  const exceptions = a.enabled ? (a.eligible ?? []).filter(id => !a.projects.includes(id)) : choice.excluded_projects;
  const scope = choice.all_eligible
    ? exceptions.length ? t('All eligible projects except {list}', { list: exceptions.map(id => projectName(id)).join(', ') })
      : t('All current and future eligible projects')
    : choice.projects?.length ? t('Delegated projects: {list}', { list: choice.projects.map(id => projectName(id)).join(', ') })
      : t('No projects delegated. Choose projects and save the list below.');
  $('#autopilot-scope').textContent = a.enabled ? scope : t('When turned on: {scope}', { scope });
}

function drawAutopilot() {
  const a = state.autopilot;
  if (!a) return;
  const now = !a.enabled ? [t('Off'), 'neutral'] : a.now?.state === 'stopped' ? [t('On, waiting'), 'warn'] : a.now?.state === 'working' ? [t('On, working'), 'ok'] : [t('On, ready'), 'ok'];
  const all = a.all_eligible || (!a.configured && !a.enabled);
  // its pace for the week and the 5-hour stop are set in Spending, above (drawSpending)
  const mode = AUTOPILOT_MODES().find(m => m[0] === a.mode);
  const modeHtml = `<p class="hint">${esc(t('Its pace for the week: {mode} (Spending, above).', { mode: mode ? mode[1] : t('Custom') }))}${a.window_stop > a.stop_at_5h_window ? ` ${esc(t('With the session spending all, it stops at {limit} of the 5-hour window, not {own}.', { limit: percent(a.window_stop), own: percent(a.stop_at_5h_window) }))}` : ''}</p>`;
  const keys = AUTOPILOT_KEYS();
  const changes = (a.changes ?? []).map(c => `<li>
      <span>${clockTime(c.at)}</span>
      <span><span class="primary">${esc(Object.entries(c.changes ?? {}).map(([k, [from, to]]) => `${keys[k] ?? k}: ${changeValue(k, from)} → ${changeValue(k, to)}`).join('; '))}</span><span class="secondary">${esc(autopilotWho(c.by))} · ${esc(shortDate(c.at))}</span></span>
      <span></span>
    </li>`);
  const items = a.queued.map(e => `<li>
      <span>${clockTime(e.at)}</span>
      <span><span class="primary">${esc(itemRef({ id: e.item, project: e.project }))} ${esc(e.title)}</span><span class="secondary">${projectLink(e.project)} · ${faceChip(e.agent, e.project)}${esc(e.agent ?? '')}${e.pr ? ` · <a href="${esc(e.pr)}" target="_blank" rel="noopener">${esc(t('Pull request'))}</a>` : ''}</span></span>
      ${stateHtml(autopilotItemState(e.status))}
    </li>`);
  const woke = [...new Set(a.wakes.map(w => w.project))];
  const html = `<div class="label">${esc(t('Autopilot'))}</div>
    <div class="autopilot-head">
      ${stateHtml(now)}
      <button type="button" class="button ${a.enabled ? 'secondary' : ''} small" data-autopilot="${a.enabled ? 'off' : 'on'}">${esc(a.enabled ? t('Turn off') : t('Turn on for level 1 tasks'))}</button>
    </div>
    <p class="autopilot-now">${esc(a.now ? autopilotNowLine(a.now) : '')}</p>
    <p class="hint" id="autopilot-scope"></p>
    <p class="hint">${esc(t('Only low-risk tasks reviewed for immediate work qualify. Sensitive projects and Chiefmate stay out. Approval to start does not grant permission to publish.'))}</p>
    ${a.enabled && !a.idle_news ? `<p class="hint state-warn">${esc(t('The "empty queue" news is off in manager_updates: the manager is never woken, so only the items you approved start.'))}</p>` : ''}
    ${modeHtml}
    <div class="label autopilot-today-label">${esc(t('Today'))}</div>
    ${items.length ? `<ul class="autopilot-today">${items.join('')}</ul>` : `<p class="hint">${esc(t('It put nothing on the queue today.'))}</p>`}
    <p class="hint">${esc(woke.length ? t('It woke the manager {count} {count:time|times} for an empty queue: {projects}.', { count: a.wakes.length, projects: woke.map(projectName).join(', ') }) : t('It woke the manager for no empty queue today.'))}${items.length ? ` <a href="#planning">${esc(t('See on the board'))}</a>` : ''}</p>
    ${hintHelp(t('Items recommended "later" always wait for you.'), t('With the away mode on, it carries on within these limits; the daily report tells you what it did.'), { key: 'autopilot-later' })}
    <div class="label autopilot-today-label">${esc(t('Latest changes'))}</div>
    ${changes.length ? `<ul class="autopilot-today">${changes.join('')}</ul>` : `<p class="hint">${esc(t('No change recorded yet.'))}</p>`}`;
  draw('#autopilot', html, html);
  // the form follows the settings (changed here, on the command line or by hand) unless it is being edited
  const form = $('#autopilot-form');
  const settings = JSON.stringify([a.stop_at_5h_window, a.quiet_hours, a.daily_report, a.eligible, a.projects, all, a.configured]);
  if (!form.contains(document.activeElement) && form.dataset.filled !== settings) {
    const [from = '', to = ''] = a.quiet_hours ? a.quiet_hours.split('-').map(x => x.trim().padStart(5, '0')) : [];
    form.window.value = Math.round(a.stop_at_5h_window * 100);
    form.windowOut.value = `${form.window.value}%`;
    form.quietFrom.value = from;
    form.quietTo.value = to;
    form.report.value = a.daily_report ? a.daily_report.padStart(5, '0') : '';
    form.elements.scope.value = all ? 'eligible' : 'selected';
    drawDelegationOptions(a, all);
    form.dataset.filled = settings;
  }
  drawDelegationScope();
}

$('#autopilot-form').elements.scope.addEventListener('change', event => {
  drawDelegationOptions(state.autopilot, event.target.value === 'eligible');
});
$('#autopilot-form').addEventListener('change', drawDelegationScope);
$('#autopilot-form').window.addEventListener('input', event => (event.target.form.windowOut.value = `${event.target.value}%`));
$('#autopilot-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const from = form.quietFrom.value;
  const to = form.quietTo.value;
  if (!from !== !to) return toast(t('Fill in both quiet hours, or leave both empty.'));
  try {
    await api('/api/autopilot', {
      ...delegationChoice(form),
      stop_at_5h_window: Number(form.window.value) / 100,
      quiet_hours: from ? `${from}-${to}` : 'off',
      daily_report: form.report.value || 'off',
    });
    delete form.dataset.filled;
    toast(t('Autopilot projects and limits saved.'));
    refresh();
  } catch (error) {
    toast(error.message);
  }
});

// ---------- Projects on this computer ----------

const expanded = new Set();

function projectState(p) {
  if (p.agent) return [p.running ? t('Crew at work, and running on this computer') : t('Crew at work'), 'info'];
  if (p.running) return [t('Running on this computer'), 'ok'];
  // a live session in the app may have no process between its turns: its pulse says it is open
  if (p.session || liveOf(p.id).length) return [t('Live session'), 'info'];
  if (p.queued) return [t('In the queue'), 'neutral'];
  return [t('Stopped'), 'neutral'];
}

/** A project's pulse (src/pulse.mjs): its live sessions, crew, queue, what waits for you and its hold; null offline. */
const pulseOf = id => (online ? state.pulse?.projects.find(p => p.id === id) ?? null : null);
/** A project's live sessions open, each with its agent or tool and whose turn it is. */
const liveOf = id => pulseOf(id)?.live ?? [];
/** A live session where the agent works: a turn going on, or the session opening. */
const agentsTurn = s => s.turn === 'agent' || s.turn === 'opening';
/** "Live session: Claude Code, agent's turn": who works in the session and whose turn it is. */
function liveLine(s) {
  const who = s.agent ? `${t(s.agent)} (${s.tool ?? '?'})` : s.tool ?? '?';
  if (s.turn === 'agent') return t("Live session: {who}, agent's turn", { who });
  if (s.turn === 'owner') return t('Live session: {who}, your turn', { who });
  if (s.turn === 'opening') return t('Live session: {who}, opening', { who });
  return t('Live session: {who}, in its own window', { who });
}

/** A project's processes: name (and whose), PID, memory and command line. */
function processTable(p) {
  const flag = x => (x.crew ? t('crew') : x.session ? t('session') : x.dev ? t('development environment') : x.guarded ? t('kept') : '');
  const rows = p.processes.map(x =>
    `<tr><td>${esc(x.name)}${flag(x) ? ` <span class="hint">· ${esc(flag(x))}</span>` : ''}</td><td class="num" data-th="PID">${x.pid}</td><td class="num" data-th="${esc(t('Memory'))}">${bytes(x.ram)}</td><td class="command">${esc(x.command)}</td></tr>`);
  return `<table class="table inner"><thead><tr><th>${esc(t('Process'))}</th><th>PID</th><th>${esc(t('Memory'))}</th><th>${esc(t('Command line'))}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

const processRows = p => `<tr class="processes"><td colspan="4">${processTable(p)}</td></tr>`;

// The crew's browsers: what each state says, and its color.
const BROWSER_STATES = {
  running: () => [t('Task running'), 'info'],
  kept: () => [t('Kept: a request waits for you'), 'warn'],
  done: () => [t('Task over: may close'), 'warn'],
  unknown: () => [t('Not identified'), 'neutral'],
};

/** The crew's browsers open: project (its color and initials), task, since when, state, Bring to front and Close. */
function browsersHtml() {
  const list = state.browsers ?? [];
  const rows = list.map(b => `<tr class="${b.state === 'done' ? 'may-close' : ''}">
      <td><span class="browser-badge" style="--project:${esc(b.color)}">${esc(b.initials)}</span><span class="primary">${b.id ? projectLink(b.id, b.name) : esc(b.name)}</span></td>
      <td>${esc(b.task ?? t('Opened before the projects had browsers of their own'))}</td>
      <td class="num">${elapsed(b.since)}</td>
      <td>${stateHtml(BROWSER_STATES[b.state]?.() ?? BROWSER_STATES.unknown())}</td>
      <td class="row-actions">${offered('browser-focus') ? `<button type="button" class="button small" data-browser-focus="${b.pid}">${esc(t('Bring to front'))}</button> ` : ''}<button type="button" class="button ${b.state === 'running' ? 'danger ' : ''}small" data-browser-close="${b.pid}">${esc(t('Close'))}</button></td>
    </tr>`);
  const table = list.length
    ? `<table class="table"><thead><tr><th>${esc(t('Project'))}</th><th>${esc(t('Task'))}</th><th>${esc(t('For how long'))}</th><th>${esc(t('Status'))}</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table>`
    : `<div class="empty">${esc(t('No browser of the crew open.'))}</div>`;
  return `<h2 class="section-title">${esc(t('Open browsers'))}</h2>
    ${helpHtml({ line: t('Chiefmate closes each browser when its task ends, unless a request waits for you.'), moreHtml: `<p>${esc(t("Each project's browser has its own profile, its color on the frame and its name in the window's title. A request that keeps it open is one such as a sign-in."))}</p>${offered('browser-focus') ? '' : `<p>${esc(t('Bringing one to the front is done on the computer where Chiefmate runs.'))}</p>`}`, key: 'browsers' }, { esc })}
    ${table}`;
}

/** "#projects/<id>": that project's row opened on its processes and brought into view, once per visit. */
let processesShown = null;
function showProcessesOf(id) {
  if (!id || processesShown === location.hash) return;
  processesShown = location.hash;
  expanded.add(id);
  drawComputer();
  requestAnimationFrame(() => [...document.querySelectorAll('#computer [data-expand]')].find(x => x.dataset.expand === id)?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }));
}

/**
 * The Projects page's list: each project, by section, with the mark of what of it waits for you, what it is doing in a
 * word (as the menu's title says) and its first matters, the most pressing first; the archived ones folded at the end.
 */
function drawProjectsList() {
  if (!state) return;
  // A project's card: its tile and name; what waits for you in it, whether it runs now and how many matters it has; the
  // first three of them. Its state in words (the menu's) is its title.
  const card = p => {
    const [, , sentence] = tabLook(p);
    const { items, yours } = matterContext(p.id);
    const matters = matterList(items, p.id, yours).filter(x => x.name);
    const activity = activityButton(p);
    const mis = metaItems([
      ...(needsTotal(p.needs) ? [['you', projectCount(p.needs)]] : []),
      ['', t('{count} {count:matter|matters}', { count: matters.length }), 'pasta'],
    ], esc);
    const names = matters.slice(0, 3).map(x => x.name);
    const link = `<a class="pcard" data-row href="${esc(projectHash(p.id))}" title="${esc(sentence)}"${projectStyle(p.id)}>${projectTile(p.id, 'big')}<span class="main"><b>${esc(p.name)}</b><span class="mis">${mis}</span>${names.length ? `<span class="d">${esc(andList(names, locale()))}</span>` : ''}</span></a>`;
    return activity ? `<div class="project-monitor">${link}${activity}</div>` : link;
  };
  const [open, asleep] = splitAside(online ? state.pulse?.projects ?? [] : [], p => p.id);
  const blocks = sectionBlocks(open, { within: 'setting' }).map(b => `${b.section ? `<div class="sh projects-section"><h2>${esc(b.section.name)}</h2></div>` : ''}<div class="pcards">${b.projects.map(card).join('')}</div>`).join('');
  const html = blocks + (asleep.length ? asideFold('projects', asleep.length, `<div class="pcards">${asleep.map(card).join('')}</div>`) : '');
  draw('#projects-list', html, html);
}

function drawComputer() {
  const c = state.computer;
  const notes = [
    c.supported ? '' : t("The projects' processes are read on Windows only."),
    c.error ? t("Couldn't read the processes: {error}", { error: c.error }) : '',
  ].filter(Boolean);
  const row = p => {
    const has = p.processes.length > 0;
    const open = has && expanded.has(p.id);
    const canStop = p.processes.some(x => !x.crew && !x.guarded);
    return `<tr class="${has ? 'clickable' : ''}${open ? ' selected' : ''}"${has ? ` data-expand="${esc(p.id)}"` : ''}>
      <td><span class="primary${has ? ' opens' : ''}">${has ? (open ? '▾ ' : '▸ ') : ''}${projectLink(p.id, p.name)}</span>${projectBadge(p.id)}<span class="secondary">${esc(t('{count} {count:process|processes}', { count: p.processes.length }))}</span></td>
      <td>${stateHtml(projectState(p))}</td>
      <td class="num${p.ram ? '' : ' nothing'}" data-th="${esc(t('Memory'))}">${p.ram ? bytes(p.ram) : '—'}</td>
      <td class="row-actions">${canStop ? `<button type="button" class="button danger small" data-stop="${esc(p.id)}">${esc(t('Stop'))}</button>` : ''}</td>
    </tr>${open ? processRows(p) : ''}`;
  };
  // the owner's sections (ui/sections.js): their projects together under a heading row, each part still the largest first
  // an archived project in the folded section at the end, unless a process of it runs (it takes memory: in view)
  const [awake, aside] = splitArchived(c.projects, p => (p.processes.length ? null : p.id), archivedNow());
  const rows = groupBySection(awake, p => projectSection(p.id), { within: 'list' })
    .map(({ section, items }) => (section ? `<tr class="area-row"><th colspan="4" scope="colgroup">${areaHead(section, items.length, { t, esc, tag: 'span' })}</th></tr>` : '') + items.map(row).join(''));
  const html = `<div class="usage-grid">
      <div class="panel">
        <div class="label">${esc(t('This computer'))}</div>
        ${meter(t('Memory in use'), 1 - c.memory.free / c.memory.total, t('{free} free of {total}', { free: bytes(c.memory.free), total: bytes(c.memory.total) }))}
        <dl class="facts">
          <dt>${esc(t('Chiefmate itself'))}</dt><dd class="num">${bytes(c.chiefmate.ram)}</dd>
          <dt>${esc(t('Processes read'))}</dt><dd class="num">${c.measured ? clockTime(c.measured) : '—'}</dd>
        </dl>
        ${notes.map(n => `<div class="hint">${esc(n)}</div>`).join('')}
      </div>
      <div class="panel">
        <div class="label">${esc(t('How it works'))}</div>
        ${helpHtml({ line: t('A project is running when a process runs in one of its folders.'), moreHtml: `<p>${esc(t("A process counts by its command line or program, in your clone, Documents/GitHub/<repository> or the project's working copy in workspaces. What that process started counts too. Read every 15 seconds while the app is open."))}</p><p>${esc(t('Stop ends the processes of a project after you confirm the list. Chiefmate and the crew at work are never stopped: to stop the crew, cancel the run.'))}</p>`, key: 'computer' }, { esc })}
      </div>
    </div>
    <table class="table" style="margin-top:20px"><thead><tr><th>${esc(t('Project'))}</th><th>${esc(t('Status'))}</th><th>${esc(t('Memory'))}</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table>
    ${asideFold('projects', aside.length, `<table class="table"><thead><tr><th>${esc(t('Project'))}</th><th>${esc(t('Status'))}</th><th>${esc(t('Memory'))}</th><th></th></tr></thead><tbody>${aside.map(row).join('')}</tbody></table>`)}
    ${c.supported ? browsersHtml() : ''}`;
  draw('#computer', html, html);
}

// ---------- A project's page ----------

// What the page read of its project (GET /api/project/<id>): the facts, your clone and its branch, the development
// environment and the recent runs. The rest comes from the state.
const projectPage = { data: null, loading: false };

async function refreshProjectPage() {
  const id = pageProject();
  if (!id || projectPage.loading) return;
  projectPage.loading = true;
  try {
    const data = await api(`/api/project/${encodeURIComponent(id)}`);
    if (pageProject() === id) projectPage.data = data;
  } catch (error) {
    if (pageProject() === id) projectPage.data = { id, error: error.message };
  } finally {
    projectPage.loading = false;
  }
  if (pageProject() === id && state) drawProjectPage();
}

const PAGE_PARTS = ['#project-title', '#project-line', '#project-system', '#project-more', '#project-status', '#project-actions', '#project-needs', '#project-tabs', '#project-links', '#project-you', '#project-thread', '#project-missions', '#project-team', '#project-summary', '#project-matters', '#project-open', '#project-facts', '#project-runs', '#project-history', '#project-live-list'];
// Each tab and the part of the page it shows.
const TAB_PARTS = {
  overview: '#project-overview', talk: '#project-talk', missions: '#project-missions', team: '#project-team', live: '#project-live', tasks: '#project-tasks', files: '#project-files', context: '#project-context',
};

const projectHash = (id, tab = 'overview') => `#project/${encodeURIComponent(id)}${tab === 'overview' ? '' : `/${tab}`}`;
const projectOpenItems = (id, p) => planItemsNow().filter(i => openItem(i) && (i.project === id || i.project === p?.name));
const noCloneAttr = info => (info && !info.clone ? ` disabled title="${esc(t('No clone of yours on this computer: set "local_clone" in its settings.'))}"` : '');

/**
 * The button to the development environment's system, or ''. From another device, "localhost" is this computer's name
 * in the tailnet: it opens there when the system listens beyond this computer (such as with --host).
 */
function openSystem(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return '';
  }
  if (!['http:', 'https:'].includes(url.protocol)) return '';
  const afar = !onThisComputer() && ['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(url.hostname);
  if (afar) url.hostname = location.hostname;
  else if (url.hostname === '0.0.0.0') url.hostname = 'localhost'; // "every address" doesn't open on Windows
  const hint = afar ? ` title="${esc(t('Opens from here when the system accepts connections from other devices (such as with --host).'))}"` : '';
  return `<a class="button secondary small" href="${esc(url.href)}" target="_blank" rel="noopener"${hint}>${esc(t('Open the system'))}</a>`;
}

function drawProjectPage() {
  const id = pageProject();
  if (!id || !state) return;
  const p = state.projects.find(x => x.id === id);
  if (!p) {
    const html = `<h1>${esc(t('Unknown project: {id}', { id }))}</h1><p>${esc(t('It is not in the settings. Pick a project in the list at the top.'))}</p>`;
    draw('#project-title', html, html);
    for (const part of PAGE_PARTS.slice(1)) draw(part, '', '');
    for (const part of Object.values(TAB_PARTS)) $(part).hidden = true;
    return;
  }
  const info = projectPage.data?.id === id ? projectPage.data : null;
  const title = `<div class="ph">${projectTile(id, 'big')}<div class="ph-main"><h1>${esc(p.name ?? id)}</h1>${projectBadge(id)}<p class="sub">${esc(info?.error ?? (info ? info.about || t('No sentence about this project in its settings ("about").') : t('Loading…')))}</p></div></div>`;
  const hue = projectHue(id, state.projects);
  if (hue) $('#view-project').style.setProperty('--pc', hue);
  else $('#view-project').style.removeProperty('--pc');
  draw('#project-title', title, title);
  const system = openSystem(info ? info.dev?.url : p.devUrl);
  draw('#project-system', system, system);
  drawProjectLine(id, p);
  drawProjectStatus(id, info);
  drawProjectActions(id, info);
  drawProjectMore(id, info);
  drawProjectNeeds(id, p);
  const tab = pageTab();
  const count = n => (n ? ` <span class="counter">${n}</span>` : '');
  const working = going().filter(a => a.project === id).length + (online ? queueOrder().filter(r => r.project === id).length : 0);
  // Live counts its sessions open, the agent in charge's too, and that agent's requests still open with the manager
  const lead = leadSession(id);
  const live = liveSessionsOf(id).filter(x => x.status !== 'ended').length + (lead && lead.status !== 'ended' ? 1 : 0) + chargeOpen(id).length;
  const said = projectMessages(id).length;
  const sections = [
    ['overview', 'pasta', t('Matters')], ['talk', 'msg', assistant() ? t('General conversation') : t('Conversation'), said], ['missions', 'rep', t('Missions')], ['team', 'team', t('Team')],
    ['live', 'play', t('Live'), live], ['tasks', 'check', t('Tasks'), working], ['files', 'grid', t('Files')], ['context', 'info', t('Context')],
  ];
  const tabLink = ([key, name, label, n], cls = 'tab') => `<a href="${esc(projectHash(id, key))}" class="${cls}${key === tab ? ' active' : ''}"${key === tab ? ' aria-current="page"' : ''}>${icon(name)}${esc(label)}${count(n)}</a>`;
  const primaryTabs = ['overview', 'live', 'tasks'];
  const extra = sections.filter(([key]) => !primaryTabs.includes(key));
  const selected = extra.find(([key]) => tab === key);
  const tabs = phoneQuery.matches
    ? primaryTabs.map(key => tabLink(sections.find(s => s[0] === key))).join('')
      + `<details class="menu tab-menu"><summary class="tab${selected ? ' active' : ''}">${esc(selected?.[2] ?? t('Sections'))}</summary><div class="menu-list">${extra.map(s => tabLink(s, 'menu-item')).join('')}</div></details>`
    : sections.map(s => tabLink(s)).join('');
  if (draw('#project-tabs', tabs, tabs)) {
    const strip = $('#project-tabs');
    const open = strip.querySelector('.active');
    if (open && !phoneQuery.matches) strip.scrollLeft = open.offsetLeft - strip.offsetLeft - (strip.clientWidth - open.offsetWidth) / 2;
  }
  for (const [key, part] of Object.entries(TAB_PARTS)) $(part).hidden = key !== tab;
  $('#view-project').classList.toggle('in-tab', tab !== 'overview');
  $('#view-project').dataset.filesProject = id; // the paths on its page are looked for in its folders
  if (tab === 'files') drawProjectFiles(id);
  else if (tab === 'context') {
    if (projectContext.id !== id) openProjectContext(id);
    else drawProjectContext();
  } else if (tab === 'talk') {
    drawProjectTalk(id);
  } else if (tab === 'missions') {
    drawProjectMissions(id);
  } else if (tab === 'team') {
    drawProjectTeam(id);
  } else if (tab === 'live') {
    drawProjectLive(id);
  } else if (tab === 'tasks') {
    drawProjectRuns(id);
    drawProjectHistory(info);
    fillProjectTask(id);
  } else {
    drawProjectYou(id);
    drawProjectSummary(id, p, info);
    drawProjectMatters(id);
    drawProjectOpen(id, info);
    drawProjectFacts(info);
  }
}

/** Phones, inside a tab: the header in one line, the name and the situation (its word in the menu's title and on Projects), opened with a tap. */
function drawProjectLine(id, p) {
  const pulse = online ? state.pulse?.projects.find(x => x.id === id) : null;
  const [mark, word] = pulse ? tabLook(pulse) : ['idle', online ? t('Idle') : t('No connection to Chiefmate')];
  const level = !pulse ? '' : pulse.needs.count ? (pulse.needs.urgent ? 'urgent' : 'important') : '';
  const svg = `<svg class="ptab-mark" data-mark="${mark}" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">${TAB_MARKS[mark]}</svg>`;
  const html = `<div role="heading" aria-level="1">${projectLine({ name: p.name ?? id, word, level, mark: svg, needs: needsTotal(pulse?.needs), urgent: !!pulse?.needs.urgent }, { t, esc })}</div>`;
  if (draw('#project-line', html, html)) applyFolds();
}

/**
 * One line of marks under the name: your session working on it; what waits for you; whether the crew is working on it,
 * in the queue or stopped; its matters and open tasks; the code its tasks start with; its memory and your branch.
 */
function drawProjectStatus(id, info) {
  const p = state.projects.find(x => x.id === id);
  const c = state.computer?.projects.find(x => x.id === id);
  const work = workSession(id);
  const pulse = pulseOf(id);
  const { items, yours } = matterContext(id);
  const matters = matterList(items, id, yours).filter(m => m.name).length;
  const open = projectOpenItems(id, p).length;
  const mark = (kind, text, name = null) => metaItems([[kind, text, name]], esc);
  const branch = info?.branch ? (info.branch === 'HEAD' ? t('no branch (detached)') : info.branch) : null;
  const memory = `${icon('pc')}${esc(t('Memory'))} <span class="num">${c?.ram ? bytes(c.ram) : '—'}</span>`;
  const html = [
    work && !assistant() ? `<a class="mi you" href="${esc(sessionHash(work))}">${icon('pc')}${esc(assistant() ? workerName(work) : t('You: working now with {name}', { name: t(work.memberName ?? '') }))}</a>` : '',
    needsTotal(pulse?.needs) ? `<a class="mi you" data-pending-project="${esc(id)}" href="#decisions">${icon('flag')}${esc(projectCount(pulse.needs))}</a>` : '',
    activityButton(pulse) || mark('', online ? t('Stopped') : t('No connection to Chiefmate'), 'pause'),
    matters ? mark('', t('{count} {count:matter|matters}', { count: matters }), 'pasta') : '',
    open ? mark('', t('{count} open {count:task|tasks}', { count: open }), 'check') : '',
    p?.code ? `<span class="mi">${icon('info')}${put(t('tasks start with {code}'), { code: `<b>${esc(p.code)}</b>` })}</span>` : '',
    // its processes are listed in Projects, on its row opened (#projects/<id>)
    c?.processes.length ? `<a class="mi tech project-status-link" href="#projects/${encodeURIComponent(id)}" title="${esc(t('See its processes in Projects'))}">${memory}</a>` : `<span class="mi tech">${memory}</span>`,
    `<span class="mi tech">${icon('branch')}${esc(t('Branch'))} ${branch ? `<code>${esc(branch)}</code>` : '—'}</span>`,
  ].join('');
  draw('#project-status', html, html);
}

/** The project's "Work now" session open, as the state lists it, or null. */
const workSession = id => {
  const sid = state.charge?.[id]?.work?.session;
  return sid ? allSessions().find(x => x.id === sid) ?? null : null;
};

/** The owner's free terminal open on a project (src/terminal.mjs), or null. */
const terminalOf = id => (state?.sessions?.open ?? []).find(x => x.terminal && x.project === id) ?? null;

/**
 * The main actions: work now (a live session with the agent in charge that acts, in your clone; its arrow, with
 * another agent of the crew), your free terminal (Claude Code in a window of its own, only on this computer; while it
 * is open, "Let the crew go on"), talk to the team lead (or the agent in charge), and ask the crew (the queue's way).
 */
function drawProjectActions(id, info) {
  const noClone = noCloneAttr(info);
  // Claude Code, or Codex for a project whose live sessions are on the Codex account (the other one is under More)
  const tool = workToolOf(id);
  const big = (attrs, title, hint, kind = '', chip = '') => `<button type="button" class="button small${kind === ' primary' ? '' : ' secondary'}${kind === ' accent' ? ' accent' : ''}" ${attrs}${hint && !attrs.includes('title=') ? ` title="${esc(hint)}"` : ''}>${chip}${esc(title)}</button>`;
  const c = state.charge?.[id];
  const agent = c ? t(c.name) : t('The agent in charge');
  const work = workSession(id);
  // the open session's agent: the member the owner chose, else the agent in charge
  const worker = work ? workerName(work) : agent;
  // A task of the crew going on (or paused in the middle of its step): "Work now" is the live conversation with its own
  // agent, which knows what the task did (src/talk.mjs); the separate session with the agent in charge comes second.
  const tasks = state.taskTalk?.[id] ?? { targets: [], queued: [] };
  const ready = tasks.targets.filter(x => !x.fallback);
  const taskTitle = x => `<span class="action-task">"${esc(x.title)}"</span>`;
  const talkNow = !ready.length ? ''
    : ready.length === 1
      ? `<button type="button" class="button small" data-task-talk="${esc(ready[0].run)}" title="${esc(`"${ready[0].title}" · ${talkHint(ready[0])}`)}">${faceChip(ready[0].agent, id)}${esc(t('Talk with {agent}', { agent: agentName(ready[0].agent, id) }))}</button>`
      : big('data-task-talk=""', t('Talk with an agent at work'), t('{count} tasks going on here: choose one; its agent knows what it did', { count: ready.length }), ' primary');
  const apart = ready.length ? t('{name} in your clone, apart from the task; the manager is told', { name: agent }) : null;
  // no agent to talk with: one plain line why the session is separate (a task on Codex or Grok, at its team lead's step, or queued)
  const other = tasks.targets[0];
  const waits = ready.length ? ''
    : other?.fallback === 'tool' ? t('The task at work runs on Codex or Grok, with no live session to talk in: this session is separate from it')
      : other?.fallback === 'lead' ? t("The task is at its team lead's step, which only reads: this session is separate from it")
        : tasks.queued.length ? t('A task of this project is in the queue, not started yet: this session is separate from it') : '';
  const workNow = !c ? ''
    : assistant() ? [...liveSessionsOf(id).filter(s => s.work && s.status !== 'ended')
      .map(s => `<button type="button" class="button secondary small resume-work" data-work-open="${esc(s.id)}"><b>${esc(t('Continue conversation'))} · ${esc(workerName(s))}</b><span>${esc(toolName(s.tool))} · ${esc(sessionState(s)[0])}</span></button>`), newChatButton(noClone)].join('')
    : work ? big(`data-work-open="${esc(work.id)}"`, ready.length ? t('Back to your separate session') : t('Back to your session with {name}', { name: worker }), `${worker} · ${sessionState(work)[0]}`, ready.length ? '' : ' primary', sessionChip(work))
      : ready.length ? big(`data-work-now="${tool}" data-separate="1"${noClone}`, tool === 'codex' ? t('Open a separate session on Codex') : t('Open a separate session'), apart)
        : big(`data-work-now="${tool}"${noClone}`, tool === 'codex' ? t('Work now on Codex') : t('Work now'), waits || t('{name} acts with you in your clone; the manager is told', { name: agent }), ' primary');
  // "with whom": Work now's arrow opens the list of the project's crew (pickAgent); a tap on the button itself stays
  // with the agent in charge
  const arrow = !assistant() && c && workNow ? pickArrowHtml(callableOf(state, id), { t, esc }) : '';
  const term = terminalOf(id);
  const terminal = !offered('terminal-open') ? ''
    : !term ? big(`data-terminal-open${noClone}`, t('Open in terminal'), t('Claude Code in a window of its own, free: you approve each action'))
      : term.released ? big('disabled', t('Terminal open'), t('Since {time} · the crew goes on', { time: clockTime(term.started) }))
        : big(`data-terminal-release="${esc(term.id)}"`, t('Let the crew go on'), t('Your terminal is open since {time}: the crew waits here', { time: clockTime(term.started) }), ' accent');
  const lead = c ? big(`data-charge-open="${esc(id)}"`, c.lead ? t('Talk to the team lead') : t('Talk to the agent in charge'), t('{name} plans with you; the manager authorizes', { name: agent })) : '';
  const crew = big('data-project-task', t('Ask the crew to do it'), t('It goes to the queue; you approve the result'));
  const working = arrow ? `<div class="action-split">${workNow}${arrow}</div>` : workNow;
  const html = [talkNow, working, terminal, lead, crew].join('');
  draw('#project-actions', html, html);
}

/** The line under "Talk with <agent>", after the task's title: where the task is, in plain words. */
function talkHint(x) {
  if (x.on) return t('Your live conversation is open');
  if (x.state === 'parked') return t('Paused waiting for you; your message resumes it');
  if (x.state === 'waiting') return t("Paused at its account's limit; the answer comes once it can go on");
  if (x.state === 'paused') return t('Paused; your message resumes it in the same session');
  return t('Knows what the task did; answers you and waits, then the task goes on');
}

// ---------- The project's agent in charge: its requests to the manager (pinned in the Live tab) ----------

/** A request's state, in words and color. */
function requestState(r) {
  if (r.status === 'approved') return r.merged ? [t('Done'), 'ok'] : [t('Authorized'), 'ok'];
  return {
    pending: [t('With the manager'), 'info'], waiting: [t('Waiting'), 'warn'], owner: [t('With you'), 'accent'], rejected: [t('Refused'), 'neutral'],
    forwarded: [t('Forwarded'), 'info'], 'in-progress': [t('Already in progress'), 'ok'],
  }[r.status] ?? [r.status, 'neutral'];
}

function requestTarget(r) {
  if (r.run) return `<a href="#log/${encodeURIComponent(r.run)}">${esc(t('Run: {title}', { title: r.runTitle ?? r.run }))}</a>`;
  if (r.targetProject) return `<a href="${esc(projectHash(r.targetProject))}">${esc(t('Project: {name}', { name: projectName(r.targetProject) }))}</a>`;
  return '';
}

function requestAnswerHtml(entry, project) {
  const outcome = requestState(entry);
  const saved = state.charge?.[project]?.requests.find(r => r.id === entry.request && r.status === entry.status);
  const target = requestTarget(entry.run || entry.targetProject ? entry : saved ?? entry);
  const who = entry.by === 'owner' ? t('You') : entry.by === 'manager' ? t('Manager') : '';
  return `<div class="msg request-answer state-${outcome[1]}">
    <div class="msg-head">${who ? `<span class="msg-author">${esc(who)}</span>` : ''}${stateHtml(outcome)}<time class="msg-meta">${esc(clockTime(entry.at))}</time></div>
    <div class="msg-body">${esc(entry.text)}${target ? `<div>${target}</div>` : ''}</div>
  </div>`;
}

/** The requests still open (with the manager, waiting, or with you): counted on the Live tab. */
const chargeOpen = id => (state.charge?.[id]?.requests ?? []).filter(r => ['pending', 'waiting', 'owner'].includes(r.status));

function requestRow(r) {
  const size = { S: t('Size S'), M: t('Size M'), L: t('Size L') }[r.size] ?? r.size;
  const risk = { low: t('Low risk'), medium: t('Medium risk'), high: t('High risk') }[r.risk] ?? r.risk;
  const who = r.by === 'owner' ? t('You') : t('Manager');
  const target = requestTarget(r);
  return `<div class="charge-request">
      <div class="charge-request-main"><span class="primary">${esc(r.plan)}</span>
        <span class="hint">${esc([`#${r.id}`, size, risk, r.urgency ? t('you said: can be done now') : '', relative(r.at)].filter(Boolean).join(' · '))}</span>
        ${r.note ? `<span class="hint">${esc(`${who}: ${r.note}`)}</span>` : ''}${target ? `<span class="hint">${target}${r.runStatus ? ` · ${esc(runState(r.runStatus)[0])}` : ''}</span>` : ''}</div>
      <div class="charge-request-state">${stateHtml(requestState(r))}${r.status === 'owner' ? ` <a class="button small" href="#decisions">${esc(t('Decide'))}</a>` : ''}</div>
    </div>`;
}

/**
 * The secondary actions, in the "More" menu: Work now with the other tool (Codex, or Claude Code for a project whose
 * live sessions are on the Codex account), the prompt builder, the development environment, Stop
 * processes, the folder, VS Code and the manager's conversation about the project. The live sessions start in the Live tab's New session.
 */
function drawProjectMore(id, info) {
  // Kept while open, so a refresh doesn't close it under the pointer.
  if ($('#project-more .menu[open]')) return;
  const noClone = noCloneAttr(info);
  const item = (attrs, label) => `<button type="button" class="menu-item" ${attrs}>${esc(label)}</button>`;
  const dev = info?.dev;
  const devItem = !info?.devStart ? ''
    : dev?.status === 'running' ? item('data-project-dev="stop"', t('Stop environment ({size})', { size: bytes(dev.ram) }))
      : ['starting', 'failed'].includes(dev?.status) ? item('data-project-dev="stop"', t('Stop environment'))
        : item(`data-project-dev="start"${noClone}`, t('Start environment'));
  // the processes themselves are listed in Projects (#projects/<id>); Stop ends them after you confirm the list
  const canStop = state.computer?.projects.find(x => x.id === id)?.processes.some(x => !x.crew && !x.guarded);
  const items = [
    // the tool Work now doesn't open with (workToolOf)
    !assistant() && state.charge?.[id] && !workSession(id) ? (workToolOf(id) === 'codex' ? item(`data-work-now="claude"${noClone}`, t('Work now with Claude Code')) : item(`data-work-now="codex"${noClone}`, t('Work now with Codex'))) : '',
    state.prompts?.configured ? item('data-project-live', t('Prompt builder, then a live session')) : '',
    devItem,
    canStop ? item(`data-stop="${esc(id)}"`, t('Stop processes')) : '',
    offered('project-open') ? item(`data-project-open="folder"${noClone}`, t('Open folder')) : '',
    info?.vscode && offered('project-vscode') ? item(`data-project-open="vscode"${noClone}`, t('Open in VS Code')) : '',
    // From another device, the project's files open in the app instead.
    offered('project-open') ? '' : `<a class="menu-item" href="${esc(projectHash(id, 'files'))}">${esc(t('Browse the files'))}</a>`,
    item(`data-project-manager="${esc(id)}"`, t('Talk to the manager about it')),
    onThisComputer() ? '' : `<p class="menu-note">${esc(t('Opening the folder or VS Code is done on the computer where Chiefmate runs.'))}</p>`,
  ].join('');
  const html = `<details class="menu"><summary class="button secondary">${esc(t('More'))}</summary><div class="menu-list">${items}</div></details>`;
  draw('#project-more', html, html);
}

/**
 * What else waits for you in this project, above the tabs: its notices (failures, the board's items, tasks finished),
 * folded into one line so the tabs and the conversation stay where they are. What has a card or is a call is in Needs
 * you, which the project's tab counts.
 */
function drawProjectNeeds(id, p) {
  const carded = cardedIds();
  // an archived project's own page keeps its notices (left out of every other list)
  const html = attnFold((archived(id) ? [...attnItems(), ...attnAside()] : attnItems()).filter(i => ofProject(id, p.name)(i) && !carded.has(i.id) && !ownerNeed(i)), t('Waiting for you'), `needs-${id}`);
  draw('#project-needs', html, html);
}

/**
 * At a glance, its summary in cards: the crew now (the Crew section, on the project), the last run (its tab), the board
 * (Planning, filtered by the project) and the deliveries waiting for you (Deliveries, filtered by it).
 */
// Contextual shortcuts are read-only. When a project has multiple live
// conversations, show the subjects instead of choosing one on the owner's behalf.
function workLinks(id, { page, run, task } = {}) {
  if (!id || !state.projects.some(p => p.id === id)) return '';
  const link = (href, label) => `<a href="${esc(href)}">${esc(label)}</a>`;
  const active = online ? state.sessions.open.filter(x => x.project === id && x.mode === 'app' && x.status !== 'ended') : [];
  const subject = x => link(sessionHash(x), x.subject || x.name || t('Live conversation open'));
  const chat = active.length === 1 ? link(sessionHash(active[0]), t('Resume conversation')) : active.length > 1
    ? `<details data-keep-open="talk-${esc(id)}"><summary>${esc(t('{count} {count:conversation|conversations}', { count: active.length }))}</summary>
        ${active.map(subject).join('')}</details>` : '';
  const parts = [
    !['project', 'task'].includes(page) && link(projectHash(id), projectName(id)),
    page !== 'task' && task && tidHtml(task),
    page === 'task' && run && link('#log/' + encodeURIComponent(run), t('See the run')),
    (page !== 'project' || active.length > 1) && chat,
    page !== 'deliveries' && link('#deliveries/' + encodeURIComponent(id), t('Project deliveries')),
    `<a href="#planning" data-project-planning="${esc(id)}">${esc(t('Planning'))}</a>`,
    page !== 'report' && `<a href="#log" data-log-project="${esc(id)}">${esc(t('History'))}</a>`,
  ].filter(Boolean);
  return parts.length ? `<nav class="work-links" aria-label="${esc(t('Related work'))}">${parts.join('')}</nav>` : '';
}

function drawProjectSummary(id, p, info) {
  const runs = going().filter(a => a.project === id);
  const queued = online ? queueOrder().filter(r => r.project === id).length : 0;
  const last = info?.history?.[0];
  const items = projectOpenItems(id, p);
  const card = (tab, label, body, href = projectHash(id, tab), attrs = '') => `<a class="summary-card" href="${esc(href)}"${attrs}><span class="label">${esc(label)}</span>${body}</a>`;
  // no crew at work but a live session open: the session, with whose turn it is (its pulse), never "no one working"
  const liveNow = liveOf(id).find(agentsTurn) ?? liveOf(id)[0];
  const crewNow = runs.length
    ? `<span class="primary">${esc(runs[0].title)}</span><span class="hint">${esc(stepLine(runs[0]))}</span>`
    : `<span class="primary">${esc(liveNow ? liveLine(liveNow) : t('No one working on it'))}</span><span class="hint">${esc(queued ? t('{count} in the queue', { count: queued }) : t('Nothing in the queue'))}</span>`;
  const result = last
    ? `<span class="primary">${esc(last.title)}</span><span class="hint">${stateHtml(historyLabel(last))} · <span class="num">${shortDate(last.created)}</span></span>`
    : `<span class="primary">${esc(info ? t('No runs yet') : t('Loading…'))}</span>`;
  const board = items.length
    ? `<span class="primary">${esc(t('{count} open {count:item|items}', { count: items.length }))}</span><span class="hint">${esc(itemRef(items[0]))} ${esc(items[0].title)}</span>`
    : `<span class="primary">${esc(t('Nothing open'))}</span>`;
  const note = state.charge?.[id]?.work?.notes?.[0];
  const cut = (s, n) => (String(s ?? '').length > n ? `${String(s).slice(0, n - 1)}…` : String(s ?? ''));
  const lastWork = note ? card('live', t('Your last session'), `<span class="primary">${esc(cut(note.done, 140))}</span><span class="hint">${esc(note.open ? t('Left open: {open}', { open: cut(note.open, 140) }) : relative(note.at))}</span>`) : '';
  const shortcuts = workLinks(id, { page: 'project' });
  draw('#project-links', shortcuts, shortcuts);
  const html = `<div class="project-summary">${card('', t('Crew now'), crewNow, `#crew/${encodeURIComponent(id)}`)}${card('tasks', t('Last run'), result, last?.id ? '#log/' + encodeURIComponent(last.id) : projectHash(id, 'tasks'))}${card('', t('Planning'), board, '#planning', ` data-project-planning="${esc(id)}"`)}${deliveries.cardHtml(id)}${lastWork}${audience.card(id)}</div>`;
  draw('#project-summary', html, html);
}

/**
 * The project's cards in Needs you, above its matters: its decisions (not the manager's to settle, nor someone else's
 * review) and its deliveries to send, in one group as in Needs you.
 */
function drawProjectYou(id) {
  const all = decisionsNow().filter(c => c.project === id && !c.standing);
  const needs = pulseOf(id)?.needs;
  const cards = all.filter(c => !managerSettles(c) && !c.thirdParty && !c.seen && !c.hold);
  const sending = all.filter(c => toSend(c) && !c.seen && !c.hold);
  const count = needsTotal(needs);
  $('#project-overview').classList.toggle('urgent-first', !!needs?.urgent);
  cardsIn = id;
  const html = count ? `<section class="part"><div class="sh you">${icon('flag')}<h2>${esc(t('Needs you'))}</h2><a class="more" href="#decisions" data-pending-project="${esc(id)}">${esc(t('View all {count}', { count }))}</a></div>${cards.map(decisionCardHtml).join('')}${sendGroups(sending).map(g => sendGroupHtml(g)).join('')}</section>` : '';
  cardsIn = null;
  if (!draw('#project-you', html, html)) agesNow($('#project-you'));
}

/** What was said about a project with the manager: your messages written about it (or one of its matters) and the answers. */
const projectMessages = id => (state?.manager?.messages ?? []).filter(m => m.about?.project === id && (m.who === 'you' || m.who === 'manager'));

/** A message's label in a project's conversation: its matter, linked to its page, or General. */
const aboutLabel = about => (about?.matter
  ? `<a class="lab" href="${esc(matterHash(about.project, about.matter))}">${icon('pasta')}${esc(about.matter)}</a>`
  : `<span class="lab">${esc(t('General'))}</span>`);

/**
 * The project's Conversation: what you said about it and the manager's answers, by day, each with what it is about;
 * then the field to write to the manager about the project, or one of its matters ("To").
 */
function drawProjectTalk(id) {
  const manager = member('manager');
  const events = projectMessages(id).map(m => ({ at: m.at, kind: 'message', who: m.who === 'manager' ? 'manager' : 'you', text: m.text, id: chatId(m), partial: !!m.partial, about: m.about }));
  const th = {
    t, esc, locale: locale(), now: Date.now() + skew, ref: itemRef, agent: a => agentName(a, id), manager: t(manager.name), time: clockTime,
    body: e => md(e.who === 'manager' ? takeMark(e.text).text : e.text), avatar: who => avatarHtml(who, id, 'sm'), whole: x => readWholeMessages.has(x), label: e => aboutLabel(e.about),
  };
  const box = $('#project-thread');
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
  const html = events.length ? threadHtml(events, th) : `<p class="note thread-empty">${esc(t('Nothing said about this project yet. What you write here reaches the manager with the project.'))}</p>`;
  if (draw('#project-thread', JSON.stringify([id, events.map(e => [e.id, e.text.length, e.partial]), language()]), html) && atEnd) box.scrollTop = box.scrollHeight;
  // "To": the project in general, or one of its matters.
  const { items, yours } = matterContext(id);
  const names = matterList(items, id, yours).filter(m => m.name).map(m => m.name);
  const select = $('#project-to');
  const key = JSON.stringify([id, names, language()]);
  if (select.dataset.list !== key) {
    const kept = select.dataset.list?.startsWith(`["${id}"`) ? select.value : '';
    select.innerHTML = [`<option value="">${esc(t('General'))}</option>`, ...names.map(n => `<option value="${esc(n)}">${esc(`${projectName(id)} › ${n}`)}</option>`)].join('');
    select.value = names.includes(kept) ? kept : '';
    select.dataset.list = key;
  }
}

let projectSending = false;
/** What you write in a project's Conversation goes to the manager about the project, or the matter chosen. */
async function sendInProject() {
  const id = pageProject();
  const field = $('#project-message');
  const text = field.value.trim();
  if (!id || !text || projectSending) return;
  const matter = $('#project-to').value;
  projectSending = true;
  try {
    const sent = await api('/api/manager', { message: text, about: { project: id, ...(matter ? { matter } : {}) } });
    field.value = '';
    toastSent(sent, false);
    setTimeout(refresh, 300);
  } catch (error) {
    toast(error.message);
  } finally {
    projectSending = false;
  }
}
$('#project-form').addEventListener('submit', event => {
  event.preventDefault();
  sendInProject();
});
// As in the conversation: Enter sends, Shift+Enter starts a new line (on a touch screen, Enter is a new line).
$('#project-message').addEventListener('keydown', event => {
  if (!enterSends(event)) return;
  event.preventDefault();
  sendInProject();
});

/** The project's Missions: a row each, its schedule and its next run (or suspended), opening Missions. */
function drawProjectMissions(id) {
  const { scheduled, manual, suspended } = agenda((state.missions ?? []).filter(m => m.project === id));
  const list = [...scheduled, ...manual, ...suspended];
  const off = suspendedMission;
  const row = m => `<a class="row" data-row href="#missions"><span class="lead">${icon(off(m) ? 'pause' : 'rep')}</span><span class="main"><span class="t">${esc(m.name)}</span><span class="d">${esc([m.schedule, m.description].filter(Boolean).join(' · '))}</span></span><span class="w">${esc(off(m) ? t('Suspended') : m.next ? whenShort(m.next) : '—')}</span></a>`;
  const html = `<div class="sh">${icon('rep')}<h2>${esc(t('Missions'))}</h2><span class="n">${list.length}</span><a class="more" href="#missions">${esc(t('All missions'))}</a></div>${list.length
    ? `<div class="panel flush rows">${list.map(row).join('')}</div>`
    : `<p class="note">${esc(t('No missions in this project. Add one in config/chiefmate.json, or ask the manager.'))}</p>`}`;
  draw('#project-missions', html, html);
}

/** The project's Team: its team lead first, then its crew, each with what it does now; the crew's page for the rest. */
function drawProjectTeam(id) {
  const team = state.teams?.find(x => x.project === id);
  const list = [...(team?.lead ? [{ ...team.lead, isLead: true }] : []), ...(team?.members ?? [])];
  const busy = a => ['working', 'planning', 'reviewing'].includes(a.status);
  const row = a => `<div class="row"><span class="lead">${avatarHtml(a.id, id)}</span><span class="main"><span class="t">${esc(t(a.name))}</span><span class="d">${esc([t(a.title ?? ''), busy(a) && a.run ? t('Now: {task}', { task: a.run }) : ''].filter(Boolean).join(' · '))}</span></span><span class="w">${busy(a) ? stateMark('run', t('Working'), esc) : `<span class="st">${esc(t('Free'))}</span>`}</span></div>`;
  const html = `<div class="sh">${icon('team')}<h2>${esc(t('Team'))}</h2><span class="n">${list.length}</span><a class="more" href="#crew/${encodeURIComponent(id)}">${esc(t('See the crew'))}</a></div>${team?.own ? '' : `<p class="note">${esc(t('No crew of its own: the general crew works on it, and the manager looks after it.'))}</p>`}${list.length ? `<div class="panel flush rows">${list.map(row).join('')}</div>` : ''}`;
  draw('#project-team', html, html);
}

/**
 * The project's work by matter (ui/matters.js): each matter one fold, with its state, what it holds and its tasks by
 * their reference; the most pressing first. A task with a card in Sua vez is in its matter's first group.
 */
function drawProjectMatters(id) {
  const { items, yours, settled, h } = matterContext(id);
  const list = matterList(items, id, yours);
  const mine = items.filter(i => i.project === id && !i.archived && i.status === 'triaged' && settled.has(i.id) && !yours.has(i.id)).length;
  const html = mattersHtml(list, { ...h, settled: mine });
  draw('#project-matters', html, html);
}

/**
 * What a project's matters read of the state (ui/matters.js), for its page and each matter's: its items; the tasks with
 * a card in Sua vez (by its item, or by its run: a run's call, a delivery of the run of a task); the proposals the
 * manager decides (level 1); and each task's line under its title.
 */
function matterContext(id) {
  const needs = needsItems();
  const runs = new Set(needs.map(n => n.run).filter(Boolean));
  const items = planItemsNow();
  const yours = new Set([...needs.map(n => n.item), ...items.filter(i => i.run && runs.has(i.run)).map(i => i.id)].filter(n => n != null));
  // The proposals the manager decides (level 1): among the ideas, "With the manager", never "Waiting for your decision".
  const settled = new Set(decisionsNow().filter(c => c.item != null && managerSettles(c)).map(c => c.item));
  const status = (i, group) => (group !== 'you' && i.status === 'triaged' && settled.has(i.id) ? [t('With the manager'), 'neutral'] : planState(i.status, i));
  // Under each task's title: its status (when its group has several) and who does it; its page has its run, its pull
  // request and the rest. When it changed is the row's right column.
  const row = (i, group) => esc([showsStatus(group) ? status(i, group)[0] : '', i.agent ? agentName(i.agent, i.project) : ''].filter(Boolean).join(', '));
  return { items, yours, settled, h: { t, esc, ref: itemRef, href: i => taskHash(i.id), row, when: relative, project: id } };
}

// ---------- The keys: J and K along the rows, Esc up, ? the keys ----------

/** Where Esc goes from here: a task to its matter (else its project), a matter to its project, a project's tab to its Matters, a project to Projects. */
function upFrom() {
  const task = pageTask();
  if (task != null) {
    const i = planItemsNow().find(x => x.id === task);
    return !i ? '#decisions' : i.matter && i.project ? matterHash(i.project, i.matter) : i.project ? projectHash(i.project) : '#decisions';
  }
  const matter = pageMatter();
  if (matter) return projectHash(matter.project);
  const project = pageProject();
  if (project) return pageTab() === 'overview' ? '#projects' : projectHash(project);
  return null;
}

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  // Not while writing, nor over a dialog, a step's conversation, a live room or the conversation in focus (Esc is theirs).
  if (event.target.closest?.('input, textarea, select, [contenteditable="true"], dialog, details.menu[open]') || document.querySelector('dialog[open]')) return;
  if (agentPanel.run || liveRoomOpen() || focusMode()) return;
  if (event.key === 'j' || event.key === 'k') {
    const rows = [...document.querySelectorAll('.view.active [data-row]')].filter(x => x.offsetParent);
    if (!rows.length) return;
    const at = rows.indexOf(document.activeElement);
    const next = event.key === 'j' ? Math.min(rows.length - 1, at + 1) : Math.max(0, at < 0 ? 0 : at - 1);
    rows[next].focus();
    rows[next].scrollIntoView({ block: 'nearest' });
    event.preventDefault();
  } else if (event.key === 'Escape') {
    const up = upFrom();
    if (up) location.hash = up;
  } else if (event.key === '?') {
    $('#keys-dialog').showModal();
    event.preventDefault();
  }
});

// ---------- A task's page (#task/<id>): what it is, the manager's assessment, its run ----------

// A task's status as the design's mark: what waits for you amber, what runs blue, what waits its turn with a clock.
const TASK_KINDS = { proposed: 'idea', triaged: 'you', approved: 'queue', future: 'idea', todo: 'queue', queued: 'queue', in_progress: 'run', waiting_owner: 'you', done: 'done', discarded: 'off' };

/** Who did something on the board, in words: you, the manager, an agent of the project. */
const byWhom = (who, project) => (!who ? '' : who === 'owner' || who === 'you' ? t('you') : who === 'manager' ? t(member('manager').name) : agentName(who, project));

function drawTaskPage() {
  const id = pageTask();
  const i = planItemsNow().find(x => x.id === id);
  if (!i) {
    const html = `<h1>${esc(t('Task not found: {id}', { id }))}</h1><p class="sub">${esc(t('It is not on the board. Planning has every task.'))}</p>`;
    draw('#task-head', html, html);
    for (const part of ['#task-needs', '#task-main', '#task-side']) draw(part, '', '');
    return;
  }
  const p = state.projects.find(x => x.id === i.project);
  const hue = p ? projectHue(p.id, state.projects) : null;
  if (hue) $('#view-task').style.setProperty('--pc', hue);
  else $('#view-task').style.removeProperty('--pc');
  // Where it is: its project › its matter › its reference.
  const crumb = [
    p ? `${projectTile(p.id)}<a href="${esc(projectHash(p.id))}">${esc(p.name ?? p.id)}</a>` : esc(i.project ?? ''),
    i.matter && p ? `<a href="${esc(matterHash(p.id, i.matter))}">${esc(i.matter)}</a>` : '',
    `<span class="tid">${esc(itemRef(i))}</span>`,
  ].filter(Boolean).join('<span aria-hidden="true">›</span>');
  const settled = i.status === 'triaged' && decisionsNow().some(c => c.item === i.id && managerSettles(c));
  const [word] = settled ? [t('With the manager')] : planState(i.status, i);
  const who = byWhom(i.proposed_by, i.project);
  const marks = [
    stateMark(settled || i.waitsReview ? 'queue' : TASK_KINDS[i.status] ?? 'queue', word, esc),
    `<span class="mi">${i.proposed_by ? avatarHtml(i.proposed_by === 'owner' ? 'owner' : i.proposed_by, i.project, 'sm') : icon('idea')}${esc(who ? t('proposed by {who}, {when}', { who, when: relative(i.created) }) : t('opened {when}', { when: relative(i.created) }))}</span>`,
    approvalWords(i) ? metaItems([['', approvalWords(i), 'info']], esc) : '',
  ].join('');
  const head = `<div class="crumb">${crumb}</div><h1>${esc(i.title)}</h1><div class="mis big">${marks}</div>${boardNote(i)}${workLinks(i.project, { page: 'task', run: i.run })}`;
  draw('#task-head', head, head);
  // Its card in Needs you: by the task, its run or its pull request.
  const cards = decisionsNow().filter(c => !c.standing && !managerSettles(c) && (c.item === i.id || (i.run && c.run === i.run) || (i.pr && c.url === i.pr)));
  cardsIn = i.project;
  const needs = cards.length ? cards.map(decisionCardHtml).join('') : '';
  cardsIn = null;
  if (!draw('#task-needs', JSON.stringify([cards, language()]), needs)) agesNow($('#task-needs'));
  // What it is, and the manager's assessment.
  const decided = i.approved_at ? t('{when}, by {who}', { when: relative(i.approved_at), who: byWhom(i.decided_by, i.project) || t('you') }) : '';
  const kv = [
    i.recommend_note ? [t('Recommendation'), esc(i.recommend_note)] : null,
    i.recommend_risk ? [t('Risk'), esc(i.recommend_risk)] : null,
    // The work its task waits for (--after), before it has a task: then the run says where that work stands.
    i.after?.length && !i.run ? [t('Starts after the work of'), i.after.map(id => `<a href="#log/${encodeURIComponent(id)}">${esc(runTitle(id))}</a>`).join(', ')] : null,
    decided ? [t('Approved'), esc(decided)] : null,
    i.status === 'discarded' ? [t('Discarded'), esc([i.discarded_at ? relative(i.discarded_at) : '', i.discard_reason].filter(Boolean).join(' · '))] : null,
    i.agent ? [t('Who does it'), `${faceChip(i.agent, i.project)}${esc(agentName(i.agent, i.project))}`] : null,
  ].filter(Boolean);
  const main = `${reservationPanel(i)}<section class="part"><div class="sh"><h2>${esc(t('What it is'))}</h2></div><div class="prose">${i.description ? md(i.description) : `<p class="note">${esc(t('No description.'))}</p>`}</div></section>
    ${kv.length ? `<section class="part"><div class="sh"><h2>${esc(t("The manager's assessment"))}</h2></div><dl class="kv">${kv.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl></section>` : ''}
    ${i.proposed_run ? `<p class="note">${icon('idea')}<span>${put(t('Proposed during a run: {link}.'), { link: `<a href="#log/${encodeURIComponent(i.proposed_run)}">${esc(t('See the run'))}</a>` })}</span></p>` : ''}`;
  draw('#task-main', main, main);
  // Its run: going on (its steps' track), in the queue, or ended (its outcome); its pull request.
  const live = i.run ? going().find(r => r.id === i.run) : null;
  const queued = i.run && !live ? (online ? queueOrder() : []).find(r => r.id === i.run) : null;
  const status = live ? 'running' : queued ? 'queued' : i.run_status ?? null;
  const runHead = !i.run ? ''
    : live ? stateMark('run', t('Running since {when}', { when: whenShort(live.started) }), esc)
      : queued ? stateMark('queue', t('In the queue'), esc)
        : status === 'done' ? stateMark('neutral', t('Run ended'), esc)
          : status ? stateMark(runKind(status), runState(status)[0], esc) : '';
  const links = [i.run ? `<a href="#log/${encodeURIComponent(i.run)}">${esc(t('Full report'))}</a>` : '', i.pr ? prLink(i.pr) : ''].filter(Boolean).join('<span aria-hidden="true"> · </span>');
  const side = i.run || i.pr ? `<section class="part"><div class="sh"><h2>${esc(t('Run'))}</h2></div><div class="panel pad"><div class="runhead">${runHead}</div>${live ? runSteps(live) : ''}${links ? `<p class="task-links">${links}</p>` : ''}</div></section>` : '';
  draw('#task-side', side, side);
}

// ---------- A matter's page (#matter/<project>/<name>): its tasks, and its conversation and history ----------

/** Reads the matter's thread again; asked while a reading is under way, once more after it. */
async function refreshMatter() {
  const here = pageMatter();
  if (!here) return;
  if (matterPage.loading) {
    matterPage.again = true;
    return;
  }
  const want = JSON.stringify(here);
  matterPage.loading = true;
  try {
    const data = await api(`/api/matter?project=${encodeURIComponent(here.project)}&matter=${encodeURIComponent(here.matter)}`);
    if (JSON.stringify(pageMatter()) === want) matterPage.data = { ...data, for: want };
  } catch (error) {
    if (JSON.stringify(pageMatter()) === want) matterPage.data = { for: want, error: error.message, events: [] };
  } finally {
    matterPage.loading = false;
  }
  if (matterPage.again) {
    matterPage.again = false;
    return refreshMatter();
  }
  if (currentView() === 'matter' && state) drawMatterPage();
}

/**
 * The matter's page: its project above its name, its state and what it holds; what of it waits for you (its cards,
 * with their buttons); its tasks by group; and its conversation and history, with a field that writes to the manager
 * in this matter's thread. On a phone, its tasks or its conversation, one at a time.
 */
function drawMatterPage() {
  const here = pageMatter();
  if (!here || !state) return;
  const p = state.projects.find(x => x.id === here.project);
  const { items, yours, h } = matterContext(here.project);
  const m = p ? matterList(items, p.id, yours).find(x => x.name && x.key === matterKey(here.matter)) : null;
  const data = matterPage.data?.for === JSON.stringify(here) ? matterPage.data : null;
  const name = m?.name ?? data?.name ?? here.matter;
  const own = m ? Object.values(m.groups).flat() : [];
  // Its cards in Sua vez: by its task, the task's run or its pull request (not the manager's to settle, nor someone else's review).
  const [ids, runs, prs] = [new Set(own.map(i => i.id)), new Set(own.map(i => i.run).filter(Boolean)), new Set(own.map(i => i.pr).filter(Boolean))];
  const mine = c => ids.has(c.item) || (c.run && runs.has(c.run)) || (c.url && prs.has(c.url));
  const cards = decisionsNow().filter(c => !c.standing && !managerSettles(c) && !c.thirdParty && mine(c));
  // Its deliveries to send, in one group as in Sua vez (toSend).
  const sending = decisionsNow().filter(c => !c.standing && toSend(c) && mine(c));
  // Its pull requests someone else reviews, as their cards follow them (read with the thread: "On GitHub").
  const followed = decisionsNow().filter(c => c.thirdParty && mine(c)).map(c => [c.id, c.followUp?.state ?? null]);
  // Read again when what the state says of it changes: a message, the queue, its tasks, its cards.
  const seen = JSON.stringify([here, state.manager.messages.at(-1)?.id ?? null, state.manager.pending?.length ?? 0, own.map(i => [i.id, i.status, i.updated]), [...cards, ...sending].map(c => [c.id, c.rev]), followed]);
  if (seen !== matterPage.seen) {
    matterPage.seen = seen;
    refreshMatter();
  }
  const crumb = p ? `${projectTile(p.id)}<a href="${esc(projectHash(p.id))}">${esc(p.name)}</a>` : esc(here.project);
  const marks = !p ? `<span class="mi">${esc(t('Project not found.'))}</span>`
    : m ? `${matterState(m, h)}${metaItems(matterMarks(m, h), esc)}${m.last ? metaItems([['', t('last activity {when}', { when: relative(m.last) }), 'clock']], esc) : ''}`
      : `<span class="mi">${esc(t('No task of this matter on the board now.'))}</span>`;
  const head = `<div class="crumb matter-crumb">${crumb}<span aria-hidden="true">›</span><span>${esc(t('Matter'))}</span></div><h1 class="matter-title">${esc(name)}</h1><div class="mis big">${marks}</div>`;
  const hue = p ? projectHue(p.id, state.projects) : null;
  if (hue) $('#view-matter').style.setProperty('--pc', hue);
  else $('#view-matter').style.removeProperty('--pc');
  draw('#matter-head', head, head);
  const count = cards.length + sending.length;
  cardsIn = here.project;
  const needs = count ? `<div class="sh you">${icon('flag')}<h2>${esc(t('Needs you'))}</h2><span class="n">${count}</span></div>${cards.map(decisionCardHtml).join('')}${sending.length ? sendGroupHtml({ project: here.project, matter: name, cards: sending }, { inMatter: true }) : ''}` : '';
  cardsIn = null;
  if (!draw('#matter-needs', JSON.stringify([cards, sending, language()]), needs)) agesNow($('#matter-needs'));
  const tasks = m ? `<section class="part"><div class="sh">${icon('check')}<h2>${esc(t('Tasks'))}</h2><span class="n">${own.length}</span></div>${matterGroupsHtml(m, h)}</section>` : '';
  draw('#matter-tasks', tasks, tasks);
  // Its pull requests on GitHub, in a project someone else reviews: what each waits for, the closed ones folded.
  const byId = new Map(items.map(i => [i.id, i]));
  const sent = data?.sent?.length ? matterSentHtml(data.sent, { t, esc, ref: id => (byId.has(id) ? itemRef(byId.get(id)) : ''), reviewer: data.reviewer ?? null, project: here.project, key: matterKey(name) }) : '';
  draw('#matter-github', JSON.stringify([data?.sent, data?.reviewer, language()]), sent);
  // The thread, kept at its end while you read its end.
  const manager = member('manager');
  const th = {
    t, esc, locale: locale(), now: Date.now() + skew, ref: i => taskRef({ ...i, project: here.project }, projectCodes()), href: i => taskHash(i.id), agent: id => agentName(id, here.project),
    manager: t(manager.name), time: clockTime, body: e => md(e.who === 'manager' ? takeMark(e.text).text : e.text), avatar: who => avatarHtml(who, here.project, 'sm'), whole: id => readWholeMessages.has(id),
  };
  // A computer scrolls the thread itself; a phone, the page.
  const [box, page] = [$('#matter-thread'), $('#view-matter')];
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
  const pageAtEnd = page.scrollHeight - page.scrollTop - page.clientHeight < 48;
  const thread = !data ? `<p class="hint">${esc(t('Loading…'))}</p>` : data.error ? `<p class="hint">${esc(data.error)}</p>` : threadHtml(data.events, th);
  if (draw('#matter-thread', JSON.stringify([data?.events, data?.error, language()]), thread) && atEnd) box.scrollTop = box.scrollHeight;
  const to = esc(t('It goes to the manager in the thread {matter}')).replace('{matter}', `<b>${esc(name)}</b>`);
  draw('#matter-to', to, to);
  $('#matter-split').dataset.show = matterPage.show;
  for (const b of document.querySelectorAll('[data-matter-seg]')) b.setAttribute('aria-selected', String(b.dataset.matterSeg === matterPage.show));
  if (phoneQuery.matches && matterPage.show === 'talk' && pageAtEnd) page.scrollTop = page.scrollHeight;
}

/** The thread's end in view: its own scroll on a computer, the page's on a phone (where it is the page's end). */
function matterThreadEnd() {
  $('#matter-thread').scrollTop = $('#matter-thread').scrollHeight;
  if (phoneQuery.matches) $('#view-matter').scrollTop = $('#view-matter').scrollHeight;
}

// A phone's two parts of the page: its tasks, or its conversation (from its end).
document.addEventListener('click', event => {
  const b = event.target.closest?.('[data-matter-seg]');
  if (!b) return;
  matterPage.show = b.dataset.matterSeg === 'talk' ? 'talk' : 'tasks';
  drawMatterPage();
  if (matterPage.show === 'talk') matterThreadEnd();
});

let matterSending = false;
/** What you write on a matter's page goes to the manager with the matter (src/matters.mjs, "about"). */
async function sendInMatter() {
  const here = pageMatter();
  const field = $('#matter-message');
  const text = field.value.trim();
  if (!here || !text || matterSending) return;
  const data = matterPage.data?.for === JSON.stringify(here) ? matterPage.data : null;
  matterSending = true;
  try {
    const sent = await api('/api/manager', { message: text, about: { project: here.project, matter: data?.name || here.matter } });
    field.value = '';
    toastSent(sent, false);
    matterPage.seen = ''; // the thread is read again with it
    matterThreadEnd();
    setTimeout(refresh, 300);
  } catch (error) {
    toast(error.message);
  } finally {
    matterSending = false;
  }
}
$('#matter-form').addEventListener('submit', event => {
  event.preventDefault();
  sendInMatter();
});
// As in the conversation: Enter sends, Shift+Enter starts a new line (on a touch screen, Enter is a new line).
$('#matter-message').addEventListener('keydown', event => {
  if (!enterSends(event)) return;
  event.preventDefault();
  sendInMatter();
});

/** The thread a message of the conversation belongs to: its project, and its matter, linked to their page. */
function aboutTag(about) {
  if (!about?.project) return '';
  const name = projectName(about.project);
  return about.matter
    ? `<a class="msg-about lab" href="${esc(matterHash(about.project, about.matter))}" title="${esc(`${name} › ${about.matter}`)}">${projectTile(about.project, 'sm')}${esc(about.matter)}</a>`
    : `<a class="msg-about lab" href="${esc(projectHash(about.project))}">${projectTile(about.project, 'sm')}${esc(name)}</a>`;
}

// An open item's next step, by its status (the same the agent in charge reads, NEXT_STEP in src/charge.mjs); one
// waiting on a pull request someone else reviews ("waitsReview"), that review.
const nextStep = (status, item = null) => (status === 'waiting_owner' && item?.waitsReview ? t('Next: someone else reviews its pull request; it closes by itself once merged') : {
  proposed: t('Next: the manager triages it'), triaged: t('Next: you decide'), approved: t('Next: the crew takes it in its turn'), future: t('Next: nothing for now'),
  todo: item?.claim ? maintenanceStage(item.claim.stage) : t('Next: not started yet'), queued: t('Next: its run starts'), in_progress: t('Next: its run ends with a delivery'), waiting_owner: t('Next: you approve or act'),
}[status] ?? '');

/**
 * Under the cards, one fold: the project's open matters as the agent in charge reads them (the deliveries waiting for
 * you, the board's open items, the runs of the week and the live sessions), its summary naming what there is.
 */
function drawProjectOpen(id, info) {
  const m = info && !info.error ? info.open : null;
  if (!m) return draw('#project-open', '', '');
  // A delivery someone else reviews, once sent, waits for them (byOther, src/charge.mjs), never for you.
  const mine = m.deliveries.filter(d => !d.byOther && !d.withManager);
  const managed = m.deliveries.filter(d => !d.byOther && d.withManager);
  const theirs = m.deliveries.filter(d => d.byOther);
  const stale = mine.filter(d => d.stale).length;
  // The summary line names only what there is.
  const parts = [
    managed.length ? t('{count} with the manager', { count: managed.length }) : '',
    mine.length ? t('{count} {count:delivery|deliveries} waiting for you', { count: mine.length }) + (stale ? ` (${t('{count} stalled', { count: stale })})` : '') : '',
    theirs.length ? t('{count} {count:delivery|deliveries} waiting for a third-party review', { count: theirs.length }) : '',
    m.plan.length ? t('{count} open {count:item|items}', { count: m.plan.length }) : '',
    m.recent.length ? t('{count} {count:run|runs} in the last 7 days', { count: m.recent.length }) : '',
    m.sessions.length ? t('{count} live {count:session|sessions}', { count: m.sessions.length }) : '',
  ].filter(Boolean);
  const row = (main, hints, side = '') => `<div class="charge-request"><div class="charge-request-main"><span class="primary">${main}</span>${hints.filter(Boolean).map(h => `<span class="hint">${h}</span>`).join('')}</div><div class="charge-request-state">${side}</div></div>`;
  const runLink = (run, label) => `<a href="#log" data-select="${esc(run)}">${esc(label)}</a>`;
  const group = (title, rows) => (rows.length ? `<div class="label">${esc(title)}</div><div class="charge-requests">${rows.join('')}</div>` : '');
  const delivery = d => row(esc(d.title), [
    esc(d.summary), `${d.pullRequest ? prLink(d.pullRequest) : `<code>${esc(d.branch ?? '')}</code>`} · ${esc(t('waiting for {time}', { time: elapsed(d.ended) }))} · ${runLink(d.run, t('Reports'))}`,
  ], d.withManager ? stateHtml([t('With the manager'), 'info']) : d.byOther ? stateHtml([t('Waiting for a third-party review'), 'info']) : d.stale ? stateHtml([t('Stalled'), 'warn']) : stateHtml([t('Waiting for you'), 'accent']));
  const deliveries = mine.map(delivery);
  const reviewing = theirs.map(delivery);
  const plan = m.plan.map(i => row(esc(`${itemRef({ id: i.id, project: id })} ${i.title}`), [esc(i.withManager ? t('With the manager') : nextStep(i.status, i)), esc(i.note)], stateHtml(planState(i.status, i))));
  const recent = m.recent.map(r => row(esc(r.title), [esc(r.outcome), `${esc(relative(r.ended))} · ${runLink(r.run, t('Reports'))}`],
    stateHtml(r.merged ? [t('Merged'), 'ok'] : r.discarded ? [t('Discarded'), 'neutral'] : runState(r.status))));
  const sessions = m.sessions.map(s => row(esc(s.name), [esc(`${toolName(s.tool)} · ${s.mode === 'app' ? t('in the app') : t('in a window')} · ${relative(s.started)}`)]));
  const empty = !managed.length && !deliveries.length && !reviewing.length && !plan.length && !recent.length && !sessions.length;
  const html = empty ? '' : `<details class="fold open-matters" data-keep-open="open-matters-${esc(id)}"><summary>${icon('clock')}<span>${esc(t('Details'))}, ${esc(parts.join(', '))}</span></summary><div class="panel pad">
      ${group(t('Deliveries waiting for you'), deliveries)}${group(t('With the manager'), managed.map(delivery))}${group(t('Deliveries waiting for a third-party review'), reviewing)}${group(t('Open items on the board'), plan)}${group(t('Runs of the last 7 days'), recent)}${group(t('Live sessions'), sessions)}
      <p class="hint">${esc(t('The agent in charge reads the same summary at every message.'))}</p></div></details>`;
  // Drawn again only when what it shows changes; opened, it stays open.
  draw('#project-open', html, html);
}

function drawProjectFacts(info) {
  if (!info || info.error) return draw('#project-facts', '', '');
  const link = url => (/^https?:\/\//.test(url ?? '') ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>` : esc(url ?? '—'));
  const from = info.mainBranch === 'current' ? t('from the branch checked out in your clone') : info.mainBranch ? t('from {branch}', { branch: info.mainBranch }) : '';
  const delivery = info.deliver === 'local' ? t('Local: a branch handed to your clone, nothing goes to GitHub') : t('A pull request for you to approve');
  const html = `<div class="panel"><dl class="facts project-facts">
      <dt>${esc(t('Local folder'))}</dt><dd>${info.clone ? `<code>${esc(info.clone)}</code>` : esc(t('No clone of yours on this computer: set "local_clone" in its settings.'))}</dd>
      <dt>${esc(t('Current branch'))}</dt><dd>${info.branch ? `<code>${esc(info.branch === 'HEAD' ? t('no branch (detached)') : info.branch)}</code>` : '—'}</dd>
      <dt>${esc(t('Delivery'))}</dt><dd>${esc([delivery, from].filter(Boolean).join(', '))}</dd>
      <dt>${esc(t('Repository'))}</dt><dd>${link(info.repository)}</dd>
      ${info.site ? `<dt>${esc(t('Site'))}</dt><dd>${link(info.site)}</dd>` : ''}
      ${info.docs ? `<dt>${esc(t('Personal documentation'))}</dt><dd><code>${esc(info.docs)}</code></dd>` : ''}
      <dt>${esc(t('Development environment'))}</dt><dd>${info.devStart ? `<code>${esc(info.devStart)}</code>` : esc(t('None: set "dev_start" in its settings to start it from here.'))}</dd>
    </dl></div>`;
  draw('#project-facts', html, html);
}

/** The project's runs going on (a click opens the agent's panel) and its runs in the queue. */
function drawProjectRuns(id) {
  const runs = going().filter(a => a.project === id);
  const queue = online ? queueOrder().filter(r => r.project === id) : [];
  const live = runs.map(a => `<div class="project-run"${a.agent ? opensPanel(a.id) : ''}>
      ${face(a.agent ? member(a.agent, a.project) : member('manager'), a.agent ? faceState(member(a.agent, a.project)) : 'working', 44)}
      <div style="min-width:0"><div class="name">${esc(a.title)}</div><div class="hint">${esc(stepLine(a))} · ${ticking(a.started)}</div>${a.agent && a.speech?.now ? speechBubble({ run: a, line: a.speech.now, quiet: false }) : a.doing ? `<div class="hint">${esc(t('Now: {what}', { what: a.doing }))}</div>` : ''}</div>
      <button type="button" class="button danger small" data-cancel="${esc(a.id)}">${esc(t('Cancel run'))}</button>
    </div>`);
  // Each with its place in the whole queue, what holds it and why, and the controls (▲ ▼ within the project's runs).
  const all = online ? queueOrder() : [];
  const waiting = queue.map((r, i) => `<div class="project-run queued-run"${r.hold ? ` data-held="${r.hold.doNow ? 'do-now' : r.hold.by}"` : ''}>
      <span class="num queue-place" title="${esc(t('Place in the queue'))}">${all.indexOf(r) + 1}</span>
      <div style="min-width:0"><div class="name" title="${esc(r.summary ?? '')}">${queueTags(r)}${esc(r.title)}</div><div class="hint">${stateHtml(runLabel(r))}${r.notBefore && new Date(r.notBefore).getTime() > Date.now() + skew ? ` · ${esc(t('not before {when}', { when: shortDate(r.notBefore) }))}` : ''}</div>${r.hold ? `<div class="queue-why">${esc(holdWhy(r.hold))}</div>` : ''}${r.waitsForCopy ? `<div class="queue-why">${esc(copyWhy(r))}</div>` : ''}${waitLinks(r.waitsAfter)}${r.accountHold ? `<div class="queue-why">${esc(accountHoldWhy(r.accountHold))}</div>` : ''}${passLine(r, 'div')}${frontLine(r, state.fronts, { t, esc, tag: 'div', withTag: false })}</div>
      <div class="queue-actions">${queueControls(r, { prev: queue[i - 1], next: queue[i + 1], list: all, key: 'project' })}</div>
    </div>`);
  const html = `<div class="panel">
      <div class="label">${esc(t('Running now'))}</div>${live.join('') || `<div class="hint">${esc(t('Nothing running for this project.'))}</div>`}
      <div class="label" style="margin-top:16px">${esc(t('Queue'))}</div>${waiting.join('') || `<div class="hint">${esc(t('Nothing in the queue for this project.'))}</div>`}
    </div>`;
  const signature = [online, runs.map(a => [a.id, a.title, a.step, a.agent, a.status, a.doing, a.speech?.now, member(a.agent ?? 'manager', a.project).status]),
    queue.map(r => [r.id, r.title, r.summary, r.status, r.notBefore, r.needsYou, all.indexOf(r), r.hold, r.first, r.keepsCopy, r.doNow, r.pastLimits, r.accountHold, r.waitsForCopy, r.copyOf, r.shelved, r.waitsAfter]), frontsKey(queue, state.fronts)];
  if (draw('#project-runs', JSON.stringify(signature), html)) restoreQueueFocus();
}

/** The project's latest runs, each with its result, who reviewed it and a link to its reports in the Log. */
function drawProjectHistory(info) {
  const list = info?.history ?? [];
  const rows = list.map(r => `<tr>
      <td class="num">${shortDate(r.created)}</td>
      <td><span class="primary">${esc(r.title)}</span>${summaryLine(r)}<span class="secondary">${esc(resultLine(r) || r.outcome?.change || r.result || r.note || '')}</span></td>
      <td>${stateHtml(historyLabel(r))}</td>
      <td class="reviewed-by" data-th="${esc(t('Reviewed by'))}">${r.reviewedBy?.agent ? face(member(r.reviewedBy.agent, r.project), 'still', 20) : ''} ${esc(reviewerText(r))}</td>
      <td class="num">${r.started ? esc(elapsed(r.started, r.ended ?? Date.now())) : '—'}</td>
      <td class="row-actions"><div class="plan-actions">${r.pullRequest ? prLink(r.pullRequest) : ''}<a href="#log" class="button secondary small" data-select="${esc(r.id)}">${esc(t('Reports'))}</a></div></td>
    </tr>`);
  const html = info && !info.error
    ? `<h2 class="section-title">${esc(t('Recent history'))}</h2>${rows.length
      ? `<table class="table"><thead><tr><th>${esc(t('Date'))}</th><th>${esc(t('Run'))}</th><th>${esc(t('Status'))}</th><th>${esc(t('Reviewed by'))}</th><th>${esc(t('Time'))}</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table>`
      : `<div class="empty">${esc(t('No runs of this project yet.'))}</div>`}`
    : '';
  draw('#project-history', JSON.stringify([list.map(r => [r.id, r.status, r.ended, r.pullRequest, r.needsYou, r.result, r.reviewedBy, historyLabel(r), resultLine(r)]), !!info && !info.error, language()]), html);
}

// ---------- A project's Context tab ----------

// What the tab read (GET /api/project/<id>/context), the member shown and the preview of the changes being written.
const projectContext = { id: null, data: null, loading: false, error: null, member: null, preview: null, busy: false, ticket: 0 };

async function openProjectContext(id) {
  if (projectContext.id !== id) Object.assign(projectContext, { id, data: null, error: null, member: null, preview: null });
  else if (projectContext.loading) return;
  // Only the latest reading counts (another project may have been opened meanwhile).
  const ticket = ++projectContext.ticket;
  projectContext.loading = true;
  drawProjectContext();
  try {
    const data = await api(`/api/project/${encodeURIComponent(id)}/context`);
    if (projectContext.ticket === ticket) Object.assign(projectContext, { data, error: null, preview: null });
  } catch (error) {
    if (projectContext.ticket === ticket) projectContext.error = error.message;
  } finally {
    if (projectContext.ticket === ticket) projectContext.loading = false;
  }
  if (projectContext.ticket !== ticket) return;
  if (!projectContext.data?.members.some(m => m.id === projectContext.member)) projectContext.member = projectContext.data?.members[0]?.id ?? null;
  drawProjectContext();
}

const tokenCount = n => t('~{count} tokens', { count: Number(n ?? 0).toLocaleString(locale()) });

function contextPartTitle(key) {
  switch (key) {
    case 'agent': return t("The agent's instructions");
    case 'installation': return t('Notes for this installation');
    case 'project-member': return t("Notes for this project's crew");
    case 'agent-identity': return t('Who the agent is (name and specialty)');
    case 'agent-own': return t("The agent's own instructions");
    case 'agent-memory': return t('Its memory: craft, pitfalls and fronts of work');
    case 'decisions': return t('Your decisions');
    case 'lead-role': return t("The team lead's role");
    case 'lead-notes': return t('Notes for the team lead');
    case 'header': return t('The run and the task');
    case 'additions': return t('Added by the manager');
    case 'memory': return t("The project's technical notes");
    case 'lead': return t('How the team lead reviews');
    case 'playbook': return t("The mission's playbook");
    case 'builder': return t('Project instructions (prompt builder)');
    case 'notes': return t("The project's notes");
    case 'agent-notes': return t("The project's notes for this member");
    case 'libraries': return t('Libraries and personal documentation');
    case 'review': return t('The final review');
    case 'lead-review': return t("The team lead's plan and opinion");
    case 'reports': return t('The reports of the steps before');
    case 'rules': return t("Chiefmate's rules for the crew");
    case 'tool': return t('The tool it runs on');
    default: return key;
  }
}

function blockHow(b) {
  const condition = b.condition ?? '';
  switch (b.how) {
    case 'chosen':
      if (b.role === 'project block') return t("chosen: the project's block");
      if (b.role === 'environment') return t('chosen: the environment');
      if (b.role === 'module') return t('chosen: a module of the project');
      if (b.role === 'profile') return t("chosen: in the session's profile");
      return t('chosen');
    case 'include-with': return t('by "include with": {condition}', { condition });
    case 'tags': return t('by a shared tag: {condition}', { condition });
    case 'requires': return t('by "requires": {condition}', { condition });
    default: return t('always');
  }
}

function fileKindLabel(kind) {
  switch (kind) {
    case 'start': return t('loaded at the start');
    case 'folder': return t('loaded when it works in that folder');
    case 'agents': return t('not loaded by Claude Code by itself (Codex reads it)');
    case 'settings': return t('settings of the repository');
    case 'ignored': return t('ignored (--strict-mcp-config)');
    default: return t('available to the agent');
  }
}

function memberRoleLabel(m) {
  if (m.kind === 'lead') return t('Team lead: first review of every run');
  if (m.kind === 'manager') return t('Manager: final review');
  return m.base && m.base !== m.id ? t('Crew member, based on {base}', { base: agentName(m.base) }) : t('Crew member');
}

/** A part of the context: its title, its source and its size; opened, its text. */
const contextPart = (title, source, tokens, body, extra = '') => `<details class="context-part">
    <summary><span class="context-part-title">${esc(title)}</span><code class="context-source">${esc(source ?? '')}</code><span class="num">${tokens == null ? '' : tokenCount(tokens)}</span></summary>
    ${extra}${body ? `<pre class="context-text">${esc(body)}</pre>` : ''}
  </details>`;

const contextBlocks = blocks => blocks?.length
  ? `<table class="table inner context-blocks"><thead><tr><th>${esc(t('Block'))}</th><th>${esc(t('How it came in'))}</th><th>${esc(t('Size'))}</th></tr></thead><tbody>${blocks.map(b => `<tr>
      <td><span class="primary">${esc(b.name)}</span><span class="secondary">${esc(b.section)}</span></td>
      <td>${esc(blockHow(b))}${b.adapted ? `<span class="secondary">${esc(t("{count} {count:line|lines} adapted to the crew's rules", { count: b.adapted }))}</span>` : ''}</td>
      <td class="num">${tokenCount(b.tokens)}</td></tr>`).join('')}</tbody></table>`
  : '';

const diffLines = (removed = [], added = [], max = 60) => {
  const lines = [...removed.map(l => `<span class="del">- ${esc(l)}</span>`), ...added.map(l => `<span class="add">+ ${esc(l)}</span>`)];
  if (!lines.length) return '';
  return `<pre class="context-diff">${lines.slice(0, max).join('\n')}${lines.length > max ? `\n${esc(t('… and {count} more {count:line|lines}', { count: lines.length - max }))}` : ''}</pre>`;
};

function contextChangeLabel(c) {
  const status = c.status === 'added' ? t('new') : c.status === 'removed' ? t('gone') : t('changed');
  switch (c.what) {
    case 'model': return t('Model and effort: {before} → {after}', { before: c.before || '—', after: c.after || '—' });
    case 'system': return t('System prompt: {status}', { status });
    case 'section': return t('Section "{name}": {status}', { name: c.name, status });
    case 'blocks': return t('Blocks of the prompt builder: {status}', { status });
    case 'folders': return t('Folders allowed: {status}', { status });
    case 'tools': return t('Tools allowed: {status}', { status });
    case 'denied': return t('Tools and paths denied: {status}', { status });
    case 'mcp': return t('External tools (MCP): {status}', { status });
    case 'files': return t("The repository's instruction files: {status}", { status });
    default: return `${c.what}: ${status}`;
  }
}

function contextDiffHtml(diff) {
  if (!diff) return `<p class="hint">${esc(t('No context recorded for this member in this project yet: the comparison starts with its next run.'))}</p>`;
  const head = `<p class="hint">${esc(t('Compared with what step {step} of "{title}" received ({when}).', { step: diff.step, title: diff.title, when: shortDate(diff.at) }))} <a href="#log" data-select="${esc(diff.run)}">${esc(t('Reports'))}</a>${diff.written ? ` · ${esc(t('That run had a prompt written in the prompt builder.'))}` : ''}${diff.modules?.length ? ` · ${esc(t('That run had extra modules: {list}', { list: diff.modules.join(', ') }))}` : ''}</p>`;
  if (!diff.changes.length) return `${head}${stateHtml([t('Nothing changed since then.'), 'ok'])}`;
  const items = diff.changes.map(c => {
    const lists = c.what !== 'section' && c.what !== 'system' && (c.added || c.removed) ? diffLines(c.removed, c.added) : '';
    const lines = c.what === 'section' || c.what === 'system' ? (c.status === 'changed' ? diffLines(c.removed, c.added) : `<span class="hint">${esc(tokenCount(c.tokens))}</span>`) : '';
    return `<li><span class="${c.status === 'removed' ? 'state state-error' : c.status === 'added' ? 'state state-ok' : 'state state-warn'}">${esc(contextChangeLabel(c))}</span>${lists}${lines}</li>`;
  });
  return `${head}<ul class="context-changes">${items.join('')}</ul>`;
}

// The map at the top of a member's context (CH-787): what reaches it, in four groups and in plain words, each part with
// its size and who changes it. The parts are those of the detail below (the system prompt, the repository's files read
// at the start, the first message), sorted by what they are rather than by where they go.
const MAP_RULES = ['agent', 'installation', 'agent-identity', 'agent-own', 'project-member', 'lead-role', 'lead-notes', 'notes', 'agent-notes', 'builder', 'rules', 'lead'];
const MAP_ACCESS = ['libraries', 'tool'];

/** A part of the map, in plain words: [name, who changes it]. */
function mapPart(key) {
  switch (key) {
    case 'agent': return [t('Its role (the manual of Chiefmate)'), t('Chiefmate, by a pull request')];
    case 'installation': return [t('Your rules for it, in every project'), t('you, in System (or the manager, saying why)')];
    case 'agent-identity': return [t('Who it is in the crew'), t("Chiefmate, from the crew's settings")];
    case 'agent-own': return [t('Its own instructions'), t('you, in Crew')];
    case 'project-member': return [t('Your notes for it in this project'), t('you, below')];
    case 'lead-role': return [t("The team lead's role"), t('Chiefmate, by a pull request')];
    case 'lead-notes': return [t('Your notes for the team lead'), t('you, below')];
    case 'notes': return [t("The project's notes"), t('you, below (or the manager, saying why)')];
    case 'agent-notes': return [t("The project's notes for it"), t('you, below')];
    case 'builder': return [t("The prompt builder's blocks"), t('you, in the prompt builder')];
    case 'rules': return [t('How the crew works (reports, commits, limits)'), t('Chiefmate, by a pull request')];
    case 'lead': return [t('How the team lead plans and reviews'), t('Chiefmate, by a pull request')];
    case 'repository': return [t("The repository's own instruction files"), t('whoever changes the repository')];
    case 'decisions': return [t('1. Your decisions'), t('the agents and the manager write them down, with your words')];
    case 'memory': return [t("2. The project's technical notes"), t('the agents and the manager')];
    case 'lessons': return [t('Lessons: what reviews and you corrected'), t('Chiefmate; the manager and you')];
    case 'craft': return [t('3. Its craft, in every project'), t('the agent itself')];
    case 'pitfalls': return [t('4. Its pitfalls in this project'), t('the agent itself')];
    case 'now': return [t('5. Its fronts of work in this project'), t('the agent itself')];
    case 'header': return [t('The task: what to do now'), t('you or the manager, when the task is given')];
    case 'additions': return [t('What the manager added'), t('the manager')];
    case 'playbook': return [t("The mission's playbook"), t('you, in the mission')];
    case 'review': return [t('What to review'), t('Chiefmate')];
    case 'lead-review': return [t("The team lead's plan and opinion"), t('the team lead')];
    case 'reports': return [t('The reports of the steps before'), t('the steps before')];
    case 'libraries': return [t('Documentation and libraries it may read'), t("you, in the project's settings")];
    case 'tool': return [t('The tool it runs on'), t('Chiefmate')];
    default: return [contextPartTitle(key), ''];
  }
}

function contextMapHtml(m) {
  const item = (key, tokens) => {
    const [name, who] = mapPart(key);
    return `<li><span class="context-map-name">${esc(name)}</span><span class="num">${tokens == null ? '' : tokenCount(tokens)}</span>${who ? `<span class="context-map-who">${esc(t('changed by {who}', { who }))}</span>` : ''}</li>`;
  };
  const parts = [...m.system, ...m.prompt];
  const sizeOf = key => parts.filter(p => p.key === key).reduce((n, p) => n + p.tokens, 0);
  const repo = m.repository.files.filter(f => f.kind === 'start').reduce((n, f) => n + f.tokens, 0);
  const rules = [...MAP_RULES.filter(k => parts.some(p => p.key === k)).map(k => item(k, sizeOf(k))), ...(repo ? [item('repository', repo)] : [])];
  const memory = (m.memory ?? []).map(d => item(d.key === 'notes' ? 'memory' : d.key, d.tokens));
  const memoryKeys = ['decisions', 'memory', 'agent-memory'];
  const task = [...new Set(m.prompt.map(p => p.key))].filter(k => !MAP_RULES.includes(k) && !MAP_ACCESS.includes(k) && !memoryKeys.includes(k)).map(k => item(k, sizeOf(k)));
  const access = [...MAP_ACCESS.filter(k => parts.some(p => p.key === k)).map(k => item(k, sizeOf(k)))];
  const list = items => (items.length ? `<ul>${items.join('')}</ul>` : '');
  const group = (title, what, items, extra = '') => `<div class="context-map-group"><div class="label">${esc(title)}</div><p class="hint">${esc(what)}</p>${list(items) || (extra ? '' : `<ul><li class="hint">${esc(t('None.'))}</li></ul>`)}${extra}</div>`;
  const a = m.access;
  const where = `<p class="hint">${esc(t('Works in {path}; {folders} more {folders:folder|folders} allowed; {tools}.', {
    path: a.workingCopy, folders: a.addDirs.length, tools: a.tools.length ? t('{count} {count:tool|tools} allowed', { count: a.tools.length }) : t("the agent's usual tools"),
  }))}</p>`;
  return `<div class="context-map">
      <div class="context-map-groups">
        ${group(t('Its rules'), t('What it keeps in mind from start to end of the work.'), rules)}
        ${group(t('Its memory'), t('What it knows from earlier work: five drawers, each whole, nothing cut.'), memory)}
        ${group(t('The work order'), t('What to do now: the first message of the step.'), task)}
        ${group(t('Where it works'), t('The folders and tools it may use.'), access, where)}
      </div>
      <p class="hint context-map-live">${esc(t('In a live session ("Work now"), its rules and memory go in the instructions Claude Code keeps for the whole conversation, after a summary of it too; the first message brings where the project stands and what was left open.'))}</p>
    </div>`;
}

function contextMemberHtml(m) {
  const repo = m.repository;
  const repoItems = !repo.exists
    ? `<p class="hint">${esc(t('The working copy ({path}) is created on the first run: no file read yet.', { path: repo.dir }))}</p>`
    : !repo.files.length
      ? `<p class="hint">${esc(t('None.'))}</p>`
      : repo.files.map(f => (f.text != null ? contextPart(f.file, fileKindLabel(f.kind), f.tokens, f.text) : `<div class="context-row"><code>${esc(f.file)}</code><span class="hint">${esc(fileKindLabel(f.kind))}</span></div>`)).join('');
  const prompt = m.prompt.map(p => {
    let extra = '';
    if (p.key === 'builder') {
      extra = contextBlocks(p.blocks)
        + (p.off?.length ? `<p class="hint">${esc(t('Turned off for this project: {list}', { list: p.off.join(', ') }))}</p>` : '')
        + (p.missing ?? []).map(x => `<p class="state state-warn">${esc(t('Not found: {what}', { what: x }))}</p>`).join('')
        + (p.unresolved?.length ? `<p class="state state-warn">${esc(t('Variables left unfilled: {list}', { list: p.unresolved.map(v => `{${v}}`).join(', ') }))}</p>` : '');
    }
    return contextPart(contextPartTitle(p.key), p.source, p.tokens, p.text, extra);
  }).join('');
  const a = m.access;
  const list = items => (items.length ? items.map(x => `<code>${esc(x)}</code>`).join(' ') : '—');
  return `<div class="panel context-member">
      <div class="section-head"><h3>${esc(t(m.name))} <span class="hint">${esc(memberRoleLabel(m))}</span></h3><span class="num">${esc(t('Total: {tokens}', { tokens: tokenCount(m.tokens.total) }))}</span></div>
      ${contextMapHtml(m)}
      <div class="label context-detail-label">${esc(t('The text of each part, as it is sent'))}</div>
      <div class="context-heading"><span>${esc(t("1. System prompt, added to Claude Code's own"))}</span><span class="num">${tokenCount(m.tokens.system)}</span></div>
      ${m.system.map(p => contextPart(contextPartTitle(p.key), p.source, p.tokens, p.text)).join('')}
      <div class="context-heading"><span>${esc(t("2. The repository's instruction files"))}</span><span class="num">${esc(t('{tokens} at the start', { tokens: tokenCount(m.tokens.repository) }))}</span></div>
      ${repoItems}
      <div class="context-heading"><span>${esc(t('3. First message'))}</span><span class="num">${tokenCount(m.tokens.prompt)}</span></div>
      ${prompt}
      <div class="context-heading"><span>${esc(t('4. Model, folders, tools and external tools'))}</span></div>
      <dl class="facts project-facts">
        <dt>${esc(t('Model'))}</dt><dd>${m.tool && m.tool !== 'claude' ? `${toolBadge(m)} ` : ''}${esc(m.model ? shortModel(m.model) : '—')}${m.effort ? ` · ${esc(t('effort {effort}', { effort: m.effort }))}` : ''} · ${esc(t('up to {minutes} min per step', { minutes: m.maxMinutes }))}</dd>
        <dt>${esc(t('Working copy'))}</dt><dd><code>${esc(a.workingCopy)}</code></dd>
        <dt>${esc(t('Folders allowed'))}</dt><dd>${list(a.addDirs)}</dd>
        <dt>${esc(t('Paths denied'))}</dt><dd><details><summary>${esc(t('{count} {count:rule|rules}', { count: a.deniedPaths.length }))}</summary><pre class="context-text">${esc(a.deniedPaths.join('\n'))}</pre></details></dd>
        <dt>${esc(t('Tools allowed'))}</dt><dd>${a.tools.length ? list(a.tools) : esc(t("the agent's defaults"))}</dd>
        <dt>${esc(t('Tools denied'))}</dt><dd>${list(a.deniedTools)}</dd>
        <dt>${esc(t('External tools (MCP)'))}</dt><dd>${list(a.mcp)}${a.mcpUnknown.length ? ` <span class="state state-warn">${esc(t('released but not configured: {list}', { list: a.mcpUnknown.join(', ') }))}</span>` : ''}</dd>
      </dl>
      <div class="context-heading"><span>${esc(t('5. Since the last run'))}</span></div>
      ${contextDiffHtml(m.diff)}
    </div>`;
}

function contextSummaryHtml(d) {
  const rows = d.members.map(m => `<tr class="clickable${m.id === projectContext.member ? ' selected' : ''}" data-context-member="${esc(m.id)}">
      <td><span class="primary">${esc(t(m.name))}</span><span class="secondary">${esc(memberRoleLabel(m))}</span></td>
      <td class="num" data-th="${esc(t('System prompt'))}">${tokenCount(m.tokens.system)}</td><td class="num" data-th="${esc(t('Repository'))}">${tokenCount(m.tokens.repository)}</td><td class="num" data-th="${esc(t('First message'))}">${tokenCount(m.tokens.prompt)}</td>
      <td class="num" data-th="${esc(t('Total'))}"><strong>${tokenCount(m.tokens.total)}</strong></td>
      <td>${m.diff ? (m.diff.changes.length ? stateHtml([t('{count} {count:change|changes}', { count: m.diff.changes.length }), 'warn']) : stateHtml([t('as in the last run'), 'ok'])) : `<span class="hint">${esc(t('no run yet'))}</span>`}</td>
    </tr>`);
  return `<table class="table"><thead><tr><th>${esc(t('Who works on the project'))}</th><th>${esc(t('System prompt'))}</th><th>${esc(t('Repository'))}</th><th>${esc(t('First message'))}</th><th>${esc(t('Total'))}</th><th>${esc(t('Since the last run'))}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

function contextBuilderLine(b) {
  if (b.used) return stateHtml([t('Prompt builder: block "{block}"{environment}', { block: b.block, environment: b.environment ? t(', environment "{name}"', { name: b.environment }) : '' }), 'ok']);
  if (b.error) return stateHtml([t("Couldn't read the prompt builder: {error}", { error: b.error }), 'error']);
  const why = !b.configured ? t('no document configured ("prompt_builder.file")') : !b.exists ? t('no copy of it on this computer') : t('no "prompt_block" for this project');
  return stateHtml([t("Prompt builder not used ({why}): the project's notes go instead", { why }), 'neutral']);
}

function contextSessionsHtml(sessions) {
  if (!sessions.length) return `<div class="empty">${esc(t('No live session profile for this project.'))}</div>`;
  return sessions.map(s => {
    if (s.error) return `<div class="context-row"><span class="primary">${esc(s.name)}</span><span class="state state-warn">${esc(s.error)}</span></div>`;
    const files = (s.repository?.files ?? []).filter(f => f.kind === 'start');
    const extra = contextBlocks(s.blocks)
      + (files.length ? `<p class="hint">${esc(t('Claude Code also loads at the start: {list}', { list: files.map(f => `${f.file} (${tokenCount(f.tokens)})`).join(', ') }))}</p>` : '')
      + (s.missing ?? []).map(x => `<p class="state state-warn">${esc(t('Not found: {what}', { what: x }))}</p>`).join('');
    return contextPart(`${s.name}`, `${toolName(s.tool)} · ${s.cwd}`, s.text == null ? null : s.tokens, s.text ?? t('No first message: the profile names no blocks of the prompt builder.'), extra);
  }).join('');
}

function extraScopeLabel(scope) {
  if (scope === 'lead') return t("The team lead's extra instructions, in this project");
  if (scope === 'project') return t("Extra instructions for this member, in this project's crew");
  if (scope === 'agent') return t('Its own instructions, in every project it works in');
  return t('Extra instructions for this agent in every project of this installation');
}

function contextFormHtml(d) {
  const b = d.builder;
  const options = b.options;
  const blocks = options
    ? `<div class="context-options">
        <fieldset><legend>${esc(t('Optional modules of the prompt builder'))}</legend>${options.modules.map(o => `<label class="option"><input type="checkbox" name="module" value="${esc(o.name)}"${o.on ? ' checked' : ''}> ${esc(o.name)} <span class="hint">${esc(o.section)}</span></label>`).join('') || `<p class="hint">${esc(t('None in the document.'))}</p>`}</fieldset>
        <fieldset><legend>${esc(t('Automatic blocks'))}</legend>${options.automatic.map(o => `<label class="option"><input type="checkbox" name="automatic" value="${esc(o.name)}"${o.off ? '' : ' checked'}> ${esc(o.name)} <span class="hint">${esc(o.off ? t('turned off for this project') : o.active ? t('comes in now') : t("doesn't come in with this choice"))}</span></label>`).join('') || `<p class="hint">${esc(t('None in the document.'))}</p>`}</fieldset>
      </div>`
    : `<p class="hint">${esc(t("The prompt builder's blocks can be turned on or off here once the project has a block in it (\"prompt_block\") and the document has a copy on this computer."))}</p>`;
  const members = d.members.map(m => {
    const extra = d.settings.extra[m.id] ?? { text: '', scope: 'installation' };
    return `<details class="context-edit-member"><summary>${faceChip(m.id, d.project.id)}${esc(t(m.name))} <span class="hint">${esc(memberRoleLabel(m))}</span></summary>
        <label><span>${esc(extraScopeLabel(extra.scope))} <code>${esc(extra.field ?? '')}</code></span><textarea rows="3" data-extra="${esc(m.id)}">${esc(extra.text)}</textarea></label>
        <label><span>${esc(t("This project's notes for this member"))} <code>projects.${esc(d.project.id)}.agent_notes.${esc(m.id)}</code></span><textarea rows="3" data-agent-notes="${esc(m.id)}">${esc(d.settings.agentNotes[m.id] ?? '')}</textarea></label>
      </details>`;
  }).join('');
  return `<form id="context-form" class="panel form context-form">
      <div class="label">${esc(t('Change the context'))}</div>
      ${hintHelp(t('Preview first, then save.'), t('The changes go to the settings, and the next steps and live sessions of this project get them. Every saving is kept in the history below.'), { key: 'context-form' })}
      ${blocks}
      <label><span>${esc(t('Notes for the project'))} <code>projects.${esc(d.project.id)}.notes</code></span><textarea name="notes" rows="4">${esc(d.settings.notes)}</textarea></label>
      ${b.used ? `<p class="hint">${esc(t("The prompt builder is used for this project, so these notes don't go to the crew; each member's notes below do."))}</p>` : ''}
      <fieldset><legend>${esc(t('Main branch to GitHub'))}</legend>
        <label class="option"><input type="checkbox" name="mainPush"${d.settings.mainPush ? ' checked' : ''}> ${esc(t('Through a card: the manager or a "Work now" session sends it once you allow it in Needs you'))} <code>projects.${esc(d.project.id)}.main_push</code></label>
        ${hintHelp(t('For a project without pull requests: a push of the main branch waits for your click.'), t('A plain push of the main branch becomes a card with what goes (commits, files, migrations); your click lets that push go once, within 30 minutes. Off, they never send it. A forced push or a deleted branch is always refused.'), { key: 'main-push' })}
      </fieldset>
      <div class="label" style="margin-top:12px">${esc(t('Each member'))}</div>
      ${members}
      <div class="actions left"><button type="button" class="button secondary" data-context-preview>${esc(t('Preview'))}</button><button type="button" class="button" data-context-save hidden>${esc(t('Save'))}</button></div>
    </form>
    <div id="context-preview"></div>`;
}

function contextHistoryHtml(history) {
  if (!history.length) return `<div class="empty">${esc(t('No change made from the app yet.'))}</div>`;
  const rows = history.map(h => `<tr>
      <td class="num">${shortDate(h.at)}</td><td>${esc(h.by === 'cli' ? t('command line') : t('app'))}</td>
      <td><details><summary>${esc(h.changes.map(c => c.field).join(', '))}</summary>${h.changes.map(c => `<div class="hint"><code>${esc(c.field)}</code></div>${diffLines(c.before ? c.before.split('\n') : [], c.after ? c.after.split('\n') : [])}`).join('')}</details></td>
    </tr>`);
  return `<table class="table"><thead><tr><th>${esc(t('Date'))}</th><th>${esc(t('From'))}</th><th>${esc(t('What changed'))}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

function drawProjectContext() {
  const c = projectContext;
  if (!c.data) {
    const html = c.error ? `<div class="panel"><p class="state state-error">${esc(c.error)}</p><button type="button" class="button secondary small" data-context-refresh>${esc(t('Try again'))}</button></div>` : `<div class="empty">${esc(t('Loading…'))}</div>`;
    draw('#project-context', JSON.stringify(['empty', c.id, c.error]), html);
    return;
  }
  const d = c.data;
  // The instructions' changes are in their own history, below; the tab's log keeps the rest (the main branch's setting).
  const others = (d.history ?? []).map(h => ({ ...h, changes: h.changes.filter(x => /\.main_push$/.test(x.field)) })).filter(h => h.changes.length);
  const skeleton = `<div class="section-head context-top">
      ${hintHelp(t('Everything each member of the crew gets when it works on this project.'), t("Put together the way the runs do it, in order and with the source of each part. Sizes are estimates (about 4 characters per token); Claude Code's own system prompt and tool definitions are not counted."), { key: 'context' })}
      <button type="button" class="button secondary small" data-context-refresh>${esc(t('Refresh'))}</button>
    </div>
    <div class="context-builder">${contextBuilderLine(d.builder)}</div>
    <div id="context-summary"></div>
    <div id="context-member"></div>
    <h2 class="section-title">${esc(t('Live sessions: first message'))}</h2>
    <div class="panel">${contextSessionsHtml(d.sessions)}</div>
    <h2 class="section-title">${esc(t('Change'))}</h2>
    ${contextFormHtml(d)}
    <div class="section-head context-history-head"><h2 class="section-title">${esc(t('Changes to the instructions'))}</h2><a class="instr-link" href="${esc(instructionsHash({ project: c.id }))}">${esc(t('See them in Deliveries'))}</a></div>
    <div id="context-instructions"></div>
    ${others.length ? `<h2 class="section-title">${esc(t('Other changes made here'))}</h2>${contextHistoryHtml(others)}` : ''}`;
  if (draw('#project-context', JSON.stringify(['data', c.id, d.generated]), skeleton)) {
    drawContextPreview();
    delete signatures['#context-instructions']; // a new, empty place for the instructions' history
  }
  contextInstructions.draw(state?.instructions);
  const m = d.members.find(x => x.id === c.member) ?? d.members[0];
  draw('#context-summary', JSON.stringify([d.generated, m?.id]), contextSummaryHtml(d));
  draw('#context-member', JSON.stringify([d.generated, m?.id]), m ? contextMemberHtml(m) : '');
  const refresh = $('#project-context [data-context-refresh]');
  if (refresh) refresh.disabled = c.loading;
}

/** What the changes would do, under the form; "Save" shows once there is a preview of real changes. */
function drawContextPreview() {
  const box = $('#context-preview');
  const save = $('#project-context [data-context-save]');
  if (!box) return;
  const p = projectContext.preview;
  if (save) save.hidden = !p?.changed.length;
  if (!p) {
    box.innerHTML = '';
    return;
  }
  if (!p.changed.length) {
    box.innerHTML = `<div class="panel">${stateHtml([t('Nothing changed.'), 'neutral'])}</div>`;
    return;
  }
  const fields = p.changed.map(c => `<li><code>${esc(c.field)}</code>${diffLines(c.before ? c.before.split('\n') : [], c.after ? c.after.split('\n') : [])}</li>`).join('');
  const effect = list => list.map(x => {
    const changed = x.removed.length || x.added.length;
    return `<li><span class="primary">${esc(t(x.name))}</span> <span class="num">${tokenCount(x.before)} → ${tokenCount(x.after)}</span>${changed ? `<details><summary>${esc(t('{out} {out:line|lines} out, {in} in', { out: x.removed.length, in: x.added.length }))}</summary>${diffLines(x.removed, x.added, 120)}</details>` : ` <span class="hint">${esc(t('unchanged'))}</span>`}</li>`;
  }).join('');
  box.innerHTML = `<div class="panel context-preview">
      <div class="label">${esc(t('Preview: nothing is saved yet'))}</div>
      <ul class="context-changes">${fields}</ul>
      <div class="label" style="margin-top:12px">${esc(t('What each one would get'))}</div>
      <ul class="context-changes">${effect(p.members)}</ul>
      ${p.sessions.length ? `<div class="label" style="margin-top:12px">${esc(t('Live sessions'))}</div><ul class="context-changes">${effect(p.sessions)}</ul>` : ''}
    </div>`;
}

/** The form's changes, against the context read: only what really differs. */
function contextChanges() {
  const form = $('#context-form');
  const d = projectContext.data;
  const changes = {};
  const same = (x, y) => [...x].sort().join('\n') === [...y].sort().join('\n');
  const options = d.builder.options;
  if (options) {
    const listed = new Set([...options.modules, ...options.automatic].map(o => o.name));
    const modules = [...form.querySelectorAll('input[name="module"]:checked')].map(i => i.value);
    const off = [...form.querySelectorAll('input[name="automatic"]:not(:checked)')].map(i => i.value);
    // Names the document no longer has stay as they were.
    const keptModules = d.builder.modules.filter(n => !listed.has(n));
    const keptOff = d.builder.exclude.filter(n => !listed.has(n));
    if (!same([...modules, ...keptModules], d.builder.modules)) changes.modules = [...d.builder.modules.filter(n => modules.includes(n) || keptModules.includes(n)), ...modules.filter(n => !d.builder.modules.includes(n))];
    if (!same([...off, ...keptOff], d.builder.exclude)) changes.exclude = [...keptOff, ...off];
  }
  if (form.notes.value.trim() !== d.settings.notes.trim()) changes.notes = form.notes.value;
  if (form.mainPush.checked !== !!d.settings.mainPush) changes.mainPush = form.mainPush.checked;
  for (const area of form.querySelectorAll('textarea[data-extra]')) {
    const id = area.dataset.extra;
    if (area.value.trim() !== (d.settings.extra[id]?.text ?? '').trim()) (changes.extra ??= {})[id] = area.value;
  }
  for (const area of form.querySelectorAll('textarea[data-agent-notes]')) {
    const id = area.dataset.agentNotes;
    if (area.value.trim() !== String(d.settings.agentNotes[id] ?? '').trim()) (changes.agentNotes ??= {})[id] = area.value;
  }
  return changes;
}

$('#project-context').addEventListener('click', async event => {
  const row = event.target.closest('[data-context-member]');
  if (row) {
    projectContext.member = row.dataset.contextMember;
    drawProjectContext();
    return;
  }
  if (event.target.closest('[data-context-refresh]')) {
    openProjectContext(projectContext.id);
    return;
  }
  const preview = event.target.closest('[data-context-preview]');
  const save = event.target.closest('[data-context-save]');
  if ((!preview && !save) || projectContext.busy) return;
  const id = projectContext.id;
  const changes = contextChanges();
  projectContext.busy = true;
  (preview ?? save).disabled = true;
  try {
    if (preview) {
      projectContext.preview = { ...(await api('/api/project/context/preview', { project: id, changes })), changes };
      drawContextPreview();
    } else {
      // What is saved is what was previewed: a change written after the preview needs a new one.
      if (JSON.stringify(changes) !== JSON.stringify(projectContext.preview?.changes)) {
        projectContext.preview = null;
        drawContextPreview();
        toast(t('The form changed after the preview: preview it again.'));
        return;
      }
      const result = await api('/api/project/context/save', { project: id, changes });
      if (projectContext.id === id) Object.assign(projectContext, { data: result.context, preview: null });
      toast(t('Saved: the next steps and live sessions of this project get it.'));
      drawProjectContext();
    }
  } catch (error) {
    toast(error.message);
  } finally {
    projectContext.busy = false;
    (preview ?? save).disabled = false;
  }
});

// Writing in the form after a preview: "Save" waits for a new preview.
$('#project-context').addEventListener('input', event => {
  if (!event.target.closest('#context-form') || !projectContext.preview) return;
  projectContext.preview = null;
  drawContextPreview();
});

// The team lead's choice in the task form: a request, which the lead plans into tasks for the crew.
const LEAD_REQUEST = '@lead';

/** The task form's members: the project's crew and, when it has a lead, a request for the lead. */
function fillProjectTask(id) {
  // The project's matters, suggested in its field.
  const matters = matterOptions(matterList(planItemsNow(), id), esc);
  draw('#project-task-matters', matters, matters);
  const select = $('#project-task-agent');
  const team = state.teams?.find(x => x.project === id);
  const members = team?.members ?? state.crew.filter(a => a.id !== 'manager');
  const list = [...(team?.lead ? [[LEAD_REQUEST, t('{lead}: a request, planned into tasks for the crew', { lead: t(team.lead.name) })]] : []), ...members.map(a => [a.id, `${t(a.name)}: ${t(a.title ?? '')}`])];
  select.closest('label').hidden = assistant() && list.length === 1;
  const key = `${id}|${list.map(([value]) => value).join(',')}`;
  if (select.dataset.list === key) return;
  const kept = select.value;
  select.innerHTML = planOptions(list, list.some(([value]) => value === kept) ? kept : list[0]?.[0]);
  select.dataset.list = key;
}

/**
 * "Give a task" on a crew member (Crew section): the project's Tasks and history tab, its form with the member chosen
 * and the field ready to write. The one task form of the app for a crew member (the Builder's "Send as a task" sends
 * a prompt).
 */
function giveTask(project, agent) {
  location.hash = projectHash(project, 'tasks');
  drawProjectPage();
  const form = $('#project-task-form');
  if ([...form.agent.options].some(o => o.value === agent)) form.agent.value = agent;
  form.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'nearest' });
  form.instruction.focus();
}

/** The projects a base agent works in (those of the general crew it is in), and the owner's choice of one; null: none. */
async function askTaskProject(agent) {
  const ids = (state.teams ?? []).filter(x => x.members.some(a => a.id === agent)).map(x => x.project);
  const list = state.projects.filter(p => ids.includes(p.id));
  const name = t(member(agent)?.name ?? agent);
  if (!list.length) {
    toast(t('{name} is in no project now.', { name }));
    return null;
  }
  if (list.length === 1) return list[0].id;
  const dialog = $('#give-dialog');
  $('#give-dialog-title').textContent = t('Give a task to {name}', { name });
  $('#give-project').innerHTML = optionGroups(list.map(p => [p.id, `<option value="${esc(p.id)}">${esc(p.name)}</option>`]), optionSection, { esc });
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'go' ? $('#give-project').value : null), { once: true }));
}

$('#project-task-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const project = pageProject();
  try {
    // matter: its board item's (src/matters.mjs); the run opens that item (src/planning.mjs).
    const matter = form.matter.value;
    if (form.agent.value === LEAD_REQUEST) await api('/api/ask', { project, request: form.instruction.value, matter });
    else await api('/api/task', { agent: form.agent.value, project, instruction: form.instruction.value, review: form.review.checked, matter });
    form.instruction.value = '';
    toast(t('Task queued.'));
    refresh();
  } catch (error) {
    toast(error.message);
  }
});

// ---------- The prompt builder ----------

// The document of blocks, the choice made for the project and the prompt it gives. "chosen" are the blocks marked by
// hand, "off" the automatic blocks turned off; the server puts them together (src/prompts.mjs) and remembers the
// choice per project. The prompt can be edited before it goes to a live session, a task or the clipboard.
// "editing": the prompt shown as text to edit; "focus": the block marked or unmarked last, shown first.
const builder = { project: null, data: null, chosen: [], off: [], result: null, edited: false, editing: false, focus: null, usual: null, loading: null, seq: 0, allCombos: false };
const sameName = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const hasName = (list, name) => (list ?? []).some(x => sameName(x, name));
const withoutName = (list, name) => list.filter(x => !sameName(x, name));
const builderSections = () => builder.data?.document?.sections ?? [];

async function openBuilder(project, { reload = false } = {}) {
  if (!reload && builder.project === project && builder.data) return drawBuilder();
  if (builder.loading === project) return;
  builder.loading = project;
  try {
    const data = await api(`/api/prompt-builder?project=${encodeURIComponent(project)}`);
    if (builderTarget() !== project) return;
    const keep = reload && builder.project === project;
    // "Prompt builder, then a live session" on the project's page asks for its usual blocks, not the last choice.
    const usual = builder.usual === project;
    builder.usual = null;
    Object.assign(builder, { project, data, result: null, edited: false, editing: false });
    if (!keep) {
      // The last choice made for the project; the first time, its block, the environment and its modules.
      startBuilder(usual || !data.last ? { chosen: data.defaults, off: data.defaultsOff ?? [] } : data.last);
      builder.allCombos = false;
      $('#builder-text').value = '';
    }
    drawBuilder();
    if (data.document) await composeBuilder({ remember: false });
  } catch (error) {
    Object.assign(builder, { project, data: { error: error.message }, result: null });
    drawBuilder();
  } finally {
    builder.loading = null;
  }
}

/** Starts the choice from a list of blocks (those still in the document). */
function startBuilder(start) {
  const names = builderSections().flatMap(s => s.blocks.map(b => b.name));
  builder.chosen = (start.chosen ?? []).filter(n => hasName(names, n));
  builder.off = (start.off ?? []).filter(n => hasName(names, n));
}

/** A local comparison. A file in common is a reason to check, not proof of a merge conflict. */
async function showWorkChanges(session) {
  const report = await api('/api/session/changes', { id: session.id });
  const dialog = $('#live-review');
  $('#review-name').textContent = session.name;
  const unique = report.files.filter(file => !report.overlap.includes(file));
  const info = [
    t('{count} changed {count:file|files} since {base}', { count: report.count, base: session.base }),
    report.pending ? t('This copy has local files or edits. It will be kept.') : '',
    report.conflict ? t('Git found a conflict between committed versions. Resolve it before combining the work.') : '',
    report.incomplete ? t('Some folders could not be compared. Check them before combining changes.') : '',
    report.overlap.length ? t('Check these files in common before combining changes') + '\n' + report.overlap.join('\n')
      : !report.incomplete && !report.conflict ? t('No files in common found. Test the combined result before publishing.') : '',
    unique.length ? unique.join('\n') : '',
    report.count > report.files.length ? t('Only the first {count} files are listed.', { count: report.files.length }) : '',
    t('This check does not merge or publish anything.'),
  ];
  $('#review-result').textContent = info.filter(Boolean).join('\n\n');
  if (!dialog.open) dialog.showModal();
}

const openingChats = new Set();
const newChatButton = unavailable => `<button type="button" class="button small" data-new-work${unavailable}>${esc(t('New conversation'))}</button>`;

/** The subject belongs to this conversation only. Opening and resuming are distinct actions. */
async function conversationDialog(project, button) {
  const dialog = $('#conversation-dialog');
  if (dialog.open || !assistant() || !project || openingChats.has(project)) return;
  const id = button.dataset.renameSession;
  const current = id && allSessions().find(s => s.id === id && s.project === project);
  if (id && !current) return;
  const form = dialog.querySelector('form');
  const title = id ? t('Rename conversation') : t('New conversation');
  $('#conversation-title').textContent = `${projectName(project)} · ${title}`;
  form.elements.subject.value = current?.customSubject || '';
  form.elements.tool.value = workToolOf(project);
  form.querySelector('fieldset').hidden = !!id;
  $('#conversation-copy').hidden = !!id || !allSessions().some(s => s.project === project && s.status !== 'ended' && !s.charge);
  $('#conversation-help').textContent = $('#conversation-copy').hidden ? t('Choose a subject or leave it blank to use the date.') : t('Give this copy a subject or use the suggested number.');
  $('#conversation-submit').textContent = id ? t('Save') : t('Open');
  dialog.returnValue = '';
  dialog.showModal();
  const result = await new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }));
  if (result !== 'submit' || pageProject() !== project) return;
  const subject = form.elements.subject.value.trim();
  if (id) {
    await api('/api/session/subject', { id, subject });
    await refresh();
    return;
  }
  openingChats.add(project);
  try {
    await workNow(project, form.elements.tool.value, button, { separate: true, subject, requestKey: crypto.randomUUID() });
  } finally {
    openingChats.delete(project);
  }
}

/**
 * "Work now": opens (or brings back) the project's session with its agent in charge at once, in your clone. When the
 * crew is working on the project, "work_now_mode" decides: its task pauses (the default) or you work in a separate
 * copy; only with "ask" do you choose first. extra: more for the session's context ({ incident: 'manager' }, from
 * "Call engineering": the manager's error), or { member } (the agent the owner chose: pickAgent, the Crew view's card).
 * With another agent's session open, the owner says first whether it ends (its summary kept) or goes back to it.
 */
async function workNow(id, tool, button, extra = {}) {
  button.disabled = true;
  try {
    let r = await inTime(api('/api/work-now', { project: id, tool, ...extra }));
    // Several tasks of the crew going on: which agent to talk with, or the separate session.
    if (r.choose) {
      const run = await chooseTask(r.choose, id);
      if (!run) return;
      r = await inTime(api('/api/work-now', { project: id, tool, ...extra, ...(run === 'separate' ? { separate: true } : { run }) }));
    }
    // Another agent's session is open: back to it, or end it and open with this one.
    let wait = inTime;
    if (r.switch) {
      const answer = await switchChoice(r.switch);
      if (answer === 'back') {
        const open = allSessions().find(s => s.id === r.switch.id);
        location.hash = open ? sessionHash(open) : projectHash(id, 'live');
        return;
      }
      if (answer !== 'switch') return;
      // ending writes its summary first: longer than a usual answer
      wait = request => inTime(request, SWITCH_MS, t('Chiefmate did not answer in {seconds} seconds: the summary may still be on its way. Check the Live tab, then try again.', { seconds: SWITCH_MS / 1000 }));
      extra = { ...extra, switch: true };
      toast(t("Ending {name}'s session: its summary is written, then the new one opens.", { name: t(r.switch.memberName ?? r.switch.member ?? '').split(' (')[0] }));
      r = await wait(api('/api/work-now', { project: id, tool, ...extra }));
    }
    // A task going on: the live conversation with its own agent, in its panel.
    if (r.talk) {
      openAgentPanel(r.talk.run);
      // short: on a phone the toast sits over the panel's top while it shows; the strip says the rest
      toast(t('Live conversation with {agent}: write below.', { agent: agentName(r.talk.agent, id) }));
      refresh();
      return;
    }
    if (r.notes?.length) toast(r.notes.join(' '));
    if (r.conflict) {
      const choice = await workChoice(r.conflict, id);
      if (!choice) return;
      r = await wait(api('/api/work-now', { project: id, tool, choice, ...extra }));
    }
    const held = r.work?.pauseAfter?.length ? ` ${t("The crew's task pauses once the agent answers, and resumes when you end or after 30 minutes with no activity.")}` : '';
    const who = !assistant() && r.memberName ? t(r.memberName).split(' (')[0] : '';
    const opened = r.fresh ? t('Your conversation had been quiet for over a day: it ended with its summary, and a new one opens from it.')
      : r.replaced && who ? t('The other session ended with its summary; {name} reads the project and answers in a moment.', { name: who })
        : who ? t('Session open with {name}: it reads the project and answers in a moment.', { name: who })
          : assistant() ? t('Chiefmate is opening the project.') : t('Session open: the agent reads the project and answers in a moment.');
    if (!r.notes?.length) toast(r.existing ? t('Your session was already open: here it is.') : r.status === 'login' ? t('Codex is not signed in: see the request at the top.') : `${opened}${held}`);
    await refresh();
    location.hash = sessionHash(r);
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
}

/**
 * A request to Chiefmate with no answer in 15 seconds (ms) fails with a plain message (late), so no control stays
 * frozen.
 */
function inTime(request, ms = 15_000, late = null) {
  let timer;
  const gone = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(late ?? t('Chiefmate did not answer in 15 seconds: check that it is running, then try again.'))), ms);
  });
  return Promise.race([request, gone]).finally(() => clearTimeout(timer));
}

// Ending another agent's "Work now" session for a new one waits for its summary (src/sessions.mjs endSession).
const SWITCH_MS = 120_000;

/**
 * Another agent's "Work now" session is open in the project ({ switch } from /api/work-now): "switch" (end it, its
 * summary kept, and open with the one chosen), "back" (to it, nothing ended) or '' (cancel).
 */
function switchChoice(sw) {
  const dialog = $('#switch-dialog');
  const said = switchTexts(sw, { t });
  $('#switch-title').textContent = said.title;
  $('#switch-text').textContent = said.text;
  $('#switch-back').textContent = said.back;
  $('#switch-yes').textContent = said.yes;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }));
}

/** "Work with another agent" (a project's page): the key of the agent chosen among those the owner can call, or '' (cancel). */
function pickAgent(project) {
  const dialog = $('#pick-dialog');
  const list = callableOf(state, project);
  const info = projectPage.data?.id === project ? projectPage.data : state.projects.find(p => p.id === project);
  const chip = a => `<span class="face-chip" aria-hidden="true">${face(a, 'still', 28)}</span>`;
  $('#pick-dialog-list').innerHTML = pickListHtml(list, { t, esc, chip, noClone: noCloneAttr(info) });
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => {
    const pick = event => {
      const button = event.target.closest('[data-pick-agent]');
      if (button && !button.disabled) dialog.close(button.dataset.pickAgent);
    };
    $('#pick-dialog-list').addEventListener('click', pick);
    dialog.addEventListener('close', () => {
      $('#pick-dialog-list').removeEventListener('click', pick);
      resolve(dialog.returnValue);
    }, { once: true });
  });
}

/**
 * "Work now" with the agent the owner chose (its key): back to its session when it is open, else Chiefmate decides
 * (src/worknow.mjs openWork): the task's conversation when it is at work on one, a new session in the clone, or the
 * question before ending another agent's.
 */
async function workWith(project, key, button) {
  const a = callableAgent(callableOf(state, project), key);
  const open = a?.session ? allSessions().find(s => s.id === a.session) : null;
  if (open) {
    location.hash = sessionHash(open);
    return;
  }
  await workNow(project, workToolOf(project), button, { member: key });
}

/** The tool a project's "Work now" opens with: Codex for a project whose live sessions are on the Codex account. */
const workToolOf = id => (state.projects.find(p => p.id === id)?.workTool === 'codex' ? 'codex' : 'claude');

/** "Work now" with several tasks going on: the run chosen, "separate" (the separate session) or '' (cancel). */
function chooseTask(tasks, project) {
  const dialog = $('#task-dialog');
  $('#task-dialog-list').innerHTML = tasks.map(x => `<button type="button" class="action-big" data-choose-task="${esc(x.run)}"><span class="action-title">${faceChip(x.agent, project)}${esc(t('Talk with {agent}', { agent: agentName(x.agent, project) }))}</span><span class="action-hint"><span class="action-task">"${esc(x.title)}"</span> · ${esc(talkHint(x))}</span></button>`).join('');
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => {
    const pick = event => {
      const button = event.target.closest('[data-choose-task]');
      if (!button) return;
      dialog.close(button.dataset.chooseTask);
    };
    $('#task-dialog-list').addEventListener('click', pick);
    dialog.addEventListener('close', () => {
      $('#task-dialog-list').removeEventListener('click', pick);
      resolve(dialog.returnValue);
    }, { once: true });
  });
}

/** The owner's choice when the crew is working on the project: "pause", "copy" or '' (cancel). */
function workChoice(runs, project = pageProject()) {
  const dialog = $('#work-dialog');
  $('#work-dialog-text').textContent = t('A task of the crew is going on in this project. Pause it while you work (it resumes by itself when you end, or after 30 minutes with no activity), or work in a separate copy of your clone while it goes on.');
  $('#work-dialog-runs').innerHTML = runs.map(r => `<li>${faceChip(r.agent, project)}${esc(r.title)}${r.agent ? ` <span class="hint">· ${esc(agentName(r.agent, project))}</span>` : ''}</li>`).join('');
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }));
}

/**
 * "Prompt builder, then a live session" (the project's More): the Builder with the project chosen (#builder/<id>) and
 * its usual blocks (its block, the environment and its modules).
 */
async function workLive(id) {
  const hash = `#builder/${encodeURIComponent(id)}`;
  if (builder.project === id && builder.data?.document) {
    startBuilder({ chosen: builder.data.defaults, off: builder.data.defaultsOff ?? [] });
    if (location.hash !== hash) location.hash = hash;
    await composeBuilder();
  } else {
    builder.usual = id;
    if (location.hash !== hash) location.hash = hash;
    else openBuilder(id, { reload: true });
  }
}

async function composeBuilder({ remember = true } = {}) {
  const seq = ++builder.seq;
  const before = builder.result?.blocks ?? null;
  try {
    const result = await api('/api/prompt-builder/compose', { project: builder.project, chosen: builder.chosen, off: builder.off, remember });
    if (seq !== builder.seq) return;
    // The parts that leave the prompt are marked in red for a moment before it is written again.
    const leaving = (before ?? []).filter(n => !hasName(result.blocks, n));
    if (leaving.length && (await markLeaving(leaving)) && seq !== builder.seq) return;
    Object.assign(builder, { result, edited: false, editing: false });
    $('#builder-text').value = result.text;
    drawBuilder();
    if (before) markEntering(result.blocks.filter(n => !hasName(before, n)));
    return;
  } catch (error) {
    toast(error.message);
  }
  drawBuilder();
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const builderPart = name => [...document.querySelectorAll('#builder-view .builder-part')].find(el => sameName(el.dataset.block, name));
const firstPart = parts => parts.find(el => sameName(el.dataset.block, builder.focus)) ?? parts[0];

/** Marks the parts leaving the prompt in red for a moment; false when they are not shown. */
async function markLeaving(names) {
  const parts = names.map(builderPart).filter(Boolean);
  if (!parts.length || $('#builder-view').hidden) return false;
  for (const el of parts) el.classList.add('leaving');
  scrollToPart(firstPart(parts));
  await new Promise(resolve => setTimeout(resolve, calm() ? 400 : 650));
  return true;
}

/** Marks the parts that came into the prompt with a lighter background, fading in about 2 seconds, and scrolls to them. */
function markEntering(names) {
  const parts = names.map(builderPart).filter(Boolean);
  if (!parts.length || $('#builder-view').hidden) return;
  for (const el of parts) {
    el.classList.add('entering');
    setTimeout(() => el.classList.remove('entering'), 2000);
  }
  scrollToPart(firstPart(parts));
}

/** Scrolls the prompt to a part, unless it is already in sight. */
function scrollToPart(el) {
  const view = $('#builder-view');
  const top = el.offsetTop - 8;
  const bottom = el.offsetTop + Math.min(el.offsetHeight, view.clientHeight - 16);
  if (top < view.scrollTop || bottom > view.scrollTop + view.clientHeight) view.scrollTo({ top, behavior: calm() ? 'auto' : 'smooth' });
}

// A color per block, the same on its checkbox and in the margin of its part of the prompt; muted, so white stays the accent.
function blockColor(name) {
  const names = builderSections().flatMap(sec => sec.blocks.map(b => b.name));
  const i = Math.max(0, names.findIndex(n => sameName(n, name)));
  return `hsl(${Math.round((i * 137.508) % 360)} 38% 64%)`;
}

/** Why an automatic block came in by itself, from the details of the prompt put together. */
function automaticWhy(d) {
  switch (d?.how) {
    case 'include-with': return t('Came in by itself, with: {list}', { list: d.condition });
    case 'tags': return t('Came in by itself, sharing: {list}', { list: d.condition });
    case 'requires': return t('Came in by itself, as it requires: {list}', { list: d.condition });
    case 'always': return t('Always comes in by itself');
    default: return '';
  }
}

/** The final prompt, block by block: each part with its block's color in the margin, the automatic ones dashed. */
function drawBuilderView() {
  const r = builder.result;
  const editing = builder.editing || builder.edited;
  $('#builder-view').hidden = editing;
  $('#builder-text').hidden = !editing;
  const edit = $('#builder-edit');
  edit.hidden = builder.edited;
  edit.textContent = editing ? t('Show the blocks') : t('Edit');
  const details = r?.details ?? [];
  const unfilled = text => esc(text).replace(/\{([^{}\s]+)\}/g, (whole, name) => ((r.unresolved ?? []).includes(name) ? `<span class="unfilled">${whole}</span>` : whole));
  const html = details.length
    ? details.map(d => `<div class="builder-part${hasName(r.automatic, d.name) ? ' automatic' : ''}" data-block="${esc(d.name)}" style="--block: ${blockColor(d.name)}">${unfilled(d.text)}</div>`).join('')
    : `<div class="empty">${esc(t('Mark blocks to put the prompt together.'))}</div>`;
  draw('#builder-view', JSON.stringify([details.map(d => [d.name, d.text]), r?.automatic, r?.unresolved]), html);
}

/** Where the prompt builder's document comes from and how recent it is, a sentence each. */
function builderSourceLines(s) {
  const lines = [];
  const c = s.commit;
  if (s.source === 'library') {
    lines.push(t('Document {path}, in the library {name}.', { path: s.library.path, name: s.library.name }));
    if (c) lines.push(c.approximate ? t('Last change on {when} or before: {subject}', { when: shortDate(c.date), subject: c.subject }) : t('Last change on {when}: {subject}', { when: shortDate(c.date), subject: c.subject }));
    if (s.copied) lines.push(t("The library's copy was updated on {when}.", { when: shortDate(s.copied) }));
  } else if (s.origin === 'library') {
    lines.push(t('The library {name} has no {path} yet: the file on this computer is used.', { name: s.library.name, path: s.library.path }));
  } else if (s.origin === 'google') {
    lines.push(s.sync?.synced_at ? t('Copied from Google Docs on {when}.', { when: shortDate(s.sync.synced_at) }) : s.exists ? t('Copy on this computer from {when}.', { when: shortDate(s.modified) }) : t('No copy of the document on this computer yet.'));
  } else lines.push(s.exists ? t('Document on this computer, from {when}.', { when: shortDate(s.modified) }) : t('No copy of the document on this computer yet.'));
  return lines;
}

function drawBuilder() {
  if (!state) return;
  const list = [['', t('No project')], ...state.projects.map(p => [p.id, p.name ?? p.id])];
  const options = planOptions(list, builderProjectOf());
  if (!draw('#builder-project', options, options)) $('#builder-project').value = builderProjectOf();
  drawBuilderTop();
  drawBuilderSections();
  drawBuilderView();
  drawBuilderNotes();
  fillBuilderAgents();
}

/** The copy's date (with a warning when it is old), the reload button and the ready choices. */
function drawBuilderTop() {
  const d = builder.data;
  const p = state.prompts ?? {};
  let status;
  if (!d) status = `<div class="hint">${esc(t('Loading…'))}</div>`;
  else if (d.error) status = `<div class="panel">${stateHtml([d.error, 'error'])}</div>`;
  else if (!d.status.configured) status = `<div class="empty">${esc(t('No prompt builder set: add "prompt_builder" with the "file" of your document of blocks to the settings (see the README).'))}</div>`;
  else {
    // The status read with the page (with the document's last commit), the state's for what changes meanwhile.
    const s = { ...d.status, ...(p.configured ? { copied: p.copied, stale: p.stale, sync: p.sync, commit: p.commit ?? d.status.commit } : {}) };
    const syncing = p.syncing ?? d.syncing;
    const sync = s.sync ?? {};
    const library = s.origin === 'library';
    const title = library ? t("Updates the library's copy (git), then reads it.") : s.origin === 'google' && d.cdp ? t('Copies the document from Google Docs again, then reads it.') : t('Reads the copy on this computer again.');
    const stale = library ? t("The library's copy was last updated more than {days} days ago: reload it.", { days: s.staleDays }) : t('The copy is more than {days} days old: reload it to get your latest changes.', { days: s.staleDays });
    status = `<div class="builder-status"><p>${builderSourceLines(s).map(esc).join(' ')}${s.exists === false ? ` ${esc(t("The steps use the projects' notes."))}` : ''}${p.environment ? ` ${esc(t('Environment: {name}.', { name: p.environment }))}` : ''}</p>
      ${s.stale ? stateHtml([stale, 'warn']) : ''}
      ${sync.ok === false ? stateHtml([sync.error, 'error']) : ''}
      <button type="button" class="button secondary small" data-builder-reload title="${esc(title)}"${syncing ? ' disabled' : ''}>${esc(syncing ? (library ? t('Updating…') : t('Copying…')) : t('Reload document'))}</button></div>`;
  }
  draw('#builder-status', status, status);

  // The ready choices: the project's ones (those with its block), or all of them.
  const combos = d?.document?.combinations ?? [];
  const mine = d?.projectBlock ? combos.filter(c => hasName(c.blocks, d.projectBlock)) : combos;
  const shown = builder.allCombos || !mine.length ? combos : mine;
  const current = c => c.blocks.length === builder.chosen.length && c.blocks.every(b => hasName(builder.chosen, b));
  const html = combos.length
    ? `<div class="builder-combos"><span class="label">${esc(t('Ready choices'))}</span>${shown.map(c => `<button type="button" class="button small${current(c) ? '' : ' secondary'}" data-builder-combo="${esc(c.name)}" title="${esc(c.blocks.join(' + '))}">${esc(c.name)}</button>`).join('')}
      ${mine.length && mine.length < combos.length ? `<button type="button" class="button secondary small" data-builder-all-combos>${esc(builder.allCombos ? t('Only this project') : t('All ({count})', { count: combos.length }))}</button>` : ''}</div>`
    : '';
  draw('#builder-combos', html, html);
}

const selectionHint = kind => ({ one: t('choose one'), several: t('choose any'), automatic: t('come in by themselves') })[kind] ?? '';

/** Each section with its blocks: marked, automatic, turned off, or not allowed now ("requires" not met). */
function drawBuilderSections() {
  const d = builder.data;
  const r = builder.result;
  $('#builder-main').hidden = !d?.document;
  if (!d?.document) return draw('#builder-sections', '', '');
  const html = builderSections().map(s => `<div class="panel builder-section">
      <div class="label"><span>${esc(s.name)}</span><span class="hint">${esc(selectionHint(s.selection))}</span></div>
      ${s.blocks.map(b => {
        const on = r ? hasName(r.blocks, b.name) : hasName(builder.chosen, b.name);
        const automatic = !!r && hasName(r.automatic, b.name);
        const unavailable = !on && !!r && hasName(r.unavailable, b.name);
        const unmet = (r?.unmet ?? []).some(u => sameName(u.block, b.name));
        const why = automatic ? automaticWhy((r.details ?? []).find(x => sameName(x.name, b.name))) : '';
        const facts = [
          b.tags.length ? t('tags: {list}', { list: b.tags.join(', ') }) : '',
          b.access.length ? t('sign-in: {list}', { list: b.access.join(', ') }) : '',
          b.requires ? t('requires: {list}', { list: b.requires }) : '',
          b.includeWith ? t('comes with: {list}', { list: b.includeWith }) : '',
          hasName(builder.off, b.name) ? t('turned off') : '',
        ].filter(Boolean).join(' · ');
        return `<label class="builder-block${on ? ' included' : ''}${automatic ? ' automatic' : ''}${unavailable ? ' unavailable' : ''}${unmet ? ' unmet' : ''}" style="--block: ${blockColor(b.name)}" data-auto="${esc(t('automatic'))}" title="${esc(b.text.slice(0, 500))}">
          <input type="checkbox" data-builder-block="${esc(b.name)}" data-selection="${esc(b.selection)}" data-section="${esc(s.name)}"${on ? ' checked' : ''}${unavailable ? ' disabled' : ''}${why ? ` aria-description="${esc(why)}"` : ''}>
          <span class="name">${esc(b.name)}</span>${why ? `<span class="why">${esc(why)}</span>` : ''}${facts ? `<span class="hint">${esc(facts)}</span>` : ''}</label>`;
      }).join('')}
    </div>`).join('');
  draw('#builder-sections', html, html);
}

function drawBuilderNotes() {
  const r = builder.result;
  const notes = [];
  if (r?.unresolved?.length) notes.push([t('Variables without a value in the document: {list}', { list: r.unresolved.map(v => `{${v}}`).join(', ') }), 'warn']);
  for (const u of r?.unmet ?? []) notes.push([t('"{block}" requires {list}, which is not chosen.', { block: u.block, list: u.requires }), 'warn']);
  if (r?.missing?.length) notes.push([t('Not in the document: {list}', { list: r.missing.join(', ') }), 'warn']);
  if (builder.edited) notes.push([t('Edited by hand: changing the blocks writes the prompt again.'), 'info']);
  const html = notes.length ? `<div class="builder-notes">${notes.map(n => `<div>${stateHtml(n)}</div>`).join('')}</div>` : '';
  draw('#builder-notes', html, html);
  const empty = !$('#builder-text').value.trim();
  $('#builder-session').disabled = !builder.project || empty;
  $('#builder-task').querySelector('[type=submit]').disabled = !builder.project || empty;
  $('#builder-copy').disabled = empty;
}

/** The task's members: the project's crew (the team lead takes requests, not tasks). */
function fillBuilderAgents() {
  const select = $('#builder-agent');
  const team = state.teams?.find(x => x.project === builder.project);
  const members = builder.project ? team?.members ?? state.crew.filter(a => a.id !== 'manager') : [];
  const list = members.map(a => [a.id, `${t(a.name)}: ${t(a.title ?? '')}`]);
  const key = `${builder.project}|${list.map(([value]) => value).join(',')}`;
  if (select.dataset.list === key) return;
  const kept = select.value;
  select.innerHTML = planOptions(list, list.some(([value]) => value === kept) ? kept : list[0]?.[0]);
  select.dataset.list = key;
}

$('#builder-project').addEventListener('change', event => {
  const id = event.target.value;
  location.hash = id ? `#builder/${encodeURIComponent(id)}` : '#builder';
});

$('#builder-sections').addEventListener('change', event => {
  const input = event.target.closest('[data-builder-block]');
  if (!input) return;
  const name = input.dataset.builderBlock;
  builder.focus = name;
  if (input.checked) {
    builder.off = withoutName(builder.off, name);
    if (input.dataset.selection === 'one') {
      // One block per section: the others of the section leave the choice.
      const section = builderSections().find(s => s.name === input.dataset.section);
      for (const b of section?.blocks ?? []) if (b.selection === 'one' && !sameName(b.name, name)) builder.chosen = withoutName(builder.chosen, b.name);
    }
    builder.chosen = [...withoutName(builder.chosen, name), name];
  } else {
    builder.chosen = withoutName(builder.chosen, name);
    if (input.dataset.selection === 'automatic') builder.off = [...withoutName(builder.off, name), name];
  }
  composeBuilder();
});

$('#builder-text').addEventListener('input', () => {
  builder.edited = true;
  drawBuilderView();
  drawBuilderNotes();
});

$('#builder-edit').addEventListener('click', () => {
  builder.editing = !builder.editing;
  drawBuilderView();
  if (builder.editing) $('#builder-text').focus();
});

$('#builder-copy').addEventListener('click', async () => {
  const text = $('#builder-text').value;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    $('#builder-text').select();
    document.execCommand('copy');
  }
  toast(t('Prompt copied.'));
});

$('#builder-session').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const session = await api('/api/prompt-builder/session', { project: builder.project, tool: $('#builder-tool').value, prompt: $('#builder-text').value });
    toast(session.status === 'login' ? t('Codex is not signed in: see the request at the top.') : t('Session opened here in the app.'));
    await refresh();
    location.hash = sessionHash(session);
  } catch (error) {
    toast(error.message);
  }
  drawBuilderNotes();
});

$('#builder-task').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  try {
    await api('/api/task', { project: builder.project, agent: form.agent.value, instruction: form.instruction.value, review: form.review.checked, prompt: $('#builder-text').value });
    form.instruction.value = '';
    toast(t('Task queued.'));
    refresh();
  } catch (error) {
    toast(error.message);
  }
});

$('#builder-body').addEventListener('click', async event => {
  const target = event.target.closest('[data-builder-combo],[data-builder-all-combos],[data-builder-reload]');
  if (!target) return;
  try {
    if (target.dataset.builderCombo) {
      const combo = (builder.data?.document?.combinations ?? []).find(c => c.name === target.dataset.builderCombo);
      if (!combo) return;
      Object.assign(builder, { chosen: [...combo.blocks], off: [] });
      await composeBuilder();
    } else if (target.hasAttribute('data-builder-all-combos')) {
      builder.allCombos = !builder.allCombos;
      drawBuilderTop();
    } else {
      target.disabled = true;
      const d = builder.data;
      const origin = d?.status?.origin;
      if (origin === 'library' || (origin === 'google' && d.cdp)) {
        toast(origin === 'library' ? t("Updating the library's copy…") : t('Copying the prompt builder…'));
        const status = await api('/api/prompts-sync', {});
        toast(status.ok ? (status.source === 'library' ? t('Document updated from the library.') : t('Prompt builder copied.')) : status.error);
      } else toast(t('Document read again.'));
      await openBuilder(builder.project, { reload: true });
    }
  } catch (error) {
    toast(error.message);
  }
});

// ---------- The plan's free resets and the claude.ai reading ----------

function paceText(p) {
  if (!p) return t("No pace yet: the plan's week is measured on the next agent run.");
  const values = { used: percent(p.used), elapsed: percent(p.elapsed), points: Math.round(Math.abs(p.margin) * 100) };
  if (p.status === 'slack') return t('{used} of the week used with {elapsed} of it gone: {points} points of slack.', values);
  if (p.status === 'even') return t('{used} of the week used with {elapsed} of it gone: right on pace.', values);
  return t('{used} of the week used with only {elapsed} of it gone: {points} points ahead of pace.', values);
}

function readerPanel(reader) {
  const status = reader.status ?? {};
  let line = reader.enabled ? t('On, every {hours} h.', { hours: reader.everyHours }) : t('Off.');
  const login = reader.login ?? {};
  if (login.pid && !login.closed) line += ` ${t('The sign-in window is open: it closes by itself in a few minutes.')}`;
  else if (!reader.signedIn) line += ` ${t('Not signed in yet: open the sign-in window.')}`;
  if (reader.reading) line += ` ${t('Reading now…')}`;
  const read = [];
  if (status.read_at) read.push(t('Last read {when}: session {session}, week {week}.', { when: shortDate(status.read_at), session: percent(status.five_hour), week: percent(status.seven_day) }));
  if (status.error) read.push(t('The last attempt failed ({when}): {error}', { when: shortDate(status.attempted), error: status.error }));
  else if (status.warning) read.push(status.warning);
  return `<div class="panel">
      <div class="label">${esc(t('Reading claude.ai (optional)'))}</div>
      <p>${esc(line)}</p>
      ${read.map(r => `<p class="hint">${esc(r)}</p>`).join('')}
      ${status.excerpt?.length ? `<details><summary class="hint">${esc(t('What was read'))}</summary><pre>${esc(status.excerpt.join('\n'))}</pre></details>` : ''}
      ${hintHelp(t("When on, Chiefmate itself reads your account's usage page every few hours."), t("Never an agent: it opens the page with no window, in a browser profile of its own. It updates the free resets when the page shows them. The one thing it may click is a window reset: when you or the manager ask, or by itself with an account's automatic mode on; never the full reset, nor anything that costs money. See the risks in the README."), { key: 'reader' })}
      <div class="actions left">
        <button type="button" class="button secondary small" data-reader="${reader.enabled ? 'off' : 'on'}">${esc(reader.enabled ? t('Turn off') : t('Turn on'))}</button>
        ${reader.signedIn ? `<button type="button" class="button secondary small" data-reader="now"${reader.reading ? ' disabled' : ''}>${esc(t('Read now'))}</button>` : ''}
        ${reader.signIn || !reader.signedIn ? `<button type="button" class="button secondary small" data-reader="login">${esc(t('Open the sign-in window'))}</button>` : ''}
      </div>
    </div>`;
}

function drawPlan() {
  const { resets, pace, reader } = state.plan;
  const resetState = g => (g.used ? [t('Used'), 'neutral'] : g.available ? [t('Available'), 'ok'] : [t('Expired'), 'neutral']);
  const rows = resets.map(g => `<tr>
      <td class="num">${g.index}</td>
      <td class="num">${g.expires ? `${shortDate(g.expires)}${g.available ? ` (${esc(relative(g.expires))})` : ''}` : esc(t('unknown'))}</td>
      <td>${stateHtml(resetState(g))}</td>
      <td>${esc(g.note ?? '')}${g.source === 'claude.ai' ? `<span class="secondary">${esc(t('read on claude.ai'))}</span>` : ''}</td>
      <td class="row-actions">${g.available ? `<button type="button" class="button secondary small" data-reset-used="${g.index}">${esc(t('Mark used'))}</button>` : ''}<button type="button" class="button danger small" data-reset-remove="${g.index}">${esc(t('Remove'))}</button></td>
    </tr>`);
  const html = `<div class="usage-grid" style="margin-top:20px">
      <div class="panel">
        <div class="label">${esc(t("The plan's free resets"))}</div>
        ${meter(t("The week's pace"), pace?.used, pace ? t('{used} used · {elapsed} of the week gone', { used: percent(pace.used), elapsed: percent(pace.elapsed) }) : '—')}
        <p class="hint">${esc(paceText(pace))}</p>
        ${resets.length ? `<table class="table"><thead><tr><th>#</th><th>${esc(t('Expires'))}</th><th>${esc(t('Status'))}</th><th>${esc(t('Note'))}</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table>` : `<div class="empty">${esc(t('No free resets recorded.'))}</div>`}
        ${hintHelp(t("Claude Code doesn't report them: record them below."), t('The command line records them too: node src/cli.mjs reset-grant. You get an alert when the week passes 90% with one available, and 3 days and 1 day before one expires unused.'), { key: 'resets' })}
      </div>
      ${readerPanel(reader)}
    </div>`;
  draw('#plan', html, html);
}

// ---------- Planning ----------

const priorityLabel = p => ({ high: t('High'), medium: t('Medium'), low: t('Low') })[p] ?? p;
function maintenanceStage(stage) {
  return ({
    investigating: t('Investigating'), implementing: t('Implementing'), testing: t('Testing'),
    reviewing: t('Reviewing'), installing: t('Installing'), recording: t('Recording the result'), waiting: t('Waiting'),
  })[stage] ?? stage;
}

function reservationSummary(c) {
  const idle = Date.now() + skew - Date.parse(c.updated) >= 30 * 60_000;
  const dates = t('Reserved since {start} · last update {last}', { start: shortDate(c.started), last: shortDate(c.updated) });
  return `<div class="reservation-summary"><strong>${esc(c.session)} · ${esc(maintenanceStage(c.stage))}</strong>
    <div>${esc(dates)}</div>${c.worktree ? `<div>${esc(t('Working copy · {folder}', { folder: c.worktree }))}</div>` : ''}
    ${idle ? `<strong class="board-warning">${esc(t('No update for at least 30 minutes. Still reserved.'))}</strong>` : ''}</div>`;
}

function reservationPanel(i) {
  if (!i.claim && !i.claimHistory?.length) return '';
  const c = i.claim;
  const controls = c && onThisComputer() && localStorage.getItem(OWNER_KEY) ? `
    <div class="reservation-actions" data-claim-id="${i.id}" data-number="${c.number}" data-updated="${esc(c.updated)}">
      <button type="button" class="button secondary small" data-reservation="free">${esc(t('Release reservation'))}</button>
      <details data-keep-open="transfer-${i.id}-${c.number}"><summary>${esc(t('Transfer reservation'))}</summary>
        <label>${esc(t('Paste the ID shown by plan identity in the receiving terminal.'))}
          <input type="text" data-target-session maxlength="23" autocomplete="off" spellcheck="false"></label>
        <button type="button" class="button secondary small" data-reservation="transfer">${esc(t('Transfer reservation'))}</button>
      </details>
    </div>` : '';
  const log = [...(i.claimHistory ?? []), ...(c ? [c] : [])].reverse().map(entry => {
    const end = { finish: t('Completed'), release: t('Released by the session'), free: t('Released by you'), transfer: t('Transferred by you') }[entry.action];
    return `<li><strong>#${entry.number} · ${esc(entry.session)}</strong>
      ${entry.steps.map(s => `<div>${esc([shortDate(s.at), maintenanceStage(s.stage), s.worktree, s.note].filter(Boolean).join(' · '))}</div>`).join('')}
      ${end ? `<div>${esc([shortDate(entry.ended), end, entry.target, entry.note].filter(Boolean).join(' · '))} ${prLink(entry.result)}</div>` : ''}</li>`;
  }).join('');
  return `<section class="part reservation"><div class="sh"><h2>${esc(t('Maintenance reservation'))}</h2></div>
    ${c ? reservationSummary(c) : ''}${controls}
    <details data-keep-open="reservations-${i.id}"><summary>${esc(t('Reservation history'))}</summary><ol>${log}</ol></details></section>`;
}

// Send the version actually shown when the owner clicked. A newer update,
// even from the same terminal, invalidates the confirmation on the server.
$('#task-main').addEventListener('click', async event => {
  const button = event.target.closest('[data-reservation]');
  if (!button || !onThisComputer()) return;
  const box = button.closest('[data-claim-id]');
  const { claimId, number, updated } = box.dataset;
  const item = planItemsNow().find(i => i.id === Number(claimId));
  if (item?.claim?.updated !== updated || item.claim.number !== Number(number)) return toast(t('This reservation changed. Check the current session before continuing.'));
  const action = button.dataset.reservation;
  const transfer = action === 'transfer';
  const target = transfer ? box.querySelector('input').value.trim() : undefined;
  if (transfer && (!/^(codex|claude)-[a-f0-9]{16}$/.test(target) || target === item.claim.session)) {
    return toast(t('Enter a different session ID from the receiving terminal.'));
  }
  const text = transfer ? t('Transfer {item} from {session} to {target}?', { item: itemRef(item), session: item.claim.session, target })
    : t('Release {item} held by {session}? It will be available again.', { item: itemRef(item), session: item.claim.session });
  if (!await confirmDialog(item.title, text, button.textContent, t('Check that the previous session has stopped. This leaves its terminal and files untouched.'))) return;
  button.disabled = true;
  try {
    await api('/api/planning/claim', { action, id: item.id, number: Number(number), updated, target });
    toast(transfer ? t('Reservation transferred.') : t('Reservation released.'));
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
    await refresh();
  }
});

function planState(status, item = null) {
  if (item?.claim) return [t('Reserved'), 'info'];
  // One waiting on a pull request someone else reviews ("waitsReview", src/pushes.mjs): theirs, not yours.
  const delivery = item && status === 'waiting_owner' && deliveryFor(item);
  if (delivery && managerSettles(delivery)) return [t('With the manager'), 'info'];
  if (item && status === 'triaged' && boardCard(item) && managerSettles(boardCard(item))) return [t('With the manager'), 'info'];
  if (item?.withManager && ['waiting_owner', 'triaged'].includes(status)) return [t('With the manager'), 'info'];
  if (status === 'waiting_owner' && item?.waitsReview) return [t('Waiting for a third-party review'), 'info'];
  switch (status) {
    case 'proposed': return [t('Proposed'), 'neutral'];
    case 'triaged': return [t('Waiting for your decision'), 'warn'];
    case 'approved': return [t('Approved, waiting its turn'), 'info'];
    case 'discarded': return [t('Discarded'), 'neutral'];
    case 'future': return [t('Future'), 'neutral'];
    case 'todo': return [t('To do'), 'neutral'];
    case 'queued': return [t('Queued'), 'info'];
    case 'in_progress': return [t('In progress'), 'info'];
    case 'waiting_owner': return [t('Waiting for your action'), 'warn'];
    case 'done': return [t('Completed'), 'ok'];
    default: return [status ?? '', 'neutral'];
  }
}
const planFilter = { query: '', project: '', priority: '', status: 'open', sort: 'priority' };
let editingItem = null; // the item being edited in place: the list is not redrawn meanwhile
const planOptions = (list, selected) => list.map(([value, label]) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');
const planItemsNow = () => state?.planning?.items ?? [];
const CLOSED_ITEMS = ['done', 'discarded'];
const openItem = i => !i.archived && !CLOSED_ITEMS.includes(i.status);
const byRank = (a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.id - b.id;
// The manager's triaged proposals, in the owner's order: what the owner decides with "Do", "Later" or "Discard".
const decisionItems = () => planItemsNow().filter(i => !i.archived && !archived(i.project) && i.status === 'triaged').sort(byRank);
const approvedItems = () => planItemsNow().filter(i => !i.archived && !archived(i.project) && i.status === 'approved').sort(byRank);
const recommendLabel = r => ({ now: t('Do now'), later: t('Later'), discard: t('Discard') })[r] ?? r ?? '';
const firstLine = text => String(text ?? '').split('\n').find(l => l.trim())?.trim() ?? '';
let dragging = null; // the decision being dragged: the panel is not redrawn meanwhile

/** The projects in the settings, then any other name the items use (from the board the manager kept before). */
function planProjects() {
  const list = state.projects.map(p => [p.id, p.name ?? p.id]);
  for (const i of planItemsNow()) if (i.project && !list.some(([id]) => id === i.project)) list.push([i.project, i.project]);
  return list;
}

/** A select's projects (planProjects), the owner's sections each in a group of its name (ui/sections.js). */
const projectOptions = (list, selected) => optionGroups(list.map(pair => [pair[0], planOptions([pair], selected)]), optionSection, { esc });

function prLink(pr) {
  if (!pr) return '';
  const number = /\/pull\/(\d+)/.exec(pr)?.[1];
  const repo = pullRequestLabel(pr);
  const text = repo ? repo.split('/')[1] : number ? `PR #${number}` : pr;
  return /^https?:\/\//.test(pr) ? `<a href="${esc(pr)}" title="${esc(repo ?? pr)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text);
}

function planLinks(i) {
  const parts = [];
  if (i.run) parts.push(`<a href="#log/${encodeURIComponent(i.run)}" title="${esc(runTitle(i.run))}">${esc(t('See the run'))}</a>`);
  if (i.pr) parts.push(prLink(i.pr));
  return parts.map(p => `<div>${p}</div>`).join('') || '<span class="hint">—</span>';
}

// The board level belongs to the proposal. The delivery has its own decision.
function deliveryFor(i) {
  if (i.status !== 'waiting_owner') return null;
  return decisionsNow().find(c => c.kind === 'merge' && c.project === i.project &&
    ((i.run && i.run === c.run) || (i.pr && i.pr === c.url) || (c.item === i.id && !i.run && !i.pr)));
}

function boardCard(i) {
  if (!['triaged', 'waiting_owner'].includes(i.status)) return null;
  return deliveryFor(i) ?? decisionsNow().find(c => c.project === i.project && c.item === i.id && c.kind !== 'merge');
}

function ownerWaiting(i, onlyBoard = false) {
  if (!['triaged', 'waiting_owner'].includes(i.status) || i.withManager || i.waitsReview) return false;
  const card = boardCard(i);
  if (card) return !onlyBoard && !card.standing && !card.seen && ownerDecides(card);
  return i.status === 'waiting_owner';
}

function approvalWords(i) {
  const card = deliveryFor(i);
  return [i.level && t('Task level {level}', { level: i.level }),
    card?.approval && t('Delivery level {level}', { level: card.approval })].filter(Boolean).join(' · ');
}

function liveBoardSignal(i) {
  if (!online) return '';
  return boardSignal(i, going(), queueOrder());
}

function boardNote(i) {
  const signal = liveBoardSignal(i);
  const warnings = {
    unlinked: t('No linked run'),
    ended: t('Linked run ended'),
    unknown: t('Not in the live queue'),
    paused: t('Paused'),
    blocked: t('Blocked'),
  };
  const text = warnings[signal];
  return text ? `<span class="board-warning">${icon('warn')}${esc(text)}</span>` : '';
}

function decisionLink(i) {
  const card = boardCard(i);
  if (!card || card.standing) return '';
  const who = card.hold ? t('On hold') : managerSettles(card) ? t('With the manager') : t('Waiting for a third-party review');
  return ownerDecides(card)
    ? `<a href="#decisions" class="board-decision" data-prerequisite="${esc(card.id)}">${esc(card.seen ? t('Left for later') : t('Open decision'))} →</a>`
    : `<span class="secondary">${esc(who)}</span>`;
}

function planRow(i) {
  if (editingItem === i.id) {
    return `<tr class="plan-row editing" data-item="${i.id}"><td class="num">${esc(itemRef(i))}</td><td colspan="6">
      <div class="fields">
        <label><span>${esc(t('Title'))}</span><input data-edit="title" type="text" maxlength="200" value="${esc(i.title)}"></label>
        <label><span>${esc(t('Project'))}</span><select data-edit="project">${projectOptions(planProjects(), i.project)}</select></label>
        <label><span>${esc(t('Matter (optional)'))}</span><input data-edit="matter" type="text" maxlength="60" value="${esc(i.matter ?? '')}" list="plan-edit-matters"><datalist id="plan-edit-matters">${matterOptions(matterList(planItemsNow(), i.project), esc)}</datalist></label>
      </div>
      <label><span>${esc(t('Description (optional)'))}</span><textarea data-edit="description" rows="3" maxlength="4000">${esc(i.description ?? '')}</textarea></label>
      <div class="fields">
        <label><span>${esc(t('Run (optional)'))}</span><input data-edit="run" type="text" maxlength="80" value="${esc(i.run ?? '')}"></label>
        <label><span>${esc(t('Pull request (optional)'))}</span><input data-edit="pr" type="text" maxlength="300" value="${esc(i.pr ?? '')}"></label>
      </div>
      <div class="actions left"><button type="button" class="button small" data-plan-save="${i.id}">${esc(t('Save'))}</button><button type="button" class="button secondary small" data-plan-cancel>${esc(t('Cancel'))}</button></div>
    </td></tr>`;
  }
  const dates = t('Created {created} · updated {updated}', { created: shortDate(i.created), updated: shortDate(i.updated) });
  const priorities = state.planning.priorities.map(p => [p, priorityLabel(p)]);
  const statuses = state.planning.statuses.map(s => [s, planState(s, s === i.status ? i : null)[0]]);
  // Who proposed it, who would do it, the manager's recommendation and, when discarded, why.
  const about = [
    i.proposed_by === 'owner' ? t('Proposed by you') : i.proposed_by ? t('Proposed by {who}', { who: agentName(i.proposed_by, i.project) }) : '',
    i.agent ? t('for {agent}', { agent: agentName(i.agent, i.project) }) : '',
    i.tool && i.tool !== 'claude' ? t('on {tool}', { tool: TOOL_LABELS[i.tool] ?? i.tool }) : '',
    i.recommend ? t('manager: {recommendation}', { recommendation: recommendLabel(i.recommend) }) + (i.recommend_note ? ` (${i.recommend_note})` : '') : '',
    i.status === 'discarded' ? t('discarded: {reason}', { reason: i.discard_reason || t('no reason given') }) : '',
    // The pull requests it names only in its text, once merged or closed on GitHub (followCitedPrs, src/planning.mjs).
    ...Object.values(i.pr_outcomes ?? {}).map(o => {
      const fill = { number: /\/pull\/(\d+)/.exec(o.url ?? '')?.[1] ?? '?', date: shortDate(o.at ?? o.seen) };
      const repo = pullRequestLabel(o.url)?.split(' #')[0];
      return [repo, o.state === 'merged' ? t('PR #{number} merged on GitHub on {date}', fill) : t('PR #{number} closed on GitHub without merging on {date}', fill)].filter(Boolean).join(' · ');
    }),
  ].filter(Boolean).join(' · ');
  return `<tr class="plan-row plan-${esc(i.status)}${i.archived ? ' archived' : ''}" data-item="${i.id}">
    <td class="num">${tidHtml(i)}</td>
    <td><a class="primary" href="${taskHash(i.id)}" data-row>${faceChip(i.agent, i.project)}${esc(i.title)}</a>${i.claim ? reservationSummary(i.claim) : ''}${i.description ? `<span class="secondary plan-summary">${esc(firstLine(i.description))}</span>` : ''}
      <details class="plan-notes" data-keep-open="plan:${i.id}"><summary>${esc(t('Details'))}</summary>
        ${i.description ? `<span class="secondary plan-description">${esc(i.description)}</span>` : ''}${about ? `<span class="secondary">${esc(about)}</span>` : ''}<span class="secondary">${esc(dates)}${i.archived ? ` · ${esc(t('archived {when}', { when: shortDate(i.archived) }))}` : ''}</span>
      </details></td>
    <td>${projectLink(i.project)}${i.matter ? `<span class="secondary plan-matter">${esc(i.matter)}</span>` : ''}</td>
    <td><select class="inline-select priority-${esc(i.priority)}" data-plan-field="priority"${i.claim ? ' disabled' : ''} aria-label="${esc(t('Priority'))}">${planOptions(priorities, i.priority)}</select></td>
    <td><select class="inline-select state-${planState(i.status, i)[1]}" data-plan-field="status"${i.claim ? ' disabled' : ''} aria-label="${esc(t('Status'))}">${planOptions(statuses, i.status)}</select><span class="secondary">${esc(approvalWords(i))}</span>${boardNote(i)}${decisionLink(i)}</td>
    <td${i.run || i.pr ? '' : ' class="nothing"'}>${planLinks(i)}</td>
    <td class="row-actions"><div class="plan-actions">${i.claim ? `<a href="${taskHash(i.id)}" class="board-decision">${esc(t('Reservation'))} →</a>` : i.archived || i.status === 'discarded'
      ? `<button type="button" class="button secondary small" data-plan-restore="${i.id}">${esc(t('Restore'))}</button>`
      : `<details class="plan-menu"><summary class="button secondary small">${esc(t('Actions'))} ▾</summary><button type="button" class="button secondary small" data-plan-edit="${i.id}">${esc(t('Edit'))}</button><button type="button" class="button secondary small" data-plan-archive="${i.id}">${esc(t('Archive'))}</button></details>`}</div></td>
  </tr>`;
}

$('#board-search').addEventListener('input', event => {
  planFilter.query = event.target.value;
  if (editingItem === null) drawPlanning();
});
$('#board-toggle').addEventListener('click', event => {
  const button = event.currentTarget;
  button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
});
$('#new-board-item').addEventListener('click', event => {
  event.preventDefault();
  $('#plan-form').scrollIntoView({ block: 'start' });
  if (!touchScreen()) $('#plan-form [name="title"]').focus();
});

function visibleItems() {
  const f = planFilter;
  const matches = searchWords(f.query);
  const codes = projectCodes();
  const list = planItemsNow().filter(i =>
    matches([taskRef(i, codes), `#${i.id}`, i.title, i.matter, i.project, projectName(i.project), pullRequestLabel(i.pr), i.claim?.session, i.claim?.worktree])
    && (f.status === 'archived' ? !!i.archived : !i.archived)
    && (f.status === 'open' ? !CLOSED_ITEMS.includes(i.status)
      : f.status === 'reserved' ? !!i.claim
      : f.status === 'check' ? ['unlinked', 'ended', 'unknown'].includes(liveBoardSignal(i))
      : f.status === 'waiting' || f.status === 'board-only' ? ownerWaiting(i, f.status === 'board-only')
      // "Waiting for your action": not one waiting for someone else's review ("waitsReview")
      : ['all', 'archived'].includes(f.status) || (i.status === f.status && !(f.status === 'waiting_owner' && i.waitsReview)))
    && (!f.project || i.project === f.project) && (!f.priority || i.priority === f.priority));
  if (f.sort === 'updated') list.sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''));
  else if (f.sort === 'number') list.sort((a, b) => a.id - b.id);
  return list; // "priority": the server's order (priority, then what needs you, then the number)
}

function drawPlanning(force = false) {
  if (!state?.planning) return;
  const items = planItemsNow();
  const deciding = decisionItems();
  const approved = approvedItems();
  // The board's items waiting for you: with a card, counted as Needs you counts them (the pulse: not level 1, "not now"
  // or on hold); with none, here.
  const needs = (online ? state.pulse?.board : null) ?? needsItems().filter(n => n.item != null).length;
  const here = (online ? state.pulse?.boardWaiting : null) ?? 0;

  // The proposals in your order, which you can drag; each is decided by its card in Needs you.
  const decision = i => `<li class="plan-decision" data-item="${i.id}" draggable="true" title="${esc(t('Drag to change the order'))}">
        <span class="plan-grip" aria-hidden="true">⋮⋮</span>
        ${face(member(i.agent, i.project), 'still', 22)}
        <div class="plan-decision-text">
          <span class="primary">${esc(itemRef(i))} ${esc(i.title)}</span>
          ${i.description ? `<span class="secondary">${esc(firstLine(i.description))}</span>` : ''}
          <span class="hint">${projectLink(i.project)} · ${esc(t('for {agent}', { agent: agentName(i.agent, i.project) }))} · ${esc(priorityLabel(i.priority))}</span>
          <span class="plan-recommend recommend-${esc(i.recommend ?? '')}">${esc(t('The manager recommends: {recommendation}', { recommendation: recommendLabel(i.recommend) }))}${i.recommend_note ? ` · ${esc(i.recommend_note)}` : ''}</span>
        </div>
      </li>`;
  // What waits for you on the board is decided in Needs you: here one line that leads there and, with two proposals or
  // more, their order (by dragging; one at a time per project, in this order).
  const order = deciding.length > 1
    ? `<details class="plan-order" data-keep-open="plan-order"><summary>${esc(t('Order of the proposals ({count})', { count: deciding.length }))}</summary>
      <p class="hint">${esc(t('Drag to change the order: once approved, they run one at a time per project, in this order.'))}</p>
      <ol>${deciding.map(decision).join('')}</ol></details>`
    : '';
  const line = needs
    ? `<p class="plan-needs">${esc(t('{count} {count:item|items} of the board {count:waits|wait} for you in Needs you.', { count: needs }))} <a class="button small" href="#needs-you">${esc(t('Open Needs you'))}</a></p>`
    : '';
  const hereLine = here
    ? `<p class="plan-needs plan-here">${esc(t('{count} {count:item waits|items wait} for your action here, on the board.', { count: here }))} <button type="button" class="button secondary small" data-plan-quick="board-only">${esc(t('Show them'))}</button></p>`
    : '';
  const shortcuts = [
    needs ? `<a class="button small" href="#needs-you">${esc(t('Pending items'))} · ${needs}</a>` : '',
    here ? `<button class="button secondary small" type="button" data-plan-quick="board-only">${esc(t('Only on the board'))} · ${here}</button>` : '',
  ].join('');
  const decisions = line || hereLine || order ? `<div class="panel plan-decisions"><div class="plan-shortcuts">${shortcuts}</div>${line}${hereLine}${order}</div>` : '';
  const turn = approved.length
    ? `<div class="plan-turn hint">${esc(t('Approved, waiting their turn:'))} ${approved.map(i => `<span class="num">${esc(itemRef(i))}</span> ${esc(i.title)}${i.agent ? ` (${esc(agentName(i.agent, i.project))})` : ''}`).join(' · ')}</div>`
    : '';
  // Your last decisions here that can still be undone (in the last hour; all of them are in Decisions' history).
  const hour = Date.now() - 3600_000;
  const recent = decisionLogNow().filter(e => e.kind === 'plan' && e.canUndo && e.by === 'owner' && Date.parse(e.at) > hour).slice(0, 3);
  const undo = recent.length
    ? `<div class="plan-turn plan-undo hint">${esc(t('Decided just now:'))} ${recent.map(e => `<span><span class="num">#${esc(e.ref)}</span> ${esc(e.title)} (${esc(decisionWord(e.to))}) <button type="button" class="button secondary small" data-undo="${esc(e.id)}">${esc(t('Undo'))}</button></span>`).join(' ')}</div>`
    : '';
  const highlight = decisions + turn + undo;
  if (!$('#planning-waiting').contains(document.activeElement) && !dragging) draw('#planning-waiting', highlight, highlight);

  // Quick filters: the proposals, what waits for you and what was discarded, each with its count.
  const count = status => items.filter(i => !i.archived && !archived(i.project) && (status === 'waiting' ? ownerWaiting(i) : i.status === status)).length;
  const checkCount = items.filter(i => !archived(i.project) && ['unlinked', 'ended', 'unknown'].includes(liveBoardSignal(i))).length;
  const reserved = items.filter(i => i.claim && !archived(i.project)).length;
  const quick = [['open', t('Open items')], ...(reserved || planFilter.status === 'reserved' ? [['reserved', t('Reserved'), reserved]] : []), ['waiting', t('Waiting for you'), count('waiting')], ['check', t('Check status'), checkCount], ['proposed', t('Proposed items'), count('proposed')], ['discarded', t('Discarded items'), count('discarded')], ['all', t('All')]]
    .map(([key, label, n]) => `<button type="button" aria-pressed="${planFilter.status === key}" class="tab${planFilter.status === key ? ' active' : ''}" data-plan-quick="${key}">${esc(label)}${n ? `<span class="counter">${n}</span>` : ''}</button>`).join('');
  draw('#planning-quick', quick, quick);

  const projects = planProjects();
  const active = [planFilter.project, planFilter.priority, planFilter.status !== 'open', planFilter.sort !== 'priority'].filter(Boolean).length;
  $('#board-toggle').textContent = active ? t('Filters ({count})', { count: active }) : t('Filters');
  $('#board-search').disabled = editingItem !== null;
  const filters = `<label><span>${esc(t('Project'))}</span><select data-plan-filter="project">${planOptions([['', t('All projects')]], planFilter.project)}${projectOptions(projects, planFilter.project)}</select></label>
    <label><span>${esc(t('Priority'))}</span><select data-plan-filter="priority">${planOptions([['', t('All priorities')], ...state.planning.priorities.map(p => [p, priorityLabel(p)])], planFilter.priority)}</select></label>
    <label><span>${esc(t('Status'))}</span><select data-plan-filter="status">${planOptions([['open', t('Open (not completed)')], ['reserved', t('Reserved')], ['waiting', t('Waiting for your decision or action')], ['board-only', t('Only on the board')], ['check', t('Check status')], ['all', t('All')], ...state.planning.statuses.map(s => [s, planState(s)[0]]), ['archived', t('Archived')]], planFilter.status)}</select></label>
    <label><span>${esc(t('Order'))}</span><select data-plan-filter="sort">${planOptions([['priority', t('By priority')], ['updated', t('Recently updated')], ['number', t('By number')]], planFilter.sort)}</select></label>`;
  if (!$('#planning-filters').contains(document.activeElement)) draw('#planning-filters', filters, filters);

  for (const filter of document.querySelectorAll('[data-plan-quick], [data-plan-filter]')) filter.disabled = editingItem !== null;

  // The form's lists: filled again only when the projects change, so what you chose stays.
  const formProjects = projects.map(([id]) => `${id}:${optionSection(id)?.name ?? ''}`).join('|');
  if ($('#plan-project').dataset.list !== formProjects) {
    const chosen = $('#plan-project').value;
    $('#plan-project').innerHTML = projectOptions(projects, chosen || projects[0]?.[0]);
    $('#plan-project').dataset.list = formProjects;
  }
  fillPlanMatters();
  if (!$('#plan-priority').options.length) $('#plan-priority').innerHTML = planOptions(state.planning.priorities.map(p => [p, priorityLabel(p)]), 'medium');
  if (!$('#plan-status').options.length) $('#plan-status').innerHTML = planOptions(state.planning.statuses.map(s => [s, planState(s)[0]]), 'todo');

  // Not while you edit an item or have one of its lists open.
  if (!force && (editingItem !== null || $('#planning-list').contains(document.activeElement))) return;
  // the items of an archived project (hibernated or retired) in the folded section at the end, under another name than
  // the board's own "Archived" filter; all of them in view when that project is the one filtered
  const [list, aside] = planFilter.project ? [visibleItems(), []] : splitAside(visibleItems());
  const scope = planFilter.project ? `${projectName(planFilter.project)} · ` : '';
  $('#board-results').textContent = scope + t('{count} {count:item|items}', { count: list.length }) + (aside.length ? ` · ${t('Archived ({count})', { count: aside.length })}` : '');
  if (planFilter.status === 'check') $('#board-results').textContent += ' · ' + t('Check whether these tasks are manual or need a status update. Nothing has been changed.');
  const empty = items.length ? t('No item matches these filters.') : t('The board is empty. Add the first item below, or ask the manager.');
  const table = body => `<table class="table plan-table"><thead><tr><th>#</th><th>${esc(t('Item'))}</th><th>${esc(t('Project'))}</th><th>${esc(t('Priority'))}</th><th>${esc(t('Status'))}</th><th>${esc(t('Run or PR'))}</th><th></th></tr></thead><tbody>${body}</tbody></table>`;
  // in the archive, each project's items under a row of its name and badge: its state said once
  const byProject = rows => [...new Set(rows.map(i => i.project))].map(id => `<tr class="area-row archive-row"><th colspan="7" scope="colgroup">${projectLink(id)}${projectBadge(id)}</th></tr>${rows.filter(i => i.project === id).map(planRow).join('')}`).join('');
  const html = (list.length ? table(list.map(planRow).join('')) : `<div class="empty">${esc(empty)}</div>`)
    + asideFold('planning', aside.length, aside.length ? table(byProject(aside)) : '', t('From archived projects ({count})', { count: aside.length }));
  if (force) delete signatures['#planning-list'];
  if (draw('#planning-list', html, html) && editingItem !== null) {
    for (const control of document.querySelectorAll('#planning-list [data-plan-field], #planning-list .plan-actions button')) control.disabled = true;
  }
}

$('#planning-filters').addEventListener('change', event => {
  const key = event.target.dataset.planFilter;
  if (!key) return;
  planFilter[key] = event.target.value;
  event.target.blur();
  drawPlanning(true);
});

for (const box of ['#planning-quick', '#planning-waiting']) {
  $(box).addEventListener('click', event => {
    const button = event.target.closest('[data-plan-quick]');
    if (!button) return;
    planFilter.status = button.dataset.planQuick;
    if (box === '#planning-waiting') planFilter.project = planFilter.priority = planFilter.query = $('#board-search').value = ''; // every project's, as the line counts
    delete signatures['#planning-filters'];
    drawPlanning(true);
  });
}

$('#planning-waiting').addEventListener('dragstart', event => {
  const row = event.target.closest('.plan-decision[draggable]');
  if (!row) return;
  dragging = row;
  row.classList.add('dragging');
  event.dataTransfer.effectAllowed = 'move';
});
$('#planning-waiting').addEventListener('dragover', event => {
  const over = event.target.closest('.plan-decision');
  if (!dragging || !over || over === dragging) return;
  event.preventDefault();
  const { top, height } = over.getBoundingClientRect();
  over.parentElement.insertBefore(dragging, event.clientY > top + height / 2 ? over.nextSibling : over);
});
$('#planning-waiting').addEventListener('dragend', async () => {
  if (!dragging) return;
  const list = dragging.parentElement;
  dragging.classList.remove('dragging');
  dragging = null;
  const ids = [...list.querySelectorAll('[data-item]')].map(r => Number(r.dataset.item));
  if (ids.join() !== decisionItems().map(i => i.id).join()) await changeItem({ action: 'reorder', ids }, t('Order saved.'));
  else drawPlanning(true);
});

/** Sends a change of the board; "done" is the toast's text, or a function given the answer. */
async function changeItem(body, done) {
  try {
    const answer = await api('/api/planning', body);
    if (typeof done === 'function') done(answer);
    else if (done) toast(done);
  } catch (error) {
    toast(error.message);
  }
  if (document.activeElement && $('#planning-list').contains(document.activeElement)) document.activeElement.blur();
  await refresh();
  drawPlanning(true);
}

// ---------- Project radar ----------

function radarState(status) {
  switch (status) {
    case 'new': return [t('New idea'), 'info'];
    case 'studying': return [t('In study'), 'warn'];
    case 'chosen': return [t('Chosen'), 'accent'];
    case 'project': return [t('Became a project'), 'ok'];
    case 'discarded': return [t('Idea discarded'), 'neutral'];
    default: return [status ?? '', 'neutral'];
  }
}
const RADAR_ORDER = ['new', 'studying', 'chosen', 'project', 'discarded'];
const radarIdeasNow = () => state?.radar?.ideas ?? []; // the server's order: highest potential first
const scoreLabel = key => ({ potential: t('Potential'), effort: t('Effort'), risk: t('Risk') })[key];
const radarLink = l => (l.url ? `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.name || l.url)}</a>` : esc(l.name));

/** A score from 1 to 5 as five squares, with the number for those who don't count them. */
function radarScore(key, value) {
  const pips = [1, 2, 3, 4, 5].map(n => `<i${n <= value ? ' class="on"' : ''}></i>`).join('');
  return `<span class="radar-score score-${key}" title="${esc(`${scoreLabel(key)}: ${value}/5`)}"><span class="radar-score-name">${esc(scoreLabel(key))}</span><span class="radar-pips" aria-hidden="true">${pips}</span><span class="num">${value}/5</span></span>`;
}

/** The trend series as a small line, with its first and last points written out. */
function radarSpark(series) {
  if (!series?.length || series.length < 2) return '';
  const values = series.map(p => p.value);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const [w, h] = [120, 28];
  const x = n => 2 + (n * (w - 4)) / (series.length - 1);
  const y = v => (high === low ? h / 2 : h - 3 - ((v - low) * (h - 6)) / (high - low));
  const points = series.map((p, n) => `${x(n).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const [first, last] = [series[0], series.at(-1)];
  const title = series.map(p => `${p.label}: ${p.value}`).join(' · ');
  return `<div class="radar-trend" title="${esc(title)}"><span class="radar-score-name">${esc(t('Trend'))}</span>
    <svg class="radar-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(title)}"><polyline points="${points}"/><circle cx="${x(series.length - 1).toFixed(1)}" cy="${y(last.value).toFixed(1)}" r="2.5"/></svg>
    <span class="hint">${esc(`${first.label}: ${first.value} → ${last.label}: ${last.value}`)}</span></div>`;
}

// A score pair can contain many ideas. A cell opens that exact set.
function radarChart(ideas, selected) {
  if (!ideas.length && !selected) return '';
  const counts = new Map();
  for (const i of ideas) counts.set(scoreCell(i), (counts.get(scoreCell(i)) ?? 0) + 1);
  const scale = [1, 2, 3, 4, 5];
  const cell = (p, e) => {
    const key = `${p}-${e}`;
    const count = counts.get(key) ?? 0;
    const label = t('Potential {potential}, effort {effort}, {count} {count:idea|ideas}', { potential: p, effort: e, count });
    return `<button type="button" data-score-cell="${key}" aria-pressed="${key === selected}" aria-label="${esc(label)}"
      ${!count && key !== selected ? 'disabled' : ''}>${count || '–'}</button>`;
  };
  const grid = [...scale].reverse().map(p => `<span>${p}</span>${scale.map(e => cell(p, e)).join('')}`).join('');
  const selection = selected ? `<button class="button secondary small" type="button" data-score-cell="">${esc(t('Clear score selection'))}</button>` : '';
  return `<details class="score-map" data-keep-open="score-map"${selected ? ' open' : ''}>
    <summary>${icon('grid')}${esc(t('Potential by effort'))} · ${esc(t('{count} active {count:idea|ideas}', { count: ideas.length }))}</summary>
    <div class="score-layout"><div><div class="label">${esc(t('Potential'))} ↑</div>
    <div class="score-grid">${grid}<span></span>${scale.map(e => `<span>${e}</span>`).join('')}</div>
    <div class="label">${esc(t('Effort'))} →</div></div>
    <div><p>${esc(t('Each number counts ideas. Select it to see the matching cards below.'))}</p>${selection}</div></div></details>`;
}

function reviewWord(key) {
  return ({ investigate: t('Worth investigating'), changed: t('Removed after review'), excluded: t('Screened out'), unknown: t('No classification recorded') })[key];
}

function radarCard(i) {
  const f = i.fundamentals ?? {};
  const field = (label, value) => (value ? `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>` : '');
  const linkList = list => list.map(l => `<li>${radarLink(l)}</li>`).join('');
  const actions = ['new', 'studying'].includes(i.status)
    ? `<div class="radar-actions"><button type="button" class="button" data-radar="choose">${esc(t('I want this'))}</button>${i.status === 'new' ? `<button type="button" class="button secondary" data-radar="later">${esc(t('Later'))}</button>` : ''}<button type="button" class="button danger" data-radar="discard">${esc(t('Discard'))}</button></div>`
    : i.status === 'chosen'
      ? `<p class="radar-note">${esc(t('Chosen: on the planning board as #{n}, for the manager to turn into a project.', { n: i.plan ?? '?' }))} <a href="#planning">${esc(t('Open the planning'))}</a></p>`
      : `<p class="radar-note">${esc(t('It became a project.'))} ${i.project ? projectLink(i.project) + projectBadge(i.project, true) : ''}</p>`;
  return `<article class="panel radar-card" id="radar-idea-${i.id}" data-idea="${i.id}">
    <div class="radar-head"><span class="num">#${i.id}</span><h3>${esc(i.title)}</h3>${stateHtml(radarState(i.status))}</div>
    <div class="idea-origin"><strong data-review="${reviewTag(i)}">${esc(reviewWord(reviewTag(i)))}</strong>
      <span>${esc(trackOf(i.title) || t('No track'))}</span>
      <span>${esc(t('Updated {when}', { when: whenShort(i.updated ?? i.created) }))}</span>
      ${i.project && i.status !== 'project' ? projectLink(i.project) : ''}
      ${i.plan ? `<a href="${esc(taskHash(i.plan))}">${esc(t('Item #{number}', { number: i.plan }))}</a>` : ''}</div>
    <p class="radar-summary">${esc(i.summary)}</p>
    <div class="radar-scores">${['potential', 'effort', 'risk'].map(k => radarScore(k, i.scores[k])).join('')}</div>
    ${radarSpark(i.series)}
    ${actions}
    <details class="radar-more"><summary>${esc(t('Fundamentals and sources'))}</summary><dl>
      ${field(t('Problem'), i.problem)}${field(t('Audience'), i.audience)}${field(t('Market or demand'), f.market)}
      ${f.competitors?.length ? `<dt>${esc(t('Competitors'))}</dt><dd><ul>${linkList(f.competitors)}</ul></dd>` : ''}
      ${field(t('Search trend or interest'), f.trend)}${i.series?.length ? field(t('Trend series'), i.series.map(p => `${p.label}: ${p.value}`).join(' · ')) : ''}
      ${field(t('Revenue model'), f.revenue)}${field(t('Advantage of {owner}', { owner: state.owner || t('the owner') }), f.advantage)}${field(t('Risks'), f.risks)}
      <dt>${esc(t('Sources'))}</dt><dd><ul>${linkList(i.sources ?? [])}</ul></dd>
      ${field(t('Added'), shortDate(i.created))}
    </dl></details>
  </article>`;
}

// The owner's filters and order (ui/radar.js), kept in this browser.
let radarFilters = readRadarFilters(localStorage.getItem(RADAR_KEY));
function setRadarFilters(changes) {
  radarFilters = { ...radarFilters, ...changes };
  try {
    localStorage.setItem(RADAR_KEY, JSON.stringify(radarFilters));
  } catch { /* a full or blocked storage only loses the choice */ }
  drawRadar();
}

/** Above the ideas: the search and the order, then the filters (folded on a phone until the owner opens them). */
function radarFiltersHtml(f, tracks, inUse) {
  const option = (value, label, now) => `<option value="${esc(value)}"${String(now) === String(value) ? ' selected' : ''}>${esc(label)}</option>`;
  const pick = (key, label, options) => `<label class="radar-pick radar-pick-${key}"><span>${esc(label)}</span><select data-radar-filter="${key}">${options}</select></label>`;
  const levels = (key, words) => option(0, t('Any'), f[key]) + words.map(([n, word]) => option(n, word, f[key])).join('');
  const sorts = [['potential', t('Highest potential')], ['best', t('Best bet')], ['newest', t('Newest')], ['updated', t('Updated most recently')], ['effort', t('Least effort')]];
  const when = [['created:7', t('Added in the last 7 days')], ['created:30', t('Added in the last 30 days')], ['created:90', t('Added in the last 90 days')], ['updated:7', t('Updated in the last 7 days')], ['updated:30', t('Updated in the last 30 days')]];
  const trackOptions = tracks.length
    ? pick('track', t('Track'), option('', t('All tracks'), f.track) + tracks.map(x => option(x.track, `${x.track === NO_TRACK ? t('No track') : x.track} (${x.count})`, f.track)).join(''))
    : '';
  const open = f.open ?? false;
  const more = inUse ? ` <span class="counter">${inUse}</span>` : '';
  return `<div class="radar-filters">
    <div class="radar-find">
      <label class="radar-search"><span class="visually-hidden">${esc(t('Search the ideas'))}</span><input type="search" data-radar-filter="q" value="${esc(f.q)}" placeholder="${esc(t('Search title or summary'))}" maxlength="80" autocomplete="off" enterkeyhint="search"></label>
      ${pick('review', t('Screening'), option('', t('All classifications'), f.review) + ['investigate', 'changed', 'excluded', 'unknown'].map(k => option(k, reviewWord(k), f.review)).join(''))}
      ${pick('sort', t('Order'), sorts.map(([v, label]) => option(v, label, f.sort)).join(''))}
      <button type="button" class="button secondary small radar-more-toggle${inUse ? ' in-use' : ''}" data-radar-more aria-expanded="${open}" aria-controls="radar-filter-more">${esc(t('Filters'))}${more}</button>
    </div>
    <div class="radar-filter-more" id="radar-filter-more"${open ? '' : ' hidden'}>
      ${trackOptions}
      ${pick('potential', t('Potential'), levels('potential', [[3, t('3 or more')], [4, t('4 or more')], [5, t('Only 5')]]))}
      ${pick('effort', t('Effort'), levels('effort', [[2, t('Up to 2')], [3, t('Up to 3')], [4, t('Up to 4')]]))}
      ${pick('risk', t('Risk'), levels('risk', [[2, t('Up to 2')], [3, t('Up to 3')], [4, t('Up to 4')]]))}
      ${pick('when', t('Date'), option('', t('Any date'), f.when) + when.map(([v, label]) => option(v, label, f.when)).join(''))}
    </div>
  </div>`;
}

/** The Filters button's count of filters in use, without drawing the block (and its search box) again. */
function markRadarInUse(inUse) {
  const button = document.querySelector('#radar-filters [data-radar-more]');
  if (!button) return;
  button.classList.toggle('in-use', inUse > 0);
  let counter = button.querySelector('.counter');
  if (!inUse) {
    counter?.remove();
    button.textContent = t('Filters');
    return;
  }
  if (!counter) {
    button.append(' ');
    counter = button.appendChild(document.createElement('span'));
    counter.className = 'counter';
  }
  counter.textContent = String(inUse);
}

/** A radar idea of an archived project: the project it became, or its track ("Name: ...") naming one. */
const ideaArchived = i => archived(i.project) || archivedName(trackOf(i.title), archivedNow(), projectName);

function drawRadar() {
  if (!state?.radar) return;
  // an archived project's ideas leave the counts, the filters and the cards for the folded section at the end
  const [ideas, asleep] = splitArchived(radarIdeasNow(), i => (ideaArchived(i) ? 'archived' : null), new Set(['archived']));
  const f = radarFilters;
  const view = radarView(ideas, f);
  const fresh = ideas.filter(i => i.status === 'new').length;
  const freshLabel = fresh ? esc(t('{count} new {count:idea|ideas}', { count: fresh })) : '';
  draw('#counter-radar', freshLabel, freshLabel);
  $('#counter-radar').parentElement.title = fresh ? t('{count} new {count:idea|ideas} on the radar', { count: fresh }) : '';

  // First the plain summary: how many ideas, and what is up to you. Its counts by status are the status filter.
  const counts = RADAR_ORDER.map(s => [s, ideas.filter(i => i.status === s).length]).filter(([, n]) => n);
  const chip = ([s, n]) => {
    const on = f.statuses.includes(s);
    return `<button type="button" class="kind-chip radar-status${on ? ' active' : ''}" aria-pressed="${on}" data-radar-status="${s}">${stateHtml(radarState(s))}<span class="num">${n}</span></button>`;
  };
  const waiting = f.sort === 'potential'
    ? t('{count} new {count:idea waits|ideas wait} for you. Start at the top: the highest potential comes first.', { count: fresh })
    : t('{count} new {count:idea waits|ideas wait} for you.', { count: fresh });
  const investigate = radarView(ideas, { ...f, cell: '', review: 'investigate' }).cards.length;
  const summary = ideas.length
    ? `<div class="panel radar-overview"><p>${esc(fresh ? waiting : t('No new idea waiting for you. The crew adds more each week.'))}</p>
      <button type="button" class="radar-review" aria-pressed="${f.review === 'investigate'}" data-investigate>${esc(t('{count} to investigate', { count: investigate }))}</button>
      <span class="hint">${esc(t('Research leads only. No investment recommendation.'))}</span>
      <div class="radar-counts" role="group" aria-label="${esc(t('Show only these statuses'))}">${counts.map(chip).join('')}</div></div>`
    : `<div class="empty">${esc(t('The radar is empty. A weekly mission researches 2 to 4 ideas, with sources; ask the manager to create it.'))}</div>`;
  draw('#radar-summary', summary, summary);

  // The filters: the search box is not drawn again while the owner types in it. Its text and the count of filters in
  // use (which the first letter changes) are out of the signature; the Filters button's count is set in place.
  const tracks = view.tracks.map(x => `${x.track}:${x.count}`).join('|');
  const bar = ideas.length ? radarFiltersHtml(f, view.tracks, view.inUse) : '';
  draw('#radar-filters', ideas.length ? JSON.stringify({ ...f, q: null, tracks, lang: t('Filters') }) : '', bar);
  markRadarInUse(view.inUse);
  const clear = view.inUse && view.shown ? `<button type="button" class="link-button" data-radar-clear>${esc(t('Clear filters'))}</button>` : '';
  const count = ideas.length
    ? `<p class="radar-count"><span>${esc(t('Showing {shown} of {count} {count:idea|ideas}.', { shown: view.shown, count: view.total }))}${f.sort === 'best' ? ` <span class="hint">${esc(t('Best bet: high potential with low effort and risk.'))}</span>` : ''}</span>${clear}</p>`
    : '';
  draw('#radar-count', count, count);

  const chart = radarChart(view.grid, f.cell);
  draw('#radar-chart', chart, chart);
  const { discarded } = view;
  const none = ideas.length && !view.shown
    ? `<div class="empty">${esc(t('No idea matches these filters.'))} <button type="button" class="link-button" data-radar-clear>${esc(t('Clear filters'))}</button></div>`
    : '';
  const list = `${none}${view.cards.map(radarCard).join('')}${discarded.length
    ? `<details class="panel radar-discarded"${f.statuses.includes('discarded') ? ' open' : ''}><summary>${esc(t('Discarded ideas ({count})', { count: discarded.length }))}</summary><ul>${discarded.map(i => `<li data-idea="${i.id}"><span><span class="num">#${i.id}</span> ${esc(i.title)}${i.discard_reason ? ` <span class="hint">· ${esc(i.discard_reason)}</span>` : ''}</span><button type="button" class="button secondary small" data-radar="restore">${esc(t('Back to the radar'))}</button></li>`).join('')}</ul></details>`
    : ''}${asideFold('radar', asleep.length, asleep.map(radarCard).join(''))}`;
  draw('#radar-list', list, list);
}
$('#radar-summary').addEventListener('click', event => {
  if (event.target.closest('[data-investigate]')) {
    setRadarFilters({ review: radarFilters.review === 'investigate' ? '' : 'investigate', cell: '' });
    return;
  }
  const status = event.target.closest('[data-radar-status]')?.dataset.radarStatus;
  if (!status) return;
  const on = radarFilters.statuses.includes(status);
  setRadarFilters({ statuses: on ? radarFilters.statuses.filter(s => s !== status) : [...radarFilters.statuses, status] });
});
$('#radar-filters').addEventListener('input', event => {
  if (event.target.dataset.radarFilter === 'q') setRadarFilters({ q: event.target.value.slice(0, 80) });
});
$('#radar-filters').addEventListener('change', event => {
  const key = event.target.dataset.radarFilter;
  if (!key || key === 'q') return;
  const value = event.target.value;
  setRadarFilters({ [key]: ['potential', 'effort', 'risk'].includes(key) ? Number(value) : value });
});
$('#radar-filters').addEventListener('click', event => {
  const button = event.target.closest('[data-radar-more]');
  if (!button) return;
  const open = button.getAttribute('aria-expanded') !== 'true';
  setRadarFilters({ open });
});
$('#view-radar').addEventListener('click', event => {
  if (!event.target.closest('[data-radar-clear]')) return;
  delete signatures['#radar-filters']; // the search box is emptied too
  setRadarFilters(clearedFilters(radarFilters));
});
$('#radar-chart').addEventListener('click', event => {
  const cell = event.target.closest('[data-score-cell]')?.dataset.scoreCell;
  if (cell === undefined) return;
  setRadarFilters({ cell: radarFilters.cell === cell ? '' : cell });
  const button = document.querySelector(`[data-score-cell="${cell}"]`);
  button?.focus({ preventScroll: true });
  if (radarFilters.cell) $('#radar-count').scrollIntoView({ block: 'start' });
});

// "I want this", "Later", "Discard" and "Back to the radar".
$('#radar-list').addEventListener('click', async event => {
  const button = event.target.closest('[data-radar]');
  const row = button?.closest('[data-idea]');
  if (!row) return;
  const action = button.dataset.radar;
  const id = Number(row.dataset.idea);
  for (const b of row.querySelectorAll('button')) b.disabled = true;
  const done = {
    choose: t('Chosen: the manager gets it on the planning board to turn into a project.'),
    later: t('Left in study. It stays on the radar.'),
    discard: t('Discarded. It is at the bottom, where you can bring it back.'),
    restore: t('Back on the radar as a new idea.'),
  }[action];
  try {
    await api('/api/radar', { action, id });
    toast(done);
  } catch (error) {
    toast(error.message);
  }
  await refresh();
  delete signatures['#radar-list']; // the buttons come back after an error too
  drawRadar();
});

$('#planning-list').addEventListener('change', event => {
  const field = event.target.dataset.planField;
  const row = event.target.closest('[data-item]');
  if (!field || !row) return;
  changeItem({ action: 'set', id: Number(row.dataset.item), [field]: event.target.value });
});

$('#planning-list').addEventListener('click', event => {
  const button = event.target.closest('[data-plan-edit],[data-plan-save],[data-plan-cancel],[data-plan-archive],[data-plan-restore]');
  if (!button) return;
  const { planEdit, planSave, planArchive, planRestore } = button.dataset;
  if (planEdit) {
    editingItem = Number(planEdit);
    drawPlanning(true);
    $('#planning-list [data-edit="title"]')?.focus();
  } else if (planSave) {
    const row = button.closest('[data-item]');
    const body = { action: 'set', id: Number(planSave) };
    for (const input of row.querySelectorAll('[data-edit]')) body[input.dataset.edit] = input.value;
    api('/api/planning', body).then(
      () => {
        editingItem = null;
        toast(t('Item saved.'));
        return refresh().then(() => drawPlanning(true));
      },
      error => toast(error.message),
    );
  } else if (planArchive) changeItem({ action: 'archive', id: Number(planArchive) }, t('Archived. It is under the "Archived" filter.'));
  else if (planRestore) changeItem({ action: 'restore', id: Number(planRestore) }, t('Back on the board.'));
  else {
    editingItem = null;
    drawPlanning(true);
  }
});

/** The add form's matter field: the matters of the project chosen, as suggestions. */
function fillPlanMatters() {
  const matters = matterOptions(matterList(planItemsNow(), $('#plan-project').value), esc);
  draw('#plan-form-matters', matters, matters);
}
$('#plan-project').addEventListener('change', fillPlanMatters);

$('#plan-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target.elements; // "elements": a form's own "title" would hide the field's
  const body = { action: 'add', project: form.project.value, title: form.title.value, description: form.description.value, priority: form.priority.value, status: form.status.value, matter: form.matter.value };
  if (form.run.value.trim()) body.run = form.run.value;
  if (form.pr.value.trim()) body.pr = form.pr.value;
  try {
    const { item } = await api('/api/planning', body);
    for (const name of ['title', 'description', 'run', 'pr']) form[name].value = '';
    toast(t('Item #{id} added.', { id: item.id }));
    await refresh();
    drawPlanning(true);
  } catch (error) {
    toast(error.message);
  }
});

// ---------- The agent's panel: live, and the direct talk ----------

// The run whose agent the panel shows, the step it reads and where its log was read up to.
const agentPanel = { run: null, step: null, next: null, timer: null, loading: false, liveOn: false, last: null };

function openAgentPanel(id) {
  // another agent's panel replaces this one: a live conversation open here ends, as on Close
  if (agentPanel.run && agentPanel.run !== id && agentPanel.liveOn) closeAgentPanel();
  Object.assign(agentPanel, { run: id, step: null, next: null, liveOn: agentPanel.run === id && agentPanel.liveOn });
  $('#agent-convo').hidden = true;
  delete signatures['#agent-convo'];
  $('#agent-feed').innerHTML = '';
  for (const key of ['#agent-head', '#agent-talk']) delete signatures[key];
  for (const feed of [$('#agent-feed'), $('#agent-talk')]) follow.toEnd(feed); // the panel opens at their ends
  $('#agent-panel').hidden = false;
  clearInterval(agentPanel.timer);
  agentPanel.timer = setInterval(pollAgent, 1500);
  pollAgent();
  // Not on a touch screen: the keyboard would cover the panel before anything in it is read.
  if (!touchScreen()) setTimeout(() => $('#agent-form').text.focus(), 0);
}

function closeAgentPanel() {
  clearInterval(agentPanel.timer);
  // Closing a live conversation ends it: the task goes on with it in its context (src/talk.mjs).
  if (agentPanel.run && agentPanel.liveOn) {
    inTime(api('/api/run/talk-live', { run: agentPanel.run, action: 'end', why: 'closed' })).then(() => toast(t('Conversation closed: the task goes on, with it in its context.')), error => toast(error.message));
  }
  agentPanel.liveOn = false;
  agentPanel.run = null;
  $('#agent-panel').hidden = true;
  stopDictation($('#agent-form').text);
}

/** Adds what the agent did since the last reading (its place kept by ui/follow.js). */
function appendFeed(f, first) {
  const box = $('#agent-feed');
  const html = [];
  if (first) html.push(`<div class="feed-step">${esc(t('Step {n} of {total}', { n: f.step, total: f.total }))} · ${esc(f.agent ? agentName(f.agent, f.project) : t('preparing'))}</div>`);
  for (const i of f.items) {
    html.push(i.type === 'say'
      ? `<div class="feed-say">${md(i.text)}</div>`
      : `<div class="feed-action"><span class="feed-tool" title="${esc(i.tool)}">${esc(i.tool)}</span><span>${esc(i.text)}</span></div>`);
  }
  if (!html.length) return;
  box.insertAdjacentHTML('beforeend', html.join(''));
  while (box.childElementCount > 800) box.firstElementChild.remove();
}

function drawAgentHead(f) {
  const who = f.agent ? member(f.agent, f.project) : member('manager');
  // a live conversation open: its state (waiting for your message, answering…) in the face and the tag
  const talking = f.liveTalk?.on ? liveTalkLook(f.liveTalk.state) : null;
  const look = !online ? 'offline' : talking ? talking[2] : stepFace({ status: f.stepStatus, review: f.review });
  const status = talking ?? (f.live ? (f.stepStatus === 'running' ? [f.review ? t('Reviewing') : t('Working'), 'info'] : [t('Preparing…'), 'info']) : runState(f.status));
  const where = [projectName(f.project), t('Step {n} of {total}', { n: f.step, total: f.total })].join(' · ');
  const html = `${face(who, look, 88)}<div style="min-width:0">
      <div class="name">${esc(f.agent ? agentName(f.agent, f.project) : t('Chiefmate, preparing the working copy'))}</div>
      <div class="hint" title="${esc([f.title, f.summary].filter(Boolean).join(' · '))}">${longText(`panel:${f.run}`, esc(f.title), 'agent-title')}</div>
      ${f.live && f.doing ? `<div class="hint agent-doing">${esc(t('Now: {what}', { what: f.doing }))}</div>` : ''}
      <div class="hint">${esc(where)}${f.live && f.stepStatus === 'running' && f.stepStarted ? ` · ${ticking(f.stepStarted)}` : ''}</div>
      ${stateHtml(status)}
    </div>`;
  draw('#agent-head', JSON.stringify([online, f.run, f.title, f.doing, f.step, f.agent, f.stepStatus, f.live, f.status, status, face(who, look, 88)]), html);
  // A task paused in the middle of its step can be written to as well: the message resumes it (src/talk.mjs).
  const lt = f.liveTalk;
  const resumable = !!lt && !lt.fallback && lt.paused;
  $('#agent-form button[type=submit]').disabled = !f.talking && !resumable;
  // Interrupt: only while the agent works on a turn it can stop now (a Claude Code step, not waiting for you nor stopping)
  const stoppable = online && f.talking && !!lt && !lt.fallback && !lt.paused && !['waiting', 'stopping', 'starting'].includes(lt.state);
  $('#agent-interrupt').hidden = !stoppable;
  $('#agent-interrupt').title = INTERRUPT_HINT();
  // a live conversation open: its strip above says what happens next
  $('#agent-form-hint').textContent = lt?.on ? ''
    : f.talking ? t('Your message reaches the agent at a safe point: it answers here and goes on with its work. Interrupt stops it now.')
      : resumable ? t('The task is paused: your message resumes it in the same session, and the agent answers you.')
        : f.live ? t('The agent is between two steps: write again in a moment.') : t('This run is no longer going on.');
}

/**
 * A live conversation's state (src/talk.mjs) at a glance: [words, level, face]. Waiting for your message is the one
 * that needs you, in white; the rest are the agent's.
 */
const liveTalkLook = state => ({
  starting: [t('Resuming the task'), 'info', 'working'],
  pending: [t('Waiting for a safe point'), 'info', 'working'],
  stopping: [t('Stopping now'), 'info', 'working'],
  answering: [t('Answering you'), 'info', 'thinking'],
  waiting: [t('Waiting for your message'), 'accent', 'waiting'],
  working: [t('Working on the task'), 'info', 'working'],
})[state] ?? null;

/**
 * The live conversation's strip (src/talk.mjs): its state at a glance (the task resuming, your message waiting for a
 * safe point, the agent answering, the agent waiting for you, the task going on), one line of what happens next and
 * its one button: "Talk live" to open it, "Let the task go on" to end it. Why there is none (a Codex or Grok step, a
 * team lead's) in one line. Send stays the panel's one filled button: these are secondary.
 */
function drawAgentLive(f) {
  const lt = f.liveTalk;
  const box = $('#agent-convo');
  const name = lt?.agent ? agentName(lt.agent, f.project) : t('The agent');
  let state = null;
  let text = '';
  let button = '';
  if (!lt) {
    const ended = [...(f.talk ?? [])].reverse().find(m => m.kind === 'talk-end');
    const why = { done: t('The run finished: the live conversation is over.'), failed: t('The run failed: the live conversation is over.'), canceled: t('The run was canceled: the live conversation is over.') }[f.status];
    if (ended && why) [state, text] = [[t('Conversation over'), 'neutral'], why];
  } else if (lt.fallback) {
    state = [t('No live conversation'), 'neutral'];
    text = lt.fallback === 'tool' ? t('This step runs on Codex or Grok, with no live session to talk in: your message goes at a safe point, and the agent goes on.')
      : t("This is a team lead's step (planning or review), which only reads: your message goes at a safe point, and it goes on.");
  } else if (!lt.on) {
    state = lt.paused ? [t('Task paused'), 'warn'] : [t('Live conversation'), 'neutral'];
    text = lt.paused ? t('Your message resumes the task in the same session; {agent} answers and waits for you.', { agent: name })
      : t('{agent} stops at a safe point, answers you and waits for your next message; the task goes on when you are done.', { agent: name });
    button = `<button type="button" class="button secondary small" data-live-open>${esc(t('Talk live'))}</button>`;
  } else {
    state = liveTalkLook(lt.state);
    text = {
      starting: f.note ? t('Your message goes as soon as the task resumes. {note}', { note: f.note }) : t('Your message goes as soon as the task resumes, in the same session.'),
      pending: t('{agent} reads your message once the action under way finishes. Interrupt stops it now.', { agent: name }),
      stopping: t('{agent} stops now and waits for your message; the task keeps its work.', { agent: name }),
      answering: t('{agent} is answering, and may act on what you asked.', { agent: name }),
      waiting: t('Write again, or let the task go on. It also goes on if you close this panel, or after 30 minutes with no message.'),
      working: t('Write: {agent} stops at a safe point, answers you and waits.', { agent: name }),
    }[lt.state] ?? '';
    button = `<button type="button" class="button secondary small" data-live-end>${esc(t('Let the task go on'))}</button>`;
  }
  // Its line of what happens next folds under "See more" (the state and the button stay): the conversation keeps the room.
  const whole = localStorage.getItem(CONVO_KEY) === 'whole';
  const more = `<button type="button" class="button secondary small agent-convo-more" data-convo-more aria-expanded="${whole}">${esc(whole ? t('See less') : t('See more'))}</button>`;
  const html = text ? `<div class="agent-convo-top">${state ? stateHtml(state) : ''}${more}${button}</div><div class="hint agent-convo-text">${esc(text)}</div>` : '';
  box.classList.toggle('whole', whole);
  box.hidden = !html;
  box.dataset.level = state?.[1] ?? 'neutral';
  box.toggleAttribute('data-on', !!lt?.on);
  draw('#agent-convo', html, html);
}

/** Opens or ends the live conversation from the panel; a request with no answer leaves the button usable (inTime). */
async function liveAction(button, action) {
  const run = agentPanel.run;
  if (!run) return;
  button.disabled = true;
  try {
    await inTime(api('/api/run/talk-live', { run, action, ...(action === 'end' ? { why: 'owner' } : {}) }));
    toast(action === 'end' ? t('The task goes on now, with your conversation in its context.') : t('Live conversation open: write below.'));
    if (action === 'open') $('#agent-form').text.focus();
    pollAgent();
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
}
const CONVO_KEY = 'chiefmate-agent-convo';
$('#agent-convo').addEventListener('click', event => {
  if (event.target.closest('[data-convo-more]')) {
    localStorage.setItem(CONVO_KEY, $('#agent-convo').classList.contains('whole') ? 'short' : 'whole');
    delete signatures['#agent-convo'];
    if (agentPanel.last) drawAgentLive(agentPanel.last);
    $('#agent-convo [data-convo-more]')?.focus({ preventScroll: true });
    return;
  }
  const button = event.target.closest('[data-live-open],[data-live-end]');
  if (button) liveAction(button, button.dataset.liveEnd !== undefined ? 'end' : 'open');
});

function drawAgentTalk(f) {
  const open = new Map(f.requests.map(r => [r.id, r]));
  // Each message's marks for a reply to it (ui/reply.js): the agent's own are the reader's, at the step shown.
  const marks = (m, who, from) => {
    const mark = { id: m.id, who, at: m.at, from };
    const button = replyButtonHtml(mark, { t, esc });
    // first in the head, floated right: Reply and Copy stay on its first line, the name and times wrap beside them
    return { attrs: msgAttrs(mark, { esc }), button, tools: `<span class="talk-tools">${button}${copyButtonHtml()}</span>` };
  };
  const entries = f.talk.map(m => {
    const meta = [clockTime(m.at), t('step {n}', { n: m.step })];
    // Chiefmate's lines: the live conversation opened, and why it ended
    if (m.who === 'system') {
      const said = m.kind === 'talk-open' ? t('Live conversation opened: {agent} answers, then waits for you.', { agent: agentName(m.agent, f.project) })
        : m.kind === 'talk-interrupt' ? t('You interrupted {agent}: it waits for your next message, and is told to check what was left half done.', { agent: agentName(m.agent, f.project) })
        : m.why === 'ended' ? t('Live conversation ended: the task stopped.')
          : t('Live conversation ended ({why}): the task goes on.', { why: liveEndWords(m.why) });
      // one line between the messages, its time first: Chiefmate's, not the agent's nor yours
      const r = marks(m, t('Chiefmate'), 'other');
      return `<div class="talk system"${r.attrs}><time>${esc(clockTime(m.at))}</time><span class="talk-text">${esc(said)}</span>${r.button}</div>`;
    }
    if (m.who === 'owner' || m.who === 'manager') {
      const status = { pending: t('waiting for a safe point'), delivered: m.via === 'request' ? t('delivered as the answer to the request') : t('delivered'), undelivered: t('not delivered') }[m.status];
      // The manager's guidance (cli.mjs guide) shows on your side, with its name.
      const who = m.who === 'manager' ? t('Manager') : t('You');
      const r = marks(m, who, m.who === 'manager' ? 'other' : 'owner');
      return `<div class="talk owner"${r.attrs}><div class="talk-head">${r.tools}<span class="talk-who">${esc(who)}</span> · ${esc([...meta, status].filter(Boolean).join(' · '))}</div>${quoteHtml(m.replyTo, { t, esc })}<div class="talk-text">${esc(m.text)}</div></div>`;
    }
    const asking = m.kind === 'request';
    const request = asking ? open.get(m.request) : null;
    // A question's options go under its text; "I did it" stays beside the agent's name.
    const button = request && !request.options?.length ? ` ${requestButtons(f.run, request, ' small')}` : '';
    const choices = request?.options?.length ? `<div class="talk-options">${requestWhy(request)}${requestButtons(f.run, request, ' small')}</div>` : '';
    const hint = !request ? '' : request.options?.length ? t('Choose an option, or write your answer below.') : t('Answer below: your message goes to the agent as the answer.');
    const r = marks(m, agentName(m.agent, f.project), m.step === f.step ? 'recipient' : 'other');
    return `<div class="talk${asking ? ' request' : ''}"${r.attrs}><div class="talk-head">${r.tools}${faceChip(m.agent, f.project, 36)}<span class="talk-who">${esc(agentName(m.agent, f.project))}</span> · ${esc([...meta, asking ? t('asks for your help') : ''].filter(Boolean).join(' · '))}${button}</div><div class="talk-text">${linked(m.text)}</div>${choices}${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</div>`;
  });
  const html = entries.join('') || `<div class="hint">${esc(t('Nothing yet. Write below: the agent pauses at a safe point, reads your message and goes on in the same session, on the same branch.'))}</div>`;
  draw('#agent-talk', JSON.stringify([f.run, f.talk.map(m => [m.id, m.status, faceChip(m.agent, f.project)]), [...open.keys()]]), html);
  drawQuote('agent');
}

/** What scrolls a feed: itself, or (a step's talk with no box of its own, ui/style.css) the column or panel around it. */
function scrollerOf(feed) {
  if (getComputedStyle(feed).overflowY !== 'visible') return feed;
  for (let e = feed.parentElement; e && e !== document.body; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  return feed;
}

/**
 * The talk's end, while it is followed (ui/follow.js): an open question last in it and taller than the room for it,
 * from its first line instead. On a phone the panel scrolls as one page (ui/style.css), between its head and its field.
 */
function placeTalk() {
  const box = $('#agent-talk');
  if (!box.clientHeight) return;
  const scroller = scrollerOf(box);
  const page = scroller !== box;
  const head = $('.agent-panel-head');
  const top = page && scroller.contains(head) ? head.getBoundingClientRect().bottom : scroller.getBoundingClientRect().top;
  const bottom = (page ? $('#agent-form') : box).getBoundingClientRect()[page ? 'top' : 'bottom'];
  const asked = box.lastElementChild?.matches('.talk.request:has([data-needs-done])') ? box.lastElementChild : null;
  if (asked && asked.offsetHeight > bottom - top) scroller.scrollTop += asked.getBoundingClientRect().top - top - 6;
  else scroller.scrollTop = scroller.scrollHeight;
}

/** Why a live conversation ended, in words (as endWords in src/talk.mjs). */
const liveEndWords = why => (why === 'idle' ? t('30 minutes with no message') : why === 'closed' ? t('you closed it') : t('you let the task go on'));

async function pollAgent() {
  const id = agentPanel.run;
  if (!id || agentPanel.loading || document.hidden) return;
  agentPanel.loading = true;
  let again = false;
  try {
    const query = new URLSearchParams();
    if (agentPanel.step) query.set('step', agentPanel.step);
    if (agentPanel.next != null) query.set('from', agentPanel.next);
    const f = await api(`/api/run/${encodeURIComponent(id)}/feed?${query}`);
    if (agentPanel.run !== id) return;
    // The run went on to another step: follow it, from the start of that step.
    if (agentPanel.step && f.live && f.current !== f.step) {
      Object.assign(agentPanel, { step: f.current, next: null });
      again = true;
      return;
    }
    const first = agentPanel.next == null;
    Object.assign(agentPanel, { step: f.step, next: f.next });
    appendFeed(f, first);
    drawAgentHead(f);
    drawAgentTalk(f);
    drawAgentLive(f);
    agentPanel.last = f;
    agentPanel.liveOn = !!f.liveTalk?.on;
  } catch (error) {
    $('#agent-form-hint').textContent = error.message;
  } finally {
    agentPanel.loading = false;
    if (again) pollAgent();
  }
}

async function sendToAgent() {
  const area = $('#agent-form').text;
  const text = area.value.trim();
  const run = agentPanel.run;
  if (!text || !run) return;
  stopDictation(area);
  try {
    const sent = await api('/api/run/talk', { run, text, ...replyPayload(quotes.get(`agent:${run}`)) });
    area.value = '';
    fitField(area);
    setQuote('agent', null, `agent:${run}`);
    toast(sent.via === 'request' ? t("Sent as the answer to the agent's request.") : t('Sent. The agent reads it at the next safe point.'));
    pollAgent();
  } catch (error) {
    toast(error.message);
  }
}

$('#agent-form').addEventListener('submit', event => {
  event.preventDefault();
  sendToAgent();
});
$('#agent-form').text.addEventListener('keydown', event => {
  if (enterSends(event)) {
    event.preventDefault();
    sendToAgent();
  }
});
/** Interrupt in the agent's panel (src/talk.mjs, interruptTalk): the agent's turn stops now and it waits for you; no confirmation. */
async function interruptAgent(button) {
  const run = agentPanel.run;
  if (!run) return;
  button.disabled = true;
  try {
    const r = await inTime(api('/api/run/talk-live', { run, action: 'interrupt' }));
    toast(r.interrupted ? t('Interrupted: the agent stops now and waits for your message.') : t('The agent is already waiting for your message.'));
    pollAgent();
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
}
$('#agent-interrupt').addEventListener('click', () => interruptAgent($('#agent-interrupt')));
$('#agent-close').addEventListener('click', closeAgentPanel);
// The step's live feed folds under its line, the conversation and the agent's question taking the room: folded at first
// on a phone or a narrow window, open on a wide screen. Show or Hide stays for the next panel, for each.
const wideQuery = matchMedia('(min-width: 1000px)');
// The field's height, for "To the end" standing just above it when the panel scrolls as one page (a phone).
new ResizeObserver(([e]) => $('#agent-panel').style.setProperty('--agent-form-h', `${Math.round(e.target.offsetHeight)}px`)).observe($('#agent-form'));
const feedKey = () => (wideQuery.matches ? 'chiefmate-agent-feed-wide' : 'chiefmate-agent-feed');
const feedOpen = () => (localStorage.getItem(feedKey()) ?? (wideQuery.matches ? 'open' : 'closed')) === 'open';
function showAgentFeed(open) {
  const toggle = $('#agent-feed-toggle');
  $('#agent-panel').classList.toggle('feed-open', open);
  toggle.setAttribute('aria-expanded', String(open));
  toggle.dataset.t = open ? 'Hide' : 'Show';
  toggle.textContent = t(toggle.dataset.t);
}
showAgentFeed(feedOpen());
wideQuery.addEventListener('change', () => showAgentFeed(feedOpen()));
$('#agent-feed-toggle').addEventListener('click', () => {
  const open = !$('#agent-panel').classList.contains('feed-open');
  localStorage.setItem(feedKey(), open ? 'open' : 'closed');
  showAgentFeed(open);
  if (open) follow.toEnd($('#agent-feed'));
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && agentPanel.run && !document.querySelector('dialog[open]')) {
    event.preventDefault(); // the room under it stays open
    closeAgentPanel();
  }
});
// An effort picker (the crew, the crews by project, a project's page): the change counts from the next step.
document.addEventListener('change', async event => {
  const select = event.target.closest('select[data-effort-member]');
  if (!select || !select.value) return;
  const { effortMember: member, effortProject: project, effortChat: chat } = select.dataset;
  select.blur(); // the places are drawn again with the new level
  try {
    const e = await api('/api/effort', { member, level: select.value, project: project || null, chat: !!chat });
    toast(e.changed
      ? t('{agent}: {from} → {to}. Counts from the next step.', { agent: agentName(member, project), from: e.from ?? t('default'), to: e.to ?? t('default') })
      : t('{agent} is already at {level}.', { agent: agentName(member, project), level: e.to ?? t('default') }));
    refresh();
  } catch (error) {
    select.value = select.querySelector('option[selected]')?.value ?? 'default';
    toast(error.message);
  }
});

// A click on an agent at work (in Operations, the crew, the teams or the focus) opens its panel; the buttons inside
// those places keep their own action.
document.addEventListener('click', event => {
  const target = event.target.closest('[data-agent-run]');
  if (!target) return;
  const control = event.target.closest('button, a, input, textarea, select, summary');
  if (control && control !== target) return;
  openAgentPanel(target.dataset.agentRun);
});

// A click on a speech bubble opens what was said in its run (the card around it keeps its own click).
document.addEventListener('click', event => {
  const bubble = event.target.closest('[data-speech-run]');
  if (bubble) openSpeech(bubble.dataset.speechRun);
});
$('#speech-dialog').addEventListener('close', () => (speechRun = null));

// ---------- Cycle ----------

function drawOffline() {
  online = false;
  drawPresence();
  drawFlower();
  drawPower();
  drawAway();
  energyUi.draw();
  drawFocus();
  drawAlerts();
  drawNavAttention();
  drawNavProjects();
  drawStatusbar();
  drawTitle();
  if (state) {
    drawCounters();
    drawBridge();
    drawOperations();
    if (currentView() === 'decisions') drawToday();
    $('#send').disabled = true;
    $('#interrupt').hidden = true;
  }
}

/** Something is being written, or a dialog is open: loading the app again now would lose it. */
function writing() {
  const field = document.activeElement;
  return (
    !!document.querySelector('dialog[open]') ||
    $('#message').value.trim() !== '' ||
    $('#agent-form').text.value.trim() !== '' ||
    (['INPUT', 'TEXTAREA'].includes(field?.tagName) && field.value.trim() !== '')
  );
}

const panel = new PanelReader();

function drawReading() {
  const { confirmed, offline } = panel;
  const { mode, seconds } = panelReading(panel.start, confirmed, offline, Date.now());
  const issue = mode === 'delayed' || mode === 'offline';
  const warning = mode === 'offline' ? t('Reconnecting to Chiefmate…')
    : mode === 'delayed' ? (confirmed == null ? t('Waiting for the first reading…') : t('Panel update delayed')) : '';
  const age = issue && confirmed != null ? t('Last confirmation {seconds} s ago', { seconds }) : '';
  const tool = online && state.ai.claude.found === false ? t('Claude Code not found')
    : online && state.ai.account.status === 'rejected' ? t('Claude account limit reached') : '';
  const bar = $('#reading-notice');
  bar.hidden = !issue && !tool;
  if (bar.dataset.mode !== mode) bar.dataset.mode = mode;
  for (const [id, text] of [['reading-status', warning], ['reading-age', age], ['reading-tool', tool]]) {
    const el = document.getElementById(id);
    if (el.textContent !== text) el.textContent = text;
  }
  const live = $('#today-live');
  live.hidden = mode !== 'live';
  if (!live.hidden && live.dataset.confirmed !== String(confirmed)) {
    live.dataset.confirmed = String(confirmed);
    live.textContent = t('Live');
    live.title = t('Last confirmation at {time}', { time: new Date(confirmed).toLocaleTimeString(locale()) });
  }
  document.documentElement.classList.toggle('old-reading', issue && confirmed != null);
}

const costsForm = $('#costs-form');
let costsLoading = false;
let costsReload = false;
let costsReadAt = -Infinity;
let costsSignature;
const costNumber = value => new Intl.NumberFormat(locale(), { maximumFractionDigits: 2 }).format(value);
const costMoney = (currency, value) => new Intl.NumberFormat(locale(), {
  style: 'currency', currency, currencyDisplay: 'code', minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(value / 100);
const costMoneyTotals = expenses => Object.entries(expenses).map(([code, value]) => costMoney(code, value)).join(' · ') || '—';
const costDate = date => new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date));

function costWeek(row) {
  return esc(t('{runs} runs · {agents} h of agent work · {sessions} live sessions · {turns} h in app turns · {windows} h with terminal windows open', {
    runs: row.runs, agents: costNumber(row.agentHours), sessions: row.sessions, turns: costNumber(row.liveHours), windows: costNumber(row.windowHours),
  }));
}

// The weeks' agent and app turn hours on the common scale, oldest first; the current week in full white.
function costChart(weeks, max) {
  const bars = weeks.map((w, i) => {
    const hours = w.agentHours + w.liveHours;
    return `<span class="${i ? '' : 'current'}" style="height:${Math.round(Math.min(1, hours / max) * 100)}%" title="${esc(`${costDate(w.from)}: ${costNumber(hours)} h`)}"></span>`;
  });
  return `<div class="cost-chart" role="img" aria-label="${esc(t('Agent and app turn hours'))}">${bars.reverse().join('')}</div>`;
}

function costProject(row, max) {
  const [current] = row.weeks;
  const frequencies = { once: t('Once'), weekly: t('Weekly'), monthly: t('Monthly'), yearly: t('Yearly') };
  return `<article class="cost-project">
    <h3>${esc(row.name)}</h3>${projectBadge(row.project)}
    ${costChart(row.weeks, max)}
    <p>${costWeek(current)}</p>
    <p>${esc(t('Scheduled this week: {total}', { total: costMoneyTotals(current.expenses) }))}</p>
    <details data-cost-project="${esc(row.project)}">
      <summary>${esc(t('Weekly details and expenses'))}</summary>
      <ul class="cost-weeks">
        ${row.weeks.map(w => `<li>
          <strong>${esc(costDate(w.from))}</strong>
          <span>${costWeek(w)}</span>
          <span>${esc(t('Scheduled expenses: {total}', { total: costMoneyTotals(w.expenses) }))}</span>
        </li>`).join('')}
      </ul>
      ${row.expenses.length ? `<ul class="cost-expenses">${row.expenses.map(e => `<li>
        <span>${esc(e.name)} · ${esc(costMoney(e.currency, e.minor))} · ${esc(frequencies[e.frequency])}
          · ${esc(t('First due: {date}', { date: costDate(e.due) }))}
          ${e.nextDue ? `· ${esc(t('Next due: {date}', { date: costDate(e.nextDue) }))}` : ''}</span>
        <button class="button secondary small" type="button" data-cost-remove="${esc(e.id)}">${esc(t('Remove'))}</button>
      </li>`).join('')}</ul>` : ''}
    </details>
  </article>`;
}

// Each project's own color, the same wherever the app shows it (ui/marks.js): its "color" in the settings, else the
// design's hue by its place there; the manager's conversation and short calls in gray.
function projectColor(id) {
  if (String(id).startsWith('@')) return 'var(--faint)';
  return projectHue(id, state?.projects) ?? 'var(--muted)';
}

let planPeriod = 'week';
let planCustom = null;
let planLoading = false;
let planSignature;
const planOpen = new Set();
const planPercent = v => `${costNumber(Math.round(v * 10) / 10)}%`;
const planName = key => (key === '@manager' ? t("The manager's conversation") : key === '@other' ? t("Chiefmate's short calls") : projectName(key));

/** The chart's period, in words: which window or dates it covers. */
function planRange(a, period) {
  const day = iso => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' }).format(new Date(iso));
  const until = new Date(Date.parse(a.to) - 1).toISOString();
  if (period === 'window') return t('from {from} to now', { from: clockTime(a.from) });
  return day(a.from) === day(until) ? day(a.from) : t('{from} to {to}', { from: day(a.from), to: day(until) });
}

/** One project's evolution in the period (by hour, day or week) and its split by who used it. */
function planDetail(a, r) {
  const max = Math.max(...r.series, 0.1);
  const label = iso => (a.step === 'hour' ? clockTime(iso) : new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' }).format(new Date(iso)));
  const by = { hour: t('By hour'), day: t('By day'), week: t('By week (from Monday)') }[a.step];
  const cols = r.series.map((v, i) => `<span style="height:${Math.max(v ? 4 : 0, Math.round((v / max) * 100))}%;background:${projectColor(r.key)}" title="${esc(`${label(a.buckets[i])}: ${planPercent(v)}`)}"></span>`).join('');
  const described = r.series.map((v, i) => `${label(a.buckets[i])}: ${planPercent(v)}`).join('; ');
  const parts = [['crew', t("The crew's tasks")], ['live', t('Live sessions')], ['manager', t("The manager's conversation")], ['other', t('Short calls (titles, summaries)')]]
    .filter(([k]) => r.parts[k] > 0).map(([k, name]) => `<li><span>${esc(name)}</span><span class="num">${esc(planPercent(r.parts[k]))}</span></li>`).join('');
  return `<div class="plan-detail">
    <div class="label">${esc(by)}</div>
    <div class="plan-evolution" role="img" aria-label="${esc(described)}">${cols}</div>
    <div class="plan-axis"><span>${esc(label(a.buckets[0]))}</span><span>${esc(label(a.buckets.at(-1)))}</span></div>
    ${parts ? `<div class="label">${esc(t('Who used it'))}</div><ul class="plan-parts">${parts}</ul>` : ''}
  </div>`;
}

/** One account's block: the total used and left, a bar per project (largest first) and the notes on the estimate. */
function planAccount(a, data, many) {
  const one = ['window', 'week', 'lastweek'].includes(data.period);
  const unit = data.unit === 'five_hour' ? t('of the 5-hour window') : t("of a plan week");
  const scale = Math.max(100, ...a.rows.map(r => r.points));
  const total = one && a.left != null
    ? t('{used} used · {left} left', { used: planPercent(a.used), left: planPercent(a.left) })
    : t('{used} used in all', { used: planPercent(a.used) });
  // the whole window at a glance: each project's part, what Chiefmate didn't record, and what is left
  const stack = one && a.left != null ? `<div class="plan-stack" aria-hidden="true">${[
    ...a.rows.map(r => `<span style="width:${r.points}%;background:${projectColor(r.key)}"></span>`),
    a.unattributed ? `<span class="outside" style="width:${a.unattributed}%"></span>` : '',
  ].join('')}</div>` : '';
  // a project's ceiling (usage_budget), in points of a plan week: marked on the bars of the periods of about a week
  const ceilings = ['week', '7d'].includes(data.period) && data.unit === 'seven_day' ? data.ceilings ?? {} : {};
  const bars = a.rows.map(r => {
    const open = planOpen.has(`${a.id}|${r.key}`);
    const ceiling = Object.hasOwn(ceilings, r.key) ? ceilings[r.key] : 0;
    const past = ceiling && r.points > ceiling ? r.points - ceiling : 0;
    const mark = ceiling ? `<i class="plan-ceiling" style="left:${Math.min(100, (ceiling / scale) * 100)}%" aria-hidden="true"></i>` : '';
    const note = ceiling ? `<span class="plan-over-note${past ? ' over' : ''}">${esc(past
      ? t('Ceiling {ceiling}: {past} over', { ceiling: planPercent(ceiling), past: planPercent(past) })
      : t('Ceiling {ceiling}', { ceiling: planPercent(ceiling) }))}</span>` : '';
    return `<li class="${past ? 'plan-past' : ''}">
      <button type="button" class="plan-bar" data-plan-key="${esc(`${a.id}|${r.key}`)}" aria-expanded="${open}">
        <span class="plan-name"><i style="background:${projectColor(r.key)}"></i>${esc(planName(r.key))}${note}</span>
        <span class="plan-track"><span style="width:${Math.max(r.points ? 0.6 : 0, (r.points / scale) * 100)}%;background:${projectColor(r.key)}"></span>${mark}</span>
        <span class="plan-value num">${esc(planPercent(r.points))}</span>
      </button>
      ${open ? planDetail(a, r) : ''}
    </li>`;
  }).join('');
  const notes = [
    t('Estimate: each reading of the plan is shared out among the calls Chiefmate recorded on this account, by their tokens.'),
    a.unattributed >= 0.5 ? t('{value} of the reading has no call recorded by Chiefmate (Claude used in your terminal or on claude.ai, or before Chiefmate kept this record).', { value: planPercent(a.unattributed) }) : '',
    a.unmeasured >= 1 ? t('{value} of the work in this period has no reading of the plan, so it is not in the figures.', { value: planPercent(a.unmeasured) }) : '',
    !a.measured ? t('No reading of the plan for this period yet.') : '',
    one ? '' : t('Over more than one window the figures add up: 100% is a whole plan week.'),
  ].filter(Boolean).map(n => `<li>${esc(n)}</li>`).join('');
  return `<div class="plan-account">
    ${many ? `<h3>${esc(data.names?.[a.id] ?? a.id)}</h3>` : ''}
    <p class="plan-total"><strong>${esc(total)}</strong> <span class="muted">${esc(unit)} · ${esc(planRange(a, data.period))}</span></p>
    ${stack}
    ${bars ? `<ul class="plan-bars">${bars}</ul>` : `<p class="hint">${esc(t('No work recorded by Chiefmate in this period.'))}</p>`}
    <ul class="plan-notes hint">${notes}</ul>
  </div>`;
}

let planData;
function paintPlanUsage() {
  if (!planData) return;
  const list = planData.accounts.filter((a, _, all) => all.length === 1 || a.rows.length || a.measured);
  $('#plan-usage-body').innerHTML = list.map(a => planAccount(a, planData, list.length > 1)).join('')
    || `<p class="hint">${esc(t('No work recorded by Chiefmate in this period.'))}</p>`;
}

let planAgain = false;
async function drawPlanUsage() {
  // a period chosen while a load goes on is loaded right after it
  if (planLoading) {
    planAgain = true;
    return;
  }
  planLoading = true;
  planAgain = false;
  const status = $('#plan-usage-status');
  try {
    const data = await api('/api/plan-usage', { period: planPeriod, ...(planPeriod === 'custom' ? planCustom : {}) });
    status.textContent = '';
    const signature = JSON.stringify(data.accounts) + data.period;
    if (signature !== planSignature) {
      planData = data;
      planSignature = signature;
      paintPlanUsage();
    }
  } catch (error) {
    status.textContent = error.message;
  } finally {
    planLoading = false;
    if (planAgain) drawPlanUsage();
  }
}

function choosePlanPeriod(period) {
  planPeriod = period;
  for (const b of document.querySelectorAll('[data-plan-period]')) {
    b.classList.toggle('active', b.dataset.planPeriod === period);
    b.setAttribute('aria-pressed', String(b.dataset.planPeriod === period));
  }
  const form = $('#plan-custom');
  form.hidden = period !== 'custom';
  if (period === 'custom' && !planCustom) {
    const day = ms => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    form.elements.from.value ||= day(Date.now() - 13 * 86_400_000);
    form.elements.to.value ||= day(Date.now());
    return form.elements.from.focus();
  }
  drawPlanUsage();
}

$('#plan-usage').addEventListener('click', event => {
  const period = event.target.closest('[data-plan-period]');
  if (period) return choosePlanPeriod(period.dataset.planPeriod);
  const bar = event.target.closest('[data-plan-key]');
  if (!bar) return;
  const key = bar.dataset.planKey;
  if (!planOpen.delete(key)) planOpen.add(key);
  paintPlanUsage();
  $(`[data-plan-key="${CSS.escape(key)}"]`)?.focus();
});

$('#plan-custom').addEventListener('submit', event => {
  event.preventDefault();
  planCustom = Object.fromEntries(new FormData(event.target));
  planSignature = null;
  drawPlanUsage();
});

async function drawProjectCosts(force = false) {
  if (costsLoading) {
    costsReload ||= force;
    return;
  }
  if (!force && Date.now() - costsReadAt < 60_000) return;
  costsLoading = true;
  drawPlanUsage();
  const status = $('#costs-status');
  if (!costsSignature) status.textContent = t('Loading project costs…');
  try {
    const { projects } = await api('/api/costs', {});
    const signature = JSON.stringify([projects, [...archivedNow().keys()]]);
    if (signature !== costsSignature || force) {
      const open = new Set([...document.querySelectorAll('[data-cost-project][open], details[data-keep-open][open]')].map(el => el.dataset.costProject ?? el.dataset.keepOpen));
      const max = projects.reduce((highest, p) => p.weeks.reduce((n, w) => Math.max(n, w.agentHours + w.liveHours), highest), 1);
      // an archived project's costs in the folded section at the end (its expenses still listed, and removable)
      const [awake, aside] = splitAside(projects, p => p.project);
      $('#costs-summary').innerHTML = awake.map(p => costProject(p, max)).join('') + asideFold('costs', aside.length, aside.map(p => costProject(p, max)).join(''));
      for (const el of document.querySelectorAll('#costs-summary details[data-keep-open]')) el.open = open.has(el.dataset.keepOpen);
      for (const el of document.querySelectorAll('[data-cost-project]')) el.open = open.has(el.dataset.costProject);
      const select = costsForm.elements.project;
      const selected = select.value;
      select.innerHTML = projects.filter(p => p.configured).map(p => `<option value="${esc(p.project)}">${esc(p.name)}</option>`).join('');
      if ([...select.options].some(o => o.value === selected)) select.value = selected;
      $('#costs-entry').hidden = !select.options.length;
      costsSignature = signature;
    }
    status.textContent = projects.length
      ? t('Below, each project: agent and app turn hours per week, oldest to newest (the current week filled), and its expenses.')
      : t('No project costs yet.');
  } catch (error) {
    status.textContent = error.message;
  } finally {
    costsLoading = false;
    costsReadAt = Date.now();
    if (costsReload) {
      costsReload = false;
      drawProjectCosts(true);
    }
  }
}

async function saveProjectExpense(body) {
  try {
    await api('/api/costs/expense', body);
    if (body.action === 'add') costsForm.reset();
    await drawProjectCosts(true);
  } catch (error) {
    $('#costs-status').textContent = error.message;
  }
}

costsForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = event.submitter;
  if (submit) submit.disabled = true;
  try {
    await saveProjectExpense({ action: 'add', ...Object.fromEntries(new FormData(costsForm)) });
  } finally {
    if (submit) submit.disabled = false;
  }
});

$('#costs-summary').addEventListener('click', async event => {
  const remove = event.target.closest('[data-cost-remove]');
  if (remove && window.confirm(t('Remove this expense and its scheduled occurrences?'))) {
    await saveProjectExpense({ action: 'remove', id: remove.dataset.costRemove });
  }
});

async function refresh() {
  let next;
  try {
    next = await panel.read(fetch, state);
    if (!next) return;
  } catch {
    drawOffline();
    drawReading();
    return;
  }
  const fresh = next !== state;
  if (!started) {
    await setLanguage(next.language, next.ui?.assistant_view);
    document.documentElement.classList.toggle('assistant-view', !!next.ui?.assistant_view);
    translatePage();
    if (next.ui?.assistant_view) {
      for (const sel of ['.nav [data-view="decisions"] .nav-name', '#view-decisions h1']) $(sel).textContent = t('Pending items');
      $('.nav [data-view="manager"] .nav-name').textContent = t('Conversation');
      for (const heading of document.querySelectorAll('#view-operations h1, #view-log h1, .system-places [data-view="operations"] .system-name')) heading.textContent = t('Tasks');
    }
    drawPlaceholders();
    drawSuggestions();
    drawBases();
    drawClock();
    started = true;
    // Focus mode as it was left, on the conversation only
    try {
      if (localStorage.getItem(FOCUS_KEY) && currentView() === 'manager') setFocusMode(true);
    } catch {
      // no storage
    }
    serverStarted = next.started;
  } else if ((next.language || 'en') !== language() || (!!next.ui?.assistant_view !== document.documentElement.classList.contains('assistant-view') && !writing())) {
    location.reload();
    return;
  } else if (next.started !== serverStarted && !writing()) {
    // A new Chiefmate (after an update or a restart) brings its own app: load it.
    location.reload();
    return;
  }
  if (currentView() === 'usage') drawProjectCosts();
  if (fresh) observedChanges = decisionChanges(state?.decisions ?? [], next.decisions ?? [], observedChanges, next.now);
  state = next;
  online = true;
  drawReading();
  if (fresh && state.now) skew = new Date(state.now).getTime() - Date.now();
  $('#version').textContent = `Chiefmate ${state.version}`;
  $('.nav-system').dataset.version = state.version;
  $('.nav-projects-head').dataset.needsLabel = t('Needs you');
  drawPresence();
  drawFlower();
  drawPower();
  drawAway();
  energyUi.draw();
  drawFocus();
  drawMics();
  if (linkedCall) {
    openCall(linkedCall);
    linkedCall = null;
  }
  drawAlerts();
  announceCalls();
  drawNavAttention();
  drawCounters();
  drawTitle();
  drawStatusbar();
  drawChat();
  drawChatContext();
  drawChatAbout();
  drawAttachButtons();
  drawDecisions();
  drawBridge();
  drawOperations();
  drawMissions();
  drawCrew();
  drawSpeechDialog();
  drawUsage();
  drawSpending();
  drawAutopilot();
  drawComputer();
  if (currentView() === 'projects') showProcessesOf(computerProject()); // "#projects/<id>" read before the first state
  drawPlan();
  drawPlanning();
  drawRadar();
  drawNavProjects();
  drawLog();
  if (currentView() === 'decisions') drawToday();
  if (currentView() === 'projects') drawProjectsList();
  if (currentView() === 'system') drawSystem();
  if (currentView() === 'project') {
    drawProjectPage();
    refreshProjectPage();
  }
  if (currentView() === 'manager-page') enterManagerPage();
  if (currentView() === 'matter') drawMatterPage();
  if (currentView() === 'task') drawTaskPage();
  deliveries.draw(state.deliveries);
  drawInstructions();
  audience.draw();
  agentContext.draw(state.instructions);
  if (currentView() === 'builder') {
    if (builder.project !== builderProjectOf() || !builder.data) openBuilder(builderProjectOf());
    else drawBuilderTop();
  }
  if (currentView() === 'session') drawSessionPage();
  if (currentView() === 'channel') drawChannel();
  tickClocks();
  if (currentView() === 'log') refreshDetail();
}

// ---------- Actions ----------

async function sendMessage(text) {
  const typed = text.trim();
  // The images attached (a message may be only images); none while one is still going up.
  const images = readyImages('manager');
  if (!images || (!typed && !images.length && !toReturn('manager').length)) return;
  // A file returned is saved in its project first. Alone, it asks nothing of the manager: the conversation tells the result.
  const returned = await sendReturned('manager');
  if (!returned) return;
  if (!typed && !images.length) {
    if (returned.length) toast(returned.join(' '));
    return void setTimeout(refresh, 300);
  }
  // With its "About" tag, the message carries its project (src/matters.mjs): the manager reads it before the text, and
  // the conversation shows it on the message.
  const about = chatAbout && state?.projects.some(p => p.id === chatAbout) ? chatAbout : null;
  const whole = [typed, ...returned].filter(Boolean).join('\n\n');
  stopDictation($('#message'));
  try {
    const sent = await api('/api/manager', { message: whole, ...(images.length ? { images } : {}), ...(about ? { about: { project: about } } : {}), ...replyPayload(quoteOf('manager')) });
    $('#message').value = '';
    fitField($('#message'));
    clearImages('manager');
    setQuote('manager', null);
    follow.toEnd($('#chat')); // what you sent comes into view, also after replying to a message far up
    toastSent(sent);
    setTimeout(refresh, 300);
  } catch (error) {
    toast(error.message);
  }
}

/**
 * Where a message to the manager went. While it answers, it reaches it at the next safe point; after an answer cut off
 * by the usage limit, the queue waits for the renewal (its head says when). interrupt: Interrupt is at hand (the
 * conversation's, not a matter's page).
 */
function toastSent(sent, interrupt = true) {
  if (sent.midAnswer) return toast(t('It reaches the manager at its next safe point, in this answer.'));
  if (!sent.queued) return;
  if (sent.waitingForUsage || state?.manager?.cut?.before) return toast(t('Queued. The manager will answer automatically when usage is available.'));
  toast(state?.manager?.cut ? t('In the queue: the usage limit ran out, so it goes at the renewal, after the answer that was cut off.')
    : interrupt && interruptSendsNow() ? t('In the queue: it goes when the manager finishes this answer, or at once if you click Interrupt.') : t('In the queue: it goes when the manager finishes this answer.'));
}

// Interrupt acts at once, as in the live sessions: the answer stops, the conversation goes on and the queue goes next.
$('#interrupt').addEventListener('click', async () => {
  $('#interrupt').disabled = true; // the next drawing shows the answer stopping, or the button back
  try {
    const r = await api('/api/manager/interrupt', {});
    if (!r.interrupted) toast(t('The manager had already finished.'));
  } catch (error) {
    toast(error.message);
  }
  refresh();
});

// "Update now": installs the approved update without waiting for the crew, after a confirmation. While the update
// waits for the manager, the same place interrupts its answer at once: the update itself was already decided.
$('#bridge').addEventListener('click', async event => {
  const button = event.target.closest('[data-update-now]');
  if (!button) return;
  const interrupt = button.dataset.updateNow === 'interrupt';
  if (!interrupt) {
    const runs = going().length;
    const text = [
      runs ? t('{count:The run going on pauses|The {count} runs going on pause} at a safe point: each agent finishes the action under way, and its step resumes the same session after the update, told that Chiefmate was updated.', { count: runs }) : t('No run is going on.'),
      state.update?.browserWait ? t('Updating now can close the browser and interrupt your sign-in.') : '',
      state.manager.responding ? t('The manager is answering: the update waits for the answer to end (you can interrupt it here meanwhile).') : '',
      t('Then Chiefmate installs the new version, checks it and restarts. The paused runs and the messages in the queue resume by themselves. If the checks fail, Chiefmate stays on the current version and resumes the same way.'),
    ].filter(Boolean).join(' ');
    if (!(await confirmDialog(t('Update now'), text, t('Update now')))) return;
  }
  try {
    await api('/api/update-now', { interruptManager: interrupt });
    toast(interrupt ? t("Interrupting the manager's answer…") : t('Updating: the work going on pauses at a safe point.'));
  } catch (error) {
    toast(error.message);
  }
  refresh();
});

// The queue: edit a message in place, or take it out.
$('#chat-queue').addEventListener('click', async event => {
  const button = event.target.closest('[data-pending-edit],[data-pending-remove],[data-pending-save],[data-pending-cancel]');
  if (!button) return;
  const { pendingEdit, pendingRemove, pendingSave } = button.dataset;
  const stopEditing = () => {
    editingPending = null;
    delete signatures['#chat-queue'];
    drawChatQueue();
  };
  try {
    if (pendingEdit) {
      if (editingPending) stopEditing();
      const item = state.manager.pending.find(m => m.id === pendingEdit);
      const box = $(`#chat-queue [data-pending="${CSS.escape(pendingEdit)}"]`);
      if (!item || !box) return;
      editingPending = pendingEdit;
      box.querySelector('.msg-body').innerHTML = `<textarea rows="3"></textarea><div class="actions left"><button type="button" class="button small" data-pending-save="${esc(item.id)}">${esc(t('Save'))}</button><button type="button" class="button secondary small" data-pending-cancel>${esc(t('Cancel'))}</button></div>`;
      const area = box.querySelector('textarea');
      area.value = item.text;
      area.focus();
    } else if (pendingSave) {
      const text = $(`#chat-queue [data-pending="${CSS.escape(pendingSave)}"] textarea`)?.value ?? '';
      await api('/api/manager/edit', { id: pendingSave, message: text });
      editingPending = null;
      await refresh();
    } else if (pendingRemove) {
      if (editingPending === pendingRemove) editingPending = null;
      await api('/api/manager/remove', { id: pendingRemove });
      await refresh();
    } else stopEditing();
  } catch (error) {
    toast(error.message);
    if (pendingSave || pendingRemove) {
      editingPending = null;
      await refresh();
    }
  }
});

$('#manager-form').addEventListener('submit', event => {
  event.preventDefault();
  sendMessage($('#message').value);
});
$('#message').addEventListener('keydown', event => {
  if (enterSends(event)) {
    event.preventDefault();
    sendMessage($('#message').value);
  }
});

$('#live-form').addEventListener('submit', event => {
  event.preventDefault();
  sendLive();
});
$('#live-text').addEventListener('keydown', event => {
  // The "@" list open: arrows move in it, Enter or Tab picks, Escape closes it.
  const m = liveChat.mention;
  if (m && !event.isComposing) {
    const n = m.list.length;
    if (n && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      m.active = (m.active + (event.key === 'ArrowDown' ? 1 : n - 1)) % n;
      drawMention();
      return;
    }
    if (n && (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey))) {
      event.preventDefault();
      pickMention(m.active);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMention();
      return;
    }
  }
  if (enterSends(event)) {
    event.preventDefault();
    sendLive();
  }
});
for (const kind of ['input', 'click', 'keyup', 'focus']) {
  $('#live-text').addEventListener(kind, event => {
    if (kind === 'keyup' && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(event.key)) return;
    updateMention();
    if (kind === 'input') drawLiveSend();
  });
}
// Leaving the field closes the list (a tap on it keeps the focus in the field: pointerdown below).
$('#live-text').addEventListener('blur', () => setTimeout(() => {
  if (document.activeElement !== $('#live-text')) closeMention();
}, 150));
$('#mention-list').addEventListener('pointerdown', event => event.preventDefault());
$('#mention-list').addEventListener('click', event => {
  const option = event.target.closest('[data-mention]');
  if (option) pickMention(Number(option.dataset.mention));
});
$('#live-feed').addEventListener('toggle', event => {
  if (event.target.matches?.('[data-live-first]')) liveChat.firstOpen = event.target.open;
}, true);
// Interrupt: the field's button, or the one beside End on the phone.
async function interruptLive(button) {
  button.disabled = true;
  try {
    await api('/api/session/interrupt', { id: liveChat.id });
    await pollLive();
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
}
$('#live-interrupt').addEventListener('click', () => interruptLive($('#live-interrupt')));
/** Wide, a session's conversation in a project's page is a room over it (ui/style.css): is it on the screen? */
const liveRoomOpen = () => !$('#live-body').hidden && !!$('#live-body').closest('#project-live') && getComputedStyle($('#live-body')).display === 'contents';
function closeLiveRoom() {
  const project = allSessions().find(s => s.id === liveChat.id)?.project ?? pageProject();
  if (project) {
    $('#view-project').scrollTop = 0;
    location.hash = projectHash(project);
  }
}
document.addEventListener('keydown', event => {
  // Esc leaves the room, unless something else took it (a list of names, a dialog, a step's conversation over it) or the
  // field holds a message not sent yet.
  if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]') || agentPanel.run || !liveRoomOpen()) return;
  if ($('#live-text').value.trim()) return;
  closeLiveRoom();
});
$('#live-body').addEventListener('click', async event => {
  const batch = event.target.closest('[data-file-batch]');
  if (batch && liveChat.id) return reviewMoves(liveChat.id, Number(batch.dataset.fileBatch), { api, t, esc, refresh: () => pollLive() });
  const stop = event.target.closest('[data-live-interrupt]');
  if (stop && liveChat.id) return interruptLive(stop);
  if (event.target.closest('[data-live-close]')) return closeLiveRoom();
  const options = event.target.closest('[data-live-options]');
  if (options) {
    const dialog = $('#live-options');
    dialog.showModal();
    dialog.scrollTop = 0;
    return;
  }
  // A consultation's long answer, unfolded or folded again; the focus stays on its button, drawn again.
  const consult = event.target.closest('[data-consult-fold]')?.dataset.consultFold;
  if (consult) {
    if (liveChat.opened.has(consult)) liveChat.opened.delete(consult);
    else liveChat.opened.add(consult);
    drawLive();
    $(`#live-feed [data-consult-fold="${CSS.escape(consult)}"]`)?.focus({ preventScroll: true });
    return;
  }
  // The band of asks: the group or an ask's details fold and unfold; the focus stays on the toggle drawn again.
  const fold = event.target.closest('[data-ask-fold]')?.dataset.askFold;
  if (fold) {
    askFolds = toggleFold(askFolds, fold);
    drawLive();
    [...$('#live-asks').querySelectorAll('[data-ask-fold]')].find(b => b.dataset.askFold === fold)?.focus();
    return;
  }
  const target = event.target.closest('[data-live-resume],[data-live-allow],[data-live-refuse],[data-live-unqueue]');
  if (!target || !liveChat.id) return;
  target.disabled = true;
  try {
    if (target.dataset.liveResume) {
      await api('/api/session/resume', { id: liveChat.id });
      toast(t('Session resumed: write to carry on.'));
    } else if (target.dataset.liveAllow || target.dataset.liveRefuse) {
      const allow = !!target.dataset.liveAllow;
      await api('/api/session/permission', { id: liveChat.id, request: target.dataset.liveAllow ?? target.dataset.liveRefuse, allow });
      toast(allow ? t('Allowed: the agent is told to go ahead.') : t('Refused. Tell the agent what to do instead, if you like.'));
    } else if (target.dataset.liveUnqueue) {
      await api('/api/session/queue/remove', { id: liveChat.id, item: target.dataset.liveUnqueue });
    }
    await pollLive();
    refresh();
  } catch (error) {
    toast(error.message);
    target.disabled = false;
  }
});

$('#new-conversation').addEventListener('click', async () => {
  const ok = await confirmDialog(t('New conversation'), t('The manager forgets this conversation and starts another one. Its notes about your preferences stay.'), t('Start a new one'));
  if (!ok) return;
  await api('/api/new-conversation', {}).catch(error => toast(error.message));
  refresh();
});

$('#reset-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  try {
    await api('/api/reset-grants', { action: 'add', expires: form.expires.value, note: form.note.value });
    form.reset();
    toast(t('Free reset recorded.'));
    refresh();
  } catch (error) {
    toast(error.message);
  }
});

/** Shows what would stop, asks, and stops only what you saw. */
async function stopProject(id) {
  const { processes } = await api('/api/stop-project', { project: id, preview: true });
  if (!processes.length) return toast(t('Nothing of this project to stop.'));
  const shown = processes.slice(0, 12).map(x => `${x.name} (PID ${x.pid}, ${bytes(x.ram)})`);
  if (processes.length > shown.length) shown.push(t('and {count} more', { count: processes.length - shown.length }));
  const ok = await confirmDialog(
    t('Stop {project}', { project: projectName(id) }),
    `${t('{count:This process|These {count} processes} will be ended, and anything unsaved in {count:it|them} is lost. Chiefmate and the crew at work are never stopped.', { count: processes.length })}\n\n${shown.join('\n')}`,
    t('Stop them'),
  );
  if (!ok) return;
  const { stopped } = await api('/api/stop-project', { project: id, pids: processes.map(x => x.pid) });
  toast(t('{count} {count:process|processes} stopped.', { count: stopped.length }));
}

$('#limits-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  try {
    // only the week's: the session's pause is set in Spending (drawSpending)
    await api('/api/limits', { pause_at_plan_week: Number(form.week.value) / 100 });
    toast(t('Limits saved.'));
    refresh();
  } catch (error) {
    toast(error.message);
  }
});

document.addEventListener('click', event => {
  for (const menu of document.querySelectorAll('details.menu[open]')) if (!menu.contains(event.target) || event.target.closest('.menu-item')) menu.open = false;
});
document.addEventListener('keydown', menuKey, true); // Escape and the arrows in an open menu (ui/choose.js)

document.addEventListener('click', async event => {
  const target = event.target.closest('[data-run],[data-assign],[data-select],[data-cancel],[data-resume],[data-merge],[data-suggestion],[data-stop],[data-expand],[data-reset-used],[data-reset-remove],[data-reader],[data-autopilot],[data-autopilot-mode],[data-session-mode],[data-session-boost],[data-spending-dismiss],[data-window-auto],[data-window-reset-use],[data-account-assist],[data-needs-done],[data-needs-session],[data-needs-refuse],[data-call-open],[data-call-answer],[data-call-more],[data-call-later],[data-calls-more],[data-attn-seen],[data-attn-more],[data-attn-archived],[data-context],[data-session-open],[data-session-end],[data-project-open],[data-project-dev],[data-project-planning],[data-project-task],[data-project-live],[data-charge-open],[data-work-now],[data-new-work],[data-live-review],[data-clean-copy],[data-rename-session],[data-work-pick],[data-work-member],[data-task-talk],[data-call-engineering],[data-work-open],[data-work-release],[data-terminal-open],[data-terminal-release],[data-project-manager],[data-browser-focus],[data-browser-close]');
  if (!target) return;
  // A project's name inside a row that opens on a click (Projects) goes to its page, and nothing else.
  if (event.target.closest('a.project-link') && !target.matches('a')) return;
  try {
    if (target.hasAttribute('data-project-task')) {
      // The form is in the "Tasks and history" tab.
      location.hash = `#project/${encodeURIComponent(pageProject())}/tasks`;
      drawProjectPage();
      $('#project-task-form').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
      $('#project-task-form').instruction.focus();
      return;
    } else if (target.hasAttribute('data-project-live')) {
      await workLive(pageProject());
      return;
    } else if (target.dataset.liveReview || target.dataset.cleanCopy) {
      const x = allSessions().find(s => s.id === (target.dataset.liveReview || target.dataset.cleanCopy));
      if (!x) return;
      if (target.dataset.liveReview) await showWorkChanges(x);
      else if (await confirmDialog(t('Release clean copy'), t('Only a verified clean folder with no outstanding commits can be released. Its conversation stays available.'), t('Release clean copy'))) {
        const result = await api('/api/session/release-tree', { id: x.id });
        toast(result.released ? t('Copy released') : t('The separate folder was kept. Review its files and commits.'));
        await refresh();
      }
      return;
    } else if (target.hasAttribute('data-new-work') || target.dataset.renameSession) {
      await conversationDialog(pageProject(), target);
      return;
    } else if (target.dataset.workNow) {
      await workNow(pageProject(), target.dataset.workNow, target, target.dataset.separate ? { separate: true } : {});
      return;
    } else if (target.hasAttribute('data-work-pick')) {
      // "Work with another agent": whom, then Work now with that one
      const key = await pickAgent(pageProject());
      if (key) await workWith(pageProject(), key, target);
      return;
    } else if (target.dataset.workMember) {
      // an agent's own button on its card (Crew view): Work now with it, or Talk with it on its task
      await workWith(target.dataset.workProject, target.dataset.workMember, target);
      return;
    } else if (target.dataset.taskTalk !== undefined) {
      // the live conversation with a task's agent (one task, or the choice among several)
      await workNow(pageProject(), 'claude', target, target.dataset.taskTalk ? { run: target.dataset.taskTalk } : {});
      return;
    } else if (target.dataset.callEngineering) {
      // "Call engineering", on the notice of the manager failing: "Work now" on Chiefmate's own project, with the
      // state and the recent errors.
      await workNow(target.dataset.callEngineering, 'claude', target, { incident: 'engineering' });
      return;
    } else if (target.dataset.workRelease) {
      target.disabled = true;
      await api('/api/work-now/release', { id: target.dataset.workRelease });
      toast(t("The crew's task goes on now in its own working copy."));
      await refresh();
      if (liveChat.id === target.dataset.workRelease) pollLive();
      return;
    } else if (target.dataset.workOpen) {
      const x = allSessions().find(s => s.id === target.dataset.workOpen);
      if (x) location.hash = sessionHash(x);
      return;
    } else if (target.hasAttribute('data-terminal-open')) {
      // "Open in terminal" (src/terminal.mjs): the owner's free Claude Code, in a window of its own on this computer.
      target.disabled = true;
      try {
        const r = await api('/api/terminal', { project: pageProject() });
        const held = r.terminal?.held?.length ? ` ${t("The crew's task is paused and resumes when you close the window.")}` : '';
        toast(r.existing ? t('Your terminal is already open: look for its window.') : `${t('Terminal open in a window of its own: Claude Code reads the project and answers you there.')} ${t('The first time in a folder, it asks whether you trust it: choose "Yes, I trust this folder".')}${held}`);
        await refresh();
      } finally {
        target.disabled = false;
      }
      return;
    } else if (target.dataset.terminalRelease) {
      target.disabled = true;
      await api('/api/terminal/release', { id: target.dataset.terminalRelease });
      toast(t('The crew goes on in this project, while your terminal stays open.'));
      await refresh();
      return;
    } else if (target.dataset.projectManager) {
      // the Conversation, its next messages about the project (the "About" tag over its field)
      chatAbout = target.dataset.projectManager;
      location.hash = '#manager';
      drawChatAbout();
      return;
    } else if (target.dataset.chargeOpen) {
      // The conversation with the project's agent in charge, pinned first in Live: the one open (or the latest) carries
      // on; else a new one.
      const id = target.dataset.chargeOpen;
      if (!state.charge?.[id]?.session) {
        target.disabled = true;
        await api('/api/session', { profile: state.charge[id].profile });
        await refresh();
      }
      const session = state.charge?.[id]?.session;
      const hash = `${projectHash(id, 'live')}${session ? `/${encodeURIComponent(session)}` : ''}`;
      // A new hash brings the conversation into view (showView); already on it, it is brought here.
      if (location.hash !== hash) location.hash = hash;
      else {
        drawProjectPage();
        showChargeChat();
      }
      return;
    } else if (target.dataset.projectPlanning) {
      if (editingItem !== null) {
        location.hash = '#planning';
        return toast(t('Finish editing the item first.'));
      }
      planFilter.status = 'open';
      planFilter.priority = '';
      planFilter.project = target.dataset.projectPlanning;
      planFilter.query = $('#board-search').value = '';
      boardTop = 0;
      location.hash = '#planning';
      drawPlanning(true);
      return;
    } else if (target.dataset.projectOpen) {
      const app = target.dataset.projectOpen;
      await api('/api/project/open', { project: pageProject(), app });
      toast(app === 'vscode' ? t('Opening VS Code…') : t('Opening the folder…'));
      return;
    } else if (target.dataset.projectDev) {
      const project = pageProject();
      if (target.dataset.projectDev === 'stop') {
        const ok = await confirmDialog(t('Stop the development environment'), t('The development environment of {project} stops, with everything it started.', { project: projectName(project) }), t('Stop'));
        if (!ok) return;
        const r = await api('/api/project/dev', { project, action: 'stop' });
        toast(r.stopped ? t('Development environment stopped.') : t('It was no longer running.'));
      } else {
        target.disabled = true;
        const r = await api('/api/project/dev', { project, action: 'start' });
        toast(r.background ? t('Development environment starting in the background: its address shows on this page when it is up.') : t('Development environment starting in a window of its own.'));
      }
      await refreshProjectPage();
    } else if (target.dataset.run) {
      const mission = state.missions.find(m => m.id === target.dataset.run);
      const ok = await confirmDialog(
        t('Run mission'),
        t('Run "{name}" now? The crew works in sequence and, at the end, opens a pull request for you to approve.', { name: mission?.name ?? '' }),
        t('Run it'),
      );
      if (!ok) return;
      await api('/api/mission', { mission: target.dataset.run });
      toast(t('Mission queued.'));
      location.hash = '#operations';
    } else if (target.dataset.assign) {
      // "Give a task": the project's Tasks form with the member chosen; a base agent's card asks the project first
      const project = target.dataset.assignProject || (await askTaskProject(target.dataset.assign));
      if (project) giveTask(project, target.dataset.assign);
    } else if (target.dataset.select) {
      selectedRun = target.dataset.select;
      // Opening a history result should keep a way back to the filtered list.
      if (phoneQuery.matches || target.closest('#log-list') || currentView() === 'log') {
        event.preventDefault();
        location.hash = `#log/${encodeURIComponent(selectedRun)}`;
      } else if (pageRun()) history.replaceState(null, '', `#log/${encodeURIComponent(selectedRun)}`);
      drawLog();
      await refreshDetail(true);
    } else if (target.dataset.cancel) {
      const ok = await confirmDialog(t('Cancel run'), target.dataset.shelved ? t('Its commits stay in the working copy, but they do not become a pull request.') + ` ${shelfLoss()}` : t('What has been done so far stays in the working copy, but it does not become a pull request.'), t('Cancel run'));
      if (!ok) return;
      const r = await api('/api/cancel', { id: target.dataset.cancel });
      toast(r.status === 'canceling' ? t('Canceling…') : t('Canceled.'));
    } else if (target.dataset.merge) {
      // The click is the owner's authorization: Chiefmate merges (src/merge.mjs).
      const m = await api('/api/merge', { run: target.dataset.merge, preview: true });
      const where = m.kind === 'pr' ? t('The pull request {address} is merged on GitHub.', { address: m.url }) : t('The branch {branch} is merged into {base} in {path}. Nothing is sent to GitHub.', { branch: m.branch, base: m.base, path: m.dir });
      const checks = m.failedChecks ? ` ${t('{count} {count:check|checks} failed.', { count: m.failedChecks })}` : '';
      if (!(await confirmDialog(t('Merge'), `${where}${checks}`, t('Merge'), t("A merge can't be undone from Chiefmate.")))) return;
      target.disabled = true;
      const done = await api('/api/merge', { run: target.dataset.merge });
      const message = done.discarded ? t('Local branch deleted') : done.merged.by === 'outside' ? t('Branch already merged') : t('Merged.');
      toast([message, done.copiesNote].filter(Boolean).join(' '));
      if (selectedRun === target.dataset.merge) await refreshDetail(true);
    } else if (target.dataset.resume) {
      // past the limit spends what the owner's limits keep: it asks first
      if (target.hasAttribute('data-ignore') && !(await confirmDialog(t('Resume past the limit'), t('The run goes back to the queue and runs even though the usage limit you set was reached: it uses the plan beyond that limit.'), t('Resume past the limit')))) return;
      await api('/api/resume', { id: target.dataset.resume, ignoreLimits: target.hasAttribute('data-ignore') });
      toast(t('Back in the queue.'));
    } else if (target.dataset.suggestion) {
      sendMessage(target.dataset.suggestion);
    } else if (target.dataset.browserFocus) {
      await api('/api/browser', { action: 'focus', pid: Number(target.dataset.browserFocus) });
    } else if (target.dataset.browserClose) {
      const b = (state.browsers ?? []).find(x => String(x.pid) === target.dataset.browserClose);
      if (b?.state === 'running' && !(await confirmDialog(t('Close the browser'), t("The task of this browser is still running: the agent loses the pages it has open. The sign-ins stay in the project's profile."), t('Close')))) return;
      target.disabled = true;
      await api('/api/browser', { action: 'close', pid: Number(target.dataset.browserClose) });
      toast(t('Browser closing.'));
    } else if (target.dataset.stop) {
      await stopProject(target.dataset.stop);
    } else if (target.dataset.expand) {
      const id = target.dataset.expand;
      if (!expanded.delete(id)) expanded.add(id);
      drawComputer();
      return;
    } else if (target.dataset.resetUsed) {
      await api('/api/reset-grants', { action: 'used', index: Number(target.dataset.resetUsed) });
      toast(t('Marked as used.'));
    } else if (target.dataset.resetRemove) {
      const ok = await confirmDialog(t('Remove free reset'), t('Remove free reset number {index} from the record?', { index: target.dataset.resetRemove }), t('Remove'));
      if (!ok) return;
      await api('/api/reset-grants', { action: 'remove', index: Number(target.dataset.resetRemove) });
    } else if (target.dataset.needsDone) {
      const answer = target.dataset.answer ?? null;
      // What the owner wrote to a question goes with the option, or alone with "Send".
      const key = `req:${target.dataset.request}`;
      const note = replyText(key);
      if (target.hasAttribute('data-reply-send') && !note) return toast(t('Write your answer first.'));
      const r = await api('/api/needs-you/done', { run: target.dataset.needsDone, id: target.dataset.request, answer, note: note || null });
      replyDrafts.delete(key);
      const sent = [answer, note].filter(Boolean).join(' — ');
      // The agent gets the answer once the band "Done: … Undo" is gone (src/needs.mjs, pollRequest).
      if (r?.logged) showUndo(r.logged, sent ? t('answered "{answer}"', { answer: sent }) : t('marked as done'), firstLine(r.what ?? ''));
      else toast(sent ? t('Answer sent: {answer}. The crew goes on.', { answer: sent }) : t('Marked as done. The crew goes on.'));
      if (selectedRun === target.dataset.needsDone) await refreshDetail(true);
    } else if (target.dataset.needsRefuse) {
      await api('/api/session/permission', { id: target.dataset.needsRefuse, request: target.dataset.request, allow: false });
      toast(t('Refused. Tell the agent what to do instead, if you like.'));
    } else if (target.dataset.needsSession) {
      const permission = (state.needs ?? []).some(n => n.id === target.dataset.request && n.kind === 'permission');
      await api('/api/needs-you/done', { session: target.dataset.needsSession, id: target.dataset.request });
      toast(permission ? t('Allowed: the agent is told to go ahead.') : t('Marked as done. The session opens now.'));
    } else if (target.dataset.attnSeen) {
      await api('/api/attention/seen', { ids: target.dataset.attnSeen.split(' ') });
      await refresh();
    } else if (target.hasAttribute('data-attn-archived')) {
      const { items } = await api('/api/attention/archived');
      $('#archive-list').innerHTML = archiveHtml(items ?? []);
      $('#archive-dialog').showModal();
      return;
    } else if (target.dataset.callOpen) {
      openAgentPanel(target.dataset.callOpen);
      return;
    } else if (target.dataset.callAnswer) {
      callAnswer = callAnswer === target.dataset.callAnswer ? null : target.dataset.callAnswer;
      drawAlerts(true);
      // A request to act is answered in words: its field, ready to write (a question's options come first).
      const call = callsNow().find(c => callKey(c) === callAnswer);
      if (call && !call.options?.length) $('#alerts .call-answer textarea')?.focus();
      return;
    } else if (target.dataset.callMore) {
      const key = target.dataset.callMore;
      if (!callsWhole.delete(key)) callsWhole.add(key);
      drawAlerts(true);
      return;
    } else if (target.dataset.callLater) {
      const r = await api('/api/needs-you/later', { run: target.dataset.callLater, id: target.dataset.request });
      // "Not now" can be taken back from the band: the call is back in the bar (src/needs.mjs, reopenRequest).
      if (r?.logged) showUndo(r.logged, decisionWord('later'), firstLine(r.what ?? ''));
      else toast(t('Left for later: it stays in Needs you, and the agent goes on with what it can.'));
    } else if (target.hasAttribute('data-calls-more')) {
      callsOpen = !callsOpen;
      if (callsOpen && phoneQuery.matches) attnOpen = false;
      drawAlerts(true);
      return;
    } else if (target.hasAttribute('data-attn-more')) {
      attnOpen = !attnOpen;
      // A phone has room for one: with the notices open, the calls go back to their line (an answer keeps its draft).
      if (attnOpen && phoneQuery.matches && callsNow().length) {
        [callsOpen, callAnswer] = [false, null];
        setFold('calls', true);
      }
      drawAlerts(true);
    } else if (target.dataset.sessionOpen) {
      target.disabled = true;
      const window = !!target.dataset.window;
      const session = await api('/api/session', { profile: target.dataset.sessionOpen, window });
      if (session.status === 'login') toast(t('Codex is not signed in: see the request at the top.'));
      else toast(window ? t('Session opened in a window of its own.') : session.existing ? t('This session was already open: here it is.') : t('Session opened here in the app.'));
      if (!window) location.hash = sessionHash(session);
    } else if (target.dataset.sessionEnd) {
      const x = allSessions().find(o => o.id === target.dataset.sessionEnd);
      const text = x?.separateTree
        ? t('End "{name}" and save its summary? The separate folder stays if it has pending work. Nothing is merged or published.', { name: x.name })
        : x?.work
        ? t('"{name}" ends, and anything the agent is doing stops. A summary of what was done and what is left open is kept for the next conversation, the manager is told, and a crew task you paused goes back to the queue.', { name: x?.name ?? '' })
        : x?.mode === 'app'
        ? t('"{name}" ends, and anything the agent is doing stops. Its history stays here, and Resume carries on in the same conversation.', { name: x?.name ?? '' })
        : t('The window of "{name}" closes, and anything the agent is doing stops. The conversation itself stays in the history of the tool.', { name: x?.name ?? '' });
      const ok = await confirmDialog(t('End session'), text, t('End'));
      if (!ok) return;
      const result = await api('/api/session/end', { id: target.dataset.sessionEnd });
      toast(x?.separateTree ? (result.released ? t('Copy released') : t('The separate folder was kept. Review its files and commits.')) : t('Session ended.'));
      if (liveChat.id === target.dataset.sessionEnd) pollLive();
    } else if (target.dataset.context) {
      const { text } = await api(`/api/run/${encodeURIComponent(target.dataset.context)}/context/${target.dataset.step}`);
      $('#context-text').textContent = text;
      $('#context-dialog').showModal();
      return;
    } else if (target.dataset.autopilot) {
      const on = target.dataset.autopilot === 'on';
      const choice = on ? delegationChoice($('#autopilot-form')) : {};
      doneUndo(await api('/api/autopilot', { enabled: on, ...choice }), on ? t('Autopilot on') : t('Autopilot off'), on ? t('Autopilot turned on.') : t('Autopilot turned off.'));
    } else if (target.dataset.autopilotMode) {
      await setAutopilotMode(target.dataset.autopilotMode);
    } else if (target.dataset.accountAssist) {
      // the assisted sign-in of a Claude account (src/signin.mjs), on this computer: a private browser window, the
      // account checked once signed in; one on the terminal's folder signs in to a folder of its own ("move")
      const id = target.dataset.accountAssist;
      await api('/api/accounts', { assist: id, ...(target.dataset.move !== undefined ? { move: true } : {}) });
      toast(t('A sign-in window opened on this computer: sign in with the account of {account} in the private window and click Authorize. Chiefmate checks it by itself.', { account: (state.accounts ?? []).find(a => a.id === id)?.name ?? id }));
    } else if (target.dataset.sessionMode) {
      // the session's shortcuts fill both settings (src/spending.mjs), of one account when the button names it
      const mode = SESSION_MODES().find(m => m[0] === target.dataset.sessionMode);
      if (target.dataset.sessionMode === 'all' && !(await confirmSpendAll('session', mode?.[2] ?? ''))) return;
      const r = await api('/api/spending', { mode: target.dataset.sessionMode, ...(target.dataset.account ? { account: target.dataset.account } : {}) });
      doneUndo(r, t('Session mode: {mode}', { mode: mode?.[1] ?? target.dataset.sessionMode }), t('Session mode: {mode}.', { mode: mode?.[1] ?? target.dataset.sessionMode }));
    } else if (target.dataset.sessionBoost) {
      const on = target.dataset.sessionBoost === 'on';
      if (on && !(await confirmDialog(target.textContent.trim(), t('Until the session renews, {about} Then your mode holds again by itself.', { about: SESSION_MODES()[2][2] }), t('Spend all')))) return;
      const r = await api('/api/spending', { boost: on, ...(target.dataset.account ? { account: target.dataset.account } : {}) });
      doneUndo(r, on ? t('Spending all until the session renews') : t('Back to your mode'), on ? t('Spending all until the session renews; then your mode holds again.') : t('Back to your mode now.'));
    } else if (target.hasAttribute('data-spending-dismiss')) {
      await api('/api/spending', { dismiss: true, ...(target.dataset.account ? { account: target.dataset.account } : {}) });
      toast(t('Not now: no more offers until the session renews.'));
    } else if (target.dataset.windowAuto) {
      // an account's automatic window resets of claude.ai (src/windowreset.mjs): the owner's switch
      const on = target.dataset.windowAuto === 'on';
      const s = (state.accounts ?? []).find(a => a.id === target.dataset.account)?.windowReset?.settings ?? {};
      const about = t("Chiefmate will use one of this account's window resets by itself when its projects' work waits for the 5-hour window (or the window passes {window}), the week is below {week} and more than {minutes} min are left before the window renews. It never uses the full reset, nor anything that costs money.", { window: percent(s.atWindow), week: percent(s.belowWeek), minutes: s.minMinutes });
      if (on && !(await confirmDialog(t('Automatic window resets'), about, t('Turn on')))) return;
      await api('/api/window-reset', { account: target.dataset.account, auto: on });
      toast(on ? t('Automatic window resets turned on.') : t('Automatic window resets turned off.'));
    } else if (target.dataset.windowResetUse) {
      // one window reset now, on the account's claude.ai page: it takes up to a minute or two
      if (!(await confirmDialog(t('Use a window reset'), t("Chiefmate opens this account's usage page on claude.ai, clicks only the window reset and confirms only a confirmation that says it resets the 5-hour limit."), t('Use one now'), t("A window reset used can't be given back.")))) return;
      target.disabled = true;
      toast(t('Using a window reset on claude.ai…'));
      const { attempt: a } = await api('/api/window-reset', { account: target.dataset.windowResetUse, use: true });
      toast(a.used ? (a.left == null ? t('Window reset used: the 5-hour window is back.') : t('Window reset used: {count} left.', { count: a.left })) : t('Not used: {reason}', { reason: a.reasonText ?? '' }));
    } else if (target.dataset.reader) {
      const action = target.dataset.reader;
      // with several Claude accounts, the button names the account whose profile it reads or signs in
      const which = target.dataset.account ? { account: target.dataset.account } : {};
      await api('/api/usage-reader', action === 'now' ? { read: true, ...which } : action === 'login' ? { login: true, ...which } : { enabled: action === 'on' });
      toast(action === 'now' ? t('Reading claude.ai…') : action === 'login' ? t('A window opened on this computer for you to sign in to claude.ai.') : action === 'on' ? t('Reading of claude.ai turned on.') : t('Reading of claude.ai turned off.'));
    }
    refresh();
  } catch (error) {
    toast(error.message);
  }
});

// ---------- The file viewer ----------
// Read only (src/files.mjs): images with zoom and a gallery, PDF in the browser's own reader, Markdown, text, and CSV
// or XLSX as a table; any other file shows only its facts. It opens from the paths in texts (fileLink), from a run's
// Files and from a project's Files tab. A reference is { path } on the disk or { run, file } in a run's branch, with
// "run" and "project" as the places to look for a relative path.

// related: the files that came together (a delivery and its companions, ui/deliveries.js), shown above the file to open
// next; table: the open table's mode ('chart' or 'table') and its chosen columns (ui/charts.js).
const viewer = { info: null, gallery: [], index: -1, zoom: false, sheet: 0, token: 0, related: [], table: { mode: 'chart', value: null, group: null, data: null } };
const fileUrl = (what, ref, extra = {}) =>
  `/api/files/${what}?${new URLSearchParams(Object.entries({ ...ref, ...extra }).filter(([k, v]) => ['path', 'run', 'file', 'project', 'sheet'].includes(k) && v !== undefined && v !== null && v !== ''))}`;
const sameRef = (a, b) => (a.file ? a.run === b.run && a.file === b.file : !b.file && String(a.path ?? '').toLowerCase() === String(b.path ?? '').toLowerCase());
const baseName = p => String(p ?? '').split(/[\\/]/).pop();
// Opened in a tab or downloaded: what the browser can't show safely goes as a download (see rawHeaders in src/files.mjs);
// a before and after page ("page") opens in a tab, sandboxed.
const downloads = info => !info.page && (['table', 'other'].includes(info.kind) || /\.(html?|xml|svg)$/i.test(info.name));

function fileSize(n) {
  if (n === null || n === undefined) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024).toLocaleString(locale())} KB`;
  return `${(n / 1024 ** 2).toLocaleString(locale(), { maximumFractionDigits: 1 })} MB`;
}

function releaseLocalPdf() {
  if (!viewer.info?.localUrl) return;
  URL.revokeObjectURL(viewer.info.localUrl);
  delete viewer.info.localUrl;
}

async function openFile(ref, { gallery = null, related = null } = {}) {
  // A click inside the viewer is canceled if it closes while loading.
  // A new click from the page survives an earlier dialog's delayed close event.
  const inside = $('#viewer').open;
  // Files that came together stay above the viewer while one of them is open; any other file leaves them.
  viewer.related = related ?? (viewer.related.some(r => sameRef(r.ref, ref)) ? viewer.related : []);
  const token = ++viewer.token;
  let info;
  try {
    info = await api(fileUrl('info', ref));
  } catch (error) {
    if (token !== viewer.token || (inside && !$('#viewer').open)) return;
    // Outside the viewer's folders, or in none of the project's copies: perhaps a file of your user folder.
    if (ref.path && !ref.file && (error.status === 404 || error.data?.reason === 'outside')) return openOnComputer(ref.path, error);
    toast(error.message);
    return;
  }
  if (token !== viewer.token || (inside && !$('#viewer').open)) return;
  releaseLocalPdf();
  const list = gallery ?? (info.gallery ?? []).map(g => ({ path: g.path, name: g.name }));
  const index = list.findIndex(g => sameRef(g, info.ref));
  Object.assign(viewer, { info, zoom: false, sheet: 0, gallery: index < 0 ? [] : list, index, table: { mode: 'chart', value: null, group: null, data: null } });
  if (!$('#viewer').open) $('#viewer').showModal();
  drawViewer(token);
}

/**
 * A file of your user folder (src/files.mjs, openOnComputer): on this computer, opened with its own app; elsewhere (the
 * phone), its path to copy, as it opens only on the computer. Not found: the path tried, with what the viewer said.
 */
async function openOnComputer(file, viewerError = null) {
  const here = offered('file-open');
  try {
    const r = await api('/api/files/open', { path: file, dryRun: !here });
    if (!here) pathDialog(t('Opens on the computer'), r.path, t('This file opens on the computer where Chiefmate runs, not here: copy its path to find it there.'));
    else toast(r.how === 'reveal' ? t('Shown in its folder on the computer: {name}', { name: baseName(r.path) }) : t('Opened on the computer: {name}', { name: baseName(r.path) }));
  } catch (error) {
    if (error.status !== 404) return toast(error.message);
    pathDialog(t('File not found'), error.data?.tried ?? file, [viewerError?.status === 404 ? viewerError.message : '', error.message].filter(Boolean).join('\n'));
  }
}

/** A path to copy, with a line on it (#path-dialog). */
function pathDialog(title, file, text) {
  $('#path-dialog-title').textContent = title;
  $('#path-dialog-pdf').hidden = !/\.pdf$/i.test(file ?? '');
  $('#path-dialog-text').textContent = text;
  $('#path-dialog-path').textContent = file;
  if (!$('#path-dialog').open) $('#path-dialog').showModal();
}

$('#path-dialog-copy').addEventListener('click', async () => {
  const file = $('#path-dialog-path').textContent;
  try {
    await navigator.clipboard.writeText(file);
  } catch {
    // Without a secure context (http on the phone), the browser's own copy of the selected path.
    getSelection().selectAllChildren($('#path-dialog-path'));
    document.execCommand('copy');
  }
  toast(t('Path copied.'));
});

function stepGallery(by) {
  const { gallery, index } = viewer;
  if (gallery.length < 2) return;
  openFile(gallery[(index + by + gallery.length) % gallery.length], { gallery });
}

function drawViewer(token = viewer.token) {
  const { info } = viewer;
  const raw = info.localUrl ?? fileUrl('raw', info.ref);
  $('#viewer-name').textContent = info.name;
  $('#viewer-name').title = info.ref.path ?? info.ref.file;
  // The copy a relative path was found in: the newest, when several copies of the project have it (src/files.mjs).
  const from = info.from ? (info.copies > 1 ? t('from {place}, the newest of {count} copies', { place: info.from.name, count: info.copies }) : t('from {place}', { place: info.from.name })) : '';
  $('#viewer-facts').textContent = [viewer.gallery.length > 1 ? `${viewer.index + 1} / ${viewer.gallery.length}` : '', fileSize(info.size), info.mtime ? shortDate(info.mtime) : '', from]
    .filter(Boolean).join(' · ');
  $('#viewer-tools').innerHTML = [
    info.kind === 'image' ? `<button type="button" class="button secondary small" data-viewer="zoom" aria-pressed="${viewer.zoom}">${esc(viewer.zoom ? t('Fit to screen') : t('Actual size'))}</button>` : '',
    info.dir ? '' : `<a class="button secondary small" href="${esc(raw)}" target="_blank" rel="noopener"${downloads(info) ? ' download' : ''}>${esc(downloads(info) ? t('Download') : t('Open in a tab'))}</a>`,
    // With its own app (an HTML page shown as a page, not as its code), on this computer only.
    info.ref.path && offered('file-open') ? `<button type="button" class="button secondary small" data-viewer="computer">${esc(t('Open on the computer'))}</button>` : '',
  ].join('');
  // A delivery's files: the one open marked, the others a click away.
  const related = viewer.related.length > 1
    ? `<span class="hint">${esc(t('Files of this delivery:'))}</span>${viewer.related.map((r, i) => {
      const here = sameRef(r.ref, info.ref) || r.name === info.name;
      return `<button type="button" class="tab${here ? ' active' : ''}"${here ? ' aria-current="true"' : ''} data-viewer-related="${i}">${esc(r.name)}</button>`;
    }).join('')}`
    : '';
  $('#viewer-related').innerHTML = related;
  $('#viewer-related').hidden = !related;
  const body = $('#viewer-body');
  body.dataset.kind = info.kind;
  body.scrollTop = 0;
  const loading = `<div class="empty">${esc(t('Loading…'))}</div>`;
  const current = () => token === viewer.token && $('#viewer').open;
  const failed = error => current() && (body.innerHTML = `<div class="empty">${esc(error.message)}</div>`);
  if (info.dir) {
    body.innerHTML = loading;
    api(fileUrl('list', { path: info.ref.path })).then(data => current() && (body.innerHTML = folderHtml(data, true)), failed);
  } else if (info.kind === 'image') {
    const nav = viewer.gallery.length > 1
      ? `<button type="button" class="viewer-nav prev" data-viewer="prev" aria-label="${esc(t('Previous'))}">‹</button><button type="button" class="viewer-nav next" data-viewer="next" aria-label="${esc(t('Next'))}">›</button>`
      : '';
    body.innerHTML = `<div class="viewer-stage${viewer.zoom ? ' zoomed' : ''}"><img src="${esc(raw)}" alt="${esc(info.name)}" data-viewer="zoom"></div>${nav}`;
  } else if (info.kind === 'pdf') {
    // Phones have no PDF reader inside a page: the PDF opens in a tab of its own.
    body.innerHTML = touchScreen()
      ? `<div class="empty"><a class="button" href="${esc(raw)}" target="_blank" rel="noopener">${esc(t('Open the PDF'))}</a></div>`
      : `<iframe class="viewer-pdf" src="${esc(raw)}" title="${esc(info.name)}"></iframe>`;
  } else if (info.kind === 'markdown' || info.kind === 'text') {
    body.innerHTML = loading;
    api(fileUrl('text', info.ref)).then(data => {
      if (!current()) return;
      const note = data.truncated ? `<p class="hint viewer-note">${esc(t('Only the beginning of this file is shown.'))}</p>` : '';
      const choices = /\.html?$/i.test(info.name) ? adjustmentOptions(data.text) : [];
      if (choices.length) {
        body.innerHTML = note + '<section class="adjustments"></section>';
        const panel = body.querySelector('.adjustments');
        showAdjustments(panel, choices, { t, esc });
        const folder = info.ref.path?.replace(/[\\/][^\\/]+$/, '');
        if (folder && folder !== info.ref.path) {
          compareAdjustments(panel, choices, {
            t, folder: () => api(fileUrl('list', { path: folder })),
            read: async name => {
              const path = folder + '/' + name;
              const file = await api(fileUrl('text', { path }));
              if (!file.truncated || !/^snap-[a-z0-9_-]+\.html?$/i.test(name)) return file;
              // Some snapshots put embedded styles before the body. The
              // viewer's download has the same path checks and the entire page.
              const response = await fetch(fileUrl('raw', { path }), { redirect: 'error' });
              const limit = 3 * 1024 * 1024;
              if (!response.ok || Number(response.headers.get('content-length')) > limit) throw new Error('Preview unavailable');
              const bytes = await response.blob();
              if (bytes.size > limit) throw new Error('Preview too large');
              return { text: await bytes.text(), truncated: false };
            },
          }).catch(() => {}); // The native form still works without access to sibling files.
        }
        const source = document.createElement('details');
        source.className = 'viewer-source';
        source.innerHTML = `<summary>${esc(t('Source text'))}</summary><pre class="viewer-text">${esc(data.text)}</pre>`;
        body.append(source);
        return;
      }
      body.innerHTML = note + (info.kind === 'markdown' ? `<div class="viewer-doc body">${md(data.text, { doc: info.ref })}</div>` : `<pre class="viewer-text">${esc(data.text)}</pre>`);
    }, failed);
  } else if (info.kind === 'table') {
    body.innerHTML = loading;
    api(fileUrl('table', info.ref, { sheet: viewer.sheet })).then(data => {
      if (!current()) return;
      viewer.table.data = data;
      drawTableView();
    }, failed);
  } else {
    body.innerHTML = `<div class="empty">${esc(t('This kind of file is not shown here.'))}<br><span class="hint">${esc(info.ref.path ?? info.ref.file)}</span></div>`;
  }
}

/** The open table, as a chart or as a table (tableViewHtml in ui/charts.js: the chart only when the table offers one). */
function drawTableView() {
  const body = $('#viewer-body');
  const { data, mode, value, group } = viewer.table;
  body.innerHTML = tableViewHtml(data, { mode, value, group, width: body.clientWidth - 32 }, { t, esc, locale: locale(), table: tableHtml, sheets: sheetTabs });
}

const sheetTabs = data => (data.sheets.length > 1
  ? `<div class="tabs viewer-sheets">${data.sheets.map((s, i) => `<button type="button" class="tab${i === data.sheet ? ' active' : ''}" data-viewer-sheet="${i}">${esc(s)}</button>`).join('')}</div>`
  : '');

/** A table's preview: the sheets as tabs, the first row as the fixed header, a note when only the first rows are shown. */
function tableHtml(data) {
  const tabs = sheetTabs(data);
  if (!data.rows.length) return `${tabs}<div class="empty">${esc(t('This table is empty.'))}</div>`;
  const width = Math.max(1, ...data.rows.map(r => r.length));
  const [head, ...rows] = data.rows;
  const cells = (r, tag) => Array.from({ length: width }, (_, i) => `<${tag}>${esc(r[i] ?? '')}</${tag}>`).join('');
  const note = data.truncated ? `<p class="hint viewer-note">${esc(t('Showing the first {shown} of {total} rows.', { shown: data.rows.length, total: data.total }))}</p>` : '';
  return `${tabs}${note}<div class="viewer-table"><table><thead><tr><th class="num">1</th>${cells(head, 'th')}</tr></thead><tbody>${rows.map((r, i) => `<tr><td class="num">${i + 2}</td>${cells(r, 'td')}</tr>`).join('')}</tbody></table></div>`;
}

/** A folder's list: up to its parent, then its folders and files (images with a thumbnail). inViewer: inside the viewer. */
function folderHtml(data, inViewer = false) {
  const up = data.parent ? `<li><button type="button" class="file-row" data-folder="${esc(data.parent)}"><span class="file-icon">↑</span><span>${esc(t('Up one folder'))}</span></button></li>` : '';
  const rows = data.entries.map(e => `<li><button type="button" class="file-row" ${e.dir ? 'data-folder' : 'data-file-path'}="${esc(e.path)}">
      <span class="file-icon">${e.kind === 'image' ? `<img loading="lazy" src="${esc(fileUrl('raw', { path: e.path }))}" alt="">` : e.dir ? '▸' : ''}</span>
      <span class="file-name">${esc(e.name)}</span><span class="hint num">${e.dir ? '' : esc(fileSize(e.size))}</span><span class="hint num file-date">${esc(shortDate(e.mtime))}</span>
    </button></li>`).join('');
  const empty = data.entries.length ? '' : `<li class="empty">${esc(t('This folder is empty.'))}</li>`;
  const more = data.more ? `<li class="hint">${esc(t('Only the first {count} items are listed.', { count: data.entries.length }))}</li>` : '';
  const search = data.entries.length ? `<div class="folder-search"><input type="search" data-folder-filter aria-label="${esc(t('Find in folder'))}" placeholder="${esc(t('Find in folder'))}"><span role="status">${esc(t('{count} {count:item|items}', { count: data.entries.length }))}</span></div>` : '';
  return `${search}<ul class="file-browser${inViewer ? ' in-viewer' : ''}">${up}${rows}${empty}${more}</ul>`;
}

document.addEventListener('input', event => {
  const input = event.target.closest('[data-folder-filter]');
  if (!input) return;
  const match = searchWords(input.value);
  let count = 0;
  for (const name of input.parentElement.nextElementSibling.querySelectorAll('.file-name')) {
    const visible = match([name.textContent]);
    name.closest('li').hidden = !visible;
    if (visible) count++;
  }
  input.nextElementSibling.textContent = t('{count} {count:item|items}', { count });
});

// A user-selected PDF stays on this device. It does not grant the server
// access to the folder or send the document to an agent.
const localPdf = () => `<button type="button" class="button secondary small" data-pick-pdf>${esc(t('Open a PDF from this device'))}</button>`;
const pdfInput = $('#local-pdf');
document.addEventListener('click', event => {
  if (event.target.closest('[data-pick-pdf]')) pdfInput.click();
});
pdfInput.addEventListener('change', async () => {
  const file = pdfInput.files?.[0];
  pdfInput.value = '';
  if (!file) return;
  const token = ++viewer.token;
  try {
    if (!/\.pdf$/i.test(file.name) || await file.slice(0, 5).text() !== '%PDF-') return toast(t('Select a PDF file.'));
    if (token !== viewer.token) return;
    if ($('#path-dialog').open) $('#path-dialog').close();
    releaseLocalPdf();
    const localUrl = URL.createObjectURL(new Blob([file], { type: 'application/pdf' }));
    const info = { name: file.name, size: file.size, mtime: file.lastModified, ref: {}, kind: 'pdf', localUrl };
    Object.assign(viewer, { info, gallery: [], related: [], zoom: false });
    $('#viewer').showModal();
    drawViewer(token);
  } catch (e) { toast(e.message); }
});

// What a run created or changed, by run: { at, status, data, loading }. Read again when its status changes, and every
// 30 seconds while it goes on.
const runFilesCache = new Map();

async function loadRunFiles(r) {
  const entry = runFilesCache.get(r.id) ?? {};
  runFilesCache.set(r.id, Object.assign(entry, { loading: true }));
  try {
    entry.data = await api(`/api/files/run/${encodeURIComponent(r.id)}`);
  } catch {
    entry.data = null;
  }
  Object.assign(entry, { at: Date.now(), status: r.status, loading: false });
  if (selectedRun === r.id) refreshDetail();
}

const fileStatus = s => (s === 'A' ? [t('new'), 'ok'] : s === 'D' ? [t('deleted'), 'error'] : [t('changed'), 'info']);

/** A run's Files: thumbnails of its images, then every file it created or changed, each opening the viewer. */
function runFilesHtml(r) {
  const c = runFilesCache.get(r.id);
  if (!c?.loading && (!c?.at || c.status !== r.status || (r.status === 'running' && Date.now() - c.at > 30_000))) loadRunFiles(r);
  const files = c?.data?.files ?? [];
  if (!files.length) return '';
  const images = files.filter(f => f.kind === 'image' && f.status !== 'D');
  const thumbs = images.length
    ? `<div class="file-thumbs">${images.slice(0, 12).map(f => `<button type="button" class="file-thumb" data-run-file="${esc(f.file)}" title="${esc(f.file)}"><img loading="lazy" src="${esc(fileUrl('raw', { run: r.id, file: f.file }))}" alt="${esc(baseName(f.file))}"></button>`).join('')}</div>`
    : '';
  const row = f => {
    const name = f.status === 'D' ? `<span class="secondary">${esc(f.file)}</span>` : `<a class="file-link" role="button" tabindex="0" data-run-file="${esc(f.file)}">${esc(f.file)}</a>`;
    return `<li>${stateHtml(fileStatus(f.status))} ${name} <span class="hint num">${esc(fileSize(f.size))}</span></li>`;
  };
  const shown = files.slice(0, 15).map(row).join('');
  const rest = files.length > 15 ? `<details><summary>${esc(t('{count} more', { count: files.length - 15 }))}</summary><ul class="file-list">${files.slice(15).map(row).join('')}</ul></details>` : '';
  const more = c.data.more ? `<p class="hint">${esc(t('Only the first {count} files are listed.', { count: files.length }))}</p>` : '';
  return `<div class="report run-files"><div class="report-top"><strong>${esc(t('Files'))}</strong><span class="hint">${esc(t('{count} created or changed by this run', { count: files.length }))}</span></div>${thumbs}<ul class="file-list">${shown}</ul>${rest}${more}</div>`;
}

/**
 * The final files the run left in .tmp/, kept in its own folder when it ended (run.artifacts, src/artifacts.mjs): each
 * opens in the viewer, the folder on the computer; what passed the size limit is said, not listed as kept.
 */
function keptFilesHtml(r) {
  const k = r.artifacts;
  if (!k?.dir || (!k.files?.length && !k.skippedCount)) return '';
  const sep = k.dir.includes('\\') ? '\\' : '/';
  const row = f => `<li><a class="file-link" role="button" tabindex="0" data-file="${esc(`${k.dir}${sep}${f.file.split('/').join(sep)}`)}">${esc(f.file)}</a> <span class="hint num">${esc(fileSize(f.size))}</span></li>`;
  const files = k.files ?? [];
  const rest = files.length > 15 ? `<details><summary>${esc(t('{count} more', { count: files.length - 15 }))}</summary><ul class="file-list">${files.slice(15).map(row).join('')}</ul></details>` : '';
  const more = k.more ? `<p class="hint">${esc(t('Only the first {count} files are listed.', { count: files.length }))}</p>` : '';
  const skipped = k.skippedCount
    ? `<p class="hint">${stateHtml([t('Not kept'), 'warn'])} ${esc(t('{count} {count:file|files} over the limit of {limit} MB per run, left out: {list}', { count: k.skippedCount, limit: k.limitMb, list: (k.skipped ?? []).map(f => `${f.file} (${fileSize(f.size)})`).join(', ') }))}</p>`
    : '';
  return `<div class="report run-kept"><div class="report-top"><strong>${esc(t('Final files kept'))}</strong><span class="hint">${esc(t('{count} {count:file|files} left in .tmp/, {size}', { count: k.count ?? files.length, size: fileSize(k.bytes) }))}</span></div>
    <p class="hint">${esc(t('Kept in {path}', { path: k.dir }))} <button type="button" class="button secondary small" data-open-folder="${esc(k.dir)}">${esc(t('Open folder'))}</button></p>
    <ul class="file-list">${files.slice(0, 15).map(row).join('')}</ul>${rest}${more}${skipped}</div>`;
}

const runImages = run => (runFilesCache.get(run)?.data?.files ?? []).filter(f => f.kind === 'image' && f.status !== 'D').map(f => ({ run, file: f.file, name: baseName(f.file) }));

// A project's Files tab: its folders (the crew's working copy, your clone), the libraries and the extra folders.
const browser = { project: null, roots: null, data: null, error: null };
const rootLabel = r => (r.kind === 'workspace' ? t("Crew's working copy") : r.kind === 'clone' ? t('Your clone') : r.kind === 'library' ? t('Libraries') : r.label);

async function browseTo(target) {
  const id = browser.project;
  try {
    browser.roots ??= (await api(`/api/files/roots?project=${encodeURIComponent(id)}`)).roots;
    const where = target ?? browser.roots[0]?.path;
    browser.data = where ? await api(fileUrl('list', { path: where })) : null;
    browser.error = null;
  } catch (error) {
    browser.error = error.message;
  }
  if (browser.project === id && pageProject() === id) drawProjectFiles(id);
}

function drawProjectFiles(id) {
  if (browser.project !== id) {
    Object.assign(browser, { project: id, roots: null, data: null, error: null });
    browseTo();
  }
  const { roots, data, error } = browser;
  const choices = (roots ?? []).map(r => `<button type="button" class="tab${data && data.root.path === r.path ? ' active' : ''}" data-browse-root="${esc(r.path)}" title="${esc(r.path)}">${esc(rootLabel(r))}</button>`).join('');
  // Where the list is, from its root: each folder on the way opens with a click.
  let crumbs = '';
  if (data) {
    const rel = data.path.slice(data.root.path.length).split(/[\\/]/).filter(Boolean);
    const sep = data.root.path.includes('\\') ? '\\' : '/';
    const at = i => data.root.path.replace(/[\\/]$/, '') + rel.slice(0, i).map(x => sep + x).join('');
    // Another project's folder (its working copy, reached through Chiefmate's own clone): named, so it isn't taken for this one's.
    const top = data.root.project && data.root.project !== id ? `${rootLabel(data.root)} · ${data.root.label}` : rootLabel(data.root);
    crumbs = `<div class="file-crumbs hint">${[`<button type="button" class="link-button" data-folder="${esc(data.root.path)}">${esc(top)}</button>`,
      ...rel.map((name, i) => `<button type="button" class="link-button" data-folder="${esc(at(i + 1))}">${esc(name)}</button>`)].join(' / ')}</div>`;
  }
  const html = `<div class="panel">
      <div class="folder-head"><div class="label">${esc(t('Files'))}</div>${localPdf()}</div>
      <p class="hint">${esc(t('Read only: open images, PDFs, tables and texts. Private files (.env, keys, .git) never show.'))}</p>
      ${roots && !roots.length ? `<div class="empty">${esc(t('No folder of this project on this computer yet.'))}</div>` : ''}
      ${choices ? `<div class="tabs file-roots">${choices}</div>` : ''}
      ${error ? `<div class="empty">${esc(error)}</div>` : data ? `${crumbs}${folderHtml(data)}` : roots?.length !== 0 ? `<div class="empty">${esc(t('Loading…'))}</div>` : ''}
    </div>`;
  draw('#project-files', html, html);
}

// The instructions' history: why a change was made, written in place (ui/instructions.js); a wider or narrower window
// puts the list and the change open side by side, or one after the other.
document.addEventListener('input', event => instructions.input(event) || contextInstructions.input(event));
document.addEventListener('submit', event => instructions.submit(event) || contextInstructions.submit(event));
for (const query of [narrowQuery, phoneQuery]) query.addEventListener('change', drawInstructions);

document.addEventListener('click', event => {
  // Adjustment documents have a read-only native representation in the viewer.
  const link = event.target.closest('a[href]');
  if (link && link.origin === location.origin && link.pathname === '/api/files/raw' && !link.hasAttribute('download') && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    const params = new URL(link.href).searchParams;
    if (/^(?:ajustes|adjustments)\.html?$/i.test(baseName(params.get('path') ?? params.get('file') ?? ''))) {
      event.preventDefault();
      openFile(Object.fromEntries(params));
      return;
    }
  }
  if (deliveries.click(event) || instructions.click(event) || contextInstructions.click(event) || agentInstructions.click(event) || audience.click(event)) return;
  const el = event.target.closest('.file-link, [data-run-file], [data-folder], [data-file-path], [data-viewer], [data-viewer-sheet], [data-viewer-mode], [data-viewer-related], [data-browse-root], [data-open-folder]');
  if (!el) return;
  event.preventDefault();
  const inViewer = !!el.closest('#viewer');
  if (el.dataset.viewerMode) {
    viewer.table.mode = el.dataset.viewerMode;
    drawTableView();
  } else if (el.dataset.viewerRelated) openFile(viewer.related[Number(el.dataset.viewerRelated)].ref);
  else if (el.dataset.viewer === 'prev' || el.dataset.viewer === 'next') stepGallery(el.dataset.viewer === 'next' ? 1 : -1);
  else if (el.dataset.viewer === 'computer') openOnComputer(viewer.info.ref.path);
  // a run's kept files folder (keptFilesHtml): on the computer, or its path to copy on the phone
  else if (el.dataset.openFolder) openOnComputer(el.dataset.openFolder);
  else if (el.dataset.viewer === 'zoom') {
    // Without drawing again: the image is not read a second time.
    viewer.zoom = !viewer.zoom;
    $('.viewer-stage')?.classList.toggle('zoomed', viewer.zoom);
    const button = $('#viewer-tools [data-viewer="zoom"]');
    button.textContent = viewer.zoom ? t('Fit to screen') : t('Actual size');
    button.setAttribute('aria-pressed', String(viewer.zoom));
  } else if (el.dataset.viewerSheet) {
    viewer.sheet = Number(el.dataset.viewerSheet);
    drawViewer();
  } else if (el.dataset.browseRoot) browseTo(el.dataset.browseRoot);
  else if (el.dataset.folder) {
    if (inViewer) openFile({ path: el.dataset.folder });
    else browseTo(el.dataset.folder);
  } else if (el.dataset.filePath) {
    const images = [...el.closest('.file-browser').querySelectorAll('[data-file-path]')].map(b => b.dataset.filePath).filter(p => /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i.test(p));
    openFile({ path: el.dataset.filePath }, { gallery: images.includes(el.dataset.filePath) ? images.map(p => ({ path: p, name: baseName(p) })) : null });
  } else if (el.dataset.runFile) {
    const run = el.closest('[data-files-run]')?.dataset.filesRun;
    const gallery = runImages(run);
    openFile({ run, file: el.dataset.runFile }, { gallery: gallery.some(g => g.file === el.dataset.runFile) ? gallery : null });
  } else if (el.dataset.file) {
    // A path in a text: looked for in the run or the project the text belongs to, if any.
    openFile({ path: el.dataset.file, run: el.closest('[data-files-run]')?.dataset.filesRun, project: el.closest('[data-files-project]')?.dataset.filesProject });
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.matches?.('.file-link')) event.target.click();
  if (!$('#viewer').open) return;
  if (event.key === 'ArrowRight') stepGallery(1);
  if (event.key === 'ArrowLeft') stepGallery(-1);
});
// A table's chart: the column to plot and the one to group by.
$('#viewer-body').addEventListener('change', event => {
  const pick = event.target.closest('[data-chart-value], [data-chart-group]');
  if (!pick) return;
  viewer.table[pick.matches('[data-chart-value]') ? 'value' : 'group'] = Number(pick.value);
  drawTableView();
});
$('#viewer-close').addEventListener('click', () => $('#viewer').close());
$('#viewer').addEventListener('close', () => {
  if ($('#viewer').open) return;
  releaseLocalPdf();
  $('#viewer-body').innerHTML = ''; // stops a PDF or a large image from staying in memory
});
// Phones: a swipe to the side goes to the next or previous image.
{
  let from = null;
  $('#viewer-body').addEventListener('touchstart', event => {
    from = event.touches.length === 1 && !viewer.zoom ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
  }, { passive: true });
  $('#viewer-body').addEventListener('touchend', event => {
    if (!from || viewer.info?.kind !== 'image') return;
    const dx = event.changedTouches[0].clientX - from.x;
    const dy = event.changedTouches[0].clientY - from.y;
    from = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) stepGallery(dx < 0 ? 1 : -1);
  }, { passive: true });
}

// Phones: the app fits the visible area (above the on-screen keyboard too: its top and height, --vv-top and --app-h, as
// Android shrinks the page for the keyboard while Safari pans the visible area over it), and the conversations take the
// height of their screen (--view-h). With the keyboard open over a field, the app is in typing mode: the bottom bar and
// the notices step aside (html.typing); in a conversation, so do the headers and the decisions, leaving its last
// messages and the field (html.typing-chat), and likewise in the call bar and an agent's panel (TYPING_PLACES). The
// keyboard is open when the visible area is well shorter than the screen. Should it not be recognized (the app opened
// with it already there, for one), the visible area alone decides what gives way to the field (html.short, --box-h: the
// calls, the queue and the messages; ui/style.css), and a field being written in that short
// area is typing mode too: in a live session and an agent's panel as in the manager's conversation, Send stays in sight.
const root = document.documentElement;
const typingField = el => !!el?.matches?.('textarea, input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=range], [type=file])');
const screenSize = { width: 0, height: 0 }; // the tallest visible area seen at this width: the screen without the keyboard
function keyboardOpen() {
  if (!window.visualViewport) return true; // no way to tell: the focus decides
  if (innerWidth !== screenSize.width) Object.assign(screenSize, { width: innerWidth, height: 0 });
  const visible = visualViewport.height * visualViewport.scale;
  screenSize.height = Math.max(screenSize.height, innerHeight, visible);
  return screenSize.height - visible > 120;
}
// Where the field being typed in is, beyond html.typing: a conversation, the call bar (it takes the visible area, its
// field and Send in view) or an agent's panel (it takes it too: its live feed folded, its talk's last messages, the
// field and Send).
const TYPING_PLACES = { 'typing-chat': '.chat-column', 'typing-call': '.call-bar', 'typing-panel': '#agent-panel' };
let typingFrom = null; // the screen and its scroll before typing in a conversation or the call bar, given back after
// That scroll once more, as the keyboard goes after the field was left (a tap off it): the app gets its height back a
// frame before the conversation does (--view-h), and the browser would bring the screen to its top in between, the
// field out of sight under the bottom bar (fit).
let givenBack = null;
function fitTyping() {
  const field = document.activeElement;
  const already = phoneQuery.matches && root.classList.contains('short'); // the keyboard there as the app opened
  const typing = (touchScreen() || phoneQuery.matches) && typingField(field) && (keyboardOpen() || already);
  const places = Object.entries(TYPING_PLACES).map(([name, where]) => [name, typing && !!field.closest(where)]);
  if (root.classList.contains('typing') === typing && places.every(([name, on]) => root.classList.contains(name) === on)) return;
  const view = $('.view.active');
  const [[, chat], [, call]] = places;
  const aside = chat || call; // the page's screen steps aside, or shrinks under the bar
  if (aside && !typingFrom) [typingFrom, givenBack] = [{ view, top: view.scrollTop }, null];
  root.classList.toggle('typing', typing);
  for (const [name, on] of places) root.classList.toggle(name, on);
  for (const area of [$('#message'), $('#live-text'), $('#agent-form').text]) fitField(area);
  markLongCalls(); // the call's text is cut again while its answer is written
  root.style.setProperty('--view-h', `${Math.round($('.content').clientHeight)}px`); // now, not a frame later
  if (chat) view.scrollTop = 0;
  else if (!aside && typingFrom) {
    if (typingFrom.view === view) view.scrollTop = typingFrom.top;
    givenBack = keyboardOpen() ? { ...typingFrom, until: Date.now() + 1500 } : null;
    typingFrom = null;
  }
}
if (window.visualViewport) {
  let fitted = 0; // the visible area's height at the last fit
  const fit = () => {
    // Zoomed in with no keyboard, the height times the zoom stays the screen's: the owner reads, nothing moves. Zoomed in
    // while typing, the app fits what shows, so the field and Send stay above the keyboard.
    const { scale, offsetTop } = visualViewport;
    const page = Math.max(innerHeight, root.clientHeight);
    const whole = Math.abs(visualViewport.height * scale - page) < 2 ? page : visualViewport.height * scale;
    const writing = typingField(document.activeElement) && keyboardOpen();
    const height = Math.round(writing ? visualViewport.height : whole);
    const shrank = height < fitted;
    fitted = height;
    root.style.setProperty('--app-h', `${height}px`);
    // Safari pans the visible area over the page instead of shrinking it: the app, fixed on phones, follows its top.
    root.style.setProperty('--vv-top', `${Math.round(Math.max(0, Math.min(offsetTop, page - height)))}px`);
    root.classList.toggle('short', whole < 520);
    // A page left scrolled once the keyboard is gone goes back to the top; never while typing, against Safari's own pan.
    if (scrollY && scale <= 1.01 && !keyboardOpen()) scrollTo(0, 0);
    fitTyping();
    // The keyboard gone: the conversation takes its height now, and the screen its scroll before the typing (givenBack).
    if (givenBack && !keyboardOpen()) {
      const { view, top, until } = givenBack;
      givenBack = null;
      root.style.setProperty('--view-h', `${Math.round($('.content').clientHeight)}px`);
      if (Date.now() < until && view === $('.view.active')) view.scrollTop = top;
    }
    // The field being typed in stays in sight once the app fits above the keyboard (in its screen's own scrolling).
    // In a conversation, with its buttons.
    if (shrank && typingField(document.activeElement)) {
      requestAnimationFrame(() => {
        const field = document.activeElement;
        (field?.closest?.('.compose') ?? field)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      });
    }
  };
  visualViewport.addEventListener('resize', fit);
  visualViewport.addEventListener('scroll', fit);
  fit();
}
new ResizeObserver(([entry]) => root.style.setProperty('--view-h', `${Math.round(entry.contentRect.height)}px`)).observe($('.content'));
// The room the conversation's field and its buttons take: the screen never gets less (ui/style.css).
new ResizeObserver(([entry]) => {
  const height = Math.ceil(entry.borderBoxSize[0].blockSize);
  if (height) root.style.setProperty('--box-h', `${height}px`);
}).observe($('#manager-form'));
document.addEventListener('focusin', fitTyping);
document.addEventListener('focusout', () => setTimeout(fitTyping, 0));
// A keyboard already there on a taller phone (the area is not short): nothing is folded, and the browser brings only the
// field into view; its buttons come with it. Once a keyboard would have opened, so the place before the typing stays.
document.addEventListener('focusin', ({ target }) => {
  const box = phoneQuery.matches && typingField(target) && target.closest('.compose');
  if (box) setTimeout(() => document.activeElement === target && !root.classList.contains('typing') && box.scrollIntoView({ block: 'nearest' }), 400);
});

// ---------- Scrolling
// The conversations (the manager's, a live session's, a step's talk) and the live feeds (a step's, a run's logbook, its
// speech history) keep the reader's place (ui/follow.js): they follow their end only while the reader is there, within
// a small slack; scrolled up, nothing moves under the reader when messages arrive, grow as they stream in or are drawn
// again, when an image or a card above loads, or when the box changes height (the keyboard, the field growing: the last
// line seen stays). One button after each feed, on the shared class "to-end": "New messages" once something arrived
// meanwhile, "To the end" a screen away; it goes back to the end. A feed with no scroll of its own (a step's talk on a
// phone, ui/style.css) keeps the place in the panel that scrolls it.
follow.watch($('#chat'));
follow.watch($('#live-feed'));
const readerOptions = { t, time: clockTime, follow, scrollerOf };
const chatReading = readingBar($('#chat'), $('#chat-reading'), readerOptions);
const liveReading = readingBar($('#live-feed'), $('#live-feed-reading'), readerOptions);
follow.watch($('#agent-talk'), { end: placeTalk });
follow.watch($('#agent-feed'), { news: 'activity' });
follow.watch($('#speech-list'), { edge: 'start', button: false });

/**
 * Phones: a field to write (a conversation's, an agent's panel's, an answer's) grows with its text up to five lines (its
 * max-height), then scrolls inside.
 */
function fitField(area) {
  if (!area) return;
  area.style.height = '';
  if (phoneQuery.matches && area.scrollHeight > area.clientHeight) area.style.height = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`;
}
for (const area of [$('#message'), $('#live-text'), $('#agent-form').text]) area.addEventListener('input', () => fitField(area));
// While typing, Send doesn't take the focus: the keyboard stays open for the next message (in the call bar, until the
// call closes with the answer).
for (const button of [$('#send'), $('#live-send'), $('#agent-form').querySelector('button[type=submit]')]) {
  button.addEventListener('mousedown', event => root.classList.contains('typing') && event.preventDefault());
}
document.addEventListener('mousedown', event => root.classList.contains('typing') && event.target.closest?.('[data-reply-send]') && event.preventDefault());

// ---------- Dictation ----------
// A microphone by each message field (ui/voice.js): one tap listens, another stops, a silence stops it too.
// The browser's own voice service transcribes, so the first use says so once; "ui.voice_input": false hides it.
const Recognition = recognizer(window);
const VOICE_NOTICE_KEY = 'chiefmate.voice-notice';
const MIC_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5"/><path d="M3 7.5a5 5 0 0 0 10 0M8 12.5V15M5.5 15h5"/></svg>';
const dictations = new Map(); // field → { button, dictation }
const voiceOn = () => !!Recognition && state?.ui?.voice_input !== false;
const voiceError = code => ({
  'not-allowed': t('The microphone is blocked for this page. Allow it in the browser to dictate.'),
  'service-not-allowed': t('The microphone is blocked for this page. Allow it in the browser to dictate.'),
  'audio-capture': t('No microphone was found.'),
  network: t("The browser's voice service didn't answer. Dictation needs the internet."),
  'no-speech': t('Nothing was heard.'),
  'language-not-supported': t("The browser's voice service doesn't have this language."),
})[code] ?? t('Dictation stopped ({error}).', { error: code });

function drawMic(field) {
  const { button, dictation } = dictations.get(field);
  const on = dictation?.listening ?? false;
  button.hidden = !voiceOn();
  button.setAttribute('aria-pressed', String(on));
  button.setAttribute('aria-label', on ? t('Stop dictating') : t('Dictate'));
  button.title = on ? t('Stop dictating (Ctrl+M)') : t('Dictate (Ctrl+M)');
  button.querySelector('.mic-state').textContent = on ? t('Listening…') : '';
}

/** Called on every refresh: the buttons follow the setting, and a dictation stops when it is turned off. */
function drawMics() {
  for (const [field, { dictation }] of dictations) {
    if (!voiceOn()) dictation?.abort();
    drawMic(field);
  }
}

function stopDictation(field) {
  dictations.get(field)?.dictation?.abort();
}

/** The first use only: the browser's voice service transcribes the audio. Dictate, cancel or turn dictation off. */
async function voiceNoticeAccepted() {
  try {
    if (localStorage.getItem(VOICE_NOTICE_KEY)) return true;
  } catch {
    // no storage: asked every time
  }
  const dialog = $('#voice-notice');
  dialog.returnValue = '';
  dialog.showModal();
  const answer = await new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }));
  if (answer === 'off') {
    try {
      state.ui = (await api('/api/voice-input', { enabled: false })).ui;
      drawMics();
      toast(t('Dictation is off. To turn it back on: "ui": { "voice_input": true } in config/chiefmate.json.'));
    } catch (error) {
      toast(error.message);
    }
    return false;
  }
  if (answer !== 'yes') return false;
  try {
    localStorage.setItem(VOICE_NOTICE_KEY, '1');
  } catch {
    // no storage
  }
  return true;
}

async function toggleDictation(field) {
  const entry = dictations.get(field);
  if (entry.dictation?.listening) return entry.dictation.stop();
  if (!voiceOn() || entry.dictation?.state === 'stopping' || !(await voiceNoticeAccepted())) return;
  for (const other of dictations.keys()) if (other !== field) stopDictation(other);
  const dictation = new Dictation({
    Recognition,
    field,
    lang: locale(),
    // Phones end on their own at a pause, and repeat words when kept listening
    continuous: !touchScreen(),
    onState: next => {
      drawMic(field);
      // Stopped by the owner or a silence: back to the field, ready to review (not on a phone: that opens the keyboard)
      if (next === 'idle' && !dictation.aborted && !touchScreen()) field.focus();
    },
    onError: code => toast(voiceError(code)),
  });
  entry.dictation = dictation;
  dictation.start();
}

for (const [field, place] of [[$('#message'), $('#send')], [$('#live-text'), $('#live-send')], [$('#agent-form').text, $('#agent-form button[type=submit]')]]) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button secondary mic';
  button.innerHTML = `${MIC_ICON}<span class="mic-state" aria-hidden="true"></span>`;
  button.hidden = true;
  place.before(button);
  dictations.set(field, { button, dictation: null });
  button.addEventListener('mousedown', event => event.preventDefault()); // the field keeps its focus and caret
  button.addEventListener('click', () => toggleDictation(field));
}
// Ctrl+M in a message field starts or stops its dictation; anywhere else, it stops the one listening.
document.addEventListener('keydown', event => {
  if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.key.toLowerCase() !== 'm' || !voiceOn()) return;
  const field = dictations.has(event.target) ? event.target : [...dictations].find(([, d]) => d.dictation?.listening)?.[0];
  if (!field) return;
  event.preventDefault();
  toggleDictation(field);
});
// Another page: the dictation stops there
window.addEventListener('hashchange', () => dictations.forEach((d, field) => stopDictation(field)));

// Images in the two conversations' fields: a button to attach (the phone offers its gallery and camera: no
// "capture"), a paste of an image (a screen print), and a drop on the conversation; the chips sit under the field.
for (const [which, zone] of [['manager', $('#manager-form').closest('.chat-column')], ['live', $('#live-body')]]) {
  const a = attachments[which];
  const field = $(a.field);
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button secondary attach';
  button.innerHTML = `${IMAGE_ICON}<span data-t="Image">${esc(t('Image'))}</span>`;
  button.dataset.tLabel = 'Attach images';
  button.dataset.tTitle = 'Attach images';
  button.setAttribute('aria-label', t('Attach images'));
  button.title = t('Attach images');
  input.style.display = 'none'; // the app's own input styles would show it despite "hidden"
  Object.assign(a, { button, input });
  dictations.get(field).button.before(button);
  field.form.append(input);
  a.box = document.createElement('div');
  a.box.className = 'compose-images';
  a.box.hidden = true;
  field.after(a.box);
  button.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    addImages(which, [...input.files]);
    input.value = '';
  });
  a.box.addEventListener('click', event => {
    const key = event.target.closest('[data-image-remove]')?.dataset.imageRemove;
    const chip = a.list.find(c => c.key === key);
    if (!chip) return;
    if (chip.url) URL.revokeObjectURL(chip.url);
    else if (chip.id) api('/api/returns', { remove: chip.id }).catch(() => {});
    a.list = a.list.filter(c => c !== chip);
    drawImageChips(which);
  });
  field.addEventListener('paste', event => {
    const files = pastedImages(event.clipboardData);
    if (!files.length) return;
    event.preventDefault();
    addImages(which, files);
  });
  // Files dragged from the computer; the queue's own dragging (queueDrag) is left to its handlers.
  const withFiles = event => !queueDrag && [...(event.dataTransfer?.types ?? [])].includes('Files');
  zone.addEventListener('dragover', event => {
    if (!withFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    zone.dataset.drop = state?.returns?.length ? t('Drop here to attach the image or the file') : t('Drop here to attach the image');
    zone.classList.add('dropping-images');
  });
  zone.addEventListener('dragleave', event => {
    if (!zone.contains(event.relatedTarget)) zone.classList.remove('dropping-images');
  });
  zone.addEventListener('drop', event => {
    zone.classList.remove('dropping-images');
    if (!withFiles(event)) return;
    event.preventDefault();
    addImages(which, [...event.dataTransfer.files]);
  });
}

const sidebar = new Sidebar({
  t, esc, projectTile, projectHash, sessionHash, shortDate, agentName, changed: onActivityRead,
  toolName: tool => tool === 'grok' ? 'Grok' : toolName(tool),
});
pairOwner();
showView();
drawClock();
setInterval(drawClock, 15_000);
setInterval(tickClocks, 1000);
setInterval(() => { if (!document.hidden) drawReading(); }, 1000);
refresh();
// With the tab hidden (or the phone's screen off), the state is read once a minute, enough for the title and the
// app's badge; the open conversation and agent panel wait. Back in view, everything is read at once.
let lastRefresh = Date.now();
setInterval(() => {
  if (document.hidden && Date.now() - lastRefresh < 60_000) return;
  lastRefresh = Date.now();
  refresh();
}, 2500);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  lastRefresh = Date.now();
  drawReading();
  refresh();
  pollLive();
  pollAgent();
});
