import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { canAccessAdminRoute } from '../src/lib/route-access.js';

const text = async (relativePath) => readFile(new URL(relativePath, import.meta.url), 'utf8');

test('admin route requires a matching authenticated owner or staff profile', () => {
  const session = { user: { id: 'account-1' } };
  assert.equal(canAccessAdminRoute(null, { id: 'account-1', role: 'owner' }), false);
  assert.equal(canAccessAdminRoute(session, { id: 'account-1', role: 'customer' }), false);
  assert.equal(canAccessAdminRoute(session, { id: 'account-2', role: 'owner' }), false);
  assert.equal(canAccessAdminRoute(session, { id: 'account-1', role: 'owner' }), true);
  assert.equal(canAccessAdminRoute(session, { id: 'account-1', role: 'staff' }), true);
});

test('admin UI route delegates access checks and reacts to auth changes', async () => {
  const source = await text('../src/main.js');
  assert.match(source, /if \(!canAccessAdminRoute\(session, profile\)\)/);
  assert.match(source, /supabase\.auth\.onAuthStateChange\(handleAuthStateChange\)/);
  assert.match(source, /if \(location\.hash === '#admin'\) void renderAdmin\(\)/);
  assert.match(source, /data-action="admin-login"/);
});

test('role assignment remains server controlled by the Supabase migration', async () => {
  const migration = await text('../supabase/migrations/202610260001_initial_schema.sql');
  assert.match(migration, /role public\.profile_role not null default 'customer'/i);
  assert.match(migration, /alter table public\.profiles enable row level security/i);
  assert.match(migration, /profiles_read_self_or_manager/);
  assert.match(migration, /create or replace function public\.set_staff_permissions[\s\S]*?current_profile_role\(\) is distinct from 'owner'/i);
});

test('Auth redirects are scoped to the live site and local development, with email confirmation enabled', async () => {
  const config = await text('../supabase/config.toml');
  const client = await text('../src/lib/supabase.js');
  assert.match(config, /site_url = "https:\/\/one-medical-site\.vercel\.app"/);
  assert.match(config, /additional_redirect_urls = \["http:\/\/localhost:5173", "http:\/\/127\.0\.0\.1:5173"\]/);
  assert.match(config, /enable_confirmations = true/);
  assert.match(config, /enable_anonymous_sign_ins = false/);
  assert.match(client, /flowType: 'pkce'/);
});


test('customer signup and staff access requests are owner-reviewed', async () => {
  const source = await text('../src/main.js');
  const api = await text('../src/lib/api.js');
  const migration = await text('../supabase/migrations/20261128000100_staff_access_requests.sql');
  assert.match(source, /if \(!d\.open\) d\.showModal\(\)/);
  assert.match(source, /data-mode="signup"/);
  assert.match(source, /if \(authMode === 'signup'\)/);
  assert.match(source, /await requestPhoneSignupOtp\(/);
  assert.match(source, /await verifyPhoneSignupOtp\(/);
  assert.match(source, /data-action="staff-request-submit" type="button"/);
  assert.match(api, /rpc\('submit_staff_access_request'/);
  assert.match(api, /rpc\('review_staff_access_request'/);
  assert.match(migration, /role = 'staff'/);
  assert.match(migration, /current_profile_role\(\) is distinct from 'owner'/);
  assert.match(migration, /status in \('pending','approved','rejected'\)/);
});


test('login uses one email-or-phone identifier and signup uses server-verified OTP before admin approval', async () => {
  const source = await text('../src/main.js');
  const api = await text('../src/lib/api.js');
  const styles = await text('../src/style.css');
  assert.match(source, /name="identifier" type="text"/);
  assert.match(source, /setAuthMode\('login'\)/);
  assert.match(source, /await requestPhoneSignupOtp\(/);
  assert.match(source, /await verifyPhoneSignupOtp\(/);
  assert.match(source, /if \(nextProfile\.role === 'customer' && !nextProfile\.business_verified\)/);
  assert.match(api, /functions\.invoke\('phone-signup-otp'/);
  assert.match(api, /signInWithPassword\(credentials\)/);
  assert.match(styles, /\[hidden\] \{ display: none !important; \}/);
});

test('phone signup OTP lockout is enforced server-side and direct phone signup is blocked', async () => {
  const migration = await text('../supabase/migrations/20261201000100_secure_phone_signup_otp.sql');
  const edge = await text('../supabase/functions/phone-signup-otp/index.ts');
  const config = await text('../supabase/config.toml');
  assert.match(config, /\[functions\.phone-signup-otp\]\s*verify_jwt = false/);
  assert.match(migration, /private\.phone_signup_otps/);
  assert.match(migration, /v_attempts >= 4/);
  assert.match(migration, /interval '10 minutes'/);
  assert.match(migration, /verified_at/);
  assert.match(migration, /Phone signup requires verified SMS OTP/);
  assert.match(edge, /TWILIO_AUTH_TOKEN/);
  assert.match(edge, /auth\.admin\.createUser/);
  assert.match(edge, /check_phone_signup_otp/);
});
