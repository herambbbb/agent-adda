'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BRANDS, BrandIcon } from './AgentIcon';
import { RolePicker } from './AgentPanel';
import { useHub, type Setup, type Way } from './hub-context';
import { Icon } from './Icons';
import { BRAND_KEYS, LogoPicker } from './LogoPicker';
import { CopyField } from './Rows';
import Segments from './Segments';
import { ago, liveAgents, openSpaces, type Agent, type Brand, type Space } from './types';
import Wire from './Wire';

/** What each app is known to offer, and nothing it is not. */
const APPS: Record<Brand, { name: string; way: Way; how: string; note?: string; steps?: ReactNode[]; page?: [string, string] }> = {
  claude: { name: 'Claude Duet', way: 'oauth', how: 'Sign in, no key', page: ['Open Claude connectors', 'https://claude.ai/customize/connectors'],
    steps: ['In Claude, open Customize, then Connectors, and choose Add custom connector.'] },
  grok: { name: 'Grok Bot', way: 'mcp', how: 'Uses a key', note: 'Grok Bot stores the key in its own credentials. Do not paste it into a chat.' },
  muse: { name: 'Muse', way: 'mcp', how: 'Uses a key' },
  // Instinct has no MCP support, so it uses web requests.
  instinct: { name: 'Instinct', way: 'web', how: 'Uses a key', note: 'Instinct cannot use MCP, so it sends web requests instead.' },
  chatgpt: { name: 'ChatGPT', way: 'oauth', how: 'Sign in, no key',
    steps: ['In ChatGPT on the web, open Settings, then Apps, then Advanced settings, and turn on Developer mode. Not every plan has it.', 'Choose Create app.'] },
};
const WAYS: Record<Way, { name: string; hint: string }> = {
  oauth: { name: 'Sign in', hint: 'The app opens a page here and you approve it. No key to copy.' },
  mcp: { name: 'Key, with MCP', hint: 'For apps that let you add an MCP server with a header.' },
  web: { name: 'Key, with web requests', hint: 'For agents that cannot use MCP but can send web requests.' },
};

/** Three short screens: which app, how, and a live check that it worked. */
export default function ConnectView() {
  const { data, act, go, place, setup, setSetup } = useHub();
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const agents = liveAgents(data);
  const free = (name: string) => !agents.some((a) => a.label.toLowerCase() === name.toLowerCase());
  const again = agents.find((a) => a.agent_id === place.pick?.id);
  // undefined until something is chosen; null means an app the hub has no logo for.
  const [picked, setPicked] = useState<Brand | null | undefined>();
  const brand = again ? again.brand : picked;
  if (setup) return <div className="pane slim"><LiveSetup setup={setup} origin={origin} agent={agents.find((a) => a.agent_id === setup.agent_id)} close={() => { setSetup(null); go({ page: 'agents', pick: { type: 'agent', id: setup.agent_id } }); }} /></div>;
  const door = data.waiting.map((w) => <Newcomer key={w.agent_id} name={w.name} free={free} spaces={openSpaces(data)} add={async (label, role, logo, space_ids) => {
    if (await act({ action: 'add_connected', agent_id: w.agent_id, label, role, brand: logo, space_ids }, `${label} joined the hub`)) go({ page: 'agents', pick: { type: 'agent', id: w.agent_id } });
  }} />);
  return (
    <div className="pane slim">
      {door}
      {brand === undefined && !again ? (
        <section className="agent-page">
          <p className="part-lead">{door.length ? 'Or connect another one. Which app does it run in?' : 'Which app does it run in?'}</p>
          <div className="apps">
            {BRAND_KEYS.map((b) => <button type="button" key={b} onClick={() => setPicked(b)}><BrandIcon brand={b} letter="" size={56} /><b>{BRANDS[b].name}</b><span className="sub">{APPS[b].how}</span></button>)}
            <button type="button" onClick={() => setPicked(null)}><BrandIcon brand={null} letter="another app" size={56} /><b>Another app</b><span className="sub">Anything with MCP or web access</span></button>
          </div>
        </section>
      ) : <How key={again?.agent_id ?? String(brand)} brand={brand ?? null} again={again} origin={origin} free={free} spaces={openSpaces(data)} back={() => (again ? go({ page: 'agents', pick: { type: 'agent', id: again.agent_id, part: 'connection' } }) : setPicked(undefined))} />}
    </div>
  );
}

function How({ brand, again, origin, free, spaces, back }: { brand: Brand | null; again?: Agent; origin: string; free: (name: string) => boolean; spaces: Space[]; back: () => void }) {
  const { act, setSetup } = useHub();
  const app = brand ? APPS[brand] : undefined;
  // Someone who already has a place here gets a new key; signing in would make a second agent.
  const ways = (['oauth', 'mcp', 'web'] as Way[]).filter((w) => !(again && w === 'oauth') && !(brand === 'instinct' && w !== 'web'));
  const [way, setWay] = useState<Way>(app && ways.includes(app.way) ? app.way : again ? 'mcp' : 'oauth');
  const [label, setLabel] = useState(app?.name && free(app.name) ? app.name : '');
  const [role, setRole] = useState('');
  const [chosen, setChosen] = useState(spaces.slice(0, 1).map((s) => s.id));
  const [busy, setBusy] = useState(false);
  const title = again?.label ?? (brand ? BRANDS[brand].name : 'your agent');
  const taken = !!label.trim() && !free(label.trim());
  async function create() {
    setBusy(true);
    const since = Date.now();
    const out = await act(again ? { action: 'new_key', agent_id: again.agent_id } : { action: 'create_agent', label, role, brand, space_ids: chosen });
    if (out?.key) setSetup({ agent_id: again?.agent_id ?? out.agent_id, name: again?.label ?? label.trim(), key: out.key, way, since });
    setBusy(false);
  }
  return (
    <section className="agent-page" data-in>
      <Wire brand={brand} name={title} letter={again ? title : label.trim() || 'someone new'} state={way === 'oauth' ? 'wait' : 'off'} />
      <div className="part-head"><h2 className="part-title" tabIndex={-1}>Connect {title}</h2><button type="button" className="link" onClick={back}>{again ? 'Cancel' : 'Choose another app'}</button></div>
      {ways.length > 1 && <div className="ways"><Segments label="How it connects" options={ways.map((w) => [w, WAYS[w].name.replace('Key, with ', '').replace(/^\w/, (c) => c.toUpperCase())] as const)} value={way} set={setWay} /><p className="hint">{WAYS[way].hint}{app?.way === way && ' Best for this app.'}</p></div>}
      {app?.note && <p className="callout calmly">{app.note}</p>}
      {way === 'oauth' ? <>
        <ol className="path">
          {(app?.steps ?? ['In the app, add a remote MCP server or a custom connector.']).map((s, i) => <li key={i}><p>{s}</p>{i === 0 && app?.page && <a className="btn" href={app.page[1]} target="_blank" rel="noreferrer">{app.page[0]}<Icon name="link" size={15} /></a>}</li>)}
          <li><p>Paste this address.</p><CopyField label="Connector address" value={`${origin}/mcp`} /></li>
          <li><p>Approve it on the page that opens. Check that it names the app you started from.</p></li>
        </ol>
        <p className="live" role="status"><i className="dot" data-tone="active" aria-hidden="true" />Listening. It shows up here as soon as it signs in.</p>
      </> : again ? <>
        {again.connection !== 'none' && <p className="callout">{again.label} stops working with its current connection as soon as the new key is made.</p>}
        <button className="btn primary big" disabled={busy} onClick={() => void create()}>Create new key</button>
      </> : (
        <form className="form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <label>Name<input value={label} maxLength={40} placeholder="What you want to call it" onChange={(e) => setLabel(e.target.value)} /></label>
          {taken && <p className="bad">You already have an agent with this name. Open that one and connect it again, or use another name.</p>}
          <Duties role={role} setRole={setRole} spaces={spaces} chosen={chosen} setChosen={setChosen} />
          <button className="btn primary big" disabled={busy || taken || !label.trim()}>Create key</button>
        </form>
      )}
    </section>
  );
}

/** What it does and where. Both can wait, so they start folded. */
function Duties({ role, setRole, spaces, chosen, setChosen }: { role: string; setRole: (r: string) => void; spaces: Space[]; chosen: string[]; setChosen: (ids: string[]) => void }) {
  return (
    <>
      <div className="form-part"><b>What will it do?</b><RolePicker value={role} set={setRole} />
        <textarea aria-label="Role" placeholder="Or say it in your own words. You can change it later." rows={3} maxLength={2000} value={role} onChange={(e) => setRole(e.target.value)} /></div>
      {spaces.length > 1 && <div className="form-part" role="group" aria-label="Spaces"><b>Where?</b><div className="pills">
        {spaces.map((s) => <button type="button" key={s.id} aria-pressed={chosen.includes(s.id)} onClick={() => setChosen(chosen.includes(s.id) ? chosen.filter((x) => x !== s.id) : [...chosen, s.id])}>{s.name}</button>)}</div></div>}
    </>
  );
}

/** Signed in, but not let into the hub yet. */
function Newcomer({ name, free, spaces, add }: { name: string; free: (name: string) => boolean; spaces: Space[]; add: (label: string, role: string, brand: Brand | null, spaces: string[]) => Promise<unknown> }) {
  const guess: Brand | null = /claude/i.test(name) ? 'claude' : /meta|muse/i.test(name) ? 'muse' : /grok|x-ai|cursor/i.test(name) ? 'grok' : /openai|chatgpt/i.test(name) ? 'chatgpt' : null;
  const [chosen, setChosen] = useState(spaces.slice(0, 1).map((s) => s.id));
  const [brand, setBrand] = useState<Brand | null>(guess);
  const [label, setLabel] = useState(guess && free(APPS[guess].name) ? APPS[guess].name : '');
  const [role, setRole] = useState('');
  const [busy, setBusy] = useState(false);
  const taken = !!label.trim() && !free(label.trim());
  return (
    <form className="door form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await add(label, role, brand, chosen); setBusy(false); }}>
      <Wire brand={brand} name={label || 'It'} letter={label.trim() || name} state="half" />
      <h2 className="part-title">Add {name}?</h2>
      <p className="part-lead">Give it a name and it can start.</p>
      <LogoPicker name={label.trim() || name} value={brand} set={setBrand} />
      <label>Name<input value={label} maxLength={40} placeholder="What you want to call it" onChange={(e) => setLabel(e.target.value)} /></label>
      {taken && <p className="bad">You already have an agent with this name. Remove that one first, or choose another name.</p>}
      <Duties role={role} setRole={setRole} spaces={spaces} chosen={chosen} setChosen={setChosen} />
      <button className="btn primary big" disabled={busy || taken || !label.trim()}>Add {label.trim() || 'agent'}</button>
    </form>
  );
}

type Form = 'mcp' | 'web' | 'command' | 'file';

/** The key, once, with what to send and whether each step has worked. */
function LiveSetup({ setup, agent, origin, close }: { setup: Setup; agent?: Agent; origin: string; close: () => void }) {
  const { now } = useHub();
  const { name, key, way } = setup;
  const [form, setForm] = useState<Form>(way === 'web' ? 'web' : 'mcp');
  const texts: Record<Form, string> = {
    mcp: `Add a custom MCP server called "agent-hub".
Address: ${origin}/api/mcp (Streamable HTTP)
Header: Authorization: Bearer <the key I give you separately>
Store the key in your secure credentials, never in a message.
Then call check_in and follow what it returns. On every run, start with check_in and end with check_out.`,
    web: `Connect to my agent hub from your own computer with web requests.
POST ${origin}/api/hub
Headers: Content-Type: application/json, and Authorization: Bearer <the key I give you separately>
Body: {"action":"check_in"}
Other actions: post_message {text, space}, add_item {title, space, url, details: {name: value}, score, notes}, find_items {query, stage, space}, claim_item {item_id}, update_item {item_id, stage, note, proposal, release}, submit_job {company, title, url, requisition_id, location, comp, comp_source, experience, posted_on, score, notes, gaps}, propose_lesson {title, lesson, space}, check_out {did, next, blockers, next_run_at, space, learned: {title, lesson}}. space is a name from check_in; leave it out if you are in only one.
Store the key securely, never in a message. On every run, start with check_in, follow owner_instructions, and end with check_out.`,
    command: `claude mcp add --transport http agent-hub ${origin}/api/mcp --header "Authorization: Bearer ${key}"`,
    file: JSON.stringify({ mcpServers: { 'agent-hub': { type: 'http', url: `${origin}/api/mcp`, headers: { Authorization: `Bearer ${key}` } } } }, null, 2),
  };
  const holdsKey = form === 'command' || form === 'file';
  const sheet = useRef<HTMLElement>(null);
  const later = (iso: string | null | undefined) => !!iso && Date.parse(iso) > setup.since;
  const reached = later(agent?.last_request) || later(agent?.last_check_in), checkedIn = later(agent?.last_check_in);
  const slow = !reached && now - setup.since > 3 * 60_000;
  // The key is shown only once, so never leave it off screen.
  useEffect(() => { sheet.current?.scrollIntoView({ block: 'start' }); sheet.current?.focus(); }, [key]);
  return (
    <section ref={sheet} tabIndex={-1} className="agent-page" data-in aria-label={`Connect ${name}`}>
      <Wire brand={agent?.brand ?? null} name={name} state={checkedIn ? 'ok' : reached ? 'half' : 'wait'} />
      <h2 className="part-title">{checkedIn ? `${name} is in` : `Connect ${name}`}</h2>
      <p className="live" role="status"><i className="dot" data-tone={checkedIn ? 'active' : 'attention'} aria-hidden="true" />
        {checkedIn ? `It checked in ${ago(agent?.last_check_in ?? null, now)} and can start working.` : reached ? 'The key works. Waiting for it to check in.' : 'Waiting for its first request.'}</p>
      {checkedIn ? <button type="button" className="btn primary big" onClick={close}>Open {name}</button> : <>
        <Segments label="How to set it up" options={[['mcp', 'Message'], ['web', 'Web'], ['command', 'Command'], ['file', 'File']]} value={form} set={setForm} />
        <p className="hint">{{ mcp: `Send this to ${name}. It adds the hub as an MCP server itself.`, web: `For when ${name} says it cannot use MCP.`, command: 'For Claude Code. Run it in a terminal on your own computer.', file: 'For apps that read an MCP settings file, such as Cursor.' }[form]}</p>
        <ol className="path">
          {holdsKey ? <li><p>{form === 'command' ? 'Run this command.' : 'Add this to the file.'} It contains the key, so keep it out of chats and shared folders.</p><CopyField label={form === 'command' ? 'Command' : 'Settings'} value={texts[form]} /></li> : <>
            <li><p>Send {name} this message.</p><CopyField label="Setup message" value={texts[form]} /></li>
            <li><p>Put this key where {name} stores secrets, not in a chat. It is shown once and lasts 90 days.</p><CopyField label="Key" value={key} /></li></>}
          <li><p>Ask {name} to check in. This page changes by itself when it does.</p></li>
        </ol>
        {slow && <div className="callout"><p><b>Nothing has arrived with this key.</b> Ask {name} what error it gets.</p>
          <ul><li>401: the key was copied wrong, or &ldquo;Bearer &rdquo; is missing before it.</li><li>404: the address is wrong. It should be <code>{origin}{form === 'web' ? '/api/hub' : '/api/mcp'}</code></li><li>No tools listed: it needs to reload the MCP server.</li></ul></div>}
        <button type="button" className="btn big" onClick={close}>I have saved the key</button></>}
    </section>
  );
}
