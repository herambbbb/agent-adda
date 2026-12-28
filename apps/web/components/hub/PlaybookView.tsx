'use client';

import { useEffect, useState } from 'react';
import DocEditor, { Diff, PickedUp } from './DocEditor';
import { useHub } from './hub-context';
import Segments from './Segments';
import { useUrl } from './useUrl';
import { ago, day, liveAgents, nameOf, openSpaces, spaceOf, teamOf, time, type Lesson, type LessonVersion } from './types';

const ABOUT: { ask: string; label: string; example: string }[] = [
  { ask: 'What do you do?', label: 'What I do', example: 'Seven years testing payment apps' },
  { ask: 'What are you after right now?', label: 'What I want', example: 'A new role, and a quiet flat near it' },
  { ask: 'What should they always keep in mind?', label: 'Always', example: 'Pune or remote. Vegetarian. Calls after 6' },
  { ask: 'Anything to stay away from?', label: 'Avoid', example: 'Night shifts, anything with a deposit' },
];
const PROFILE_STARTER = ABOUT.map((a) => `${a.label}:`).join('\n');

/** The first profile, one question at a time, or drafted by an agent that already knows its owner. */
function AboutYou({ save }: { save: (body: string) => Promise<unknown> }) {
  const { data, space, talk } = useHub();
  const [said, setSaid] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const at = said.length, q = ABOUT[at], agent = space && teamOf(data, space)[0];
  return (
    <form className="about" onSubmit={async (e) => {
      e.preventDefault();
      const next = [...said, text.trim()];
      if (next.length < ABOUT.length) { setSaid(next); setText(''); return; }
      const body = next.flatMap((a, i) => (a ? [`${ABOUT[i].label}: ${a}`] : [])).join('\n');
      if (!body) { setSaid([]); setText(''); return; }
      setBusy(true); await save(body); setBusy(false);
    }}>
      {said.map((a, i) => <button type="button" key={i} className="about-said" onClick={() => { setText(said[i]); setSaid(said.slice(0, i)); }}><span>{ABOUT[i].ask}</span><b>{a || 'Skipped'}</b></button>)}
      <label className="about-ask" key={at}>{q.ask}<input value={text} maxLength={1000} placeholder={q.example} onChange={(e) => setText(e.target.value)} autoFocus={at > 0} /></label>
      <div className="actions"><button className={`btn${text.trim() ? ' primary' : ''}`} disabled={busy}>{at === ABOUT.length - 1 ? 'Save' : text.trim() ? 'Next' : 'Skip'}</button>
        {agent && !at && <button type="button" className="btn plain" onClick={() => talk(space.id, `@${agent.label} write a short profile of me from what you already know: what I do, what I am after, what to keep in mind and what to avoid. Post it here so I can check it. Leave out ID numbers, passwords and my address.`)}>Ask {agent.label} to draft it</button>}</div>
      <p className="hint">Every agent reads this. Leave out ID numbers, passwords and your home address.</p>
    </form>
  );
}

export default function PlaybookView() {
  const { data, act, space } = useHub();
  const [doc, setDoc] = useUrl('doc', 'profile' as 'profile' | 'rules' | 'lessons', ['profile', 'rules', 'lessons']);
  const [rulesOf, setRulesOf] = useState(space?.id ?? '');
  const chosen = openSpaces(data).find((s) => s.id === rulesOf) ?? openSpaces(data)[0];
  return (
    <div className="pane">
      <div className="tools">
        <Segments label="Document" options={[['profile', 'Profile'], ['rules', 'Rules'], ['lessons', 'Lessons']]} value={doc} set={setDoc} />
        {doc === 'rules' && chosen && <label className="pick"><select aria-label="Rules for" value={chosen.id} onChange={(e) => setRulesOf(e.target.value)}>{openSpaces(data).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
      </div>
      {/* All three stay mounted, so looking at another document keeps an unfinished edit. */}
      <div hidden={doc !== 'profile'}>
        <DocEditor name="Profile" of="profile" current={data.profile} agents={liveAgents(data)} starter={PROFILE_STARTER}
          start={<AboutYou save={(body) => act({ action: 'save_profile', body, from: null }, 'Saved. Agents get it on their next run.')} />}
          empty="Nothing yet. Add your background, the roles you want, locations, pay, notice period and anything to avoid."
          warning="Every agent reads this. Leave out ID numbers, passwords and your home address."
          save={(body, from) => act({ action: 'save_profile', body, from }, 'Saved. Agents get it on their next run.')} />
      </div>
      {openSpaces(data).map((s) => (
        <div key={s.id} hidden={doc !== 'rules' || s !== chosen}>
          <DocEditor name="Rules" of={s.id} current={s.rules} agents={teamOf(data, s)} empty="No rules yet." required
            warning={`Every agent in ${s.name} reads and follows these on each run.`}
            save={(body, from) => act({ action: 'save_rules', space_id: s.id, body, from }, 'Saved. Agents follow it on their next run.')} />
        </div>
      ))}
      <div hidden={doc !== 'lessons'}><Lessons /></div>
    </div>
  );
}

function Lessons() {
  const { data, act } = useHub();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [spaceId, setSpaceId] = useState('');
  const [history, setHistory] = useState(false);
  const approved = data.lessons.filter((l) => l.status === 'approved');
  return (
    <section className="doc" aria-label="Approved lessons">
      <div className="doc-bar">
        <button className="btn" aria-pressed={history} onClick={() => setHistory(!history)}>History</button></div>
      {history ? <LessonHistory /> : <>
        {approved.length > 0 ? <ul className="lessons">{approved.map((l) => <LessonRow key={l.id} lesson={l} />)}</ul> : <p className="hint">None yet. Agents suggest lessons after a run, and you can write your own.</p>}
        <form className="form group cell" onSubmit={async (e) => {
          e.preventDefault();
          if (await act({ action: 'add_lesson', title, body, space_id: spaceId || null }, 'Lesson added')) { setTitle(''); setBody(''); }
        }}>
          <label>New lesson<input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="Short title" /></label>
          <textarea aria-label="What agents should do" placeholder="What agents should do" rows={2} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="actions">
            <label className="inline">For
              <select value={spaceId} onChange={(e) => setSpaceId(e.target.value)}>
                <option value="">Every space</option>
                {openSpaces(data).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <button className="btn" disabled={!title.trim() || !body.trim()}>Add lesson</button>
          </div>
        </form>
      </>}
    </section>
  );
}

function LessonRow({ lesson: l }: { lesson: Lesson }) {
  const { data, now, pending, settleLesson } = useHub();
  const [draft, setDraft] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const busy = pending.has(l.id);
  const space = spaceOf(data, l);
  const saved = l.decided_at ?? l.created_at;
  return (
    <li>
      <b>{l.title}</b>
      {draft === null ? <p>{l.body}</p> : <>
        <textarea aria-label={`Lesson: ${l.title}`} rows={3} maxLength={2000} value={draft} onChange={(e) => setDraft(e.target.value)} />
        {draft.trim() !== l.body && <Diff before={l.body} after={draft.trim()} />}
      </>}
      <p className="sub">{l.agent_id ? `From ${nameOf(data.agents, l.agent_id)}` : 'From you'}, for {space?.name ?? 'every space'}. Approved {ago(saved, now)}.</p>
      {removing ? <div className="actions"><span>Agents stop following this. Remove it?</span><button className="btn danger" disabled={busy} onClick={() => void settleLesson(l, 'rejected')}>Remove lesson</button><button className="btn" onClick={() => setRemoving(false)}>Cancel</button></div>
        : draft !== null ? <div className="actions"><button className="btn primary" disabled={busy || !draft.trim() || draft.trim() === l.body} onClick={async () => { if (await settleLesson(l, 'approved', draft)) setDraft(null); }}>Save lesson</button><button className="btn" onClick={() => setDraft(null)}>Cancel</button></div>
        : <div className="actions"><button className="link" aria-label={`Edit ${l.title}`} onClick={() => setDraft(l.body)}>Edit</button><button className="link" aria-label={`Remove ${l.title}`} onClick={() => setRemoving(true)}>Remove</button></div>}
      <details><summary>Who has it</summary><PickedUp agents={space ? teamOf(data, space) : liveAgents(data)} at={saved} /></details>
    </li>
  );
}

function LessonHistory() {
  const { read, data } = useHub();
  const [list, setList] = useState<LessonVersion[] | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    read({ versions: 'lessons' }).then((p) => { if (live) setList(p.versions); }, (e) => { if (live) setProblem(e.message); });
    return () => { live = false; };
  }, [read, data.token]);
  if (problem) return <p className="notice bad" role="alert">{problem}</p>;
  if (!list) return <div className="ghost" role="status" aria-label="Loading" />;
  if (!list.length) return <p className="hint">Nothing has changed yet.</p>;
  return (
    <ol className="versions">{list.map((v, i) => {
      const before = list.slice(i + 1).find((o) => o.lesson_id === v.lesson_id);
      return (
        <li key={v.id}><h3>{v.title}</h3>
          <p className="sub">{v.status === 'rejected' ? 'Declined or removed' : before && before.status === 'approved' ? 'Changed' : 'Approved'}, {day(v.created_at)}, {time(v.created_at)}</p>
          {v.status === 'approved' && <Diff before={before?.body ?? ''} after={v.body} />}</li>
      );
    })}</ol>
  );
}
