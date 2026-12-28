'use client';

import { useState } from 'react';
import { Creature } from './Pixels';
import type { Agent, Brand } from './types';

export const BRANDS: Record<Brand, { name: string; src: string }> = {
  claude: { name: 'Claude', src: '/agents/claude.svg' },
  grok: { name: 'Grok Bot', src: '/agents/grok.svg' },
  muse: { name: 'Muse', src: '/agents/muse.svg' },
  instinct: { name: 'Instinct', src: '/agents/instinct.png' },
  chatgpt: { name: 'ChatGPT', src: '/agents/chatgpt.svg' },
};

/** An agent's own logo, or a creature made from its name when it has none or it does not load. */
export function BrandIcon({ brand, letter, size = 32 }: { brand: Brand | null; letter: string; size?: number }) {
  const [broken, setBroken] = useState<Brand | null>(null);
  const box = { width: size, height: size };
  if (!brand || broken === brand) return <span className="icon" style={box} aria-hidden="true"><Creature name={letter || (brand ? BRANDS[brand].name : 'someone')} /></span>;
  return <span className={`icon logo logo-${brand}`} style={box} aria-hidden="true"><img src={BRANDS[brand].src} alt="" onError={() => setBroken(brand)} /></span>;
}

export default function AgentIcon({ agents, id, size }: { agents: Agent[]; id: string | null; size?: number }) {
  const agent = agents.find((a) => a.agent_id === id);
  return <BrandIcon brand={agent?.brand ?? null} letter={agent?.label ?? '?'} size={size} />;
}
