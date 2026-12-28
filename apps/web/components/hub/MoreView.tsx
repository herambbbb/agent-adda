'use client';

import { seedOf } from '@/lib/hub/deck';
import { lookIn, readPrefs } from '@/lib/hub/prefs';
import { useSignOut } from './useSignOut';
import { paint } from './Art';
import { Cover, Drawing } from './Drawing';
import { useHub } from './hub-context';
import { ActionRow } from './Rows';
import ThemeSwitch from './ThemeSwitch';
import type { Theme } from './theme';
import { liveAgents, plural, stateOf, type Space } from './types';

/** On a phone, everything that is not one of the first three tabs. */
export default function MoreView({ theme, spaces, unread }: { theme: Theme; spaces: Space[]; unread: (id: string) => number }) {
  const { data, go, now, space, sample } = useHub();
  const signOut = useSignOut();
  const ideas = data.lessons.filter((l) => l.status === 'proposed').length, waiting = data.waiting.length, agents = liveAgents(data);
  const stuck = agents.filter((a) => stateOf(data, a, now).tone === 'problem').map((a) => a.label);
  return (
    <div className="pane agent-page">
      <ul className="shelf" aria-label="Spaces">
        {spaces.map((s) => {
          const look = lookIn(readPrefs(s), seedOf(s.name)), fresh = unread(s.id);
          return <li key={s.id}><button className="poster" aria-current={s.id === space?.id ? 'true' : undefined} style={paint(look.seed)} onClick={() => go({ space: s.id, page: 'home' })}>
            <Cover space={s} /><span className="poster-words"><b>{s.name}</b><span className="poster-note">{fresh ? plural(fresh, 'new message', 'new messages') : s.id === space?.id ? 'Open now' : 'Nothing new'}</span></span></button></li>;
        })}
        <li><button className="poster blank" style={paint(10)} onClick={() => go({ page: 'new-space' })}><Drawing of={{ q: 'tent' }} /><span className="poster-words"><b>New space</b><span className="poster-note">For anything</span></span></button></li>
      </ul>
      <nav className="doors" aria-label="Your hub">
        <button type="button" onClick={() => go({ page: 'agents' })}><b>Agents</b><span className={waiting || stuck.length ? 's-problem' : undefined}>{waiting ? `${waiting} waiting to join` : stuck.length === 1 ? `${stuck[0]} is stuck` : stuck.length ? `${stuck.length} are stuck` : plural(agents.length, 'agent', 'agents')}</span></button>
        <button type="button" onClick={() => go({ page: 'playbook' })}><b>Playbook</b><span className={ideas ? 's-attention' : undefined}>{ideas ? plural(ideas, 'new idea', 'new ideas') : data.profile ? 'Profile, rules, lessons' : 'Tell them about you'}</span></button>
        {space && <button type="button" onClick={() => go({ page: 'settings' })}><b>This space</b><span>{space.name}</span></button>}
        <button type="button" onClick={() => go({ page: 'help' })}><b>Help</b><span>Short answers</span></button>
      </nav>
      <ThemeSwitch initial={theme} />
      {!sample && <div className="plain-act"><ActionRow label="Sign out" danger run={signOut} /></div>}
    </div>
  );
}
