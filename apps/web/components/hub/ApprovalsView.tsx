'use client';

import { useState } from 'react';
import AgentIcon from './AgentIcon';
import Empty from './Empty';
import { useHub } from './hub-context';
import { leave } from './motion';
import { Decide, Duplicates, Proposal } from './Request';
import { ago, detailsOf, nameOf, plural, spaceOf, type Lesson } from './types';

export default function ApprovalsView() {
  const { data, now, inspect, place, moreApprovals, pending } = useHub();
  // An answered card has already slid away. If the answer does not save, it comes back.
  const lessons = data.lessons.filter((l) => l.status === 'proposed' && !pending.has(l.id));
  const approvals = data.approvals.filter((a) => !pending.has(a.id));
  if (!data.approvals.length && !data.lessons.some((l) => l.status === 'proposed')) {
    return <Empty title="Nothing needs you"><p>Requests and playbook ideas from your agents wait here for your decision.</p></Empty>;
  }
  return (
    <div className="pane">
      {approvals.length > 0 && <h2>{plural(data.counts.approvals, 'request', 'requests')}, longest wait first</h2>}
      {approvals.length > 0 && (
        <ul className="requests">
          {approvals.map((j) => {
            const space = spaceOf(data, j);
            if (!space) return null;
            const facts = detailsOf(space, j).filter(([k]) => ['location', 'pay', 'experience', 'price', 'dates', 'cancellation', 'quote'].includes(k.toLowerCase()));
            return (
              <li key={j.id} className="request" data-leaves data-picked={place.pick?.id === j.id}>
                <header>
                  <button className="request-title" onClick={() => inspect({ type: 'item', id: j.id })}>{j.title}</button>
                  <p className="sub facts">{[j.company, space.name, j.score !== null && `${Number(j.score).toFixed(1)} fit out of 5`, ...facts.map(([k, v]) => (k === 'Pay' ? `${v}${j.fields['Pay source'] ? '' : ' (source not given)'}` : v))].filter(Boolean).map((v) => <span key={String(v)}>{v}</span>)}</p>
                </header>
                <Proposal item={j} />
                <Duplicates item={j} space={space} />
                {j.disputes.length > 0 && <p className="flag">Agents disagree about {[...new Set(j.disputes.map((d) => d.name.toLowerCase()))].join(', ')}. Open it to decide which is right.</p>}
                <Decide item={j} space={space} />
                {j.ask && <p className="sub with-icon"><AgentIcon agents={data.agents} id={j.ask.agent_id} size={18} />{j.ask.agent_id ? nameOf(data.agents, j.ask.agent_id) : 'You'} asked {ago(j.ask.at, now)}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {data.counts.approvals > data.approvals.length && <button className="btn earlier" onClick={moreApprovals}>Show more of {data.counts.approvals}</button>}
      {lessons.length > 0 && <>
        <h2>Playbook ideas</h2>
        <p className="hint">Every agent follows what you approve, so read each one first. You can change the words.</p>
        <ul className="requests">{lessons.map((l) => <li key={l.id} className="request" data-leaves><LessonIdea lesson={l} /></li>)}</ul>
      </>}
    </div>
  );
}

export function LessonIdea({ lesson, decided }: { lesson: Lesson; decided?: () => void }) {
  const { data, pending, settleLesson } = useHub();
  const [text, setText] = useState(lesson.body);
  const busy = pending.has(lesson.id);
  const choose = (e: React.MouseEvent, status: 'approved' | 'rejected', dx: number) => {
    leave(e.currentTarget.closest('[data-leaves]'), dx);
    decided?.();
    void settleLesson(lesson, status, status === 'approved' ? text : undefined);
  };
  return (
    <>
      <header><h3>{lesson.title}</h3><p className="sub">From {nameOf(data.agents, lesson.agent_id)}, for {spaceOf(data, lesson)?.name ?? 'every space'}</p></header>
      <textarea aria-label={`Lesson: ${lesson.title}`} rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="actions">
        <button className="btn primary" disabled={busy || !text.trim()} onClick={(e) => choose(e, 'approved', 56)}>Add to playbook</button>
        <button className="btn" disabled={busy} onClick={(e) => choose(e, 'rejected', -56)}>Decline</button>
      </div>
    </>
  );
}
