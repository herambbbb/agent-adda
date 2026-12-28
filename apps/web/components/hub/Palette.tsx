'use client';

import { useEffect, useRef, useState } from 'react';
import { useAdd } from './AddItem';
import AgentIcon, { BrandIcon } from './AgentIcon';
import { useHub } from './hub-context';
import { Icon, SpaceIcon, type IconName } from './Icons';
import { capital, liveAgents, openSpaces, spaceOf, stageOf, stateOf, type Item } from './types';
import type { Page } from '@/lib/hub/route';

interface Hit { key: string; group: string; title: string; sub?: string; icon: React.ReactNode; go: () => void }

/** One box for every page, agent, space and item. Up and down choose, Enter opens. */
export default function Palette({ animate, close }: { animate: boolean; close: () => void }) {
  const { data, now, space, go, read, setBriefDone } = useHub();
  const add = useAdd();
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [found, setFound] = useState<{ q: string; items: Item[] } | null>(null);
  const [problem, setProblem] = useState('');
  const box = useRef<HTMLDialogElement>(null), list = useRef<HTMLUListElement>(null);
  const q = query.trim();
  useEffect(() => { box.current?.showModal(); }, []);
  useEffect(() => {
    if (!q) return;
    let live = true;
    const timer = setTimeout(() => {
      read({ search: q }).then((r) => { if (live) { setFound({ q, items: r.items }); setProblem(''); } }, (e) => { if (live) setProblem(e instanceof Error ? e.message : 'Search did not work'); });
    }, 120);
    return () => { live = false; clearTimeout(timer); };
  }, [q, read]);

  const page = (to: Page, title: string, icon: IconName, sub?: string): Hit => ({ key: to, group: 'Pages', title, sub, icon: <Icon name={icon} />, go: () => go({ page: to, pick: undefined }) });
  const has = (h: Hit) => !q || `${h.title} ${h.sub ?? ''}`.toLowerCase().includes(q.toLowerCase());
  const hits: Hit[] = [
    ...[page('home', 'Home', 'home', 'What needs you'), page('inbox', 'Chat', 'chat', 'Talk to your agents'),
      ...(space ? [page('items', capital(space.item_many), 'list', space.name)] : []),
      page('approvals', 'Approvals', 'check', 'Everything waiting, as a list'), page('playbook', 'Playbook', 'playbook', 'Profile, rules and lessons'),
      page('agents', 'Agents', 'agents'), page('connect', 'Connect an agent', 'add'), page('new-space', 'New space', 'star', 'Give your agents something new to do'), ...(space ? [page('settings', `${space.name} settings`, 'sliders', 'Look, cards, steps and agents')] : []),
      page('help', 'Help', 'help', 'How agents and approvals work'),
      { key: 'brief', group: 'Pages', title: 'Daily summary', sub: 'What happened while you were away', icon: <Icon name="sun" />, go: () => { setBriefDone(false); go({ page: 'home', pick: undefined }); } },
    ].filter(has),
    ...liveAgents(data).map((a): Hit => ({ key: a.agent_id, group: 'Agents', title: a.label, sub: stateOf(data, a, now).text, icon: <AgentIcon agents={data.agents} id={a.agent_id} size={24} />, go: () => go({ pick: { type: 'agent', id: a.agent_id } }) })).filter(has),
    ...(openSpaces(data).length > 1 ? openSpaces(data) : []).map((s): Hit => ({ key: s.id, group: 'Spaces', title: s.name, icon: <SpaceIcon icon={s.icon} />, go: () => go({ space: s.id, page: 'inbox', pick: undefined }) })).filter(has),
    // The last answer stays while the next one loads, so the list does not blink.
    ...(q && found ? found.items : []).map((j): Hit => {
      const of = spaceOf(data, j);
      return { key: j.id, group: 'Found by your agents', title: j.title, sub: [j.company, j.location, of && stageOf(of, j.stage)?.name].filter(Boolean).join(', '),
        icon: j.found_by ? <AgentIcon agents={data.agents} id={j.found_by} size={24} /> : <BrandIcon brand={null} letter={j.title} size={24} />, go: () => go({ space: j.space_id, page: 'items', pick: { type: 'item', id: j.id } }) };
    }),
  ];
  if (space && q.length > 2) hits.push({ key: 'add-item', group: 'Add', title: `Add “${q.length > 60 ? `${q.slice(0, 57)}…` : q}”`, sub: `To ${space.name}`, icon: <Icon name="add" />, go: () => { go({ page: 'items', pick: undefined }); void add(space, q); } });
  const chosen = Math.min(at, hits.length - 1);
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [chosen, query]);
  const choose = (h: Hit | undefined) => { if (h) { close(); h.go(); } };
  const searching = !!q && found?.q !== q && !problem;

  return (
    <dialog ref={box} className="palette" data-animate={animate || undefined} aria-label="Search" onClose={close} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="palette-in">
        <label className="palette-box"><Icon name="search" size={20} />
          <input autoFocus value={query} maxLength={200} placeholder={`Search ${space?.item_many ?? 'items'}, agents and pages`} aria-label="Search" role="combobox" aria-expanded={hits.length > 0} aria-controls="palette-list" aria-autocomplete="list"
            aria-activedescendant={hits.length ? `hit-${chosen}` : undefined} onChange={(e) => { setQuery(e.target.value); setAt(0); }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (hits.length) setAt((chosen + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length); }
              // Enter waits for the answer to what was typed, so it never opens an old match.
              if (e.key === 'Enter') { e.preventDefault(); if (!searching || (hits[chosen] && hits[chosen].group !== 'Found by your agents')) choose(hits[chosen]); }
            }} /></label>
        <ul id="palette-list" role="listbox" aria-label="Results" ref={list}>
          {hits.map((h, i) => (
            <li key={h.key} role="presentation">{h.group !== hits[i - 1]?.group && <span className="menu-label" aria-hidden="true">{h.group}</span>}
              <div id={`hit-${i}`} role="option" aria-selected={i === chosen} className="hit" onPointerMove={() => { if (i !== chosen) setAt(i); }} onClick={() => choose(h)}>
                {h.icon}<span className="two"><b>{h.title}</b>{h.sub && <span className="sub">{h.sub}</span>}</span></div></li>
          ))}
        </ul>
        {problem ? <p className="palette-note bad" role="alert">{problem}</p> : !hits.length && <p className="palette-note" role="status">{searching ? 'Searching' : `Nothing matches “${q}”`}</p>}
      </div>
    </dialog>
  );
}
