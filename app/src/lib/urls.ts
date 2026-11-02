export type Platform =
  | 'tiktok'
  | 'instagram'
  | 'youtube'
  | 'twitter'
  | 'facebook'
  | 'reddit'
  | 'other';

const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING_JUNK = /[)\]}.,;:!?'"“”‘’»…]+$/;
// "tiktok.com/@a/video/1" or "www.instagram.com/reel/abc": a host with a dot, optionally followed by a path.
const BARE_LINK = /^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]\S*)?$/i;

/** Every http(s) link in `text`, in order, with sentence punctuation stripped off the end. */
export function extractUrls(text: string): string[] {
  const found = text.match(URL_PATTERN) ?? [];
  return found.map((u) => u.replace(TRAILING_JUNK, '')).filter((u) => hostOf(u) !== null);
}

/**
 * The link to download from whatever the user pasted or shared.
 * TikTok shares arrive as "Check out this video! https://vm.tiktok.com/ZM…/", Instagram as a bare URL.
 * A bare "tiktok.com/…" (no scheme) is accepted too.
 */
export function findLink(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const first = extractUrls(text)[0];
  if (first) return first;
  if (!/\s/.test(text) && BARE_LINK.test(text)) {
    return `https://${text.replace(TRAILING_JUNK, '')}`;
  }
  return null;
}

/** Lower-cased hostname of an http(s) URL, or null if it isn't one. No `URL` dependency on purpose. */
export function hostOf(url: string): string | null {
  const match = /^https?:\/\/(?:[^/?#@]*@)?(\[[^\]]+\]|[^/?#:]+)/i.exec(url.trim());
  const host = match?.[1]?.toLowerCase();
  return host ? host : null;
}

const PLATFORM_HOSTS: readonly (readonly [Platform, readonly string[]])[] = [
  ['tiktok', ['tiktok.com', 'tiktokv.com']],
  ['instagram', ['instagram.com', 'instagr.am']],
  ['youtube', ['youtube.com', 'youtu.be', 'youtube-nocookie.com']],
  ['twitter', ['twitter.com', 'x.com', 't.co']],
  ['facebook', ['facebook.com', 'fb.watch', 'fb.com']],
  ['reddit', ['reddit.com', 'redd.it']],
];

export function platformOf(url: string): Platform {
  const host = hostOf(url);
  if (!host) return 'other';
  for (const [platform, domains] of PLATFORM_HOSTS) {
    if (domains.some((d) => host === d || host.endsWith(`.${d}`))) return platform;
  }
  return 'other';
}

export const PLATFORM_LABEL: Record<Platform, string> = {
  tiktok: 'TikTok',
  instagram: 'Instagram',
  youtube: 'YouTube',
  twitter: 'X',
  facebook: 'Facebook',
  reddit: 'Reddit',
  other: 'Link',
};

/** Short, readable form for lists: "tiktok.com/@user/video/123". */
export function displayUrl(url: string, max = 44): string {
  const stripped = url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  return stripped.length > max ? `${stripped.slice(0, max - 1)}…` : stripped;
}

// ---------------------------------------------------------------------------------------------
// Server address helpers

/**
 * Clean up what the user typed for the server address. "192.168.1.20:8000" becomes
 * "http://192.168.1.20:8000". Returns null if there's nothing usable.
 */
const HOST = String.raw`(?:\[[0-9a-f:.]+\]|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)`;
const HOST_AND_PORT = new RegExp(`^(${HOST})(?::\\d{1,5})?(?:/|$)`, 'i');
const SERVER_URL = new RegExp(`^(https?)://(${HOST})(?::\\d{1,5})?(?:/\\S*)?$`, 'i');

export function normalizeServerUrl(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;

  let candidate = text;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    if (!/^https?:\/\//i.test(text)) return null; // ftp://, file://, ...
  } else {
    // No scheme typed: it must start with host[:port]. "javascript:alert(1)" fails here.
    const match = HOST_AND_PORT.exec(text);
    if (!match) return null;
    candidate = `${isLocalHost(match[1] ?? '') ? 'http' : 'https'}://${text}`;
  }

  if (!SERVER_URL.test(candidate)) return null;
  return candidate.replace(/\/+$/, '');
}

/** Hosts where plain http is acceptable: your own machine or network. */
export function isLocalHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.internal')) return true;
  if (h === '::1' || /^f[cd][0-9a-f]{2}:/.test(h) || h.startsWith('fe80:')) return true;
  if (!h.includes('.') && !h.includes(':')) return true; // single-label names, e.g. a docker service
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 10 ||
    a === 127 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127) // Tailscale / CGNAT
  );
}

/** True when traffic (including your API key) would cross the internet unencrypted. */
export function isInsecureRemote(serverUrl: string): boolean {
  if (!/^http:\/\//i.test(serverUrl)) return false;
  const host = hostOf(serverUrl);
  return host !== null && !isLocalHost(host);
}
