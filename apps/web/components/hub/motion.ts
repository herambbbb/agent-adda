/**
 * Motion that CSS cannot do alone: letting something leave after React has
 * removed it. Only transform and opacity move, so the page keeps up on slow machines.
 */
const OUT = 'cubic-bezier(.23,1,.32,1)';
export const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Send a card away: a copy slides off while what follows closes the gap. Call it just before the change that removes the card. */
export function leave(card: Element | null, dx: number) {
  const shell = card?.closest('.shell');
  if (!(card instanceof HTMLElement) || !shell || still()) return;
  const box = card.getBoundingClientRect();
  const copy = card.cloneNode(true) as HTMLElement;
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  copy.classList.add('leaving-copy');
  for (const x of copy.querySelectorAll('[id]')) x.removeAttribute('id');
  const typed = card.querySelectorAll('textarea');
  copy.querySelectorAll('textarea').forEach((x, i) => { x.value = typed[i].value; });
  Object.assign(copy.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  shell.append(copy);
  copy.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${dx}px)` }], { duration: 220, easing: OUT, fill: 'forwards' })
    .finished.catch(() => {}).then(() => copy.remove());
  const rest = [...(card.parentElement?.children ?? [])].filter((x) => x !== card).map((el) => ({ el, top: el.getBoundingClientRect().top }));
  requestAnimationFrame(() => {
    for (const { el, top } of rest) {
      const d = el.isConnected ? top - el.getBoundingClientRect().top : 0;
      if (Math.abs(d) > 1) el.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 260, easing: OUT });
    }
  });
}
