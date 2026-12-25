import * as Haptics from 'expo-haptics';

// One vocabulary for the whole app. Each is fired on the same frame as the visual it goes with,
// once per thing the user did, and never as the only feedback (haptics may be off, and many
// Android phones barely buzz). All swallow errors: there are no haptics on web or some devices.

/** Something the user started finished: a download, a save. Or it failed. Or they asked for
 *  something that can't happen yet (an empty clipboard, no link to download). */
export function buzz(kind: 'success' | 'error' | 'warning') {
  const type =
    kind === 'success'
      ? Haptics.NotificationFeedbackType.Success
      : kind === 'error'
        ? Haptics.NotificationFeedbackType.Error
        : Haptics.NotificationFeedbackType.Warning;
  Haptics.notificationAsync(type).catch(() => undefined);
}

/** A choice ticked over: a segment, a page, a tile ticked on or off. */
export function tick() {
  Haptics.selectionAsync().catch(() => undefined);
}

/** Something caught: a link recognised, a download started (light); a mode entered by holding (medium). */
export function tap(weight: 'light' | 'medium' = 'light') {
  Haptics.impactAsync(
    weight === 'light' ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium,
  ).catch(() => undefined);
}
