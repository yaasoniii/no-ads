import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { tap } from '@/lib/haptics';
import { PLATFORM_LABEL, type Platform } from '@/lib/urls';
import { EASE_IN_OUT } from '@/motion';
import { colors, radius, space } from '@/theme';

import { PlatformIcon, usePressScale } from './ui';

const HEIGHT = 40;
const CHIP_HEIGHT = 30;
const MORPH_MS = 240;
// The chip's green tint as the solid colour it shows on the card (12% accent over the surface).
// Solid on purpose: blending from an opaque grey to a 12%-transparent green passes through a
// half-transparent green that's brighter than either end, and the morph flashed.
const ACCENT_TINT = '#1B2F2F';

/**
 * The Paste button, which turns into the link's source ("TikTok link") once the box holds a
 * link, and back when it's cleared. One shape morphs between the two: its background stretches
 * or shrinks to the new width, height and colour, and the contents crossfade in place.
 *
 * The background is absolutely placed and has no children, so animating its size re-lays-out
 * nothing else. Both contents are measured once, absolutely placed, so neither pushes the other.
 */
export function PasteOrSource({ platform, onPaste }: { platform: Platform | null; onPaste: () => void }) {
  const reduced = useReducedMotion();
  const linked = platform !== null;

  // The chip keeps showing the last source while it morphs back into Paste.
  const [source, setSource] = useState<Platform>(platform ?? 'other');
  if (platform && platform !== source) setSource(platform);

  const [widths, setWidths] = useState({ paste: 0, chip: 0 });
  const pasteW = useSharedValue(0);
  const chipW = useSharedValue(0);
  const measured = widths.paste > 0 && widths.chip > 0;

  const t = useSharedValue(linked ? 1 : 0);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    t.set(withTiming(linked ? 1 : 0, { duration: reduced ? 150 : MORPH_MS, easing: EASE_IN_OUT }));
    // A link was recognised: one light tap, on the same frame the morph starts.
    if (linked) tap('light');
  }, [linked, reduced, t]);

  const background = useAnimatedStyle(() => {
    const p = t.get();
    // With reduced motion the shape doesn't stretch: it swaps, and only the colours fade.
    const s = reduced ? Math.round(p) : p;
    const height = interpolate(s, [0, 1], [HEIGHT, CHIP_HEIGHT]);
    return {
      width: interpolate(s, [0, 1], [pasteW.get(), chipW.get()]),
      height,
      top: (HEIGHT - height) / 2,
      borderRadius: interpolate(s, [0, 1], [radius.md, CHIP_HEIGHT / 2]),
      backgroundColor: interpolateColor(p, [0, 1], [colors.surfaceHigh, ACCENT_TINT]),
      borderColor: interpolateColor(p, [0, 1], [colors.border, ACCENT_TINT]),
    };
  });
  // Paste leaves in the first half, the source arrives in the second: never both at full.
  const pasteStyle = useAnimatedStyle(() => {
    const p = t.get();
    return {
      opacity: interpolate(p, [0, 0.5], [1, 0], Extrapolation.CLAMP),
      transform: [{ scale: reduced ? 1 : interpolate(p, [0, 0.5], [1, 0.94], Extrapolation.CLAMP) }],
    };
  });
  const chipStyle = useAnimatedStyle(() => {
    const p = t.get();
    return {
      opacity: interpolate(p, [0.4, 1], [0, 1], Extrapolation.CLAMP),
      transform: [{ scale: reduced ? 1 : interpolate(p, [0.4, 1], [0.94, 1], Extrapolation.CLAMP) }],
    };
  });

  const press = usePressScale();
  const label = source === 'other' ? 'Link found' : `${PLATFORM_LABEL[source]} link`;

  return (
    <Animated.View style={press.style}>
      <Pressable
        onPress={onPaste}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        disabled={linked}
        pressRetentionOffset={20}
        accessibilityRole={linked ? 'text' : 'button'}
        accessibilityLabel={linked ? label : 'Paste'}
        style={[styles.root, { width: linked ? widths.chip : widths.paste, opacity: measured ? 1 : 0 }]}
      >
        <Animated.View style={[styles.background, background]} />
        <Animated.View
          style={[styles.content, pasteStyle]}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            pasteW.set(w);
            setWidths((prev) => (prev.paste === w ? prev : { ...prev, paste: w }));
          }}
        >
          <Ionicons name="clipboard-outline" size={20} color={colors.text} />
          <Text style={styles.pasteLabel}>Paste</Text>
        </Animated.View>
        <Animated.View
          style={[styles.content, chipStyle]}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            chipW.set(w);
            setWidths((prev) => (prev.chip === w ? prev : { ...prev, chip: w }));
          }}
        >
          <PlatformIcon platform={source} size={16} color={colors.accent} />
          <Text style={styles.chipLabel}>{label}</Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { height: HEIGHT },
  background: { position: 'absolute', left: 0, borderWidth: 1 },
  content: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space.md,
  },
  pasteLabel: { color: colors.text, fontSize: 16, fontWeight: '700' },
  chipLabel: { color: colors.accent, fontSize: 13, fontWeight: '700' },
});
