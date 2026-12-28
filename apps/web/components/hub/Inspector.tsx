'use client';

import { useEffect, useRef } from 'react';
import AgentIcon from './AgentIcon';
import AgentPanel from './AgentPanel';
import { useHub } from './hub-context';
import { Icon } from './Icons';
import ItemPanel from './ItemPanel';
import { useSheet } from './useSheet';
import type { Pick } from '@/lib/hub/route';
import { capital, day, liveAgents, nameOf, spaceOf, time } from './types';

/** Details of whatever is picked, beside the page it was picked from. A sheet that can be pulled down on a phone. */
export default function Inspector({ pick, leaving, close }: { pick: Pick; leaving: boolean; close: () => void }) {
  const { data, space } = useHub();
  const panel = useRef<HTMLElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const { id } = pick;
  useSheet(panel, leaving, id, close);
  // A page inside the panel starts at its own top.
  useEffect(() => { panel.current?.querySelector('.inspector-body')?.scrollTo(0, 0); }, [id, pick.part]);
  // When it covers the page, start reading inside it and return afterwards.
  useEffect(() => {
    if (!window.matchMedia('(max-width: 1099px)').matches) return;
    back.current ??= document.activeElement as HTMLElement;
    panel.current?.focus();
  }, [id]);
  useEffect(() => {
    if (!leaving) return;
    back.current?.focus();
    back.current = null;
  }, [leaving]);
  const kind = pick.type === 'agent' ? 'Agent' : pick.type === 'report' ? 'Report' : capital(space?.item_one ?? 'item');
  return (
    <>
    <div className="scrim" data-leaving={leaving || undefined} onClick={close} aria-hidden="true" />
    <aside className="inspector" data-leaving={leaving || undefined} inert={leaving} aria-label={`${kind} details`} ref={panel} tabIndex={-1}>
      <i className="grab phone" aria-hidden="true" />
      <div className="inspector-bar"><span>{kind}</span><button className="round" aria-label="Close panel" onClick={close}><Icon name="close" /></button></div>
      <div className="inspector-body" key={pick.type + pick.id}>
        {pick.type === 'item' ? <ItemPanel id={pick.id} />
          : pick.type === 'report' ? <ReportPanel id={pick.id} />
          : liveAgents(data).some((a) => a.agent_id === pick.id) ? <AgentPanel agent={data.agents.find((a) => a.agent_id === pick.id)!} part={pick.part} />
          : <p className="hint">{data.agents.some((a) => a.agent_id === pick.id) ? `${nameOf(data.agents, pick.id)} was removed from the hub.` : 'That agent is not in the hub.'}</p>}
      </div>
    </aside>
    </>
  );
}

function ReportPanel({ id }: { id: string }) {
  const { data, chats, inspect } = useHub();
  const stored = data.reports.find((r) => String(r.id) === id);
  // Older ones are only in the chat that was scrolled back to.
  const entry = stored ? undefined : Object.values(chats).flatMap((c) => c.entries).find((e) => e.key === `r${id}`);
  const r = stored ?? (entry && { ...entry, did: entry.did ?? '', next_steps: entry.next_steps ?? null, blockers: entry.blockers ?? null, created_at: entry.at });
  if (!r) return <p className="hint">This report is too old to be loaded here. Find it with Show earlier in Chat.</p>;
  return (
    <>
      <header className="panel-title with-icon"><AgentIcon agents={data.agents} id={r.agent_id} size={40} />
        <div><h2 tabIndex={-1}>{nameOf(data.agents, r.agent_id)}</h2><p className="meta">{day(r.created_at)}, {time(r.created_at)}{spaceOf(data, r) && `, in ${spaceOf(data, r)!.name}`}</p></div></header>
      {r.blockers && <div className="callout bad"><h3>Blocked</h3><p>{r.blockers}</p></div>}
      <h3>What it did</h3><p>{r.did}</p>
      {r.next_steps && <><h3>Next</h3><p>{r.next_steps}</p></>}
      <div className="actions"><button className="btn" onClick={() => inspect({ type: 'agent', id: r.agent_id })}>Open {nameOf(data.agents, r.agent_id)}</button></div>
    </>
  );
}
