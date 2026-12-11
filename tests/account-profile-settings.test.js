import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const sql = readFileSync(
  new URL('../supabase/migrations/20261207020700_account_profile_settings.sql', import.meta.url),
  'utf8',
);
assert.match(sql, /add column if not exists avatar_path/i);
assert.match(
  sql,
  /create policy profiles_update_own_settings[\s\S]*id = \(select auth\.uid\(\)\)[\s\S]*with check \(id = \(select auth\.uid\(\)\)\)/i,
);
assert.match(
  sql,
  /grant update \(full_name, organization_name, organization_type, phone, avatar_path\)/i,
);
assert.match(
  sql,
  /profile_avatars_insert_own[\s\S]*storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/i,
);
assert.match(sql, /current_profile_has_permission\('users\.manage'\)/i);
assert.doesNotMatch(sql, /grant update on table public\.profiles to authenticated/i);
assert.doesNotMatch(sql, /security definer/i);
console.log('Account settings migration keeps profile permissions and storage paths scoped.');
