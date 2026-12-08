import test from 'node:test';
import assert from 'node:assert/strict';
import { esc } from '../src/lib/html.js';

test('HTML escaping preserves the existing behavior for every HTML-sensitive character', () => {
  assert.equal(esc('& < > " \' /'), '&amp; &lt; &gt; &quot; &#39; /');
});

test('HTML escaping converts values to strings and preserves empty defaults', () => {
  assert.equal(esc('One Medical'), 'One Medical');
  assert.equal(esc(), '');
  assert.equal(esc(42), '42');
  assert.equal(esc(null), 'null');
});
