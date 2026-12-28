import type { ReactNode } from 'react';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Creature } from '@/components/hub/Pixels';
import { readTheme } from '@/components/hub/theme';
import { validateAuthorizeRequest, type AuthorizeRequest } from '@/lib/oauth-request';
import { describeRedirectTarget } from '@/lib/oauth-server';
import { isOwner } from '@/lib/owner';
import { createSupabaseServer } from '@/lib/supabase-server';
import '@/components/hub/hub.css';
import '@/components/hub/settings.css';
import '@/components/hub/themes.css';

export const dynamic = 'force-dynamic';

const READS = 'Read the chats, lists, rules and playbook of its spaces';
const WRITES = ['Post messages and reports under its own name', 'Add and update items, and suggest lessons for you to approve'];

async function Sheet({ children }: { children: ReactNode }) {
  const theme = readTheme(await cookies());
  return <main className="hub hub-sheet" data-theme={theme.mode} data-palette={theme.palette}><div className="sheet">{children}</div></main>;
}
const Stop = ({ title, children }: { title: string; children: ReactNode }) => <Sheet><h1>{title}</h1><p className="lead">{children}</p></Sheet>;

/** Where the key would go. An app's name proves nothing, so this is what the owner should look at. */
function Destination({ address }: { address: string }) {
  const { host, verified, loopback } = describeRedirectTarget(address);
  return (
    <div className="group cell">
      <p className="sub">Access will be sent to</p><p className="host">{host}</p>
      {verified ? <p className="ok">This address belongs to a known app.</p> : (
        <p className="caution" role="alert">
          <strong>Check this address.</strong> {loopback ? 'It says it is a program running on this computer.' : 'Any app can call itself any name.'} Only
          allow it if you started this connection and recognise the address.
        </p>
      )}
    </div>
  );
}

/** Sent back exactly as it came, and checked again when the button is pressed. */
const Carried = ({ asked }: { asked: URLSearchParams }) => [...asked].map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);

function Question({ app, asked, email }: { app: AuthorizeRequest; asked: URLSearchParams; email?: string }) {
  const name = app.clientName || app.clientId;
  return (
    <Sheet>
      <div className="app-icon" aria-hidden="true"><Creature name={name} /></div>
      <h1>Connect “{name}” to Agent Adda?</h1>
      <p className="lead">Signed in as {email}</p>
      <Destination address={app.redirectUri} />
      <div className="group cell">
        <p className="sub">If you allow it, this app can</p>
        <ul className="can">{[READS, ...(app.scope === 'read-write' ? WRITES : [])].map((right) => <li key={right}>{right}</li>)}</ul>
      </div>
      <p className="hint">It becomes its own agent and waits under Agents until you add it to the hub. You can remove it there at any time.</p>
      <form method="POST" action="/api/oauth/authorize/approve">
        <Carried asked={asked} />
        <Link href="/hub" className="btn">Cancel</Link>
        <button type="submit" className="btn primary">Allow</button>
      </form>
    </Sheet>
  );
}

/** An app wants to connect. The owner decides here. */
export default async function ConsentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asked = new URLSearchParams(Object.entries(await searchParams).filter((pair): pair is [string, string] => typeof pair[1] === 'string'));
  const checked = await validateAuthorizeRequest(asked);
  if (!checked.ok) return <Stop title="This request can’t be completed">The app that sent you here asked in a way that does not work. Nothing was shared, and you can close this page.</Stop>;
  const { data: { user } } = await (await createSupabaseServer()).auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/oauth/consent?${asked}`)}`);
  if (!(await isOwner(user.id))) return <Stop title="Owner account needed">Only the owner of this hub can connect an app. You are signed in as {user.email}.</Stop>;
  return <Question app={checked.request} asked={asked} email={user.email} />;
}
