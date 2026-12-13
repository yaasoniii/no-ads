import { File } from 'expo-file-system';

import { NoAdsEngine, type NativeStatus } from '../../modules/noads-engine/src';
import { saveToGallery } from './device';

/**
 * WhatsApp keeps the statuses you've viewed (photos and videos, for 24 hours) in a hidden
 * folder in shared storage. Since Android 11 an app can only read it once the user grants that
 * folder through the system folder picker; the grant then lasts until the app is uninstalled.
 */
export type StatusApp = 'whatsapp' | 'business';

export const STATUS_APPS: Record<StatusApp, { label: string; path: string }> = {
  whatsapp: { label: 'WhatsApp', path: 'Android/media/com.whatsapp/WhatsApp/Media/.Statuses' },
  business: {
    label: 'WhatsApp Business',
    path: 'Android/media/com.whatsapp.w4b/WhatsApp Business/Media/.Statuses',
  },
};

const STORAGE_AUTHORITY = 'com.android.externalstorage.documents';
const PRIMARY = 'primary:';

export type StatusKind = NativeStatus['kind'];

export interface StatusItem extends NativeStatus {
  app: StatusApp;
}

export const statusesAvailable = NoAdsEngine != null;

/** Where the folder picker should open for `app`: right on its statuses folder. */
export function pickerStartUri(app: StatusApp): string {
  return `content://${STORAGE_AUTHORITY}/document/${encodeURIComponent(PRIMARY + STATUS_APPS[app].path)}`;
}

/** The document id of the folder a tree URI grants, e.g. "primary:Android/media/…". */
export function treeDocumentId(treeUri: string): string | null {
  if (!treeUri.startsWith(`content://${STORAGE_AUTHORITY}/tree/`)) return null;
  const encoded = treeUri.slice(`content://${STORAGE_AUTHORITY}/tree/`.length).split('/')[0];
  try {
    return encoded ? decodeURIComponent(encoded) : null;
  } catch {
    return null;
  }
}

/**
 * The document id of `app`'s statuses folder, if the granted folder is that folder or one above
 * it (people sometimes grant WhatsApp's Media folder instead). Null if the grant doesn't cover it.
 */
export function statusesDocumentId(treeUri: string, app: StatusApp): string | null {
  const granted = treeDocumentId(treeUri);
  if (!granted?.startsWith(PRIMARY)) return null;
  const grantedPath = granted.slice(PRIMARY.length).replace(/\/+$/, '');
  const target = STATUS_APPS[app].path;
  const covers = grantedPath === target || (grantedPath !== '' && target.startsWith(`${grantedPath}/`));
  return covers ? PRIMARY + target : null;
}

/** Which apps' statuses a granted folder gives access to. */
export function appsCoveredBy(treeUri: string): StatusApp[] {
  return (Object.keys(STATUS_APPS) as StatusApp[]).filter((app) => statusesDocumentId(treeUri, app) !== null);
}

export type StatusErrorKind = 'no-access' | 'missing' | 'failed';

export class StatusError extends Error {
  constructor(
    message: string,
    readonly kind: StatusErrorKind,
  ) {
    super(message);
    this.name = 'StatusError';
  }
}

function toStatusError(error: unknown, fallback: string): StatusError {
  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error && error.message ? error.message : fallback;
  if (code === 'ERR_NO_ACCESS') return new StatusError(message, 'no-access');
  if (code === 'ERR_NOT_FOUND') return new StatusError(message, 'missing');
  return new StatusError(fallback, 'failed');
}

/** Every status the granted folders can see, newest first. Throws `StatusError` ('no-access'). */
export async function listStatuses(treeUri: string): Promise<StatusItem[]> {
  if (!NoAdsEngine) return [];
  const found: StatusItem[] = [];
  for (const app of appsCoveredBy(treeUri)) {
    const documentId = statusesDocumentId(treeUri, app);
    if (!documentId) continue;
    try {
      const items = await NoAdsEngine.listStatuses(treeUri, documentId);
      found.push(...items.map((item) => ({ ...item, app })));
    } catch (error) {
      throw toStatusError(error, "Couldn't read WhatsApp's statuses.");
    }
  }
  return found.sort((a, b) => b.modified - a.modified);
}

/** A thumbnail URI for a status tile: the photo itself, or a frame grabbed from the video. */
export async function statusThumbnail(item: StatusItem): Promise<string | null> {
  if (item.kind === 'image') return item.uri;
  if (!NoAdsEngine) return null;
  try {
    const path = await NoAdsEngine.statusThumbnail(item.uri, `${item.name}-${item.modified}`);
    return `file://${path}`;
  } catch {
    return null;
  }
}

/** A status's identity for "already saved": WhatsApp's file names are unique per status. */
export const statusKey = (item: Pick<StatusItem, 'app' | 'name'>) => `${item.app}/${item.name}`;

/**
 * Save a status to the gallery's No Ads album. Resolves to the saved file's content:// URI, if
 * known. Throws `StatusError` (gone, or access lost) or `SaveError` (the gallery said no).
 */
export async function saveStatus(item: StatusItem): Promise<string | null> {
  if (!NoAdsEngine) throw new StatusError('Saving statuses needs the Android app.', 'failed');
  let path: string;
  try {
    path = await NoAdsEngine.copyStatus(item.uri, item.name);
  } catch (error) {
    throw toStatusError(error, "Couldn't read this status.");
  }
  const copy = new File(`file://${path}`);
  try {
    return await saveToGallery(copy.uri);
  } finally {
    try {
      copy.delete();
    } catch {
      // The OS clears the cache eventually.
    }
  }
}

/**
 * Open the share sheet with one or more statuses. Ones that have vanished are skipped; resolves
 * to how many were. Throws `StatusError` only when none could be shared.
 */
export async function shareStatuses(items: StatusItem[]): Promise<{ skipped: number }> {
  if (!NoAdsEngine) throw new StatusError('Sharing statuses needs the Android app.', 'failed');
  if (items.length === 0) return { skipped: 0 };
  try {
    const { skipped } = await NoAdsEngine.shareStatuses(
      items.map((i) => i.uri),
      items.map((i) => i.name),
      items.map((i) => i.mime),
    );
    return { skipped };
  } catch (error) {
    throw toStatusError(error, "Couldn't share these statuses.");
  }
}
