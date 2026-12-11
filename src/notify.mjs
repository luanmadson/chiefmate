// Windows notifications (the toasts in the corner of the screen). Clicking one opens the app on the right section
// ("chiefmate:operations", registered by scripts/install.ps1) or the address given, such as a pull request. While the
// owner is away (away mode, src/news.mjs), only the urgent ones show: the rest are only recorded, for the summary.
import { spawn } from 'node:child_process';
import { t } from './i18n.mjs';
import { readState, recordNotification } from './store.mjs';

const xml = s =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

// Borrows Windows PowerShell's identity, so the notification shows up without installing anything.
const SCRIPT = [
  '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null',
  '[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] > $null',
  '$x = New-Object Windows.Data.Xml.Dom.XmlDocument',
  '$x.LoadXml($env:CHIEFMATE_TOAST)',
  '$t = [Windows.UI.Notifications.ToastNotification]::new($x)',
  "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($t)",
].join('; ');

/**
 * The toast's XML. An urgent one ("reminder") stays on screen until the owner opens or dismisses it. silent: with no
 * sound of Windows' own (Chiefmate plays its own, src/sound.mjs).
 */
export function toastXml(title, text, target = 'chiefmate:operations', { urgent = false, silent = false } = {}) {
  const body = `<visual><binding template="ToastGeneric"><text>${xml(title)}</text><text>${xml(text)}</text></binding></visual>${silent ? '<audio silent="true"/>' : ''}`;
  if (!urgent) return `<toast activationType="protocol" launch="${xml(target)}">${body}</toast>`;
  const actions = `<actions><action content="${xml(t('Open'))}" activationType="protocol" arguments="${xml(target)}"/><action content="${xml(t('Dismiss'))}" activationType="system" arguments="dismiss"/></actions>`;
  return `<toast activationType="protocol" launch="${xml(target)}" scenario="reminder">${body}${actions}</toast>`;
}

export function notify(title, text, target = 'chiefmate:operations', { urgent = false, silent = false } = {}) {
  // The unit tests run on the installation's own records: they never reach the owner's notices.
  if (process.env.CHIEFMATE_TEST) return;
  recordNotification(title, text, urgent ? 'urgent' : null);
  // The smoke test shows nothing on the owner's screen.
  if (process.platform !== 'win32' || process.env.CHIEFMATE_SMOKE) return;
  if (!urgent && readState().away) return;
  const toast = toastXml(title, text, target, { urgent, silent });
  const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', SCRIPT], {
    env: { ...process.env, CHIEFMATE_TOAST: toast },
    windowsHide: true,
    stdio: 'ignore',
  });
  ps.on('error', () => {});
}
