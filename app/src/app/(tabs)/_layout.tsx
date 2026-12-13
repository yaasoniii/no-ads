import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import React from 'react';
import { Easing, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

function TabIcon({
  name,
  focusedName,
  focused,
  color,
  size,
}: {
  name: IconName;
  focusedName: IconName;
  focused: boolean;
  color: ColorValue;
  size: number;
}) {
  return (
    <Ionicons
      name={focused ? focusedName : name}
      size={size}
      color={typeof color === 'string' ? color : colors.muted}
    />
  );
}

const icon =
  (name: IconName, focusedName: IconName) =>
  // eslint-disable-next-line react/display-name -- a render callback for the tab bar, not a component
  ({ color, size, focused }: { color: ColorValue; size: number; focused: boolean }) => (
    <TabIcon name={name} focusedName={focusedName} focused={focused} color={color} size={size} />
  );

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // A quick crossfade between tabs: they're peers, so nothing slides (that would suggest
        // depth), but the swap isn't a hard cut either. Short, since it happens all the time.
        animation: 'fade',
        transitionSpec: { animation: 'timing', config: { duration: 180, easing: Easing.bezier(0.23, 1, 0.32, 1) } },
        sceneStyle: { backgroundColor: colors.bg },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          // A tab item needs ~53px (icon + label + padding). Anything less squeezes the label to
          // a sliver and clips it. The home-indicator inset goes on top of that.
          height: 64 + insets.bottom,
          paddingTop: 4,
          paddingBottom: insets.bottom > 0 ? insets.bottom : 4,
        },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Download', tabBarIcon: icon('download-outline', 'download') }} />
      <Tabs.Screen name="status" options={{ title: 'Status', tabBarIcon: icon('logo-whatsapp', 'logo-whatsapp') }} />
      <Tabs.Screen name="library" options={{ title: 'History', tabBarIcon: icon('time-outline', 'time') }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: icon('settings-outline', 'settings') }} />
    </Tabs>
  );
}
