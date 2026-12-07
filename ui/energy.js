// Energy saving in the app (src/energy.mjs on the server): the button at the top, its panel and the notice of the
// countdown. The drawing is pure (the energy state in, html out) and the controls take what they need from ui/app.js, so
// scripts/energy-ui.test.mjs runs both. Nothing here throws without a state, or with an older server's.

const DAY_MS = 24 * 3600_000;
const WAKE_BEFORE_MS = 5 * 60_000; // how long before the next work the alarm rings (WAKE_BEFORE on the server)
/** The hours suggested while none are set. */
export const SUGGESTED_HOURS = ['23:00', '07:00'];
const ANSWER_MS = 15_000; // a request with no answer by then is given up, so the button works again

/** Where it stands: 'none' (no state), 'countdown', 'asleep', 'awake' (just woke), 'off', 'problem', 'soon' or 'waiting'. */
export function energyMode(e, now = Date.now()) {
  if (!e || typeof e !== 'object') return 'none';
  if (e.countdownUntil) return 'countdown';
  // held with no countdown: about to sleep, or awake again (the minute after waking, the nightly restart's countdown)
  if (e.holding) return now - Date.parse(e.last?.wokeAt ?? '') < 2 * 60_000 || Date.parse(e.now?.wakeAt ?? '') <= now ? 'awake' : 'asleep';
  if (!e.enabled) return 'off';
  if (e.problems?.length) return 'problem';
  return e.now?.action === 'nap' ? 'soon' : 'waiting';
}

/** A time in words: "23:10", "tomorrow at 05:55" or the date. */
export function whenText(iso, { t, clockTime, shortDate, now = Date.now() }) {
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime())) return '—';
  if (at.toDateString() === new Date(now).toDateString()) return t('today at {time}', { time: clockTime(iso) });
  if (at.toDateString() === new Date(now + DAY_MS).toDateString()) return t('tomorrow at {time}', { time: clockTime(iso) });
  return shortDate(iso);
}

const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

/** The reasons it waits, the first one first, without the problems (said apart). */
export function reasonsOf(e) {
  const problems = new Set((e?.problems ?? []).map(p => p.id));
  return (e?.now?.blockers ?? []).filter(b => !problems.has(b.id)).map(b => b.text);
}

const ticking = (until, ui) => `<span class="num" data-until="${ui.esc(until)}" aria-hidden="true"></span>`;

/**
 * The button: { mode, kind (its color), long and short (what it says beside the icon, on a computer and on a phone; html),
 * name (for a screen reader) and help }.
 */
export function energyChip(e, ui) {
  const { t, esc, clockTime } = ui;
  const mode = energyMode(e, ui.now);
  const title = t('Energy saving');
  const chip = (kind, long, short, text) => ({ mode, kind, long, short, name: text ? `${title}: ${text}` : title, help: text });
  switch (mode) {
    case 'countdown':
      return chip('urgent', t('sleeps in {seconds} s', { seconds: ticking(e.countdownUntil, ui) }), `${ticking(e.countdownUntil, ui)} s`, t('the computer is about to sleep'));
    case 'asleep': {
      const text = e.now?.wakeAt ? t('wakes at {time}', { time: clockTime(e.now.wakeAt) }) : t('going to sleep');
      return chip('accent', esc(text), esc(e.now?.wakeAt ? clockTime(e.now.wakeAt) : ''), text);
    }
    case 'awake':
      return chip('accent', esc(t('just woke up')), '', t('just woke up'));
    case 'problem':
      return chip('error', esc(t('problem')), '!', `${t('problem')}. ${e.problems[0].text}`);
    case 'soon':
      return chip('accent', esc(t('about to sleep')), '', t('about to sleep'));
    case 'waiting': {
      const why = reasonsOf(e)[0] ?? '';
      if (!e.now?.napAt) return chip('accent', esc(t('on, waiting')), '', `${t('on, waiting')}. ${why}`);
      const text = t('sleeps after {time}', { time: clockTime(e.now.napAt) });
      return chip('accent', esc(text), esc(clockTime(e.now.napAt)), `${t('turned on')}, ${text}. ${why}`);
    }
    default:
      return chip('', '', '', t('switched off'));
  }
}

const problemsHtml = (problems, { t, esc }) => problems.map(p => `<div class="energy-problem"><strong>${esc(p.text)}</strong>${p.fix ? `<span>${esc(t('How to fix it: {fix}', { fix: p.fix }))}</span>` : ''}</div>`).join('');

/** The top of the panel: the state in one line, its reason and what to do about it. */
export function energyNowHtml(e, ui) {
  const { t, esc } = ui;
  const line = (kind, text) => `<p class="energy-line state-${kind}">${esc(text)}</p>`;
  const problems = e?.problems ?? [];
  switch (energyMode(e, ui.now)) {
    case 'none':
      return line('neutral', t('No connection to Chiefmate'));
    case 'countdown':
      return `<div class="energy-count"><p class="energy-line state-urgent">${t('The computer sleeps in {seconds} seconds', { seconds: ticking(e.countdownUntil, ui) })}</p>
        <button type="button" class="button energy-cancel" data-energy-cancel>${esc(t('Cancel'))}</button></div>`;
    case 'asleep':
      return line('accent', t('The computer is going to sleep now.'));
    case 'awake':
      return line('accent', t('The computer has just woken up: the work goes on in a minute.'));
    case 'off':
      return line('neutral', t('Off: the computer stays on.')) + (problems.length ? `<p class="hint">${esc(t('Even if you turn it on, it would not sleep:'))}</p>${problemsHtml(problems, ui)}` : '');
    case 'problem':
      return line('error', t('On, but the computer does not sleep:')) + problemsHtml(problems, ui);
    case 'soon':
      return line('accent', t('On: the computer is about to sleep.'));
    default: {
      const [first, ...rest] = reasonsOf(e);
      return line('accent', first ? t('On, waiting: {why}', { why: first }) : t('On, waiting.'))
        + (rest.length ? `<details class="energy-more" data-keep-open="energy-reasons"><summary>${esc(rest.length === 1 ? t('1 more reason') : t('{count} more reasons', { count: rest.length }))}</summary><ul>${rest.map(r => `<li>${esc(r)}</li>`).join('')}</ul></details>` : '');
    }
  }
}

/** What an alarm wakes the computer for. */
function wakeFor(e, ui) {
  const { t } = ui;
  const { wakeAt, next } = e.now;
  if (next && Math.abs(Date.parse(next.at) - WAKE_BEFORE_MS - Date.parse(wakeAt)) < 60_000) return t('for: {what} ({time})', { what: next.what, time: ui.clockTime(next.at) });
  const end = String(e.hours ?? '').split('-')[1]?.trim().padStart(5, '0');
  const wakes = new Date(wakeAt);
  if (end && end === `${String(wakes.getHours()).padStart(2, '0')}:${String(wakes.getMinutes()).padStart(2, '0')}`) return t('the end of your hours');
  return t('it never sleeps more than 12 hours');
}

/** The next nap and wake (while on) and the last nap. */
export function energyNextHtml(e, ui) {
  const { t, esc } = ui;
  if (!e || typeof e !== 'object') return '';
  const rows = [];
  const row = (name, value, detail) => rows.push(`<div><dt>${esc(name)}</dt><dd>${esc(value)}${detail ? `<span>${esc(detail)}</span>` : ''}</dd></div>`);
  const n = e.now ?? {};
  if (e.enabled && !e.problems?.length) {
    if (['countdown', 'asleep', 'soon'].includes(energyMode(e, ui.now))) row(t('Next nap'), t('Now'), '');
    else row(t('Next nap'), n.napAt ? t('From {when}', { when: whenText(n.napAt, ui) }) : t('No time yet'), n.napAt ? t('if nothing comes up and no one uses the computer') : t('when nothing above stops it'));
    if (n.wakeAt) {
      const restart = n.willRestart ? t('then restarts Windows') : e.restart?.on && e.restart.possible !== false && n.restartWhy ? t('no restart then: {why}', { why: n.restartWhy }) : '';
      row(t('Next wake'), whenText(n.wakeAt, ui), [wakeFor(e, ui), restart].filter(Boolean).join(' · '));
    } else row(t('Next wake'), t('No time yet'), n.next ? t('next work: {what}, {when}', { what: n.next.what, when: whenText(n.next.at, ui) }) : '');
  }
  if (e.last?.sleptAt) {
    const how = e.last.by === 'alarm' ? t('woken by its alarm') : t('woken by someone or by another program');
    row(t('Last nap'), t('{from}, until {to}', { from: whenText(e.last.sleptAt, ui), to: sameDay(e.last.sleptAt, e.last.wokeAt) ? ui.clockTime(e.last.wokeAt) : whenText(e.last.wokeAt, ui) }), [how, e.last.restarted ? t('then restarted Windows') : ''].filter(Boolean).join(' · '));
  }
  return rows.join('');
}

/** The notice of the countdown, on every section; empty when there is none. */
export function energyNoticeHtml(e, ui) {
  const { t, esc } = ui;
  if (energyMode(e, ui.now) !== 'countdown') return '';
  return `<p><strong>${t('The computer sleeps in {seconds} seconds', { seconds: ticking(e.countdownUntil, ui) })}</strong><span>${esc(t('Nothing is going on, so it saves energy. It wakes by itself.'))}</span></p>
    <button type="button" class="button energy-cancel" data-energy-cancel>${esc(t('Cancel'))}</button>`;
}

/**
 * The button that turns it on or off: { label, what (where it stands and what a click does) }. Turning it on turns on
 * away mode too, and turning it off brings the owner back (src/energy.mjs): away is the state's "away", or null.
 */
export function powerLook(e, { t }, away = null) {
  if (!e?.enabled) return { label: t('Turn on energy saving'), what: e ? t('It is off. Turned on, the computer sleeps when there is nothing to do, and away mode comes on with it.') : '' };
  return { label: t('Turn off energy saving'), what: away ? t('It is on, and so is away mode. Turned off, the computer stays on and you are back.') : t('It is on. Turned off, the computer stays on.') };
}

/** The hours as the fields show them: { allDay, from, to }. */
export function hoursOf(text) {
  const [from, to] = String(text ?? '').split('-').map(x => x.trim().padStart(5, '0'));
  return from && to ? { allDay: false, from, to } : { allDay: true, from: SUGGESTED_HOURS[0], to: SUGGESTED_HOURS[1] };
}

/** The nightly restart: { checked, disabled, why (why it is not possible) }. */
export function restartLook(e, { t }) {
  const possible = e?.restart?.possible !== false;
  return {
    checked: !!e?.restart?.on && possible,
    disabled: !e || !possible,
    why: possible ? '' : t('Windows does not sign in by itself after a restart, so Chiefmate would not come back until you typed the password.'),
  };
}

/** What to say once it was turned on: when it would sleep, or why not. */
export function turnedOnText(e, ui) {
  const { t } = ui;
  if (e?.problems?.length) return t('On, but the computer does not sleep yet: {why}', { why: e.problems[0].text });
  if (e?.now?.action === 'nap') return t('On. The computer sleeps in about a minute, if nothing comes up. A notice comes first.');
  if (e?.now?.napAt) return t('On. The computer may sleep from {when}, if nothing comes up.', { when: whenText(e.now.napAt, ui) });
  return t('On. The computer sleeps when nothing is left to do.');
}

/**
 * The controls. app: { $, api, refresh, draw, toast, tick, t, esc, clockTime, shortDate, state() (or null), online(),
 * here() (on the computer where Chiefmate runs), answerMs (tests) }. Returns { draw }, called on every reading and when offline.
 */
export function energyControls(app) {
  const { $, t } = app;
  const ui = () => ({ t, esc: app.esc, clockTime: app.clockTime, shortDate: app.shortDate, now: Date.now() + (app.skew?.() ?? 0) });
  const now = () => (app.online() ? app.state()?.energy ?? null : null);
  let saving = null; // { enabled } or { restart }, what is being saved: shown meanwhile, gone when the answer comes
  let hours = null; // the hours being edited, not saved yet: a reading never resets them
  let asked = 0; // the last change asked: an older answer that comes late is not said
  let said = null; // { text, error, wait }: the answer to the last change, in the panel (it covers the toast)

  /** The request's answer, or an error in plain words when none comes (a lost connection, a Chiefmate that is busy). */
  function answered(request) {
    const none = () => new Error(t('Chiefmate did not answer. See whether it is on or off and try again.'));
    let timer;
    return Promise.race([
      request.catch(error => {
        throw error instanceof TypeError ? none() : error; // fetch's own failure, in the browser's words
      }),
      new Promise((_, reject) => (timer = setTimeout(() => reject(none()), app.answerMs ?? ANSWER_MS))),
    ]).finally(() => clearTimeout(timer));
  }

  function put(selector, html) {
    const box = $(selector);
    const active = globalThis.document?.activeElement;
    const inside = !!active && box !== active && box.contains?.(active);
    const changed = app.draw(selector, html, html);
    if (changed) app.tick();
    // the place drawn again keeps the keyboard's place
    if (changed && inside && !box.contains(globalThis.document.activeElement)) (box.querySelector('summary, button') ?? $('#energy-on')).focus();
    return changed;
  }

  function drawButton(e) {
    const button = $('#energy');
    button.hidden = !e;
    if (!e) return;
    const chip = energyChip(e, ui());
    button.setAttribute('aria-pressed', String(!!e.enabled));
    button.setAttribute('aria-label', chip.name);
    button.dataset.kind = chip.kind;
    button.title = chip.help;
    put('#energy-when', chip.long ? `<span class="energy-long">${chip.long}</span><span class="energy-short">${chip.short}</span>` : '');
  }

  function drawNotice(e) {
    const html = energyNoticeHtml(e, ui());
    $('#energy-notice').hidden = !html;
    put('#energy-notice', html);
  }

  function drawPanel(e) {
    if (!$('#energy-dialog').open) return;
    put('#energy-now', energyNowHtml(e, ui()));
    const next = energyNextHtml(e, ui());
    $('#energy-next').hidden = !next;
    put('#energy-next', next);
    const on = $('#energy-on');
    const power = powerLook(e, ui(), app.online() ? app.state()?.away ?? null : null);
    on.textContent = power.label;
    on.disabled = !e;
    // the countdown's Cancel is the one that stands out then
    on.className = energyMode(e, ui().now) === 'countdown' ? 'button secondary energy-power' : 'button energy-power';
    $('#energy-on-what').textContent = power.what;
    const look = restartLook(e, ui());
    const restart = $('#energy-restart');
    restart.checked = saving?.restart ?? look.checked;
    restart.disabled = look.disabled;
    $('#energy-restart-why').textContent = look.why;
    $('#energy-restart-why').hidden = !look.why;
    drawHours(e);
    $('#energy-afar').hidden = app.here();
    const answer = $('#energy-said');
    if (answer.textContent !== (said?.text ?? '')) answer.textContent = said?.text ?? '';
    answer.className = said?.error ? 'energy-said state-error' : said?.wait ? 'energy-said energy-wait' : 'energy-said';
  }

  function drawHours(e) {
    const set = hours ?? hoursOf(e?.hours);
    $('#energy-all-day').checked = set.allDay;
    $('#energy-all-day').disabled = !e;
    for (const [id, value] of [['#energy-from', set.from], ['#energy-to', set.to]]) {
      // the field being typed in is left as it is
      if (globalThis.document?.activeElement !== $(id) && $(id).value !== value) $(id).value = value;
      $(id).disabled = !e || set.allDay;
    }
    $('#energy-hours-fields').hidden = set.allDay;
    $('#energy-hours-save').hidden = !hours;
  }

  function draw() {
    const e = now();
    drawButton(e);
    drawNotice(e);
    drawPanel(e);
  }

  /** Reads Windows (what it would do now); a failure only leaves what is known. */
  async function preview() {
    try {
      const e = await answered(app.api('/api/energy', { action: 'preview' }));
      await answered(app.refresh());
      return e;
    } catch {
      return null;
    }
  }

  async function save(change, answer) {
    if (saving) return draw();
    const mine = ++asked;
    saving = change;
    said = { text: t('Saving…'), wait: true };
    draw();
    try {
      await answered(app.api('/api/energy', { action: 'set', ...change }));
      if (change.hours !== undefined) hours = null;
      await answered(app.refresh()).catch(() => {}); // saved: the next reading shows it
      saving = null;
      draw();
      const text = await answer();
      if (mine === asked) said = { text };
    } catch (error) {
      said = { text: error.message, error: true };
      if (!$('#energy-dialog').open) app.toast(error.message);
    } finally {
      // the panel shows what is really set
      saving = null;
      draw();
    }
  }

  async function cancel() {
    try {
      await answered(app.api('/api/energy', { action: 'cancel' }));
      said = { text: t('Canceled: the computer stays on. It tries again in an hour.') };
    } catch (error) {
      said = { text: error.message, error: true };
    }
    if (!$('#energy-dialog').open) app.toast(said.text);
    await answered(app.refresh()).catch(() => {});
    draw();
  }

  async function saveHours() {
    if (!hours) return;
    const { allDay, from, to } = hours;
    if (!allDay && (!from || !to || from === to)) {
      said = { text: t('Fill in two different times.'), error: true };
      return draw();
    }
    await save({ hours: allDay ? '' : `${from}-${to}` }, () => (allDay ? t('Saved: it may sleep at any time.') : t('Saved: it only sleeps from {from} to {to}.', { from, to })));
  }

  const edit = patch => {
    hours = { ...(hours ?? hoursOf(now()?.hours)), ...patch };
    drawHours(now());
  };

  $('#energy').addEventListener('click', () => {
    said = null;
    hours = null;
    $('#energy-dialog').showModal();
    draw();
    // during the countdown the keyboard starts on Cancel, not on the switch above it
    $('#energy-now').querySelector?.('[data-energy-cancel]')?.focus();
    preview();
  });
  $('#energy-on').addEventListener('click', () => {
    const enabled = !now()?.enabled;
    return save({ enabled }, async () => (enabled ? turnedOnText((await preview()) ?? now(), ui()) : t('Off: the computer stays on.')));
  });
  $('#energy-restart').addEventListener('change', event => {
    const restart = event.target.checked;
    return save({ restart }, () => (restart ? t('Saved: it restarts once a night.') : t('Saved: it does not restart.')));
  });
  $('#energy-all-day').addEventListener('change', event => edit({ allDay: event.target.checked }));
  for (const [id, key] of [['#energy-from', 'from'], ['#energy-to', 'to']]) {
    $(id).addEventListener('input', event => edit({ [key]: event.target.value }));
    // Enter saves the hours instead of closing the panel
    $(id).addEventListener('keydown', event => {
      if (event.key !== 'Enter') return undefined;
      event.preventDefault();
      return saveHours();
    });
  }
  $('#energy-hours-save').addEventListener('click', saveHours);
  for (const id of ['#energy-notice', '#energy-now']) {
    $(id).addEventListener('click', event => (event.target.closest('[data-energy-cancel]') ? cancel() : undefined));
  }
  return { draw };
}
