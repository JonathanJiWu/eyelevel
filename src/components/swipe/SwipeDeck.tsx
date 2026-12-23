/**
 * The round's films as a stack of cards. Drag the top card right for "I'd
 * watch it" or left for "not tonight", or use the buttons below it, the small
 * arrows beside it, or the arrow keys on a computer. Built on React Native's
 * own PanResponder and Animated, so it works the same with a finger, a mouse
 * or a keyboard.
 */
import MaterialIcons from "@/src/components/ui/icons";
import { useFocusEffect } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Animated, Image, PanResponder, Platform, Pressable, StyleSheet, View, type GestureResponderEvent, type PanResponderGestureState } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { useTheme } from "@/src/context/ThemeContext";
import { tmdbImage } from "@/src/lib/images";
import type { RoundFilm } from "@/src/lib/swipe";
import { addSample, isTap, releaseVelocity, swipeOutcome, type DragSample } from "@/src/lib/swipeGesture";
import { formatRuntime } from "@/src/lib/text";
import { radius, spacing } from "@/src/theme/colors";

const WEB = Platform.OS === "web";
/**
 * The card moves and fades only (transforms and opacity), which the native
 * driver handles off the JavaScript thread, so a fling stays smooth while the
 * app saves the swipe. The web has no native driver.
 */
const NATIVE_DRIVER = !WEB;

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

type IconName = React.ComponentProps<typeof MaterialIcons>["name"];

/** What the two directions mean in a deck, on its buttons and the stamps a dragged card shows. */
export interface DeckLabels {
  like: string;
  pass: string;
  likeIcon: IconName;
  likeStamp: string;
  passStamp: string;
}

/** Swipe together's: right is "I'd watch it", left is "Not tonight". */
const ROUND_LABELS: DeckLabels = { like: "I'd watch it", pass: "Not tonight", likeIcon: "favorite", likeStamp: "YES", passStamp: "PASS" };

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
  /** The card runs the screen's width, edge to edge (Discover on phones): square corners, and no room for the arrows. */
  fullBleed?: boolean;
  /**
   * Takes back the last swipe (the deck shows an Undo button, and Ctrl+Z or ⌘Z
   * does it on a computer). False if that doesn't bring a card back on top.
   */
  onUndo?: () => boolean | void;
  /** Whether there's a swipe to take back. */
  canUndo?: boolean;
  labels?: DeckLabels;
  /** A tap on the card (it becomes a button; not during or after a drag, nor while it flies off). */
  onTap?: (film: RoundFilm) => void;
  /**
   * Whether a touch or click starting on the card now may be a tap: false while the page under the deck is
   * scrolling, or has only just stopped, so a touch that stops a scroll doesn't open the film.
   */
  canTap?: () => boolean;
  /** Plays the top film's trailer (a Trailer button beside like and pass). */
  onTrailer?: (film: RoundFilm) => void;
  /** Starts the deck's test ids ("swipe-card", "swipe-like"…): Discover's deck stays mounted under a round's. */
  testIDPrefix?: string;
}

type Latest = Pick<Props, "films" | "index" | "onSwipe" | "width" | "onUndo" | "canUndo" | "onTap" | "canTap">;

/** When a touch or mouse event happened, in milliseconds. */
const stamp = (event: GestureResponderEvent) => event.nativeEvent.timestamp || Date.now();

/**
 * The deck's moving parts, made once per deck: where the top card is, and the
 * gesture that drags it. Gestures and keys read the latest props from here.
 */
class Deck {
  readonly position = new Animated.ValueXY();
  private busy = false;
  /** Whether the finger on the card is dragging it (not while it flies off: a touch then only holds the page still). */
  private dragging = false;
  /** When the finger or mouse went down on the card, to tell a tap from a press and hold. */
  private grantedAt = 0;
  /** Whether the touch may be a tap: not one that came down while the page was scrolling (it stops the scroll). */
  private tapAllowed = true;
  /** The furthest the touch went from where it started, each way: dragged out and back is a drag, not a tap. */
  private reach = { x: 0, y: 0 };
  /** The drag's latest positions, for how fast it was moving when let go. */
  private samples: DragSample[] = [];
  /** The side the last card left by (1 right, -1 left), so an undo brings it back from there. */
  private lastSide = 0;
  /** Set while an undo brings a card back: the side it comes in from. */
  private returning = 0;
  private latest: Latest = { films: [], index: 0, onSwipe: () => undefined, width: 0 };

  // A touch that starts on the card is the card's from the start, so the page
  // never scrolls from it: a thumb's swipe curves up or down as it goes
  // sideways, and if the page could take a touch once it moved up or down, it
  // would scroll instead and the card would snap back. The page still scrolls
  // from the buttons and the space around the card (and with a mouse wheel).
  readonly responder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, g) => this.wants(g),
    onMoveShouldSetPanResponderCapture: (_, g) => this.wants(g),
    onPanResponderGrant: (event, g) => {
      this.dragging = !this.busy;
      this.grantedAt = stamp(event);
      // A touch that stops the page scrolling is no tap. (In the app the scroll view takes that touch itself; on the
      // web the card keeps it, and canTap says.)
      this.tapAllowed = this.latest.canTap?.() ?? true;
      this.reach = { x: 0, y: 0 };
      this.samples = addSample([], stamp(event), g.dx);
    },
    onPanResponderMove: (event, g) => {
      if (!this.dragging) return;
      this.samples = addSample(this.samples, stamp(event), g.dx);
      this.reach = { x: Math.max(this.reach.x, Math.abs(g.dx)), y: Math.max(this.reach.y, Math.abs(g.dy)) };
      this.position.setValue({ x: g.dx, y: g.dy * 0.25 });
    },
    onPanResponderRelease: (event, g) => {
      if (!this.dragging) return;
      this.dragging = false;
      // Far enough, or moving fast enough that way, is a swipe (see
      // swipeGesture.ts); otherwise it goes back (dragged out and back to the
      // middle is "not yet").
      const vx = this.samples.length >= 2 ? releaseVelocity(this.samples, stamp(event)) : g.vx;
      const outcome = swipeOutcome(g.dx, vx, this.latest.width);
      if (outcome) this.fling(outcome === "like");
      else {
        // Not a swipe: the card goes back to the middle (a finger's wobble moved it a little), and a tap opens the film.
        this.settle();
        if (this.tapAllowed && isTap(this.reach.x, this.reach.y, stamp(event) - this.grantedAt)) this.tap();
      }
    },
    // The card keeps the touch until it's lifted, and the page underneath
    // can't take it over to scroll (on Android it otherwise would).
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderTerminate: () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.settle();
    },
  });

  update(latest: Latest) {
    this.latest = latest;
  }

  /** A new card on top starts in the middle (the one before flew off), or flies back in after an undo. */
  reset() {
    this.busy = false;
    this.dragging = false;
    const side = this.returning;
    this.returning = 0;
    if (!side) {
      this.position.setValue({ x: 0, y: 0 });
      return;
    }
    this.position.setValue({ x: side * this.latest.width * 1.3, y: 30 });
    Animated.spring(this.position, { toValue: { x: 0, y: 0 }, friction: 7, useNativeDriver: NATIVE_DRIVER }).start();
  }

  /** Throw the top card off to the right (liked) or the left. */
  fling(liked: boolean) {
    const { films, index, onSwipe, width } = this.latest;
    const film = films[index];
    if (!film || this.busy) return;
    this.busy = true;
    this.lastSide = liked ? 1 : -1;
    Animated.timing(this.position, { toValue: { x: (liked ? 1 : -1) * width * 1.6, y: 30 }, duration: 220, useNativeDriver: NATIVE_DRIVER }).start(() =>
      onSwipe(film, liked),
    );
  }

  /** The top card was tapped (or activated with a screen reader or the keyboard): opens its film. */
  tap() {
    const { films, index, onTap } = this.latest;
    const film = films[index];
    if (film && onTap && !this.busy) onTap(film);
  }

  /** Takes back the last swipe: the card that comes back flies in from the side it left by. */
  undo() {
    const { onUndo, canUndo } = this.latest;
    if (!onUndo || !canUndo || this.busy) return;
    this.returning = this.lastSide || -1;
    // No card coming back: the next card mustn't fly in instead.
    if (onUndo() === false) this.returning = 0;
  }

  private settle() {
    Animated.spring(this.position, { toValue: { x: 0, y: 0 }, friction: 6, useNativeDriver: NATIVE_DRIVER }).start();
  }

  /** A sideways drag (not a scroll) on a card that isn't already flying off. */
  private wants(g: PanResponderGestureState) {
    return !this.busy && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy);
  }
}

export function SwipeDeck({
  films,
  index,
  onSwipe,
  width,
  height,
  showKeys = false,
  arrows: withArrows = false,
  fullBleed = false,
  onUndo,
  canUndo = false,
  labels = ROUND_LABELS,
  onTap,
  canTap,
  onTrailer,
  testIDPrefix: id = "swipe",
}: Props) {
  const fine = useFinePointer();
  const { colors } = useTheme();
  const [deck] = useState(() => new Deck());
  const current = films[index] ?? null;
  const arrows = withArrows && !fullBleed;

  useLayoutEffect(() => {
    deck.update({ films, index, onSwipe, width, onUndo, canUndo, onTap, canTap });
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
        if (event.defaultPrevented) return;
        const target = event.target as HTMLElement | null;
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
        // Not while a sheet or dialog is open over the deck (the keys are its own then).
        if (typeof document !== "undefined" && document.querySelector('[aria-modal="true"]')) return;
        // Plain arrows only: with Alt, ⌘ or Ctrl they're the browser's (Back, Forward…).
        const plain = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
        if (event.key === "ArrowRight" && plain) deck.fling(true);
        else if (event.key === "ArrowLeft" && plain) deck.fling(false);
        else if (event.key.toLowerCase() === "z" && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
          event.preventDefault();
          deck.undo();
        }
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

  // With a tap handler the card is a button: TalkBack's double-tap ("activate") and, on the web, Enter or Space open the film.
  const tapProps: object | null = onTap
    ? {
        accessible: true,
        accessibilityRole: "button",
        accessibilityActions: [{ name: "activate" }],
        onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => {
          if (event.nativeEvent.actionName === "activate") deck.tap();
        },
        ...(WEB
          ? {
              onKeyDown: (event: { key: string; preventDefault: () => void }) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  deck.tap();
                }
              },
            }
          : null),
      }
    : null;
  const behind = films.slice(index + 1, index + 3);
  return (
    <View style={{ alignItems: "center", gap: spacing.lg }} testID={`${id}-deck`}>
      <View style={[styles.stage, { gap: (fine ? ARROW.fine : ARROW.touch).gap }]}>
        {arrows ? <SideArrow side="left" fine={fine} onPress={() => deck.fling(false)} disabled={!current} testID={`${id}-arrow-left`} /> : null}
        <View style={{ width, height, zIndex: 1 }}>
          {behind
            .map((film, i) => (
              <Animated.View
                key={film.id}
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, { transform: [{ translateY: (i + 1) * 10 }, { scale: i === 0 ? nextScale : 0.9 }] }]}
              >
                <FilmCard film={film} width={width} height={height} square={fullBleed} titleTestID={`${id}-card-title`} />
              </Animated.View>
            ))
            .reverse()}
          {current ? (
            <Animated.View
              key={current.id}
              {...deck.responder.panHandlers}
              testID={`${id}-card`}
              accessibilityLabel={onTap ? `${cardLabel(current)}, opens the film` : cardLabel(current)}
              {...tapProps}
              style={[
                StyleSheet.absoluteFill,
                { transform: [{ translateX: position.x }, { translateY: position.y }, { rotate }] },
                // "none": the browser doesn't scroll the page from the card either (see Deck.responder).
                WEB ? ({ cursor: "grab", userSelect: "none", touchAction: "none" } as object) : null,
              ]}
            >
              <FilmCard film={current} width={width} height={height} square={fullBleed} titleTestID={`${id}-card-title`} />
              <Animated.View pointerEvents="none" style={[styles.stamp, styles.stampYes, { opacity: yes, borderColor: colors.success }]}>
                <AppText variant="heading" color={colors.success}>
                  {labels.likeStamp}
                </AppText>
              </Animated.View>
              <Animated.View pointerEvents="none" style={[styles.stamp, styles.stampNo, { opacity: no, borderColor: colors.danger }]}>
                <AppText variant="heading" color={colors.danger}>
                  {labels.passStamp}
                </AppText>
              </Animated.View>
            </Animated.View>
          ) : null}
        </View>
        {arrows ? <SideArrow side="right" fine={fine} onPress={() => deck.fling(true)} disabled={!current} testID={`${id}-arrow-right`} /> : null}
      </View>
      <View style={styles.buttons}>
        {onUndo ? (
          <SwipeButton icon="undo" label="Undo the last swipe" tint={colors.textMuted} onPress={() => deck.undo()} disabled={!canUndo} small testID={`${id}-undo`} />
        ) : null}
        <SwipeButton icon="close" label={labels.pass} tint={colors.danger} onPress={() => deck.fling(false)} disabled={!current} testID={`${id}-pass`} />
        <SwipeButton icon={labels.likeIcon} label={labels.like} tint={colors.success} onPress={() => deck.fling(true)} disabled={!current} testID={`${id}-like`} />
        {onTrailer ? (
          <SwipeButton
            icon="play-circle-outline"
            label="Trailer"
            tint={colors.textMuted}
            onPress={() => current && onTrailer(current)}
            disabled={!current}
            small
            testID={`${id}-trailer`}
          />
        ) : onUndo ? (
          // Keeps the like and pass buttons centred under the card.
          <View style={styles.smallButton} />
        ) : null}
      </View>
      {WEB && showKeys ? (
        <AppText variant="caption" style={{ textAlign: "center" }}>
          {arrows ? "Drag the card, click the arrows, or use ← and →" : "Drag the card, or use ← and →"}
          {onUndo ? ". Ctrl+Z or ⌘Z undoes" : ""}
        </AppText>
      ) : null}
    </View>
  );
}

function cardLabel(film: RoundFilm) {
  return [film.title, film.year ? String(film.year) : null, formatRuntime(film.runtime), film.genres.join(", ")].filter(Boolean).join(", ");
}

/** A film's card: its poster, with the title and a few facts over the foot of it. Square, it runs edge to edge: no rounded corners, no frame. */
function FilmCard({ film, width, height, square, titleTestID }: { film: RoundFilm; width: number; height: number; square: boolean; titleTestID: string }) {
  const { colors } = useTheme();
  // TMDB's biggest poster short of the original: the card is up to 520 px wide, and on a phone the screen's whole
  // width (about 1,080 pixels on a Pixel 7), where a w500 one looks soft. The cards behind load the same size, so
  // the next card's poster is already there when it comes to the top.
  const poster = tmdbImage(film.posterPath, "w780");
  const meta = [film.year ? String(film.year) : null, formatRuntime(film.runtime), film.voteAverage ? `★ ${film.voteAverage.toFixed(1)}` : null].filter(Boolean).join("  ·  ");
  return (
    <View style={[styles.card, { width, height, backgroundColor: colors.posterFallback, borderColor: colors.border }, square && styles.square]}>
      {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
      <LinearGradient colors={["rgba(10,9,7,0)", "rgba(10,9,7,0.82)", "rgba(10,9,7,0.96)"]} locations={[0, 0.55, 1]} style={styles.shade} pointerEvents="none" />
      <View style={styles.info} pointerEvents="none">
        <AppText variant="title" color="#F6F0E4" numberOfLines={2} testID={titleTestID}>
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
function SideArrow({ side, fine, onPress, disabled, testID }: { side: "left" | "right"; fine: boolean; onPress: () => void; disabled: boolean; testID: string }) {
  const { colors } = useTheme();
  const arrow = fine ? ARROW.fine : ARROW.touch;
  const tint = side === "left" ? colors.danger : colors.success;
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
  small = false,
  testID,
}: {
  icon: IconName;
  label: string;
  tint: string;
  onPress: () => void;
  disabled: boolean;
  /** The undo button: smaller than like and pass. */
  small?: boolean;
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
        small ? [styles.button, styles.smallButton] : styles.button,
        { backgroundColor: colors.surface, borderColor: hovered ? tint : colors.border, opacity: disabled ? 0.4 : pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.94 : 1 }] },
      ]}
    >
      <MaterialIcons name={icon} size={small ? 22 : 30} color={tint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, justifyContent: "flex-end" },
  square: { borderRadius: 0, borderWidth: 0 },
  shade: { position: "absolute", left: 0, right: 0, bottom: 0, height: "62%" },
  info: { padding: spacing.lg, gap: 6 },
  stamp: { position: "absolute", top: 22, paddingHorizontal: 12, paddingVertical: 4, borderWidth: 3, borderRadius: 8, backgroundColor: "rgba(10,9,7,0.35)" },
  stampYes: { left: 18, transform: [{ rotate: "-12deg" }] },
  stampNo: { right: 18, transform: [{ rotate: "12deg" }] },
  buttons: { flexDirection: "row", gap: spacing.xl, justifyContent: "center", alignItems: "center" },
  stage: { flexDirection: "row", alignItems: "center" },
  arrow: { borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  button: { width: 68, height: 68, borderRadius: 34, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  smallButton: { width: 48, height: 48, borderRadius: 24 },
});
