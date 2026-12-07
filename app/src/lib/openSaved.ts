import { Alert } from 'react-native';

import { OpenError, openFile } from './engine';

/**
 * Open a downloaded video or song in the phone's player. When that can't work (an item saved
 * before file locations were recorded, or a file since deleted), say so and offer to download
 * it again.
 */
export async function openSaved(fileUri: string | null | undefined, downloadAgain?: () => void): Promise<void> {
  const again = downloadAgain ? [{ text: 'Download again', onPress: downloadAgain }] : [];
  if (!fileUri) {
    Alert.alert(
      "Can't open this one",
      'It was saved before No Ads kept track of where files go. Find it in your gallery or Downloads, or download it again.',
      [{ text: 'OK', style: 'cancel' }, ...again],
    );
    return;
  }
  try {
    await openFile(fileUri);
  } catch (error) {
    const missing = error instanceof OpenError && error.kind === 'missing';
    const message = error instanceof Error ? error.message : "Couldn't open the file.";
    Alert.alert(missing ? 'File not found' : "Couldn't open it", message, [
      { text: 'OK', style: 'cancel' },
      ...(missing ? again : []),
    ]);
  }
}
