import { Directory } from 'expo-file-system';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import {
  STATUS_APPS,
  StatusError,
  appsCoveredBy,
  listStatuses,
  pickerStartUri,
  saveStatus,
  statusKey,
  type StatusApp,
  type StatusItem,
} from '@/lib/statuses';

import { SAVED_STATUS_LIMIT, StatusState, loadStatusState, saveStatusState } from './storage';

export type ConnectResult = { ok: true } | { ok: false; reason: string } | { ok: false; cancelled: true };

interface StatusesContextValue {
  /** False until the saved folder grants have been read. */
  loaded: boolean;
  /** Has the user granted at least one statuses folder? */
  connected: boolean;
  /** Which apps the granted folders cover. */
  apps: StatusApp[];
  items: StatusItem[];
  refreshing: boolean;
  /** Set when the last refresh failed for a reason other than a lost grant. */
  error: string | null;
  refresh: () => Promise<void>;
  /** Open the system folder picker on `app`'s statuses folder and keep the grant. */
  connect: (app: StatusApp) => Promise<ConnectResult>;
  isSaved: (item: StatusItem) => boolean;
  /** Save to the gallery. Resolves to an error message, or null when it worked. */
  save: (item: StatusItem) => Promise<string | null>;
}

const StatusesContext = createContext<StatusesContextValue | null>(null);

export function StatusesProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<StatusState>({ folders: [], saved: [] });
  const [loaded, setLoaded] = useState(false);
  const [items, setItems] = useState<StatusItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Newest state for callbacks that run across awaits.
  const latest = useRef(state);

  const commit = useCallback((next: StatusState) => {
    latest.current = next;
    setState(next);
    void saveStatusState(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadStatusState().then((stored) => {
      if (cancelled) return;
      latest.current = stored;
      setState(stored);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(async () => {
    const folders = latest.current.folders;
    if (folders.length === 0) {
      setItems([]);
      return;
    }
    setRefreshing(true);
    setError(null);
    const found = new Map<string, StatusItem>();
    const lost: string[] = [];
    let failure: string | null = null;
    for (const folder of folders) {
      try {
        for (const item of await listStatuses(folder)) found.set(statusKey(item), item);
      } catch (e) {
        if (e instanceof StatusError && e.kind === 'no-access') lost.push(folder);
        else failure = e instanceof Error ? e.message : "Couldn't read WhatsApp's statuses.";
      }
    }
    // A grant the user revoked (or lost to a reinstall) is dropped, so they're asked again.
    if (lost.length > 0) commit({ ...latest.current, folders: latest.current.folders.filter((f) => !lost.includes(f)) });
    setItems([...found.values()].sort((a, b) => b.modified - a.modified));
    setError(failure);
    setRefreshing(false);
  }, [commit]);

  const connect = useCallback(
    async (app: StatusApp): Promise<ConnectResult> => {
      let picked: string;
      try {
        picked = (await Directory.pickDirectoryAsync(pickerStartUri(app))).uri;
      } catch {
        return { ok: false, cancelled: true };
      }
      if (appsCoveredBy(picked).length === 0) {
        return {
          ok: false,
          reason: `That folder doesn't hold ${STATUS_APPS[app].label} statuses. Pick the ".Statuses" folder the picker opens on, then tap "Use this folder".`,
        };
      }
      const folders = [picked, ...latest.current.folders.filter((f) => f !== picked)];
      commit({ ...latest.current, folders });
      await refresh();
      return { ok: true };
    },
    [commit, refresh],
  );

  const savedSet = useMemo(() => new Set(state.saved), [state.saved]);
  const isSaved = useCallback((item: StatusItem) => savedSet.has(statusKey(item)), [savedSet]);

  const save = useCallback(
    async (item: StatusItem): Promise<string | null> => {
      try {
        await saveStatus(item);
      } catch (e) {
        return e instanceof Error ? e.message : "Couldn't save this status.";
      }
      const key = statusKey(item);
      commit({
        ...latest.current,
        saved: [key, ...latest.current.saved.filter((k) => k !== key)].slice(0, SAVED_STATUS_LIMIT),
      });
      return null;
    },
    [commit],
  );

  const apps = useMemo(
    () => (Object.keys(STATUS_APPS) as StatusApp[]).filter((app) => state.folders.some((f) => appsCoveredBy(f).includes(app))),
    [state.folders],
  );

  const value = useMemo(
    () => ({
      loaded,
      connected: state.folders.length > 0,
      apps,
      items,
      refreshing,
      error,
      refresh,
      connect,
      isSaved,
      save,
    }),
    [loaded, state.folders.length, apps, items, refreshing, error, refresh, connect, isSaved, save],
  );
  return <StatusesContext.Provider value={value}>{children}</StatusesContext.Provider>;
}

export function useStatuses(): StatusesContextValue {
  const ctx = useContext(StatusesContext);
  if (!ctx) throw new Error('useStatuses must be used inside <StatusesProvider>');
  return ctx;
}
