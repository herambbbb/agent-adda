import { useEffect, type RefObject } from 'react';

/** A keyboard takes at least this much; a browser's own bars take less. */
const KEYBOARD_PX = 140;

/**
 * Keeps the app exactly as tall as what can be seen. Phone browsers scroll the
 * whole page up to show a text box and do not always put it back.
 */
export function useViewport(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const view = window.visualViewport, hub = ref.current?.parentElement;
    if (!view || !hub) return;
    const fit = () => {
      const keys = view.scale < 1.05 && window.innerHeight - view.height > KEYBOARD_PX;
      hub.toggleAttribute('data-keys', keys);
      if (keys) { hub.style.setProperty('--vh', `${view.height}px`); hub.style.top = `${view.offsetTop}px`; } else { hub.style.removeProperty('--vh'); hub.style.top = ''; if (window.scrollY && view.scale < 1.05) window.scrollTo(0, 0); }
    };
    fit();
    view.addEventListener('resize', fit); view.addEventListener('scroll', fit);
    return () => { view.removeEventListener('resize', fit); view.removeEventListener('scroll', fit); };
  }, [ref]);
}
