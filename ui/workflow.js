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
