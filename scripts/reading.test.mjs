import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BROWSERS, launch, newPage } from './phone-keyboard/cdp.mjs';
import { unreadAfter } from '../ui/reading.js';

test('read through a known reply, excluding the initial baseline and expired marks', () => {
  assert.deepEqual(unreadAfter(['a', 'b', 'c'], 'a'), ['b', 'c']);
  assert.deepEqual(unreadAfter(['a', 'b', 'c'], 'c'), []);
  assert.deepEqual(unreadAfter(['c'], 'a'), []);
  assert.deepEqual(unreadAfter(['a'], null), []);
  assert.deepEqual(unreadAfter([], 'a'), []);
});

test('manager messages and Send share the room left under notices at large text sizes', {
  skip: !BROWSERS.some(existsSync) && 'no Edge or Chrome here',
}, async () => {
  const html = readFileSync(new URL('../ui/index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../ui/style.css', import.meta.url), 'utf8');
  const chrome = await launch({ profile: path.join(os.tmpdir(), `chiefmate-reading-${process.pid}`) });
  try {
    const page = await newPage(chrome.cdp);
    await page.send('Emulation.setDeviceMetricsOverride', { width: 901, height: 760, deviceScaleFactor: 1, mobile: false });
    // Real conversation markup, with the space left by the sidebar, away notice and status line.
    await page.eval(`(() => {
      const doc = new DOMParser().parseFromString(${JSON.stringify(html)}, 'text/html');
      const view = doc.querySelector('#view-manager');
      document.head.appendChild(document.createElement('style')).textContent = ${JSON.stringify(css)};
      document.body.innerHTML = '<main class="content" style="width:597px;height:559px"></main>';
      document.querySelector('main').append(view);
      view.classList.add('active');
      const $ = selector => view.querySelector(selector);
      $('#chat-context').textContent = 'Context: Chiefmate 50% · renews above 75%';
      $('#chat-reading').hidden = $('[data-latest]').hidden = false;
      $('[data-topic]').textContent = 'Conversation';
      $('[data-turn]').textContent = 'Your turn';
      $('[data-latest] b').textContent = 'Last reply · 12:30';
      $('[data-latest] span').textContent = 'A long reply '.repeat(15);
      $('#chat').innerHTML = '<div class="msg manager">A sample message</div>'.repeat(50);
      $('#suggestions').innerHTML = '<button class="suggestion">Overview</button>'.repeat(3);
      $('#chat-filters').hidden = false;
      $('#chat-filters').innerHTML = '<button class="button" data-chat-filter>Project</button>'.repeat(8)
        + '<select data-filter-chat><option>All</option></select>';
    })()`);
    for (const zoom of [1, 1.2, 1.4]) {
      const result = await page.eval(`(() => {
        document.documentElement.style.setProperty('--z', ${zoom});
        const $ = selector => document.querySelector(selector);
        const view = $('#view-manager');
        const inside = selector => {
          const rect = $(selector).getBoundingClientRect();
          return rect.height > 0 && rect.top >= view.getBoundingClientRect().top && rect.bottom <= view.getBoundingClientRect().bottom;
        };
        return { height: $('#chat').clientHeight, scrolls: $('#chat').scrollHeight > $('#chat').clientHeight,
          visible: ['#chat', '#chat-reading', '#focus-mode', '#message', '#send'].every(inside),
          filter: inside('[data-filter-chat]') || inside('[data-chat-filter]'), wide: view.scrollWidth > view.clientWidth };
      })()`);
      assert.ok(result.height >= 120, `At ${zoom}: only ${result.height}px for messages`);
      assert.ok(result.scrolls && result.visible && result.filter && !result.wide, JSON.stringify(result));
    }
  } finally {
    await chrome.close();
  }
});
