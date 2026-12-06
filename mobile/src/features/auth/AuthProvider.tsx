import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { setUnauthorizedHandler } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';

interface AuthContextValue {
  /** undefined while the stored session is being read. */
  session: Session | null | undefined;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Clear cached server state after the router has moved to the auth stack, so
 * screens that are unmounting never render without their data.
 */
function clearCacheSoon() {
  setTimeout(() => queryClient.clear(), 750);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (mounted) setSession(data.session ?? null);
      })
      .catch(() => {
        if (mounted) setSession(null);
      });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next ?? null);
      if (!next) clearCacheSoon();
    });
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const signOut = useCallback(async () => {
    try {
      await supabase.auth.signOut();
    } catch {
      // Offline: still clear the local session.
      await supabase.auth.signOut({ scope: 'local' });
    }
    clearCacheSoon();
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setSession(null);
      clearCacheSoon();
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const value = useMemo(() => ({ session, signOut }), [session, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
