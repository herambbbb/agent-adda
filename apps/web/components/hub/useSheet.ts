import { useEffect, useRef, type RefObject } from 'react';

const PHONE = '(max-width: 720px)';
/** How far a flick carries on, in milliseconds of its speed. */
const CARRY_MS = 180;

/** On a phone the panel is a sheet: pull it down from its top, or from anywhere once it is scrolled to the top. */
export function useSheet(ref: RefObject<HTMLElement | null>, leaving: boolean, id: string, close: () => void) {
  const done = useRef(close);
  useEffect(() => { done.current = close; });
  // Opened again while it was on its way out.
  useEffect(() => { if (!leaving && ref.current) ref.current.style.transform = ''; }, [leaving, id, ref]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const scrim = el.previousElementSibling as HTMLElement | null, page = el.parentElement?.querySelector<HTMLElement>('.main');
    let start: { x: number; y: number } | null = null, on = false, at = 0, past: { y: number; t: number }[] = [];
    const show = (y: number) => {
      at = y;
      const open = 1 - Math.min(1, Math.max(0, y) / el.offsetHeight);
      el.style.transform = `translate3d(0,${y}px,0)`;
      if (scrim) scrim.style.opacity = String(open);
      if (page) page.style.transform = `scale(${1 - 0.06 * open})`;
    };
    const hold = (yes: boolean) => { for (const x of [el, scrim, page]) x?.toggleAttribute('data-held', yes); };
    const down = (e: TouchEvent) => {
      start = e.touches.length === 1 && window.matchMedia(PHONE).matches && !(e.target as Element).closest('input, textarea, select') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      on = false; past = [];
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const y = e.touches[0].clientY, dy = y - start.y, body = el.querySelector('.inspector-body');
      if (!on) {
        const inBody = body?.contains(e.target as Node);
        if (Math.abs(dy) < 4) return;
        if (dy < 0 || Math.abs(e.touches[0].clientX - start.x) > Math.abs(dy) || (inBody && body!.scrollTop > 0)) { start = null; return; }
        on = true; start.y = y; hold(true);
      }
      e.preventDefault();
      past.push({ y, t: e.timeStamp });
      while (past.length > 2 && e.timeStamp - past[0].t > 90) past.shift();
      const d = y - start.y;
      show(d > 0 ? d : d / 5);
    };
    const up = (e: TouchEvent) => {
      if (!on) return;
      on = false; start = null; hold(false);
      const first = past[0], last = past.at(-1)!, ms = last.t - first.t;
      // A finger that stopped before it lifted has no speed left.
      const lands = at + (ms > 0 && e.timeStamp - last.t < 100 ? (last.y - first.y) / ms : 0) * CARRY_MS;
      if (scrim) scrim.style.opacity = '';
      if (page) page.style.transform = '';
      if (e.type === 'touchend' && lands > el.offsetHeight * 0.35) { el.style.transform = 'translate3d(0,100%,0)'; done.current(); } else el.style.transform = '';
    };
    el.addEventListener('touchstart', down, { passive: true }); el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up); el.addEventListener('touchcancel', up);
    return () => { el.removeEventListener('touchstart', down); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', up); el.removeEventListener('touchcancel', up); };
  }, [ref]);
}
