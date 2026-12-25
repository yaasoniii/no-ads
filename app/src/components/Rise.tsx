import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';

import { useFocusRise } from '@/motion';

/** A block of a screen's entrance, replayed each time the screen comes into focus. */
export function Rise({
  index,
  style,
  children,
}: {
  index: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const rise = useFocusRise(index);
  return <Animated.View style={[style, rise]}>{children}</Animated.View>;
}
