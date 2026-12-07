import { engineAvailable, friendlyError } from '../engine';

describe('friendlyError', () => {
  it.each([
    ['ERROR: Unsupported URL: https://example.com', "That link isn't supported, or it doesn't point to a video."],
    ['ERROR: [Instagram] abc: Requested content is not available, rate-limit reached or login required', 'needs a logged-in session'],
    ['ERROR: [TikTok] 123: HTTP Error 429: Too Many Requests', 'rate-limiting'],
    ['ERROR: [TikTok] 123: HTTP Error 404: Not Found', '(404)'],
    ['ERROR: [TikTok] 123: Unable to extract webpage video data', 'Update the downloader'],
    ['ERROR: [generic] Unable to download webpage: <urlopen error [Errno 7] No address associated with hostname>', 'internet connection'],
  ])('%s', (raw, expected) => {
    expect(friendlyError(raw)).toContain(expected);
  });

  it('strips prefixes and colour codes from anything else', () => {
    expect(friendlyError('\x1b[0;31mERROR:\x1b[0m [youtube] abc: Something odd')).toBe('Something odd');
    expect(friendlyError('')).toBe('The download failed.');
  });
});

it('has no engine outside the Android app', () => {
  expect(engineAvailable).toBe(false);
});
