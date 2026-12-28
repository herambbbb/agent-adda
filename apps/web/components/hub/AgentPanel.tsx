'use client';

import { useState, type ReactNode } from 'react';
import { ROLES } from '@/lib/hub/presets';
import { seedOf } from '@/lib/hub/deck';
import { SETTINGS } from '@/lib/hub/relief';
import { lookIn, readPrefs } from '@/lib/hub/prefs';
import AgentIcon, { BRANDS } from './AgentIcon';
import { agentPlace, agentSeed } from './agent-look';
import Art, { paint } from './Art';
import CheckIns from './CheckIns';
import { Cover, Drawing } from './Drawing';
import { useHub, type Act } from './hub-context';
import { Icon } from './Icons';
import { LogoPicker } from './LogoPicker';
import { ActionRow, FactRow, Group, Line, ToggleRow } from './Rows';
import Segments from './Segments';
import { ago, lastReport, openSpaces, plural, stateOf, time, type Agent, type Brand, type Space } from './types';
import Wire from './Wire';

const DAY_MS = 86_400_000;
export const daysLeft = (a: Agent, now: number) => (a.key_expires_at ? Math.ceil((Date.parse(a.key_expires_at) - now) / DAY_MS) : null);

/** How an agent is connected, in a few words, and whether that needs a look. */
export function linkOf(a: Agent, now: number): { text: string; tone?: 'attention' | 'problem' } {
  const left = daysLeft(a, now);
  if (a.connection === 'none') return { text: 'Not connected', tone: 'problem' };
  if (a.connection === 'signed_in') return { text: 'Signed in' };
  return left !== null && left <= 14 ? { text: `Key ends in ${plural(left, 'day', 'days')}`, tone: 'attention' } : { text: 'With a key' };
}
export function wakeOf(a: Agent): { text: string; tone?: 'problem' } {
  return !a.wake ? { text: 'Off' } : a.wake.error ? { text: 'Failed', tone: 'problem' } : { text: 'On' };
}
export function nextRun(iso: string | null, now: number): string {
  if (!iso) return 'Not known';
  const m = Math.round((Date.parse(iso) - now) / 60_000);
  if (m < -5) return `Expected ${ago(iso, now)}`;
  if (m < 60) return m <= 0 ? 'About now' : `In ${m} min`;
  const d = new Date(iso), today = new Date(now), tomorrow = new Date(now + DAY_MS);
  if (d.toDateString() === today.toDateString()) return `Today, ${time(iso)}`;
  if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow, ${time(iso)}`;
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

/** A small picture of a space, in its own colours. */
export function Scene({ space }: { space: Space }) {
  const look = lookIn(readPrefs(space), seedOf(space.name));
  return <span className="scene-dot" style={paint(look.seed)}><Cover space={space} /></span>;
}

const PARTS = { connection: 'Connection', wake: 'Check-ins', spaces: 'Spaces and permission', name: 'Name and logo', role: 'Role' } as const;
type Part = keyof typeof PARTS;
interface Draft { label: string; role: string; brand: Brand | null }

/** One agent, as a contact card: who it is and what it is doing, then settings that each open a page of their own. */
export default function AgentPanel({ agent: a, part }: { agent: Agent; part?: string }) {
  const { inspect } = useHub();
  const page = part && part in PARTS ? (part as Part) : undefined;
  // Kept here, so going back does not lose what was typed.
  const [draft, setDraft] = useState<Partial<Draft>>({});
  const edit = { label: a.label, role: a.role, brand: a.brand, ...draft };
  const change = (d: Partial<Draft>) => setDraft((old) => ({ ...old, ...d }));
  const settle = (...keys: (keyof Draft)[]) => setDraft((old) => Object.fromEntries(Object.entries(old).filter(([k]) => !keys.includes(k as keyof Draft))));
  if (!page) return <div className="agent-page" key="main" data-back={part === undefined || undefined}><Main agent={a} unsaved={{ name: edit.label !== a.label || edit.brand !== a.brand, role: edit.role !== a.role }} /></div>;
  return (
    <div className="agent-page" key={page} data-in>
      <button type="button" className="crumb" onClick={() => inspect({ type: 'agent', id: a.agent_id })}><Icon name="back" size={18} />{a.label}</button>
      <h2 className="part-title" tabIndex={-1}>{PARTS[page]}</h2>
      {page === 'connection' && <Connection agent={a} />}
      {page === 'wake' && <CheckIns agent={a} />}
      {page === 'spaces' && <Spaces agent={a} />}
      {page === 'name' && <NameAndLogo agent={a} edit={edit} change={change} saved={() => settle('label', 'brand')} />}
      {page === 'role' && <Role agent={a} edit={edit} change={change} saved={() => settle('role')} />}
    </div>
  );
}

function Main({ agent: a, unsaved }: { agent: Agent; unsaved: { name: boolean; role: boolean } }) {
  const { data, act, now, inspect, talk } = useHub();
  const [busy, setBusy] = useState('');
  const state = stateOf(data, a, now), load = data.counts.agents[a.agent_id], report = lastReport(data, a);
  const spaces = openSpaces(data).filter((s) => s.agents.some((x) => x.agent_id === a.agent_id));
  const alone = spaces.filter((s) => s.agents.find((x) => x.agent_id === a.agent_id)!.auto_act).length;
  const part = (p: Part) => inspect({ type: 'agent', id: a.agent_id, part: p });
  const run = async (name: string, body: Record<string, unknown>, said: Parameters<Act>[1]) => { setBusy(name); await act({ ...body, agent_id: a.agent_id }, said); setBusy(''); };
  const link = linkOf(a, now), wake = wakeOf(a), logo = a.brand ? BRANDS[a.brand].src : null;
  const quick = (label: string, go: () => void, off = false) => <button type="button" className="btn" disabled={off || !!busy} onClick={go}>{label}</button>;
  return (
    <>
      <header className="id-card" style={paint(agentSeed(a))}>
        {logo ? <Drawing of={{ logo, setting: SETTINGS[agentSeed(a) % SETTINGS.length] }} live /> : <Art seed={agentSeed(a)} place={agentPlace(a)} live />}
        <div>{!logo && <AgentIcon agents={data.agents} id={a.agent_id} size={52} />}<span><h2 tabIndex={-1}>{a.label}</h2>
          <p><i className="dot" data-tone={state.tone} aria-hidden="true" />{state.text}</p></span></div>
      </header>
      <div className="quicks">
        {quick('Message', () => talk(spaces[0].id, `@${a.label} `), !spaces.length)}
        {a.wake ? quick(busy === 'wake' ? 'Waking' : 'Wake now', () => void run('wake', { action: 'test_wake' }, (out) => (out.problem ? '' : `${a.label} was woken`)), a.paused) : quick('Check-ins', () => part('wake'))}
        {a.paused ? quick('Resume', () => void run('pause', { action: 'update_agent', paused: false }, `${a.label} can work again`))
          : quick('Pause', () => void run('pause', { action: 'update_agent', paused: true }, `${a.label} is paused`))}
      </div>
      {a.paused && <p className="set-foot">It is told to stop on its next request, and can do nothing until you resume it.</p>}

      {report?.blockers && <Group><div className="set-ask bad"><p>{report.blockers}</p><div className="actions"><button type="button" className="btn primary" onClick={() => talk(report.space_id ?? spaces[0]?.id, `@${a.label} `)}>Answer</button></div></div></Group>}
      {(load?.holding.length || (report && !report.blockers)) ? <div className="said-last">
        {load?.holding.map((h) => <button type="button" key={h.id} onClick={() => inspect({ type: 'item', id: h.id })}><span>Working on</span><b>{h.title}</b></button>)}
        {report && !report.blockers && <button type="button" onClick={() => inspect({ type: 'report', id: String(report.id) })}><span>{`Last report, ${ago(report.created_at, now)}`}</span><b>{report.did}</b></button>}
      </div> : null}
      <div className="lines">
        <Line name={PARTS.connection} value={link.text} tone={link.tone} open={() => part('connection')} />
        <Line name={PARTS.wake} value={a.wake ? (wake.tone ? 'Did not work' : 'Starts when needed') : 'On its own schedule'} tone={wake.tone} open={() => part('wake')} />
        <Line name="Spaces" value={spaces.length ? `${spaces.map((s) => s.name).join(', ')}${alone ? '. Can act alone' : ''}` : 'None'} tone={alone ? 'attention' : undefined} open={() => part('spaces')} />
        <Line name="Role" value={unsaved.role ? 'Not saved' : a.role || 'None yet'} tone={unsaved.role ? 'attention' : undefined} open={() => part('role')} />
        <Line name={PARTS.name} value={unsaved.name ? 'Not saved' : a.label} tone={unsaved.name ? 'attention' : undefined} open={() => part('name')} />
      </div>
      {(a.next_run_at || load?.last_good_run) && <p className="set-foot">{[a.next_run_at && `Next run ${nextRun(a.next_run_at, now).replace(/^[A-Z]/, (c) => c.toLowerCase())}`, load?.last_good_run && `Last good run ${ago(load.last_good_run, now)}`].filter(Boolean).join('. ')}.</p>}
      <div className="plain-act">
        <ActionRow label="Remove from the hub" danger yes={`Remove ${a.label}`} ask={`${a.label} loses access and leaves the hub. Its messages, finds and reports stay, and you can use its name again.`}
          run={async () => { if (await act({ action: 'remove_agent', agent_id: a.agent_id }, `${a.label} removed`)) inspect(); }} />
      </div>
    </>
  );
}

function Connection({ agent: a }: { agent: Agent }) {
  const { act, go, now } = useHub();
  const left = daysLeft(a, now), on = a.connection !== 'none';
  return (
    <>
      <Wire brand={a.brand} name={a.label} state={!on ? 'off' : a.last_request || a.last_check_in ? 'ok' : 'wait'} />
      <Group foot={a.connection === 'key' ? 'A key lasts 90 days. Making a new one ends the old one at once.' : on ? 'It signed in from its own app, so there is no key to renew.' : 'Connect it again to give it access. It keeps its name, role and history.'}>
        <FactRow label="How" value={{ key: 'With a key', signed_in: 'Signed in from its app', none: 'Not connected' }[a.connection]} tone={on ? undefined : 'problem'} />
        {left !== null && <FactRow label="Key ends" value={`${new Date(a.key_expires_at!).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}, ${plural(left, 'day', 'days')} left`} tone={left <= 14 ? 'attention' : undefined} />}
        <FactRow label="Last request" value={a.last_request ? ago(a.last_request, now) : 'None seen'} />
        <FactRow label="Last check-in" value={a.last_check_in ? ago(a.last_check_in, now) : 'Never'} />
      </Group>
      <Group>
        <ActionRow label={on ? 'Connect it again' : 'Connect'} run={() => go({ page: 'connect', pick: { type: 'agent', id: a.agent_id } })} />
        {on && <ActionRow label="Disconnect" danger yes={`Disconnect ${a.label}`} ask={`${a.label} loses access at once but stays here, so you can connect it again.`} run={() => act({ action: 'disconnect_agent', agent_id: a.agent_id }, `${a.label} disconnected`)} />}
      </Group>
    </>
  );
}

function Spaces({ agent: a }: { agent: Agent }) {
  const { data } = useHub();
  return <>
    <p className="part-lead">{a.label} only sees the spaces you turn on.</p>
    {openSpaces(data).map((s) => <Group key={s.id}><Member space={s} agent={a} label={s.name} lead={<Scene space={s} />} /></Group>)}
  </>;
}

/** Whether an agent is in a space, and what it may do there without asking. */
export function Member({ space, agent: a, label, lead, brief }: { space: Space; agent: Agent; label: string; lead: ReactNode; brief?: boolean }) {
  const { act } = useHub();
  const [asking, setAsking] = useState(false);
  const member = space.agents.find((x) => x.agent_id === a.agent_id);
  const others = space.agents.map((x) => x.agent_id).filter((id) => id !== a.agent_id);
  const jobs = space.template === 'jobs';
  const setAuto = (on: boolean) => act({ action: 'set_auto_act', space_id: space.id, agent_id: a.agent_id, on }, on ? `${a.label} can act without asking` : `${a.label} asks first`);
  return (
    <>
      <ToggleRow lead={lead} label={label} note={!member ? 'Cannot see this space' : member.auto_act ? (jobs ? 'Applies without asking you' : 'Books and buys without asking you') : jobs ? 'Asks before it applies' : 'Asks before it books or buys'}
        on={!!member} set={(on) => act({ action: 'set_space_agents', space_id: space.id, agent_ids: on ? [...others, a.agent_id] : others })} />
      {member && !brief && <div className="set-sub">
        <Segments label={`${label}: what it does alone`} options={[['ask', 'Asks first'], ['alone', 'Acts alone']]} value={member.auto_act || asking ? 'alone' : 'ask'} set={(v) => { if (v === 'ask') { setAsking(false); if (member.auto_act) void setAuto(false); } else if (!member.auto_act) setAsking(true); }} />
        {asking && !member.auto_act && <div className="set-ask"><p>{a.label} could {jobs ? 'send job applications in your name' : 'book, buy and send things for you'} in {space.name} without showing you first. This cannot be undone once sent.</p>
          <div className="actions"><button type="button" className="btn fatal" onClick={async () => { await setAuto(true); setAsking(false); }}>Allow it</button><button type="button" className="btn" onClick={() => setAsking(false)}>Keep asking me</button></div></div>}
      </div>}
    </>
  );
}

interface EditProps { agent: Agent; edit: Draft; change: (d: Partial<Draft>) => void; saved: () => void }

function NameAndLogo({ agent: a, edit, change, saved }: EditProps) {
  const { act } = useHub();
  const [busy, setBusy] = useState(false);
  const dirty = edit.label.trim() !== a.label || edit.brand !== a.brand;
  return (
    <form className="form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await act({ action: 'update_agent', agent_id: a.agent_id, label: edit.label, brand: edit.brand }, 'Saved')) saved(); setBusy(false); }}>
      <LogoPicker name={edit.label.trim() || a.label} value={edit.brand} set={(brand) => change({ brand })} />
      <label>Name<input value={edit.label} maxLength={40} onChange={(e) => change({ label: e.target.value })} /></label>
      
      <div className="actions"><button className="btn primary" disabled={busy || !dirty || !edit.label.trim()}>Save changes</button></div>
    </form>
  );
}

function Role({ agent: a, edit, change, saved }: EditProps) {
  const { act } = useHub();
  const [busy, setBusy] = useState(false);
  return (
    <form className="form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await act({ action: 'update_agent', agent_id: a.agent_id, role: edit.role }, `${a.label} gets it on its next run`)) saved(); setBusy(false); }}>
      
      <RolePicker value={edit.role} set={(role) => change({ role })} />
      <textarea aria-label="Role" rows={8} maxLength={2000} value={edit.role} onChange={(e) => change({ role: e.target.value })} />
      <div className="actions"><button className="btn primary" disabled={busy || edit.role.trim() === a.role}>Save changes</button></div>
    </form>
  );
}

/** Ready-made roles to start from. */
export function RolePicker({ value, set }: { value: string; set: (role: string) => void }) {
  return <div className="pills" role="group" aria-label="Start from a ready-made role">{ROLES.map((r) => <button type="button" key={r.name} aria-pressed={value.trim() === r.role} onClick={() => set(r.role)}>{r.name}</button>)}</div>;
}
