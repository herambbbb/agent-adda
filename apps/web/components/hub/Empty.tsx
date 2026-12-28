import type { ReactNode } from 'react';
import { paint } from './Art';
import { Drawing } from './Drawing';

/** Nothing here yet: a place to look at, and the next thing to do. */
export default function Empty({ title, draw = 'sailboat lighthouse sea', tone = 1, children }: { title: string; draw?: string; tone?: number; children?: ReactNode }) {
  return <div className="empty scenic"><div className="scene" style={paint(tone)}><Drawing of={{ q: draw }} live /></div><strong>{title}</strong>{children}</div>;
}
