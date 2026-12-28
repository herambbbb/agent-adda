import { BrandIcon } from './AgentIcon';
import { Icon } from './Icons';
import { HubMark } from './Pixels';
import type { Brand } from './types';

const PULSE = ' .:-=+*#%@%#*+=-:. ';
export type WireState = 'wait' | 'half' | 'ok' | 'off';

/** The line between an agent and the hub: pulses travel along it while the hub waits, and it fills in once they are connected. */
export default function Wire({ brand, name, letter = name, state }: { brand: Brand | null; name: string; letter?: string; state: WireState }) {
  const said = { wait: `Waiting for ${name}`, half: `${name} has reached the hub`, ok: `${name} is connected`, off: `${name} is not connected` }[state];
  return (
    <div className="wire" data-state={state} role="img" aria-label={said}>
      <BrandIcon brand={brand} letter={letter} size={64} />
      <span className="line" aria-hidden="true"><i>{PULSE.repeat(5)}</i><b>{'='.repeat(60)}</b><em><Icon name={state === 'off' ? 'close' : 'check'} size={16} /></em></span>
      <HubMark />
    </div>
  );
}
