'use client';

import { useEffect, useState } from 'react';
import { seedOf, shortPay, shortTitle } from '@/lib/hub/deck';
import { lookIn, readPrefs } from '@/lib/hub/prefs';
import { NUDGE } from '@/lib/hub/silence';
import AgentIcon from './AgentIcon';
import { paint, type Place } from './Art';
import Deck, { SWIPED_KEY, type DeckCard } from './Deck';
import { Drawing, ItemArt, type Subject } from './Drawing';
import { useHub, type Hub } from './hub-context';
import { Icon } from './Icons';
import { claimIn, needCount, problems, silent, stuckId } from './needs';
import { wentQuiet } from './Request';
import { ago, detailsOf, liveAgents, nameOf, openSpaces, plural, setupLeft, spaceOf, stateOf, teamOf, type Fresh, type Item, type Lesson, type Quiet, type Space } from './types';

const DAY_MS = 86_400_000;
export const noStage = (s: Space) => s.stages.find((x) => x.id === 'skipped') ?? s.stages.find((x) => x.kind === 'closed');
export const yesStage = (s: Space) => s.stages.find((x) => x.kind === 'approved');
export const doneStage = (s: Space) => s.stages.find((x) => x.kind === 'done');

/** Everything that waits for the owner, as one stack: what is urgent first, then what is new. */
function useCards(): DeckCard[] {
  const hub = useHub();
  const { data, now, pending, undone, brief, setBriefDone, inspect, move, settleLesson, talk, tell, act } = hub;
  const { list: later, hide, unhide } = hub.later;
  const putOff = (id: string) => { hide(id); tell('Put aside', () => unhide(id)); };
  const [edits, setEdits] = useState<Record<string, string>>({});
  const cards: DeckCard[] = [];
  const open = <T extends { id: string; space_id: string | null }>(list: T[]) => list.filter((x) => !pending.has(x.id) && spaceOf(data, x));

  const item = (j: Item, kind: 'ask' | 'claim' | 'fresh' | 'unsure' | 'stuck', by: string | null, why: string | null): DeckCard | null => {
    const space = spaceOf(data, j)!, told = kind === 'claim' || kind === 'unsure', yes = told ? doneStage(space) : yesStage(space), no = noStage(space);
    if (!yes || !no) return null;
    const prefs = readPrefs(space);
    if (kind === 'stuck') return {
      id: j.id, name: `${j.title}${j.company ? ` at ${j.company}` : ''}`, face: <JobFace item={j} kind={kind} by={by} why={why} />,
      yes: { label: 'Try again', run: () => void move(j, j.stage) }, no: { label: prefs.no, run: () => void move(j, no.id) }, more: { label: 'Details', run: () => inspect({ type: 'item', id: j.id }) },
    };
    return {
      id: j.id, name: `${j.title}${j.company ? ` at ${j.company}` : ''}`, face: <JobFace item={j} kind={kind} by={by} why={why} />,
      yes: { label: told ? `Mark ${yes.name.toLowerCase()}` : prefs.yes, run: () => void move(j, yes.id) },
      no: told ? { label: 'Not now', icon: 'clock', run: () => putOff(j.id) } : { label: prefs.no, run: () => void move(j, no.id) },
      more: { label: 'Details', run: () => inspect({ type: 'item', id: j.id }) },
    };
  };

  if (brief) {
    cards.push({ id: 'brief', name: 'Summary', face: <Words tone={1} draw={{ street: brief.greeting === 'Good evening' ? 'night' : 'day' }} top="While you were away" title={brief.greeting} lines={brief.lines ?? ['Getting the news']} />,
      solo: true, yes: { label: 'Start', icon: 'forward', run: () => setBriefDone(true) }, no: { label: 'Got it', icon: 'check', run: () => setBriefDone(true) } });
  }
  cards.push(...setupCards(hub));
  const fresh = open(data.fresh), claims = fresh.filter(claimIn);
  const items = [
    ...open(data.unsure).filter((j) => !later.includes(j.id)).map((j) => j.unsure ? item(j, 'unsure', j.unsure.agent_id, null) : item(j, 'stuck', j.stuck?.agent_id ?? null, j.stuck?.note ?? null)),
    ...open(data.approvals).map((j) => item(j, 'ask', j.ask?.agent_id ?? j.found_by, j.ask?.proposal ?? null)),
    ...claims.filter((j) => !later.includes(j.id)).map((j) => item(j, 'claim', j.said!.agent_id, j.said!.note)),
  ];
  cards.push(...items.filter((c) => c !== null));
  for (const p of problems(data, now)) {
    const id = stuckId(p), name = nameOf(data.agents, p.agent_id), space = openSpaces(data).find((x) => x.id === p.reply);
    if (later.includes(id)) continue;
    cards.push({ id, name: `${name} needs help`, face: <Words tone={2} draw="lifebuoy boat sea" agent={p.agent_id} top={name} title={p.blocked ? 'I am stuck' : 'Needs a look'} lines={[p.blocked ? p.text.replace(/^is blocked: /, '') : `${name} ${p.text}`]} />,
      yes: space ? { label: 'Answer', icon: 'chat', run: () => { hide(id); talk(space.id, `@${name} `); } }
        : { label: 'Fix', icon: 'sliders', run: () => { hide(id); inspect({ type: 'agent', id: p.agent_id }); } },
      no: { label: 'Not now', icon: 'clock', run: () => putOff(id) }, more: { label: 'Details', run: () => inspect({ type: 'agent', id: p.agent_id }) } });
  }
  for (const s of silent(data, now).filter((x) => !later.includes(x.id) && !pending.has(x.id))) {
    const { agent: a, id } = s, when = whenOf(s.at), wake = () => void hub.during(id, async () => {
      const out = await act({ action: 'test_wake', agent_id: a.agent_id });
      if (!out) return;
      if (out.problem) tell(String(out.problem)); else { hide(id); tell(`${a.label} was woken`); }
    });
    const copy = () => { navigator.clipboard.writeText(NUDGE).then(() => { hide(id); tell(`Copied. Paste it to ${a.label}`, () => unhide(id)); }, () => tell('Could not copy. Open Details for its check-ins')); };
    cards.push({ id, name: `${a.label} is quiet`, face: <Words tone={0} draw="alarm moon" agent={a.agent_id} top={a.label} title={s.why === 'late' ? 'Running late' : 'Never finished'}
      lines={[s.why === 'late' ? `It was due ${when}. It last ran ${ago(a.last_check_in, now)}.` : `It started a run ${when} and never said how it ended.`, a.wake ? 'You can wake it from here.' : `Copy a message and paste it to ${a.label} to start a run.`]} />,
      yes: a.wake ? { label: 'Wake it', icon: 'forward', run: wake } : { label: 'Copy message', run: copy },
      no: { label: 'Not now', icon: 'clock', run: () => putOff(id) }, more: { label: 'Details', run: () => inspect({ type: 'agent', id: a.agent_id }) } });
  }
  for (const l of data.lessons.filter((x) => x.status === 'proposed' && !pending.has(x.id))) {
    const text = edits[l.id];
    cards.push({ id: l.id, name: `Playbook idea: ${l.title}`, face: <IdeaFace lesson={l} text={text} change={(t) => setEdits((old) => ({ ...old, [l.id]: t }))} />,
      yes: { label: 'Add', run: () => void settleLesson(l, 'approved', text?.trim() || l.body) }, no: { label: 'Skip', run: () => void settleLesson(l, 'rejected') },
      more: { label: text === undefined ? 'Edit' : 'Cancel edit', run: () => setEdits((old) => { const next = { ...old }; if (l.id in next) delete next[l.id]; else next[l.id] = l.body; return next; }) } });
  }
  for (const q of open(data.quiet)) cards.push(quietCard(q, hub));
  for (const j of fresh) if (!claims.includes(j)) { const c = item(j, 'fresh', j.found_by, j.said?.note ?? j.notes); if (c) cards.push(c); }
  // What was just undone comes straight back to the top.
  const back = cards.findIndex((c) => c.id === undone);
  if (back > 0) cards.unshift(...cards.splice(back, 1));
  return cards;
}

/** The first setup, one card for each step that is left. */
function setupCards({ data, act, during, go, pending, tell }: Hub): DeckCard[] {
  const step = (id: string, name: string, tone: number, draw: string, lines: string[], yes: DeckCard['yes']): DeckCard => ({
    id: `setup-${id}`, name, face: <Words tone={tone} draw={draw} top="Set up" title={name} lines={lines} />, yes: { icon: 'forward', ...yes },
    no: { label: 'Skip', run: () => void during(`setup-${id}`, async () => { await act({ action: 'seen', id: `setup-${id}` }); }) },
  });
  const played = (yes: boolean) => void during('setup-practice', async () => { if (await act({ action: 'seen', id: 'setup' })) tell(yes ? 'That was a yes. You are ready' : 'That was a no. You are ready'); });
  return setupLeft(data).map((s) => ({
    space: () => step('space', 'Choose what your agents work on', 1, 'sailboat palm sea', ['A trip, a flat hunt, a birthday. Each gets its own space.'], { label: 'Choose', run: () => go({ page: 'new-space' }) }),
    agent: () => step('agent', 'Connect your first agent', 8, 'robot antenna', ['Use one you already have, such as Claude, ChatGPT or Grok.'], { label: 'Connect', run: () => go({ page: 'connect' }) }),
    profile: () => step('profile', 'Tell them about you', 2, 'house tree', ['Four short questions, so agents do not have to guess.'], { label: 'Start', run: () => go({ page: 'playbook' }) }),
    practice: (): DeckCard => ({
      id: 'setup-practice', name: 'Practice approval', face: <Words tone={4} draw="cup plate" top="Practice" title="Book a table for two?" lines={['This is how an agent asks you. Swipe right for yes, left for no.', 'Nothing is booked. This one is only practice.']} />,
      yes: { label: 'Yes', run: () => played(true) }, no: { label: 'No', run: () => played(false) },
    }),
  })[s]()).filter((c) => !pending.has(c.id));
}

/** "today at 4:30 PM", "on 25 Dec at 4:30 PM". */
function whenOf(at: number): string {
  const d = new Date(at), t = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${d.toDateString() === new Date().toDateString() ? 'today' : `on ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`} at ${t}`;
}

/** An application that has gone quiet, with a way to have an agent chase it. */
function quietCard(q: Quiet, { data, act, during, send, go, inspect, now, wide }: Hub): DeckCard {
  const space = spaceOf(data, q)!;
  const team = teamOf(data, space).filter((a) => !a.paused && a.connection !== 'none'), agent = team.find((a) => a.agent_id === q.agent_id) ?? team[0];
  const jobs = space.template === 'jobs', { remind } = readPrefs(space), done = doneStage(space)!.name.toLowerCase();
  const days = Math.floor((now - Date.parse(q.applied_at)) / DAY_MS), what = q.company ? `${q.title} at ${q.company}` : q.title;
  const say = (ask: boolean) => void during(q.id, async () => {
    if (!(await act({ action: 'follow_up', item_id: q.id, ...(ask ? { asked: agent!.label } : {}) }, ask ? undefined : `You will be reminded again in ${remind} days`)) || !ask) return;
    send(space.id, `@${agent!.label} please follow up on ${what}. ${jobs ? `We applied ${days} days ago and no reply is recorded. Check for a reply first.` : `It has been ${done} for ${days} days with no news. Check where it stands first.`} If there is ${jobs ? 'none' : 'nothing new'}, post the message you would send here and wait for my OK before sending it.`);
    go({ space: space.id, page: wide ? 'home' : 'inbox', pick: undefined });
  });
  return { id: q.id, name: `Follow up on ${what}`, face: <Words tone={lookIn(readPrefs(space), seedOf(q.company ?? q.title)).seed} draw="mailbox tree" agent={agent?.agent_id} top={q.company ?? space.name} title={jobs ? `${days} days, no reply` : `${days} days, no news`} lines={[shortTitle(q.title), agent ? `${agent.label} can check for a reply and write a follow-up. You see it before it goes.` : 'Connect an agent to follow up.']} />,
    yes: agent ? { label: 'Follow up', icon: 'chat', run: () => say(true) } : { label: 'OK', run: () => say(false) }, no: { label: 'Not now', icon: 'clock', run: () => say(false) }, more: { label: 'Details', run: () => inspect({ type: 'item', id: q.id }) } };
}

const FACTS = ['location', 'experience', 'price', 'dates', 'cancellation', 'quote'];
export function factsOf(space: Space, j: Item): string[] {
  const { facts } = readPrefs(space);
  if (facts) { const all = new Map(detailsOf(space, j).map(([k, v]) => [k.toLowerCase(), k === 'Pay' ? shortPay(v) ?? '' : v])); return facts.map((f) => all.get(f.toLowerCase()) ?? '').filter((v) => v && v.length <= 48); }
  return [shortPay(j.comp), ...detailsOf(space, j).filter(([k]) => FACTS.includes(k.toLowerCase())).map(([, v]) => v)].filter((v): v is string => !!v && v.length <= 40).slice(0, 4);
}

/** The picture for an item: its own, in the colours and scene of its space. */
export function lookOf(space: Space, j: { company: string | null; title: string }): { seed: number; place?: Place } {
  return lookIn(readPrefs(space), seedOf(j.company ?? j.title)) as { seed: number; place?: Place };
}

function JobFace({ item: j, kind, by, why }: { item: Item | Fresh; kind: 'ask' | 'claim' | 'fresh' | 'unsure' | 'stuck'; by: string | null; why: string | null }) {
  const { data, now } = useHub();
  const space = spaceOf(data, j)!, look = lookOf(space, j), who = by ? nameOf(data.agents, by) : 'An agent', jobs = space.template === 'jobs';
  const flag = j.duplicates.length ? 'May be a duplicate. Check the details.' : j.disputes.length ? 'Agents disagree on a detail.' : '';
  return (
    <div className="face" style={paint(look.seed)}>
      <ItemArt space={space} item={j} live />
      {j.score !== null && <span className="score" aria-label={`Fit ${j.score} out of 5`}>{Number(j.score).toFixed(1)}</span>}
      <div className="face-body"><div className="face-top"><b>{j.company ?? space.name}</b></div>
        <h2 className="face-title">{shortTitle(j.title)}</h2>
        <ul className="chips">{factsOf(space, j).map((f) => <li key={f}>{f}</li>)}</ul>
        <div className="why">{by ? <AgentIcon agents={data.agents} id={by} size={26} /> : <span className="icon you" style={{ width: 26, height: 26 }}><Icon name="person" size={15} /></span>}
          <div><b>{kind === 'stuck' ? 'Three tries, still not finished' : kind === 'unsure' ? (jobs ? 'Did this application go out?' : 'Was this done?') : kind === 'claim' ? `${who} says it already applied` : kind === 'ask' ? `${who} will, if you approve` : by ? `Found by ${who} ${ago(j.created_at, now)}` : `Added by you ${ago(j.created_at, now)}`}</b>
            <p>{kind === 'unsure' ? `${wentQuiet(j, who, now)} If it did not happen, open Details.` : kind === 'claim' ? 'Did you OK this? Marking it applied stops anyone sending it twice.' : why ?? (kind === 'stuck' ? 'No agent said what stopped it.' : kind === 'ask' ? 'It did not say exactly what. Ask in chat first if you are unsure.' : jobs ? 'Nobody has applied yet.' : 'Nothing has been done about it yet.')}</p></div></div>
        {flag && <p className="face-flag">{flag}</p>}
      </div>
    </div>
  );
}

function Words({ tone: seed, draw, agent, top, title, lines }: { tone: number; draw: string | Subject; agent?: string; top: string; title: string; lines: string[] }) {
  const { data } = useHub();
  return (
    <div className="face" style={paint(seed)}>
      <Drawing of={typeof draw === 'string' ? { q: draw } : draw} live />
      <div className="face-body"><div className="face-top">{agent && <AgentIcon agents={data.agents} id={agent} size={26} />}<b>{top}</b></div><h2 className="face-title">{title}</h2><div className="face-lines">{lines.map((l) => <p key={l}>{l}</p>)}</div></div>
    </div>
  );
}

function IdeaFace({ lesson: l, text, change }: { lesson: Lesson; text?: string; change: (t: string) => void }) {
  const { data } = useHub();
    return (
    <div className="face" data-idea style={paint(4)}>
      <Drawing of={{ q: 'lightbulb books' }} live />
      <div className="face-body"><div className="face-top"><AgentIcon agents={data.agents} id={l.agent_id} size={26} /><b>{nameOf(data.agents, l.agent_id)} has an idea</b></div><h2 className="face-title">{l.title}</h2>
        {text === undefined ? <div className="face-lines"><p>{l.body}</p></div> : <textarea aria-label={`Lesson: ${l.title}`} rows={4} maxLength={2000} value={text} onChange={(e) => change(e.target.value)} />}
        <p className="face-note">If you add it, {spaceOf(data, l) ? `every agent in ${spaceOf(data, l)!.name}` : 'every agent'} follows it.</p></div>
    </div>
  );
}

export default function HomeView() {
  const { data, go, now, inspect, later, pending } = useHub();
  const cards = useCards();
  const agents = liveAgents(data);
  const left = cards.filter((c) => c.id !== 'brief').length;
  // The hint goes once swiping has been learned.
  const [learned, setLearned] = useState(true);
  useEffect(() => { setLearned(!!localStorage.getItem(SWIPED_KEY)); }, []);
  // The same number as on the tab.
  const needs = needCount(data, now, later.list, pending), finds = data.fresh.filter((j) => !pending.has(j.id)).length, stuck = problems(data, now).filter((x) => x.blocked).length;
  const title = needs ? (needs === 1 ? '1 needs you' : `${needs} need you`) : finds ? plural(finds, 'new find', 'new finds') : setupLeft(data).length ? 'Set up your hub' : left ? plural(left, 'thing', 'things') : 'All clear';
  const news = [stuck && `${plural(stuck, 'agent', 'agents')} stuck`, needs && finds && plural(finds, 'new find', 'new finds')].filter(Boolean).join(', ');
  return (
    <div className="home">
      <header className="home-head">
        <div><h1 className="big">{title}</h1><p className="sub">{left ? (learned && news) || 'Swipe right for yes, left for no' : 'Your agents will bring you the next one'}</p></div>
        <button className="faces" aria-label={`Agents: ${agents.map((a) => a.label).join(', ')}`} onClick={() => go({ page: 'agents', pick: undefined })}>{agents.slice(0, 4).map((a) => <AgentIcon key={a.agent_id} agents={data.agents} id={a.agent_id} size={34} />)}</button>
      </header>
      {cards.length ? <Deck cards={cards} /> : (
        <div className="calm"><div className="face" style={paint(1)}><Drawing of={{ q: 'sailboat lighthouse sea' }} live /></div>
          <ul className="status">{agents.map((a) => { const s = stateOf(data, a, now); return <li key={a.agent_id}><button onClick={() => inspect({ type: 'agent', id: a.agent_id })}><AgentIcon agents={data.agents} id={a.agent_id} size={36} /><span className="two"><b>{a.label}</b><span className={`state s-${s.tone}`}>{s.text}</span></span></button></li>; })}</ul></div>
      )}
      <span className="hidden" role="status">{plural(left, 'thing', 'things')} to decide</span>
    </div>
  );
}
