/** Which screen is open, kept in the address so reload, Back and links work. */
export const PAGES = ['home', 'inbox', 'items', 'approvals', 'playbook', 'agents', 'connect', 'settings', 'new-space', 'help', 'more'] as const;
export type Page = (typeof PAGES)[number];
/** What the panel on the right shows. `part` is a page inside it, such as an agent's connection. */
export interface Pick { type: 'item' | 'agent' | 'report'; id: string; part?: string }
export interface Place { space?: string; page: Page; pick?: Pick; /** A page inside the space's settings. */ part?: string }

const TYPES: Pick['type'][] = ['item', 'agent', 'report'];
const isPage = (v?: string): v is Page => PAGES.includes(v as Page);

/** "s/<space>/<page>/<type>/<id>/<part>". Addresses from before this layout still open the right thing. */
export function readPlace(hash: string): Place {
  const parts = hash.replace(/^#/, '').split('/');
  const space = parts[0] === 's' && parts[1] ? parts[1] : undefined;
  const [first, second, third, part] = parts[0] === 's' ? parts.slice(2) : parts;
  const page: Page = isPage(first) ? first : first === 'jobs' ? 'items' : 'home';
  if (TYPES.includes(second as Pick['type']) && third) return { space, page, pick: { type: second as Pick['type'], id: third, ...(part ? { part } : {}) } };
  if (page === 'settings' && second) return { space, page, part: second };
  if (page === 'agents' && second === 'new') return { space, page: 'connect' };
  if (second && (page === 'items' || page === 'agents')) return { space, page, pick: { type: page === 'items' ? 'item' : 'agent', id: second } };
  return { space, page };
}

export function writePlace({ space, page, pick, part }: Place): string {
  return [...(space ? ['s', space] : []), page, ...(page === 'settings' && part && !pick ? [part] : []), ...(pick ? [pick.type, pick.id, ...(pick.part ? [pick.part] : [])] : [])].join('/');
}
