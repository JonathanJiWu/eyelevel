/**
 * The round's films as a stack of cards. Drag the top card right for "I'd
 * watch it" or left for "not tonight", or use the buttons below it, the small
 * arrows beside it, or the arrow keys on a computer. Built on React Native's
 * own PanResponder and Animated, so it works the same with a finger, a mouse
 * or a keyboard.
 */
import { MaterialIcons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Animated, Image, PanResponder, Platform, Pressable, StyleSheet, View, type GestureResponderEvent, type PanResponderGestureState } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { useTheme } from "@/src/context/ThemeContext";
import { tmdbImage } from "@/src/lib/images";
import type { RoundFilm } from "@/src/lib/swipe";
import { formatRuntime } from "@/src/lib/text";
import { radius, spacing } from "@/src/theme/colors";

const WEB = Platform.OS === "web";

const FINE_POINTER = "(hover: hover) and (pointer: fine)";

/** A mouse or trackpad, not a finger (on the web; the apps are touch). */
function hasFinePointer() {
  return WEB && typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(FINE_POINTER).matches;
}

function onPointerChange(callback: () => void) {
  if (!WEB || typeof window === "undefined" || typeof window.matchMedia !== "function") return () => undefined;
  const query = window.matchMedia(FINE_POINTER);
  if (typeof query.addEventListener !== "function") return () => undefined;
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

/**
 * Whether you're pointing with a mouse or trackpad rather than a finger, kept
 * up to date: a tablet's keyboard and trackpad can come and go.
 */
export function useFinePointer(): boolean {
  return useSyncExternalStore(onPointerChange, hasFinePointer, () => false);
}

const ARROW = { fine: { size: 40, gap: 16, icon: 26 }, touch: { size: 26, gap: 8, icon: 18 } };

/** The room each side of the card that its arrows take, for laying the deck out. */
export function swipeArrowRoom(fine: boolean): number {
  const arrow = fine ? ARROW.fine : ARROW.touch;
  return arrow.size + arrow.gap;
}

interface Props {
  films: RoundFilm[];
  /** The film on top: the first one you haven't swiped. */
  index: number;
  onSwipe: (film: RoundFilm, liked: boolean) => void;
  width: number;
  height: number;
  /** Say that the arrow keys work too (on a computer). */
  showKeys?: boolean;
  /** Small arrows beside the card, to click (left: pass, right: like). */
  arrows?: boolean;
}

type Latest = Pick<Props, "films" | "index" | "onSwipe" | "width">;

/**
 * The deck's moving parts, made once per deck: where the top card is, and the
 * gesture that drags it. Gestures and keys read the latest props from here.
 */
class Deck {
  readonly position = new Animated.ValueXY();
  private busy = false;
  private latest: Latest = { films: [], index: 0, onSwipe: () => undefined, width: 0 };

  readonly responder = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => this.wants(g),
    onMoveShouldSetPanResponderCapture: (_, g) => this.wants(g),
    onPanResponderMove: (_, g) => this.position.setValue({ x: g.dx, y: g.dy * 0.25 }),
    onPanResponderRelease: (_, g) => {
      // Far enough, or a little way out and flicked that way; otherwise it
      // goes back (dragged out and back to the middle is "not yet").
      const w = this.latest.width;
      if (g.dx > w * 0.28 || (g.dx > w * 0.08 && g.vx > 0.6)) this.fling(true);
      else if (g.dx < -w * 0.28 || (g.dx < -w * 0.08 && g.vx < -0.6)) this.fling(false);
      else this.settle();
    },
    onPanResponderTerminate: () => this.settle(),
  });

  update(latest: Latest) {
    this.latest = latest;
  }

  /** A new card on top starts in the middle (the one before flew off). */
  reset() {
    this.position.setValue({ x: 0, y: 0 });
    this.busy = false;
  }

  /** Throw the top card off to the right (liked) or the left. */
  fling(liked: boolean) {
    const { films, index, onSwipe, width } = this.latest;
    const film = films[index];
    if (!film || this.busy) return;
    this.busy = true;
    Animated.timing(this.position, { toValue: { x: (liked ? 1 : -1) * width * 1.6, y: 30 }, duration: 220, useNativeDriver: false }).start(() =>
      onSwipe(film, liked),
    );
  }

  private settle() {
    Animated.spring(this.position, { toValue: { x: 0, y: 0 }, friction: 6, useNativeDriver: false }).start();
  }

  /** A sideways drag (not a scroll) on a card that isn't already flying off. */
  private wants(g: PanResponderGestureState) {
    return !this.busy && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy);
  }
}

export function SwipeDeck({ films, index, onSwipe, width, height, showKeys = false, arrows = false }: Props) {
  const fine = useFinePointer();
  const { colors } = useTheme();
  const [deck] = useState(() => new Deck());
  const current = films[index] ?? null;

  useLayoutEffect(() => {
    deck.update({ films, index, onSwipe, width });
  });
  useLayoutEffect(() => {
    deck.reset();
  }, [current?.id, deck]);

  // On a computer, the arrow keys swipe (only while this screen is in front:
  // rounds you've moved on from stay mounted behind it).
  useFocusEffect(
    useCallback(() => {
      if (!WEB || typeof window === "undefined") return;
      const onKey = (event: KeyboardEvent) => {
        const target = event.target as HTMLElement | null;
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
        if (event.key === "ArrowRight") deck.fling(true);
        else if (event.key === "ArrowLeft") deck.fling(false);
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [deck]),
  );

  const { position } = deck;
  const rotate = position.x.interpolate({ inputRange: [-width, 0, width], outputRange: ["-14deg", "0deg", "14deg"], extrapolate: "clamp" });
  const yes = position.x.interpolate({ inputRange: [0, width * 0.25], outputRange: [0, 1], extrapolate: "clamp" });
  const no = position.x.interpolate({ inputRange: [-width * 0.25, 0], outputRange: [1, 0], extrapolate: "clamp" });
  const nextScale = position.x.interpolate({ inputRange: [-width, 0, width], outputRange: [1, 0.95, 1], extrapolate: "clamp" });

  const behind = films.slice(index + 1, index + 3);
  return (
    <View style={{ alignItems: "center", gap: spacing.lg }} testID="swipe-deck">
      <View style={[styles.stage, { gap: (fine ? ARROW.fine : ARROW.touch).gap }]}>
        {arrows ? <SideArrow side="left" fine={fine} onPress={() => deck.fling(false)} disabled={!current} /> : null}
        <View style={{ width, height, zIndex: 1 }}>
          {behind
            .map((film, i) => (
              <Animated.View
                key={film.id}
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, { transform: [{ translateY: (i + 1) * 10 }, { scale: i === 0 ? nextScale : 0.9 }] }]}
              >
                <FilmCard film={film} width={width} height={height} />
              </Animated.View>
            ))
            .reverse()}
          {current ? (
            <Animated.View
              key={current.id}
              {...deck.responder.panHandlers}
              testID="swipe-card"
              accessibilityLabel={cardLabel(current)}
              style={[
                StyleSheet.absoluteFill,
                { transform: [{ translateX: position.x }, { translateY: position.y }, { rotate }] },
                WEB ? ({ cursor: "grab", userSelect: "none", touchAction: "pan-y" } as object) : null,
              ]}
            >
              <FilmCard film={current} width={width} height={height} />
              <Animated.View pointerEvents="none" style={[styles.stamp, styles.stampYes, { opacity: yes, borderColor: colors.success }]}>
                <AppText variant="heading" color={colors.success}>
                  YES
                </AppText>
              </Animated.View>
              <Animated.View pointerEvents="none" style={[styles.stamp, styles.stampNo, { opacity: no, borderColor: colors.danger }]}>
                <AppText variant="heading" color={colors.danger}>
                  PASS
                </AppText>
              </Animated.View>
            </Animated.View>
          ) : null}
        </View>
        {arrows ? <SideArrow side="right" fine={fine} onPress={() => deck.fling(true)} disabled={!current} /> : null}
      </View>
      <View style={styles.buttons}>
        <SwipeButton icon="close" label="Not tonight" tint={colors.danger} onPress={() => deck.fling(false)} disabled={!current} testID="swipe-pass" />
        <SwipeButton icon="favorite" label="I'd watch it" tint={colors.success} onPress={() => deck.fling(true)} disabled={!current} testID="swipe-like" />
      </View>
      {WEB && showKeys ? (
        <AppText variant="caption" style={{ textAlign: "center" }}>
          {arrows ? "Drag the card, click the arrows, or use ← and →" : "Drag the card, or use ← and →"}
        </AppText>
      ) : null}
    </View>
  );
}

function cardLabel(film: RoundFilm) {
  return [film.title, film.year ? String(film.year) : null, formatRuntime(film.runtime), film.genres.join(", ")].filter(Boolean).join(", ");
}

function FilmCard({ film, width, height }: { film: RoundFilm; width: number; height: number }) {
  const { colors } = useTheme();
  const poster = tmdbImage(film.posterPath, "w500");
  const meta = [film.year ? String(film.year) : null, formatRuntime(film.runtime), film.voteAverage ? `★ ${film.voteAverage.toFixed(1)}` : null].filter(Boolean).join("  ·  ");
  return (
    <View style={[styles.card, { width, height, backgroundColor: colors.posterFallback, borderColor: colors.border }]}>
      {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
      <LinearGradient colors={["rgba(10,9,7,0)", "rgba(10,9,7,0.82)", "rgba(10,9,7,0.96)"]} locations={[0, 0.55, 1]} style={styles.shade} pointerEvents="none" />
      <View style={styles.info} pointerEvents="none">
        <AppText variant="title" color="#F6F0E4" numberOfLines={2} testID="swipe-card-title">
          {film.title}
        </AppText>
        {meta ? (
          <AppText variant="caption" color="#D8CFBF">
            {meta}
          </AppText>
        ) : null}
        {film.genres.length ? (
          <AppText variant="label" color="#E3A53C" numberOfLines={1}>
            {film.genres.join(" · ")}
          </AppText>
        ) : null}
        {film.overview ? (
          <AppText variant="muted" color="#E6DED0" numberOfLines={3}>
            {film.overview}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

type Hover = { hovered?: boolean; pressed: boolean };

/**
 * A small arrow beside the card: a click instead of a drag (left passes,
 * right likes). With a mouse it's a button. For a finger it's smaller and
 * fainter, and beside the card rather than on it, so a swipe doesn't press it.
 * Screen readers and the keyboard use the buttons and keys instead.
 */
function SideArrow({ side, fine, onPress, disabled }: { side: "left" | "right"; fine: boolean; onPress: () => void; disabled: boolean }) {
  const { colors } = useTheme();
  const arrow = fine ? ARROW.fine : ARROW.touch;
  const tint = side === "left" ? colors.danger : colors.success;
  const testID = side === "left" ? "swipe-arrow-left" : "swipe-arrow-right";
  const icon = side === "left" ? "chevron-left" : "chevron-right";
  const shape = { width: arrow.size, height: arrow.size, borderRadius: arrow.size / 2, backgroundColor: colors.surface };
  if (!fine) return <TouchArrow testID={testID} icon={icon} shape={shape} onPress={onPress} disabled={disabled} />;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      focusable={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={testID}
      style={({ hovered, pressed }: Hover) => [
        styles.arrow,
        shape,
        { borderColor: hovered ? tint : colors.border, opacity: disabled ? 0.25 : pressed ? 0.75 : 1 },
        WEB ? ({ cursor: "pointer" } as object) : null,
      ]}
    >
      {({ hovered }: Hover) => <MaterialIcons name={icon} size={arrow.icon} color={hovered ? tint : colors.textMuted} />}
    </Pressable>
  );
}

/**
 * The arrow for a finger. It isn't a button as far as the browser knows (no
 * click handler, not focusable) and reads its own taps: phone browsers stretch
 * a touch to reach a button nearby, which would make the arrow bigger than it
 * looks and take swipes that start at the card's edge. A touch that starts on
 * it and lifts without moving away is a tap.
 */
function TouchArrow({
  testID,
  icon,
  shape,
  onPress,
  disabled,
}: {
  testID: string;
  icon: "chevron-left" | "chevron-right";
  shape: object;
  onPress: () => void;
  disabled: boolean;
}) {
  const { colors } = useTheme();
  const [pressed, setPressed] = useState(false);
  const start = useRef({ x: 0, y: 0 });
  const where = (event: GestureResponderEvent) => ({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY });
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onStartShouldSetResponder={() => !disabled}
      onResponderGrant={(event) => {
        start.current = where(event);
        setPressed(true);
      }}
      onResponderTerminationRequest={() => true}
      onResponderTerminate={() => setPressed(false)}
      onResponderRelease={(event) => {
        setPressed(false);
        const end = where(event);
        if (Math.hypot(end.x - start.current.x, end.y - start.current.y) < 10) onPress();
      }}
      style={[styles.arrow, shape, { borderColor: colors.border, opacity: disabled ? 0.25 : pressed ? 0.9 : 0.55 }]}
    >
      <MaterialIcons name={icon} size={ARROW.touch.icon} color={colors.textMuted} />
    </View>
  );
}

function SwipeButton({
  icon,
  label,
  tint,
  onPress,
  disabled,
  testID,
}: {
  icon: React.ComponentProps<typeof MaterialIcons>["name"];
  label: string;
  tint: string;
  onPress: () => void;
  disabled: boolean;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      style={({ hovered, pressed }: Hover) => [
        styles.button,
        { backgroundColor: colors.surface, borderColor: hovered ? tint : colors.border, opacity: disabled ? 0.4 : pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.94 : 1 }] },
      ]}
    >
      <MaterialIcons name={icon} size={30} color={tint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, justifyContent: "flex-end" },
  shade: { position: "absolute", left: 0, right: 0, bottom: 0, height: "62%" },
  info: { padding: spacing.lg, gap: 6 },
  stamp: { position: "absolute", top: 22, paddingHorizontal: 12, paddingVertical: 4, borderWidth: 3, borderRadius: 8, backgroundColor: "rgba(10,9,7,0.35)" },
  stampYes: { left: 18, transform: [{ rotate: "-12deg" }] },
  stampNo: { right: 18, transform: [{ rotate: "12deg" }] },
  buttons: { flexDirection: "row", gap: spacing.xxl, justifyContent: "center" },
  stage: { flexDirection: "row", alignItems: "center" },
  arrow: { borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  button: { width: 68, height: 68, borderRadius: 34, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
});
