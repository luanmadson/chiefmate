// Tests of the message boxes in the app (ui/channel.js): the flower in the title bar (hidden with no box, the count and
// the way to the box with something new) and a box's conversation (by day, who wrote, the project, the pull request,
// what is new and what did not go, the projects filter), its texts escaped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { channelHtml, flowerOf, flowerSvg } from '../ui/channel.js';

const t = (text, v = {}) => text.replace(/\{(\w+):([^|}]*)\|([^}]*)\}/g, (_, k, one, many) => (v[k] === 1 ? one : many)).replace(/\{(\w+)\}/g, (_, k) => v[k]);
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ui = { t, esc, projectName: id => ({ site: 'Site', shop: 'Shop' })[id] ?? id, time: iso => iso.slice(11, 16), day: iso => iso.slice(0, 10), manager: 'Vicente' };

test('the flower: hidden with no box; the name, and the count while something is new, which it leads to', () => {
  assert.equal(flowerOf([], ui).hidden, true);
  assert.equal(flowerOf(undefined, ui).hidden, true);
  const quiet = flowerOf([{ id: 'mira', name: 'Mira', unread: 0 }], ui);
  assert.equal(quiet.hidden, false);
  assert.match(quiet.html, /flower-name">Mira</);
  assert.doesNotMatch(quiet.html, /flower-count/);
  assert.equal(quiet.title, 'Channel with Mira: nothing new');
  assert.equal(quiet.href, '#channel/mira');
  const fresh = flowerOf([{ id: 'mira', name: 'Mira', unread: 0 }, { id: 'teo', name: 'Teo', unread: 2, failing: true }], ui);
  assert.match(fresh.html, /flower-name">Messages<.*flower-count">2 new</);
  assert.equal(fresh.href, '#channel/teo', 'to the box with something new');
  assert.equal(fresh.unread, 2);
  assert.equal(fresh.title, 'Messages from outside: 2 messages not seen yet: a box is not being read');
  assert.equal((flowerSvg().match(/<ellipse /g) ?? []).length, 6, 'six petals around a heart');
});

const box = {
  id: 'mira', name: 'Mira', projects: ['site', 'shop'], failing: null, messages: [
    { id: 'o1', dir: 'out', at: '2026-12-11T21:04:00Z', by: 'manager', project: 'site', pr: 478, prUrl: 'https://github.com/acme/site/pull/478', text: 'Opened #478.\nTwo commits.', ok: true },
    { id: 'i1', dir: 'in', at: '2026-12-11T21:05:00Z', from: 'Mira (engineering)', project: 'site', pr: 478, prUrl: 'https://github.com/acme/site/pull/478', text: 'Got it <b>thanks</b>.', fresh: true },
    { id: 'o2', dir: 'out', at: '2026-12-12T09:00:00Z', by: 'owner', project: 'shop', pr: 9, prUrl: null, text: 'About #9.', ok: false },
  ],
};

test('the conversation: by day, who wrote and to whom, the project, the pull request, what is new and what did not go', () => {
  const html = channelHtml(box, ui);
  assert.deepEqual([...html.matchAll(/channel-day">([^<]+)</g)].map(m => m[1]), ['2026-12-11', '2026-12-12']);
  assert.match(html, /channel-msg out"><div class="channel-head"><strong class="channel-who">Vicente<\/strong><span class="channel-to">to Mira<\/span><time datetime="2026-12-11T21:04:00Z">21:04<\/time><span class="channel-project">Site<\/span><a href="https:\/\/github.com\/acme\/site\/pull\/478"[^>]*>PR #478<\/a>/);
  assert.match(html, /channel-msg in fresh">.*Mira \(engineering\).*channel-new">New</);
  assert.match(html, /channel-msg out failed">.*You<\/strong>.*<span>PR #9<\/span><span class="channel-failed">Not sent</);
  assert.ok(html.includes('Got it &lt;b&gt;thanks&lt;/b&gt;.'), 'the text escaped');
  assert.ok(html.includes('Opened #478.\nTwo commits.'), 'its lines kept (the style shows them)');
  // Two projects: the filter, and one project's messages only.
  assert.match(html, /data-channel-project="" aria-pressed="true">All<.*data-channel-project="site"[^>]*>Site<.*data-channel-project="shop"[^>]*>Shop</);
  const shop = channelHtml(box, { ...ui, project: 'shop' });
  assert.equal((shop.match(/<article /g) ?? []).length, 1);
  assert.match(shop, /class="button small secondary on" data-channel-project="shop" aria-pressed="true"/);
});

test('an empty conversation, one project only, a box not read, and no box', () => {
  const empty = channelHtml({ ...box, messages: [] }, ui);
  assert.match(empty, /Nothing in this conversation yet\. What Mira writes comes here by itself/);
  assert.doesNotMatch(channelHtml({ ...box, messages: box.messages.slice(0, 2) }, ui), /data-channel-project/, 'one project: no filter');
  assert.match(channelHtml({ ...box, failing: { since: '2026-12-12T08:00:00Z', count: 3 } }, ui), /The box has not been read since 2026-12-12 08:00/);
  assert.match(channelHtml(null, ui), /No message box in the settings/);
  const uncertain = channelHtml({ ...box, messages: [{ ...box.messages[2], uncertain: true }] }, ui);
  assert.match(uncertain, /Delivery unconfirmed/);
  assert.doesNotMatch(uncertain, /Not sent/);
});
