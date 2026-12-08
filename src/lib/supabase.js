import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
export const isConfigured = Boolean(
  url && key && !url.includes('YOUR_PROJECT_REF') && !key.includes('YOUR_SUPABASE'),
);

// Browser-safe publishable/anon key only. Never place service_role here.
export const supabase = isConfigured
  ? createClient(url, key, {
      auth: {
        flowType: 'pkce',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function requireSupabase() {
  if (!supabase)
    throw new Error('الاتصال بقاعدة البيانات غير مُعد. أضف إعدادات Supabase في .env.local.');
  return supabase;
}
