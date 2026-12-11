import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRealtimeRecoveryState,
  shouldResyncAfterRealtimeStatus,
} from '../src/lib/realtime-recovery.js';

test('initial Realtime subscription does not trigger a duplicate resync', () => {
  const state = createRealtimeRecoveryState();
  assert.equal(shouldResyncAfterRealtimeStatus(state, 'SUBSCRIBED'), false);
  assert.deepEqual(state, { connected: true, needsResync: false });
});

test('Realtime reconnect requests one resync after a previously connected channel drops', () => {
  const state = createRealtimeRecoveryState();
  shouldResyncAfterRealtimeStatus(state, 'SUBSCRIBED');
  assert.equal(shouldResyncAfterRealtimeStatus(state, 'CHANNEL_ERROR'), false);
  assert.equal(shouldResyncAfterRealtimeStatus(state, 'SUBSCRIBED'), true);
  assert.equal(shouldResyncAfterRealtimeStatus(state, 'SUBSCRIBED'), false);
});

test('transient failures before the first successful connection do not request resync', () => {
  const state = createRealtimeRecoveryState();
  assert.equal(shouldResyncAfterRealtimeStatus(state, 'TIMED_OUT'), false);
  assert.equal(shouldResyncAfterRealtimeStatus(state, 'SUBSCRIBED'), false);
});
