// Make the app work on Samsung DeX and other big screens.
//
// 1. Portrait on phones only. Locking the whole app to portrait (app.json) makes DeX open it as
//    a phone-shaped window, 1080x2214 px on a 1080 px tall monitor: the bottom half, tab bar
//    included, is off the screen. So app.json leaves orientation free, and the activity locks
//    itself to portrait only when the screen it's on is phone-sized.
//
// 2. Keep React Native's density in step with the screen the app's window is on.
//
// React Native reads one density for the whole app from the application context, which stays
// on the phone's own screen (450 dpi on a Galaxy S21 FE). Samsung DeX, or any external screen,
// puts the window on a display with a different density (160 dpi on a 1080p monitor): boxes are
// then sized with one density and text with the other, and the text comes out clipped and
// unreadable. So whenever the window is created or its configuration changes, copy the window's
// configuration onto the application's resources and re-read React Native's display metrics.
const { withMainActivity } = require('expo/config-plugins');

const MARKER = '// noads: big screens';

const HELPERS = `
  ${MARKER}
  /** Portrait on a phone-sized screen; free on DeX, tablets and other big screens. */
  private fun lockPortraitOnPhones() {
    val shortSideDp =
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
          val b = windowManager.maximumWindowMetrics.bounds
          minOf(b.width(), b.height()) / resources.displayMetrics.density
        } else {
          resources.configuration.smallestScreenWidthDp.toFloat()
        }
    requestedOrientation =
        if (shortSideDp < 600) android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        else android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
  }

  private fun syncDisplayMetrics() {
    @Suppress("DEPRECATION")
    applicationContext.resources.updateConfiguration(resources.configuration, resources.displayMetrics)
    com.facebook.react.uimanager.DisplayMetricsHolder.initDisplayMetrics(this)
  }

  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    syncDisplayMetrics()
    super.onConfigurationChanged(newConfig)
    // React Native re-reads the application's metrics in there: make sure they're still ours.
    syncDisplayMetrics()
  }

  override fun onResume() {
    syncDisplayMetrics()
    super.onResume()
  }
`;

module.exports = function withBigScreens(config) {
  return withMainActivity(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (src.includes(MARKER)) return cfg;
    if (cfg.modResults.language !== 'kt') throw new Error('withBigScreens: expected a Kotlin MainActivity');

    const onCreate = /(\n\s*)super\.onCreate\((null|savedInstanceState)\)/;
    if (!onCreate.test(src)) throw new Error('withBigScreens: super.onCreate not found in MainActivity');
    src = src.replace(onCreate, (m, indent) => `${indent}lockPortraitOnPhones()${indent}syncDisplayMetrics()${m}`);

    const end = src.lastIndexOf('}');
    src = `${src.slice(0, end)}${HELPERS}}${src.slice(end + 1)}`;
    cfg.modResults.contents = src;
    return cfg;
  });
};
