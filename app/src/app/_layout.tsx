import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ShareIntake } from '@/components/ShareIntake';
import { DownloadsProvider } from '@/state/downloads';
import { EngineProvider } from '@/state/engine';
import { HistoryProvider } from '@/state/history';
import { SettingsProvider } from '@/state/settings';
import { StatusesProvider } from '@/state/statuses';
import { colors } from '@/theme';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <EngineProvider>
          <HistoryProvider>
            <DownloadsProvider>
              <StatusesProvider>
                <StatusBar style="light" />
                {/* The system share sheet only exists on phones. */}
                {Platform.OS !== 'web' ? <ShareIntake /> : null}
                <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
                  <Stack.Screen
                    name="status-preview"
                    // Rises gently out of the grid, the platform's own transition (native, not JS).
                    options={{ animation: 'fade_from_bottom', contentStyle: { backgroundColor: '#000' } }}
                  />
                </Stack>
              </StatusesProvider>
            </DownloadsProvider>
          </HistoryProvider>
        </EngineProvider>
      </SettingsProvider>
    </SafeAreaProvider>
  );
}
