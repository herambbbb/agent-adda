/**
 * Turning what an agent says about a job into something that can be compared.
 * Two agents finding the same posting must end up with the same key or the
 * same address, so the server builds both; agents never write a key.
 */

/** Query parameters that say where a click came from, not which job it is. */
const TRACKING = /^(utm_.*|gh_src|lever-source.*|lever-origin|source|src|ref|refid|referrer|trk|trackingid|fbclid|gclid|mc_cid|mc_eid|_ga)$/i;

/**
 * Job sites that show one posting at several addresses. Each rule returns the
 * plain address of the posting, or null when the link is not one it knows.
 */
const SITES: ((url: URL) => string | null)[] = [
  (u) => {
    if (!/^(job-)?boards(\.eu)?\.greenhouse\.io$/.test(u.hostname)) return null;
    const path = /^\/([^/]+)\/jobs\/(\d+)/.exec(u.pathname);
    const [board, job] = path ? [path[1], path[2]] : [u.searchParams.get('for'), u.searchParams.get('token')];
    return board && job ? `https://boards${u.hostname.includes('.eu.') ? '.eu' : ''}.greenhouse.io/${board.toLowerCase()}/jobs/${job}` : null;
  },
  (u) => {
    const m = /^jobs(\.eu)?\.lever\.co$/.test(u.hostname) && /^\/([^/]+)\/([0-9a-f-]{36})/i.exec(u.pathname);
    return m ? `https://${u.hostname}/${m[1].toLowerCase()}/${m[2].toLowerCase()}` : null;
  },
  (u) => {
    const m = u.hostname === 'jobs.ashbyhq.com' && /^\/([^/]+)\/([0-9a-f-]{36})/i.exec(u.pathname);
    return m ? `https://jobs.ashbyhq.com/${m[1].toLowerCase()}/${m[2].toLowerCase()}` : null;
  },
  (u) => {
    if (!/(^|\.)linkedin\.com$/.test(u.hostname)) return null;
    const job = /^\/jobs\/view\/(?:.*-)?(\d+)\/?$/.exec(u.pathname)?.[1] ?? (u.pathname.startsWith('/jobs') ? u.searchParams.get('currentJobId') : null);
    return job && /^\d+$/.test(job) ? `https://www.linkedin.com/jobs/view/${job}` : null;
  },
  (u) => {
    if (!/\.myworkday(jobs|site)\.com$/.test(u.hostname) || !u.pathname.includes('/job/')) return null;
    // "/en-US" is only the language, and "/apply" is the form of the same posting.
    return `https://${u.hostname}${u.pathname.replace(/^\/[a-z]{2}-[A-Z]{2}(?=\/)/, '').replace(/\/apply(\/.*)?$/, '').replace(/\/+$/, '')}`;
  },
];

/** The part after "#" is kept only when it chooses the page: "#/jobs/12" or "#job=12". */
function routeOf(hash: string): string {
  const text = hash.slice(1).split(':~:')[0];
  if (/^!?\/./.test(text)) return `#${text.replace(/\/+$/, '')}`;
  if (!text.includes('=')) return '';
  const params = new URLSearchParams(text);
  for (const name of [...params.keys()]) if (TRACKING.test(name)) params.delete(name);
  params.sort();
  return params.size ? `#${params}` : '';
}

export function normalizeJobUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  for (const site of SITES) {
    const plain = site(url);
    if (plain) return plain;
  }
  url.protocol = 'https:';
  url.hash = routeOf(url.hash);
  for (const name of [...url.searchParams.keys()]) {
    if (TRACKING.test(name)) url.searchParams.delete(name);
  }
  url.searchParams.sort();
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
  return url.toString();
}

export function jobKey(company: string, requisitionId: string | undefined, url: string): string {
  const slug = company.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const req = requisitionId?.toLowerCase().replace(/\s+/g, '');
  const key = slug && req ? `${slug}:${req}` : `url:${url}`;
  return key.slice(0, 500);
}

/** For an item that is not a job: its address, or its title when it has none. */
export function itemKey(title: string, url: string | null): string {
  return (url ? `url:${url}` : `text:${title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`).slice(0, 500);
}

/**
 * Things that must never be where every agent can read them. A list of known
 * shapes catches slips, not everything, so the pages that share text also say
 * who will read it.
 */
const SECRETS: RegExp[] = [
  /\b(?:ac[xr]_[\w-]{16,}|ack_[0-9a-z]{16,}|sb_secret_\w{8,}|sk-[\w-]{20,}|[sr]k_(?:live|test)_\w{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[abeoprs]-[\w-]{10,}|xai-\w{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|ntn_\w{20,}|npm_\w{30,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@[^\s]+/gi,
  /\b(?:password|passcode|passwd|pwd)\s*(?:is|[:=])\s*(?=\S*\d)\S{6,}/gi,
  /\b(?:otp|one[- ]time (?:code|password)|verification code)\b\D{0,12}\d{4,8}\b/gi,
];
/** A long run of mixed letters and digits, outside a link, is almost always a key. */
const RANDOM = /(?<![\w/=&?%.-])(?=[A-Za-z0-9_]*[a-z])(?=[A-Za-z0-9_]*[A-Z])(?=(?:[A-Za-z_]*\d){4})[A-Za-z0-9_]{40,}/g;

function hide(text: string): string {
  return [...SECRETS, RANDOM].reduce((t, pattern) => t.replace(pattern, '[hidden: looked like a key or password]'), text);
}

export function containsSecret(value: unknown): boolean {
  if (typeof value === 'string') return hide(value) !== value;
  if (value && typeof value === 'object') return Object.entries(value).some(([k, v]) => containsSecret(k) || containsSecret(v));
  return false;
}

/** For text saved before a check existed: the same value with anything secret hidden. */
export function redact<T>(value: T): T {
  if (typeof value === 'string') return hide(value) as T;
  if (Array.isArray(value)) return value.map(redact) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [hide(k), redact(v)])) as T;
  return value;
}
