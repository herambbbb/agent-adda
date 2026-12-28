'use client';

import { useEffect, useState } from 'react';
import { readPrefs } from '@/lib/hub/prefs';
import { useHub } from './hub-context';
import { Icon } from './Icons';
import { leave } from './motion';
import { ago, nameOf, spaceOf, stageOf, type Dispute, type Item, type Space } from './types';

/** Approve or decline one item. Both can be undone. The card around it slides away, to the right for a yes. */
export function Decide({ item, space, decided, plain }: { item: Item; space: Space; decided?: () => void; /** The link to it is already in the words. */ plain?: boolean }) {
  const { move, reword, pending } = useHub();
  const [text, setText] = useState<string | null>(null);
  useEffect(() => { if (text === null) return; reword(item.id, text); return () => reword(item.id, null); }, [item.id, reword, text]);
  const yes = space.stages.find((s) => s.kind === 'approved');
  const no = space.stages.find((s) => s.id === 'skipped') ?? space.stages.find((s) => s.kind === 'closed');
  const busy = pending.has(item.id), words = readPrefs(space);
  if (!yes || !no || stageOf(space, item.stage)?.kind !== 'approval') return null;
  const choose = (e: React.MouseEvent, stage: string, dx: number) => {
    leave(e.currentTarget.closest('[data-leaves]'), dx);
    decided?.();
    void move(item, stage);
  };
  return (<>
    {text !== null && <label className="field change"><span>What it should do instead</span><textarea autoFocus rows={5} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></label>}
    <div className="actions">
      <button className={plain ? 'btn soft' : 'btn primary'} disabled={busy || text?.trim() === ''} aria-label={`${words.yes} ${item.title}`} onClick={(e) => choose(e, yes.id, 56)}>{words.yes}</button>
      <button className="btn plain" disabled={busy} aria-label={`${words.no} ${item.title}`} onClick={(e) => choose(e, no.id, -56)}>{words.no}</button>
      {item.ask?.proposal && !plain && <button className="btn plain" onClick={() => setText(text === null ? item.ask!.proposal : null)}>{text === null ? 'Edit' : 'Cancel edit'}</button>}
      {item.url && !plain && <a className="btn plain" href={item.url} target="_blank" rel="noopener noreferrer"><Icon name="link" size={15} />{space.template === 'jobs' ? 'Job posting' : 'Link'}</a>}
    </div>
  </>);
}

/** Why an item may have been done already. */
export const wentQuiet = (item: Item, who: string, now: number) => item.unsure?.said_so
  ? `${who} said it was about to do this ${ago(item.unsure.at, now)}, then went quiet.` : `${who} took this ${ago(item.unsure!.at, now)} and never said how it ended.`;

/** Asks whether something was done. Until the owner answers, no other agent is offered it. */
export function Unsure({ item, space }: { item: Item; space: Space }) {
  const { data, now, move, pending } = useHub();
  const done = space.stages.find((s) => s.kind === 'done'), jobs = space.template === 'jobs';
  if (!item.unsure || !done) return null;
  return (
    <section className="ask">
      <div className="proposal"><p><b>{jobs ? 'Did this application go out?' : 'Was this done?'}</b> {wentQuiet(item, nameOf(data.agents, item.unsure.agent_id), now)}</p>
        <p className="sub">{jobs ? 'Look for a confirmation email first.' : 'Check first.'} No other agent gets it until you answer.</p></div>
      <div className="actions">
        <button className="btn primary" disabled={pending.has(item.id)} onClick={() => void move(item, done.id)}>Mark {done.name.toLowerCase()}</button>
        <button className="btn plain" disabled={pending.has(item.id)} onClick={() => void move(item, item.stage)}>Try again</button>
      </div>
    </section>
  );
}

/** Three runs took it and none finished it, so agents leave it alone until the owner decides. */
export function Stuck({ item, space }: { item: Item; space: Space }) {
  const { move, pending } = useHub();
  const no = space.stages.find((s) => s.id === 'skipped') ?? space.stages.find((s) => s.kind === 'closed');
  if (!item.stuck || !no) return null;
  return (
    <section className="ask">
      <div className="proposal"><p><b>Three tries, still not finished.</b> {item.stuck.note ?? 'No agent said what stopped it.'}</p>
        <p className="sub">Agents leave it alone until you decide.</p></div>
      <div className="actions">
        <button className="btn primary" disabled={pending.has(item.id)} onClick={() => void move(item, item.stage)}>Try again</button>
        <button className="btn plain" disabled={pending.has(item.id)} onClick={() => void move(item, no.id)}>Move to {no.name.toLowerCase()}</button>
      </div>
    </section>
  );
}

/** An agent says it is done without saying how it knows. */
export function Unconfirmed({ item, space }: { item: Item; space: Space }) {
  const { data, act, during, move, pending } = useHub();
  const back = space.stages.find((s) => s.kind === 'approved');
  if (!item.unconfirmed || !back) return null;
  return (
    <section className="ask">
      <div className="proposal"><p><b>Unconfirmed.</b> {nameOf(data.agents, item.applied_by)} says this is done, but gave no proof.</p>
        <p className="sub">Your other agents are asked to look for it too.</p></div>
      <div className="actions">
        <button className="btn primary" disabled={pending.has(item.id)} onClick={() => void during(item.id, async () => { await act({ action: 'confirm_done', item_id: item.id }, 'Confirmed'); })}>Confirm</button>
        <button className="btn plain" disabled={pending.has(item.id)} onClick={() => void move(item, back.id)}>It did not happen</button>
      </div>
    </section>
  );
}

/** Exactly what the agent will do after a yes, or a plain warning that it did not say. */
export function Proposal({ item }: { item: Item }) {
  const { data, talk } = useHub();
  const space = spaceOf(data, item);
  const who = item.ask?.agent_id ? nameOf(data.agents, item.ask.agent_id) : null;
  if (!space) return null;
  return (
    <div className="proposal">
      {item.ask?.proposal ? <p><b>{who ? `If you say yes, ${who} will: ` : 'If you say yes: '}</b>{item.ask.proposal}</p> : (
        <p className="missing">{who ? `${who} did not say exactly what it will do.` : 'No agent has said exactly what it will do.'}{' '}
          {who && <button className="link" onClick={() => talk(space.id, `@${who} what exactly will you send or do for ${item.title}${item.company ? ` at ${item.company}` : ''} if I approve it?`)}>Ask {who}</button>}</p>
      )}
      {item.ask?.note && <p className="sub">{item.ask.note}</p>}
    </div>
  );
}

/** What another agent reported for a detail, with the choice between the two. */
export function Disagreement({ dispute: d }: { dispute: Dispute }) {
  const { data, act } = useHub();
  const settle = (use: boolean) => act({ action: 'settle_detail', event_id: d.event_id, name: d.name, use }, use ? `${d.name} updated` : 'Kept as it was');
  return (
    <div className="dispute">
      <p><b>{nameOf(data.agents, d.agent_id)}</b> found: {d.value}{d.source && ` (from ${d.source})`}</p>
      <div className="actions"><button className="btn small" aria-label={`Use ${d.value} for ${d.name}`} onClick={() => void settle(true)}>Use this</button>
        <button className="btn small plain" aria-label={`Keep the current ${d.name}`} onClick={() => void settle(false)}>Keep current</button></div>
    </div>
  );
}

/** The same title from the same company, saved as another item. */
export function Duplicates({ item, space }: { item: Item; space: Space }) {
  const { inspect } = useHub();
  if (!item.duplicates.length) return null;
  return (
    <div className="callout">
      <p><b>May be a duplicate.</b> The same title{item.company ? ` at ${item.company}` : ''} is also saved as:</p>
      <ul>{item.duplicates.map((d) => <li key={d.id}><button className="link" onClick={() => inspect({ type: 'item', id: d.id })}>{d.title}, {stageOf(space, d.stage)?.name ?? d.stage}</button></li>)}</ul>
    </div>
  );
}
