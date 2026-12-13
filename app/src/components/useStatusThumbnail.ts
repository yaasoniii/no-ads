import { useEffect, useState } from 'react';

import { statusThumbnail, type StatusItem } from '@/lib/statuses';

/** The photo itself, or a frame grabbed from the video once it's ready (null until then). */
export function useStatusThumbnail(item: StatusItem): string | null {
  // Tagged with the video it belongs to, so a recycled tile never shows the previous one's frame.
  const [frame, setFrame] = useState<{ of: string; uri: string | null } | null>(null);

  useEffect(() => {
    if (item.kind === 'image') return;
    let cancelled = false;
    statusThumbnail(item).then((uri) => {
      if (!cancelled) setFrame({ of: item.uri, uri });
    });
    return () => {
      cancelled = true;
    };
  }, [item]);

  if (item.kind === 'image') return item.uri;
  return frame?.of === item.uri ? frame.uri : null;
}
