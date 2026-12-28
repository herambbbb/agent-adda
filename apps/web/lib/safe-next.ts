const HERE = 'http://here.invalid';

/** Where to go after signing in: a page of this site, or the hub if the link points anywhere else. */
export function safeNextPath(next: string | null | undefined): string {
  if (!next?.startsWith('/')) return '/hub';
  const url = URL.canParse(next, HERE) ? new URL(next, HERE) : null;
  // The browser's own reading of the link decides, so "//other.site" and "/\other.site" are caught too.
  return url?.origin === HERE && !url.pathname.startsWith('//') ? url.pathname + url.search + url.hash : '/hub';
}
