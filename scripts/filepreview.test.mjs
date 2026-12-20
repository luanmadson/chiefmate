import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjustmentOptions, adjustmentText } from '../ui/filepreview.js';

test('file previews read static choices and never evaluate a script or guess the first choice', () => {
  const text = "<script>const SECOES = [['Title', [{ k: 'x', nome: 'Place', op: [['x', 'Top'], ['y', 'Bottom', 'Note']], },]],]; throw Error('not run')</script>";
  const fields = adjustmentOptions(text);
  assert.equal(fields.length, 1);
  assert.equal(adjustmentText(fields, [-1]), '');
  assert.equal(adjustmentText(fields, [1]), 'Title · Place — Bottom');
  assert.equal(fields[0].choices[1].note, 'Note');
  assert.deepEqual(adjustmentOptions(text.replace("'Top'", "compute()")), []);
  assert.deepEqual(adjustmentOptions('const SECOES=' + '['.repeat(5000)), []);
  assert.deepEqual(adjustmentOptions('const SECOES = [{ get name(){} }]'), []);
  assert.deepEqual(adjustmentOptions(text.slice(0, 80)), []);
});

test('flat sections and named groups omit disabled choices', () => {
  const one = adjustmentOptions("const SECOES=[{n:1,k:'x',nome:'Item',op:[['a','Yes']]}]");
  const two = adjustmentOptions("const SECOES=[['id','Group','notes',[{k:'x',curto:'Item',op:[{nome:'Old',off:true},{nome:'Current'}]}]]]");
  assert.equal(one[0].name, 'Item');
  assert.equal(two[0].choices.length, 1);
  assert.equal(two[0].choices[0].name, 'Current');
});
