import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.match(
  source,
  /Notification\.requestPermission\(\)/,
  'browser permission is requested only through the explicit toggle flow',
);
assert.match(source, /one-medical-browser-notifications/, 'opt-in preference is stored locally');
assert.match(
  source,
  /document\.visibilityState !== 'hidden'/,
  'browser notifications avoid duplicating visible in-app feedback',
);
assert.match(
  source,
  /data-action="notifications-toggle"/,
  'the account and admin UI expose an actual opt-in control',
);
assert.match(
  source,
  /sendBrowserNotification\s*\(\s*completed \? 'اكتمل طلبك — شاركنا رأيك' : 'تحديث حالة طلبك'/,
  'customers receive browser notices for order status changes',
);
assert.match(
  source,
  /sendBrowserNotification\s*\(\s*'طلب جديد'/,
  'authorized admins receive browser notices for new orders',
);
assert.match(
  source,
  /sendBrowserNotification\s*\(\s*'طلب انضمام جديد'/,
  'owners receive browser notices for staff requests',
);
console.log('Browser notification opt-in tests passed');
