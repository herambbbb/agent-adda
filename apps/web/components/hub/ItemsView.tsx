'use client';

import { useUrl } from './useUrl';
import { useEffect, useState } from 'react';
import { shortPay, shortTitle } from '@/lib/hub/deck';
import AddItem from './AddItem';
import { factsOf } from './HomeView';
import AgentIcon from './AgentIcon';
import Empty from './Empty';
import { useHub } from './hub-context';
import { Fit, Poster, StageTag } from './InboxView';
import { Icon } from './Icons';
import { aOne, capital, detailsOf, nameOf, shortDate, stageOf, type Item, type Space } from './types';

const PAGE = 48;
const LOOK_KEY = 'hub-look';
const SORTS = [['best', 'What to do next'], ['fit', 'Best fit'], ['new', 'Newest'], ['pay', 'Highest pay'], ['name', 'Company']] as const;
type Sort = (typeof SORTS)[number][0];
interface View { key: string; label: string; stages: string[] }

/** One view for each step, with everything that ended kept in Archived. */
function viewsOf(space: Space): View[] {
  return [
    { key: 'all', label: 'All open', stages: space.stages.filter((s) => s.kind !== 'closed').map((s) => s.id) },
    ...space.stages.filter((s) => s.kind !== 'closed').map((s) => ({ key: s.id, label: s.name, stages: [s.id] })),
    { key: 'archived', label: 'Archived', stages: space.stages.filter((s) => s.kind === 'closed').map((s) => s.id) },
  ];
}

/** The details that get a column of their own. A job's are fixed; other spaces use their first four. */
function columnsOf(space: Space): string[] {
  return space.template === 'jobs' ? ['Experience', 'Location', 'Pay'] : space.fields.filter((f) => f.toLowerCase() !== 'company').slice(0, 4);
}

export default function ItemsView({ space }: { space: Space }) {
  const { data, read, inspect, place } = useHub();
  const views = viewsOf(space);
  const [view, setView] = useUrl<string>('view', 'all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useUrl<Sort>('sort', 'best', SORTS.map(([k]) => k));
  const [min, setMin] = useUrl<string>('fit', '');
  const [days, setDays] = useUrl<string>('days', '');
  const [paid, setPaid] = useUrl('pay', '' as '' | '1'), pay = paid === '1', setPay = (on: boolean) => setPaid(on ? '1' : '');
  const [limit, setLimit] = useState(PAGE);
  const [list, setList] = useState<{ view: string; items: Item[]; total: number } | null>(null);
  const [problem, setProblem] = useState('');
  const [look, setLook] = useState<'cards' | 'rows'>('cards');
  const [tuning, setTuning] = useState(false);
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (localStorage.getItem(LOOK_KEY) === 'rows') setLook('rows'); }, []);
  const chooseLook = (to: 'cards' | 'rows') => { setLook(to); localStorage.setItem(LOOK_KEY, to); };
  const counts = data.counts.spaces[space.id] ?? {};
  const search = query.trim();
  const current = views.find((v) => v.key === view) ?? views[0];
  const stages = current.stages.join(',');
  const filtered = !!(search || min || days || pay);
  const hasPay = space.template === 'jobs' || space.fields.some((f) => ['pay', 'price'].includes(f.toLowerCase()));

  useEffect(() => {
    let live = true;
    // Waits for a pause in typing.
    const timer = setTimeout(async () => {
      try {
        const page = await read({ items: space.id, stages, q: search, sort, min, days, pay: pay ? '1' : '', limit: String(limit) });
        if (live) { setList({ view, ...page }); setProblem(''); }
      } catch (e) { if (live) setProblem(e instanceof Error ? e.message : 'The list did not load'); }
    }, search ? 200 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [read, space.id, stages, view, search, sort, min, days, pay, limit, data.token]);

  const items = list?.view === view ? list.items : null;
  const columns = columnsOf(space);
  const clear = () => { setQuery(''); setMin(''); setDays(''); setPay(false); };
  const header = (key: Sort, label: string) => (
    <button aria-label={`Sort by ${label.toLowerCase()}`} onClick={() => setSort(sort === key ? 'best' : key)}>{label}{sort === key && <Icon name="down" size={12} />}</button>
  );
  const sorted = (key: Sort) => (sort === key ? (key === 'name' ? 'ascending' : 'descending') : undefined);

  return (
    <div className="listing">
      <div className="finder">
      <div className="views" role="group" aria-label="Views">
        {views.map((v) => {
          const n = v.stages.reduce((sum, s) => sum + (counts[s] ?? 0), 0);
          if (!n && v.key !== 'all' && current.key !== v.key) return null;
          return <button key={v.key} aria-pressed={current.key === v.key} onClick={() => { setView(v.key); setLimit(PAGE); }}>{v.label}<span>{n}</span></button>;
        })}
      </div>
        <input className="desk" type="search" placeholder={`Search ${space.item_many}`} aria-label={`Search ${space.item_many}`} value={query} maxLength={200} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} />
        <button className="round desk" aria-label={`Add ${aOne(space.item_one)}`} aria-expanded={adding} aria-pressed={adding} onClick={() => { setAdding(!adding); setTuning(false); }}><Icon name="add" size={20} /></button>
        <button className="round" aria-label="Sort, filter and add" aria-expanded={tuning} aria-pressed={tuning || sort !== 'best' || !!(min || days || pay)} onClick={() => { setTuning(!tuning); setAdding(false); }}><Icon name="sliders" size={20} /></button>
        <button className="round desk" aria-label={look === 'cards' ? 'Show as a list' : 'Show as cards'} onClick={() => chooseLook(look === 'cards' ? 'rows' : 'cards')}><Icon name={look === 'cards' ? 'list' : 'cards'} size={20} /></button>
      </div>
      <div className="fold" data-open={adding || undefined} inert={!adding}><div><AddItem key={space.id} space={space} done={() => setAdding(false)} /></div></div>
      <div className="fold" data-open={tuning || undefined} inert={!tuning}><div><div className="tools">
        <div className="phone"><button type="button" className="btn" onClick={() => { setAdding(true); setTuning(false); }}><Icon name="add" size={18} />Add {aOne(space.item_one)}</button>
          <button type="button" className="btn" onClick={() => chooseLook(look === 'cards' ? 'rows' : 'cards')}><Icon name={look === 'cards' ? 'list' : 'cards'} size={18} />{look === 'cards' ? 'Show as a list' : 'Show as cards'}</button></div>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          {SORTS.filter(([k]) => hasPay || k !== 'pay').map(([k, label]) => <option key={k} value={k}>{k === 'name' && space.template !== 'jobs' ? 'Name' : label}</option>)}
        </select>
        <select aria-label="Fit" value={min} onChange={(e) => setMin(e.target.value)}><option value="">Any fit</option><option value="3">Fit 3 and up</option><option value="4">Fit 4 and up</option></select>
        <select aria-label="Date" value={days} onChange={(e) => setDays(e.target.value)}><option value="">Any date</option><option value="1">Last day</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select>
        {hasPay && <label className="check"><input type="checkbox" checked={pay} onChange={(e) => setPay(e.target.checked)} />{space.template === 'jobs' ? 'Shows pay' : 'Shows price'}</label>}
      </div></div></div>
      {problem && <p className="notice bad" role="alert">{problem}</p>}
      <div className="table-wrap" key={view + look}>
        {!items ? (!problem && <div className={look === 'cards' ? 'wall' : 'ghosts'} role="status" aria-label="Loading">{Array.from({ length: 6 }, (_, i) => <div key={i} className="ghost" data-poster={look === 'cards' || undefined} />)}</div>)
          : items.length === 0 ? (
            <Empty draw={filtered ? 'binoculars mountains' : 'tent campfire'} tone={filtered ? 5 : 7} title={filtered ? `No ${space.item_many} match` : view === 'all' ? `No ${space.item_many} yet` : `Nothing in ${current.label}`}>
              {filtered ? <button className="btn" onClick={clear}>Clear search and filters</button> : view === 'all' && <><p>What your agents find appears here.</p><button className="btn" onClick={() => setAdding(true)}>Add one yourself</button></>}</Empty>
          ) : look === 'cards' ? (
            <ul className="wall">{items.map((j) => <li key={j.id}><Poster space={space} title={j.title} company={j.company} score={j.score} current={place.pick?.id === j.id} onOpen={() => inspect({ type: 'item', id: j.id })}
              facts={factsOf(space, j).slice(0, 2)} note={<span className="poster-note">{stageOf(space, j.stage)?.name}{j.unconfirmed && ', unconfirmed'}{(j.duplicates.length > 0 || j.disputes.length > 0) && `, ${j.duplicates.length ? 'may be a duplicate' : 'agents disagree'}`}</span>} /></li>)}</ul>
          ) : (
            <table className="table" onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
              const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('.row-title')];
              const next = rows[rows.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)];
              if (next) { e.preventDefault(); next.focus(); }
            }}>
              <thead><tr>
                <th scope="col" aria-sort={sorted('name')}>{space.template === 'jobs' ? header('name', 'Company and title') : header('name', capital(space.item_one))}</th>
                <th scope="col" className="num" aria-sort={sorted('fit')}>{header('fit', 'Fit')}</th>
                {columns.map((c, i) => <th key={c} scope="col" className={`c${i}`} aria-sort={c === 'Pay' || c === 'Price' ? sorted('pay') : undefined}>{c === 'Pay' || c === 'Price' ? header('pay', c) : c}</th>)}
                <th scope="col" className="date" aria-sort={sorted('new')}>{header('new', 'Date')}</th>
                <th scope="col">Stage</th>
                <th scope="col" className="by">Found by</th>
              </tr></thead>
              <tbody>{items.map((j) => {
                const facts = new Map(detailsOf(space, j).map(([k, v]) => [k.toLowerCase(), k === 'Pay' ? shortPay(v) ?? '' : v]).filter(([, v]) => v) as [string, string][]);
                return (
                  <tr key={j.id} aria-selected={place.pick?.id === j.id} onClick={(e) => { if (!window.getSelection()?.toString() && !(e.target as HTMLElement).closest('button')) inspect({ type: 'item', id: j.id }); }}>
                    <th scope="row"><button className="row-title" data-item={j.id} onClick={() => inspect({ type: 'item', id: j.id })}>
                      {j.company && <span className="sub">{j.company}</span>}<b>{shortTitle(j.title)}</b></button>
                      {(j.duplicates.length > 0 || j.disputes.length > 0) && <span className="flag">{j.duplicates.length ? 'May be a duplicate' : 'Agents disagree'}</span>}</th>
                    <td className="num">{j.score !== null ? <Fit score={j.score} /> : <span className="none" aria-label="Not scored">–</span>}</td>
                    {columns.map((c, i) => <td key={c} className={`c${i}`}>{facts.has(c.toLowerCase()) ? <span className="cut">{facts.get(c.toLowerCase())}</span> : <None />}</td>)}
                    <td className="date"><time dateTime={j.posted_on ?? j.created_at} title={j.posted_on ? 'Posted' : 'Found; the posting date is not known'}>{shortDate(j.posted_on ?? j.created_at)}</time></td>
                    <td className="stage">{stageOf(space, j.stage) && <StageTag space={space} stage={j.stage} />}{j.unconfirmed && <span className="flag">Unconfirmed</span>}</td>
                    <td className="by">{j.found_by && <span title={nameOf(data.agents, j.found_by)}><AgentIcon agents={data.agents} id={j.found_by} size={20} /><span className="hidden">{nameOf(data.agents, j.found_by)}</span></span>}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          )}
        {items && list!.total > items.length && <button className="btn earlier" onClick={() => setLimit(limit + PAGE)}>Show more of {list!.total}</button>}
      </div>
    </div>
  );
}

function None() { return <span className="none">Not shown</span>; }
