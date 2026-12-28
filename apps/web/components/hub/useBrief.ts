import { useCallback, useEffect, useRef, useState } from 'react';
import { awaySince, briefLines, dayOf, greeting, type Away } from '@/lib/hub/brief';
import type { Hub } from './hub-context';
import { ideasIn, problems } from './needs';
import { liveAgents, nameOf, openSpaces, type Overview } from './types';

const LAST_KEY = 'hub-last-visit', BRIEF_KEY = 'hub-brief';
interface Saved { day: string; since: number; done: boolean }
export interface Brief { greeting: string; /** Null while it is being fetched. */ lines: string[] | null }

function load(now: number): Saved {
  const day = dayOf(now);
  try {
    const saved = JSON.parse(localStorage.getItem(BRIEF_KEY) ?? 'null') as Saved | null;
    if (saved?.day === day && typeof saved.since === 'number') return saved;
  } catch { /* Not readable, so start again. */ }
  const next = { day, since: awaySince(Number(localStorage.getItem(LAST_KEY)) || null, now), done: false };
  localStorage.setItem(BRIEF_KEY, JSON.stringify(next));
  return next;
}

/** The summary shown on the first visit of the day, until it is read. */
export function useBrief(data: Overview | null, now: number, read: Hub['read'], on = true) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [away, setAway] = useState<{ since: number; facts: Away | null } | null>(null);
  const today = dayOf(now);
  useEffect(() => { if (on) setSaved(load(Date.now())); }, [on, today]);

  // A visit is someone using the page, not a tab left open.
  const noted = useRef(0);
  useEffect(() => {
    if (!on) return;
    const note = () => {
      const t = Date.now();
      if (t - noted.current < 30_000) return;
      noted.current = t;
      load(t); // Fixes when the time away began before this visit moves it.
      localStorage.setItem(LAST_KEY, String(t));
    };
    window.addEventListener('pointerdown', note);
    window.addEventListener('keydown', note);
    return () => { window.removeEventListener('pointerdown', note); window.removeEventListener('keydown', note); };
  }, [on]);

  const since = saved && !saved.done ? saved.since : null;
  useEffect(() => {
    if (since === null) return;
    let live = true;
    // The summary is an extra: if it does not load, go straight to the work.
    read({ brief: new Date(since).toISOString() }).then((facts) => { if (live) setAway({ since, facts }); }, () => { if (live) setAway({ since, facts: null }); });
    return () => { live = false; };
  }, [since, read]);

  const setDone = useCallback((done: boolean) => {
    setSaved((old) => {
      if (!old) return old;
      const next = { ...old, done };
      localStorage.setItem(BRIEF_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  let brief: Brief | null = null;
  if (data && since !== null) {
    if (away?.since !== since) brief = { greeting: greeting(now), lines: null };
    else if (away.facts) {
      const spaces = openSpaces(data), only = spaces.length === 1 ? spaces[0] : null;
      const stuck = problems(data, now).filter((p) => p.blocked).map((p) => nameOf(data.agents, p.agent_id));
      const lines = briefLines({
        ...away.facts, ran: liveAgents(data).filter((a) => a.last_check_in && Date.parse(a.last_check_in) >= since).map((a) => a.label),
        blocked: stuck, waiting: data.counts.approvals + ideasIn(data), one: only?.item_one ?? 'item', many: only?.item_many ?? 'items',
      });
      if (lines) brief = { greeting: greeting(now), lines };
    }
  }
  return { brief, setDone };
}
