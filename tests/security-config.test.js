import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const text = async (relativePath) => readFile(new URL(relativePath, import.meta.url), 'utf8');
function luminance(hex) {
  const channels = hex.match(/[a-f\d]{2}/gi).map((value) => Number.parseInt(value, 16) / 255);
  const linear = channels.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
function contrastRatio(first, second) {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

test('Vercel responses include defensive browser security headers', async () => {
  const config = JSON.parse(await text('../vercel.json'));
  const headers = config.headers[0].headers;
  const values = Object.fromEntries(headers.map(({ key, value }) => [key.toLowerCase(), value]));
  const csp = values['content-security-policy'];
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.ok(csp.includes('script-src') && csp.includes('https://challenges.cloudflare.com'));
  assert.ok(csp.includes('frame-src') && csp.includes('https://challenges.cloudflare.com'));
  assert.ok(csp.includes('connect-src') && csp.includes('https://challenges.cloudflare.com'));
  const scriptSource = csp.match(/(?:^|;)\s*script-src\s+([^;]+)/)?.[1]?.split(/\s+/) || [];
  assert.ok(!scriptSource.includes("'unsafe-eval'"), 'general JavaScript eval stays disabled');
  assert.equal(
    values['permissions-policy'].includes('microphone=(self)'),
    true,
    'same-origin voice dictation remains permitted',
  );
  assert.equal(
    values['permissions-policy'].includes('microphone=()'),
    false,
    'microphone is not globally disabled',
  );
  assert.equal(values['x-content-type-options'], 'nosniff');
  assert.equal(values['x-frame-options'], 'DENY');
  assert.match(values['strict-transport-security'], /max-age=31536000/);
});

test('browser logs use an explicit allowlist and never autocapture console output', async () => {
  const source = await text('../src/lib/posthog.js');
  assert.match(source, /captureConsoleLogs:\s*false/);
  assert.match(source, /const SAFE_LOG_CODES = Object\.freeze/);
  assert.match(
    source,
    /if \(!projectKey \|\| !level \|\| typeof posthog\.captureLog !== 'function'\)/,
  );
  assert.match(source, /maxLogsPerInterval:\s*20/);
  assert.doesNotMatch(source, /captureConsoleLogs:\s*true/);
});

test('white labels keep readable contrast on blue buttons and discount badges', async () => {
  const css = await text('../src/style.css');
  const primaryBackgrounds = [
    ...css.matchAll(/\.button-primary\s*\{\s*color:\s*#fff;\s*background:\s*(#[a-f\d]{6})/gi),
  ];
  const discount = css.match(/\.discount-tag\s*\{\s*color:\s*#fff;\s*background:\s*(#[a-f\d]{6})/i);
  assert.ok(
    primaryBackgrounds.length && discount,
    'primary and discount colors are explicitly paired with white labels',
  );
  assert.ok(contrastRatio('#ffffff', primaryBackgrounds.at(-1)[1]) >= 4.5);
  assert.ok(contrastRatio('#ffffff', discount[1]) >= 4.5);
});

test('browser source does not define or embed a Supabase service role secret', async () => {
  const sources = await Promise.all([
    text('../src/lib/supabase.js'),
    text('../src/lib/api.js'),
    text('../src/main.js'),
  ]);
  const browserCode = sources.join('\n');
  assert.doesNotMatch(
    browserCode,
    /VITE_SUPABASE_SECRET_KEY\s*=|service_role\s*[:=]\s*['"]eyJ/i,
  );
  assert.match(browserCode, /VITE_SUPABASE_ANON_KEY/);
});

test('database migration restricts order counters and inventory audit actions', async () => {
  const migration = await text(
    '../supabase/migrations/202611050001_delivery_and_company_assets.sql',
  );
  const api = await text('../src/lib/api.js');
  assert.match(migration, /alter table public\.order_submission_limits enable row level security/i);
  assert.match(
    migration,
    /revoke all on table public\.order_submission_limits from public, anon, authenticated/i,
  );
  assert.match(
    migration,
    /create or replace function public\.admin_adjust_inventory\([\s\S]*?current_profile_has_permission\('products\.manage'\)/i,
  );
  assert.match(
    migration,
    /grant execute on function public\.admin_adjust_inventory\(uuid, integer, text\) to authenticated/i,
  );
  assert.match(migration, /new\.delivery_fee := coalesce\(v_pharmacy_fee, 0\)/i);
  assert.match(
    migration,
    /else\s+new\.delivery_fee := 0;\s+new\.delivery_mode := 'pickup';\s+new\.address := 'استلام من مقر الشركة'/i,
  );
  assert.match(api, /rpc\('admin_adjust_inventory'/i);
});

test('guest order protection uses paired Turnstile keys and a server-side challenge', async () => {
  const route = await text('../api/orders/submit.js');
  const main = await text('../src/main.js');
  assert.ok(route.includes('TURNSTILE_SECRET_KEY'));
  assert.ok(route.includes('https://challenges.cloudflare.com/turnstile/v0/siteverify'));
  assert.ok(route.includes('Boolean(siteKey) !== Boolean(secret)'));
  assert.ok(main.includes('VITE_TURNSTILE_SITE_KEY'));
  assert.ok(main.includes('order-turnstile'));
});

test('orders are submitted through the server-side pricing function', async () => {
  const migration = await text(
    '../supabase/migrations/202611050001_delivery_and_company_assets.sql',
  );
  const api = await text('../src/lib/api.js');
  const route = await text('../api/orders/submit.js');
  assert.match(
    migration,
    /create or replace function public\.submit_customer_order\(p_order jsonb\)[\s\S]*?v_unit_price := v_product\.discount_price/i,
  );
  assert.match(migration, /v_order_attempts > 6/i);
  assert.match(api, /fetch\('\/api\/orders\/submit'/i);
  assert.match(route, /rest\/v1\/rpc\/submit_customer_order_from_server/i);
  assert.match(route, /SUPABASE_SECRET_KEY/);
  assert.match(route, /apikey: secretKey/);
  assert.doesNotMatch(route, /Authorization: 'Bearer ' \+ secretKey/);
  assert.match(route, /p_customer_id: userId/);
  assert.doesNotMatch(route, /Authorization: 'Bearer ' \+ \(bearerToken \|\| anonKey\)/);
});

test('staff access request SECURITY DEFINER RPC is limited to authenticated users', async () => {
  const migration = await text(
    '../supabase/migrations/20261208214000_restrict_staff_access_request_rpc.sql',
  );
  assert.ok(
    migration.includes(
      'revoke execute on function public.submit_staff_access_request(text) from public, anon;',
    ),
  );
  assert.ok(
    migration.includes(
      'grant execute on function public.submit_staff_access_request(text) to authenticated;',
    ),
  );
});

test('server-only migration closes direct order RPC execution and image Storage writes', async () => {
  const migration = await text(
    '../supabase/migrations/20261208230000_secure_order_and_image_uploads.sql',
  );
  assert.match(
    migration,
    /revoke execute on function public\.submit_customer_order\(jsonb\)\s+from public, anon, authenticated, service_role/i,
  );
  assert.match(
    migration,
    /grant execute on function public\.submit_customer_order_from_server\(jsonb, uuid\)\s+to service_role/i,
  );
  assert.match(migration, /request\.jwt\.claim\.role/);
  assert.match(migration, /request\.jwt\.claim\.sub/);
  assert.match(migration, /drop policy if exists product_images_staff_upload/i);
  assert.match(migration, /drop policy if exists company_images_manager_upload/i);
  assert.match(migration, /drop policy if exists profile_avatars_insert_own/i);
});

test('browser image uploads are routed through a server-side decoder and WebP re-encoder', async () => {
  const api = await text('../src/lib/api.js');
  const main = await text('../src/main.js');
  const route = await text('../api/uploads/image.js');
  assert.match(api, /fetch\('\/api\/uploads\/image\?bucket='/);
  assert.match(api, /uploadProfileAvatar/);
  assert.match(main, /uploadProfileAvatar\(file\)/);
  assert.match(route, /loadImage\(input\)/);
  assert.match(route, /canvas\.encode\('webp', 82\)/);
  assert.match(route, /SUPABASE_SECRET_KEY/);
  assert.doesNotMatch(main, /from\('profile-avatars'\)[\s\S]*?\.upload\(/);
});
