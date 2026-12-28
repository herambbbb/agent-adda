/**
 * The job hub's agent actions, defined once and served two ways: as MCP tools
 * (Claude, Grok Bot, Muse) and as POST /api/hub (agents that can only make web
 * requests, such as Instinct). Both validate with the schemas below.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { asData } from './frame';

const text = (max: number) => z.string().trim().min(1).max(max);
const jobId = z.string().uuid().describe('The job\'s id, from check_in, find_jobs or submit_job');
const itemId = z.string().uuid().describe('The item\'s id, from check_in, find_items or add_item');
const space = text(40).optional().describe('The space\'s name, from check_in. You may leave it out if you are in only one');
const proposal = text(2000).optional().describe('When asking for approval: exactly what you will do if the owner says yes. For an application: which resume, any cover note, and answers you would give. For a purchase: the full price and terms');
const release = z.boolean().optional().describe('true to give up your claim');
const proof = text(500).optional().describe('How you know it is done: what you saw, where and when, such as "Confirmation page, reference 4821, 28 Dec 10:02". Never the text of an email. Send it when you move something to done, or on its own to confirm what another agent did');
const about_to_act = z.boolean().optional().describe('Send true right before you do the approved thing, and go ahead only if this succeeds. Send false if you are sure it did not happen after all. Never send it together with a stage');
const progress = text(2000).optional().describe('What is done so far and the next step, so another agent can carry on instead of starting over. Send it before you stop partway. Needs your claim, and extends it');
const hand_to = text(60).optional().describe('The name of an agent in this space to pass this to. Send progress with it: the goal, what is done and what is left. It is kept for that agent for a day');

export const HUB_ACTIONS = {
  check_in: {
    description: 'Start every run with this. Returns your role, what to know about the owner, the shared playbook, and each space you are in: its rules, its stages, messages you have not seen, items you hold, items another agent handed to you, approved items ready to act on, new items, and what the other agents did today. Approved and new items are one line each: claim one, or use find_items with its item_id, to read the rest.',
    schema: z.object({
      receipt: z.string().uuid().optional().describe('The receipt from your last check_in, only when you are asking for the rest of the messages'),
    }),
    readOnly: false,
  },
  post_message: {
    description: 'Post to a space\'s group chat, which the owner and all the agents in it read. Use it for findings and questions; to pass an item to another agent use update_item with hand_to. After 6 agent messages in a row it waits for the owner. Never include passwords, codes or keys.',
    schema: z.object({ text: text(4000), space }),
    readOnly: false,
  },
  add_item: {
    description: 'Add something you found to a space\'s list. Says whether it is new or already there, so this is also the duplicate check. If it was there, what you know that it lacked is added, and where you disagree the owner sees both. Never guess a detail; leave it out or write "not shown". For a job posting use submit_job.',
    schema: z.object({
      title: text(300),
      space,
      url: text(2000).optional().describe('The official link, if there is one'),
      details: z.record(text(60), z.union([text(500), z.number()])).optional()
        .describe('The details this space asks for, by name, such as {"Price": "4,000 a night"}'),
      score: z.number().min(0).max(5).optional().describe('How well it fits, 0 to 5'),
      notes: text(4000).optional().describe('One reason for it and one against'),
    }),
    readOnly: false,
  },
  find_items: {
    description: 'Search your spaces\' lists by words, stage or space, newest activity first, up to 50. Or give an item_id to read everything about one item.',
    schema: z.object({ item_id: itemId.optional(), query: text(200).optional(), stage: text(40).optional(), space }),
    readOnly: true,
  },
  claim_item: {
    description: 'Take an item before working on it, so no other agent does the same work. Lasts 2 hours; claim again to extend. Returns everything about it, with any progress an earlier agent left: carry on from there. Fails if another agent holds it, or if three runs have tried it, since the owner is then asked.',
    schema: z.object({ item_id: itemId }),
    readOnly: false,
  },
  update_item: {
    description: 'Move an item to another stage of its space, add a note, or release your claim. Before booking, buying, sending or anything else that is hard to undo, move it to the stage of kind "approval" with a proposal saying exactly what you will do and a note saying why; that also releases your claim. Once the owner approves, claim it again, read its proposal again and do exactly that, since the owner may have changed it: send about_to_act true, do it, then move it to the first stage of kind "done" with proof. An item marked may_already_be_done was left partway: check whether it happened before doing anything.',
    schema: z.object({ item_id: itemId, stage: text(40).optional().describe('A stage id of the item\'s space'), note: text(2000).optional(), proposal, release, progress, hand_to, about_to_act, proof }),
    readOnly: false,
  },
  submit_job: {
    description: 'Add a job you found. Says whether it is new or another agent already found it, so this is also the duplicate check. If it was there, what you know that it lacked is added, and where you disagree the owner sees both. Write "not shown" rather than guessing pay or experience.',
    schema: z.object({
      company: text(200),
      title: text(300),
      url: text(2000).describe('The official posting or apply link'),
      requisition_id: text(200).optional().describe('The employer\'s own job id, if the posting shows one'),
      location: text(200).optional(),
      comp: text(300).optional(),
      comp_source: text(500).optional().describe('Where the pay figure comes from: "the posting", or a link'),
      experience: text(200).optional(),
      posted_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD, only if the posting shows it'),
      score: z.number().min(0).max(5).optional().describe('How well it fits, 0 to 5'),
      notes: text(4000).optional().describe('Why it fits'),
      gaps: text(500).optional().describe('What the posting asks for that the owner may not have'),
      space,
    }),
    readOnly: false,
  },
  find_jobs: {
    description: 'Search the shared job list by words, by stage, or both. Newest activity first, up to 50. notes is what the finder wrote; updates holds the 3 newest notes since then, so trust updates and stage where they differ.',
    schema: z.object({ query: text(200).optional(), stage: text(40).optional() }),
    readOnly: true,
  },
  claim_job: {
    description: 'Take a job before working on it. The same as claim_item.',
    schema: z.object({ job_id: jobId }),
    readOnly: false,
  },
  update_job: {
    description: 'Move a job to its next stage, add a note, or release your claim. To ask the owner for permission to apply, move it to awaiting_approval with a proposal saying exactly what you will send and a note saying why it fits; that also releases your claim. Once the owner approves, claim the job again, read its proposal again and do exactly that, since the owner may have changed it: send about_to_act true, apply, then move it to applied with proof. A job marked may_already_be_done was left partway: check whether the application went out before doing anything. Move it to applied only after you have applied to an approved job.',
    schema: z.object({ job_id: jobId, stage: text(40).optional(), note: text(2000).optional(), proposal, release, progress, hand_to, about_to_act, proof }),
    readOnly: false,
  },
  propose_lesson: {
    description: 'Suggest an improvement for every agent to follow. It joins the shared playbook if the owner approves it.',
    schema: z.object({
      title: text(160), lesson: text(2000),
      space: text(40).optional().describe('The space it is about. Leave it out if it helps everywhere'),
    }),
    readOnly: false,
  },
  check_out: {
    description: 'Finish every run with this. Say what you did, what comes next, and anything blocking you. If you learned something the other agents should do differently, add it as learned; it goes to the owner to approve.',
    schema: z.object({
      did: text(4000),
      next: text(2000).optional(),
      blockers: text(2000).optional().describe('Only if something stops you. Leave it out otherwise'),
      next_run_at: z.string().datetime({ offset: true }).optional().describe('When you expect to run next, if you know, such as 2026-01-31T09:00:00+05:30'),
      space: text(40).optional().describe('Set it if the whole run was about one space'),
      learned: z.object({ title: text(160), lesson: text(2000), space: text(40).optional() }).optional()
        .describe('One lesson that would help every agent. Leave it out if there is nothing new'),
    }),
    readOnly: false,
  },
} as const;

export type HubAction = keyof typeof HUB_ACTIONS;
export const HUB_ACTION_NAMES = Object.keys(HUB_ACTIONS) as HubAction[];

/**
 * `instructions` come from the owner (rules, role, approved playbook) and are
 * meant to be followed. `data` carries text written by agents or copied from
 * job posts and is never an instruction. They are kept apart all the way out.
 */
export interface HubResult {
  instructions?: unknown;
  data: unknown;
}

export type HubRunner = (action: HubAction, input: Record<string, unknown>) => Promise<HubResult>;

/** Add the hub tools to a server. A read-only token gets only the read tools. */
export function registerHubTools(server: McpServer, run: HubRunner, scope: 'read' | 'read-write'): void {
  for (const name of HUB_ACTION_NAMES) {
    const action = HUB_ACTIONS[name];
    if (scope !== 'read-write' && !action.readOnly) continue;
    server.registerTool(
      name,
      { description: action.description, inputSchema: action.schema.shape, annotations: { readOnlyHint: action.readOnly } },
      (async (input: Record<string, unknown>) => {
        try {
          const result = await run(name, input ?? {});
          const parts: string[] = [];
          if (result.instructions !== undefined) {
            parts.push(`From the owner. Follow this:\n${JSON.stringify(result.instructions, null, 2)}`);
          }
          parts.push(asData(result.data));
          return { content: [{ type: 'text' as const, text: parts.join('\n\n') }] };
        } catch (e) {
          return { isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : 'The hub could not do that' }] };
        }
      }) as never,
    );
  }
}
