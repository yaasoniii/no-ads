import * as Haptics from 'expo-haptics';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';

import { deviceOps } from '@/lib/device';
import { DownloadCancelled, describeError, runDownload } from '@/lib/download';
import { Mode, engineAvailable, nativeEngine } from '@/lib/engine';
import { displayUrl, platformOf } from '@/lib/urls';

import { downloadsReducer, ActiveDownload } from './downloadsReducer';
import { useHistory } from './history';
import { useSettings } from './settings';

export type StartResult = { ok: true } | { ok: false; reason: string };

interface DownloadsContextValue {
  active: ActiveDownload[];
  /** What's typed in the link box. Lives here so a shared link can fill it from anywhere. */
  draftUrl: string;
  setDraftUrl: (url: string) => void;
  /** Video or audio, chosen next to the link box. Here so "Download again" can set it. */
  draftMode: Mode;
  setDraftMode: (mode: Mode) => void;
  start: (link: string, mode: Mode) => StartResult;
  cancel: (id: string) => void;
  dismiss: (id: string) => void;
  retry: (id: string) => StartResult;
}

const DownloadsContext = createContext<DownloadsContextValue | null>(null);

const AUTO_DISMISS_DONE_MS = 12_000;

function buzz(kind: 'success' | 'error') {
  Haptics.notificationAsync(
    kind === 'success' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error,
  ).catch(() => undefined); // no haptics on web / some devices
}

export function DownloadsProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useSettings();
  const { add: addToHistory } = useHistory();
  const [active, dispatch] = useReducer(downloadsReducer, []);
  const [draftUrl, setDraftUrl] = useState('');
  const [draftMode, setDraftMode] = useState<Mode>('video');
  const { quality, cookiesPath } = settings;

  const controllers = useRef(new Map<string, AbortController>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const counter = useRef(0);

  useEffect(() => {
    const running = controllers.current;
    const pending = timers.current;
    return () => {
      running.forEach((c) => c.abort());
      pending.forEach(clearTimeout);
    };
  }, []);

  const begin = useCallback((id: string, link: string, mode: Mode): StartResult => {
    if (!engineAvailable) {
      return { ok: false, reason: 'Downloading on the phone needs the Android app.' };
    }
    const platform = platformOf(link);
    const controller = new AbortController();
    controllers.current.set(id, controller);
    dispatch({ type: 'add', download: { id, url: link, mode, platform, phase: 'starting', fraction: 0 } });

    runDownload({
      id,
      url: link,
      options: { mode, quality, cookiesPath: cookiesPath || null },
      engine: nativeEngine,
      device: deviceOps,
      signal: controller.signal,
      onProgress: (progress) => dispatch({ type: 'progress', id, progress }),
    })
      .then(({ result, destination, fileUri }) => {
        dispatch({ type: 'finished', id, destination, fileUri });
        addToHistory({
          id,
          url: link,
          title: result.title ?? displayUrl(link),
          thumbnail: result.thumbnail ?? null,
          platform,
          mode,
          savedAt: Date.now(),
          fileUri,
        });
        buzz('success');
        const timer = setTimeout(() => {
          timers.current.delete(timer);
          dispatch({ type: 'remove', id });
        }, AUTO_DISMISS_DONE_MS);
        timers.current.add(timer);
      })
      .catch((error: unknown) => {
        if (error instanceof DownloadCancelled) {
          dispatch({ type: 'remove', id });
          return;
        }
        dispatch({ type: 'failed', id, error: describeError(error) });
        buzz('error');
      })
      .finally(() => {
        controllers.current.delete(id);
      });
    return { ok: true };
    // Depends on the settings, so a link shared right after they load sees the loaded values.
  }, [quality, cookiesPath, addToHistory]);

  const start = useCallback(
    (link: string, mode: Mode) => begin(`${Date.now().toString(36)}-${++counter.current}`, link, mode),
    [begin],
  );

  const cancel = useCallback((id: string) => controllers.current.get(id)?.abort(), []);
  const dismiss = useCallback((id: string) => dispatch({ type: 'remove', id }), []);
  const retry = useCallback(
    (id: string): StartResult => {
      const item = active.find((d) => d.id === id);
      if (!item) return { ok: false, reason: 'That download is gone.' };
      return begin(id, item.url, item.mode);
    },
    [active, begin],
  );

  const value = useMemo(
    () => ({ active, draftUrl, setDraftUrl, draftMode, setDraftMode, start, cancel, dismiss, retry }),
    [active, draftUrl, draftMode, start, cancel, dismiss, retry],
  );
  return <DownloadsContext.Provider value={value}>{children}</DownloadsContext.Provider>;
}

export function useDownloads(): DownloadsContextValue {
  const ctx = useContext(DownloadsContext);
  if (!ctx) throw new Error('useDownloads must be used inside <DownloadsProvider>');
  return ctx;
}
