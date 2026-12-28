'use client';

import { useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { HubMark } from '@/components/hub/Pixels';
import { safeNextPath } from '@/lib/safe-next';
import { createSupabaseBrowser } from '@/lib/supabase-browser';

export default function SignIn() {
  const router = useRouter(), next = useSearchParams().get('next');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setProblem('');
    const { error } = await createSupabaseBrowser().auth.signInWithPassword({ email: String(form.get('email')), password: String(form.get('password')) });
    if (!error) return router.push(safeNextPath(next));
    setProblem(error.message);
    setBusy(false);
  }

  return (
    <div className="hub hub-login">
      <form onSubmit={signIn}>
        <HubMark size={84} /><h1>Agent Adda</h1>
        <input type="email" name="email" aria-label="Email" placeholder="Email" autoComplete="username" required />
        <input type="password" name="password" aria-label="Password" placeholder="Password" autoComplete="current-password" required />
        {problem && <p className="warn" role="alert">{problem}</p>}
        <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Signing in' : 'Sign in'}</button>
      </form>
    </div>
  );
}
