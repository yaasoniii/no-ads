import { DEFAULT_SETTINGS, SAVED_STATUS_LIMIT, parseSettings, parseStatusState } from './storage';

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

describe('parseStatusState', () => {
  it('starts empty when nothing (or junk) is stored', () => {
    expect(parseStatusState(null)).toEqual({ folders: [], saved: [] });
    expect(parseStatusState('nope')).toEqual({ folders: [], saved: [] });
    expect(parseStatusState({ folders: 'x', saved: 5 })).toEqual({ folders: [], saved: [] });
  });

  it('keeps only strings', () => {
    expect(parseStatusState({ folders: ['content://a', 3, null], saved: ['whatsapp/x.jpg', {}] })).toEqual({
      folders: ['content://a'],
      saved: ['whatsapp/x.jpg'],
    });
  });

  it('caps the saved list', () => {
    const saved = Array.from({ length: SAVED_STATUS_LIMIT + 50 }, (_, i) => `whatsapp/${i}.jpg`);
    expect(parseStatusState({ folders: [], saved }).saved).toHaveLength(SAVED_STATUS_LIMIT);
  });
});
