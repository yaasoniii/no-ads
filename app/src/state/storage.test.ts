import { DEFAULT_SETTINGS, parseSettings } from './storage';

jest.mock('@react-native-async-storage/async-storage', () => ({}));

describe('parseSettings', () => {
  it('fills in defaults for anything missing', () => {
    expect(parseSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps valid values and drops bad ones', () => {
    expect(
      parseSettings({ quality: '720', updateChannel: 'nightly', autoUpdate: false, cookiesPath: '/x/cookies.txt' }),
    ).toMatchObject({ quality: '720', updateChannel: 'nightly', autoUpdate: false, cookiesPath: '/x/cookies.txt' });
    expect(parseSettings({ quality: '4k', updateChannel: 'beta', lastUpdateCheck: 'soon' })).toMatchObject({
      quality: 'best',
      updateChannel: 'stable',
      lastUpdateCheck: 0,
    });
  });
});
