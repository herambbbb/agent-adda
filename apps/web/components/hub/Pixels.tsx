import { creature, MARK_RUNS } from '@/lib/hub/pixels';
import { seedOf } from '@/lib/hub/deck';
import { toneOf } from './tones';

/** Stands in for a logo: a small creature that belongs to this name alone. */
export function Creature({ name }: { name: string }) {
  const t = toneOf(seedOf(name));
  return (
    <svg viewBox="-2 -2 12 12" shapeRendering="crispEdges" className="creature" style={{ background: `linear-gradient(${t.sky}, ${t.ground})` }} aria-hidden="true">
      {creature(name).map((p) => <rect key={`${p.x}${p.y}`} x={p.x} y={p.y} width="1.02" height="1.02" fill={p.eye ? t.ground : p.y < 4 ? t.light : t.mid} className={p.eye ? 'eye' : undefined} />)}
    </svg>
  );
}

/** The hub's own mark. */
export function HubMark({ size = 64 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} shapeRendering="crispEdges" className="hub-mark" aria-hidden="true">
      {MARK_RUNS.map((r) => <rect key={`${r.x}-${r.y}`} x={r.x} y={r.y} width={r.w} height="1.02" fill={r.sun ? '#ffc07a' : '#a59bff'} />)}
    </svg>
  );
}
