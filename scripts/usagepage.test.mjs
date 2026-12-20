// Tests of the claude.ai usage page reading (src/usagepage.mjs) behind claude.ai's security check (Cloudflare's "Just a
// moment…"): told apart from a page that changed, tried again once a day, told once, and never acted on by a window
// reset (src/windowreset.mjs). On made-up pages only: no browser opens. They keep their own data folder.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const dir = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-usagepage-'));
process.env.CHIEFMATE_DATA = dir;
process.env.CHIEFMATE_TEST = '1';
delete process.env.CHIEFMATE_SMOKE;
after(() => removeTestFolder(dir));
const { readerStatus, readingDue, readUsagePage, securityCheck } = await import('../src/usagepage.mjs');
const { reasonText, useWindowReset } = await import('../src/windowreset.mjs');

const config = { usage_reader: { enabled: true } };
const CHECK = ['claude.ai', 'Executando verificação de segurança', 'Este site utiliza um serviço de segurança para proteção contra bots maliciosos.', 'Ray ID: a6cf9f396fdefbae', 'Desempenho e segurança da Cloudflare', 'Privacidade'].join('\n');
const USAGE = ['Limites de uso do plano', 'Sessão atual', '4% usado', 'Limites semanais', 'Todos os modelos', '35% usado'].join('\n');
const page = (text, challenge = false) => async () => ({ url: 'https://claude.ai/settings/usage', text, challenge });

test("claude.ai's security check is told by its marks or its words, never a usage page", () => {
  assert.equal(securityCheck({ text: 'claude.ai', challenge: true }), true);
  assert.equal(securityCheck({ text: CHECK, challenge: false }), true, 'its words alone');
  assert.equal(securityCheck({ text: 'Just a moment...\nRay ID: 8f2c\nPerformance & security by Cloudflare' }), true);
  assert.equal(securityCheck({ text: USAGE }), false);
  assert.equal(securityCheck({ text: 'Your usage page is loading' }), false, 'a page still loading is no security check');
  assert.equal(securityCheck(null), false);
});

test('a reading stopped by the security check fails as "blocked", keeps when it started, and the page read again works', async () => {
  const first = await readUsagePage(config, { open: page(CHECK, true) });
  assert.equal(first.ok, false);
  assert.equal(first.cause, 'blocked', 'the security check was taken for a page that changed');
  assert.match(first.error, /security check/);
  const again = await readUsagePage(config, { open: page('claude.ai\nRay ID: 1\nCloudflare') });
  assert.equal(again.cause, 'blocked');
  assert.equal(again.failing_since, first.failing_since, 'the same failure did not keep the time it started');
  // a page with no limit to read and no security check is still one that changed
  assert.equal((await readUsagePage(config, { open: page('Configurações\nUso') })).cause, 'no_data');
  const read = await readUsagePage(config, { open: page(USAGE) });
  assert.equal(read.ok, true);
  assert.equal(read.five_hour, 0.04);
  assert.equal(read.seven_day, 0.35);
  assert.equal(readerStatus().cause, null);
});

test('behind the security check the reading is tried again once a day, any other failure every few hours', () => {
  const at = Date.parse('2026-12-20T12:00:00.000Z');
  const hoursAgo = h => new Date(at - h * 3600_000).toISOString();
  const blocked = h => ({ ok: false, cause: 'blocked', attempted: hoursAgo(h) });
  assert.equal(readingDue({ status: blocked(5), everyHours: 4, at }), false);
  assert.equal(readingDue({ status: blocked(23), everyHours: 4, at }), false);
  assert.equal(readingDue({ status: blocked(24), everyHours: 4, at }), true);
  assert.equal(readingDue({ status: blocked(25), everyHours: 4, away: true, at }), true, 'a failure the owner cannot fix waited for their return');
  assert.equal(readingDue({ status: { ok: false, cause: 'no_data', attempted: hoursAgo(5) }, everyHours: 4, at }), true);
  assert.equal(readingDue({ status: { ok: true, attempted: hoursAgo(5) }, everyHours: 4, at }), true);
  // a sign-in window closed since: read a minute after it, as always
  const login = { closed: hoursAgo(1 / 30) };
  assert.equal(readingDue({ status: blocked(2), login, everyHours: 4, at }), true);
});

test('a window reset behind the security check says so, with nothing clicked', async () => {
  const told = [];
  const entry = await useWindowReset('main', {
    config: { ...config, accounts: [{ id: 'main', name: 'Team', legacy: true }] },
    read: async () => ({ ok: false, cause: 'blocked', error: 'security check' }),
    signed: () => true, usage: {}, before: null, release: () => [], report: (...a) => told.push(a), tell: () => {},
    file: path.join(dir, 'window-reset.json'),
  });
  assert.equal(entry.used, false);
  assert.equal(entry.reason, 'blocked');
  assert.equal(entry.reasonText, reasonText('blocked'));
  assert.match(entry.reasonText, /security check.*nothing was clicked/);
});
