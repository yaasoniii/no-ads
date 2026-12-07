import React, { useEffect } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { WARMUP_SHARE, barFraction, isWarmingUp, type CardPhase } from '@/lib/format';
import { EASE_OUT } from '@/motion';
import { colors, radius } from '@/theme';

const SHEEN_WIDTH = 72;
const SHEEN_MS = 1100;

/**
 * The download bar, in two stages:
 *
 * 1. Warm-up (before any bytes): it loads up on its own, a quick jump then a slow crawl
 *    toward WARMUP_SHARE, so the moment a link goes in, something is visibly happening.
 * 2. Real: once the site answers, it follows the actual download across the rest.
 *
 * A sheen sweeps across the fill while it works; on success it fills and flashes once.
 * Width is animated directly: the fill is absolutely positioned, so nothing else re-lays-out,
 * and its rounded end stays round (scaleX would squash it).
 */
export function DownloadProgress({ phase, fraction }: { phase: CardPhase; fraction: number }) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(0);
  const sheen = useSharedValue(0);
  const flash = useSharedValue(0);
  const trackWidth = useSharedValue(0);

  const warming = isWarmingUp(phase);
  const done = phase === 'done';
  const working = !done && phase !== 'error';

  // The fill.
  useEffect(() => {
    if (warming) {
      // Restart from empty (a retry re-uses the card), jump a little, then crawl.
      progress.set(0);
      progress.set(
        withSequence(
          withTiming(WARMUP_SHARE * 0.55, { duration: 450, easing: EASE_OUT }),
          withTiming(WARMUP_SHARE, { duration: 6000, easing: EASE_OUT }),
        ),
      );
    } else {
      // Real progress picks up from wherever the warm-up got to, never moving back.
      const target = Math.max(progress.get(), barFraction(done ? 1 : fraction));
      progress.set(withTiming(target, { duration: done ? 260 : 320, easing: EASE_OUT }));
    }
  }, [warming, done, fraction, progress]);

  // The sheen: constant motion, so linear.
  useEffect(() => {
    if (working && !reduced) {
      sheen.set(0);
      sheen.set(withRepeat(withTiming(1, { duration: SHEEN_MS, easing: Easing.linear }), -1, false));
    } else {
      cancelAnimation(sheen);
      sheen.set(0);
    }
  }, [working, reduced, sheen]);

  // One bright flash as it completes.
  useEffect(() => {
    if (!done) {
      flash.set(0);
      return;
    }
    flash.set(
      withDelay(
        200,
        withSequence(withTiming(1, { duration: 140, easing: EASE_OUT }), withTiming(0, { duration: 420, easing: EASE_OUT })),
      ),
    );
  }, [done, flash]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${progress.get() * 100}%`,
    backgroundColor: interpolateColor(flash.get(), [0, 1], [colors.accent, '#B9F5DC']),
  }));

  const sheenStyle = useAnimatedStyle(() => ({
    opacity: working ? 1 : 0,
    transform: [{ translateX: -SHEEN_WIDTH + sheen.get() * (trackWidth.get() + SHEEN_WIDTH) }],
  }));

  const onLayout = (e: LayoutChangeEvent) => trackWidth.set(e.nativeEvent.layout.width);

  return (
    <View
      style={styles.track}
      onLayout={onLayout}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round((done ? 1 : warming ? 0 : barFraction(fraction)) * 100) }}
    >
      <Animated.View style={[styles.fill, fillStyle]}>
        <Animated.View style={[styles.sheen, sheenStyle]} pointerEvents="none" />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 6, borderRadius: radius.pill, backgroundColor: colors.border, overflow: 'hidden' },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  sheen: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: SHEEN_WIDTH,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
    borderRadius: radius.pill,
  },
});
