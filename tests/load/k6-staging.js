import http from 'k6/http';
import { check, sleep } from 'k6';

const baseUrl = __ENV.STAGING_URL;
const bypassSecret = __ENV.VERCEL_AUTOMATION_BYPASS_SECRET;

if (!baseUrl || !baseUrl.startsWith('https://one-medical-site-git-staging-')) {
  throw new Error('STAGING_URL must be the dedicated One Medical staging alias.');
}

const headers = bypassSecret
  ? { 'x-vercel-protection-bypass': bypassSecret }
  : {};

export const options = {
  discardResponseBodies: true,
  stages: [
    { duration: '30s', target: 100 },
    { duration: '30s', target: 250 },
    { duration: '30s', target: 500 },
    { duration: '60s', target: 1000 },
    { duration: '15s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<2000'],
  },
};

export default function () {
  const response = http.get(baseUrl, {
    headers,
    tags: { test_type: 'staging_static_homepage' },
    redirects: 5,
    timeout: '15s',
  });

  check(response, {
    'homepage returns HTTP 200': (r) => r.status === 200,
    'homepage responds as HTML': (r) =>
      String(r.headers['Content-Type'] || '').toLowerCase().includes('text/html'),
  });

  // One read-only homepage request per virtual user every 10 seconds.
  // No login, Supabase API, order, inventory, or write operation is exercised.
  sleep(10);
}

export function handleSummary(data) {
  return {
    'load-test-summary.json': JSON.stringify(data, null, 2),
  };
}
