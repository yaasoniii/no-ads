export type Platform =
  | 'tiktok'
  | 'instagram'
  | 'youtube'
  | 'twitter'
  | 'facebook'
  | 'reddit'
  | 'pinterest'
  | 'snapchat'
  | 'threads'
  | 'tumblr'
  | 'vimeo'
  | 'twitch'
  | 'soundcloud'
  | 'linkedin'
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
  ['pinterest', ['pinterest.com', 'pin.it']],
  ['snapchat', ['snapchat.com']],
  ['threads', ['threads.net', 'threads.com']],
  ['tumblr', ['tumblr.com']],
  ['vimeo', ['vimeo.com']],
  ['twitch', ['twitch.tv']],
  ['soundcloud', ['soundcloud.com']],
  ['linkedin', ['linkedin.com', 'lnkd.in']],
];

// Pinterest also runs country sites: pinterest.co.uk, pinterest.de, pinterest.com.au, ...
const PINTEREST_COUNTRY = /(^|\.)pinterest\.(?:[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;

export function platformOf(url: string): Platform {
  const host = hostOf(url);
  if (!host) return 'other';
  if (PINTEREST_COUNTRY.test(host)) return 'pinterest';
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
  pinterest: 'Pinterest',
  snapchat: 'Snapchat',
  threads: 'Threads',
  tumblr: 'Tumblr',
  vimeo: 'Vimeo',
  twitch: 'Twitch',
  soundcloud: 'SoundCloud',
  linkedin: 'LinkedIn',
  other: 'Link',
};

/** Short, readable form for lists: "tiktok.com/@user/video/123". */
export function displayUrl(url: string, max = 44): string {
  const stripped = url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  return stripped.length > max ? `${stripped.slice(0, max - 1)}…` : stripped;
}
