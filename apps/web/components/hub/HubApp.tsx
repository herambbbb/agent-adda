'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { askSample } from '@/lib/hub/sample';
import { useNow } from '@/lib/use-now';
import { shortTitle } from '@/lib/hub/deck';
import { readPlace, writePlace, type Page, type Place } from '@/lib/hub/route';
import { withNewest, withOlder, type Chat, type Entry } from '@/lib/hub/timeline';
import AgentIcon from './AgentIcon';
import AgentsView from './AgentsView';
import Art, { paint } from './Art';
import Empty from './Empty';
import ApprovalsView from './ApprovalsView';
import ConnectView from './ConnectView';
import { HubContext, type Act, type Hub, type Outgoing, type Setup } from './hub-context';
import { Icon, SpaceIcon, type IconName } from './Icons';
import HelpView from './HelpView';
import Tips from './Tips';
import HomeView from './HomeView';
import ChatView from './InboxView';
import Inspector from './Inspector';
import ItemsView from './ItemsView';
import MoreView from './MoreView';
import { needCount } from './needs';
import Palette from './Palette';
import { useBrief } from './useBrief';
import { useLater } from './useLater';
import { useViewport } from './viewport';
import PlaybookView from './PlaybookView';
import NewSpace from './NewSpace';
import SpaceSettings, { SPACE_PARTS } from './SpaceSettings';
import type { Theme } from './theme';
import { capital, liveAgents, openSpaces, spaceOf, stageOf, stateOf, type Item, type Lesson, type Overview } from './types';

const POLL_MS = 8000;
const SLOWEST_MS = 60_000;
const GIVE_UP_MS = 20_000;
const SEEN_KEY = 'hub-seen';
const SIDE_KEY = 'hub-side';
/** A little longer than the panel takes to slide out. */
const LEAVE_MS = 340;
/** Wide enough for the cards and the chat side by side. */
const WIDE = '(min-width: 1100px)';
/** Pages reached through More on a phone. */
const UNDER_MORE: Page[] = ['more', 'agents', 'connect', 'playbook', 'settings', 'new-space', 'help'];

interface Toast { text: string; undo?: () => void }

async function overHttp(url: string, init?: RequestInit): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(GIVE_UP_MS), ...init });
  } catch {
    throw new Error('No connection. Check your internet and try again.');
  }
  if (res.status === 401) throw Object.assign(new Error('Sign in again'), { signedOut: true });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new Error(body?.error ?? 'That did not work. Try again.');
  return body;
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'That did not work. Try again.');

/** `sample`: a made-up hub that lives in this page only, and never asks the server. */
export default function HubApp({ theme, sample = false }: { theme: Theme; sample?: boolean }) {
  const request = sample ? askSample : overHttp;
  const [place, setPlace] = useState<Place>({ page: 'home' });
  const [data, setData] = useState<Overview | null>(null);
  const [chats, setChats] = useState<Record<string, Chat>>({});
  const [error, setError] = useState('');
  const [offline, setOffline] = useState('');
  const router = useRouter();
  const now = useNow();
  // Kept here so that changing page loses neither a half-written message, one
  // that could not be sent, nor a key that is shown only once.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [outbox, setOutbox] = useState<Outgoing[]>([]);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  // Keeps its words while it fades out.
  const [said, setSaid] = useState<Toast | null>(null);
  if (toast && toast !== said) setSaid(toast);
  /** What was undone last, so it is the next thing asked again. */
  const [undone, setUndone] = useState('');
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  // The newest message read in each space, or null until it has been loaded.
  const [seen, setSeen] = useState<Record<string, string> | null>(null);
  const [side, setSide] = useState(true);
  const [wide, setWide] = useState(false);
  const shell = useRef<HTMLDivElement>(null);
  useViewport(shell);
  useEffect(() => {
    const m = window.matchMedia(WIDE), sync = () => setWide(m.matches);
    sync();
    m.addEventListener('change', sync);
    return () => m.removeEventListener('change', sync);
  }, []);
  const [search, setSearch] = useState<'key' | 'click' | null>(null);

  useEffect(() => {
    const sync = () => setPlace(readPlace(window.location.hash));
    sync();
    try { setSeen(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}')); } catch { setSeen({}); }
    setSide(localStorage.getItem(SIDE_KEY) !== 'closed');
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  // One request at a time. A change made while one is running asks for another
  // straight after it, so a slow answer is never thrown away.
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const failures = useRef(0);
  const token = useRef('');
  const approvalLimit = useRef(50);
  const refresh = useCallback((): Promise<void> => {
    if (running.current) { again.current = true; return running.current; }
    const once = async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      try {
        const body = await request(`/api/hub/owner?${new URLSearchParams({ today: today.toISOString(), approvals: String(approvalLimit.current), since: token.current })}`);
        failures.current = 0;
        setOffline('');
        if (body.unchanged) return;
        const next = body as Overview;
        token.current = next.token;
        setData(next);
        setChats((old) => Object.fromEntries(Object.entries(next.chats).map(([id, page]) => [id, withNewest(old[id], page, next.chat_page)])));
        const stored = new Set(Object.values(next.chats).flat().map((e) => e.client_id));
        setOutbox((old) => (old.some((m) => stored.has(m.id)) ? old.filter((m) => !stored.has(m.id)) : old));
      } catch (e) {
        if ((e as { signedOut?: boolean }).signedOut) return router.push('/login?next=/hub');
        failures.current += 1;
        setOffline(message(e));
      }
    };
    running.current = (async () => {
      do { again.current = false; await once(); } while (again.current);
      running.current = null;
    })();
    return running.current;
  }, [request, router]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    // The next check is set after this one ends, and later each time it fails.
    const tick = async () => {
      clearTimeout(timer);
      if (!document.hidden) await refresh();
      if (!stopped) { clearTimeout(timer); timer = setTimeout(tick, Math.min(POLL_MS * 2 ** failures.current, SLOWEST_MS)); }
    };
    const back = () => { if (!document.hidden) void tick(); };
    void tick();
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', back);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', back); window.removeEventListener('online', back); };
  }, [refresh]);

  const post = useCallback((body: Record<string, unknown>) => request('/api/hub/owner', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), [request]);

  const act: Act = useCallback(async (body, done) => {
    setError('');
    try {
      const out = await post(body);
      await refresh();
      const text = typeof done === 'function' ? done(out) : done;
      if (text) setToast({ text });
      return out;
    } catch (e) {
      setToast(null);
      setError(message(e));
      // It may have failed because something changed.
      void refresh();
      return null;
    }
  }, [post, refresh]);

  const during = useCallback(async (id: string, work: () => Promise<void>) => {
    setPending((old) => new Set(old).add(id));
    try { await work(); } finally {
      setPending((old) => { const next = new Set(old); next.delete(id); return next; });
    }
  }, []);

  const words = useRef(new Map<string, string>());
  const reword = useCallback((id: string, text: string | null) => { if (text === null) words.current.delete(id); else words.current.set(id, text); }, []);
  const move = useCallback((item: Item, to: string) => during(item.id, async () => {
    const space = data && spaceOf(data, item);
    const step = space && stageOf(space, to);
    const change = (stage: string, from: string, proposal?: string) => act({ action: 'set_stage', item_id: item.id, stage, from, ...(proposal ? { proposal } : {}) });
    // Undoing an answer has to ask again, or the item would be offered and done twice.
    const back = () => item.unsure ? act({ action: 'ask_again', item_id: item.id, stage: item.stage, from: to, agent_id: item.unsure.agent_id, at: item.unsure.at })
      : item.stuck ? act({ action: 'still_stuck', item_id: item.id, stage: item.stage, from: to }) : change(item.stage, to);
    const mine = step?.kind === 'approved' ? words.current.get(item.id)?.trim() : undefined, instead = mine && mine !== item.ask?.proposal ? mine : undefined;
    if (!step || !(await change(to, item.stage, instead))) return;
    words.current.delete(item.id);
    setToast({
      text: to === item.stage ? `It can be tried again: ${shortTitle(item.title)}` : `${instead ? `${step.name} with your change` : step.name}: ${shortTitle(item.title)}`,
      undo: () => { setUndone(item.id); void during(item.id, async () => { if (await back()) setToast({ text: 'Undone' }); }); },
    });
  }), [act, data, during]);

  const settleLesson = useCallback(async (lesson: Lesson, status: 'approved' | 'rejected', body?: string) => {
    let saved = false;
    await during(lesson.id, async () => {
      saved = !!(await act({ action: 'decide_lesson', lesson_id: lesson.id, status, from: lesson.status, ...(body ? { body } : {}) },
        status === 'rejected' ? (lesson.status === 'approved' ? 'Lesson removed' : 'Declined') : lesson.status === 'approved' ? 'Lesson updated' : 'Added to the playbook'));
    });
    return saved;
  }, [act, during]);

  // Messages go one after another, so they arrive in the order they were
  // written. Each has its own id, so trying again cannot post it twice.
  const line = useRef<Promise<void>>(Promise.resolve());
  const deliver = useCallback((m: Outgoing) => {
    line.current = line.current.then(async () => {
      try {
        await post({ action: 'send_message', space_id: m.space_id, text: m.text, client_id: m.id });
        await refresh();
      } catch (e) {
        setOutbox((old) => old.map((x) => (x.id === m.id ? { ...x, failed: message(e) } : x)));
      }
    });
  }, [post, refresh]);
  const send = useCallback((space_id: string, text: string) => {
    const m: Outgoing = { id: crypto.randomUUID(), space_id, text, at: new Date().toISOString(), failed: null };
    setOutbox((old) => [...old, m]);
    deliver(m);
  }, [deliver]);
  const resend = useCallback((id: string) => {
    const m = outbox.find((x) => x.id === id);
    if (!m) return;
    setOutbox((old) => old.map((x) => (x.id === id ? { ...x, failed: null } : x)));
    deliver(m);
  }, [deliver, outbox]);
  const discard = useCallback((id: string) => setOutbox((old) => old.filter((x) => x.id !== id)), []);
  const setDraft = useCallback((id: string, text: string) => setDrafts((d) => ({ ...d, [id]: text })), []);

  const read = useCallback((query: Record<string, string>) => request(`/api/hub/owner?${new URLSearchParams(query)}`), [request]);
  const older = useCallback(async (id: string, wanted: (e: Entry) => boolean) => {
    const size = data?.chat_page ?? 80;
    let first: Entry | undefined = chats[id]?.entries[0];
    try {
      // A long stretch may hold nothing of the kind on screen, so go on past it.
      for (let i = 0; first && i < 10; i++) {
        const page: Entry[] = (await read({ chat: id, before: first.at, key: first.key })).entries;
        setChats((old) => ({ ...old, [id]: withOlder(old[id], page, size) }));
        if (page.length < size || page.some(wanted)) return;
        first = page.at(-1);
      }
    } catch (e) { setError(message(e)); }
  }, [chats, data?.chat_page, read]);
  const moreApprovals = useCallback(() => { approvalLimit.current += 50; void refresh(); }, [refresh]);

  const spaces = useMemo(() => (data ? openSpaces(data) : []), [data]);
  const space = spaces.find((s) => s.id === place.space) ?? spaces[0];
  const spaceId = space?.id;
  const open = useCallback((to: Place) => { window.location.hash = writePlace(to); }, []);
  const go = useCallback((to: Partial<Place>) => open({ space: spaceId, page: place.page, ...to }), [open, place.page, spaceId]);
  const inspect = useCallback((pick?: Place['pick']) => open({ space: spaceId, page: place.page, pick }), [open, place.page, spaceId]);

  const later = useLater();
  const tell = useCallback((text: string, undo?: () => void) => setToast({ text, undo }), []);
  const talk = useCallback((id: string, words: string) => {
    setDrafts((old) => (old[id]?.trim() ? old : { ...old, [id]: words }));
    open({ space: id, page: wide && place.page === 'home' ? 'home' : 'inbox' });
    // The page opens first.
    setTimeout(() => document.querySelector<HTMLElement>('.compose textarea')?.focus({ preventScroll: true }), 80);
  }, [open, place.page, wide]);

  const { brief, setDone: setBriefDone } = useBrief(sample ? null : data, now, read, !sample);

  const hub = useMemo<Hub | null>(() => data && {
    data, sample, now, act, space, place, go, inspect, talk, tell, wide, later, read, move, reword, settleLesson, pending, during, undone, chats, older, outbox, send, resend, discard, drafts, setDraft, moreApprovals, brief, setBriefDone, setup, setSetup,
  }, [data, sample, now, act, space, place, go, inspect, talk, tell, wide, later, read, move, reword, settleLesson, pending, during, undone, chats, older, outbox, send, resend, discard, drafts, setDraft, moreApprovals, brief, setBriefDone, setup]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.undo ? 8000 : 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  // It would cover the title of the next page.
  useEffect(() => { setToast(null); }, [place.page]);

  // Command K (Control K elsewhere) opens and closes search from anywhere.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      e.preventDefault();
      setSearch((old) => (old ? null : 'key'));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  // The panel keeps what it showed while it slides out.
  const pick = place.pick;
  const [shown, setShown] = useState<Place['pick']>();
  if (pick && pick !== shown) setShown(pick);
  useEffect(() => {
    if (pick || !shown) return;
    const timer = setTimeout(() => setShown(undefined), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [pick, shown]);

  // Escape closes the panel, unless something in front of it wants the key.
  const picked = !!place.pick;
  useEffect(() => {
    if (!picked) return;
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target as HTMLElement).closest('input, textarea, select, [popover], dialog')) return;
      inspect();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [picked, inspect]);

  const chatOpen = place.page === 'inbox' || (wide && place.page === 'home') ? spaceId : undefined;
  const newest = chatOpen && chats[chatOpen]?.entries.findLast((e) => e.type === 'message')?.at;
  useEffect(() => {
    if (!chatOpen || !newest || document.hidden) return;
    setSeen((old) => {
      if (!old || old[chatOpen] === newest) return old;
      const next = { ...old, [chatOpen]: newest };
      localStorage.setItem(SEEN_KEY, JSON.stringify(next));
      return next;
    });
  }, [chatOpen, newest]);
  const unread = (id: string) => (seen && id !== chatOpen
    ? chats[id]?.entries.filter((e) => e.type === 'message' && !e.owner && e.at > (seen[id] ?? '')).length ?? 0 : 0);

  const agents = data ? liveAgents(data) : [];
  const word = capital(space?.item_many ?? 'items');
  const tabs: { page: Page; label: string; icon: IconName; n?: number; act?: boolean }[] = [
    { page: 'home', label: 'Home', icon: 'home', n: data ? needCount(data, now, later.list, pending) : 0, act: true },
    { page: 'inbox', label: 'Chat', icon: 'chat', n: spaceId ? unread(spaceId) : 0 },
    { page: 'items', label: word, icon: 'list' },
  ];
  const tab = place.page === 'approvals' ? 0 : tabs.findIndex((t) => t.page === place.page);
  const titles: Record<Page, string> = {
    home: '', inbox: 'Chat', items: word, approvals: 'Approvals', playbook: 'Playbook', agents: 'Agents', connect: 'Connect an agent',
    settings: (place.part && SPACE_PARTS[place.part]) || 'Space settings', 'new-space': 'New space', help: 'Help', more: wide ? 'Settings' : 'More',
  };
  const sub: Partial<Record<Page, string>> = space ? {
    items: space.name, settings: space.name,
  } : {};
  const showPanel = !!data && place.page !== 'connect' && picked;
  const toggleSide = () => { setSide(!side); localStorage.setItem(SIDE_KEY, side ? 'closed' : 'open'); };
  const own = !!hub && !!space && (place.page === 'home' || place.page === 'inbox');
  // Moving to a page on the right comes from the right.
  const order = tab < 0 ? tabs.length + (place.page === 'more' ? 0 : 1) : tab;
  const [trail, setTrail] = useState({ order, from: order });
  if (trail.order !== order) setTrail({ order, from: trail.order });
  const way = trail.from === trail.order ? 0 : trail.order > trail.from ? 1 : -1;

  return (
    <div className="shell" ref={shell} data-page={place.page} data-panel={showPanel || undefined} data-side={side ? undefined : 'closed'}>
      <aside className="side">
        <div className="side-top"><SpaceMenu spaces={spaces} space={space} unread={unread} open={open} /><button className="round desk" aria-label="Hide sidebar" onClick={toggleSide}><Icon name="side" /></button></div>
        <button className="side-item desk" aria-keyshortcuts="Meta+K Control+K" onClick={() => setSearch('click')}><Icon name="search" /><span>Search</span><kbd aria-hidden="true">⌘K</kbd></button>
        <nav aria-label="Main">
          <i className="pill" data-off={(tab < 0 && !UNDER_MORE.includes(place.page)) || undefined} data-more={tab < 0 || undefined} style={{ '--at': tab < 0 ? tabs.length : tab } as React.CSSProperties} aria-hidden="true" />
          {tabs.map((t, i) => (
            <button key={t.page} className="side-item" aria-current={tab === i ? 'page' : undefined} onClick={() => go({ page: t.page, pick: undefined })}>
              <Icon name={t.icon} /><span>{t.label}</span><Badge key={t.n} n={t.n ?? 0} act={t.act} />
            </button>
          ))}
          <button className="side-item phone" aria-current={UNDER_MORE.includes(place.page) ? 'page' : undefined} onClick={() => go({ page: 'more', pick: undefined })}>
            <Icon name="more" /><span>More</span><Badge n={(data?.waiting.length ?? 0) + spaces.reduce((n, s) => n + (s.id === spaceId ? 0 : unread(s.id)), 0)} />
          </button>
        </nav>
        <button className="find-key phone" aria-label="Search" onClick={() => setSearch('click')}><Icon name="search" size={23} /></button>
        <div className="side-agents">
          <h2><button className="side-head" aria-current={place.page === 'agents' ? 'page' : undefined} onClick={() => go({ page: 'agents', pick: undefined })}>Agents<Badge n={data?.waiting.length ?? 0} act /><Icon name="forward" size={12} /></button></h2>
          <ul>
            {data && agents.map((a) => {
              const state = stateOf(data, a, now);
              return (
                <li key={a.agent_id}><button className="side-agent" aria-current={place.pick?.id === a.agent_id ? 'true' : undefined}
                  onClick={() => go({ page: place.page === 'connect' ? 'agents' : place.page, pick: { type: 'agent', id: a.agent_id } })}>
                  <AgentIcon agents={agents} id={a.agent_id} size={26} />
                  <span className="two"><span>{a.label}</span><span className={`state s-${state.tone}`}>{state.text}</span></span>
                </button></li>
              );
            })}
          </ul>
          <button className="side-item quiet" onClick={() => go({ page: 'connect', pick: undefined })}><Icon name="add" /><span>Connect an agent</span></button>
        </div>
        <div className="side-foot"><button className="side-item" aria-current={place.page === 'playbook' ? 'page' : undefined} onClick={() => go({ page: 'playbook', pick: undefined })}><Icon name="playbook" /><span>Playbook</span></button><button className="side-item" aria-current={place.page === 'help' ? 'page' : undefined} onClick={() => go({ page: 'help', pick: undefined })}><Icon name="help" /><span>Help</span></button><button className="side-item" aria-current={place.page === 'more' ? 'page' : undefined} onClick={() => go({ page: 'more', pick: undefined })}><Icon name="sliders" /><span>Settings</span></button></div>
      </aside>
      <main className="main">
        {!side && <button className="round desk show-side" aria-label="Show sidebar" onClick={toggleSide}><Icon name="side" /></button>}
        {!own && <header className="bar">
          {place.page !== 'more' && UNDER_MORE.includes(place.page) && <button className={`round${place.part ? '' : ' phone'}`} aria-label={place.part ? 'Back to space settings' : 'Back to More'} onClick={() => go({ page: place.part ? 'settings' : 'more', pick: undefined })}><Icon name="back" /></button>}
          <div className="bar-title">{titles[place.page] && <h1 className="big">{titles[place.page]}</h1>}{sub[place.page] && <p className="sub">{sub[place.page]}</p>}</div>
        </header>}
        {offline && data && <div className="notice" role="status"><span>Not up to date. {offline}</span><button className="link" onClick={() => void refresh()}>Try now</button></div>}
        {error && <div className="notice bad" role="alert"><span>{error}</span><button className="link" onClick={() => setError('')}>Dismiss</button></div>}
        {!hub ? (offline
          ? <Empty title="The hub did not load" draw="lighthouse sea" tone={10}><p>{offline}</p><button className="btn primary" onClick={() => void refresh()}>Try again</button></Empty>
          : <div className="duo"><Opening /></div>)
          : <HubContext.Provider value={hub}>
              <div className="page" key={`${place.page}${spaceId}`} data-way={way || undefined}>
                {place.page === 'approvals' ? <ApprovalsView />
                  : place.page === 'playbook' ? <PlaybookView />
                  : place.page === 'agents' ? <AgentsView />
                  : place.page === 'connect' ? <ConnectView />
                  : place.page === 'help' ? <HelpView />
                  : place.page === 'more' ? <MoreView theme={theme} spaces={spaces} unread={unread} />
                  : place.page === 'new-space' || !space ? <NewSpace />
                  : place.page === 'items' ? <ItemsView space={space} />
                  : place.page === 'settings' ? <SpaceSettings space={space} part={place.part} />
                  : place.page === 'inbox' ? <ChatView space={space} />
                  : <div className="duo"><HomeView />{wide && <div className="duo-chat" inert={showPanel}><ChatView space={space} beside /></div>}</div>}
              </div>
              <Tips quiet={!!showPanel || !!search || !!toast} />
            </HubContext.Provider>}
      </main>
      {hub && shown && place.page !== 'connect' && <HubContext.Provider value={hub}><Inspector pick={shown} leaving={!pick} close={() => inspect()} /></HubContext.Provider>}
      {hub && search && <HubContext.Provider value={hub}><Palette animate={search === 'click'} close={() => setSearch(null)} /></HubContext.Provider>}
      <div className="toast" role="status" data-show={!!toast && !error}>
        {said && <><span>{said.text}</span>{said.undo && <button disabled={!toast} onClick={() => { said.undo?.(); setToast(null); }}>Undo</button>}</>}
      </div>
    </div>
  );
}

/** While the hub loads: the first card, already lit. */
function Opening() {
  return <div className="home" role="status" aria-label="Loading"><div className="deck"><div className="felt"><div className="card" data-depth="0"><div className="face" style={paint(8)}><Art seed={8} place="sea" live /><div className="face-body"><i className="bar-ghost" /><i className="bar-ghost" data-big="" /><i className="bar-ghost" data-mid="" /></div></div></div></div><div className="deck-keys"><i className="key-ghost" /></div></div></div>;
}

function Badge({ n, act }: { n: number; act?: boolean }) {
  return n > 0 ? <b className="badge" data-act={act || undefined} aria-label={act ? `${n} need you` : `${n} new`}>{n > 99 ? '99+' : n}</b> : null;
}

/** Which space the Inbox, the list and its settings are about. The browser closes it on Escape or a click outside. */
function SpaceMenu({ spaces, space, unread, open }: { spaces: Overview['spaces']; space?: Overview['spaces'][number]; unread: (id: string) => number; open: (to: Place) => void }) {
  const menu = useRef<HTMLDivElement>(null);
  const others = spaces.reduce((n, s) => n + (s.id === space?.id ? 0 : unread(s.id)), 0);
  const choose = (to: Place) => { menu.current?.hidePopover(); open(to); };
  return (
    <div className="space-menu">
      <button type="button" className="side-item space-button" popoverTarget="space-menu" aria-label={`Space: ${space?.name ?? 'none'}. Change`}>
        <SpaceIcon icon={space?.icon ?? 'list'} /><span>{space?.name ?? 'Agent Adda'}</span><Badge n={others} /><Icon name="down" size={14} />
      </button>
      <div id="space-menu" ref={menu} popover="auto" className="menu">
        <span className="menu-label">Spaces</span>
        {spaces.map((s) => (
          <button key={s.id} type="button" className="menu-item" aria-current={s.id === space?.id ? 'true' : undefined} onClick={() => choose({ space: s.id, page: 'inbox' })}>
            <SpaceIcon icon={s.icon} /><span>{s.name}</span><Badge n={s.id === space?.id ? 0 : unread(s.id)} />
          </button>
        ))}
        <hr />
        {space && <button type="button" className="menu-item" onClick={() => choose({ space: space.id, page: 'settings' })}><Icon name="sliders" /><span>Settings for {space.name}</span></button>}
        <button type="button" className="menu-item" onClick={() => choose({ space: space?.id, page: 'new-space' })}><Icon name="add" /><span>New space</span></button>
      </div>
    </div>
  );
}
