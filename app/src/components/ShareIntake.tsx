import { useRouter } from 'expo-router';
import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';

import { findLink } from '@/lib/urls';
import { useDownloads } from '@/state/downloads';
import { useSettings } from '@/state/settings';

/**
 * Receives links shared from other apps ("Share → No Ads" in TikTok/Instagram) and either
 * starts the download right away or drops the link into the box on the Download tab.
 * Renders nothing. Mount it on native only: there is no share sheet on web.
 *
 * Reads the share straight from expo-sharing rather than through `useIncomingShare`: that hook
 * skips a share equal to the previous one, so sharing the same link twice did nothing.
 */
export function ShareIntake() {
  const router = useRouter();
  const { settings, loaded } = useSettings();
  const { start, setDraftUrl } = useDownloads();
  // A fresh object per share, so the same link shared twice still runs the effect below.
  const [incoming, setIncoming] = useState<{ link: string } | null>(null);
  // The share already acted on, so a re-render (new `start`, settings) doesn't download it again.
  const handled = useRef<{ link: string } | null>(null);

  useEffect(() => {
    const take = () => {
      const payloads = getSharedPayloads();
      if (payloads.length === 0) return;
      clearSharedPayloads();
      const link = payloads
        .filter((p) => p.shareType === 'text' || p.shareType === 'url')
        .map((p) => findLink(p.value))
        .find((l): l is string => l !== null);
      if (link) setIncoming({ link });
    };
    // Cold start: the share arrived with the launch. Warm start: Android delivers it as a new
    // intent, which shows up as a `noads://expo-sharing` link and the app becoming active.
    take();
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') take();
    });
    const links = Linking.addEventListener('url', take);
    return () => {
      appState.remove();
      links.remove();
    };
  }, []);

  useEffect(() => {
    if (!loaded || !incoming || handled.current === incoming) return;
    handled.current = incoming;
    const { link } = incoming;

    router.navigate('/');
    if (settings.autoDownloadShared) {
      const result = start(link, 'video');
      // Server not set up yet: keep the link so the user can finish setup and tap Download.
      if (!result.ok) setDraftUrl(link);
    } else {
      setDraftUrl(link);
    }
  }, [incoming, loaded, settings.autoDownloadShared, router, start, setDraftUrl]);

  return null;
}
