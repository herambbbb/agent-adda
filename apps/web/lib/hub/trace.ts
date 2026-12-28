import { createHash, randomBytes } from 'node:crypto';
import type { HubAction } from '@/lib/hub/tools';
import { getSupabaseClient } from '@/lib/db';
import { later } from '@/lib/hub/wake';

/**
 * Optional tracing to Langfuse, over its OpenTelemetry endpoint.
 *
 * One trace per run: check_in is the root and every later action hangs from
 * it. Only the agent's name, the action, its timing and whether it worked are
 * sent. Nothing written in the hub is.
 */
const VALUE = (v: string | number | boolean) =>
  typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { boolValue: v } : { intValue: String(v) };
const hex = (s: string, chars: number) => createHash('sha256').update(s).digest('hex').slice(0, chars);
const nanos = (ms: number) => `${Math.round(ms)}000000`;

export interface Step { agentId: string; action: HubAction; started: number; ended: number; status: number }

export function tracingOn(): boolean {
  return !!(process.env.LANGFUSE_SECRET_KEY && process.env.LANGFUSE_PROJECT_ID);
}

export function spanFor(step: Step, agent: { label: string; last_check_in: string | null }) {
  const run = `${step.agentId}:${agent.last_check_in ?? 'none'}`;
  const root = hex(`root:${run}`, 16);
  const isRoot = step.action === 'check_in' && step.status === 200;
  const failed = step.status >= 400;
  const attributes: Record<string, string | number | boolean> = {
    'langfuse.trace.name': 'agent run',
    'langfuse.user.id': agent.label,
    'langfuse.session.id': `${agent.label} ${new Date(step.started).toISOString().slice(0, 10)}`,
    'langfuse.observation.type': isRoot ? 'agent' : 'tool',
    'langfuse.observation.metadata.status': step.status,
    ...(failed ? { 'langfuse.observation.level': 'ERROR', 'langfuse.observation.status_message': `refused with ${step.status}` } : {}),
  };
  return {
    traceId: hex(`trace:${run}`, 32),
    spanId: isRoot ? root : randomBytes(8).toString('hex'),
    ...(isRoot ? {} : { parentSpanId: root }),
    name: step.action, kind: 2,
    startTimeUnixNano: nanos(step.started), endTimeUnixNano: nanos(Math.max(step.ended, step.started + 1)),
    attributes: Object.entries(attributes).map(([key, v]) => ({ key, value: VALUE(v) })),
    status: { code: failed ? 2 : 1 },
  };
}

export function trace(step: Step): void {
  if (!tracingOn()) return;
  later(async () => {
    const { data } = await getSupabaseClient().from('hub_agents').select('label, last_check_in').eq('agent_id', step.agentId).maybeSingle();
    if (!data) return;
    const host = (process.env.LANGFUSE_HOST || 'https://cloud.langfuse.com').replace(/\/+$/, '');
    const res = await fetch(`${host}/api/public/otel/v1/traces`, {
      method: 'POST', signal: AbortSignal.timeout(10_000), redirect: 'error',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${process.env.LANGFUSE_SECRET_KEY}`,
        'langfuse-project-id': process.env.LANGFUSE_PROJECT_ID!,
        'x-langfuse-ingestion-version': '4',
      },
      body: JSON.stringify({
        resourceSpans: [{
          resource: { attributes: [{ key: 'service.name', value: { stringValue: 'agent-hub' } }] },
          scopeSpans: [{ scope: { name: 'agent-hub' }, spans: [spanFor(step, data)] }],
        }],
      }),
    });
    if (!res.ok) console.error(`[hub] tracing was refused: ${res.status}`);
  });
}
