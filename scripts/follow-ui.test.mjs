// Tests of the conversations' scrolling (ui/follow.js): a feed follows its end only while the reader is there; scrolled
// up, the place stays still when a message arrives, grows as it streams in, the list is drawn anew, an image or a card
// above it loads, or the box gets shorter; "New messages" goes back to the end. The marks are checked alone; the rest
// runs in headless Edge or Chrome (skipped without one), over a page of made-up messages. About 10 seconds.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { BROWSERS, launch, newPage, sleep } from './phone-keyboard/cdp.mjs';
import { findMark, markOf } from '../ui/follow.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const browser = BROWSERS.some(existsSync);

// A stand-in element: its id, its text.
const el = (text, id) => ({ dataset: id ? { msgId: id } : {}, textContent: text });

test('an item is found again by its id, else by its text nearest its place, else by its place', () => {
  const items = [el('a', 'm1'), el('same'), el('b'), el('same'), el('c', 'm5')];
  assert.equal(findMark(items, markOf(el('changed text', 'm5'), 0)), items[4], 'the id wins over the text');
  assert.equal(findMark(items, markOf(el('  same \n'), 3)), items[3], 'the same text, the one nearest its place');
  assert.equal(findMark(items, markOf(el('same'), 0)), items[1]);
  assert.equal(findMark(items, markOf(el('gone'), 2)), items[2], 'no such text: the item at its place');
  assert.equal(findMark(items, markOf(el('gone', 'm9'), 9)), null, 'nothing there');
  assert.equal(findMark(items, null), null);
});

// The page: a feed 300 px high of 50 px messages, the module and a few helpers.
const PAGE = `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; font: 14px sans-serif; }
  .feed, .band { height: 300px; overflow-y: auto; overflow-anchor: none; }
  .feed > div, .band > div { height: 50px; box-sizing: border-box; border-bottom: 1px solid #ccc; }
  .feed > div.auto { height: auto; min-height: 50px; }
  [hidden] { display: none !important; }
</style><body><script type="module">
  import * as F from '/follow.js';
  window.F = F;
  window.frames2 = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.items = (from, n, ids = true) => Array.from({ length: n }, (_, i) => '<div' + (ids ? ' data-msg-id="m' + (from + i) + '"' : '') + '>message ' + (from + i) + '</div>').join('');
  window.make = async (n, options = {}, ids = true) => {
    const feed = document.createElement('div');
    feed.className = 'feed';
    document.body.replaceChildren(feed);
    feed.innerHTML = items(0, n, ids);
    window.feed = feed;
    window.keeper = F.follower({ typing: () => !!window.keyboard });
    window.keyboard = false;
    keeper.watch(feed, options);
    await frames2();
  };
  window.msg = n => [...feed.children].find(x => x.textContent === 'message ' + n);
  window.at = n => Math.round(msg(n).getBoundingClientRect().top - feed.getBoundingClientRect().top);
  window.user = async y => { feed.scrollTop = y; await frames2(); }; // as the reader's: its scroll event arrives
  window.now = () => ({ top: Math.round(feed.scrollTop), end: Math.round(F.distance(feed)), button: feed.nextElementSibling?.hidden === false ? feed.nextElementSibling.textContent : null });
  window.ready = true;
</script>`;

let server;
let chrome;
let page;
const run = async body => page.eval(`(async () => { ${body} })()`);

before(async () => {
  if (!browser) return;
  server = createServer((req, res) => {
    if (req.url === '/follow.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      return res.end(readFileSync(path.join(HERE, '..', 'ui', 'follow.js')));
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(PAGE);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  chrome = await launch({ profile: path.join(os.tmpdir(), `chiefmate-follow-${process.pid}`) });
  page = await newPage(chrome.cdp);
  await page.send('Page.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 600, deviceScaleFactor: 1, mobile: false });
  await page.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
  for (let i = 0; i < 100 && !(await page.eval('window.ready === true').catch(() => false)); i++) await sleep(100);
});

after(async () => {
  await chrome?.close();
  server?.close();
});

const skip = browser ? false : 'no Edge or Chrome here';

test('a feed opens at its end and follows it while the reader is there, also within the slack', { skip }, async () => {
  const r = await run(`
    await make(30);
    const opened = now();
    feed.insertAdjacentHTML('beforeend', items(30, 1));
    await frames2();
    const appended = now();
    feed.innerHTML = items(0, 33);
    await frames2();
    const redrawn = now();
    await user(feed.scrollHeight - feed.clientHeight - 40);
    feed.insertAdjacentHTML('beforeend', items(33, 2));
    await frames2();
    return { opened, appended, redrawn, slack: now() };`);
  for (const [when, s] of Object.entries(r)) assert.deepEqual([s.end, s.button], [0, null], when);
});

test('scrolled up, a new message leaves the place still and offers New messages, which goes to the end', { skip }, async () => {
  const r = await run(`
    await make(30);
    await user(400);
    const before = [now().top, at(8)];
    feed.insertAdjacentHTML('beforeend', items(30, 3));
    await frames2();
    const after = [now().top, at(8)];
    const button = now().button;
    feed.nextElementSibling.click();
    await frames2();
    const clicked = now();
    feed.insertAdjacentHTML('beforeend', items(33, 1));
    await frames2();
    return { before, after, button, clicked, follows: now() };`);
  assert.deepEqual(r.after, r.before, 'the same message in the same place');
  assert.equal(r.button, 'New messages');
  assert.deepEqual([r.clicked.end, r.clicked.button], [0, null]);
  assert.equal(r.follows.end, 0, 'following the end again');
});

test('scrolled up with nothing new, "To the end" shows a screen away', { skip }, async () => {
  const r = await run(`
    await make(30);
    await user(1000);
    const near = now().button;
    await user(200);
    return { near, far: now().button };`);
  assert.equal(r.near, null, 'less than a screen away');
  assert.equal(r.far, 'To the end');
});

test('drawn anew, the message read stays in its place: by its id, by its text, or with older ones added above', { skip }, async () => {
  const r = await run(`
    const out = {};
    await make(30);
    await user(420);
    out.ids = [at(8)];
    feed.innerHTML = items(0, 31);
    await frames2();
    out.ids.push(at(8));
    await make(30, {}, false);
    await user(420);
    out.texts = [at(8)];
    feed.innerHTML = items(0, 31, false);
    await frames2();
    out.texts.push(at(8));
    await make(30);
    await user(420);
    out.older = [at(8)];
    feed.innerHTML = items(-5, 36);
    await frames2();
    out.older.push(at(8));
    return out;`);
  for (const [how, [was, is]] of Object.entries(r)) assert.equal(is, was, how);
});

test('an image or a card loading above, or a message growing below, moves nothing', { skip }, async () => {
  const r = await run(`
    const out = {};
    await make(30);
    await user(400);
    out.card = [at(8)];
    feed.children[2].style.height = '250px';
    await frames2();
    out.card.push(at(8));
    out.image = [at(8)];
    const img = new Image();
    const loaded = new Promise(r => (img.onload = r));
    img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="200"/>');
    feed.children[3].classList.add('auto');
    feed.children[3].append(img);
    await loaded;
    await frames2();
    out.image.push(at(8));
    out.stream = [at(8)];
    const last = feed.lastElementChild;
    last.classList.add('auto');
    last.style.height = '400px';
    await frames2();
    out.stream.push(at(8));
    return out;`);
  for (const [what, [was, is]] of Object.entries(r)) assert.equal(is, was, what);
});

test('at the end, a message growing as it streams in and an image loading keep the end in view', { skip }, async () => {
  const r = await run(`
    await make(30);
    const last = feed.lastElementChild;
    last.style.height = '400px';
    await frames2();
    const grown = now().end;
    const img = new Image();
    const loaded = new Promise(r => (img.onload = r));
    img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="300"/>');
    last.classList.add('auto');
    last.append(img);
    await loaded;
    await frames2();
    return { grown, image: now().end };`);
  assert.deepEqual(r, { grown: 0, image: 0 });
});

test('the keyboard opening keeps the last line seen above it; hidden and shown, the place comes back', { skip }, async () => {
  const r = await run(`
    await make(30);
    await user(400);
    const bottom = () => Math.round(msg(13).getBoundingClientRect().bottom - feed.getBoundingClientRect().bottom);
    const before = bottom();
    keyboard = true;
    feed.style.height = '200px';
    await frames2();
    const shorter = bottom();
    keyboard = false;
    const top = now().top;
    feed.style.display = 'none';
    await frames2();
    feed.style.display = '';
    await frames2();
    return { before, shorter, top, shown: now().top };`);
  assert.equal(r.shorter, r.before);
  assert.equal(r.shown, r.top);
});

test('a block below or above the box changing its height leaves the line read where it is on the screen', { skip }, async () => {
  const r = await run(`
    await make(30);
    const above = document.createElement('div');
    document.body.prepend(above);
    await user(400);
    const y = () => Math.round(msg(8).getBoundingClientRect().top);
    const was = y();
    feed.style.height = '240px'; // a queue or a button below
    await frames2();
    const below = y();
    above.style.height = '60px'; // a band above
    feed.style.height = '180px';
    await frames2();
    return { was, below, above: y() };`);
  assert.deepEqual([r.below, r.above], [r.was, r.was]);
});

test('a list newest first keeps its top in view there, and the place elsewhere, as lines come on top', { skip }, async () => {
  const r = await run(`
    await make(30, { edge: 'start', button: false });
    feed.scrollTop = 0;
    await frames2();
    feed.insertAdjacentHTML('afterbegin', items(100, 1));
    await frames2();
    const top = now().top;
    await user(400);
    const was = at(8);
    feed.insertAdjacentHTML('afterbegin', items(101, 2));
    await frames2();
    return { top, was, is: at(8), button: feed.nextElementSibling };`);
  assert.equal(r.top, 0);
  assert.equal(r.is, r.was);
  assert.equal(r.button, null, 'no button asked');
});

test('sending goes to the end and follows it again', { skip }, async () => {
  const r = await run(`
    await make(30);
    await user(300);
    keeper.toEnd(feed);
    feed.insertAdjacentHTML('beforeend', items(30, 1));
    await frames2();
    return now();`);
  assert.deepEqual([r.end, r.button], [0, null]);
});

test('a block whose scrolling box is drawn anew keeps the place in it', { skip }, async () => {
  const r = await run(`
    const root = document.createElement('div');
    const html = '<div class="band">' + items(0, 20) + '</div>';
    root.innerHTML = html;
    document.body.replaceChildren(root);
    root.querySelector('.band').scrollTop = 330;
    const drawn = F.keepScroll(root, ['.band', '.missing'], () => { root.innerHTML = html; return 'drawn'; });
    return { drawn, top: root.querySelector('.band').scrollTop };`);
  assert.deepEqual(r, { drawn: 'drawn', top: 330 });
});
