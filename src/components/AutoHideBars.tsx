/**
 * Top bars that get out of the way on phones: they slide up while a screen
 * scrolls down and come back as soon as it scrolls up or reaches the top.
 *
 * The root layout provides the state. The headers (of the tabs and of the
 * pages opened from them), Discover's search bar and the list editor's toolbar
 * wrap themselves in <AutoHideBar>, and scrolling screens report their
 * position through useHideBarsOnScroll(). A screen that changes what it shows
 * without navigating brings them back with useShowBars(). Bigger screens keep
 * their bars.
 */
import { usePathname } from "expo-router";
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useResponsive } from "@/src/hooks/useResponsive";
import { newScrollTracker, restartTracker, trackScroll } from "@/src/lib/scrollBars";

interface BarsControl {
  setHidden: (hidden: boolean) => void;
  /** Counts the times the bars were brought back by navigation (or resizing). */
  resets: React.RefObject<number>;
}

const HiddenContext = createContext(false);
const ControlContext = createContext<BarsControl | null>(null);

export function AutoHideBarsProvider({ children }: { children: React.ReactNode }) {
  const { isPhone } = useResponsive();
  const pathname = usePathname();
  const [hidden, setHiddenState] = useState(false);
  // Every screen starts with its bars in view, including one you come back to
  // (and so does a window that turns phone-sized).
  const view = `${isPhone ? "phone" : "wide"}:${pathname}`;
  const [shownFor, setShownFor] = useState(view);
  if (shownFor !== view) {
    setShownFor(view);
    setHiddenState(false);
  }
  // Scrolling then measures from wherever each screen is (useHideBarsOnScroll).
  const resets = useRef(0);
  useLayoutEffect(() => {
    resets.current += 1;
  }, [view]);
  const phone = useRef(isPhone);
  useLayoutEffect(() => {
    phone.current = isPhone;
  });
  const setHidden = useCallback((next: boolean) => setHiddenState(next && phone.current), []);
  const control = useMemo(() => ({ setHidden, resets }), [setHidden]);
  return (
    <ControlContext.Provider value={control}>
      <HiddenContext.Provider value={hidden && isPhone}>{children}</HiddenContext.Provider>
    </ControlContext.Provider>
  );
}

/**
 * Scroll handler for a screen's main list or scroll view (with
 * scrollEventThrottle set). `paused` keeps the bars in view, for example
 * while typing in a search field. Outside the tab screens it returns undefined.
 */
export function useHideBarsOnScroll(paused = false) {
  const control = useContext(ControlContext);
  const tracker = useRef(newScrollTracker());
  const resetsSeen = useRef(0);
  const pausedNow = useRef(paused);
  useLayoutEffect(() => {
    pausedNow.current = paused;
  });
  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!control) return;
      if (resetsSeen.current !== control.resets.current) {
        resetsSeen.current = control.resets.current;
        restartTracker(tracker.current);
      }
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      const change = trackScroll(tracker.current, contentOffset.y, contentSize.height - layoutMeasurement.height);
      if (change === "show") control.setHidden(false);
      else if (change === "hide" && !pausedNow.current) control.setHidden(true);
    },
    [control],
  );
  return control ? onScroll : undefined;
}

/**
 * Brings the bars back into view, for a screen that changes what it shows
 * without navigating (Discover's cards and grid share a path). By themselves
 * they come back only on a new path, or as the screen scrolls up. Outside the
 * provider it does nothing.
 */
export function useShowBars(): () => void {
  const control = useContext(ControlContext);
  return useCallback(() => control?.setHidden(false), [control]);
}

/** How often (ms) scroll views report their position for the bars. */
export const BARS_SCROLL_THROTTLE = 50;

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => active && setReduce(value))
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);
  return reduce;
}

/**
 * A bar that slides up out of view while the bars are hidden. `style` is the
 * bar itself; `containerStyle` the space it occupies (e.g. a zIndex so a
 * dropdown inside can overlap what's below while the bar is in view).
 */
export function AutoHideBar({
  children,
  style,
  containerStyle,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
}) {
  const hidden = useContext(HiddenContext);
  const control = useContext(ControlContext);
  const reduceMotion = useReduceMotion();
  const [height, setHeight] = useState(0);
  // Fully in view: only then may content (a dropdown) spill out of the bar.
  const [settled, setSettled] = useState(true);
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: hidden ? 1 : 0,
      duration: reduceMotion ? 0 : 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (finished) setSettled(!hidden);
    });
    return () => animation.stop();
  }, [hidden, progress, reduceMotion]);

  // Focus moving into a hidden bar (keyboard, screen reader) brings it back.
  const reveal = Platform.OS === "web" && control ? { onFocus: () => control.setHidden(false) } : null;
  return (
    <View style={[containerStyle, (hidden || !settled) && { overflow: "hidden" }]} {...(reveal as object)}>
      <Animated.View
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        style={[style, { marginTop: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -height] }) }]}
      >
        {children}
      </Animated.View>
    </View>
  );
}
