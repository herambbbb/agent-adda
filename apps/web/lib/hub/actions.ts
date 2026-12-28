import type { AgentContext } from '@/lib/agent';
import { HUB_ACTIONS, type HubAction, type HubResult } from '@/lib/hub/tools';
import { getSupabaseClient } from '@/lib/db';
import { agentMay } from '@/lib/rate-limit';
import { trace } from '@/lib/hub/trace';
import { later, wake, wakeForAgentMessage } from '@/lib/hub/wake';
import { containsSecret, itemKey, jobKey, normalizeJobUrl, redact } from '@/lib/hub/job-input';

/** A refusal the agent should read and act on. */
export class HubError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** The hints the database functions raise, as HTTP statuses. */
const HINT_STATUS: Record<string, number> = {
  forbidden: 403, paused: 403, needs_approval: 403, not_found: 404, conflict: 409, claim_first: 409, which_space: 400,
};

async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await getSupabaseClient().rpc(name, args);
  if (!error) return data;
  const status = error.hint ? HINT_STATUS[error.hint] : undefined;
  if (status) throw new HubError(error.message, status);
  console.error(`[hub] ${name} failed: ${error.message}`);
  throw new HubError('The hub could not do that right now. Try again later.', 500);
}

/** What the owner wants every agent to know about them, or null. */
async function aboutOwner(): Promise<string | null> {
  const { data, error } = await getSupabaseClient()
    .from('hub_profile').select('body').order('id', { ascending: false }).limit(1).maybeSingle();
  if (error) {
    console.error(`[hub] profile read failed: ${error.message}`);
    throw new HubError('The hub could not do that right now. Try again later.', 500);
  }
  return data?.body || null;
}

/**
 * Run one agent action. Who the agent is comes only from its verified token;
 * whether it may do this is decided by the database functions.
 */
export async function runHubAction(ctx: AgentContext, action: HubAction, input: unknown): Promise<HubResult> {
  const started = Date.now();
  let status = 200;
  try {
    return redact(await perform(ctx, action, input));
  } catch (e) {
    status = e instanceof HubError ? e.status : 500;
    throw e;
  } finally {
    trace({ agentId: ctx.agentId, action, started, ended: Date.now(), status });
  }
}

/** What agents write as a blocker when there is none. */
const NOTHING = /^\s*(none|no|nothing|n\/?a|no blockers|-)[\s.]*$/i;

async function perform(ctx: AgentContext, action: HubAction, input: unknown): Promise<HubResult> {
  const definition = HUB_ACTIONS[action];
  if (!agentMay(ctx.agentId, definition.readOnly ? 'read' : 'write')) throw new HubError('Too many requests. Wait a minute and try again.', 429);

  const parsed = definition.schema.safeParse(input ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new HubError(`${issue?.path.join('.') || 'input'}: ${issue?.message ?? 'invalid'}`, 400);
  }
  if (containsSecret(parsed.data)) {
    throw new HubError('This looks like it contains a key or token. Remove it; every agent can read the hub.', 400);
  }
  // Each case below knows its own fields; the schema above has checked them.
  const a = parsed.data as Record<string, any>;
  const me = { p_agent: ctx.agentId };

  // Messages count as read once the agent shows that check_in's reply reached
  // it: by its receipt, or by going on to do anything else.
  if (action !== 'check_in' || a.receipt) {
    try {
      await rpc('hub_ack', { ...me, p_receipt: a.receipt ?? null });
    } catch {
      // Logged by rpc. The messages are sent again, marked as repeats.
    }
  }

  switch (action) {
    case 'check_in': {
      const about = await aboutOwner();
      // Only a request for help, so a check-in works without it.
      const unproven = await rpc('hub_unconfirmed', me).catch(() => []) as unknown[];
      const { you, playbook, spaces, receipt } = (await rpc('hub_visit', me)) as Record<string, any>;
      let ownerWrote = false;
      // Each space is split in two: what the owner set, and what agents wrote.
      const parts = ((spaces ?? []) as Record<string, any>[]).map((s) => {
        const { space, items_are, stages, details_to_fill_in, may_act_without_approval, rules, playbook: lessons, messages, ...work } = s;
        // "Owner" is set by the database from how the message was sent, and no
        // agent may take that name, so these are the owner's own words.
        const fromOwner = (messages ?? []).filter((m: { from: string }) => m.from === 'Owner');
        ownerWrote ||= fromOwner.length > 0;
        return {
          set: {
            space, items_are, stages, details_to_fill_in, may_act_without_approval, rules, playbook: lessons,
            ...(fromOwner.length ? { messages_from_the_owner: fromOwner } : {}),
          },
          work: { space, ...work, messages: (messages ?? []).filter((m: { from: string }) => m.from !== 'Owner') },
        };
      });
      return {
        instructions: {
          you, ...(about ? { about_the_owner: about } : {}), playbook,
          ...(ownerWrote ? {
            reply_first: 'Before other work, answer the owner\'s messages with post_message, in the space they were written in, even a greeting. If one is clearly meant for another agent, leave it to them.',
          } : {}),
          ...(receipt ? { receipt, messages_note: 'Messages marked sent_to_you_before may already have your answer. If more_messages is above 0, call check_in again with this receipt to get the rest.' } : {}),
          spaces: parts.map((p) => p.set),
          ...(parts.length ? {} : { note: 'The owner has not added you to a space yet, so there is nothing to do.' }),
        },
        data: {
          spaces: parts.map((p) => p.work),
          ...(unproven.length ? { please_confirm: { note: 'Marked done without proof. If you can see that one of these happened, send update_item with its item_id and proof.', items: unproven } } : {}),
        },
      };
    }
    case 'post_message': {
      const space = (await rpc('hub_pick_space', { ...me, p_name: a.space ?? null })) as { id: string; name: string; channel_id: string };
      const message = await rpc('hub_say', { ...me, p_channel: space.channel_id, p_text: a.text });
      later(() => wakeForAgentMessage(a.text, ctx.agentId, space.id));
      return { data: { posted: true, id: message, space: space.name } };
    }
    case 'submit_job': {
      const url = normalizeJobUrl(a.url);
      if (!url) throw new HubError('url must be a full http(s) link to the posting', 400);
      const { requisition_id, comp_source, gaps, space, ...job } = a;
      if (job.posted_on && Number.isNaN(Date.parse(job.posted_on))) throw new HubError('posted_on is not a real date', 400);
      return { data: await rpc('hub_add_item', {
        ...me, p_space: space ?? null, p_template: 'jobs', p_item: {
          ...job, url, key: jobKey(a.company, requisition_id, url),
          details: { ...(requisition_id ? { 'Requisition ID': requisition_id } : {}), ...(comp_source ? { 'Pay source': comp_source } : {}), ...(gaps ? { Gaps: gaps } : {}) },
        },
      }) };
    }
    case 'add_item': {
      const url = a.url ? normalizeJobUrl(a.url) : null;
      if (a.url && !url) throw new HubError('url must be a full http(s) link', 400);
      const details = Object.fromEntries(Object.entries(a.details ?? {}).slice(0, 30).map(([k, v]) => [k, String(v)]));
      return { data: await rpc('hub_add_item', {
        ...me, p_space: a.space ?? null,
        p_item: { title: a.title, url, key: itemKey(a.title, url), details, score: a.score, notes: a.notes },
      }) };
    }
    case 'find_items':
      if (a.item_id) return { data: await rpc('hub_read_item', { ...me, p_item: a.item_id }) };
      return { data: await rpc('hub_find_items', { ...me, p_space: a.space ?? null, p_stage: a.stage ?? null, p_query: a.query ?? null }) };
    case 'find_jobs':
      return { data: await rpc('hub_find_jobs', { ...me, p_stage: a.stage ?? null, p_query: a.query ?? null }) };
    case 'claim_item':
    case 'claim_job':
      return { data: await rpc('hub_claim_job', { ...me, p_job: a.item_id ?? a.job_id }) };
    case 'update_item':
    case 'update_job': {
      const item = { ...me, p_job: a.item_id ?? a.job_id };
      if (a.hand_to) {
        if (!a.progress) throw new HubError('Send progress with hand_to: the goal, what is done and what is left', 400);
        if (a.stage || a.note || a.release || a.proof || a.proposal || a.about_to_act !== undefined) throw new HubError('Send hand_to with only progress', 400);
        const handed = await rpc('hub_hand_over', { ...item, p_to: a.hand_to, p_note: a.progress }) as { item: unknown; wake: string | null };
        if (handed.wake) later(() => wake([handed.wake!], false));
        return { data: handed.item };
      }
      const other = a.stage || a.note || a.release || a.about_to_act !== undefined;
      if (!other && !a.progress && !a.proof) throw new HubError('Give a stage, a note, progress, proof, release: true, or about_to_act', 400);
      if (a.proof && (a.release || a.about_to_act !== undefined)) throw new HubError('Send proof once it is done', 400);
      if (a.about_to_act !== undefined && a.stage) throw new HubError('Send about_to_act on its own, before you act. Send the stage afterwards', 400);
      if (a.about_to_act && a.release) throw new HubError('Keep your claim while you act', 400);
      const noted = a.progress ? await rpc('hub_progress', { ...item, p_note: a.progress }) : undefined;
      const saved = !other ? noted : await rpc('hub_update_job', {
        ...item, p_stage: a.stage ?? null, p_note: a.note ?? null, p_release: a.release === true, p_proposal: a.proposal ?? null,
        ...(a.about_to_act === undefined ? {} : { p_acting: a.about_to_act }),
      });
      // The move is saved already, so this must not read as if it failed.
      if (a.proof) {
        try { await rpc('hub_confirm', { ...item, p_proof: a.proof }); } catch (e) {
          if (saved === undefined) throw e;
          return { data: { ...(saved as object), proof_not_saved: 'The rest is saved. Send the proof again on its own.' } };
        }
      }
      return { data: saved ?? { confirmed: true } };
    }
    case 'propose_lesson':
      return { data: { proposed: true, id: await rpc('hub_propose_lesson', { ...me, p_title: a.title, p_body: a.lesson, p_space: a.space ?? null }) } };
    case 'check_out':
      await rpc('hub_leave', { ...me, p_space: a.space ?? null, p_did: a.did, p_next: a.next ?? null, p_blockers: NOTHING.test(a.blockers ?? '') ? null : a.blockers ?? null, p_next_run: a.next_run_at ?? null });
      if (!a.learned) return { data: { saved: true } };
      // The report is saved already, so a failure here must not make the agent
      // send it again.
      try {
        await rpc('hub_propose_lesson', { ...me, p_title: a.learned.title, p_body: a.learned.lesson, p_space: a.learned.space ?? null });
        return { data: { saved: true, lesson: 'sent to the owner for approval' } };
      } catch {
        return { data: { saved: true, lesson: 'not saved; send it with propose_lesson' } };
      }
  }
}
