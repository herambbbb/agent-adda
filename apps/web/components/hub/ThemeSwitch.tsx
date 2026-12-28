'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Art, { paint } from './Art';
import { Icon } from './Icons';
import { still } from './motion';
import { Group, ToggleRow } from './Rows';
import { PALETTE_COOKIE, PALETTES, THEME_COOKIE, type Mode, type Palette, type Theme } from './theme';

const NAME: Record<Palette, string> = { night: 'Night', paper: 'Paper', plain: 'Plain', terminal: 'Terminal' };
const page = () => document.querySelector<HTMLElement>('.hub');
const DARK = '(prefers-color-scheme: dark)';
const watchDevice = (tell: () => void) => { const m = matchMedia(DARK); m.addEventListener('change', tell); return () => m.removeEventListener('change', tell); };

/** Light or dark, and which colours. Every choice is a small picture of itself. */
export default function ThemeSwitch({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState(initial);
  const deviceDark = useSyncExternalStore(watchDevice, () => matchMedia(DARK).matches, () => false);
  // It may have been changed since the page was made.
  useEffect(() => { const d = page()?.dataset; if (d) setTheme({ mode: d.theme as Mode, palette: d.palette as Palette }); }, []);
  function choose(change: Partial<Theme>) {
    const next = { ...theme, ...change };
    setTheme(next);
    const apply = () => { const el = page(); if (el) { el.dataset.theme = next.mode; el.dataset.palette = next.palette; } };
    // Fades from one set of colours to the other where the browser can.
    if (document.startViewTransition && !still()) document.startViewTransition(apply); else apply();
    for (const [name, value] of [[THEME_COOKIE, next.mode], [PALETTE_COOKIE, next.palette]]) document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
  }
  const shown = theme.mode === 'auto' ? (deviceDark ? 'dark' : 'light') : theme.mode;
  return (
    <div className="looks">
      <Group title="Appearance">
        <div className="sights" role="group" aria-label="Light or dark">
          {(['light', 'dark'] as const).map((m) => (
            <button type="button" key={m} aria-pressed={shown === m} onClick={() => choose({ mode: m })}>
              <span className="hub mini scenelet" data-theme={m} data-palette={theme.palette} aria-hidden="true"><strong>Home</strong><span className="face" style={paint(0)}><Art seed={0} place="sea" cell={5} /></span><s /><u /></span>
              {m === 'light' ? 'Light' : 'Dark'}<span className="check-dot" aria-hidden="true"><Icon name="check" size={13} /></span>
            </button>
          ))}
        </div>
        <ToggleRow label="Match this device" on={theme.mode === 'auto'} set={(on) => choose({ mode: on ? 'auto' : shown })} />
      </Group>
      <Group title="Theme">
        <div className="swatches" role="group" aria-label="Theme">
          {PALETTES.map((p) => (
            <button type="button" key={p} aria-pressed={theme.palette === p} onClick={() => choose({ palette: p })}>
              <span className="hub mini" data-theme={shown} data-palette={p} aria-hidden="true"><em>Aa</em><b /></span>{NAME[p]}
            </button>
          ))}
        </div>
      </Group>
    </div>
  );
}
