// The message boxes in the app (src/messagebox.mjs): the flower in the title bar, a shortcut to the conversations that
// blinks while a message is new (in the spirit of the old messengers' tray flower, drawn here: six petals around a
// heart), and the conversation itself (#channel, #channel/<box>): what the person outside wrote and what the manager
// sent, oldest first, by day, each with its time, its project, its pull request and, for one that did not go, a word
// saying so. Only read here: the manager writes. ui: { t, esc, projectName, time, day, manager }.

/** The flower: six petals around a heart (its colors and its blinking are the style's, .flower in ui/style.css). */
export const flowerSvg = () => `<svg class="flower-ic" viewBox="0 0 16 16" aria-hidden="true"><g class="petals">${[0, 60, 120, 180, 240, 300]
  .map(a => `<ellipse cx="8" cy="4.15" rx="2.25" ry="3.2" transform="rotate(${a} 8 8)"/>`).join('')}</g><circle class="heart" cx="8" cy="8" r="1.75"/></svg>`;

/**
 * The flower's link from the boxes' summary (state.channels: [{ id, name, unread, last, failing }]): { hidden, html,
 * title, href, unread, failing }. One box: its name; more: "Messages". It goes to the box with something new, else the first.
 */
export function flowerOf(boxes, { t, esc }) {
  const list = Array.isArray(boxes) ? boxes : [];
  if (!list.length) return { hidden: true, html: '', title: '', href: '#channel', unread: 0, failing: false };
  const unread = list.reduce((n, b) => n + (Number(b.unread) || 0), 0);
  const failing = list.some(b => b.failing);
  const name = list.length === 1 ? list[0].name : t('Messages');
  const target = list.find(b => b.unread) ?? list[0];
  const count = unread ? t('{count} new', { count: unread }) : '';
  const title = [list.length === 1 ? t('Channel with {name}', { name }) : t('Messages from outside'),
    unread ? t('{count} {count:message|messages} not seen yet', { count: unread }) : t('nothing new'),
    failing ? t('a box is not being read') : ''].filter(Boolean).join(': ');
  const html = `${flowerSvg()}<span class="flower-name">${esc(name)}</span>${count ? `<span class="flower-count">${esc(count)}</span><span class="phone-unread" aria-hidden="true">${unread}</span>` : ''}`;
  return { hidden: false, html, title, href: `#channel/${encodeURIComponent(target.id)}`, unread, failing };
}

const dayKey = iso => new Date(iso).toDateString();

/**
 * One box's conversation (channelOf in src/messagebox.mjs: { id, name, projects, failing, messages }), the messages
 * of one project only when "project" is given: the projects filter (when more than one appears), then the messages by day.
 */
export function channelHtml(box, { t, esc, projectName, time, day, manager, project = '' }) {
  if (!box) return `<p class="note">${esc(t('No message box in the settings.'))}</p>`;
  const named = [...new Set(box.messages.map(m => m.project).filter(Boolean))];
  const shown = project && named.includes(project) ? box.messages.filter(m => m.project === project) : box.messages;
  const on = project && named.includes(project) ? project : '';
  const chip = (id, label) => `<button type="button" class="button small secondary${on === id ? ' on' : ''}" data-channel-project="${esc(id)}" aria-pressed="${on === id}">${esc(label)}</button>`;
  const filters = named.length > 1 ? `<div class="filters channel-filters" role="toolbar" aria-label="${esc(t('Show'))}">${chip('', t('All'))}${named.map(id => chip(id, projectName(id))).join('')}</div>` : '';
  const failing = box.failing ? `<p class="note channel-failing">${esc(t('The box has not been read since {time}: its messages wait there until it reads again.', { time: day(box.failing.since) + ' ' + time(box.failing.since) }))}</p>` : '';
  if (!shown.length) return `${failing}${filters}<p class="note">${esc(t('Nothing in this conversation yet. What {name} writes comes here by itself, and so does what the manager sends.', { name: box.name }))}</p>`;
  let last = '';
  const rows = shown.map(m => {
    const head = dayKey(m.at) !== last ? `<h3 class="channel-day">${esc(day(m.at))}</h3>` : '';
    last = dayKey(m.at);
    const who = m.dir === 'out' ? (m.by === 'owner' ? t('You') : manager) : m.from || box.name;
    const marks = [
      m.project ? `<span class="channel-project">${esc(projectName(m.project))}</span>` : '',
      m.pr ? (m.prUrl ? `<a href="${esc(m.prUrl)}" target="_blank" rel="noopener">${esc(t('PR #{number}', { number: m.pr }))}</a>` : `<span>${esc(t('PR #{number}', { number: m.pr }))}</span>`) : '',
      m.dir === 'in' && m.fresh ? `<span class="channel-new">${esc(t('New'))}</span>` : '',
      m.dir === 'out' && !m.ok ? `<span class="channel-failed">${esc(m.uncertain ? t('Delivery unconfirmed') : t('Not sent'))}</span>` : '',
    ].filter(Boolean).join('');
    const to = m.dir === 'out' ? `<span class="channel-to">${esc(t('to {name}', { name: box.name }))}</span>` : '';
    return `${head}<article class="channel-msg ${m.dir}${m.fresh ? ' fresh' : ''}${m.dir === 'out' && !m.ok ? ' failed' : ''}"><div class="channel-head"><strong class="channel-who">${esc(who)}</strong>${to}<time datetime="${esc(m.at)}">${esc(time(m.at))}</time>${marks}</div><div class="channel-text">${esc(m.text)}</div></article>`;
  }).join('');
  return `${failing}${filters}<div class="channel-list">${rows}</div>`;
}
