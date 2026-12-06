import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import Storage from '@/lib/kv';

import { env } from './env';

/**
 * Supabase is used only for authentication (email one-time codes). All data goes
 * through the FitCraft API. The session is persisted in SQLite-backed key-value
 * storage, which has no size limit (unlike SecureStore's 2 KB guidance).
 */
/**
 * Session reads and writes run one at a time. Supabase can write several keys at
 * once (session, refresh), and overlapping SQLite transactions on the key-value
 * store end in "cannot commit - no transaction is active".
 */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

export const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey, {
  auth: {
    storage: {
      getItem: (key: string) => serial(() => Storage.getItem(key)),
      setItem: (key: string, value: string) => serial(() => Storage.setItem(key, value)),
      removeItem: (key: string) => serial(() => Storage.removeItem(key)),
    },
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Only refresh tokens while the app is in the foreground (Supabase guidance).
AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    void supabase.auth.startAutoRefresh();
  } else {
    void supabase.auth.stopAutoRefresh();
  }
});

/** Current access token, or null when signed out. */
export async function getAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}
