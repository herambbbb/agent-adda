import { useCallback, useEffect, useMemo, useState } from 'react';

const LATER_KEY = 'hub-later';

/** What was put off on this device. Kept short: old ones no longer matter. */
export function useLater() {
  const [later, setLater] = useState<string[]>([]);
  useEffect(() => { try { setLater(JSON.parse(localStorage.getItem(LATER_KEY) ?? '[]')); } catch { /* Not readable, so nothing was put off. */ } }, []);
  const add = useCallback((id: string) => setLater((old) => {
    const next = [...old.filter((x) => x !== id), id].slice(-200);
    localStorage.setItem(LATER_KEY, JSON.stringify(next));
    return next;
  }), []);
  const remove = useCallback((id: string) => setLater((old) => {
    const next = old.filter((x) => x !== id);
    localStorage.setItem(LATER_KEY, JSON.stringify(next));
    return next;
  }), []);
  return useMemo(() => ({ list: later, hide: add, unhide: remove }), [later, add, remove]);
}
