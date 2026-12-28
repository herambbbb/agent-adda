'use client';

import { useState } from 'react';
import { seedOf } from '@/lib/hub/deck';
import { lookIn, readPrefs } from '@/lib/hub/prefs';
import { TEMPLATES, type Template } from '@/lib/hub/templates';
import AgentIcon from './AgentIcon';
import { paint } from './Art';
import { Drawing, useSettled } from './Drawing';
import { useHub } from './hub-context';
import { Icon, SpaceIcon } from './Icons';
import { Group, NavRow, ToggleRow } from './Rows';
import { liveAgents, takenNames } from './types';

const lookOf = (t: Template) => lookIn(readPrefs({ template: t.id, prefs: t.prefs }), seedOf(t.name));

/** A short name from the first answer where that says what the space is about. */
function nameFor(t: Template, answers: string[], taken: string[]): string {
  const said = (answers[0] ?? '').split(/[,.;\n]/)[0].replace(/^(an?|the|some)\s+/i, '').trim();
  const own = ['trip', 'shopping', 'learning', 'research', 'event', 'blank'].includes(t.id) && said.length > 1 && said.length <= 30;
  const base = own ? (t.id === 'trip' ? `Trip to ${said}` : `${said.charAt(0).toUpperCase()}${said.slice(1)}`) : t.id === 'blank' ? 'New space' : t.name;
  let name = base;
  for (let n = 2; taken.includes(name.toLowerCase()); n++) name = `${base} ${n}`;
  return name;
}

/** A new space, as a short conversation: what it is for, a few questions, then the plan. */
export default function NewSpace() {
  const { data } = useHub();
  const [template, setTemplate] = useState<Template | null>(null);
  if (template) return <Talk template={template} leave={() => setTemplate(null)} />;
  const archived = data.spaces.filter((s) => s.archived_at);
  return (
    <div className="pane agent-page start-page">
      <h2 className="part-title">What should your agents work on?</h2>
      <ul className="wall">{TEMPLATES.map((t) => {
        const look = lookOf(t);
        return <li key={t.id}><button className="poster" style={paint(look.seed)} onClick={() => setTemplate(t)}><Drawing of={{ q: t.id === 'blank' ? 'planet' : t.name }} />
          <span className="poster-words"><b>{t.name}</b></span></button></li>;
      })}</ul>
      {archived.length > 0 && <Archived />}
    </div>
  );
}

function Archived() {
  const { data, act, go } = useHub();
  return <Group title="Archived">{data.spaces.filter((s) => s.archived_at).map((s) => <NavRow key={s.id} label={s.name} value="Restore"
    open={async () => { if (await act({ action: 'restore_space', space_id: s.id }, `${s.name} restored`)) go({ space: s.id, page: 'home' }); }} />)}</Group>;
}

function Talk({ template: t, leave }: { template: Template; leave: () => void }) {
  const { data, act, go, send } = useHub();
  const agents = liveAgents(data), taken = takenNames(data);
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<string[][]>(t.questions.map(() => []));
  const [typed, setTyped] = useState<string[]>(t.questions.map(() => ''));
  const [chosen, setChosen] = useState(agents.map((a) => a.agent_id));
  const [renamed, setRenamed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const answers = t.questions.map((_, i) => [...picked[i], typed[i].trim()].filter(Boolean).join(', '));
  const name = renamed ?? nameFor(t, answers, taken), clash = taken.includes(name.trim().toLowerCase());
  const look = lookOf(t), q = t.questions[step];
  // The picture follows what is typed.
  const about = useSettled(q ? (t.id === 'blank' ? answers[0] || 'planet' : `${t.name} ${answers[0]}`) : name);
  const put = <T,>(list: T[], v: T) => list.map((x, i) => (i === step ? v : x));
  const head = <>
    <div className="talk-head"><button type="button" className="round" aria-label={step ? 'Previous question' : 'Choose something else'} onClick={() => (step ? setStep(step - 1) : leave())}><Icon name="back" /></button>
      <div className="steps-bar" role="img" aria-label={q ? `Question ${step + 1} of ${t.questions.length}` : 'The plan'}>{[...t.questions, null].map((_, i) => <i key={i} data-on={i <= step || undefined} />)}</div></div>
  </>;

  if (q) {
    return (
      <form className="pane agent-page talk" key={step} data-in="" onSubmit={(e) => { e.preventDefault(); setStep(step + 1); }}>
        {head}
        <div className="scene wide" style={paint(look.seed)}><Drawing of={{ q: about, or: t.name }} live /></div>
        <h2 className="part-title">{q.ask}</h2>
        {q.choices && <div className="pills big" role="group" aria-label={q.ask}>{q.choices.map((c) => { const on = picked[step].includes(c); return <button type="button" key={c} aria-pressed={on} onClick={() => setPicked(put(picked, q.many ? (on ? picked[step].filter((x) => x !== c) : [...picked[step], c]) : on ? [] : [c]))}>{c}</button>; })}</div>}
        <input className="talk-box" aria-label={q.ask} value={typed[step]} maxLength={400} placeholder={q.example ?? 'Anything else'} onChange={(e) => setTyped(put(typed, e.target.value))} autoFocus={typeof matchMedia !== 'undefined' && matchMedia('(pointer: fine)').matches} />
        <button className={`btn wide-btn${answers[step] ? ' primary' : ''}`}>{answers[step] ? 'Continue' : 'Skip'}</button>
      </form>
    );
  }
  const said = t.questions.flatMap((x, i) => (answers[i] ? [[x.ask, answers[i]]] : []));
  const first = `I made this space for ${name.trim()}. ${said.map(([, a]) => a.replace(/[.\s]+$/, '')).join('. ')}${said.length ? '. ' : ''}Please ${t.start}.`;
  const helpers = agents.filter((a) => chosen.includes(a.agent_id));
  return (
    <form className="pane agent-page talk" key="plan" data-in="" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      const out = await act({ action: 'create_space', template: t.id, name, agent_ids: chosen, answers }, `${name.trim()} is ready`);
      setBusy(false);
      if (!out?.space_id) return;
      if (helpers.length) send(out.space_id, first);
      go({ space: out.space_id, page: helpers.length ? 'inbox' : 'connect' });
    }}>
      {head}
      <h2 className="part-title">Here is the plan</h2>
      <div className="plan" style={paint(look.seed)}><Drawing of={{ q: about, or: t.name }} live />
        <div className="plan-words"><span className="with-icon"><SpaceIcon icon={t.icon} size={20} />{t.name}</span><h3>{name || 'No name yet'}</h3>
          <dl>{said.map(([ask, a]) => <div key={ask}><dt>{ask}</dt><dd>{a}</dd></div>)}</dl>
          <p>{helpers.length ? `${helpers.map((a) => a.label).join(', ')} will ${t.start}.` : 'Connect an agent and it can start.'} Nothing is {t.id === 'jobs' ? 'sent' : 'booked, bought or sent'} without your yes.</p></div></div>
      <label className="talk-label">Name<input className="talk-box" value={name} maxLength={40} onChange={(e) => setRenamed(e.target.value)} /></label>
      {clash && <p className="warn">You already have a space with this name.</p>}
      {agents.length > 0 && <Group title="Who helps">{agents.map((a) => <ToggleRow key={a.agent_id} lead={<AgentIcon agents={data.agents} id={a.agent_id} size={34} />} label={a.label} on={chosen.includes(a.agent_id)}
        set={(on) => setChosen(on ? [...chosen, a.agent_id] : chosen.filter((x) => x !== a.agent_id))} />)}</Group>}
      <button className="btn primary wide-btn" disabled={busy || clash || !name.trim()}>{helpers.length ? 'Create and start' : 'Create space'}</button>
    </form>
  );
}
