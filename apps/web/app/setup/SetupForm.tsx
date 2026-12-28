'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { HubMark } from '@/components/hub/Pixels';
import { createSupabaseBrowser } from '@/lib/supabase-browser';

export default function SetupForm({ shortest }: { shortest: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function make(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { code, email, password } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    setBusy(true);
    setProblem('');
    try {
      const res = await fetch('/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, email, password }) });
      if (res.ok) {
        const { error } = await createSupabaseBrowser().auth.signInWithPassword({ email: email.trim(), password });
        return router.push(error ? '/login' : '/hub');
      }
      setProblem((await res.json().catch(() => null))?.error ?? 'That did not work. Try again.');
    } catch {
      setProblem('No connection. Check your internet and try again.');
    }
    setBusy(false);
  }

  return (
    <div className="hub hub-login">
      <form onSubmit={make}>
        <HubMark size={84} /><h1>Make this hub yours</h1>
        <p>You are the first one here. Choose how you will sign in.</p>
        <input type="password" name="code" aria-label="Setup code" placeholder="Setup code" autoComplete="off" required />
        <input type="email" name="email" aria-label="Email" placeholder="Email" autoComplete="username" required />
        <input type="password" name="password" aria-label="New password" placeholder={`New password, ${shortest} characters or more`} autoComplete="new-password" minLength={shortest} maxLength={72} required />
        {problem && <p className="warn" role="alert">{problem}</p>}
        <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Setting up' : 'Set up'}</button>
        <p className="hint">The setup code is <code>SETUP_CODE</code> in your app&rsquo;s settings.</p>
      </form>
    </div>
  );
}
