import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { HISTORY_LIMIT, HistoryItem, loadHistory, saveHistory } from './storage';

interface HistoryContextValue {
  items: HistoryItem[];
  add: (item: HistoryItem) => void;
  remove: (id: string) => void;
  clear: () => void;
}

const HistoryContext = createContext<HistoryContextValue | null>(null);

export function HistoryProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const latest = useRef(items);
  const hydrated = useRef(false);

  // Changes made before the saved list has loaded are merged in, not overwritten.
  const commit = useCallback((next: HistoryItem[]) => {
    latest.current = next;
    setItems(next);
    if (hydrated.current) void saveHistory(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadHistory().then((stored) => {
      if (cancelled) return;
      hydrated.current = true;
      const early = latest.current;
      const merged = [...early, ...stored.filter((s) => !early.some((e) => e.id === s.id))].slice(0, HISTORY_LIMIT);
      commit(merged);
    });
    return () => {
      cancelled = true;
    };
  }, [commit]);

  const add = useCallback(
    (item: HistoryItem) => commit([item, ...latest.current.filter((i) => i.id !== item.id)].slice(0, HISTORY_LIMIT)),
    [commit],
  );
  const remove = useCallback((id: string) => commit(latest.current.filter((i) => i.id !== id)), [commit]);
  const clear = useCallback(() => commit([]), [commit]);

  const value = useMemo(() => ({ items, add, remove, clear }), [items, add, remove, clear]);
  return <HistoryContext.Provider value={value}>{children}</HistoryContext.Provider>;
}

export function useHistory(): HistoryContextValue {
  const ctx = useContext(HistoryContext);
  if (!ctx) throw new Error('useHistory must be used inside <HistoryProvider>');
  return ctx;
}
