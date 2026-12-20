// Read positions belong to the current tab and conversation. Never save
// message text, attachments, output, or credentials to browser storage.
export function unreadAfter(ids, last) {
  if (!ids.length || !last) return [];
  const i = ids.indexOf(last);
  return i < 0 ? [] : ids.slice(i + 1);
}

export function readingBar(feed, bar, { t, time, follow, scrollerOf }) {
  const places = new Map();
  let current = null;
  const latest = bar.querySelector('[data-latest]');
  const next = bar.querySelector('[data-unread]');
  const back = bar.querySelector('[data-return]');
  const key = e => e.dataset.msgId;
  const available = () => !document.hidden && feed.getClientRects().length && scrollerOf(feed).clientHeight;

  function remember() {
    if (!current || !available() || !current.elements) return;
    const box = scrollerOf(feed);
    current.anchor = follow.following(feed) ? null : follow.bookmark(feed);
    if (!current.jumping && follow.following(feed)) {
      current.last = current.ids.at(-1);
      current.unread = [];
      next.hidden = true;
    } else if (!current.jumping && current.unread.length) {
      const top = box.getBoundingClientRect().top;
      // Only advance through messages actually scrolled past.
      while (current.unread.length) {
        const first = current.elements.get(current.unread[0]);
        if (!first || first.getBoundingClientRect().bottom > top) break;
        current.last = current.unread.shift();
      }
      paint();
    }
  }

  function paint() {
    const count = current.unread.length;
    next.hidden = !count || !!current.back;
    if (count) next.textContent = t('First unread ({count})', { count });
    back.hidden = !current.back;
  }

  function jump(to) {
    if (!current || !to) return;
    const start = follow.bookmark(feed);
    if (start && !current.back) current.back = start;
    paint();
    current.jumping = true;
    follow.seek(feed, { id: to, offset: 0 });
    current.jumping = false;
    paint();
  }
  latest.addEventListener('click', () => jump(current?.reply));
  next.addEventListener('click', () => jump(current?.unread[0]));
  back.addEventListener('click', () => {
    if (!current?.back) return;
    const saved = current.back;
    current.back = null;
    paint();
    follow.seek(feed, saved);
  });
  feed.ownerDocument.addEventListener('scroll', e => {
    if (current && (e.target === feed || e.target.contains?.(feed)) && e.target === scrollerOf(feed)) remember();
  }, { capture: true, passive: true });

  return {
    leave() {
      if (current) remember();
      if (current) delete current.elements;
      current = null;
      bar.hidden = true;
    },
    update(scope, topic, phase) {
      const switched = current?.scope !== scope;
      const prior = places.get(scope);
      if (switched) {
        if (current) delete current.elements;
        current = prior ?? { scope, last: null, back: null };
        places.set(scope, current);
      }
      const messages = [...feed.querySelectorAll(':scope > .msg[data-msg-id]:not([hidden])')];
      const replies = messages.filter(e => !e.classList.contains('you') && e.dataset.msgFrom !== 'owner');
      const response = replies.findLast(e => e.classList.contains('manager') || e.classList.contains('agent'));
      const ids = replies.map(key);
      const elements = new Map(replies.map(e => [key(e), e]));
      if (!current.last || !elements.has(current.last)) current.last = ids.at(-1);
      Object.assign(current, { elements, ids, unread: unreadAfter(ids, current.last), reply: response && key(response) });
      bar.hidden = !messages.length;
      if (bar.hidden) return;
      if (switched && available()) {
        if (current.anchor) follow.seek(feed, current.anchor);
        else if (current.unread.length) follow.seek(feed, { id: current.unread[0], offset: 0 });
        else follow.toEnd(feed);
      }
      const name = bar.querySelector('[data-topic]');
      name.textContent = topic;
      name.title = topic;
      bar.querySelector('[data-turn]').textContent = phase;
      latest.hidden = !response;
      if (response) {
        const excerpt = response.querySelector('.msg-body,.msg-text')?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 140) ?? '';
        const label = [t('Last reply'), time(response.dataset.msgAt)].filter(Boolean).join(' · ');
        latest.querySelector('b').textContent = label;
        latest.querySelector('span').textContent = excerpt;
        latest.title = [label, excerpt].filter(Boolean).join(' · ');
      }
      if (available() && follow.following(feed) && !switched) {
        current.last = ids.at(-1);
        current.unread = [];
      }
      paint();
    },
  };
}
