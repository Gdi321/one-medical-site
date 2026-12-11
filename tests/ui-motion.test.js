import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const motion = readFileSync(new URL('../src/ui-motion.css', import.meta.url), 'utf8');
const entry = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.match(entry, /ui-motion\.css/, 'motion stylesheet is loaded by the app');
assert.match(motion, /prefers-reduced-motion:\s*reduce/, 'reduced-motion preference is respected');
assert.match(motion, /\.toast\.show/, 'toast feedback has an entrance animation');
assert.match(motion, /\.loading-state/, 'loading feedback has an entrance animation');
assert.match(
  motion,
  /\.product-review-choice:has\(input:checked\)/,
  'review rating selection has feedback',
);
assert.match(motion, /:active:not\(:disabled\)/, 'interactive controls have press feedback');
console.log('UI motion tests passed');
