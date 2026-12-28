'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TIPS, type TipId } from '@/lib/hub/first-run';
import { useHub } from './hub-context';
import { liveAgents, setupLeft } from './types';

const WIDTH = 256, GAP = 12, EDGE = 12;

/** One short tip beside the control it is about, the first time that control matters. The page stays usable behind it. */
export default function Tips({ quiet }: { quiet: boolean }) {
  const { data, act, place, space, chats, brief, wide } = useHub();
  const [gone, setGone] = useState<string[]>([]);
  const [at, setAt] = useState<{ left: number; top: number; up: boolean; tail: number | null } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const chat = place.page === 'inbox' || (place.page === 'home' && wide), agents = liveAgents(data);
  const said = space && chats[space.id]?.entries.some((e) => e.type === 'message' && e.owner);
  const wanted: [TipId, boolean, string][] = [
    ['tip-edit', place.page === 'home' && !brief && data.approvals.length > 0, '.key.more'],
    ['tip-chat', chat && !!space?.agents.length, '.compose'],
    ['tip-wait', chat && !!said && agents.length > 0, '.compose'],
    ['tip-rules', place.page === 'playbook', '.pick select'],
  ];
  const seen = (id: string) => data.seen.includes(id) || gone.includes(id);
  const next = quiet || setupLeft(data).length ? undefined : wanted.find(([id, on]) => on && !seen(id));
  const id = next?.[0], target = next?.[2];

  // Follows its control, which may arrive later or move.
  useLayoutEffect(() => {
    if (!target) return setAt(null);
    const look = () => {
      const r = document.querySelector(`.hub ${target}`)?.getBoundingClientRect(), h = box.current?.offsetHeight ?? 0;
      if (!r?.width || !h) return setAt(null);
      // The words above these buttons are what the tip is about. So it goes beside them, or over the picture where there is no room.
      if (target === '.key.more') {
        const last = document.querySelector('.hub .key.yes')?.getBoundingClientRect() ?? r, card = document.querySelector('.hub .card[data-depth="0"]')?.getBoundingClientRect();
        const beside = last.right + GAP + WIDTH + EDGE < window.innerWidth;
        const now = { left: beside ? last.right + GAP : (window.innerWidth - WIDTH) / 2, top: beside ? r.top + r.height / 2 - h / 2 : (card?.top ?? 0) + GAP * 4, up: false, tail: null };
        return setAt((old) => (old && old.left === now.left && old.top === now.top ? old : now));
      }
      const mid = r.left + r.width / 2, left = Math.max(EDGE, Math.min(window.innerWidth - WIDTH - EDGE, mid - WIDTH / 2)), up = r.top - h - GAP > EDGE;
      const now = { left, top: up ? r.top - h - GAP : r.bottom + GAP, up, tail: mid - left };
      setAt((old) => (old && old.left === now.left && old.top === now.top ? old : now));
    };
    look();
    const timer = setInterval(look, 250);
    window.addEventListener('resize', look);
    return () => { clearInterval(timer); window.removeEventListener('resize', look); };
  }, [target, id]);

  const shown = !!at;
  useEffect(() => {
    if (!id || !target || !shown) return;
    const done = () => { setGone((old) => [...old, id]); void act({ action: 'seen', id }); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') done(); };
    // Using the control itself says the tip was not needed.
    const used = (e: Event) => { if ((e.target as Element).closest?.(target)) done(); };
    const button = box.current?.querySelector('button');
    button?.addEventListener('click', done);
    window.addEventListener('keydown', key); window.addEventListener('click', used);
    return () => { button?.removeEventListener('click', done); window.removeEventListener('keydown', key); window.removeEventListener('click', used); };
  }, [id, target, shown, act]);

  return (
    <div role="status">{id && (
      <div className="tip" ref={box} key={id} data-show={shown || undefined} data-up={at?.up || undefined} data-beside={at?.tail === null || undefined} style={{ left: at?.left, top: at?.top, '--tail': `${at?.tail ?? 0}px` } as React.CSSProperties}>
        <p>{TIPS[id]}</p><button type="button" className="link">Got it</button>
      </div>
    )}</div>
  );
}
