// The owner's own browser: Windows' default for https addresses (its UserChoice in the registry). What Chiefmate opens
// for the owner to see goes there: the app's window (an app window in a Chromium browser, a new window in Firefox), a
// step's page (needs-you), a file Windows would give to Edge while the default is another browser, and the private
// window of a Claude sign-in. Only an http(s) address or a file of the user folder is ever handed on, as an argument
// (never through a command line), and Edge opens only when it is the default.
// Chiefmate's own browsers stay apart, on Edge or Chrome on purpose (INTERNAL_BROWSERS).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

/** The browsers Chiefmate drives itself, which never open for the owner to browse: where they are and why. */
export const INTERNAL_BROWSERS = [
  { what: "the claude.ai usage reading and window reset (src/usagepage.mjs, src/windowreset.mjs)", why: "DevTools protocol on the account's own reading profile, signed in once" },
  { what: "the reading profile's sign-in window (claude-login, the assisted sign-in's \"profile\" place)", why: 'signs in that same Chromium profile the reading uses' },
  { what: "the crew's Playwright browser (src/browsers.mjs)", why: "a project's own profile, driven by the steps through the DevTools protocol" },
  { what: 'the phone tests (scripts/phone-keyboard)', why: 'DevTools protocol, a throwaway profile' },
];

const USER_CHOICE = 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice';
const FILE_CHOICE = ext => `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.${ext}\\UserChoice`;

/** A registry value (the key's default one without "value"), or null. */
export function readRegistry(key, value = null) {
  if (process.platform !== 'win32') return null;
  const r = spawnSync('reg', ['query', key, ...(value ? ['/v', value] : ['/ve'])], { encoding: 'utf8', windowsHide: true, timeout: 5_000 });
  if (r.status !== 0) return null;
  const line = String(r.stdout ?? '').split(/\r?\n/).find(l => /\sREG_(?:EXPAND_)?SZ\s/.test(l));
  return line ? line.replace(/^.*?\sREG_(?:EXPAND_)?SZ\s+/, '').trim() || null : null;
}

/** The program of a command line as the registry writes it ("C:\...\firefox.exe" -osint -url "%1"), or null. */
export function commandExe(command) {
  const text = String(command ?? '').trim();
  const exe = text.startsWith('"') ? text.slice(1, text.indexOf('"', 1)) : (text.match(/^(.+?\.exe)(?=\s|$)/i)?.[1] ?? '');
  return /\.exe$/i.test(exe) ? exe : null;
}

/** A browser's family by its program: "edge", "chromium" (Chrome, Brave, Vivaldi, Chromium), "firefox" or "other". */
export function browserKind(exe) {
  const name = path.win32.basename(String(exe ?? '')).toLowerCase().replace(/\.exe$/, '');
  if (name === 'msedge') return 'edge';
  if (['chrome', 'chromium', 'brave', 'vivaldi'].includes(name)) return 'chromium';
  if (['firefox', 'librewolf', 'waterfox', 'floorp'].includes(name)) return 'firefox';
  return 'other';
}

const progExe = (progId, read) => commandExe(read(`HKCR\\${progId}\\shell\\open\\command`));

let known = null;

/**
 * Windows' default browser for https: { progId, exe, kind }, exe null when its command can't be read (the address then
 * goes to Windows itself); null when there is none to read (not Windows, or no choice made). Looked up at most once a
 * minute. "read" stands in for the registry in the tests.
 */
export function defaultBrowser({ read = readRegistry, at = Date.now() } = {}) {
  const fresh = read === readRegistry;
  if (fresh && known && at - known.at < 60_000) return known.browser;
  const progId = read(USER_CHOICE, 'ProgId');
  // A program the registry still names after it was removed (or moved) is none: Windows opens the address itself.
  const named = progId ? progExe(progId, read) : null;
  const exe = named && (!fresh || existsSync(named)) ? named : null;
  const browser = progId ? { progId, exe, kind: exe ? browserKind(exe) : /^MSEdge/i.test(progId) ? 'edge' : 'other' } : null;
  if (fresh) known = { at, browser };
  return browser;
}

/** A file type Windows gives to Edge ("svg", "pdf"...): its choice there names Edge's program or one of Edge's ids. */
export function edgeOpens(ext, { read = readRegistry } = {}) {
  const progId = read(FILE_CHOICE(String(ext ?? '').toLowerCase()), 'ProgId') ?? read(`HKCR\\.${String(ext ?? '').toLowerCase()}`);
  if (!progId) return false;
  return /^MSEdge/i.test(progId) || browserKind(progExe(progId, read)) === 'edge';
}

/** The default browser's program for a file Windows would open in Edge while the default is another browser; else null. */
export function insteadOfEdge(ext, { read = readRegistry, browser = defaultBrowser({ read }) } = {}) {
  if (!browser?.exe || browser.kind === 'edge' || browser.kind === 'other') return null;
  return edgeOpens(ext, { read }) ? browser.exe : null;
}

/** An http(s) address, written whole (URL.href), or an error: nothing else is ever handed on. */
export function webAddress(url) {
  let page;
  try {
    page = new URL(String(url ?? ''));
  } catch {
    throw new Error('Not an address: nothing opened.');
  }
  if (!['http:', 'https:'].includes(page.protocol)) throw new Error(`Only http(s) addresses open in the browser (${page.protocol}): nothing opened.`);
  return page.href;
}

/** A browser's private window: { exe, args } (Edge InPrivate, Chromium's incognito, Firefox's private window), or null. */
export function privateArgs(exe) {
  const kind = browserKind(exe);
  if (kind === 'edge') return { exe, args: ['--inprivate', '--new-window'] };
  if (kind === 'chromium') return { exe, args: ['--incognito', '--new-window'] };
  if (kind === 'firefox') return { exe, args: ['-private-window'] };
  return null;
}

/** Windows' own way to open an address in the default browser, with no command line read by a shell. */
const shellOpen = url => (process.platform === 'win32' ? { exe: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', url] }
  : { exe: process.platform === 'darwin' ? 'open' : 'xdg-open', args: [url] });

/**
 * How an address opens in the default browser ("browser": defaultBrowser()): { how, exe, args }. "tab" in it; "app"
 * as an app window (Chromium's --app; a new window in Firefox); "private" in its private window (null when it has none:
 * the caller decides). Without a known program, Windows opens the address itself ("shell"). The address is checked.
 */
export function urlOpening(url, { mode = 'tab', browser = defaultBrowser(), size = null } = {}) {
  const href = webAddress(url);
  const exe = browser?.exe ?? null;
  const kind = exe ? browserKind(exe) : 'other';
  if (mode === 'private') {
    const win = exe ? privateArgs(exe) : null;
    return win ? { how: 'private', exe: win.exe, args: [...win.args, href] } : null;
  }
  if (mode === 'app' && (kind === 'edge' || kind === 'chromium')) return { how: 'app', exe, args: [`--app=${href}`, ...(size ? [`--window-size=${size}`] : [])] };
  if (mode === 'app' && kind === 'firefox') return { how: 'window', exe, args: ['-new-window', href] };
  if (exe && kind !== 'other') return { how: 'tab', exe, args: [href] };
  return { how: 'shell', ...shellOpen(href) };
}

export function startDetached(exe, args) {
  const child = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: exe === 'rundll32.exe' });
  child.on('error', error => console.error(`Opening in the browser: ${error.message}`));
  child.unref();
  return child.pid ?? null;
}

/** Opens an address in the owner's default browser (urlOpening). Returns how it opened, or null (no private window). */
export function openInBrowser(url, { mode = 'tab', browser = defaultBrowser(), size = null, start = startDetached } = {}) {
  const how = urlOpening(url, { mode, browser, size });
  if (!how) return null;
  start(how.exe, how.args);
  return how.how;
}
