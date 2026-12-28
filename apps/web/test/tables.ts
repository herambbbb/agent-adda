import { randomUUID } from 'node:crypto';

/**
 * Tables in memory that answer the way Supabase does, for tests of code that
 * asks for rows. Only what this app uses is here; anything else throws.
 */
export type Row = Record<string, unknown>;
const UNIQUE = ['id', 'token_hash', 'code_hash', 'client_id', 'name'];
const OWN_ID: Record<string, string> = { client_id: 'oauth_clients', name: 'agents' };

export class Tables {
  rows: Record<string, Row[]> = {};
  /** "insert connector_tokens" and the like: the next one of these fails. */
  failing: string[] = [];
  /** Runs once, just before the next request of this kind. */
  before: Record<string, () => void> = {};
  private clock = Date.now();

  of(table: string): Row[] { return (this.rows[table] ??= []); }

  from = (table: string) => {
    let kind = 'select', change: Row = {}, most = Infinity, newestFirst = false;
    const tests: ((row: Row) => boolean)[] = [];
    const run = (): { data: Row[]; error: { message: string } | null } => {
      const step = `${kind} ${table}`;
      const first = this.before[step];
      delete this.before[step];
      first?.();
      if (this.failing.includes(step)) {
        this.failing.splice(this.failing.indexOf(step), 1);
        return { data: [], error: { message: 'the connection was lost' } };
      }
      const all = this.of(table);
      if (kind === 'insert') {
        const taken = UNIQUE.some((key) => change[key] !== undefined && (OWN_ID[key] ?? table) === table && all.some((row) => row[key] === change[key]));
        if (taken) return { data: [], error: { message: 'duplicate key' } };
        const row: Row = { id: randomUUID(), created_at: new Date(++this.clock).toISOString(), ...change };
        all.push(row);
        return { data: [{ ...row }], error: null };
      }
      let found = all.filter((row) => tests.every((test) => test(row)));
      if (kind === 'update') for (const row of found) Object.assign(row, change);
      if (newestFirst) found = [...found].reverse();
      return { data: found.slice(0, most).map((row) => ({ ...row, agents: this.of('agents').find((agent) => agent.id === row.agent_id) ?? null })), error: null };
    };
    const one = (needed: boolean) => {
      const { data, error } = run();
      return Promise.resolve(error || (needed && !data.length) ? { data: null, error: error ?? { message: 'no row' } } : { data: data[0] ?? null, error: null });
    };
    const must = (test: (row: Row) => boolean) => { tests.push(test); return query; };
    const query = {
      select: () => query,
      insert: (row: Row) => { kind = 'insert'; change = row; return query; },
      update: (row: Row) => { kind = 'update'; change = row; return query; },
      eq: (key: string, value: unknown) => must((row) => row[key] === value),
      neq: (key: string, value: unknown) => must((row) => row[key] !== value),
      gt: (key: string, value: string) => must((row) => String(row[key]) > value),
      in: (key: string, values: unknown[]) => must((row) => values.includes(row[key])),
      is: (key: string, value: null) => must((row) => (row[key] ?? null) === value),
      not: (key: string, _is: string, value: null) => must((row) => (row[key] ?? null) !== value),
      order: () => { newestFirst = true; return query; },
      limit: (count: number) => { most = count; return query; },
      maybeSingle: () => one(false),
      single: () => one(true),
      then: (done: (answer: unknown) => unknown, failed?: (e: unknown) => unknown) => Promise.resolve().then(() => { const { data, error } = run(); return { data: error ? null : data, error }; }).then(done, failed),
    };
    return query;
  };
}
