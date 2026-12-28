import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { setupState } from '@/lib/first-owner';
import SignIn from './SignIn';
import '@/components/hub/hub.css';
import '@/components/hub/settings.css';
import '@/components/hub/themes.css';

export const dynamic = 'force-dynamic';

/** A hub without an owner has nobody to sign in, so it starts with setup. */
export default async function LoginPage() {
  const state = await setupState();
  if (state === 'ready' || state === 'empty') redirect('/setup');
  // The address of the page is only known in the browser, which is why the form waits for it.
  return <Suspense fallback={null}><SignIn /></Suspense>;
}
