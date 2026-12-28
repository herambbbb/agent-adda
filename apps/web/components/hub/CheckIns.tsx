'use client';

import { useEffect, useState } from 'react';
import { askFor, EVERY, stepOf, type Asked } from '@/lib/hub/checkins';
import { nextRun } from './AgentPanel';
import { useHub, type Act } from './hub-context';
import { ActionRow, CopyField, FactRow, Group } from './Rows';
import Segments from './Segments';
import { ago, type Agent, type Brand } from './types';

/** How often each app is known to allow. An app that is not here has no limit the hub knows of. */
const TIMES: Partial<Record<Brand, number[]>> = { claude: [60, 180, 1440], chatgpt: [60, 180, 1440] };
/** Where to find the address and key, for the apps that document one. */
const LINK: Partial<Record<Brand, string>> = {
  grok: 'Open the new routine in Grok Bot, copy its webhook address and key, and paste them here.',
  claude: 'In Claude Code on the web, open the routine, add an API trigger and generate its token. The address ends in /fire.',
};
const DOT = { wait: 'attention', once: 'attention', steady: 'active', late: 'problem' } as const;

/** What was asked for, kept in this browser so the page can be closed while it waits. */
function useAsked(a: Agent): [Asked | null, (v: Asked) => void] {
  const at = `hub-asked-${a.agent_id}`, [asked, setAsked] = useState<Asked | null>(null);
  useEffect(() => { try { setAsked(JSON.parse(localStorage.getItem(at) ?? 'null')); } catch { /* Nothing readable saved. */ } }, [at]);
  const keep = (v: Asked) => { setAsked(v); try { localStorage.setItem(at, JSON.stringify(v)); } catch { /* Private window. */ } };
  const last = a.last_check_in ? Date.parse(a.last_check_in) : 0, first = asked && !asked.first && last > asked.since;
  useEffect(() => { if (first && asked) keep({ ...asked, first: last }); }); // eslint-disable-line react-hooks/exhaustive-deps
  return [asked, keep];
}

export default function CheckIns({ agent: a }: { agent: Agent }) {
  const { act, now } = useHub();
  const hook = a.brand === 'grok', times = (a.brand && TIMES[a.brand]) || [15, 30, 60], me = a.label;
  const [asked, keep] = useAsked(a);
  const [every, setEvery] = useState<number | null>(null), often = every ?? asked?.every ?? 60;
  const [form, setForm] = useState(false);
  const send = (body: Record<string, unknown>, done?: Parameters<Act>[1]) => act({ ...body, agent_id: a.agent_id }, done);

  if (a.wake) {
    return <>
      <p className="part-lead">The hub starts {me} the moment you message it or approve something.</p>
      {a.wake.error && <p className="callout bad">The last wake-up failed. {a.wake.error}</p>}
      <Group>
        <FactRow label="Wakes through" value={a.wake.host} />
        <FactRow label="Last woken" value={a.wake.at ? ago(a.wake.at, now) : 'Not yet'} />
      </Group>
      <Group>
        <ActionRow label="Wake it now" run={() => send({ action: 'test_wake' }, (out) => (out.problem ? '' : `${me} was woken`))} />
        {!form && <ActionRow label="Change the address" run={() => setForm(true)} />}
        <ActionRow label="Turn off" danger yes="Turn off wake-up" ask={`${me} then only sees messages and approvals on its own runs. You need the address and key to turn it on again.`} run={() => send({ action: 'delete_wake' }, 'Wake-up is off')} />
      </Group>
      {form && <LinkForm help={a.brand && LINK[a.brand]} send={send} close={() => setForm(false)} />}
    </>;
  }

  const step = asked && stepOf(asked, a.last_check_in, now);
  const says = { wait: `Waiting for ${me} to check in. You can close this page.`, once: `${me} checked in. Watching for the next one, to be sure the schedule was saved.`,
    steady: `${me} is on schedule.${a.next_run_at ? ` Next run ${nextRun(a.next_run_at, now).replace(/^[A-Z]/, (c) => c.toLowerCase())}.` : ''}`, late: `No check-in when one was due. Ask ${me} if it saved the schedule, or send the message again.` };
  return <>
    <p className="part-lead">{hook ? `Paste this into ${me}. It then checks in by itself.`
      : `Paste this into ${me}. It then checks in by itself and answers you each time.`}</p>
    {step && <p className="live" role="status"><i className="dot" data-tone={DOT[step]} aria-hidden="true" />{says[step]}</p>}
    <Segments label="How often" options={times.map((t) => [String(t), EVERY[t]] as [string, string])} value={String(often)} set={(v) => setEvery(Number(v))} />
    <CopyField label="Message" value={askFor(often, window.location.host, hook)} name="Copy message" after={`Copied. Paste it in ${me}`} copied={() => keep({ since: Date.now(), every: often })} />
    {often < 60 && !hook && <p className="hint">{`${me} may not allow this often.`}</p>}
    {form ? <LinkForm help={(a.brand && LINK[a.brand]) || 'If this agent can be started by a web request, add its address and key.'} send={send} close={() => setForm(false)} />
      : <button type="button" className="link" onClick={() => setForm(true)}>{hook ? `Then paste ${me}’s link, so it can start at once` : a.brand === 'claude' ? 'Start it at once instead' : 'I have a wake-up link'}</button>}
  </>;
}

function LinkForm({ help, send, close }: { help?: string | null; send: (body: Record<string, unknown>, done?: Parameters<Act>[1]) => Promise<unknown>; close?: () => void }) {
  const [url, setUrl] = useState(''), [key, setKey] = useState(''), [busy, setBusy] = useState(false);
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true);
      if (await send({ action: 'save_wake', url, key }, 'Wake-up saved')) { setUrl(''); setKey(''); close?.(); }
      setBusy(false);
    }}>
      {help && <p className="form-lead">{help}</p>}
      <label>Address<input type="url" autoComplete="off" value={url} placeholder="https://" onChange={(e) => setUrl(e.target.value)} /></label>
      <label>Key<input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label>
      <div className="actions"><button className="btn primary" disabled={busy || !url.trim() || !key.trim()}>Turn on wake-up</button>{close && <button type="button" className="btn" onClick={close}>Cancel</button>}</div>
    </form>
  );
}
