'use client';

import { useState, type ReactNode } from 'react';
import { seedOf, shortTitle } from '@/lib/hub/deck';
import { numbered } from '@/lib/hub/lines';
import { FITS, lookIn, MAX_ASKS, MAX_FACTS, PLACE_IDS, readPrefs, REMIND, type Prefs } from '@/lib/hub/prefs';
import { TEMPLATES } from '@/lib/hub/templates';
import AgentIcon from './AgentIcon';
import { Member } from './AgentPanel';
import Art, { paint, TONES, type Place } from './Art';
import { about, Cover, ItemArt, Pictures } from './Drawing';
import { factsOf } from './HomeView';
import { useHub } from './hub-context';
import { Icon, SPACE_ICONS } from './Icons';
import { ActionRow, Group, Line, NavRow, Info } from './Rows';
import Segments from './Segments';
import { liveAgents, plural, type Space } from './types';

const TONE_NAMES = ['Violet', 'Emerald', 'Crimson', 'Ocean', 'Orchid', 'Amber', 'Teal', 'Moss', 'Cobalt', 'Rose', 'Slate'];
const PLACE_NAMES: Record<string, string> = { peaks: 'Peaks', sea: 'Sea', dunes: 'Dunes', city: 'City', planet: 'Planet', pines: 'Pines' };
export const SPACE_PARTS: Record<string, string> = { look: 'Look', cards: 'Cards', messages: 'Quick messages', name: 'Name', steps: 'Steps', details: 'Details' };

function useSave(space: Space) {
  const { act } = useHub();
  const save = (change: Record<string, unknown>, done?: string) => act({ action: 'update_space', space_id: space.id, ...change }, done);
  return { save, prefer: (prefs: Partial<Prefs>, done?: string) => save({ prefs }, done) };
}

/** What a space is, on one page, with each thing it is made of a tap away. */
export default function SpaceSettings({ space, part }: { space: Space; part?: string }) {
  const { data, act, go } = useHub();
  const agents = liveAgents(data), prefs = readPrefs(space), seed = seedOf(space.name), look = lookIn(prefs, seed), counts = data.counts.spaces[space.id] ?? {}, doneName = space.stages.find((x) => x.kind === 'done')?.name ?? 'Done';
  const { prefer } = useSave(space), [remind, setRemind] = useChoice(prefs.remind, (v) => prefer({ remind: v }));
  const open = (p: string) => () => go({ page: 'settings', part: p });
  if (part && part in SPACE_PARTS) {
    const Part = { look: Look, cards: Cards, messages: Messages, name: Name, steps: Steps, details: Details }[part]!;
    return <div className="pane agent-page slim-page" key={part} data-in=""><Part space={space} prefs={prefs} /></div>;
  }
  return (
    <div className="pane agent-page slim-page">
      <button type="button" className="hero" aria-label={`Change the look of ${space.name}`} style={paint(look.seed)} onClick={open('look')}><Cover space={space} live /><span className="hero-words"><b>{space.name}</b></span></button>
      <button type="button" className="route" onClick={open('steps')} aria-label="Change the steps"><span className="route-line">{space.stages.filter((x) => x.kind !== 'closed').map((x) => <span key={x.id} data-kind={x.kind} data-has={counts[x.id] ? '' : undefined}><b>{counts[x.id] || ''}</b><i />{x.name}</span>)}</span></button>
      <div className="lines">
        <div className="fact"><span className="remind">Remind me<Info about="reminders">{remind ? `When nothing has happened for ${remind} days after “${doneName}”, Home asks if an agent should chase it.` : 'Home does not ask about things that have gone quiet.'}</Info></span><Segments label={`Remind me when something has been in ${doneName} with no news`} options={REMIND.map((d) => [String(d), d ? `${d} days` : 'Off'] as const)} value={String(remind)} set={(v) => setRemind(Number(v))} /></div>
        <Line name="Swipe" value={`${prefs.no} / ${prefs.yes}`} open={open('cards')} />
        <Line name="Cards show" value={prefs.facts ? prefs.facts.join(', ').toLowerCase() || 'no details' : 'the best details'} open={open('cards')} />
        <Line name="Quick messages" value={prefs.asks.length ? String(prefs.asks.length) : 'none'} open={open('messages')} />
        <Line name="They write down" value={plural(space.fields.length, 'detail', 'details')} open={open('details')} />
        <Line name="Things are called" value={space.item_many} open={open('name')} />
        <Line name="House rules" value={String(numbered(space.rules?.body ?? '')?.length ?? 'none')} open={() => go({ page: 'playbook' })} />
      </div>
      <Group title="Agents" foot={agents.length ? 'Open an agent to let it act here without asking you.' : undefined}>{agents.length ? agents.map((a) => <Member brief key={a.agent_id} space={space} agent={a} label={a.label} lead={<AgentIcon agents={data.agents} id={a.agent_id} size={34} />} />)
        : <NavRow label="Connect an agent" open={() => go({ page: 'connect' })} />}</Group>
      <div className="plain-act"><ActionRow label="Archive this space" danger ask={`Archive ${space.name}? Agents stop seeing it. Nothing is deleted, and you can restore it under New space.`} yes="Archive"
        run={async () => { if (await act({ action: 'archive_space', space_id: space.id }, `${space.name} archived`)) go({ space: undefined, page: 'home' }); }} /></div>
    </div>
  );
}

interface PartProps { space: Space; prefs: Prefs }

/** A choice shows at once and goes back if it could not be saved. */
function useChoice<T>(saved: T, save: (v: T) => Promise<unknown>): [T, (v: T) => void] {
  const [mine, setMine] = useState<{ v: T } | null>(null);
  return [mine ? mine.v : saved, (v) => { setMine({ v }); void save(v).finally(() => setMine((now) => (now?.v === v ? null : now))); }];
}

function Look({ space, prefs }: PartProps) {
  const { save, prefer } = useSave(space);
  const [tone, setTone] = useChoice(prefs.tone, (v) => prefer({ tone: v })), [place, setPlace] = useChoice(prefs.place, (v) => prefer({ place: v })), [icon, setIcon] = useChoice(space.icon, (v) => save({ icon: v }));
  const [picture, setPicture] = useChoice(prefs.picture, (v) => prefer({ picture: v }));
  const samples = ['a first', 'another', 'the third'].map((w) => lookIn({ ...prefs, tone, place }, seedOf(space.name + w)));
  return <>
    <div className="trio" aria-hidden="true">{samples.map((l, i) => <div key={i} className="poster" style={paint(i === 1 ? lookIn({ ...prefs, tone, place }, seedOf(space.name)).seed : l.seed)}>{i === 1 ? <Cover space={{ ...space, prefs: { ...prefs, tone, place, picture } }} live /> : <ItemArt space={{ ...space, prefs: { ...prefs, tone, place, picture } }} item={{ company: space.name + ['a first', '', 'the third'][i], title: '', score: 4 }} cell={8} />}</div>)}</div>
    <Group title="Colour"><div className="dots" role="group" aria-label="Colour">
      <button type="button" className="hue mixed" aria-pressed={tone === null} aria-label="A different one for each" title="A different one for each" onClick={() => setTone(null)} />
      {TONES.map((t, i) => <button type="button" key={t.sky} className="hue" style={{ background: `color-mix(in srgb, ${t.sky} 70%, ${t.ground})` }} aria-pressed={tone === i} aria-label={TONE_NAMES[i]} title={TONE_NAMES[i]} onClick={() => setTone(i)} />)}</div></Group>
    <Group title="Scene" foot={place === null ? 'The drawing comes from the words in the name. Jobs get a building for each company, with more lit windows for a better fit.' : undefined}><div className="scenes" role="group" aria-label="Scene">
      <button type="button" aria-pressed={place === null} onClick={() => setPlace(null)}><span className="poster" style={paint(tone ?? 8)}><Cover space={{ ...space, prefs: { ...prefs, tone, picture, place: null } }} /></span>Drawn for it</button>
      {PLACE_IDS.map((p) => <button type="button" key={p} aria-pressed={place === p} onClick={() => setPlace(p)}><span className="poster" style={paint(tone ?? 8)}><Art seed={tone ?? 8} place={p as Place} cell={6} /></span>{PLACE_NAMES[p]}</button>)}</div></Group>
    {place === null && <Group title="Picture"><Pictures words={`${space.name} ${about(space)}`} tone={tone ?? 8} value={picture} choose={setPicture} /></Group>}
    <Group title="Icon"><div className="icon-grid" role="group" aria-label="Icon">{SPACE_ICONS.map((i) => <button type="button" key={i} aria-pressed={icon === i} aria-label={i} onClick={() => setIcon(i)}><Icon name={i} size={22} /></button>)}</div></Group>
  </>;
}

function Cards({ space, prefs }: PartProps) {
  const { prefer } = useSave(space);
  const { data } = useHub();
  const [yes, setYes] = useState(prefs.yes), [no, setNo] = useState(prefs.no);
  const [facts, setFacts] = useChoice(prefs.facts, (v) => prefer({ facts: v })), [fit, setFit] = useChoice(prefs.min_fit, (v) => prefer({ min_fit: v }));
  const sample = [...data.fresh, ...data.approvals].find((j) => j.space_id === space.id), look = lookIn(prefs, seedOf(sample?.company ?? sample?.title ?? space.name));
  const full = (facts?.length ?? 0) >= MAX_FACTS, names = space.fields.filter((f) => f.toLowerCase() !== 'company');
  const shown = sample ? factsOf({ ...space, prefs: { ...prefs, facts } }, sample) : facts ?? names.slice(0, 3);
  return <>
    <form className="card-sample" style={paint(look.seed)} onSubmit={(e) => { e.preventDefault(); void prefer({ yes, no }, 'Saved'); }}><ItemArt space={space} item={sample ?? { company: space.name, title: '', score: 4 }} live />
      <div>{sample?.company && <span>{sample.company}</span>}<b>{shortTitle(sample?.title ?? `The best ${space.item_one} so far`)}</b>
        {shown.length > 0 && <ul className="chips">{shown.map((f) => <li key={f}>{f}</li>)}</ul>}
        <p><input aria-label="Word for no" value={no} maxLength={14} size={Math.max(5, no.length)} onChange={(e) => setNo(e.target.value)} /><input aria-label="Word for yes" value={yes} maxLength={14} size={Math.max(5, yes.length)} onChange={(e) => setYes(e.target.value)} /></p></div>
      {(yes.trim() !== prefs.yes || no.trim() !== prefs.no) && <button className="btn primary">Save button names</button>}</form>
    
    {names.length > 0 && <Group title="Details on the card" foot={facts ? `Up to ${MAX_FACTS}.` : 'Picks the most useful ones by itself.'}><div className="pills in-box" role="group" aria-label="Details on the card">
      <button type="button" aria-pressed={!facts} onClick={() => setFacts(null)}>Automatic</button>
      {names.map((f) => { const on = !!facts?.includes(f); return <button type="button" key={f} aria-pressed={on} disabled={!on && full} onClick={() => setFacts(on ? facts!.filter((x) => x !== f) : [...(facts ?? []), f])}>{f}</button>; })}</div></Group>}
    <Group title="Only show me a fit of" foot="The rest stay in the list. Anything without a fit still shows."><div className="in-box"><Segments label="Lowest fit on Home" options={FITS.map((f) => [String(f), f ? `${f}+` : 'Any'] as const)} value={String(fit)} set={(v) => setFit(Number(v))} /></div></Group>
  </>;
}

function Messages({ space, prefs }: PartProps) {
  const { prefer } = useSave(space);
  const [asks, setAsks] = useChoice(prefs.asks, (v) => prefer({ asks: v }));
  const [text, setText] = useState('');
  const ideas = (TEMPLATES.find((t) => t.id === space.template)?.prefs.asks ?? ['What is new?', 'What are you stuck on?']).filter((a) => !asks.includes(a));
  const add = (a: string) => { if (a.trim() && !asks.includes(a.trim())) setAsks([...asks, a.trim()]); };
  return <>
    <p className="part-lead">Shown above the message box in Chat.</p>
    {asks.length > 0 && <Group>{asks.map((a) => <EditLine key={a} text={a} remove={() => setAsks(asks.filter((x) => x !== a))} up={asks[0] === a ? undefined : () => setAsks(raised(asks, a))} />)}</Group>}
    {asks.length < MAX_ASKS && <Adder label="New message" value={text} set={setText} max={300} add={() => { add(text); setText(''); }} />}
    {ideas.length > 0 && asks.length < MAX_ASKS && <Group title="Ideas">{ideas.map((a) => <button type="button" key={a} className="set-row" onClick={() => add(a)}><span className="set-label">{a}</span><Icon name="add" size={18} /></button>)}</Group>}
  </>;
}

const raised = (list: string[], v: string) => { const i = list.indexOf(v), next = [...list]; next.splice(i - 1, 0, ...next.splice(i, 1)); return next; };

function EditLine({ text, note, up, remove }: { text: string; note?: ReactNode; up?: () => void; remove: () => void }) {
  return <div className="set-row line-row"><span className="set-label">{text}</span>{note}{up && <button type="button" className="round" aria-label={`Move ${text} up`} onClick={up}><Icon name="up" size={17} /></button>}<button type="button" className="round" aria-label={`Remove ${text}`} onClick={remove}><Icon name="close" size={17} /></button></div>;
}
function Adder({ label, value, set, max, add }: { label: string; value: string; set: (v: string) => void; max: number; add: () => void }) {
  return <form className="adder" onSubmit={(e) => { e.preventDefault(); add(); }}><input value={value} maxLength={max} placeholder={label} aria-label={label} onChange={(e) => set(e.target.value)} /><button className="btn primary" disabled={!value.trim()}>Add</button></form>;
}

function Name({ space }: PartProps) {
  const { save } = useSave(space);
  const [name, setName] = useState(space.name), [one, setOne] = useState(space.item_one), [many, setMany] = useState(space.item_many);
  const changed = [name.trim(), one.trim(), many.trim()].join('|') !== [space.name, space.item_one, space.item_many].join('|');
  return <>
    <form className="group cell form" onSubmit={(e) => { e.preventDefault(); void save({ name, item_one: one, item_many: many }, 'Saved'); }}>
      <label>Space<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
      <div className="pair"><label>One thing is called<input value={one} maxLength={30} onChange={(e) => setOne(e.target.value)} /></label><label>Several are called<input value={many} maxLength={30} onChange={(e) => setMany(e.target.value)} /></label></div>
      {changed && <div className="actions"><button className="btn primary" disabled={!name.trim() || !one.trim() || !many.trim()}>Save changes</button></div>}
    </form>
  </>;
}

/** The way something goes, from found to finished. Names are changed where they stand. */
function Steps({ space }: PartProps) {
  const { data } = useHub();
  const { save } = useSave(space);
  const [stages, setStages] = useState<{ id?: string; name: string; kind: string }[]>(space.stages);
  const counts = data.counts.spaces[space.id] ?? {}, changed = JSON.stringify(stages) !== JSON.stringify(space.stages), finished = stages.filter((s) => s.kind === 'done').length;
  const row = (s: (typeof stages)[number], i: number) => (
    <li key={s.id ?? `new${i}`} data-kind={s.kind} data-has={s.id && counts[s.id] ? '' : undefined}><i aria-hidden="true" />
      <span><input aria-label={`Step ${i + 1}`} value={s.name} maxLength={40} autoFocus={!s.id} onChange={(e) => setStages(stages.map((x, n) => (n === i ? { ...x, name: e.target.value } : x)))} />{s.kind === 'approval' && <small>Nothing passes here without your yes</small>}</span>
      {s.id && counts[s.id] ? <b>{counts[s.id]}</b> : null}
      {s.kind === 'done' && finished > 1 && <button type="button" className="round" aria-label={`Remove ${s.name || 'step'}`} onClick={() => setStages(stages.filter((_, n) => n !== i))}><Icon name="close" size={16} /></button>}</li>
  );
  const on = stages.map(row).filter((_, i) => stages[i].kind !== 'closed'), off = stages.map(row).filter((_, i) => stages[i].kind === 'closed');
  return (
    <form className="agent-page" onSubmit={async (e) => { e.preventDefault(); await save({ stages: stages.map(({ id, name }) => ({ id, name })) }, 'Saved'); }}>
      
      <ol className="track">{on}<li className="track-add"><i aria-hidden="true" /><button type="button" onClick={() => { const at = stages.findIndex((s) => s.kind === 'closed'); setStages([...stages.slice(0, at), { name: '', kind: 'done' }, ...stages.slice(at)]); }}>Add a step</button></li></ol>
      {off.length > 0 && <section className="off-route"><h3>Off the route</h3><ol className="track">{off}</ol></section>}
      {changed && <div className="actions"><button className="btn primary" disabled={stages.some((s) => !s.name.trim())}>Save changes</button><button type="button" className="btn" onClick={() => setStages(space.stages)}>Undo</button></div>}
    </form>
  );
}

function Details({ space }: PartProps) {
  const { save } = useSave(space);
  const [fields, setFields] = useChoice(space.fields, (v) => save({ fields: v }));
  const [text, setText] = useState('');
  const same = fields.some((f) => f.toLowerCase() === text.trim().toLowerCase());
  return <>
    <p className="part-lead">What agents write down about every {space.item_one}.</p>
    {fields.length > 0 && <Group>{fields.map((f, i) => <EditLine key={f} text={f} up={i ? () => setFields(raised(fields, f)) : undefined} remove={() => setFields(fields.filter((x) => x !== f))} />)}</Group>}
    {fields.length < 20 && <Adder label="For example, Price" value={text} set={setText} max={40} add={() => { if (!same) { setFields([...fields, text.trim()]); setText(''); } }} />}
    {same && <p className="warn">That one is already here.</p>}
    <p className="hint">Removing one keeps what agents already wrote.</p>
  </>;
}
