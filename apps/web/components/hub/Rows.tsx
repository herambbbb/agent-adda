'use client';

import { useId, useState, type ReactNode } from 'react';
import { Icon } from './Icons';

/** Help that most people do not need, one tap away. */
export function Info({ about, children }: { about: string; children: ReactNode }) {
  const id = useId();
  return <><button type="button" className="info" popoverTarget={id} aria-label={`About ${about.toLowerCase()}`}><Icon name="info" size={17} /></button><span id={id} popover="auto" className="info-text">{children}</span></>;
}

/** Settings in groups, the way iPhone and Mac settings do it: one line each, what it is set to on the right, more behind it. */
export function Group({ title, foot, children }: { title?: string; foot?: ReactNode; children: ReactNode }) {
  return <section className="set">{title && <h3>{title}{foot && <Info about={title}>{foot}</Info>}</h3>}<div className="set-box">{children}</div>{foot && !title && <p className="set-foot">{foot}</p>}</section>;
}

/** Opens something. */
export function NavRow({ lead, label, note, value, tone, open }: { lead?: ReactNode; label: string; note?: string; value?: string; tone?: 'attention' | 'problem' | 'active'; open: () => void }) {
  return (
    <button type="button" className="set-row" onClick={open}>
      {lead}
      <span className="two"><span className="set-label">{label}</span>{note && <span className="sub">{note}</span>}</span>
      {value && <span className={`set-value${tone ? ` s-${tone}` : ''}`}>{value}</span>}<Icon name="forward" size={14} />
    </button>
  );
}

/** A name, then what it is set to, on the page itself. */
export function Line({ name, value, tone, open }: { name: string; value: string; tone?: 'attention' | 'problem' | 'active'; open: () => void }) {
  return <button type="button" className="fact" onClick={open}><span>{name}</span><b className={tone ? `s-${tone}` : undefined}>{value}</b><Icon name="forward" size={14} /></button>;
}

/** Only says something. */
export function FactRow({ label, value, tone }: { label: string; value: ReactNode; tone?: 'attention' | 'problem' | 'active' }) {
  return <div className="set-row"><span className="set-label">{label}</span><span className={`set-value${tone ? ` s-${tone}` : ''}`}>{value}</span></div>;
}

/** On or off. Moves at once and goes back if saving fails. */
export function ToggleRow({ lead, label, note, on, set }: { lead?: ReactNode; label: string; note?: string; on: boolean; set: (on: boolean) => unknown }) {
  const [next, setNext] = useState<boolean | null>(null);
  return (
    <label className="set-row">{lead}
      <span className="two"><span className="set-label">{label}</span>{note && <span className="sub">{note}</span>}</span>
      <input type="checkbox" role="switch" aria-label={label} checked={next ?? on} disabled={next !== null}
        onChange={async (e) => { setNext(e.target.checked); await set(e.target.checked); setNext(null); }} /></label>
  );
}

/** Does something. When it cannot be taken back it asks first, in the same place. */
export function ActionRow({ label, danger, ask, yes, run }: { label: string; danger?: boolean; ask?: string; yes?: string; run: () => unknown }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); await run(); setBusy(false); setAsking(false); };
  if (asking) {
    return (
      <div className="set-ask" role="group" aria-label={label}><p>{ask}</p>
        <div className="actions"><button type="button" className={`btn${danger ? ' fatal' : ' primary'}`} disabled={busy} onClick={() => void go()}>{yes ?? label}</button><button type="button" className="btn" autoFocus onClick={() => setAsking(false)}>Cancel</button></div></div>
    );
  }
  return <button type="button" className={`set-row set-act${danger ? ' bad' : ''}`} disabled={busy} onClick={() => (ask ? setAsking(true) : void go())}>{label}</button>;
}

export function CopyField({ label, value, name = 'Copy', after = 'Copied', copied }: { label: string; value: string; /** The words on the button, before and after. */ name?: string; after?: string; copied?: () => void }) {
  const [state, setState] = useState<'done' | 'failed' | null>(null), [all, setAll] = useState(false), letter = name === 'Copy message';
  const lines = value.split('\n').length;
  return (
    <div className="copy" data-letter={letter || undefined} data-short={lines === 1 && value.length < 90 ? '' : undefined}>
      <textarea readOnly data-all={all || undefined} aria-label={label} value={value} rows={Math.min(8, lines)} onFocus={(e) => e.currentTarget.select()} />
      {letter && !all && <button type="button" className="read-all" onClick={() => setAll(true)}>Read all</button>}
      <button type="button" className={letter ? 'btn primary' : 'btn'} data-done={state === 'done' || undefined} aria-label={state ? undefined : `Copy ${label.toLowerCase()}`} onClick={async () => {
        try { await navigator.clipboard.writeText(value); setState('done'); copied?.(); } catch { setState('failed'); }
        setTimeout(() => setState(null), after === 'Copied' ? 2000 : 6000);
      }}>{state === 'done' ? after : state ? 'Select and copy' : name}</button>
    </div>
  );
}
