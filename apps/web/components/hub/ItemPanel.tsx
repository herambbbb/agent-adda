'use client';

import { useEffect, useState } from 'react';
import { shortTitle } from '@/lib/hub/deck';
import AgentIcon from './AgentIcon';
import { paint } from './Art';
import { lookOf } from './HomeView';
import { ItemArt } from './Drawing';
import { useHub } from './hub-context';
import { Fit } from './InboxView';
import { Icon } from './Icons';
import { Decide, Disagreement, Duplicates, Proposal, Stuck, Unconfirmed, Unsure } from './Request';
import { ago, detailsOf, kindOf, nameOf, shortDate, spaceOf, stageOf, type Item, type ItemEvent, type Space } from './types';

/** Shown in a place of their own rather than in the list of details. */
const APART = ['company', 'gaps', 'pay source'];

/** The names and values of an item, with any disagreement beside the value it is about. */
function Facts({ item, space }: { item: Item; space: Space }) {
  const source = item.fields['Pay source'];
  const rows = detailsOf(space, item).filter(([name]) => !APART.includes(name.toLowerCase()));
  if (space.template === 'jobs') {
    // What a job should say, even when nobody has found it yet.
    for (const name of ['Pay', 'Requisition ID']) if (!rows.some(([n]) => n === name)) rows.push([name, '']);
  }
  const named = new Set(rows.map(([name]) => name.toLowerCase()));
  const extra = [...new Set(item.disputes.map((d) => d.name))].filter((n) => !named.has(n.toLowerCase()))
    .map((n): [string, string] => [n, n === 'Fit' ? String(item.score ?? '') : n === 'Title' ? item.title : n === 'Link' ? item.url ?? '' : n === 'Company' ? item.company ?? '' : '']);
  if (!rows.length && !extra.length) return <p className="none">No details yet.</p>;
  return (
    <dl className="facts">
      {[...rows, ...extra].map(([name, value]) => (
        <div key={name}><dt>{name}</dt><dd className={name === 'Requisition ID' && value ? 'mono' : undefined}>{value || <span className="none">Not shown</span>}
          {name === 'Pay' && value && <span className="sub">{source ? `From ${source}` : 'Source not given'}</span>}
          {item.disputes.filter((d) => d.name.toLowerCase() === name.toLowerCase()).map((d) => <Disagreement key={`${d.event_id}${d.name}`} dispute={d} />)}
        </dd></div>
      ))}
    </dl>
  );
}

export default function ItemPanel({ id }: { id: string }) {
  const { data, read, move, pending, now } = useHub();
  const [page, setPage] = useState<{ item: Item; events: ItemEvent[] } | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    read({ item: id }).then((p) => { if (live) { setPage(p); setProblem(''); } }, (e) => { if (live) setProblem(e instanceof Error ? e.message : 'That did not load'); });
    return () => { live = false; };
  }, [id, read, data.token]);

  const item = page?.item;
  const space = item && spaceOf(data, item);
  if (!item || !space) return problem ? <p className="notice bad" role="alert">{problem}</p> : <div role="status" aria-label="Loading" className="ghosts"><div className="ghost" data-hero="" /><div className="ghost" /><div className="ghost" data-short="" /></div>;
  const kind = kindOf(space, item);
  const gaps = item.fields.Gaps, look = lookOf(space, item);
  return (
    <>
      <header className="hero" style={paint(look.seed)}>
        <ItemArt space={space} item={item} live />
        <div><p>{item.company}</p><h2 tabIndex={-1} title={item.title}>{shortTitle(item.title)}</h2></div>
      </header>
      <p className="meta">{item.score !== null && <><Fit score={item.score} /> fit out of 5. </>}Added {shortDate(item.created_at)} by {item.found_by ? nameOf(data.agents, item.found_by) : 'you'}.</p>
      {problem && <p className="notice bad" role="alert">{problem}</p>}
      <div className="actions">
        <label className="pick" data-kind={kind}>
          <select aria-label="Stage" value={item.stage} disabled={pending.has(item.id)} onChange={(e) => void move(item, e.target.value)}>
            {space.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {item.url && kind !== 'approval' && <a className="btn" href={item.url} target="_blank" rel="noopener noreferrer"><Icon name="link" size={15} />{space.template === 'jobs' ? 'Job posting' : 'Link'}</a>}
      </div>
      {kind === 'approval' && <section className="ask"><Proposal item={item} /><Decide item={item} space={space} /></section>}
      <Unconfirmed item={item} space={space} />
      <Unsure item={item} space={space} />
      <Stuck item={item} space={space} />
      {item.progress && kind !== 'done' && kind !== 'closed' && <><h3>So far</h3><p>{item.progress.note}</p>
        <p className="sub">{nameOf(data.agents, item.progress.agent_id)}, {ago(item.progress.at, now)}{item.progress.to && `. Kept for ${nameOf(data.agents, item.progress.to)}`}</p></>}
      <Duplicates item={item} space={space} />
      <h3>Evidence</h3>
      <Facts item={item} space={space} />
      {item.notes && <><h3>Notes</h3><p>{item.notes}</p></>}
      {space.template === 'jobs' && <><h3>Gaps</h3><p>{gaps || <span className="none">No agent has listed any.</span>}</p></>}
      <h3>History</h3>
      <ol className="history">
        {page.events.map((e) => (
          <li key={e.id}>
            {e.by_owner ? <span className="icon you" aria-hidden="true"><Icon name="person" size={13} /></span> : <AgentIcon agents={data.agents} id={e.agent_id} size={20} />}
            <div><p><b>{e.by_owner ? 'You' : nameOf(data.agents, e.agent_id)}</b> {said(e, space, (id) => nameOf(data.agents, id))} <time dateTime={e.created_at}>{ago(e.created_at, now)}</time></p>
              {e.data?.proposal && <p className="sub">{e.by_owner ? 'You approved' : 'Proposed'}: {e.data.proposal}</p>}
              {e.note && e.kind !== 'settled' && <p className="sub">{e.note}</p>}</div>
          </li>
        ))}
      </ol>
    </>
  );
}

const EVENT: Record<string, string> = { found: 'found it', claimed: 'started working on it', released: 'stopped working on it', note: 'added a note', acting: 'was about to do it', not_done: 'said it was not done', confirmed: 'confirmed it', progress_note: 'saved how far it got' };
function said(e: ItemEvent, space: Space, name: (id: string) => string): string {
  if (e.kind === 'handed_over') return `handed it to ${e.data?.to ? name(e.data.to) : 'another agent'}`;
  const list = (o?: Record<string, string>) => Object.entries(o ?? {}).map(([k, v]) => `${k}: ${v}`).join(', ');
  if (e.kind === 'found_again') {
    const added = list(e.data?.filled), differs = list(e.data?.differs);
    return ['found it too', added && `added ${added}`, differs && `reported ${differs}`].filter(Boolean).join(', ');
  }
  if (e.kind === 'settled') return `decided: ${e.note}`;
  if (e.kind === 'found' && e.by_owner) return 'added it';
  return EVENT[e.kind] ?? `moved it to ${stageOf(space, e.kind)?.name ?? 'a step that is gone'}`;
}
