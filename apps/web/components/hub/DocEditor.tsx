'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icons';
import { lineDiff } from '@/lib/hub/diff';
import { joined, numbered, plain } from '@/lib/hub/lines';
import AgentIcon from './AgentIcon';
import { useHub } from './hub-context';
import { ago, day, time, type Agent, type Version } from './types';

export function Diff({ before, after }: { before: string; after: string }) {
  const lines = lineDiff(before, after);
  const near = (i: number) => lines.slice(Math.max(0, i - 1), i + 2).some((l) => l.kind !== 'same');
  if (lines.every((l) => l.kind === 'same')) return <p className="hint">The text is the same.</p>;
  return (
    <div className="diff">
      {lines.map((l, i) => (l.kind !== 'same' || near(i)
        ? <p key={i} className={l.kind}><span className="mark" aria-label={l.kind === 'same' ? undefined : l.kind}>{l.kind === 'added' ? '+' : l.kind === 'removed' ? '−' : ''}</span>{l.text || ' '}</p>
        : near(i - 1) && i > 0 ? <p key={i} className="skip">Unchanged</p> : null))}
    </div>
  );
}

/** Which agents have started a run since this was saved, and so have it. */
export function PickedUp({ agents, at }: { agents: Agent[]; at: string }) {
  const { data, now } = useHub();
  if (!agents.length) return <p className="hint">No agent reads this yet.</p>;
  return (
    <ul className="picked">{agents.map((a) => {
      const has = !!a.last_check_in && a.last_check_in > at;
      return <li key={a.agent_id}><AgentIcon agents={data.agents} id={a.agent_id} size={18} />{a.label}<span className={has ? 'sub' : 'sub wait'}>{has ? `picked it up, ${ago(a.last_check_in, now)}` : 'not yet, on its next run'}</span></li>;
    })}</ul>
  );
}

/** One rule at a time. Tap one to change it where it is. */
function Rules({ rules, save }: { rules: string[]; save: (next: string[]) => Promise<unknown> }) {
  const [at, setAt] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const el = box.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; } }, [at, text]);
  const put = async (next: string[]) => { setBusy(true); if (await save(next)) setAt(null); setBusy(false); };
  const open = (i: number) => { setAt(i); setText(rules[i] ?? ''); };
  const editor = (i: number) => (
    <form onSubmit={(e) => { e.preventDefault(); void put(i < rules.length ? rules.map((r, n) => (n === i ? text.trim() : r)) : [...rules, text.trim()]); }}>
      <textarea ref={box} aria-label={i < rules.length ? `Rule ${i + 1}` : 'New rule'} autoFocus rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="actions"><button className="btn primary" disabled={busy || !text.trim() || text.trim() === rules[i]}>Save rule</button><button type="button" className="btn" onClick={() => setAt(null)}>Cancel</button>
        {i < rules.length && rules.length > 1 && <button type="button" className="btn plain s-problem" disabled={busy} onClick={() => void put(rules.filter((_, n) => n !== i))}>Remove</button>}</div>
    </form>
  );
  return (
    <ol className="rules">{rules.map((r, i) => <li key={i}>{at === i ? editor(i) : <button type="button" onClick={() => open(i)}>{plain(r)}</button>}</li>)}
      <li className="rules-new">{at === rules.length ? editor(at) : <button type="button" onClick={() => open(rules.length)}><Icon name="add" size={18} />Add a rule</button>}</li></ol>
  );
}

/** A text every agent reads: edit, look at what changes, then save. Every version is kept. */
export default function DocEditor({ name, of, current, agents, empty, starter, warning, required, save, start }: {
  name: string; of: string; current: Version | null; agents: Agent[]; empty: string; starter?: string; warning: string; required?: boolean;
  save: (body: string, from: number | null) => Promise<unknown>;
  /** Shown instead of the text when there is none yet. */
  start?: ReactNode;
}) {
  const { now } = useHub();
  const [draft, setDraft] = useState<{ text: string; from: Version | null } | null>(null);
  const [step, setStep] = useState<'write' | 'check'>('write');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const text = current?.body ?? '';

  if (draft) {
    const same = draft.text.trim() === (draft.from?.body ?? '').trim();
    return (
      <section className="doc" aria-label={name}>
        {step === 'write'
          ? <textarea aria-label={name} rows={16} maxLength={20000} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
          : <><h3>What will change</h3><Diff before={draft.from?.body ?? ''} after={draft.text.trim()} /></>}
        <p className="callout">{warning}</p>
        <div className="actions">
          {step === 'write'
            ? <button className="btn primary" disabled={same || (required && !draft.text.trim())} onClick={() => setStep('check')}>Review changes</button>
            : <><button className="btn primary" disabled={busy} onClick={async () => {
                setBusy(true);
                if (await save(draft.text, draft.from?.id ?? null)) { setDraft(null); setStep('write'); }
                setBusy(false);
              }}>Save {name.toLowerCase()}</button><button className="btn" onClick={() => setStep('write')}>Keep editing</button></>}
          <button className="btn plain" onClick={() => { setDraft(null); setStep('write'); }}>Discard</button>
        </div>
      </section>
    );
  }
  if (!current && start) return <section className="doc" aria-label={name}>{start}</section>;
  const rules = numbered(text);
  return (
    <section className="doc" aria-label={name}>
      <div className="doc-bar">
        <p className="sub">{current ? `Saved ${ago(current.created_at, now)}` : 'Not written yet'}</p>
        <div className="actions">
          {current && <button className="btn" aria-pressed={history} onClick={() => setHistory(!history)}>History</button>}
          <button className="btn" onClick={() => setDraft({ text: text || starter || '', from: current })}>{rules ? 'Edit as text' : `Edit ${name.toLowerCase()}`}</button>
        </div>
      </div>
      {history ? <Versions of={of} token={current?.id} restore={(v) => { setHistory(false); setStep('check'); setDraft({ text: v.body, from: current }); }} />
        : <>{rules ? <Rules key={current?.id} rules={rules} save={(next) => save(joined(next), current?.id ?? null)} /> : <p className="doc-text">{text || empty}</p>}{current && <><h3>Who has this version</h3><PickedUp agents={agents} at={current.created_at} /></>}</>}
    </section>
  );
}

function Versions({ of, token, restore }: { of: string; token?: number; restore: (v: Version) => void }) {
  const { read } = useHub();
  const [list, setList] = useState<Version[] | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    read({ versions: of }).then((p) => { if (live) setList(p.versions); }, (e) => { if (live) setProblem(e.message); });
    return () => { live = false; };
  }, [read, of, token]);
  if (problem) return <p className="notice bad" role="alert">{problem}</p>;
  if (!list) return <div className="ghost" role="status" aria-label="Loading" />;
  return (
    <ol className="versions">{list.map((v, i) => (
      <li key={v.id}>
        <div className="doc-bar"><h3>{i === 0 ? 'Current version' : `${day(v.created_at)}, ${time(v.created_at)}`}</h3>{i > 0 && <button className="btn small" onClick={() => restore(v)}>Restore this version</button>}</div>
        {list[i + 1] ? <Diff before={list[i + 1].body} after={v.body} /> : <p className="hint">{list.length < 50 ? 'The first version.' : 'Older versions are not shown.'}</p>}
      </li>
    ))}</ol>
  );
}
