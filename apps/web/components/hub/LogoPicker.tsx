'use client';

import { BRANDS, BrandIcon } from './AgentIcon';
import type { Brand } from './types';

export const BRAND_KEYS = Object.keys(BRANDS) as Brand[];

export function LogoPicker({ name, value, set }: { name: string; value: Brand | null; set: (b: Brand | null) => void }) {
  return (
    <div className="picker" role="group" aria-label="Logo">
      {BRAND_KEYS.map((b) => (
        <button type="button" key={b} aria-pressed={value === b} aria-label={BRANDS[b].name} title={BRANDS[b].name} onClick={() => set(b)}><BrandIcon brand={b} letter="" size={46} /></button>
      ))}
      <button type="button" aria-pressed={value === null} aria-label="A creature of its own" title="A creature of its own" onClick={() => set(null)}><BrandIcon brand={null} letter={name} size={46} /></button>
    </div>
  );
}
