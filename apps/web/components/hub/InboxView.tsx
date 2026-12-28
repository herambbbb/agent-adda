'use client';

import { flushSync } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { bursts, type Burst, type Row } from '@/lib/hub/bursts';
import { shortTitle } from '@/lib/hub/deck';
import { readPrefs } from '@/lib/hub/prefs';
import { braked, IN_A_ROW, type Entry } from '@/lib/hub/timeline';
import AgentIcon from './AgentIcon';
import { paint } from './Art';
import { lookOf } from './HomeView';
import { ItemArt } from './Drawing';
import { useHub, type Outgoing } from './hub-context';
import { Icon } from './Icons';
import { still } from './motion';
import { Decide, Proposal } from './Request';
import { day, liveAgents, nameOf, plural, stageOf, teamOf, time, type Agent, type Overview, type Space } from './types';

/** What each agent has done with this message. */
function readers(data: Overview, space: Space, at: string): { seen: Agent[]; woken: Agent[]; waiting: Agent[] } {
  const seen: Agent[] = [], woken: Agent[] = [], waiting: Agent[] = [];
  for (const { agent_id, read_through } of space.agents) {
    const a = data.agents.find((x) => x.agent_id === agent_id);
    if (!a || a.removed_at || a.paused || a.connection === 'none') continue;
    const called = a.wake?.at && a.wake.error === '' && Date.parse(a.wake.at) >= Date.parse(at) - 10 * 60_000;
    (Date.parse(read_through) >= Date.parse(at) ? seen : called ? woken : waiting).push(a);
  }
  return { seen, woken, waiting };
}

/** The group chat. Beside the cards on a wide screen, a page of its own on a phone. */
export default function ChatView({ space, beside }: { space: Space; beside?: boolean }) {
  const { data, chats, older, outbox, go, now } = useHub();
  const [quiet, setQuiet] = useState(false);
  const chat = chats[space.id];
  const wanted = (e: Entry) => !quiet || e.type === 'message';
  const rows = bursts((chat?.entries ?? []).filter(wanted));
  const going = outbox.filter((m) => m.space_id === space.id);
  const team = teamOf(data, space);
  const lastOwn = rows.findLast((e) => e.type === 'message' && e.owner)?.key;

  const pinned = useRef(true);
  const scroller = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [far, setFar] = useState(false);
  const tail = rows.at(-1), last = tail && `${tail.key}${tail.at}`, lastGoing = going.at(-1)?.id;
  // Follow what is new only when the reader is already at the bottom.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [last, lastGoing, quiet]);
  // The keyboard and pictures change the height; stay at the bottom through that too.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const watch = new ResizeObserver(() => { if (pinned.current) el.scrollTop = el.scrollHeight; });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // Keep what is being read in place when earlier messages are added above it.
  const first = chat?.entries[0]?.key;
  const before = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && before.current !== null) el.scrollTop = el.scrollHeight - before.current;
    before.current = null;
  }, [first]);
  async function showEarlier() {
    const el = scroller.current;
    if (!el) return;
    setLoading(true);
    before.current = el.scrollHeight - el.scrollTop;
    await older(space.id, wanted);
    setLoading(false);
  }
  const down = () => { const el = scroller.current; el?.scrollTo({ top: el.scrollHeight, behavior: still() ? 'auto' : 'smooth' }); };

  return (
    <section className="chat" data-beside={beside || undefined} aria-label="Chat">
      <header className="chat-head">
        <span className="faces" aria-hidden="true">{team.slice(0, 4).map((a) => <AgentIcon key={a.agent_id} agents={data.agents} id={a.agent_id} size={30} />)}</span>
        <div className="two">{beside ? <h2>Group chat</h2> : <h1>Group chat</h1>}<span className="sub">{team.length ? team.map((a) => a.label).join(', ') : space.name}</span></div>
        <button className="round" aria-pressed={quiet} aria-label="Messages only" title="Messages only" onClick={() => { pinned.current = true; setQuiet(!quiet); }}><Icon name="filter" size={20} /></button>
      </header>
      <div className="feed" ref={scroller} onScroll={(e) => {
        const el = e.currentTarget, rest = el.scrollHeight - el.scrollTop - el.clientHeight;
        pinned.current = rest < 60; setFar(rest > 500);
      }}>
        <div className="lane">
          {chat?.more && <button className="btn earlier" disabled={loading} onClick={() => void showEarlier()}>{loading ? 'Loading' : 'Show earlier'}</button>}
          {rows.length === 0 && going.length === 0 && (chat?.entries.length ? <div className="empty"><p>No messages in what is loaded.</p></div> : (
            <div className="empty">
              <strong>{team.length ? 'Say hello to your agents' : 'No agents here yet'}</strong>
              <p>{team.length ? 'They read this at the start of each run and answer you first.' : 'Choose which agents work in this space.'}</p>
              {team.length === 0 && <button className="btn primary" onClick={() => go({ page: liveAgents(data).length ? 'settings' : 'connect' })}>{liveAgents(data).length ? 'Choose agents' : 'Connect an agent'}</button>}
            </div>
          ))}
          {rows.map((it, i) => {
            const prev = rows[i - 1], newDay = !prev || day(prev.at) !== day(it.at);
            return (
              <div key={it.key} className="entry">
                {newDay && <div className="day"><span>{day(it.at)}</span></div>}
                {it.type === 'message' ? <Message item={it} prev={newDay ? undefined : prev} /> : <Work burst={it} space={space} beside={beside} />}
                {it.key === lastOwn && going.length === 0 && <Receipt space={space} at={it.at} />}
              </div>
            );
          })}
          {going.map((m) => <Going key={m.id} message={m} />)}
          {going.length === 0 && chat && braked(chat.entries, now) && <p className="receipt">Your agents have written {IN_A_ROW} messages in a row. They wait here until you write.</p>}
        </div>
      </div>
      <button className="to-end round" data-show={far || undefined} inert={!far} aria-label="Go to the newest" onClick={down}><Icon name="down" size={20} /></button>
      <Composer space={space} team={team} sent={() => { pinned.current = true; }} />
    </section>
  );
}

const LONG = 420;
function Message({ item, prev }: { item: Entry; prev?: Row }) {
  const { data, inspect } = useHub();
  const [all, setAll] = useState(false);
  const text = item.text ?? '', long = text.length > LONG && !all;
  const same = prev?.type === 'message' && prev.owner === item.owner && prev.agent_id === item.agent_id && Date.parse(item.at) - Date.parse(prev.at) < 5 * 60_000;
  return (
    <div className={`msg${item.owner ? ' me' : ''}${same ? ' same' : ''}`}>
      <div className="msg-icon">{!same && !item.owner && (<AgentIcon agents={data.agents} id={item.agent_id} size={30} />)}</div>
      <div className="msg-body">
        {!same && <div className="msg-head">{item.owner ? <b className="hidden">You</b> : <button className="name" onClick={() => inspect({ type: 'agent', id: item.agent_id })}>{nameOf(data.agents, item.agent_id)}</button>}<time dateTime={item.at}>{time(item.at)}</time></div>}
        <p>{long ? `${text.slice(0, LONG - 60).trimEnd()}… ` : text}{long && <button className="link" onClick={() => setAll(true)}>Read all</button>}</p>
      </div>
    </div>
  );
}

function Going({ message: m }: { message: Outgoing }) {
  const { resend, discard } = useHub();
  return (
    <div className="msg me">
      <div className="msg-icon" />
      <div className="msg-body"><div className="msg-head"><b className="hidden">You</b><time dateTime={m.at}>{time(m.at)}</time></div>
        <p className={m.failed ? undefined : 'faint'}>{m.text}</p>
        {m.failed ? <div className="receipt bad" role="alert">Not sent. {m.failed} <button className="link" onClick={() => resend(m.id)}>Try again</button> <button className="link" onClick={() => discard(m.id)}>Delete</button></div>
          : <div className="receipt">Sending</div>}</div>
    </div>
  );
}

function Receipt({ space, at }: { space: Space; at: string }) {
  const { data } = useHub();
  const { seen, woken, waiting } = readers(data, space, at);
  if (!seen.length && !woken.length && !waiting.length) return null;
  const names = (list: Agent[]) => list.map((a) => a.label).join(', ');
  return <p className="receipt">{[seen.length > 0 && `Seen by ${names(seen)}.`, woken.length > 0 && `Woke ${names(woken)}.`, waiting.length > 0 && `${names(waiting)} will see it on the next run.`].filter(Boolean).join(' ')}</p>;
}

/** What an agent got done, as one quiet card: posters for what it found, and anything in its way. */
function Work({ burst: b, space, beside }: { burst: Burst; space: Space; beside?: boolean }) {
  const { data, inspect, pending, talk } = useHub();
  const [open, setOpen] = useState(false);
  const name = nameOf(data.agents, b.agent_id), run = b.runs.at(-1);
  const kind = (id?: string) => stageOf(space, id ?? '')?.kind;
  const asks = b.moved.filter((m) => kind(m.stage) === 'approval'), others = b.moved.filter((m) => kind(m.stage) !== 'approval');
  const did = [b.found.length && `found ${plural(b.found.length, space.item_one, space.item_many)}`,
    others.length && `moved ${plural(others.length, space.item_one, space.item_many)}`, asks.length && `asked for ${plural(asks.length, 'approval', 'approvals')}`].filter(Boolean).join(', ');
  const requests = asks.flatMap((m) => data.approvals.filter((a) => a.id === m.item_id && !pending.has(a.id)));
  const shown = open ? b.runs : [];
  return (
    <div className="work">
      <button className="work-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <AgentIcon agents={data.agents} id={b.agent_id} size={28} /><span><b>{name}</b> {did}</span><time dateTime={b.at}>{time(b.at)}</time><Icon name="down" size={14} /></button>
      {b.found.length > 0 && <ul className="reel" aria-label={`Found by ${name}`}>{b.found.map((e) => (
        <li key={e.key}><Poster space={space} small title={e.title ?? ''} company={e.company ?? null} score={e.score ?? null} onOpen={() => inspect({ type: 'item', id: e.item_id! })} /></li>))}</ul>}
      {run && !run.blockers && !open && <p className="work-said">{run.did?.split('\n')[0]}</p>}
      {run?.blockers && <div className="work-stuck"><p className="work-said">{run.blockers}</p><button className="btn soft small" onClick={() => talk(space.id, `@${name} `)}>Answer</button></div>}
      <div className="fold" data-open={open || undefined} inert={!open}><div><ul className="runs">
        {shown.map((r) => <li key={r.key}><button onClick={() => inspect({ type: 'report', id: r.key.slice(1) })}><time dateTime={r.at}>{time(r.at)}</time><span>{r.did}</span></button></li>)}
        {open && others.map((m) => <li key={m.key}><button onClick={() => inspect({ type: 'item', id: m.item_id! })}><time dateTime={m.at}>{time(m.at)}</time><span>Moved {m.title}{m.company && ` at ${m.company}`} to {stageOf(space, m.stage!)?.name ?? 'another step'}</span></button></li>)}
      </ul></div></div>
      {requests.map((r) => beside
        ? <p key={r.id} className="work-said ask-line">Asked you about <button className="link" onClick={() => inspect({ type: 'item', id: r.id })}>{r.title}</button>. It is on the card.</p>
        : <div key={r.id} className="ask" data-leaves><p className="work-said"><button className="link" onClick={() => inspect({ type: 'item', id: r.id })}>{r.title}{r.company && ` at ${r.company}`}</button>{r.ask?.proposal ? <>. {r.ask.proposal.replace(/[.\s]*$/, '.')} Shall&nbsp;I?</> : '. May I go ahead?'}</p>{!r.ask?.proposal && <Proposal item={r} />}<Decide item={r} space={space} plain /></div>)}
    </div>
  );
}

/** One thing on the list, as a little picture. */
export function Poster({ space, title, company, score, facts, note, small, current, onOpen }: { space: Space; title: string; company: string | null; score: number | null; facts?: string[]; note?: React.ReactNode; small?: boolean; current?: boolean; onOpen: () => void }) {
  const look = lookOf(space, { company, title });
  return (
    <button className="poster" data-small={small || undefined} aria-current={current ? 'true' : undefined} onClick={onOpen} style={paint(look.seed)}>
      <ItemArt space={space} item={{ company, title, score }} cell={small ? 6 : 8} />
      {score !== null && <span className="score" aria-label={`Fit ${score} out of 5`}>{Number(score).toFixed(1)}</span>}
      <span className="poster-words">{company && <span>{company}</span>}<b>{shortTitle(title)}</b>{facts?.map((f) => <span key={f}>{f}</span>)}{note}</span>
    </button>
  );
}

export function Fit({ score }: { score: number }) {
  return <span className="fit" aria-label={`Fit ${score} out of 5`}>{Number(score).toFixed(1)}</span>;
}
export function StageTag({ space, stage }: { space: Space; stage: string }) {
  const s = stageOf(space, stage);
  return <span className={`tag k-${s?.kind}`}>{s?.name ?? stage}</span>;
}

/** "@" at the end of what is typed offers the agents in this space. */
const MENTION = /(^|\s)@([^\s@]{0,20})$/;

function Composer({ space, team, sent }: { space: Space; team: Agent[]; sent: () => void }) {
  const { data, drafts, setDraft, send } = useHub();
  const draft = drafts[space.id] ?? '';
  const box = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(draft.length);
  const [pick, setPick] = useState(0);
  const [closed, setClosed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!choosing) return;
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !form.current?.contains(e.target as Node)) setChoosing(false); };
    window.addEventListener('pointerdown', away); window.addEventListener('keydown', away);
    return () => { window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', away); };
  }, [choosing]);
  const typed = MENTION.exec(draft.slice(0, caret));
  const options = typed && !closed ? team.filter((a) => a.label.toLowerCase().includes(typed[2].toLowerCase())) : [];
  const chosen = Math.min(pick, options.length - 1);
  // Longest name first, so "@Instinct agent" is not taken for "@Instinct".
  const to = [...team].sort((a, b) => b.label.length - a.label.length).find((a) => draft.toLowerCase().startsWith(`@${a.label.toLowerCase()} `));

  useEffect(() => { if (box.current?.value && window.matchMedia('(pointer: fine)').matches) box.current?.focus({ preventScroll: true }); }, []);

  function change(text: string, at: number) {
    setDraft(space.id, text); setCaret(at); setPick(0); setClosed(false);
  }
  function place(text: string, at: number) {
    // At once, so a letter typed straight after lands behind the name.
    flushSync(() => change(text, at));
    box.current?.focus(); box.current?.setSelectionRange(at, at);
  }
  function mention(a: Agent) {
    const start = caret - typed![2].length;
    place(`${draft.slice(0, start)}${a.label} ${draft.slice(caret)}`, start + a.label.length + 1);
  }
  function address(id: string) {
    const rest = to ? draft.slice(to.label.length + 2) : draft;
    const a = team.find((x) => x.agent_id === id);
    const text = a ? `@${a.label} ${rest}` : rest;
    setChoosing(false);
    place(text, text.length);
  }
  function submit() {
    const text = draft.trim();
    if (!text) return;
    sent();
    send(space.id, text);
    change('', 0);
    box.current?.focus();
  }

  const { asks } = readPrefs(space);
  return (
    <form className="composer" ref={form} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {options.length > 0 && (
        <ul className="suggest" id="mention-list" role="listbox" aria-label="Agents">
          {options.map((a, i) => (
            <li key={a.agent_id} id={`mention-${i}`} role="option" aria-selected={i === chosen} onPointerDown={(e) => { e.preventDefault(); mention(a); }}>
              <AgentIcon agents={data.agents} id={a.agent_id} size={22} />{a.label}
            </li>
          ))}
        </ul>
      )}
      {choosing && !options.length && <ul className="suggest" aria-label="Who should answer">
        <li><button type="button" aria-pressed={!to} onClick={() => address('')}><span className="icon"><Icon name="agents" size={18} /></span>Everyone</button></li>
        {team.map((a) => <li key={a.agent_id}><button type="button" aria-pressed={to === a} onClick={() => address(a.agent_id)}><AgentIcon agents={data.agents} id={a.agent_id} size={30} />{a.label}</button></li>)}
      </ul>}
      {asks.length > 0 && team.length > 0 && !options.length && !choosing && (!draft.trim() || draft.trim() === `@${to?.label}`) && <ul className="asks" aria-label="Quick messages">{asks.map((a) => <li key={a}><button type="button" onClick={() => { const text = to ? `@${to.label} ${a}` : a; place(text, text.length); }}>{a}</button></li>)}</ul>}
      <div className="compose">
        <button type="button" className="to" aria-expanded={choosing} aria-label={`To ${to?.label ?? 'everyone'}. Change`} onClick={() => setChoosing(!choosing)}>{to ? <AgentIcon agents={data.agents} id={to.agent_id} size={30} /> : <Icon name="agents" size={20} />}</button>
        <textarea ref={box} rows={1} maxLength={8000} value={draft} placeholder={to ? `Ask ${to.label}` : 'Message your agents'} aria-label={`Message ${space.name}`} aria-describedby="composer-note"
          aria-autocomplete="list" aria-controls={options.length ? 'mention-list' : undefined} aria-activedescendant={options.length ? `mention-${chosen}` : undefined}
          onChange={(e) => change(e.target.value, e.target.selectionStart)} onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (options.length) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setPick((chosen + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length); return; }
              if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); mention(options[chosen]); return; }
              if (e.key === 'Escape') { e.preventDefault(); setClosed(true); return; }
            }
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
          }} />
        <button className="send" aria-label="Send" disabled={!draft.trim()}><Icon name="up" size={18} /></button>
      </div>
      <p className="composer-note" id="composer-note">{team.length ? 'Agents can read this. Leave out passwords and keys.' : 'No agent is in this space yet.'}</p>
    </form>
  );
}
