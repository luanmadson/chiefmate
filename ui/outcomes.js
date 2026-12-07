// The outcomes of a card in Needs you (src/decisions.mjs, ui/app.js): one button for each thing the owner can choose,
// each with its line in plain words of what happens, and the one the manager recommends marked (in brass, with a small
// "Recommended" tag). "Not now" and a proposal's "Later" never look alike: Not now leaves the card here, Later sends the
// item back to Planning. Pure: ui/app.js draws the rows; scripts/unit.mjs tests that every recommendation has its button.

/** The card's action its recommendation points to ("advice", src/decisions.mjs), or null. */
export const recommendedAction = c => ({ now: 'approve', approve: 'approve', later: 'postpone', discard: 'discard' })[c.advice] ?? null;

/**
 * A local delivery sent to GitHub as a pull request (src/localpr.mjs), on the owner's click: its row says where it goes
 * (the repository, the branch and its base). The main one on work someone else reviews; beside Approve otherwise.
 */
const sendRow = (c, t, main) => ({
  action: 'send', label: t('Send and open the pull request'), main,
  line: t('Pushes {branch} to {repo} and opens a pull request into {base} there; nothing is merged.', { branch: c.send.branch, repo: c.send.repo, base: c.send.base }),
});

/** What "Not now" does, on every card that has it. */
export const notNowLine = t => t("Stays here, under Left for later; the manager doesn't ask again today.");

// The lines of an action card's own buttons (src/actions.mjs, "acts"); a link that only opens a page has none.
const ACT_LINES = {
  resume: t => t('The run goes on from where it paused.'),
  'resume-past': t => t('It goes on even past the usage limit it stopped at.'),
  cancel: t => t('Ends the run: what it did stays in the working copy, not as a pull request.'),
  spend: t => t('Spends all until the session renews; then your mode holds again.'),
  'window-reset': t => t("Uses one of the account's window resets now; it can't be given back."),
  'reset-used': t => t('Marks this free reset as used.'),
  'sign-in': t => t('Opens the window to sign in to this account again.'),
  'reader-login': t => t('Opens a window on this computer to sign in to claude.ai.'),
  engineering: t => t('Starts Work now on Chiefmate, with the state and the recent errors.'),
};

/**
 * A card's outcomes, in order: [{ action (its data-decide), option (a question's), act (an action card's own button,
 * drawn by the app), label, line, style ("primary", "secondary" or "danger"), recommended }], or for a question's free
 * options one row { options: [{ option, recommended }], line }. With a recommendation, only its button is primary.
 */
export function cardOutcomes(c, t) {
  const rows = [];
  const add = row => rows.push({ recommended: false, main: false, danger: false, ...row });
  const later = () => {
    if (!c.seen) add({ action: 'later', label: t('Not now'), line: notNowLine(t) });
  };
  if (c.kind === 'decision') {
    add({ action: 'approve', label: t('Do now'), line: t('It becomes a task for its agent, in its turn; Undo works until it starts.'), main: true });
    add({ action: 'postpone', label: t('Later'), line: t('Goes back to Planning, as Future: nothing is lost.') });
    add({ action: 'discard', label: t('Discard'), line: t('Leaves the board as discarded; Restore, in Planning, brings it back.'), danger: true });
  } else if (c.kind === 'merge' && c.thirdParty) {
    // Work someone else reviews: nothing to approve nor to leave for later. Remind the reviewer on GitHub (the one
    // recommended once it has waited over a week), or close it, the owner's own click with its confirmation. A local
    // delivery not sent yet: Send is its main button, and nothing reaches the reviewer before it.
    if (c.send) add(sendRow(c, t, true));
    if (c.url) add({ act: 'remind', label: t('Remind on GitHub'), line: t('Opens it on GitHub, with a reminder copied to paste there.'), recommended: !!c.followUp?.overdue, quiet: true });
    add({
      action: 'discard', label: c.url ? t('Close') : t('Discard'), danger: true,
      line: c.url ? t('Closes it on GitHub without merging; it can be reopened there.') : t('Leaves the branch in your clone, not merged.'),
    });
  } else if (c.kind === 'merge') {
    if (c.hold?.retry) add({ action: 'retry', label: t('Try again'), line: t('Tries the merge again now: once its cause is fixed.') });
    else if (c.approve) {
      // Failed checks never make Approve the main button: with no recommendation, none is in brass.
      add({
        action: 'approve', label: t('Approve'), main: !c.checksFailed,
        line: c.url ? t("Merges the pull request on GitHub now; a merge can't be undone from here.") : t("Merges the branch into your clone now (nothing goes to GitHub); it can't be undone from here."),
      });
    }
    if (c.send) add(sendRow(c, t, false));
    const close = c.sessionPr ? t('Closes the pull request on GitHub without merging; its branch stays, and it can be reopened there.')
      : c.url ? t('Closes the pull request on GitHub without merging; it can be reopened there.') : t('Leaves the branch in your clone, not merged.');
    add({ action: 'discard', label: t('Discard'), line: close, danger: true });
    later();
  } else if (c.kind === 'push' || c.kind === 'cleanup') {
    add({
      action: 'approve', label: c.kind === 'push' ? t('Allow push') : t('Allow once'), main: true,
      line: c.kind === 'push' ? t('The manager may send exactly these commits, once; you can take it back until they are sent.') : t('The manager does it once; you can take it back until then.'),
    });
    add({ action: 'discard', label: t('Refuse'), line: c.kind === 'push' ? t('Nothing is sent; the manager is told.') : t('Nothing changes; the manager is told.'), danger: true });
  } else if (c.kind === 'action' && c.question != null) {
    // What the manager asks you to do outside the app (ask-owner --todo).
    add({ action: 'answer', option: c.options?.[0], label: t('I did it'), line: t('Tells the manager it is done; the card leaves.'), main: true });
    later();
    add({ action: 'discard', label: t("Won't do it"), line: t("Closes it without doing it; the manager is told."), danger: true });
  } else if (c.kind === 'question') {
    const options = c.options ?? [];
    // Questions whose options have a known effect: one row each. Their own "no" is an option, so no Close button.
    const known = c.request != null
      ? [t('The work is queued as a task at once.'), t('The request waits, on hold; nothing is done.'), t('The request is refused; the agent in charge is told.')]
      : c.rank ? [t("{name}'s rank changes in the settings at once.", { name: c.rank.name }), t('The rank stays as it is.')]
        : c.restartYes ? options.map(o => (o === c.restartYes ? t('Restarts the computer now (you confirm once more).') : t('Nothing restarts; the manager is told.')))
          : null;
    if (known) {
      options.forEach((o, i) => add({ action: 'answer', option: o, label: o, line: known[i] ?? known.at(-1), recommended: o === c.recommend }));
    } else if (c.effects?.some(Boolean)) {
      // What the manager says each option changes (ask-owner --effects): one row each, beside its button.
      options.forEach((o, i) => add({ action: 'answer', option: o, label: o, line: c.effects[i] || t('Your answer goes to the manager; you can change it until the manager reads it.'), recommended: o === c.recommend }));
      add({ action: 'discard', label: t('Close unanswered'), line: t('Closes the question with no answer; the manager is told.'), danger: true });
    } else {
      rows.push({ options: options.map(o => ({ option: o, recommended: o === c.recommend })), line: t('Your answer goes to the manager; you can change it until the manager reads it.') });
      add({ action: 'discard', label: t('Close unanswered'), line: t('Closes the question with no answer; the manager is told.'), danger: true });
    }
    later();
  } else if (c.kind === 'action') {
    for (const act of c.acts ?? []) add({ act, line: ACT_LINES[act]?.(t) ?? '' });
    // A session with usage to spare: its own Not now (src/spending.mjs).
    if (c.action === 'spare' && !c.seen) add({ act: 'spare-later', label: t('Not now'), line: t('No more offers until the session renews.') });
    else if (c.later) later();
  }
  // With a recommendation, its button alone in brass; else the main one, as before.
  const advised = recommendedAction(c);
  for (const r of rows) if (advised && r.action === advised) r.recommended = true;
  const any = rows.some(r => r.recommended || r.options?.some(o => o.recommended));
  let first = true;
  for (const r of rows) {
    if (r.options) continue;
    // A quiet button (a reminder) never takes the brass unless recommended.
    const primary = any ? r.recommended : r.act ? first && !r.quiet : r.main;
    if (r.act) first = false;
    r.style = primary ? 'primary' : r.danger ? 'danger' : 'secondary';
    delete r.main;
    delete r.danger;
    delete r.quiet;
  }
  return rows;
}

/** The outcomes of a step's call (src/needs.mjs): its options or "I did it", and Not now, which never says "Later". */
export function callOutcomes(c, t) {
  const sent = t('Your answer goes to the agent, and the call closes.');
  // With what each option changes (needs-you --effects): one row each, beside its button.
  const rows = c.options?.length && c.effects?.some(Boolean)
    ? c.options.map((o, i) => ({ option: o, label: o, line: c.effects[i] || sent, style: o === c.recommend ? 'primary' : 'secondary', recommended: o === c.recommend }))
    : c.options?.length
      ? [{ options: c.options.map(o => ({ option: o, recommended: o === c.recommend })), line: sent }]
      : [{ act: 'done', label: t('I did it'), line: t('Tells the agent it is done, and the call closes.'), style: 'primary', recommended: false }];
  rows.push({ act: 'call-later', label: t('Not now'), line: t('The agent stops waiting and goes on with what it can; the call stays here, under Left for later.'), style: 'secondary', recommended: false });
  return rows;
}
