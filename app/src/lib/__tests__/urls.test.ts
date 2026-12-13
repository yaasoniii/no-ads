import {
  displayUrl,
  extractUrls,
  findLink,
  hostOf,
  platformOf,
} from '../urls';

describe('findLink', () => {
  it('pulls the link out of a TikTok share message', () => {
    expect(findLink('Check out this video! https://vm.tiktok.com/ZMabc123/ #fyp')).toBe(
      'https://vm.tiktok.com/ZMabc123/',
    );
  });

  it('handles a bare Instagram URL with tracking params', () => {
    const url = 'https://www.instagram.com/reel/C1a2B3c4D5e/?igsh=MWxkcjVzbTRtNzg4ZQ==';
    expect(findLink(url)).toBe(url);
  });

  it('strips sentence punctuation from the end', () => {
    expect(findLink('see https://www.tiktok.com/@a/video/1.')).toBe('https://www.tiktok.com/@a/video/1');
    expect(findLink('(https://youtu.be/abc123)')).toBe('https://youtu.be/abc123');
    expect(findLink('"https://x.com/a/status/1",')).toBe('https://x.com/a/status/1');
  });

  it('takes the first link when there are several', () => {
    expect(findLink('https://a.example/1 and https://b.example/2')).toBe('https://a.example/1');
  });

  it('accepts links pasted without a scheme', () => {
    expect(findLink('tiktok.com/@user/video/123')).toBe('https://tiktok.com/@user/video/123');
    expect(findLink('www.instagram.com/reel/abc/')).toBe('https://www.instagram.com/reel/abc/');
    expect(findLink('  instagram.com/p/xyz  ')).toBe('https://instagram.com/p/xyz');
  });

  it.each(['', '   ', 'hello world', 'just words.', 'no link here at all', 'ftp://x.example/v', 'javascript:alert(1)'])(
    'returns null for %p',
    (input) => {
      expect(findLink(input)).toBeNull();
    },
  );

  it('does not treat a sentence with a dot as a bare link', () => {
    expect(findLink('this is great. really great')).toBeNull();
  });
});

describe('extractUrls', () => {
  it('finds all links in order', () => {
    expect(extractUrls('a https://one.example/x b https://two.example/y.')).toEqual([
      'https://one.example/x',
      'https://two.example/y',
    ]);
  });
  it('returns [] when there are none', () => {
    expect(extractUrls('nothing')).toEqual([]);
  });
});

describe('hostOf / platformOf', () => {
  it('extracts hosts regardless of case, port, path or credentials', () => {
    expect(hostOf('https://WWW.TikTok.com/@a/video/1')).toBe('www.tiktok.com');
    expect(hostOf('http://192.168.1.5:8000/x')).toBe('192.168.1.5');
    expect(hostOf('https://user:pw@host.example/p')).toBe('host.example');
    expect(hostOf('http://[::1]:8000/')).toBe('[::1]');
    expect(hostOf('not a url')).toBeNull();
    expect(hostOf('ftp://x.example')).toBeNull();
  });

  it.each([
    ['https://www.tiktok.com/@a/video/1', 'tiktok'],
    ['https://vm.tiktok.com/ZM1/', 'tiktok'],
    ['https://vt.tiktok.com/ZS1/', 'tiktok'],
    ['https://www.instagram.com/reel/abc/', 'instagram'],
    ['https://instagr.am/p/abc', 'instagram'],
    ['https://youtu.be/abc', 'youtube'],
    ['https://m.youtube.com/watch?v=1', 'youtube'],
    ['https://x.com/a/status/1', 'twitter'],
    ['https://twitter.com/a/status/1', 'twitter'],
    ['https://fb.watch/abc', 'facebook'],
    ['https://v.redd.it/abc', 'reddit'],
    ['https://www.pinterest.com/pin/123/', 'pinterest'],
    ['https://pin.it/abc', 'pinterest'],
    ['https://za.pinterest.com/pin/123/', 'pinterest'],
    ['https://www.pinterest.co.uk/pin/123/', 'pinterest'],
    ['https://pinterest.de/pin/123/', 'pinterest'],
    ['https://www.pinterest.com.au/pin/123/', 'pinterest'],
    ['https://www.snapchat.com/spotlight/abc', 'snapchat'],
    ['https://www.threads.net/@a/post/abc', 'threads'],
    ['https://vimeo.com/123', 'vimeo'],
    ['https://www.twitch.tv/videos/1', 'twitch'],
    ['https://on.soundcloud.com/abc', 'soundcloud'],
    ['https://lnkd.in/abc', 'linkedin'],
    ['https://example.com/v.mp4', 'other'],
  ])('%s -> %s', (url, platform) => {
    expect(platformOf(url)).toBe(platform);
  });

  it('does not fall for look-alike domains', () => {
    expect(platformOf('https://nottiktok.com/x')).toBe('other');
    expect(platformOf('https://tiktok.com.evil.example/x')).toBe('other');
    expect(platformOf('https://evil.example/?u=tiktok.com')).toBe('other');
    expect(platformOf('https://pinterest.evil.example/x')).toBe('other');
    expect(platformOf('https://notpinterest.com/x')).toBe('other');
  });
});

describe('displayUrl', () => {
  it('drops scheme, www and trailing slash, and truncates', () => {
    expect(displayUrl('https://www.tiktok.com/@a/video/1/')).toBe('tiktok.com/@a/video/1');
    const long = displayUrl('https://www.instagram.com/' + 'a'.repeat(100));
    expect(long.length).toBe(44);
    expect(long.endsWith('…')).toBe(true);
  });
});
