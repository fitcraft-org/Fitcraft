/**
 * Build-time configuration. Expo inlines `process.env.EXPO_PUBLIC_*` when the
 * bundle is built, so these must be referenced with their full literal names.
 */
const apiUrl = process.env.EXPO_PUBLIC_API_URL;
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

const missing = [
  !apiUrl && 'EXPO_PUBLIC_API_URL',
  !supabaseUrl && 'EXPO_PUBLIC_SUPABASE_URL',
  !supabaseAnonKey && 'EXPO_PUBLIC_SUPABASE_ANON_KEY',
].filter((v): v is string => Boolean(v));

export const env = {
  apiUrl: (apiUrl ?? '').replace(/\/+$/, ''),
  supabaseUrl: supabaseUrl ?? 'https://invalid.localhost',
  supabaseAnonKey: supabaseAnonKey ?? 'missing',
  /** Names of required variables that are not set. Shown on a configuration screen. */
  missing,
} as const;
