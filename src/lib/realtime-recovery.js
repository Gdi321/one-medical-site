export function createRealtimeRecoveryState() {
  return { connected: false, needsResync: false };
}

export function shouldResyncAfterRealtimeStatus(state, status) {
  if (status === 'SUBSCRIBED') {
    const shouldResync = state.connected && state.needsResync;
    state.connected = true;
    state.needsResync = false;
    return shouldResync;
  }
  if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status) && state.connected) {
    state.needsResync = true;
  }
  return false;
}
