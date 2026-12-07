// Ship native code only for real phones (ARM). yt-dlp's bundled Python and ffmpeg are big,
// and every extra ABI adds tens of MB to the APK.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// noads: abiFilters';

module.exports = function withAbiFilters(config, { abis = ['arm64-v8a', 'armeabi-v7a'] } = {}) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.contents.includes(MARKER)) return cfg;
    const list = abis.map((a) => `"${a}"`).join(', ');
    cfg.modResults.contents = cfg.modResults.contents.replace(
      /defaultConfig\s*\{/,
      (m) => `${m}\n        ${MARKER}\n        ndk { abiFilters ${list} }`,
    );
    return cfg;
  });
};
