/**
 * A share from another app opens No Ads at `noads://expo-sharing`, which is no screen of ours:
 * send it to the Download tab, where ShareIntake puts the shared link.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (path.includes('expo-sharing')) return '/';
  } catch {
    // Fall through: open the app where it was asked.
  }
  return path;
}
