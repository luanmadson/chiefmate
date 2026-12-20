// Made-up files for the tests (npm test, npm run smoke): a zip writer, a small XLSX workbook, a CSV, a PNG and a made-up usage page of claude.ai;
// and the smoke test's temporary folders, removed.
import { lstatSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SMOKE_FOLDER = /^chiefmate-smoke-(data|files)-[A-Za-z0-9]{6}$/;
const SMOKE_OLD = 24 * 3_600_000;

/** Removes the folders, trying again while a closing program still holds a file; returns those left behind. */
export function removeFolders(folders, remove = rmSync) {
  return folders.filter(folder => {
    try {
      remove(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      return false;
    } catch {
      return true;
    }
  });
}

/**
 * Removes a test's own folder when it ends. Windows can hold a file for a moment after a process ends (an antivirus scan,
 * a handle still closing), and rmSync gives up at once on that in Node 24 even with maxRetries: wait and try again here.
 * It stays synchronous, so a teardown keeps its order. A folder still held after that fails the teardown, and `npm test`
 * removes its own folder at the end.
 */
export function removeTestFolder(folder, { tries = 10, wait = 200, remove = rmSync } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return remove(folder, { recursive: true, force: true });
    } catch (error) {
      if (attempt >= tries || !['EBUSY', 'ENOTEMPTY', 'EPERM'].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, attempt * wait);
    }
  }
}

/** Removes the records and viewer folders that smoke tests cut off midway left in `dir`: over a day old, so never those of a test going on. */
export function sweepSmokeFolders(dir, now = Date.now()) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return []; // can't list: the test goes on
  }
  const old = names.filter(name => SMOKE_FOLDER.test(name)).map(name => path.join(dir, name)).filter(folder => {
    try {
      const info = lstatSync(folder);
      return info.isDirectory() && now - info.mtimeMs > SMOKE_OLD;
    } catch {
      return false; // gone meanwhile
    }
  });
  return removeFolders(old);
}

/** A zip file of { name: text or Buffer }, each part deflated. */
export function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const packed = zlib.deflateRawSync(data);
    const crc = zlib.crc32 ? zlib.crc32(data) : 0;
    const fileName = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(fileName.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, fileName, packed);
    central.push(entry, fileName);
    offset += local.length + fileName.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/**
 * A workbook with two sheets. "Sales": a header, shared and inline strings, a number, a date (format 14), a boolean and
 * a skipped column. "Notes & more": tags with a namespace prefix, as some programs write them. extraRows adds numbered
 * rows to the first sheet.
 */
export function sampleXlsx({ extraRows = 0 } = {}) {
  const more = Array.from({ length: extraRows }, (_, i) => `<row r="${i + 5}"><c r="A${i + 5}" t="inlineStr"><is><t>Row ${i + 5}</t></is></c><c r="B${i + 5}"><v>${i}</v></c></row>`).join('');
  return zip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'xl/workbook.xml': `<?xml version="1.0"?><workbook ${ns}><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="Notes &amp; more" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="worksheet" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<?xml version="1.0"?><sst ${ns} count="3" uniqueCount="3"><si><t>Product</t></si><si><r><t>Unit </t></r><r><rPr><b/></rPr><t>price</t></r><rPh><t>x</t></rPh></si><si><t>Tea &amp; biscuits_x000D_</t></si></sst>`,
    'xl/styles.xml': `<?xml version="1.0"?><styleSheet ${ns}><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0"?><worksheet ${ns}><sheetData>`
      + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>Date</t></is></c><c r="E1" t="inlineStr"><is><t>Paid</t></is></c></row>'
      + '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" s="2"><v>12.5</v></c><c r="C2" s="1"><v>46082</v></c><c r="E2" t="b"><v>1</v></c></row>'
      + `<row r="4"><c r="A4" t="str"><f>A2</f><v>formula &lt;text&gt;</v></c></row>${more}`
      + '<row r="900" s="1"/></sheetData></worksheet>',
    'xl/worksheets/sheet2.xml': '<?xml version="1.0"?><x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>Only note</x:t></x:is></x:c></x:row></x:sheetData></x:worksheet>',
  });
}

export const SAMPLE_CSV = 'name;city;note\r\nAna;"Porto Alegre";"said ""hi""\nand left"\r\nBeto;Recife;\r\n';

// A 1x1 PNG.
export const SAMPLE_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

// ---------- A made-up web page, for the window reset's clicks on claude.ai (src/windowreset.mjs) ----------

const VOID = new Set(['br', 'hr', 'img', 'input', 'link', 'meta']);
const BLOCK = new Set(['article', 'aside', 'body', 'dialog', 'div', 'footer', 'form', 'h1', 'h2', 'h3', 'header', 'html', 'li', 'main', 'nav', 'ol', 'p', 'section', 'ul']);
const decode = s => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** An element with what the page's functions use: its tag, attributes, children, parent and visible text. */
class FakeElement {
  constructor(tag, attributes = {}, parent = null) {
    Object.assign(this, { tagName: tag.toUpperCase(), attributes: { ...attributes }, parentElement: parent, childNodes: [] });
  }

  get children() {
    return this.childNodes.filter(n => typeof n !== 'string');
  }

  getAttribute(name) {
    return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null;
  }

  hasAttribute(name) {
    return Object.hasOwn(this.attributes, name);
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  removeAttribute(name) {
    delete this.attributes[name];
  }

  get textContent() {
    return this.childNodes.map(n => (typeof n === 'string' ? n : n.textContent)).join('');
  }

  // as a browser gives it: nothing hidden, a line of its own for each block
  get innerText() {
    if (this.hasAttribute('hidden')) return '';
    const text = this.childNodes.map(n => (typeof n === 'string' ? n : BLOCK.has(n.tagName.toLowerCase()) ? `\n${n.innerText}\n` : n.innerText)).join('');
    return text.replace(/[ \t\r]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n+/g, '\n').trim();
  }
}

/** The elements of an HTML text (made up, well formed). */
function parseHtml(html) {
  const root = new FakeElement('html');
  let at = root;
  for (const m of String(html).matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g)) {
    if (m[0].startsWith('<!--')) continue;
    if (m[5] !== undefined) {
      at.childNodes.push(decode(m[5]));
      continue;
    }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      for (let e = at; e; e = e.parentElement) {
        if (e.tagName === tag.toUpperCase()) {
          at = e.parentElement ?? root;
          break;
        }
      }
      continue;
    }
    const attributes = {};
    for (const a of m[3].matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attributes[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
    const el = new FakeElement(tag, attributes, at);
    at.childNodes.push(el);
    if (!VOID.has(tag) && !m[4]) at = el;
  }
  return root;
}

/**
 * A made-up page and the driver the window reset uses on it (as src/usagepage.mjs gives it in the browser). What a
 * click does: "data-opens" shows the element with that id, "data-sets" ("id=text") puts a text in one, "data-closes"
 * hides its dialog; Escape hides every dialog. "clicks" keeps each press (the element's id, else its text) and key.
 */
export function fakePage(html) {
  const root = parseHtml(html);
  const find = (el, test) => {
    if (test(el)) return el;
    for (const c of el.children) {
      const found = find(c, test);
      if (found) return found;
    }
    return null;
  };
  const body = find(root, e => e.tagName === 'BODY') ?? root;
  const document = { body, documentElement: root };
  const clicks = [];
  const byId = id => find(root, e => e.getAttribute('id') === id);
  const dialog = el => ['dialog', 'alertdialog'].includes(el.getAttribute('role'));
  const driver = {
    run: async (fn, arg, ...helpers) => fn(document, JSON.parse(JSON.stringify(arg)), ...helpers),
    async press(mark) {
      const el = find(root, e => e.getAttribute('data-chiefmate-mark') === mark);
      if (!el) return false;
      clicks.push(el.getAttribute('id') ?? el.innerText);
      if (el.hasAttribute('data-opens')) byId(el.getAttribute('data-opens'))?.removeAttribute('hidden');
      if (el.hasAttribute('data-sets')) {
        const [id, text] = el.getAttribute('data-sets').split('=');
        if (byId(id)) byId(id).childNodes = [text];
      }
      if (el.hasAttribute('data-closes')) {
        for (let e = el; e; e = e.parentElement) {
          if (dialog(e)) {
            e.setAttribute('hidden', '');
            break;
          }
        }
      }
      return true;
    },
    async key(key) {
      clicks.push(`key:${key}`);
      const walk = el => {
        for (const c of el.children) {
          if (dialog(c)) c.setAttribute('hidden', '');
          walk(c);
        }
      };
      if (key === 'Escape') walk(root);
    },
    wait: async () => {},
    reload: async () => ({ url: 'https://claude.ai/settings/usage', text: body.innerText }),
  };
  return { document, driver, clicks };
}

/**
 * Made-up usage pages, as claude.ai's shows the free resets (in Portuguese): the full one ("Redefinição completa") and a
 * model's ("Redefinição do Fable", 3 left), each with its button and its confirmation. "row" and "dialog" change the
 * window reset's row and its confirmation's text.
 */
export function sampleUsagePage({ row = '', dialog = 'Isso redefine o seu limite de 5 horas agora. O limite semanal só muda se você tiver usado o Fable nesta semana.', count = '3', button = '<button id="fable-reset" data-opens="window-dialog">Redefinir grátis</button>', windowRow = true } = {}) {
  return `<html><body>
  <main>
    <h1>Configurações</h1>
    <section>
      <h2>Limites de uso do plano</h2>
      <div><p>Sessão atual</p><p>Reinicia em 3 h 10 min</p><p>99% usado</p></div>
      <div><p>Limites semanais</p><p>Todos os modelos</p><p>45% usado</p></div>
    </section>
    <section>
      <h2>Redefinições</h2>
      <div class="row"><div><p>Redefinição completa</p><p>Expira em 10 de dez.</p></div><button id="full-reset" data-opens="full-dialog">Redefinir grátis</button></div>
      ${windowRow ? `<div class="row"><div><p>Redefinição do Fable</p><span id="fable-count">${count}</span></div>${button}${row}</div>` : ''}
    </section>
  </main>
  <div role="dialog" id="window-dialog" hidden>
    <h2>Redefinir o limite do Fable?</h2>
    <p>${dialog}</p>
    <button id="fable-cancel" data-closes>Cancelar</button>
    <button id="fable-confirm" data-closes data-sets="fable-count=2">Redefinir</button>
  </div>
  <div role="dialog" id="full-dialog" hidden>
    <p>Isso zera o limite semanal do seu plano.</p>
    <button id="full-cancel" data-closes>Cancelar</button>
    <button id="full-confirm" data-closes>Redefinir</button>
  </div>
</body></html>`;
}

// ---------- A made-up audience endpoint's answers (src/audience.mjs) ----------

const shift = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** A made-up project's visits and pages on a day: a weekly rhythm, a slow rise (growth: a share a month), a weekly trend around December 2026 (trend: a share a week) and a little noise, the same each time. */
export function sampleDay(day, { base = 40, growth = 0.03, seed = 1, trend = 0 } = {}) {
  const n = Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  const noise = ((Math.sin(n * 12.9898 + seed * 78.233) * 43758.5453) % 1 + 1) % 1;
  const visits = Math.max(0, Math.round(base * (1 + (growth * Math.max(0, n - 20500)) / 30) * (weekday === 0 || weekday === 6 ? 0.7 : 1.1) * (0.85 + noise * 0.3) * Math.exp((trend * (n - 20790)) / 7)));
  return { visits, pages: Math.round(visits * (2.2 + noise)) };
}

/**
 * A made-up answer of the audience format, version 1 (the Portuguese names an endpoint serves), for the day "today":
 * its last 14 days, its windows, sections, pages, exits, sources, countries and newsletter. sparse: only the days and
 * the totals, as a site without countries nor a newsletter. trend: see sampleDay.
 */
export function sampleAudienceAnswer({ today = '2026-12-05', base = 40, seed = 1, trend = 0, sparse = false } = {}) {
  const span = (end, n) => Array.from({ length: n }, (_, i) => shift(end, i - n + 1)).map(dia => ({ dia, ...sampleDay(dia, { base, seed, trend }) }));
  const total = n => {
    const days = span(today, n);
    const visitas = days.reduce((s, d) => s + d.visits, 0);
    const paginas = days.reduce((s, d) => s + d.pages, 0);
    return { de: days[0].dia, ate: today, visitas, paginas, paginasPorVisita: visitas ? Math.round((paginas / visitas) * 100) / 100 : null };
  };
  const answer = {
    formato: 1, geradoEm: `${today}T21:00:00.000Z`, fuso: 'America/Sao_Paulo', hoje: today, contandoDesde: '2026-09-01',
    dias: span(today, 14).map(d => ({ dia: d.dia, visitas: d.visits, paginas: d.pages, paginasPorVisita: d.visits ? Math.round((d.pages / d.visits) * 100) / 100 : null })),
    totais: { hoje: total(1), ultimos7: total(7), ultimos14: total(14), ultimos30: total(30) },
  };
  if (sparse) return answer;
  const week = total(7).visitas;
  const share = (n, parts) => parts.map(p => Math.round(n * p));
  const [g, d, nl, so] = share(week, [0.48, 0.27, 0.15, 0.1]);
  const row = (caminho, paginas, entradas, saidas) => ({ caminho, paginas, entradas, saidas, paginasMedidas: paginas, taxaDeSaida: paginas ? Math.round((saidas / paginas) * 100) / 100 : null });
  return {
    ...answer,
    origemDesde: '2026-10-01', saidasDesde: '2026-10-15', paisesDesde: '2026-11-01', conferencia: 'pagina',
    periodo: { de: '2026-09-01', ate: today, visitas: week * 13, paginas: week * 31, enderecos: 42 },
    secoes: [
      { secao: 'guias', nome: 'Guias', revisao: '3', ultimos7: { paginas: Math.round(week * 1.1), entradas: Math.round(week * 0.4), saidas: Math.round(week * 0.3) }, anteriores7: { paginas: Math.round(week * 0.9), entradas: Math.round(week * 0.35), saidas: Math.round(week * 0.25) } },
      { secao: 'ferramentas', nome: 'Ferramentas', revisao: '1', ultimos7: { paginas: Math.round(week * 0.7), entradas: Math.round(week * 0.3), saidas: Math.round(week * 0.2) }, anteriores7: { paginas: Math.round(week * 0.8), entradas: Math.round(week * 0.3), saidas: null } },
      { secao: 'novidades', nome: 'Novidades', revisao: '2', ultimos7: { paginas: Math.round(week * 0.4), entradas: Math.round(week * 0.2), saidas: null }, anteriores7: { paginas: Math.round(week * 0.4), entradas: Math.round(week * 0.2), saidas: null } },
      { secao: 'sobre', nome: 'Sobre', revisao: '1', ultimos7: { paginas: Math.round(week * 0.1), entradas: 3, saidas: 2 }, anteriores7: { paginas: Math.round(week * 0.12), entradas: 4, saidas: 2 } },
    ],
    paginas: [row('/', Math.round(week * 0.9), Math.round(week * 0.4), Math.round(week * 0.15)), row('/guias/primeiros-passos', Math.round(week * 0.5), Math.round(week * 0.2), Math.round(week * 0.1)), row('/ferramentas/calculadora?ref=news', Math.round(week * 0.3), Math.round(week * 0.1), Math.round(week * 0.08))],
    entradas: [row('/', Math.round(week * 0.9), Math.round(week * 0.4), Math.round(week * 0.15)), row('/guias/primeiros-passos', Math.round(week * 0.5), Math.round(week * 0.2), Math.round(week * 0.1)), row('/novidades/dezembro', Math.round(week * 0.2), Math.round(week * 0.12), null)],
    saidas: { de: shift(today, -6), visitas: week, total: 37, lista: ['https://example.org/parceiro', 'https://example.net/loja?utm=1', 'mailto:alguem@example.com'] },
    origens: { de: shift(today, -6), visitas: week, comOrigem: g + d + nl + so, lista: [{ origem: 'google', visitas: g }, { origem: 'direto', visitas: d }, { origem: 'newsletter', visitas: nl }, { origem: 'instagram.com', visitas: so }] },
    paises: {
      de: shift(today, -6), visitas: week, comPais: week - 4, lista: [{ pais: 'BR', visitas: week - 20 }, { pais: 'PT', visitas: 10 }, { pais: 'US', visitas: 6 }],
      semanas: [{ de: shift(today, -13), ate: shift(today, -7), parcial: false, conhecidas: week - 5, foraDoBrasil: 14, fracao: 0.13 }, { de: shift(today, -6), ate: today, parcial: true, conhecidas: week - 4, foraDoBrasil: 16, fracao: 0.15 }],
    },
    newsletter: {
      confirmados: 128 + seed * 3, esperandoConfirmacao: 4, novosConfirmados7: 6, novosConfirmados14: 11,
      porOrigem: [{ origem: 'rodape', nome: 'Rodapé', confirmados: 90, esperandoConfirmacao: 3, novosConfirmados7: 4, novosConfirmados7Antes: 3 }, { origem: 'guia', nome: 'Fim do guia', confirmados: 38 + seed * 3, esperandoConfirmacao: 1, novosConfirmados7: 2, novosConfirmados7Antes: 2 }],
    },
  };
}
