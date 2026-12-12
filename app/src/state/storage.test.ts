import { DEFAULT_SETTINGS, parseSettings } from './storage';

jest.mock('@react-native-async-storage/async-storage', () => ({}));

describe('parseSettings', () => {
  it('fills in defaults for anything missing', () => {
    expect(parseSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps valid values and drops bad ones', () => {
    expect(parseSettings({ quality: '720', autoDownloadShared: false, cookiesPath: '/x/cookies.txt' })).toEqual({
      quality: '720',
      autoDownloadShared: false,
      cookiesPath: '/x/cookies.txt',
    });
    expect(parseSettings({ quality: '4k', autoDownloadShared: 'yes' })).toEqual(DEFAULT_SETTINGS);
  });

  it('drops the old yt-dlp update settings, which are automatic now', () => {
    expect(parseSettings({ autoUpdate: false, updateChannel: 'stable', lastUpdateCheck: 5 })).toEqual(DEFAULT_SETTINGS);
  });
});
