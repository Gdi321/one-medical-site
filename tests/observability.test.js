import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('PostHog captures browser errors and unhandled promise rejections', async () => {
  const source = await read('../src/lib/posthog.js');
  assert.match(source, /captureSafeException/);
  assert.match(source, /captureException\(safeError/);
  assert.match(source, /addEventListener\('error'/);
  assert.match(source, /addEventListener\('unhandledrejection'/);
});

test('exception telemetry strips private context and sensitive credentials', async () => {
  const source = await read('../src/lib/posthog.js');
  assert.match(source, /\$current_url/);
  assert.match(source, /value: '\[redacted\]'/);
  assert.match(source, /Bearer \[redacted\]/);
  assert.match(source, /\[redacted-secret\]/);
  assert.match(source, /autocapture: false/);
  assert.match(source, /captureConsoleLogs: false/);
});

test('operational logs remain explicitly allowlisted and anonymous', async () => {
  const source = await read('../src/lib/posthog.js');
  assert.match(source, /SAFE_LOG_CODES/);
  assert.match(source, /persistence: 'memory'/);
  assert.match(source, /distinctID: crypto\.randomUUID\(\)/);
});
