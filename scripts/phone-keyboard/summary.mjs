// One line per measurement of a run: node scripts/phone-keyboard/summary.mjs [prefix]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const prefix = process.argv[2] ?? 'shot';
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.tmp', 'phone-keyboard', 'out', `${prefix}-results.json`);
const results = JSON.parse(readFileSync(file, 'utf8'));
const line = x => {
  if (!x) return '-';
  if (x.error) return `ERROR ${x.error}`;
  const f = x.field ? `[${x.field.box.top}..${x.field.box.bottom}] seen=${x.field.inView} under=${x.field.coveredBy} hiddenText=${x.field.hiddenText} lines=${x.field.rows}` : 'none';
  const s = x.send ? `[${x.send.box.top}..${x.send.box.bottom}] seen=${x.send.inView} under=${x.send.coveredBy}` : 'none';
  return `keyboard=${x.keyboard} visible=${x.visible.top}+${x.visible.height} focus=${x.focused} field=${f} send=${s} html="${x.classes}" log=${x.log.join(' | ')}`;
};
for (const r of results) {
  console.log(`\n## ${r.screen} · ${r.model}${r.error ? ` ERROR ${r.error}` : ''}`);
  for (const key of ['opened', 'typed', 'afterReading', 'sent', 'closed']) if (r[key]) console.log(`  ${key}: ${line(r[key])}`);
  for (const [key, value] of Object.entries(r)) if (!['screen', 'model', 'opened', 'typed', 'afterReading', 'sent', 'closed', 'error'].includes(key)) console.log(`  ${key}: ${JSON.stringify(value)}`);
}
