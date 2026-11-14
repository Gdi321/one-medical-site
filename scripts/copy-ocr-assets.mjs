import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(root, 'public', 'ocr');
mkdirSync(output, { recursive: true });

for (const [source, target] of [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
]) {
  copyFileSync(resolve(root, source), resolve(output, target));
}

const notices = [
  ['tesseract.js', 'node_modules/tesseract.js/LICENSE.md'],
  ['tesseract.js-core', 'node_modules/tesseract.js-core/LICENSE'],
].map(([name, path]) => `===== ${name} =====\n${readFileSync(resolve(root, path), 'utf8').trim()}`);
writeFileSync(resolve(output, 'THIRD-PARTY-NOTICES.txt'), `${notices.join('\n\n')}\n`, 'utf8');
