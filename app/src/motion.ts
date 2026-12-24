import { useEffect } from 'react';
import {
  Easing,
  FadeIn,
  FadeOut,
  Keyframe,
  LinearTransition,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

/** Strong ease-out: for anything entering, leaving, or settling. Never ease-in on UI. */
export const EASE_OUT = Easing.bezierFn(0.23, 1, 0.32, 1);
/** For things moving from one place on screen to another. */
export const EASE_IN_OUT = Easing.bezierFn(0.77, 0, 0.175, 1);

/** A card arriving: rises a little and settles, never from nothing. */
export const cardEnter = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 14 }, { scale: 0.97 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }], easing: EASE_OUT },
}).duration(320);

export const cardExit = FadeOut.duration(180);

/** Neighbours sliding into the space a card leaves (or makes). */
export const reflow = LinearTransition.duration(260).easing(EASE_IN_OUT);

/** Small things that appear because of what the user did: a chip, a checkmark. */
export const pop = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.85 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: EASE_OUT },
}).duration(220);

export const fadeIn = FadeIn.duration(220);
export const fadeOut = FadeOut.duration(150);

/** First-open entrance for a screen's blocks, staggered by `index`. */
export const rise = (index: number) =>
  new Keyframe({
    0: { opacity: 0, transform: [{ translateY: 10 }] },
    100: { opacity: 1, transform: [{ translateY: 0 }], easing: EASE_OUT },
  })
    .duration(300)
    .delay(index * 60);

/*
 * Style-driven versions of `pop` and `rise`, for views whose surroundings can change size while
 * they appear (a title that wraps, a line of text above). An `entering` layout animation can
 * leave the view stranded where it was when the animation began; these only touch opacity and
 * transform, so the view always follows the layout. Run once, when the calling component mounts.
 */
export function usePopIn() {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    t.set(withTiming(1, { duration: 220, easing: EASE_OUT }));
  }, [t]);
  return useAnimatedStyle(() => ({
    opacity: t.get(),
    transform: [{ scale: 0.85 + 0.15 * t.get() }],
  }));
}

export function useRiseIn(index: number) {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    t.set(withDelay(index * 60, withTiming(1, { duration: 300, easing: EASE_OUT })));
  }, [t, index]);
  return useAnimatedStyle(() => ({
    opacity: t.get(),
    transform: [{ translateY: 10 * (1 - t.get()) }],
  }));
}
