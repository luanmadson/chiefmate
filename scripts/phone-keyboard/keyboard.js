// Runs in the page before the app's scripts (window.__phone = { model, keyboard } is set just before it). It decides
// when the on-screen keyboard opens and closes, as a phone would, and logs what happens to the field being typed in.
//  - android: Chrome honors interactive-widget=resizes-content; this script tells the harness (binding __kbd), which cuts
//    the viewport's height, so innerHeight and visualViewport shrink together and resize fires.
//  - iphone: Safari keeps the layout's height; a stand-in for window.visualViewport gets shorter by the keyboard's height
//    and pans (offsetTop) to show the focused field, firing resize and scroll. Safari opens the keyboard only for a focus
//    given in a tap's handlers, never from a script later, and a field taken out of the page takes the keyboard with it.
(() => {
  const cfg = window.__phone;
  if (cfg.model === 'desktop') return; // a computer: no keyboard on the screen
  const iphone = cfg.model === 'iphone';
  const isText = el => !!el?.matches?.('textarea, input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=range], [type=file], [type=hidden])') && !el.disabled && !el.readOnly;
  const describe = el => (!el ? null : el.id ? `#${el.id}` : el.dataset?.reply ? `[data-reply=${el.dataset.reply}]` : el.name ? `${el.tagName.toLowerCase()}[name=${el.name}]` : el.tagName.toLowerCase());
  const log = (window.__phoneLog = []);
  const note = (what, extra = {}) => log.push({ t: Math.round(performance.now()), what, ...extra });
  const tell = what => {
    try {
      window.__kbd(what);
    } catch {
      // no harness listening
    }
  };

  // A tap in progress: Safari opens the keyboard only for a focus given while its events are handled.
  let gesture = false;
  for (const type of ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']) {
    addEventListener(type, () => {
      gesture = true;
      setTimeout(() => (gesture = false), 0);
    }, true);
  }

  // The iPhone's visual viewport: shorter while the keyboard is up, panned to keep the field above it.
  const view = { height: null, offsetTop: 0, scale: 1 };
  let there = iphone && !!cfg.there?.(); // the app opened with the keyboard already there, until it first closes
  const seen = () => (view.height ?? innerHeight - (there ? cfg.keyboard : 0)) / view.scale; // the height in view, zoomed or not
  if (iphone) {
    class VisualViewportStandIn extends EventTarget {
      get width() { return innerWidth / view.scale; }
      get height() { return seen(); }
      get offsetTop() { return view.offsetTop; }
      get offsetLeft() { return 0; }
      get pageTop() { return scrollY + view.offsetTop; }
      get pageLeft() { return scrollX; }
      get scale() { return view.scale; }
    }
    const stand = new VisualViewportStandIn();
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => stand });
    window.__panTo = top => { // what Safari's own scrolling would do: the harness may pan by hand
      view.offsetTop = Math.max(0, Math.min(top, innerHeight - seen()));
      stand.dispatchEvent(new Event('scroll'));
    };
    window.__zoom = scale => { // the owner's fingers
      view.scale = scale;
      view.offsetTop = Math.max(0, Math.min(view.offsetTop, innerHeight - seen()));
      stand.dispatchEvent(new Event('resize'));
    };
  }
  const shown = () => (innerHeight - cfg.keyboard) / view.scale;
  // Where Safari pans to show a field (its bottom, where the caret is while typing) above the keyboard.
  const panFor = el => {
    const r = el.getBoundingClientRect();
    let top = view.offsetTop;
    if (r.bottom + 8 > top + shown()) top = r.bottom + 8 - shown();
    if (r.top < top) top = r.top - 8;
    return Math.round(Math.max(0, Math.min(top, innerHeight - shown())));
  };

  let open = false;
  let field = null; // the field the keyboard is open for
  function show(el) {
    field = el;
    if (open) return;
    open = true;
    note('keyboard-open', { field: describe(el) });
    if (iphone) {
      view.height = innerHeight - cfg.keyboard;
      view.offsetTop = panFor(el);
      visualViewport.dispatchEvent(new Event('resize'));
      visualViewport.dispatchEvent(new Event('scroll'));
    }
    tell('open');
  }
  function hide(why) {
    if (!open) return;
    open = false;
    note('keyboard-close', { why, field: describe(field) });
    field = null;
    if (iphone) {
      view.height = null;
      there = false;
      view.offsetTop = 0;
      visualViewport.dispatchEvent(new Event('resize'));
      visualViewport.dispatchEvent(new Event('scroll'));
    }
    tell('close');
  }
  window.__keyboard = () => ({ open, field: describe(field), offsetTop: view.offsetTop, height: iphone ? view.height ?? innerHeight : innerHeight });

  document.addEventListener('focusin', event => {
    const el = event.target;
    if (!isText(el)) return;
    const replaced = !!field && field !== el && !field.isConnected;
    if (replaced) note('field-replaced', { from: describe(field), to: describe(el), value: el.value.slice(-40) });
    if (iphone && !gesture && (replaced || !open)) {
      if (replaced) hide('the field was taken out of the page');
      note('focus-without-keyboard', { field: describe(el) });
      return;
    }
    if (!iphone && !gesture && !open && !navigator.userActivation.hasBeenActive) return; // Android: not before the page's first touch
    show(el);
  }, true);
  // A tap on a field that already has the focus (given by a script) opens the keyboard.
  addEventListener('click', event => {
    if (!open && isText(event.target) && event.target === document.activeElement) show(event.target);
  }, true);
  document.addEventListener('focusout', () => setTimeout(() => {
    if (!isText(document.activeElement)) hide('blur');
  }, 30), true);
  // A field taken out of the page with nothing focused after it: the keyboard goes.
  new MutationObserver(() => {
    if (open && field && !field.isConnected && !isText(document.activeElement)) hide('the field was taken out of the page');
  }).observe(document, { childList: true, subtree: true });
  // While typing, Safari keeps the caret above the keyboard.
  document.addEventListener('input', () => {
    if (!iphone || !open || !isText(document.activeElement)) return;
    const top = panFor(document.activeElement);
    if (top !== view.offsetTop) {
      view.offsetTop = top;
      visualViewport.dispatchEvent(new Event('scroll'));
    }
  }, true);
})();
