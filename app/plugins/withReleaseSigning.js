// Sign release builds with your own key instead of the shared Android debug key.
//
// The key's location and passwords are read at build time from Gradle properties, normally
// set in your user-level ~/.gradle/gradle.properties (never in this repo):
//
//   NOADS_RELEASE_STORE_FILE=C:/Users/you/keys/noads-release.jks
//   NOADS_RELEASE_KEY_ALIAS=noads
//   NOADS_RELEASE_STORE_PASSWORD=...
//   NOADS_RELEASE_KEY_PASSWORD=...
//
// If they're missing, the release build falls back to the debug key and prints a warning,
// so the project still builds on a machine without the key.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// noads: release signing';

const RELEASE_CONFIG = `
        ${MARKER}
        release {
            if (findProperty('NOADS_RELEASE_STORE_FILE')) {
                storeFile file(findProperty('NOADS_RELEASE_STORE_FILE'))
                storePassword findProperty('NOADS_RELEASE_STORE_PASSWORD')
                keyAlias findProperty('NOADS_RELEASE_KEY_ALIAS')
                keyPassword findProperty('NOADS_RELEASE_KEY_PASSWORD')
            }
        }`;

const RELEASE_PICK = `signingConfig findProperty('NOADS_RELEASE_STORE_FILE') ? signingConfigs.release : signingConfigs.debug
            if (!findProperty('NOADS_RELEASE_STORE_FILE')) {
                logger.warn('No Ads: NOADS_RELEASE_STORE_FILE is not set, so this release build is signed with the DEBUG key.')
            }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (src.includes(MARKER)) return cfg;

    // Add a "release" entry next to the debug one in signingConfigs { ... }.
    const withConfig = src.replace(/signingConfigs\s*\{/, (m) => `${m}${RELEASE_CONFIG}`);
    // In buildTypes.release, use it instead of the debug key.
    const withPick = withConfig.replace(
      /(release\s*\{[^{}]*?)signingConfig signingConfigs\.debug/,
      (_, head) => `${head}${RELEASE_PICK}`,
    );
    if (withConfig === src || withPick === withConfig) {
      throw new Error('withReleaseSigning: app/build.gradle no longer looks as expected; update the plugin.');
    }
    cfg.modResults.contents = withPick;
    return cfg;
  });
};
