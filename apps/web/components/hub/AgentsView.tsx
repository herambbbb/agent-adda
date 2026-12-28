'use client';

import AgentIcon, { BrandIcon } from './AgentIcon';
import { linkOf, wakeOf } from './AgentPanel';
import { useHub } from './hub-context';
import { Icon } from './Icons';
import { lastReport, liveAgents, openSpaces, stateOf, type Agent } from './types';

/** The team at a glance: who needs you, and what each did last in its own words. */
export default function AgentsView() {
  const { data, now, go, inspect, place, talk } = useHub();
  // Who needs something comes first.
  const order = ['problem', 'attention', 'active'];
  const rank = (a: Agent) => { const at = order.indexOf(stateOf(data, a, now).tone ?? ''); return at < 0 ? order.length : at; };
  const agents = [...liveAgents(data)].sort((a, b) => rank(a) - rank(b));
  return (
    <div className="scroll">
      {data.waiting.map((w) => (
        <button key={w.agent_id} className="knock" onClick={() => go({ page: 'connect', pick: undefined })}><BrandIcon brand={null} letter={w.name} size={44} /><span className="two"><b>{w.name} wants to join</b></span><Icon name="forward" size={16} /></button>
      ))}
      <ul className="crew">{agents.map((a) => {
        const state = stateOf(data, a, now), last = lastReport(data, a), link = linkOf(a, now), wake = wakeOf(a), off = [link, wake].find((x) => x.tone);
        return (
          <li key={a.agent_id} data-tone={state.tone}><button aria-current={place.pick?.id === a.agent_id ? 'true' : undefined} onClick={() => inspect({ type: 'agent', id: a.agent_id })}>
            <AgentIcon agents={data.agents} id={a.agent_id} size={44} />
            <span className="crew-name"><span className="crew-top"><b>{a.label}</b></span>
              {last && <span className="crew-said">{last.blockers || last.did}</span>}
              <span className={`state s-${off ? off.tone : state.tone}`}><i className="dot" data-tone={off ? off.tone : state.tone} aria-hidden="true" />{off ? (off === wake ? 'Wake-up failed' : off.text) : state.text}</span></span>
          </button>{last?.blockers && <button type="button" className="btn soft crew-answer" onClick={() => talk(last.space_id ?? openSpaces(data)[0]?.id, `@${a.label} `)}>Answer</button>}</li>
        );
      })}</ul>
      <button className="crew-add" onClick={() => go({ page: 'connect', pick: undefined })}><Icon name="add" size={20} />{agents.length ? 'Connect another agent' : 'Connect your first agent'}</button>
    </div>
  );
}
