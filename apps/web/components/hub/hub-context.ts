'use client';

import { createContext, useContext } from 'react';
import type { Place } from '@/lib/hub/route';
import type { Chat, Entry } from '@/lib/hub/timeline';
import type { Brief } from './useBrief';
import type { Item, Lesson, Overview, Space } from './types';

/** Sends an owner action. `done` is shown briefly once it has worked. */
export type Act = (body: Record<string, unknown>, done?: string | ((out: Record<string, any>) => string)) => Promise<Record<string, any> | null>;

/** A message the owner sent that the server has not confirmed yet. */
export interface Outgoing { id: string; space_id: string; text: string; at: string; failed: string | null }

export type Way = 'oauth' | 'mcp' | 'web';
/** An agent being connected. Kept by HubApp, so changing page does not lose a key that is shown once. */
export interface Setup { agent_id: string; name: string; key: string; way: Way; since: number }

export interface Hub {
  data: Overview; /** Made up, and only in this page. */ sample: boolean; now: number; act: Act;
  /** The space on screen, and where in it. */
  space: Space | undefined; place: Place;
  /** Opens a page. What is left out stays as it is, except the panel, which closes. */
  go: (to: Partial<Place>) => void;
  /** Opens something in the panel beside the current page, or closes it. */
  inspect: (pick?: Place['pick']) => void;
  /** Reads part of the hub. Throws with a message for the owner. */
  read: (query: Record<string, string>) => Promise<any>;
  /** Move an item, with Undo. */
  /** An approval uses the owner's wording from `reword`, whichever button it came from. */
  move: (item: Item, stage: string) => Promise<void>;
  /** What the owner is writing for the agent to do in place of its proposal. */
  reword: (id: string, text: string | null) => void;
  /** Opens the chat, beside the cards when it is there, with these words started unless something is already written. */
  talk: (spaceId: string, words: string) => void;
  /** A short note at the top, with an optional way back. */
  tell: (text: string, undo?: () => void) => void;
  /** What was put aside on this device, by id. */
  later: { list: string[]; hide: (id: string) => void; unhide: (id: string) => void };
  /** Whether the chat is beside the cards. */
  wide: boolean;
  settleLesson: (lesson: Lesson, status: 'approved' | 'rejected', body?: string) => Promise<boolean>;
  /** What is being decided right now, by id. Several can be at once. */
  pending: ReadonlySet<string>;
  /** Marks something as being decided while `work` runs. */
  during: (id: string, work: () => Promise<void>) => Promise<void>;
  undone: string;
  chats: Record<string, Chat>; /** Loads earlier entries until one passes `wanted`. */
  older: (spaceId: string, wanted: (e: Entry) => boolean) => Promise<void>;
  outbox: Outgoing[]; send: (spaceId: string, text: string) => void; resend: (id: string) => void; discard: (id: string) => void;
  drafts: Record<string, string>; setDraft: (spaceId: string, text: string) => void;
  moreApprovals: () => void;
  /** The summary of the time away, until it has been read. */
  brief: Brief | null; setBriefDone: (done: boolean) => void;
  setup: Setup | null; setSetup: (s: Setup | null) => void;
}

export const HubContext = createContext<Hub | null>(null);

export function useHub(): Hub {
  const hub = useContext(HubContext);
  if (!hub) throw new Error('useHub needs HubContext');
  return hub;
}
