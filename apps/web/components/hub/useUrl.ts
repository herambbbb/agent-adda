import { useState } from 'react';

/** A choice kept in the address, so the view survives a refresh and can be shared. The usual choice leaves the address clean. */
export function useUrl<T extends string>(key: string, usual: T, allowed?: readonly T[]): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const had = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(key) as T | null;
    return had !== null && (!allowed || allowed.includes(had)) ? had : usual;
  });
  return [value, (v) => {
    setValue(v);
    const url = new URL(window.location.href);
    if (v === usual) url.searchParams.delete(key); else url.searchParams.set(key, v);
    window.history.replaceState(window.history.state, '', url);
  }];
}
