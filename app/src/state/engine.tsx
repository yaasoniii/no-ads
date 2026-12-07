import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { EngineError, engineAvailable, initializeEngine, updateEngine } from '@/lib/engine';

import { useSettings } from './settings';

export type EngineStatus = 'unavailable' | 'starting' | 'ready' | 'error';

interface EngineContextValue {
  status: EngineStatus;
  /** yt-dlp version, once known. */
  version: string | null;
  error: string | null;
  updating: boolean;
  /** Fetch the newest yt-dlp now. Resolves to a sentence for the UI. */
  updateNow: () => Promise<{ ok: boolean; text: string }>;
}

const EngineContext = createContext<EngineContextValue | null>(null);

const AUTO_UPDATE_EVERY_MS = 24 * 60 * 60 * 1000;
const AUTO_UPDATE_DELAY_MS = 5_000;

/** Starts the on-device downloader once, and keeps yt-dlp fresh when auto-update is on. */
export function EngineProvider({ children }: { children: React.ReactNode }) {
  const { settings, loaded, update } = useSettings();
  const [status, setStatus] = useState<EngineStatus>(engineAvailable ? 'starting' : 'unavailable');
  const [version, setVersion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const busy = useRef(false);
  const autoChecked = useRef(false);

  useEffect(() => {
    if (!engineAvailable) return;
    let cancelled = false;
    initializeEngine()
      .then((v) => {
        if (cancelled) return;
        setVersion(v);
        setStatus('ready');
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "The downloader couldn't start.");
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const runUpdate = useCallback(async (): Promise<{ ok: boolean; text: string }> => {
    if (busy.current) return { ok: false, text: 'Already updating…' };
    busy.current = true;
    setUpdating(true);
    try {
      const result = await updateEngine(settings.updateChannel);
      setVersion(result.version);
      update({ lastUpdateCheck: Date.now() });
      return {
        ok: true,
        text: result.status === 'updated' ? `Updated to ${result.version ?? 'the latest'}` : 'Already up to date',
      };
    } catch (e) {
      return { ok: false, text: e instanceof EngineError ? e.message : 'Update failed.' };
    } finally {
      busy.current = false;
      setUpdating(false);
    }
  }, [settings.updateChannel, update]);

  // Sites change often and yt-dlp follows; check about once a day in the background.
  useEffect(() => {
    if (status !== 'ready' || !loaded || autoChecked.current || !settings.autoUpdate) return;
    if (Date.now() - settings.lastUpdateCheck < AUTO_UPDATE_EVERY_MS) return;
    // A few seconds after launch, so it doesn't compete with a link shared into the app.
    const timer = setTimeout(() => {
      autoChecked.current = true;
      void runUpdate();
    }, AUTO_UPDATE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [status, loaded, settings.autoUpdate, settings.lastUpdateCheck, runUpdate]);

  const value = useMemo(
    () => ({ status, version, error, updating, updateNow: runUpdate }),
    [status, version, error, updating, runUpdate],
  );
  return <EngineContext.Provider value={value}>{children}</EngineContext.Provider>;
}

export function useEngine(): EngineContextValue {
  const ctx = useContext(EngineContext);
  if (!ctx) throw new Error('useEngine must be used inside <EngineProvider>');
  return ctx;
}
