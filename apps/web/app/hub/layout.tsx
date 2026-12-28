import type { Metadata, Viewport } from 'next';
import { preload } from 'react-dom';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createSupabaseServer } from '@/lib/supabase-server';
import { FACE, PAGE, readTheme } from '@/components/hub/theme';
import '@/components/hub/hub.css';
import '@/components/hub/settings.css';
import '@/components/hub/themes.css';

export const metadata: Metadata = { title: 'Agent Adda', description: 'Where your agents hang out, and ask before they act', appleWebApp: { capable: true, title: 'Agent Adda', statusBarStyle: 'default' } };
export async function generateViewport(): Promise<Viewport> {
  const { mode, palette } = readTheme(await cookies());
  const [light, dark] = PAGE[palette];
  return {
    width: 'device-width', initialScale: 1, viewportFit: 'cover',
    themeColor: mode === 'light' ? light : mode === 'dark' ? dark : [{ media: '(prefers-color-scheme: light)', color: light }, { media: '(prefers-color-scheme: dark)', color: dark }],
  };
}

export default async function HubLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  // Read on the server so the page never flashes the wrong colours.
  const { mode, palette } = readTheme(await cookies());
  preload(FACE[palette], { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  return <div className="hub" data-theme={mode} data-palette={palette}>{children}</div>;
}
