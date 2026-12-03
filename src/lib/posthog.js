import posthog from 'posthog-js';

// Error-only telemetry. No customer identity, interaction capture, pageviews, or session replay.
const projectKey = import.meta.env.VITE_POSTHOG_KEY?.trim();
const apiHost = import.meta.env.VITE_POSTHOG_HOST?.trim() || 'https://us.i.posthog.com';

function scrubStack(value) {
  if (typeof value === 'string') {
    return value
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
      .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, '[redacted-number]')
      .replace(/([?&](?:token|key|code|auth|session|password)=)[^&#\s]*/gi, '$1[redacted]');
  }
  if (Array.isArray(value)) return value.map(scrubStack);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrubStack(item)]));
  }
  return value;
}

if (!projectKey && import.meta.env.DEV) {
  console.error(new Error('VITE_POSTHOG_KEY variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once VITE_POSTHOG_KEY is configured'));
}

if (projectKey) {
  posthog.init(projectKey, {
    api_host: apiHost,
    defaults: '2026-08-30',
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_session_recording: true,
    disable_surveys: true,
    // Keep the anonymous ID in memory only; never write PostHog identity to browser storage.
    persistence: 'memory',
    // A random, anonymous in-memory identity; never derived from account data.
    bootstrap: {
      distinctID: crypto.randomUUID(),
      isIdentifiedID: false,
    },
    before_send: (event) => {
      if (event.event !== '$exception') return event;

      const properties = { ...(event.properties || {}) };
      // Strip browsing context and sensitive exception details, but preserve PostHog's required anonymous distinct_id.
      for (const key of [
        '$current_url', '$pathname', '$referrer', '$initial_current_url',
        '$initial_referrer', '$host', '$screen_name',
      ]) delete properties[key];

      const exceptions = properties.$exception_list;
      if (Array.isArray(exceptions)) {
        properties.$exception_list = exceptions.map((exception) => ({
          type: typeof exception?.type === 'string' ? exception.type : 'Error',
          value: '[redacted]',
          ...(exception?.stacktrace ? { stacktrace: scrubStack(exception.stacktrace) } : {}),
        }));
      }
      return { ...event, properties };
    },
  });
}
