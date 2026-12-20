// The marker only offers a preview. Chiefmate reads the agent's message
// itself and takes neither a path nor an operation from this page.
export function fileMoveOffer(entry, { md, t, esc, here }) {
  const match = entry.text?.match(/(?:^|\n)\[file-moves:[a-f0-9]{64}\]\s*$/);
  if (!match) return md(entry.text);
  const button = here
    ? `<button type="button" class="button secondary" data-file-batch="${esc(entry.n)}">${esc(t('Review file moves'))}</button>`
    : esc(t('Review these file moves on the computer running Chiefmate.'));
  return `${md(entry.text.slice(0, match.index))}<div class="actions">${button}</div>`;
}

export function batchHtml(preview, { esc, t }) {
  const { rows, conflicts, root, undo, token } = preview;
  const issue = { occupied: t('Destination in use'), unavailable: t('Unavailable or protected'), changed: t('Changed since the move') };
  const title = undo ? t('Undo file moves') : t('Move files');
  const summary = t('{count} {count:file|files} in {folder}', { count: rows.length, folder: root });
  const warning = conflicts
    ? t('{count} {count:conflict|conflicts}. Nothing will move. Check the first rows.', { count: conflicts })
    : t('No conflicts. Approval only covers these files, once, without replacing anything. This preview expires in 10 minutes.');
  const sorted = [...rows].sort((a, b) => Number(!!b.conflict) - Number(!!a.conflict));
  const list = sorted.map(row => `<tr><td>${esc(row.from)}</td><td>${esc(row.to)}${row.conflict ? `<strong>${esc(issue[row.conflict])}</strong>` : ''}</td></tr>`).join('');
  return `<h2 id="batch-title">${esc(title)}</h2>
    <p>${esc(summary)}</p>
    <p class="${conflicts ? 'confirm-final' : ''}">${esc(warning)}</p>
    <div class="batch-files" tabindex="0"><table>
      <thead><tr><th scope="col">${esc(t('From'))}</th><th scope="col">${esc(t('Destination'))}</th></tr></thead>
      <tbody>${list}</tbody></table></div>
    <div class="actions send-actions"><button type="button" class="button secondary" autofocus data-close>${esc(token ? t('Cancel') : t('Close'))}</button>
    ${!conflicts && token ? `<button type="button" class="button" data-apply>${esc(undo ? t('Restore this batch') : t('Approve and move this batch'))}</button>` : ''}</div>`;
}

export async function reviewMoves(id, n, { api, t, esc, refresh }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'confirm send-dialog batch-dialog';
  dialog.setAttribute('aria-labelledby', 'batch-title');
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  const say = (text, close = true) => {
    dialog.innerHTML = `<p id="batch-title" role="status">${esc(text)}</p>${close ? `<div class="actions send-actions"><button class="button secondary" data-close>${esc(t('Close'))}</button></div>` : ''}`;
    dialog.querySelector('button')?.focus();
  };
  let applying = false;
  dialog.addEventListener('cancel', event => { if (applying) event.preventDefault(); });
  dialog.addEventListener('click', event => { if (event.target.closest('[data-close]')) dialog.close(); });
  say(t('Checking file paths and destinations…'));
  dialog.showModal();
  try {
    const preview = await api('/api/file-moves', { id, n, action: 'preview' });
    if (!dialog.open) return;
    if (preview.done) return say(t('This batch has already been undone.'));
    dialog.innerHTML = batchHtml(preview, { t, esc });
    dialog.querySelector('[data-close]').focus({ preventScroll: true });
    dialog.querySelector('[data-apply]')?.addEventListener('click', async () => {
      applying = true;
      say(t('Moving and verifying files…'), false);
      try {
        const result = await api('/api/file-moves', { id, n, action: 'apply', token: preview.token });
        say(result.text);
        refresh();
      } catch (error) {
        say(error.message);
      } finally {
        applying = false;
      }
    }, { once: true });
  } catch (error) {
    if (dialog.open) say(error.message);
  }
}
