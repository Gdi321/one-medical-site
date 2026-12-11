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
  assert.match(
    migration,
    /create or replace function public\.set_staff_permissions[\s\S]*?current_profile_role\(\) is distinct from 'owner'/i,
  );
});

test('Auth redirects are scoped to the live site and local development, with email confirmation enabled', async () => {
  const config = await text('../supabase/config.toml');
  const client = await text('../src/lib/supabase.js');
  assert.match(config, /site_url = "https:\/\/one-medical-site\.vercel\.app"/);
  assert.match(
    config,
    /additional_redirect_urls = \["http:\/\/localhost:5173", "http:\/\/127\.0\.0\.1:5173"\]/,
  );
  assert.match(config, /enable_confirmations = true/);
  assert.match(config, /enable_anonymous_sign_ins = false/);
  assert.match(client, /flowType: 'pkce'/);
});

test('customer auth supports email confirmation and Google/Facebook OAuth without self-approval', async () => {
  const source = await text('../src/main.js');
  const api = await text('../src/lib/api.js');
  const migration = await text(
    '../supabase/migrations/20261204140000_customer_auth_onboarding.sql',
  );
  assert.match(source, /data-action="oauth-signin" data-provider="google"/);
  assert.match(source, /data-action="oauth-signin" data-provider="facebook"/);
  assert.match(source, /data-action="customer-onboarding-submit"/);
  assert.match(api, /auth\.signInWithOAuth\([\s\S]*provider/);
  assert.match(api, /emailRedirectTo:/);
  assert.match(api, /AUTH_REDIRECT_URL/);
  assert.match(migration, /role = 'customer'/);
  assert.match(
    migration,
    /grant execute on function public\.complete_customer_profile[\s\S]*to authenticated/i,
  );
  assert.doesNotMatch(migration, /business_verified/i);
});

test('admin assistant requires section access and explicit action confirmation', async () => {
  const source = await text('../src/main.js');
  const action = await text('../api/ai/admin-action.js');
  assert.match(source, /data-action="ai-confirm"/);
  assert.match(source, /window\.confirm\(/);
  assert.match(source, /fetch\('\/api\/ai\/admin-action'/);
  assert.match(action, /current_profile_has_permission|staff_permissions/);
  assert.match(action, /Bearer/);
  assert.doesNotMatch(action, /service_role/i);
});
