import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import type { Mode } from '@/lib/engine';
import type { Platform } from '@/lib/urls';
import { EASE_IN_OUT, EASE_OUT } from '@/motion';
import { colors, radius, space } from '@/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const PRESS_SCALE = 0.97;
const PRESS_MS = 120;

/**
 * Shrinks a touch on press-in (feedback before the tap even completes), springs back on release.
 * Runs on the UI thread: no re-render per press.
 */
export function usePressScale() {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const to = (value: number) => {
    if (!reduced) scale.set(withTiming(value, { duration: PRESS_MS, easing: EASE_OUT }));
  };
  return { style, onPressIn: () => to(PRESS_SCALE), onPressOut: () => to(1) };
}

export function Button({
  label,
  onPress,
  icon,
  variant = 'primary',
  disabled,
  loading,
  style,
}: {
  label: string;
  onPress: () => void;
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const textColor =
    variant === 'primary' ? colors.onAccent : variant === 'danger' ? colors.danger : colors.text;
  const press = usePressScale();
  return (
    <Animated.View style={press.style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }}
        disabled={disabled || loading}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        pressRetentionOffset={20}
        style={({ pressed }) => [
          styles.button,
          variant === 'primary' && styles.buttonPrimary,
          variant === 'secondary' && styles.buttonSecondary,
          variant === 'danger' && styles.buttonDanger,
          (disabled || loading) && styles.disabled,
          pressed && styles.pressed,
          style,
        ]}
      >
        {loading ? (
          <ActivityIndicator color={textColor} />
        ) : (
          <>
            {icon ? <Ionicons name={icon} size={20} color={textColor} /> : null}
            <Text style={[styles.buttonLabel, { color: textColor }]}>{label}</Text>
          </>
        )}
      </Pressable>
    </Animated.View>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  color = colors.muted,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={20} color={color} />
    </Pressable>
  );
}

export function Segmented({
  value,
  onChange,
}: {
  value: Mode;
  onChange: (mode: Mode) => void;
}) {
  return (
    <Choices
      value={value}
      onChange={onChange}
      options={[
        { value: 'video', label: 'Video', icon: 'videocam-outline' },
        { value: 'audio', label: 'Audio (MP3)', icon: 'musical-notes-outline' },
      ]}
    />
  );
}

/**
 * A row of mutually exclusive choices. The highlight is one pill that glides to the chosen
 * option (measured once with onLayout, then moved with transform + width on the UI thread),
 * with a selection tick on the press.
 */
export function Choices<T extends string>({
  value,
  onChange,
  options,
  position,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; icon?: IconName }[];
  /** Optional: the index of the option in view, fractional mid-swipe (a pager's scroll). The
   *  highlight then follows it exactly instead of animating on its own. */
  position?: SharedValue<number>;
}) {
  const reduced = useReducedMotion();
  const [layouts, setLayouts] = useState<Partial<Record<T, { x: number; width: number }>>>({});
  const x = useSharedValue(0);
  const placed = useSharedValue(0);

  useEffect(() => {
    const l = layouts[value];
    if (!l) return;
    // The first placement jumps: nothing should glide in from the left on screen open.
    if (placed.get() === 0 || reduced) {
      x.set(l.x);
      placed.set(1);
      return;
    }
    x.set(withTiming(l.x, { duration: 250, easing: EASE_IN_OUT }));
  }, [value, layouts, reduced, x, placed]);

  // Every option's place, in order, once all have been laid out: for following `position`.
  const slots = useSharedValue<{ x: number; width: number }[]>([]);
  useEffect(() => {
    const all = options.map((o) => layouts[o.value]);
    slots.set(all.every(Boolean) ? (all as { x: number; width: number }[]) : []);
  }, [options, layouts, slots]);

  const pill = useAnimatedStyle(() => {
    const s = slots.get();
    if (position && s.length > 0) {
      const p = Math.min(Math.max(position.get(), 0), s.length - 1);
      const i = Math.floor(p);
      const j = Math.min(i + 1, s.length - 1);
      const f = p - i;
      const a = s[i];
      const b = s[j];
      if (a && b) return { transform: [{ translateX: a.x + (b.x - a.x) * f }], opacity: 1 };
    }
    return { transform: [{ translateX: x.get() }], opacity: placed.get() };
  });
  // Segments share the row equally, so the highlight's width never changes: it's set here, not
  // animated. Only its position moves, which needs no layout pass (animating a width re-ran
  // layout on every frame and cost a dropped frame per switch).
  const pillWidth = layouts[value]?.width ?? 0;

  const choose = (next: T) => {
    if (next === value) return;
    Haptics.selectionAsync().catch(() => undefined);
    onChange(next);
  };

  return (
    <View style={styles.segmented} accessibilityRole="radiogroup">
      <Animated.View pointerEvents="none" style={[styles.pill, { width: pillWidth }, pill]} />
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={o.label}
            onPress={() => choose(o.value)}
            onLayout={(e) => {
              const { x: lx, width: lw } = e.nativeEvent.layout;
              setLayouts((prev) =>
                prev[o.value]?.x === lx && prev[o.value]?.width === lw ? prev : { ...prev, [o.value]: { x: lx, width: lw } },
              );
            }}
            style={styles.segment}
          >
            {o.icon ? <Ionicons name={o.icon} size={18} color={selected ? colors.text : colors.muted} /> : null}
            <Text style={[styles.segmentLabel, selected && { color: colors.text }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const PLATFORM_ICON: Record<Platform, IconName> = {
  tiktok: 'logo-tiktok',
  instagram: 'logo-instagram',
  youtube: 'logo-youtube',
  twitter: 'logo-x',
  facebook: 'logo-facebook',
  reddit: 'logo-reddit',
  pinterest: 'logo-pinterest',
  snapchat: 'logo-snapchat',
  threads: 'logo-threads',
  tumblr: 'logo-tumblr',
  vimeo: 'logo-vimeo',
  twitch: 'logo-twitch',
  soundcloud: 'logo-soundcloud',
  linkedin: 'logo-linkedin',
  other: 'link-outline',
};

export function PlatformIcon({ platform, size = 22, color = colors.muted }: { platform: Platform; size?: number; color?: string }) {
  return <Ionicons name={PLATFORM_ICON[platform]} size={size} color={color} />;
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return <Text style={styles.sectionLabel}>{children}</Text>;
}

const styles = StyleSheet.create({
  button: {
    minHeight: 52,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  buttonPrimary: { backgroundColor: colors.accent },
  buttonSecondary: { backgroundColor: colors.surfaceHigh, borderWidth: 1, borderColor: colors.border },
  buttonDanger: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.danger },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
  iconButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  // The moving highlight: absolutely placed with no children, so it re-lays-out nothing else.
  pill: { position: 'absolute', top: 4, bottom: 4, left: 0, borderRadius: radius.sm, backgroundColor: colors.surfaceHigh },
  segmentLabel: { color: colors.muted, fontSize: 15, fontWeight: '600' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
  },
  sectionLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: space.sm,
  },
});
