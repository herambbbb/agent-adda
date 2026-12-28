import { cookies } from 'next/headers';
import HubApp from '@/components/hub/HubApp';
import { readTheme } from '@/components/hub/theme';

export default async function HubPage() {
  return <HubApp theme={readTheme(await cookies())} />;
}
