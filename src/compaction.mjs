// The warning before a step's forced compaction. Claude Code compacts a step's context on its own once it reaches the
// auto-compact window (compactWindow in src/claude.mjs), at whatever point the agent is then: in the middle of an edit, a
// test run or a thought. From a band below it (compact_warn), Chiefmate tells the agent once, at a safe point (right
// after an action's result, so no action is cut and none is dropped before it runs: runClaude's deliver), to close what
// it is doing, commit and write in a few lines what is done and what is left; right after that turn, Chiefmate sends
// "/compact" with those lines as its focus, then tells the agent to go on. When the agent says it is nearly done, there
// is no compaction: with only a few turns left, it would cost more than it saves (it rereads the context once to
// summarize it). Only Claude Code steps, whose process stays alive between turns (runClaude's nextTurn): a Codex or
// Grok step is left as it is.
//
// The step's live state (l.closing) goes through these phases:
//   armed    under the band;
//   due      past it: the agent's turn is ended after its next action's result (asked: deliver was called);
//   told     the warning went in as a turn: the agent closes its sub-task and writes its summary;
//   compact  "/compact <summary>" went in as a turn;
//   done     the agent went on; armed again once a compaction brings the context back under the band.
import { compactTokens, compactWindow } from './claude.mjs';
import { formatNumber, t } from './i18n.mjs';
import { clip } from './util.mjs';

// numbers in the agent's turns, which are in English whatever the app's language
const en = n => new Intl.NumberFormat('en').format(n ?? 0);

/** How far below the auto-compact window the warning comes by default, in tokens (300k: at 220k). */
export const WARN_MARGIN = 80_000;

/**
 * The band of a step's warning, in tokens, or null (no warning): its agent's "compact_warn", else its project's, else
 * the installation's ("off" for none), else WARN_MARGIN under the auto-compact window (never under half of it). None
 * when it would come at or past the window, nor by default with the window "off" (Claude Code's own).
 */
export function compactWarn({ agent, project, config, window = compactWindow({ agent, project, config }) } = {}) {
  for (const v of [agent?.compact_warn, project?.compact_warn, config?.compact_warn]) {
    const n = compactTokens(v);
    if (n === undefined) continue;
    return n === null || (window && n >= window) ? null : n;
  }
  return window ? Math.max(Math.round(window / 2), window - WARN_MARGIN) : null;
}

/** A step's closing state at its start (l.closing), or null: no band, or not a Claude Code step. */
export function closingState({ tool = 'claude', agent, project, config } = {}) {
  if (tool !== 'claude') return null;
  const window = compactWindow({ agent, project, config });
  const warn = compactWarn({ agent, project, config, window });
  return warn ? { warn, window, phase: 'armed', asked: false, said: '', nearly: false, compacted: false } : null;
}

/**
 * Follows the step's events (runClaude's onEvent) for its closing: past the band, the agent's turn is ended right after
 * its next action's result ("done", l.process.deliver), so the warning goes in as its next turn; what it says once told
 * is its summary; a compaction is noted. log(text): a line for the step's logbook.
 */
export function closingWatch(l, event, log = () => {}) {
  const c = l?.closing;
  if (!c) return;
  if (event.type === 'context' && event.used) {
    if (c.phase === 'done' && event.used < c.warn) Object.assign(c, { phase: 'armed', asked: false, said: '', nearly: false, compacted: false });
    if (c.phase === 'armed' && event.used >= c.warn) {
      c.phase = 'due';
      log(t('Context at {used} tokens, past the warning band ({warn}): at the next safe point, the agent is told to close what it is doing before the forced compaction at {window}', {
        used: formatNumber(event.used), warn: formatNumber(c.warn), window: formatNumber(c.window ?? l.context?.window ?? 0),
      }));
    }
  } else if (event.type === 'done') {
    // An action just got its result: the turn ends here, before the model goes on (a reading comes with the model's
    // answer, which may be about to ask for an action: ended then, that action would be dropped). Never in a live
    // conversation with the owner, nor while the agent waits for them: it goes once that ends.
    if (c.phase === 'due' && !c.asked && !l.talkTurn && !l.waiting) c.asked = !!l.process?.deliver?.();
  } else if (event.type === 'say' && !event.limit && c.phase === 'told') {
    // all it says in that turn: it may go on working after its lines, so its last words are not always the summary
    const text = event.text.trim();
    c.said = c.said ? `${c.said}\n${text}` : text;
    if (NEARLY_DONE.test(text)) c.nearly = true;
  } else if (event.type === 'compact') {
    if (c.phase === 'due') c.phase = 'done'; // Claude Code compacted first: nothing left to warn about
    else if (c.phase === 'told' || c.phase === 'compact') c.compacted = true;
  }
}

/**
 * The next turn of the step's closing at the end of a turn (runs.mjs liveTurn), or null (nothing of it now). ended:
 * { error, limit, stopped } of the turn that ended; stopped: Chiefmate ended it at a safe point (deliver), so the agent
 * had not finished its part. pending: the owner's (or the manager's) messages wait: the warning waits for them, and
 * after the compaction they are the agent's next turn (they tell it to go on with its part).
 */
export function closingTurn(l, ended = {}, { pending = false, log = () => {} } = {}) {
  const c = l?.closing;
  if (!c || l.talkTurn || l.waiting) return null;
  if (c.phase === 'told') {
    // Claude Code compacted meanwhile, on its own: no second compaction
    if (c.compacted) return goOn(c, pending, log);
    // little left: a compaction would cost more than the few turns it saves (it rereads the context once to summarize
    // it, then writes the new one to the cache), so the agent finishes in this context
    if (c.nearly) {
      Object.assign(c, { phase: 'done', said: '', nearly: false });
      if (pending) return null;
      log(t('The agent is nearly done: no compaction, it finishes in this context'));
      return goOnTurn('skipped');
    }
    c.phase = 'compact';
    log(t('The agent closed what it was doing: Chiefmate compacts the context with its summary as the focus'));
    return compactCommand(c.said);
  }
  if (c.phase === 'compact') return goOn(c, pending, log);
  if (c.phase === 'due') {
    // only a turn Chiefmate ended at a safe point: one the agent ended itself has its report
    if (ended.stopped && !pending) {
      c.phase = 'told';
      return warningTurn(c, l.context);
    }
    c.asked = false; // asked again at the next reading
  }
  return null;
}

function goOn(c, pending, log) {
  const compacted = c.compacted;
  Object.assign(c, { phase: 'done', said: '' });
  if (pending) return null;
  log(compacted ? t('The agent goes on with its part after the compaction') : t('The compaction did not happen: the agent goes on with its part'));
  return goOnTurn(compacted);
}

/** How the agent's summary says that little is left (warningTurn asks for it at the start of a line). */
export const NEARLY_DONE = /^\W*nearly done\b/im;

/** The "/compact" turn: Claude Code's own command, the agent's summary as its focus (cut to a sane length). */
export function compactCommand(summary = '') {
  const focus = clip(summary, 3000); // one line: Claude Code reads the command's argument whole
  return focus ? `/compact Keep what this step needs to finish its part. The agent's own summary of what is done and what is left: ${focus}` : '/compact';
}

/** The warning, as the agent's next turn. context: { used, window } of the step now. */
export function warningTurn(c, context = {}) {
  const used = en(context.used || c.warn);
  const at = c.window ? `Claude Code compacts it on its own at ${en(c.window)} tokens` : `Claude Code compacts it on its own near the end of the model's window (${en(context.window)} tokens)`;
  return [
    `A note from Chiefmate (not from the owner): this session's context is at ${used} tokens, and ${at}, at whatever point you are then. Close your work at a good point first, so the compaction keeps what matters:`,
    "1. Finish the sub-task you are on (don't start a new one) and commit what you changed on the branch, if anything.",
    '2. Then write a few lines: what is done, what is left, and what you need to remember to go on (files, decisions, open problems, commands to rerun).',
    "3. End your turn right after those lines: no more actions, and not the step's report yet. Chiefmate compacts the context with your lines as its focus, then tells you to go on.",
    'If only a few actions are left (finishing touches, a last check, the report), begin those lines with "NEARLY DONE" and still end your turn: a compaction would then cost more than it saves, so Chiefmate skips it and tells you to finish in this context.',
  ].join('\n');
}

/** The turn after the compaction (compacted: true, false when it did not happen, "skipped" when little was left). */
export function goOnTurn(compacted = true) {
  return [
    compacted === 'skipped'
      ? 'No compaction, then: this session keeps its context.'
      : compacted
        ? 'Chiefmate compacted this session\'s context, with your summary as its focus.'
        : 'The compaction did not happen; this session keeps its context.',
    "Go on with what is left of your part. Check git status and git log if you need to see where you are. When you finish, your last message is still the step's full report; if your part was already done, write that report now.",
  ].join(' ');
}
