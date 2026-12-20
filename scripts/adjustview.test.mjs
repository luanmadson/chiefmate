import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparisons, localSheet, previewDocument } from '../ui/adjustview.js';
import { adjustmentOptions } from '../ui/filepreview.js';

test('pair only sibling snapshots and restrict stylesheet references', () => {
  const files = ['snap-news-antes.html', 'snap-news-proposta.html', 'snap-antes.html', 'x.html', '../snap-proposta.html', 'snap-a/b-proposta.html'];
  assert.deepEqual(comparisons(files.map(name => ({ name }))), [{ name: 'news', before: files[0], after: files[1] }]);
  assert.equal(localSheet('estilo/2.css?v=ab1'), 'estilo/2.css');
  for (const path of ['../play.css', 'https://example.org/a.css', 'a.css#x', 'file:///a.css', 'x.js', 'x.css?v=../secret', '/style.css']) {
    assert.equal(localSheet(path), '');
  }
});

test('apply only explicit choices supported by the page and keep embedded styles confined', () => {
  const fields = adjustmentOptions("const SECOES = [['Title',[{k:'tone',nome:'Tone',op:[['light','Light'],['dark','Dark']]}]]]");
  const attrs = [];
  const html = { cloneNode: () => ({ attributes: attrs, setAttribute: (name, value) => attrs.push({ name, value }) }) };
  const layout = { html, content: '<p>Hello</p>', body: '' };
  assert.deepEqual(previewDocument(layout, '', fields, [1]).unavailable, ['Tone']);
  assert.equal(attrs.length, 0);
  const css = '[data-tone="dark"]{color:red}/*</style><script>*/';
  previewDocument(layout, css, fields, [-1]);
  assert.equal(attrs.length, 0);
  const { source } = previewDocument(layout, css, fields, [1]);
  assert.match(source, /data-tone="dark"/);
  assert.match(source, /default-src 'none'/);
  assert.doesNotMatch(source, /<script>/);
});
