export const THEME_COOKIE = 'hub-theme';
export const PALETTE_COOKIE = 'hub-palette';
export const MODES = ['auto', 'light', 'dark'] as const;
export const PALETTES = ['night', 'paper', 'plain', 'terminal'] as const;
export type Mode = (typeof MODES)[number];
export type Palette = (typeof PALETTES)[number];
export interface Theme { mode: Mode; palette: Palette }
/** The page behind everything, light and dark, for the bars of the browser. */
export const PAGE: Record<Palette, [string, string]> = { night: ['#f5f5f9', '#000000'], paper: ['#faf9f5', '#1a1815'], plain: ['#ffffff', '#121214'], terminal: ['#f3f6ee', '#030704'] };

/** The font each one uses for headings, asked for early so the words do not change shape. */
export const FACE: Record<Palette, string> = { night: '/fonts/bricolage.woff2', paper: '/fonts/literata.woff2', plain: '/fonts/geist.woff2', terminal: '/fonts/departure.woff2' };

/** Reads both choices from the cookies, falling back to the defaults. */
export function readTheme(cookies: { get: (name: string) => { value: string } | undefined }): Theme {
  return {
    mode: MODES.find((m) => m === cookies.get(THEME_COOKIE)?.value) ?? 'auto',
    palette: PALETTES.find((p) => p === cookies.get(PALETTE_COOKIE)?.value) ?? 'night',
  };
}
