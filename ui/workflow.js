// Small, read-only projections of the state shared by Today, Tasks and the board.
const plain = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function searchWords(query) {
  const words = plain(query).trim().split(/\s+/).filter(Boolean);
  return fields => {
    if (!words.length) return true;
    const haystack = plain(fields.join(' '));
    return words.every(word => haystack.includes(word));
  };
}

export const needsTotal = needs => needs?.items?.length ?? ((needs?.count ?? 0) + (needs?.quiet ?? 0));

export const suspendedMission = m => !!m.suspended || m.standing === 'suspended';

// Group by the same calendar day as the clock on the device, including around midnight.
export function agenda(missions) {
  const days = new Map();
  const suspended = [];
  const manual = [];
  const scheduled = [];
  for (const m of missions) {
    if (suspendedMission(m)) suspended.push(m);
    else if (Number.isFinite(Date.parse(m.next))) scheduled.push(m);
    else manual.push(m);
  }
  scheduled.sort((a, b) => Date.parse(a.next) - Date.parse(b.next));
  for (const m of scheduled) {
    const day = new Date(m.next).toDateString();
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(m);
  }
  return { scheduled, days: [...days.values()], manual, suspended };
}

export function windowReading(w, now) {
  const past = !!w?.expired || Date.parse(w?.resets) <= now;
  return { past, used: !past && Number.isFinite(w?.used) ? w.used : null };
}

// Age and renewal are independent. The same twelve-hour interval as
// USAGE_FRESH in src/attention.mjs flags an older sample. Only a renewal
// invalidates a measured share, and only for the window that renewed.
export function accountReading(a, now, { weeklyOnly = false } = {}) {
  const u = a.usage ?? {};
  const five = windowReading(u.five_hour, now);
  const week = windowReading(u.seven_day, now);
  const windows = weeklyOnly ? [week] : [five, week];
  const stamp = Date.parse(u.updated);
  const measured = windows.some(w => w.used != null);
  const dated = Number.isFinite(stamp);
  const older = dated && now - stamp > 12 * 3600_000;
  const activeWeekHold = !!a.week_holds && week.used != null;
  const activeSessionHold = !weeklyOnly && five.used != null && Number.isFinite(a.session?.pause) && five.used >= a.session.pause;
  const login = a.login ?? {};
  const signIn = !!(login.hold || login.signedOut || login.state === 'signed_out' || login.warning?.step === 'expired');
  const status = a.standby ? 'standby' : signIn ? 'login' : activeWeekHold ? 'week' : activeSessionHold ? 'session'
    : windows.some(w => w.used >= 0.9) ? 'high' : '';
  return {
    five, week, status, measured, updated: dated ? u.updated : null, older,
    missing: windows.some(w => w.used == null), renewed: windows.some(w => w.past),
  };
}

// A usage notice identifies the window and its reset. Discard the old
// warning when that window expires, including between two server polls.
export function noticeWindow(notice, account, now) {
  if (notice.kind !== 'usage' || !account || account.credit) return undefined;
  const key = ['five_hour', 'seven_day'].find(k => notice.id?.startsWith(`usage:${k}:`));
  if (!key) return undefined;
  const w = account.usage?.[key];
  const { used } = windowReading(w, now);
  if (used == null || used < 0.7 || !notice.id.startsWith(`usage:${key}:${w.resets ?? ''}:`)) return null;
  const pause = key === 'five_hour' ? account.session?.pause : account.week_pause;
  return { key, used, resets: w.resets, pause };
}

// A proposal can cite a run which has already settled. Only an outstanding delivery
// or a wait reported by the queue can be presented as a current dependency.
export function dependencies(waits, cards) {
  return (waits ?? []).flatMap(wait => {
    const id = typeof wait === 'string' ? wait : wait.run;
    if (!id) return [];
    const card = cards.find(c => c.kind === 'merge' && c.run === id && !c.standing);
    if (card) return [{ id, title: card.title, card }];
    return wait.state ? [{ id, title: wait.title || id, state: wait.state }] : [];
  });
}

// A queued task is counted once, even when several deliveries hold it. Keep the
// server's order. A task needing the owner may still have another wait after that.
export function queueOverview(queue, cards, ownerDecides, otherWait) {
  const counts = { ready: 0, decision: 0, blocked: 0 };
  const rows = queue.map(run => {
    const waits = dependencies(run.waitsAfter, cards);
    const reason = otherWait(run);
    const decision = waits.some(w => w.card && ownerDecides(w.card));
    const kind = decision ? 'decision' : reason || run.waitsAfter?.length ? 'blocked' : 'ready';
    counts[kind]++;
    return { run, waits, reason, kind };
  });
  return { rows, counts };
}

// Never infer success, failure or approval from prose. An unverified result can
// still say what the report found, including an uneventful scheduled run.
export function resultOf(run, cards, managerSettles, t) {
  if (run.status !== 'done') return null;
  const card = cards.find(c => c.kind === 'merge' && c.run === run.id);
  if (run.merged) return [t('Merged'), 'ok'];
  if (run.discarded) return [t('Discarded'), 'neutral'];
  if (card?.hold) return [t('On hold'), 'warn'];
  if (card?.thirdParty) {
    if (card.followUp?.state === 'unsent') return [t('To send'), 'warn'];
    if (card.followUp?.state === 'waiting') return [t('On hold'), 'neutral'];
    return [t('Waiting for a third-party review'), 'info'];
  }
  if (card) return managerSettles(card) ? [t('With the manager'), 'info'] : [t('Waiting for your decision'), 'warn'];
  if (run.pullRequest) return [t('Pull request recorded'), 'info'];
  return [t('Run ended'), 'neutral'];
}

export function resultLine(run) {
  if (run.status !== 'done') return '';
  const { done, change } = run.outcome ?? {};
  const line = (Array.isArray(done) ? done : [done]).find(s => typeof s === 'string' && s.trim());
  return line ?? (typeof change === 'string' ? change : '');
}

// A run, the review step and the owner's decision are independent facts.
// Use the run id or the complete PR URL, never a number from a title.
export function runFacts(run, decisions, log, managerSettles) {
  const failed = run.status === 'failed' || !!run.steps?.some(step => step.status === 'failed');
  const reviewed = !!run.steps?.some(step => step.review && step.status === 'done') || run.review?.status === 'done';
  const record = log.find(e => e.kind === 'merge' && ((run.id && e.ref === run.id) || (run.pullRequest && e.ref === run.pullRequest))
    && ['merged', 'discarded'].includes(e.to));
  const card = run.id && decisions.find(c => c.kind === 'merge' && c.run === run.id);
  const merged = !!run.merged || (!run.discarded && !card && record?.to === 'merged');
  const discarded = !!run.discarded || (!run.merged && !card && record?.to === 'discarded');
  const delivered = !!(run.pullRequest || run.delivered || card || merged || discarded);
  const needs = !!(run.needsYou || (card && !card.hold && !managerSettles(card) && !card.thirdParty));
  return { failed, reviewed, merged, discarded, delivered, needs, attention: !!(failed || needs || card?.hold) };
}

// The board also contains manual work. Flag gaps for inspection without
// changing a status or declaring a missing run to be a failed one.
export function boardSignal(item, running, queued) {
  if (item.archived || !['queued', 'in_progress'].includes(item.status)) return '';
  if (!item.run) return 'unlinked';
  if (running.some(r => r.id === item.run)) return 'running';
  const wait = queued.find(r => r.id === item.run);
  if (wait) return wait.waitsAfter?.length || wait.hold || wait.accountHold || wait.waitsForCopy ? 'blocked' : 'queued';
  if (['done', 'failed', 'canceled'].includes(item.run_status)) return 'ended';
  return item.run_status === 'paused' ? 'paused' : 'unknown';
}

export function pullRequestLabel(url) {
  const match = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)(?:[/?#]|$)/i.exec(url ?? '');
  return match ? `${match[1]} #${match[2]}` : null;
}
