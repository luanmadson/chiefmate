// Read static option lists from adjustment pages without running page code,
// following imports, constructing a DOM from the file or loading resources.
// The grammar accepts only a small literal subset. Unknown syntax falls back
// to the regular source viewer.
function literal(text, start) {
  let at = start, left = 5000;
  const space = () => { while (at < text.length && /\s/.test(text[at])) at++; };
  const take = c => { space(); if (text[at] !== c) return false; at++; return true; };
  const fail = () => { throw new Error('Unsupported literal'); };
  function value(depth = 0) {
    if (depth > 10 || --left < 0) fail();
    space();
    const quote = text[at];
    if (quote === "'" || quote === '"') {
      at++;
      let s = '';
      while (at < text.length && text[at] !== quote) {
        const c = text[at++];
        if (c === '\\') {
          const next = text[at++];
          if (!["'", '"', '\\', '/', 'n', 't', 'r'].includes(next)) fail();
          s += ({ n: '\n', t: '\t', r: '\r' })[next] ?? next;
        } else s += c;
        if (s.length > 4000) fail();
      }
      if (text[at++] !== quote) fail();
      // Some generators append a constant markup label to the option name.
      const suffix = /^\s*\+\s*NOVO\b/.exec(text.slice(at));
      if (suffix) {
        const badge = /\bconst\s+NOVO\s*=\s*['"]([^\n]{1,180})['"]\s*;?\s*$/m.exec(text)?.[1];
        if (!badge) fail();
        s += ' ' + badge.replace(/<[^>]+>/g, '').trim();
        at += suffix[0].length;
      }
      return s;
    }
    if (take('[')) {
      const a = [];
      while (!take(']')) {
        a.push(value(depth + 1));
        if (!take(',')) { if (!take(']')) fail(); break; }
      }
      return a;
    }
    if (take('{')) {
      const o = Object.create(null);
      while (!take('}')) {
        const id = /^[A-Za-z_][\w-]*/.exec(text.slice(at))?.[0];
        if (!id || Object.hasOwn(o, id)) fail();
        at += id.length;
        if (!take(':')) fail();
        o[id] = value(depth + 1);
        if (!take(',')) { if (!take('}')) fail(); break; }
      }
      return o;
    }
    const scalar = /^(true|false|null|-?\d+(?:\.\d+)?)/.exec(text.slice(at))?.[0];
    if (!scalar) fail();
    at += scalar.length;
    return JSON.parse(scalar);
  }
  return value();
}

export function adjustmentOptions(text) {
  if (typeof text !== 'string' || text.length > 2000000) return [];
  const assignment = /\bconst\s+SECOES\s*=\s*(?=\[)/.exec(text);
  if (!assignment) return [];
  try {
    const source = literal(text, assignment.index + assignment[0].length);
    if (!Array.isArray(source)) return [];
    const fields = [], keys = new Set();
    for (const entry of source) {
      const section = Array.isArray(entry) ? entry.length > 2 ? entry[1] : entry[0] : String(entry.n ?? entry.k ?? '');
      const groups = Array.isArray(entry) ? entry.at(-1) : [entry];
      if (typeof section !== 'string' || !Array.isArray(groups)) return [];
      for (const group of groups) {
        if (group?.fixa === true && typeof group.nome === 'string' && fields.length < 80) {
          fields.push({ section, name: group.nome, fixed: true, hint: typeof group.txt === 'string' ? group.txt : '', choices: [] });
          continue;
        }
        if (!group || typeof group.k !== 'string' || keys.has(group.k) || typeof (group.nome ?? group.curto) !== 'string'
          || !Array.isArray(group.op) || !group.op.length || fields.length >= 80) return [];
        keys.add(group.k);
        const choices = group.op.filter(option => !option?.off).map(option => {
          if (typeof option?.nome === 'string') return { value: option.v ?? option.valor ?? option.k, name: option.nome, note: typeof option.txt === 'string' ? option.txt : '' };
          if (!Array.isArray(option) || typeof option[1] !== 'string') throw new Error('Unsupported option');
          return { value: option[0], name: option[1], note: typeof option[2] === 'string' ? option[2] : '' };
        });
        if (!choices.length) return [];
        fields.push({ section, key: group.k, name: group.nome ?? group.curto, hint: typeof group.dica === 'string' ? group.dica : '', choices });
      }
    }
    return fields;
  } catch { return []; }
}

// Only explicit choices go into the text. A file's scripts may compute
// defaults and dependencies, so never assume that the first option applies.
export function adjustmentText(fields, indexes) {
  return fields.flatMap((f, i) => {
    if (f.fixed) return [`${f.section} · ${f.name}`];
    const chosen = f.choices[indexes[i]];
    return chosen ? [`${f.section} · ${f.name} — ${chosen.name}`] : [];
  }).join('\n');
}

export function showAdjustments(box, fields, { t, esc }) {
  const rows = fields.map(f => `<label class="choice-field">
    <strong>${esc(f.section)} · ${esc(f.name)}</strong>
    ${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}
    <select${f.fixed ? ' disabled' : ''}><option value="">${esc(f.fixed ? t('Fixed option') : t('Select an option'))}</option>
      ${f.choices.map((o, j) => `<option value="${j}">${esc(o.name)}</option>`).join('')}</select>
    <span class="choice-note"></span></label>`).join('');
  box.innerHTML = `<h2>${esc(t('Adjustment options'))}</h2>
    <p class="hint">${esc(t('Choose options and copy your notes. Compatible local copies offer a comparison without running scripts.'))}</p>
    <div class="choice-list">${rows}</div>
    <label>${esc(t('Your selection'))}<textarea rows="4" readonly></textarea></label>
    <div class="actions left"><button type="button" class="button" disabled>${esc(t('Copy selection'))}</button>
    <button type="button" class="button secondary" data-reset-choices>${esc(t('Clear selection'))}</button></div><p role="status"></p>`;
  const selects = [...box.querySelectorAll('select')];
  const [copy, reset] = box.querySelectorAll('button');
  const result = box.querySelector('textarea');
  const status = box.querySelector('[role=status]');
  const update = () => {
    const indexes = selects.map(s => s.selectedIndex - 1);
    selects.forEach((s, i) => { s.nextElementSibling.textContent = fields[i].choices[indexes[i]]?.note ?? ''; });
    result.value = adjustmentText(fields, indexes);
    copy.disabled = !result.value;
    status.textContent = '';
  };
  box.addEventListener('change', update);
  update();
  reset.addEventListener('click', () => { for (const s of selects) s.selectedIndex = 0; update(); });
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(result.value);
      status.textContent = t('Selection copied.');
    } catch {
      result.focus();
      result.select();
      status.textContent = t('Copy the selected text.');
    }
  });
}
