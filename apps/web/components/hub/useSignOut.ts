'use client';

import { useRouter } from 'next/navigation';
import { createSupabaseBrowser } from '@/lib/supabase-browser';

export function useSignOut() {
  const router = useRouter();
  return async () => { await createSupabaseBrowser().auth.signOut(); router.push('/login'); };
}
