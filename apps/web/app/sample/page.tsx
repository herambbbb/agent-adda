import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import HubApp from '@/components/hub/HubApp';
import { readTheme } from '@/components/hub/theme';
import '@/components/hub/hub.css';
import '@/components/hub/settings.css';
import '@/components/hub/themes.css';

export { generateViewport } from '../hub/layout';
export const metadata: Metadata = { title: 'Agent Adda, a sample', description: 'A made-up hub to look around in' };

/** Open to everyone. Everything in it is made up and stays in the browser. */
export default async function SamplePage() {
  const theme = readTheme(await cookies());
  return (
    <div className="hub" data-theme={theme.mode} data-palette={theme.palette}>
      <p className="sample-bar"><span><b>Sample.</b> All made up, nothing is saved.</span><a href="/hub">Leave</a></p>
      <HubApp theme={theme} sample />
    </div>
  );
}
