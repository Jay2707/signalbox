import test from 'node:test';
import assert from 'node:assert/strict';
import { csvOf, csvRows, rowName } from '../public/format.js';

test('CSV files become rows, and results become a CSV that a spreadsheet cannot run', () => {
  assert.deepEqual(csvRows('\uFEFFname;note\r\n"Ida ""the lid"" Holm";"one;\r\ntwo"\r\n;\r\n'), [JSON.stringify({ name: 'Ida "the lid" Holm', note: 'one;\ntwo' })]);
  assert.deepEqual(csvRows('first\nsecond, or not\n'), ['first', 'second, or not'], 'a comma in a plain list does not cut a line');
  assert.deepEqual(csvRows('one\ntwo\n\nthree'), ['one', 'two', 'three'], 'a single column has no names');
  assert.equal(rowName('{"a":"x","b":2}'), 'x, 2');
  assert.equal(csvOf([['a', 'say "hi"'], ['=HYPERLINK("x")', null]]), `"a","say ""hi"""\r\n"'=HYPERLINK(""x"")",""`);
});
