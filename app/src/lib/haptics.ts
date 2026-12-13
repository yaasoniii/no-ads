import * as Haptics from 'expo-haptics';

/** A short success or error buzz when something the user started finishes. */
export function buzz(kind: 'success' | 'error') {
  Haptics.notificationAsync(
    kind === 'success' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error,
  ).catch(() => undefined); // no haptics on web / some devices
}
