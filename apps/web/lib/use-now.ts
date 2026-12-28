'use client';

import { useEffect, useState } from 'react';

/** The current time, moved on every half minute, so "2 minutes ago" stays true on a page left open. */
export function useNow(every = 30_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(tick);
  }, [every]);
  return now;
}
