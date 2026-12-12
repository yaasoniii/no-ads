import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { engineAvailable, initializeEngine, updateEngine, type UpdateChannel } from '@/lib/engine';

export type EngineStatus = 'unavailable' | 'starting' | 'ready' | 'error';

interface EngineContextValue {
  status: EngineStatus;
  /** yt-dlp version, once known. */
  version: string | null;
  error: string | null;
  /** True while yt-dlp is checking for (or installing) a newer version. */
  updating: boolean;
}

const EngineContext = createContext<EngineContextValue | null>(null);

/**
 * yt-dlp's nightly builds get site fixes days before a stable release, and yt-dlp recommends
 * them for regular use. TikTok and Instagram break things often, so always take nightly.
 */
const CHANNEL: UpdateChannel = 'nightly';

/** Re-check when the app comes back to the foreground after being open this long. */
const RECHECK_AFTER_MS = 6 * 60 * 60 * 1000;

/**
 * Starts the on-device downloader once, then keeps yt-dlp current on its own: an update check
 * on every launch, and again on returning to the app after a long time. There's nothing to
 * set: a failed check (offline, say) is silent and simply happens again next time.
 *
 * The native module makes downloads and updates take turns, so an update never replaces
 * yt-dlp under a running download.
 */
export function EngineProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<EngineStatus>(engineAvailable ? 'starting' : 'unavailable');
  const [version, setVersion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const busy = useRef(false);
  /** When the last check finished (ms), successful or not. 0 = not yet this launch. */
  const lastCheck = useRef(0);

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

  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setUpdating(true);
    try {
      const result = await updateEngine(CHANNEL);
      if (result.version) setVersion(result.version);
    } catch {
      // Offline or GitHub unreachable: keep the current yt-dlp and try again next time.
    } finally {
      lastCheck.current = Date.now();
      busy.current = false;
      setUpdating(false);
    }
  }, []);

  // Every launch, as soon as the downloader is up.
  useEffect(() => {
    if (status === 'ready' && lastCheck.current === 0) void check();
  }, [status, check]);

  // And when coming back to an app that has stayed open for a long time.
  useEffect(() => {
    if (status !== 'ready') return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && lastCheck.current > 0 && Date.now() - lastCheck.current >= RECHECK_AFTER_MS) {
        void check();
      }
    });
    return () => sub.remove();
  }, [status, check]);

  const value = useMemo(() => ({ status, version, error, updating }), [status, version, error, updating]);
  return <EngineContext.Provider value={value}>{children}</EngineContext.Provider>;
}

export function useEngine(): EngineContextValue {
  const ctx = useContext(EngineContext);
  if (!ctx) throw new Error('useEngine must be used inside <EngineProvider>');
  return ctx;
}
