// Conversations and live feeds keep the reader's place. A feed follows its end only while the reader is there (within
// SLACK pixels); scrolled up, the line being read stays where it is on the screen when messages arrive, grow as they
// stream in or are drawn again, and when an image or a card above it loads. Its button goes to the end: "New messages"
// once something arrived meanwhile, "To the end" a screen away. The browser's own scroll anchoring is off on these
// boxes (ui/style.css, overflow-anchor), so every browser, Safari included, behaves the same. Wired in ui/app.js
// (follow.watch); scripts/follow-ui.test.mjs checks it in a real browser.

/** How near the end still counts as being at it, in pixels. */
export const SLACK = 80;

const idOf = el => el.dataset?.msgId ?? el.dataset?.key ?? null;
const textOf = el => (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
const shown = el => el.getClientRects().length > 0;

/** An item's marks, to find it again once its list is drawn anew: its id, the start of its text, its place. */
export const markOf = (el, index) => ({ id: idOf(el), text: textOf(el), index });

/** The item a mark points to: the one with its id, else the one with its text nearest its place, else the one there. */
export function findMark(items, mark) {
  if (!mark) return null;
  if (mark.id) {
    const same = items.find(el => idOf(el) === mark.id);
    if (same) return same;
  }
  let best = null;
  let gap = Infinity;
  if (mark.text) {
    items.forEach((el, i) => {
      if (Math.abs(i - mark.index) < gap && textOf(el) === mark.text) [best, gap] = [el, Math.abs(i - mark.index)];
    });
  }
  return best ?? items[mark.index] ?? null;
}

/** How far the view of a box is from its end (or, for a list newest first, from its start). */
export const distance = (box, edge = 'end') => (edge === 'start' ? box.scrollTop : box.scrollHeight - box.scrollTop - box.clientHeight);

/**
 * The first item at the top of a box's view and how far below that top it starts (negative: cut by it). The items run
 * down the box in order, so it is found by halves, quick in a feed of hundreds of lines.
 */
export function anchorIn(box, items) {
  const top = box.getBoundingClientRect().top;
  let [lo, hi] = [0, items.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].getBoundingClientRect().bottom > top + 1) hi = mid;
    else lo = mid + 1;
  }
  for (let i = lo; i < items.length; i++) {
    if (!shown(items[i])) continue;
    return { el: items[i], mark: markOf(items[i], i), offset: items[i].getBoundingClientRect().top - top };
  }
  return null;
}

/**
 * Puts the anchor's item back where it was in the box's view (the same one, or the one drawn in its place); shift moves
 * that place down, for a box whose top moved up by as much.
 */
export function restore(box, items, anchor, shift = 0) {
  if (!anchor) return 0;
  const el = anchor.el?.isConnected && items.includes(anchor.el) ? anchor.el : findMark(items, anchor.mark);
  if (!el || !shown(el)) return 0;
  const delta = el.getBoundingClientRect().top - box.getBoundingClientRect().top - anchor.offset - shift;
  if (Math.abs(delta) >= 1) box.scrollTop += delta;
  return delta;
}

/**
 * Draws a block anew keeping the place in the boxes it scrolls (each selector's first box inside root), for a block
 * whose scrolling boxes are themselves drawn again (the band at the top, the call bar).
 */
export function keepScroll(root, selectors, redraw) {
  const was = selectors.map(s => {
    const box = root.querySelector(s);
    return box?.scrollTop ? { top: box.scrollTop, anchor: anchorIn(box, [...box.children]) } : null;
  });
  const result = redraw();
  selectors.forEach((s, i) => {
    const box = was[i] && root.querySelector(s);
    if (!box) return;
    box.scrollTop = was[i].top;
    restore(box, [...box.children], was[i].anchor);
  });
  return result;
}

/**
 * The feeds' keeper. watch(feed, options) keeps a feed's place from then on: options.edge "start" for a list newest
 * first, options.end(box, feed) to bring its end into view another way, options.news "activity" for a feed of actions
 * (its button says "New activity" when something arrived, not "New messages"), options.button false for none,
 * options.transient for a feed drawn away with its block.
 * toEnd(feed) goes to the end and follows it again (opening a conversation, sending to it); keep(feed) puts the place
 * back after the feed was moved in the page. scrollerOf(feed) is what scrolls a feed: itself, or the panel around one
 * with no box of its own; t translates the button's words; typing() tells when the phone's keyboard is open.
 */
export function follower({ scrollerOf = feed => feed, t = text => text, typing = () => false, doc = globalThis.document } = {}) {
  const feeds = new Map();
  const lastOf = st => (st.edge === 'start' ? st.feed.firstElementChild : st.feed.lastElementChild);
  const summary = st => {
    const last = lastOf(st);
    return `${st.feed.childElementCount}|${last ? idOf(last) ?? textOf(last) : ''}`;
  };

  const sizes = new ResizeObserver(entries => {
    const touched = new Set();
    for (const { target } of entries) {
      if (feeds.has(target)) touched.add(target);
      else if (feeds.has(target.parentElement)) touched.add(target.parentElement);
      for (const [feed, st] of feeds) if (st.box === target) touched.add(feed);
    }
    for (const feed of touched) settle(feed);
  });

  const lists = new MutationObserver(records => {
    const touched = new Set();
    for (const r of records) {
      if (!feeds.has(r.target)) continue;
      touched.add(r.target);
      for (const n of r.removedNodes) if (n.nodeType === 1) sizes.unobserve(n);
      for (const n of r.addedNodes) if (n.nodeType === 1 && n.parentElement === r.target) sizes.observe(n);
    }
    for (const feed of touched) {
      const st = feeds.get(feed);
      const now = summary(st);
      const news = now !== st.seen;
      st.seen = now;
      settle(feed, news);
    }
  });

  function goEnd(st, box) {
    if (st.end) st.end(box, st.feed);
    else box.scrollTop = st.edge === 'start' ? 0 : box.scrollHeight;
    st.unseen = false;
  }

  function paint(st, box) {
    const button = st.button;
    if (!button) return;
    const far = box.clientHeight && distance(box, st.edge) >= Math.max(160, box.clientHeight);
    button.hidden = st.pinned || !box.clientHeight || !shown(st.feed) || !(st.unseen || far);
    // its words, kept in data-t too, so a change of language says them anew
    const [key, words] = !st.unseen || st.feed.previousElementSibling?.matches('.reading-bar:not([hidden])') ? ['To the end', t('To the end')]
      : st.news === 'activity' ? ['New activity', t('New activity')] : ['New messages', t('New messages')];
    if (button.dataset.t !== key) {
      button.dataset.t = key;
      button.textContent = words;
    }
  }

  function forget(feed) {
    const st = feeds.get(feed);
    if (!st) return;
    feeds.delete(feed);
    sizes.unobserve(feed);
    for (const el of feed.children) sizes.unobserve(el);
    st.button?.remove();
  }

  /** After a change (an item drawn, grown or loaded, the box's height): the end if followed, else the same place. */
  function settle(feed, news = false) {
    const st = feeds.get(feed);
    if (!st) return;
    if (!feed.isConnected) return st.transient ? forget(feed) : undefined;
    const box = scrollerOf(feed);
    if (box !== st.box) {
      if (box !== feed) sizes.observe(box);
      Object.assign(st, { box, height: 0, fresh: true });
    }
    if (news && !st.pinned) st.unseen = true;
    if (!box.clientHeight || !shown(feed)) {
      st.fresh = true; // hidden with its screen: the place waits for it
      return paint(st, box);
    }
    const items = [...feed.children];
    const top = box.getBoundingClientRect().top;
    const resized = !st.fresh && st.height && box.clientHeight !== st.height;
    const keyboard = typing();
    if (st.pinned) goEnd(st, box);
    else if (resized && st.edge === 'end' && (keyboard || st.keyboard)) {
      // The keyboard opening or closing, the field growing as one types: the last line seen stays above the field.
      restore(box, items, st.anchor);
      box.scrollTop += st.height - box.clientHeight;
    } else restore(box, items, st.anchor, resized ? st.top - top : 0); // a block above or below changed: the line read stays put
    Object.assign(st, { height: box.clientHeight, top, keyboard, fresh: false, anchor: anchorIn(box, items) });
    paint(st, box);
  }

  // The reader's own scrolling: at the end (or near it) the feed follows again; anywhere else, that place is kept.
  doc.addEventListener('scroll', event => {
    for (const [feed, st] of feeds) {
      const target = event.target;
      if (!feed.isConnected || (target !== feed && !target.contains?.(feed)) || !shown(feed)) continue;
      const box = scrollerOf(feed);
      if (box !== target) {
        if (st.box === box) st.top = box.getBoundingClientRect().top; // the page around it scrolled
        continue;
      }
      if (!box.clientHeight) continue;
      st.box = box;
      st.pinned = distance(box, st.edge) <= SLACK;
      if (st.pinned) st.unseen = false;
      st.anchor = anchorIn(box, [...feed.children]);
      paint(st, box);
    }
  }, { capture: true, passive: true });

  function toEnd(feed) {
    const st = feeds.get(feed);
    if (!st) return;
    Object.assign(st, { pinned: true, unseen: false, anchor: null });
    settle(feed);
  }

  return {
    watch(feed, { edge = 'end', end = null, news = 'messages', button = true, transient = false } = {}) {
      if (!feed || feeds.has(feed)) return;
      for (const [other, st] of feeds) if (st.transient && !other.isConnected) forget(other);
      const st = { feed, edge, end, news, transient, pinned: true, unseen: false, anchor: null, height: 0, top: 0, keyboard: false, fresh: true, box: null, button: null, seen: '' };
      st.seen = summary(st);
      if (button) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'button secondary small to-end';
        b.hidden = true;
        b.addEventListener('click', () => toEnd(feed));
        feed.after(b);
        st.button = b;
      }
      feeds.set(feed, st);
      lists.observe(feed, { childList: true });
      sizes.observe(feed);
      for (const el of feed.children) sizes.observe(el);
      paint(st, feed);
    },
    toEnd,
    bookmark(feed) {
      const box = scrollerOf(feed);
      const mark = anchorIn(box, [...feed.children]);
      if (!mark) return null;
      return { id: mark.mark.id, index: mark.mark.index, offset: mark.offset };
    },
    seek(feed, saved) {
      const st = feeds.get(feed);
      if (!st || !shown(feed)) return;
      const items = [...feed.children];
      const el = saved.id ? items.find(e => idOf(e) === saved.id) : items[saved.index];
      if (!el || !shown(el)) return toEnd(feed);
      const box = scrollerOf(feed);
      restore(box, items, { el, mark: markOf(el, items.indexOf(el)), offset: saved.offset });
      Object.assign(st, { box, height: box.clientHeight, pinned: distance(box) <= SLACK,
        anchor: anchorIn(box, items), fresh: false, top: box.getBoundingClientRect().top });
      paint(st, box);
    },
    keep(feed) {
      const st = feeds.get(feed);
      if (st) st.fresh = true; // moved in the page: where its box was says nothing now
      settle(feed);
    },
    /** Whether a feed follows its end now. */
    following: feed => !!feeds.get(feed)?.pinned,
  };
}
