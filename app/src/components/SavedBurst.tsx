import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { EASE_OUT } from '@/motion';
import { colors } from '@/theme';

const DURATION = 560;
const SPARKS = 8;

/**
 * A small celebration when something is saved: a ring that swells and fades, and sparks that fly
 * outward. Plays when `active` turns true after mount (never for something that was already
 * saved when it appeared). One shared value drives all of it on the UI thread.
 *
 * Absolutely positioned and centered on its parent; it never takes touches.
 */
export function SavedBurst({ active, size = 64 }: { active: boolean; size?: number }) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(0);
  const wasActive = useRef(active);

  useEffect(() => {
    const turnedOn = active && !wasActive.current;
    wasActive.current = active;
    if (!turnedOn || reduced) return;
    progress.set(0);
    progress.set(withTiming(1, { duration: DURATION, easing: EASE_OUT }));
  }, [active, reduced, progress]);

  return (
    <View pointerEvents="none" style={[styles.center, { width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 }]}>
      <Ring progress={progress} size={size} />
      {Array.from({ length: SPARKS }, (_, i) => (
        <Spark key={i} progress={progress} angle={(i / SPARKS) * Math.PI * 2} reach={size * 0.62} />
      ))}
    </View>
  );
}

/**
 * The check badge that marks something saved. It pops in when the save happens, and is simply
 * there for something that was already saved when it appeared: in a scrolling grid, tiles
 * appear all the time, and a badge that popped on every one would announce nothing.
 */
export function SavedBadge({ saved, style, children }: { saved: boolean; style?: object; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const t = useSharedValue(saved ? 1 : 0);
  useEffect(() => {
    t.set(withTiming(saved ? 1 : 0, { duration: reduced ? 0 : 200, easing: EASE_OUT }));
  }, [saved, reduced, t]);
  const animated = useAnimatedStyle(() => ({
    opacity: t.get(),
    transform: [{ scale: 0.85 + 0.15 * t.get() }],
  }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

/**
 * A quick swell-and-settle for the thing that was saved (a button, a card), in step with
 * SavedBurst: up 4% fast, then a critically damped spring home. Same rule: only when `active`
 * turns true after mount.
 */
export function useSavedBump(active: boolean) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const wasActive = useRef(active);

  useEffect(() => {
    const turnedOn = active && !wasActive.current;
    wasActive.current = active;
    if (!turnedOn || reduced) return;
    scale.set(
      withSequence(
        withTiming(1.04, { duration: 120, easing: EASE_OUT }),
        withSpring(1, { duration: 400, dampingRatio: 1 }),
      ),
    );
  }, [active, reduced, scale]);

  return useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
}

function Ring({ progress, size }: { progress: SharedValue<number>; size: number }) {
  const style = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      // Starts a little smaller than its target, never from nothing.
      transform: [{ scale: 0.55 + p * 0.75 }],
      opacity: p === 0 || p === 1 ? 0 : 0.55 * (1 - p),
    };
  });
  return (
    <Animated.View
      style={[styles.ring, { width: size, height: size, borderRadius: size / 2 }, style]}
    />
  );
}

function Spark({ progress, angle, reach }: { progress: SharedValue<number>; angle: number; reach: number }) {
  const style = useAnimatedStyle(() => {
    const p = progress.get();
    const distance = reach * (0.35 + 0.65 * p);
    return {
      transform: [
        { translateX: Math.cos(angle) * distance },
        { translateY: Math.sin(angle) * distance },
        { scale: 1 - 0.6 * p },
      ],
      opacity: p === 0 || p === 1 ? 0 : 1 - p,
    };
  });
  return <Animated.View style={[styles.spark, style]} />;
}

const styles = StyleSheet.create({
  center: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: { position: 'absolute', borderWidth: 2, borderColor: colors.accent },
  spark: { position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: colors.accent },
});
