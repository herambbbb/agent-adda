import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { HubMark } from '@/components/hub/Pixels';
import { setupCode, setupState, SHORTEST_CODE, SHORTEST_PASSWORD } from '@/lib/first-owner';
import SetupForm from './SetupForm';
import '@/components/hub/hub.css';
import '@/components/hub/settings.css';
import '@/components/hub/themes.css';

export const dynamic = 'force-dynamic';

const Told = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="hub hub-login"><div className="told"><HubMark size={84} /><h1>{title}</h1>{children}<a className="btn primary" href="/setup">Check again</a></div></div>
);

/** The first visit to a new hub. Gone once it has an owner. */
export default async function SetupPage() {
  const state = await setupState();
  if (state === 'owned') redirect('/login');
  if (state === 'empty') return <Told title="The database is empty"><p>Paste <code>supabase/schema.sql</code> into the SQL editor of your Supabase project and run it once.</p></Told>;
  if (state === 'unknown') return <Told title="No answer from the database"><p>Check the Supabase address and the secret key in your app&rsquo;s settings, then deploy again.</p></Told>;
  if (!setupCode()) return <Told title="Add a setup code"><p>Add <code>SETUP_CODE</code> to your app&rsquo;s settings: any text of {SHORTEST_CODE} characters or more that only you know. Then deploy again. It proves that this hub is yours.</p></Told>;
  return <SetupForm shortest={SHORTEST_PASSWORD} />;
}
