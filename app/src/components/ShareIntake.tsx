import { useRouter } from 'expo-router';
import { useIncomingShare } from 'expo-sharing';
import { useEffect } from 'react';

import { findLink } from '@/lib/urls';
import { useDownloads } from '@/state/downloads';
import { useSettings } from '@/state/settings';

/**
 * Receives links shared from other apps ("Share → No Ads" in TikTok/Instagram) and either
 * starts the download right away or drops the link into the box on the Download tab.
 * Renders nothing. Mount it on native only: there is no share sheet on web.
 */
export function ShareIntake() {
  const router = useRouter();
  const { sharedPayloads, clearSharedPayloads } = useIncomingShare();
  const { settings, loaded } = useSettings();
  const { start, setDraftUrl } = useDownloads();

  useEffect(() => {
    if (!loaded || sharedPayloads.length === 0) return;
    const link = sharedPayloads
      .filter((p) => p.shareType === 'text' || p.shareType === 'url')
      .map((p) => findLink(p.value))
      .find((l): l is string => l !== null);
    clearSharedPayloads();
    if (!link) return;

    router.navigate('/');
    if (settings.autoDownloadShared) {
      const result = start(link, 'video');
      // Server not set up yet: keep the link so the user can finish setup and tap Download.
      if (!result.ok) setDraftUrl(link);
    } else {
      setDraftUrl(link);
    }
  }, [sharedPayloads, loaded, settings.autoDownloadShared, clearSharedPayloads, router, start, setDraftUrl]);

  return null;
}
