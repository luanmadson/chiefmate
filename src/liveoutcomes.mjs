// Facts from completed live tool calls. Do not retain arguments, paths or output.
import { t } from './i18n.mjs';

const git = /^\s*git(?:\.exe)?(?:\s+-C\s+(?:"[^"]*"|'[^']*'|[^\s]+))?\s+(commit|push|fetch|status|log|add|diff|show|rev-parse)\b/i;
const publish = /^\s*node(?:\.exe)?\s+(?:"[^"]*[/\\]cli\.mjs"|'[^']*[/\\]cli\.mjs'|\S*[/\\]cli\.mjs)\s+push\b/i;
const compound = /[\n\r;&|]/;
export function operation(command) {
  const name = git.exec(command)?.[1];
  if (name) return 'git ' + name.toLowerCase();
  if (publish.test(command)) return 'Chiefmate push';
  const npm = /^\s*npm(?:\.cmd)?\s+(test|run\s+(?:test|check|build|lint|smoke))(?=\s|$)/i.exec(command);
  if (npm) return 'npm ' + npm[1].toLowerCase().replace(/\s+/g, ' ');
  return /^\s*(Get-Content|Get-ChildItem|Select-String|Get-Item|Set-Content|Get-Date|rg|node|npm|python|curl|ls|cat|pwd|grep|sed|find|head|tail)\b/i.exec(command)?.[1] ?? t('Command');
}

const action = (outcome, text, failed = false) => ({ type: 'action', outcome, text, ...(failed ? { failed: true } : {}) });

// A successful exit alone proves neither a commit nor a push. In particular,
// a request waiting for the owner's card is a normal CLI exit.
export function gitResult(command, output, ok) {
  const cmd = String(command ?? '');
  const op = operation(cmd);
  const push = op === 'Chiefmate push' || op === 'git push';
  const text = String(output ?? '');
  if ((push || cmd.split(/[;\r\n&|]/).some(part => publish.test(part))) && /^(?:still )?waiting for the owner's card in the app:.*nothing was sent\.\s*$/im.test(text)) {
    return action('pending', t('Send pending. Waiting for your approval. Nothing was sent.'));
  }
  if (!push && op !== 'git commit') return null;
  if (compound.test(cmd) && ok === false) return null;
  if (compound.test(cmd)) ok = null;
  if (ok === false) return action(push ? 'send-failed' : 'save-failed',
    push ? t('Sending failed. Check the remote before trying again.') : t('The commit failed. Check the local changes.'), true);
  if (!push) {
    const hash = /^\[[^\]\r\n]+ ([a-f0-9]{7,64})\]\s/im.exec(text)?.[1];
    if (ok && hash && !/--dry-run\b/.test(cmd)) {
      return { ...action('saved', t('Saved on this computer: commit {id}.', { id: hash })), commit: hash };
    }
    return action('save-unknown', t('No confirmation of a local commit.'));
  }
  const sent = op === 'Chiefmate push' ? /^Pushed \S+ to .+\.\s*$/m.test(text)
    : /^\s*(?:[a-f0-9]{4,64}\.\.[a-f0-9]{4,64}|\*\s+\[new branch\])\s+\S+\s+->\s+\S+/im.test(text);
  if (ok && sent && !/(?:--dry-run|\s-n)\b/.test(cmd)) return action('sent', t('Sent to the remote repository.'));
  return action('send-unknown', t('No confirmation of sending.'));
}

export function toolLabel(item) {
  return [item.server, item.tool].map(s => /^[a-zA-Z0-9_.-]{1,64}$/.test(s ?? '') ? s : '').filter(Boolean).join('.') || t('Tool');
}

// Match only exact retries within this process and turn. A later unrelated
// success cannot clear a failure. Nothing from this set goes into the history.
export function completedCall(item, command, retries) {
  const tool = item.type === 'mcp_tool_call';
  const name = tool ? toolLabel(item) : operation(command);
  const output = String(item.aggregated_output ?? '');
  const blocked = !tool && item.exit_code !== 0 && /^(?:.*: )?(?:blocked by policy|denied by policy|rejected by policy)\b/im.test(output);
  const failed = blocked || item.status === 'failed' || item.status === 'declined' || item.error != null
    || item.result?.isError || item.result?.is_error || (item.exit_code != null && item.exit_code !== 0);
  const ok = !failed && (item.exit_code === 0 || item.status === 'completed');
  const key = tool ? (item.arguments != null && item.server && item.tool ? JSON.stringify([item.server, item.tool, item.arguments]) : '') : command;
  const canMatch = retries && key && key.length <= 4096 && (tool || !compound.test(command));
  if (failed && canMatch) {
    if (retries.size >= 32) retries.delete(retries.values().next().value);
    retries.add(key);
  }
  if (!tool) {
    if (blocked) return action('failed', t('{name} was blocked by local policy. The site was not tested by this command.', { name }), true);
    const receipt = gitResult(command, output, failed ? false : ok || null);
    if (receipt) return receipt;
  }
  if (failed) {
    const error = String(item.error?.message ?? output);
    const why = /permission denied|access is denied|unauthorized/i.test(error) ? t('Access denied')
      : /timed out|timeout/i.test(error) ? t('Timed out')
        : /not found|cannot find|no such file/i.test(error) ? t('Not found')
          : /^unknown error\.?$/i.test(error.trim()) ? t('Unknown error')
          : Number.isInteger(item.exit_code) && item.exit_code !== 0 ? t('Exit code {code}', { code: item.exit_code }) : t('Unknown error');
    return action('failed', !tool && compound.test(command)
      ? t('Command block failed. {reason}. The exact step was not reported.', { reason: why })
      : t('{name} failed. {reason}.', { name, reason: why }), true);
  }
  if (ok && canMatch && retries.delete(key)) return action('recovered', t('{name} succeeded on retry.', { name }));
  return null;
}

// Keep the last result for each operation visible even when the summary
// writer omits it or infers success from the request instead of its outcome.
export function verifiedSummary(summary, items) {
  const events = items.filter(e => e.kind === 'action' && e.outcome);
  const save = events.findLast(e => ['saved', 'save-failed', 'save-unknown'].includes(e.outcome));
  const push = events.findLast(e => ['sent', 'pending', 'send-failed', 'send-unknown'].includes(e.outcome));
  if (!save && !push) return summary;
  const done = [], open = [];
  for (const e of [save, push]) {
    if (!e) continue;
    (['saved', 'sent'].includes(e.outcome) ? done : open).push(e.text);
  }
  const keep = value => String(value ?? '').split(/(?<=[.!?])\s+|\n+/).filter(line => {
    const delivery = /\b(?:push\w*|sent|published|enviad\w*|enviei|publicad\w*|mandei|subiu|subi|github)\b/i.test(line)
      && !/\b(?:e-?mail|mensagem|message|inbox)\b/i.test(line);
    const local = /\b(?:commit\w*|saved locally|salv[oa]s? localmente|gravação local)\b/i.test(line) || /\b[a-f0-9]{7,40}\b/i.test(line);
    return !delivery && !(save && local);
  }).join(' ');
  const join = (facts, words) => [...facts, keep(words)].filter(Boolean).join(' ').slice(0, 1200);
  return { done: join(done, summary.done), open: join(open, summary.open) };
}
