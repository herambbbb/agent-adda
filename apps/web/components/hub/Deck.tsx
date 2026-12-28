'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Icon, type IconName } from './Icons';
import { still } from './motion';

/** One decision. A swipe to the right says yes, to the left says no. */
/** Set once a card has been swiped on this device. */
export const SWIPED_KEY = 'hub-swiped';
export interface DeckCard {
  id: string; face: React.ReactNode; name: string;
  yes: { label: string; icon?: IconName; run: () => void }; no: { label: string; icon?: IconName; run: () => void };
  /** Either way means the same, so there is one button. */
  solo?: boolean;
  more?: { label: string; run: () => void };
}
interface Leaving { card: DeckCard; way: 1 | -1 }

/** Settles like something with weight: quick to move, a touch past, then still. */
const SPRING = 'linear(0,.009,.035 2.1%,.141,.281 6.7%,.723 12.9%,.938 16.7%,1.017,1.077,1.121,1.149 24.3%,1.159,1.163,1.161,1.154 29.9%,1.129 32.8%,1.051 39.6%,1.017 43.1%,.991,.977 51%,.974 53.8%,.975 57.1%,.997 69.8%,1.003 76.9%,1.004 83.8%,1)';
/** How far a flick carries on after the finger lifts, in milliseconds of its speed. */
const CARRY_MS = 160;
const SLOP = 7;

/**
 * A stack of cards. While a finger is down the card is the finger: position is
 * written straight to the element, one to one. Letting go hands over its speed.
 * A card can be caught again at any moment, even while it springs back.
 */
export default function Deck({ cards, onTop }: { cards: DeckCard[]; onTop?: (id: string) => void }) {
  const [leaving, setLeaving] = useState<Leaving[]>([]);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; from: { x: number; y: number }; on: boolean; low: boolean; past: { x: number; t: number }[] } | null>(null);
  const answered = useRef(false);
  const went = useRef(new Map<string, 1 | -1>());
  const waiting = cards.filter((c) => !leaving.some((l) => l.card.id === c.id));
  const top = waiting[0], topId = top?.id;
  const shown = [...leaving.map((l) => l.card), ...waiting.slice(0, 3)];
  const el = (id: string) => stage.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`) ?? null;

  useEffect(() => { if (topId) onTop?.(topId); }, [topId, onTop]);
  // A card that comes back does so from the side it left by.
  useLayoutEffect(() => {
    const way = topId && went.current.get(topId);
    if (!way) return;
    went.current.delete(topId);
    const card = el(topId);
    card?.style.setProperty('--yes', '0'); card?.style.setProperty('--no', '0');
    if (card && !still()) card.animate([{ transform: `translate3d(${way * window.innerWidth * 0.8}px,20px,0) rotate(${way * 14}deg)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.32,.72,0,1)' });
  }, [topId]);
  // The next card takes over the keyboard from the one that was answered.
  useLayoutEffect(() => {
    if (!answered.current || !topId) return;
    answered.current = false;
    el(topId)?.focus({ preventScroll: true });
  }, [topId]);

  /** Puts the card at (x, y), and lets the ones beneath and the buttons follow. */
  function place(card: HTMLElement, x: number, y: number) {
    const width = card.offsetWidth, part = Math.max(-1, Math.min(1, x / (width * 0.42)));
    card.style.transform = `translate3d(${x}px,${y}px,0) rotate(${(x / width) * (drag.current?.low ? -9 : 9)}deg)`;
    card.style.setProperty('--yes', String(Math.max(0, part))); card.style.setProperty('--no', String(Math.max(0, -part)));
    const next = waiting[1] && el(waiting[1].id), far = Math.abs(part);
    if (next) next.style.transform = `translate3d(0,${16 - 16 * far}px,0) scale(${0.945 + 0.055 * far})`;
  }
  function letGo(card: HTMLElement) {
    // From here CSS takes over, from wherever things are now.
    for (const c of [card, waiting[1] && el(waiting[1].id)]) if (c) { c.removeAttribute('data-held'); c.style.transform = ''; c.style.setProperty('--yes', '0'); c.style.setProperty('--no', '0'); }
  }

  function answer(card: DeckCard, way: 1 | -1, speed = 0) {
    const node = el(card.id);
    went.current.set(card.id, way);
    answered.current = !!stage.current?.parentElement?.contains(document.activeElement);
    if (node && !still()) {
      const at = new DOMMatrix(getComputedStyle(node).transform), width = window.innerWidth;
      const goal = way * (width / 2 + node.offsetWidth), ms = Math.max(200, Math.min(380, Math.abs(goal - at.e) / Math.max(1.5, Math.abs(speed))));
      setLeaving((old) => [...old, { card, way }]);
      node.style.setProperty(way > 0 ? '--yes' : '--no', '1');
      const flight = node.animate([{ transform: getComputedStyle(node).transform }, { transform: `translate3d(${goal}px,${at.f + (speed ? 40 : 10)}px,0) rotate(${way * 16}deg)` }],
        { duration: ms, easing: speed ? 'cubic-bezier(.2,.6,.4,1)' : 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' });
      // It may already be back, if saving failed or it was undone, so let go of it.
      void flight.finished.catch(() => {}).then(() => { flushSync(() => setLeaving((old) => old.filter((l) => l.card.id !== card.id))); flight.cancel(); });
    }
    const next = waiting[1] && el(waiting[1].id);
    if (next) { next.removeAttribute('data-held'); next.style.transform = ''; }
    (way > 0 ? card.yes : card.no).run();
  }

  function down(e: React.PointerEvent<HTMLElement>) {
    if (!top || drag.current || e.button || (e.target as HTMLElement).closest('button, a, textarea, input')) return;
    const card = e.currentTarget, m = new DOMMatrix(getComputedStyle(card).transform), box = card.getBoundingClientRect();
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: { x: m.e, y: m.f }, on: Math.abs(m.e) > 2, low: e.clientY > box.top + box.height * 0.6, past: [{ x: e.clientX, t: e.timeStamp }] };
    if (drag.current.on) hold(card, e.pointerId);
  }
  function hold(card: HTMLElement, id: number) {
    card.setPointerCapture(id);
    card.setAttribute('data-held', '');
    if (waiting[1]) el(waiting[1].id)?.setAttribute('data-held', '');
  }
  function move(e: React.PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.on) {
      if (Math.abs(dy) > SLOP * 1.6 && Math.abs(dy) > Math.abs(dx)) { drag.current = null; return; }
      if (Math.abs(dx) < SLOP) return;
      d.on = true; d.x += Math.sign(dx) * SLOP;
      hold(e.currentTarget, e.pointerId);
    }
    d.past.push({ x: e.clientX, t: e.timeStamp });
    while (d.past.length > 2 && e.timeStamp - d.past[0].t > 90) d.past.shift();
    place(e.currentTarget, d.from.x + e.clientX - d.x, d.from.y + (e.clientY - d.y) * 0.35);
  }
  function up(e: React.PointerEvent<HTMLElement>) {
    const d = drag.current, card = e.currentTarget;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.on) { if (e.type === 'pointerup') top?.more?.run(); return; }
    const first = d.past[0], last = d.past.at(-1)!, ms = last.t - first.t;
    // A finger that stopped before it lifted has no speed left.
    const speed = ms > 0 && e.timeStamp - last.t < 100 ? (last.x - first.x) / ms : 0, x = d.from.x + e.clientX - d.x;
    const lands = x + speed * CARRY_MS;
    // A flick back towards the middle always means "no, wait".
    if (e.type === 'pointerup' && top && Math.abs(lands) > card.offsetWidth * 0.4 && Math.sign(lands) === Math.sign(x)) {
      localStorage.setItem(SWIPED_KEY, '1');
      answer(top, lands > 0 ? 1 : -1, speed);
    } else letGo(card);
  }

  return (
    <div className="deck" style={{ '--spring': SPRING } as React.CSSProperties}>
      <div className="felt" ref={stage}>
        {shown.map((c) => {
          const gone = leaving.some((l) => l.card.id === c.id), depth = gone ? 0 : waiting.indexOf(c), front = !gone && depth === 0;
          return (
            <article key={c.id} className="card" data-card={c.id} data-depth={depth} data-gone={gone || undefined} inert={!front} tabIndex={-1} aria-label={c.name} aria-hidden={!front || undefined}
              style={{ zIndex: gone ? 9 : 5 - depth }} {...(front ? { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up } : {})}>
              {c.face}
              <span className="stamp yes" aria-hidden="true">{c.yes.label}</span><span className="stamp no" aria-hidden="true">{c.no.label}</span>
            </article>
          );
        })}
      </div>
      {top && <div className="deck-keys">
        {!top.solo && <button className="key no" onClick={() => answer(top, -1)}><i><Icon name={top.no.icon ?? 'close'} size={24} /></i><span>{top.no.label}</span></button>}
        {top.more && <button className="key more" onClick={top.more.run}><i><Icon name="list" size={19} /></i><span>{top.more.label}</span></button>}
        <button className="key yes" onClick={() => answer(top, 1)}><i><Icon name={top.yes.icon ?? 'check'} size={26} /></i><span>{top.yes.label}</span></button>
      </div>}
    </div>
  );
}
