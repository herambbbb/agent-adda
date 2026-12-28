'use client';

import { useState } from 'react';
import { linkIn } from '@/lib/hub/prefs';
import { useHub } from './hub-context';
import { aOne, liveAgents, teamOf, type Space } from './types';

/** Adds what was typed, a name or a link, and can ask the agents to look into it. */
export function useAdd() {
  const { data, act, send, inspect } = useHub();
  return async (space: Space, text: string, notes = '', ask = true): Promise<boolean> => {
    const url = linkIn(text);
    const out = await act({ action: 'add_item', space_id: space.id, notes, ...(url ? { url } : { title: text.trim() }) }, (o) => `Added ${o.title}`);
    if (!out) return false;
    if (ask && teamOf(data, space).length) send(space.id, `I added ${aOne(space.item_one)}: ${out.title}${url ? ` (${url})` : ''}.${notes.trim() ? ` ${notes.trim()}` : ''} Please look into it, fill in the details and score how well it fits.`);
    inspect({ type: 'item', id: out.item_id });
    return true;
  };
}

export default function AddItem({ space, done }: { space: Space; done: () => void }) {
  const { data } = useHub();
  const add = useAdd();
  const [text, setText] = useState(''), [notes, setNotes] = useState(''), [ask, setAsk] = useState(true), [busy, setBusy] = useState(false);
  const helped = teamOf(data, space).length > 0 && liveAgents(data).length > 0;
  return (
    <form className="group cell form add-item" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const ok = await add(space, text, notes, ask); setBusy(false); if (ok) { setText(''); setNotes(''); done(); } }}>
      <label>Link or name<input value={text} maxLength={2000} placeholder="https://" onChange={(e) => setText(e.target.value)} /></label>
      <label>Note<input value={notes} maxLength={2000} placeholder="Optional" onChange={(e) => setNotes(e.target.value)} /></label>
      {helped && <label className="check"><input type="checkbox" checked={ask} onChange={(e) => setAsk(e.target.checked)} />Ask your agents to look into it</label>}
      <div className="actions"><button className="btn primary" disabled={busy || !text.trim()}>Add {space.item_one}</button></div>
    </form>
  );
}
