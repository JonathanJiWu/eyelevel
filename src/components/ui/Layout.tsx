import MaterialIcons from "@/src/components/ui/icons";
import { useRouter, useScrollToTop } from "expo-router";
import React, { isValidElement, useId, useRef } from "react";
import { Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View, type ScrollViewInstance, type StyleProp, type ViewStyle } from "react-native";
import { BARS_SCROLL_THROTTLE, useHideBarsOnScroll } from "@/src/components/AutoHideBars";
import { useTheme } from "@/src/context/ThemeContext";
import { MAX_CONTENT_WIDTH, radius, spacing } from "@/src/theme/colors";
import { shadow } from "@/src/theme/shadow";
import { AppText } from "./AppText";
import { LinkPressable } from "./LinkPressable";

/**
 * Centered content column (keeps desktop layouts readable): up to 1200 px, 760
 * (`column`) or 640 (`narrow`), with the page's edge: 16 at every width (the
 * server draws before it knows the width, so a width-based edge would jump
 * after load). `edge` sets another. Its inner width at full width is
 * useResponsive().pageWidth.
 */
export function Container({
  children,
  style,
  narrow,
  column,
  edge,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  narrow?: boolean;
  column?: boolean;
  edge?: number;
}) {
  return (
    <View style={[styles.container, { maxWidth: narrow ? 640 : column ? 760 : MAX_CONTENT_WIDTH, paddingHorizontal: edge ?? spacing.lg }, style]}>
      {children}
    </View>
  );
}

export function ScrollScreen({
  children,
  narrow,
  column,
  refreshing,
  onRefresh,
  contentStyle,
  testID,
}: {
  children: React.ReactNode;
  narrow?: boolean;
  column?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { colors } = useTheme();
  const onScroll = useHideBarsOnScroll();
  // On a tab, tapping the tab again scrolls back to the top.
  const scrollRef = useRef<ScrollViewInstance>(null);
  useScrollToTop(scrollRef);
  return (
    <ScrollView
      ref={scrollRef}
      testID={testID}
      onScroll={onScroll}
      scrollEventThrottle={onScroll ? BARS_SCROLL_THROTTLE : undefined}
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[{ paddingVertical: spacing.lg, flexGrow: 1 }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} /> : undefined}
    >
      <Container narrow={narrow} column={column}>
        {children}
      </Container>
    </ScrollView>
  );
}

/** The one card: a surface with a 1 px edge, radius 8, padding 16, no shadow. Never a card in a card. */
export function Card({ children, style, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, style]}>
      {children}
    </View>
  );
}

/** Things in a list, as rows in one card (Row): no padding above and below, a hairline between them. */
export function RowCard({ children, testID }: { children: React.ReactNode; testID?: string }) {
  const { colors } = useTheme();
  const rows = React.Children.toArray(children);
  return (
    <Card testID={testID} style={styles.rowCard}>
      {rows.map((row, i) => (
        <React.Fragment key={isValidElement(row) && row.key != null ? row.key : i}>
          {i ? <View style={[styles.hairline, { backgroundColor: colors.border }]} /> : null}
          {row}
        </React.Fragment>
      ))}
    </Card>
  );
}

/**
 * A row of a RowCard, at least 56 high: a title with a muted line under it,
 * between what's `left` and `right` of it, and a chevron when it opens
 * something. With `onPress` or `href` the whole row is pressable; with `href`
 * it's a real link on the web.
 */
export function Row({
  title,
  subtitle,
  subtitleTestID,
  left,
  right,
  onPress,
  href,
  chevron,
  expanded,
  testID,
  accessibilityLabel,
  accessibilityRole,
}: {
  title: string;
  subtitle?: string;
  subtitleTestID?: string;
  left?: React.ReactNode;
  right?: React.ReactNode;
  onPress?: () => void;
  href?: string;
  chevron?: boolean;
  /** For a row that opens its content in place: whether it is open. Draws a down or up chevron and says so to screen readers. */
  expanded?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityRole?: "button" | "link";
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const content = (
    <>
      {left}
      <View style={styles.rowText}>
        <AppText variant="subtitle" style={styles.rowTitle}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="muted" testID={subtitleTestID}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right}
      {expanded !== undefined ? <MaterialIcons name="expand-less" size={24} color={colors.textMuted} style={expanded ? undefined : { transform: [{ rotate: "180deg" }] }} aria-hidden /> : null}
      {chevron ? <MaterialIcons name="chevron-right" size={22} color={colors.textMuted} /> : null}
    </>
  );
  const pressedStyle = ({ pressed }: { pressed: boolean }) => [styles.row, { opacity: pressed ? 0.7 : 1 }];
  if (href) {
    return (
      <LinkPressable href={href} onPress={onPress ?? (() => router.push(href as never))} testID={testID} accessibilityLabel={accessibilityLabel} style={pressedStyle}>
        {content}
      </LinkPressable>
    );
  }
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole={accessibilityRole ?? "button"}
        accessibilityLabel={accessibilityLabel}
        {...(expanded !== undefined ? { "aria-expanded": expanded } : null)}
        testID={testID}
        style={pressedStyle}
      >
        {content}
      </Pressable>
    );
  }
  return (
    <View testID={testID} accessibilityLabel={accessibilityLabel} style={styles.row}>
      {content}
    </View>
  );
}

/** A page's title, once per page and with nothing over it: display 36/40 at every width. */
export function PageTitle({ children, testID }: { children: React.ReactNode; testID?: string }) {
  return (
    <AppText variant="display" accessibilityRole="header" testID={testID} style={styles.pageTitle}>
      {children}
    </AppText>
  );
}

/** A section's heading: serif 24/28, an optional muted line under it, and an action on the right. */
export function SectionHeader({
  title,
  subtitle,
  subtitleTestID,
  action,
  testID,
}: {
  title: string;
  subtitle?: string;
  subtitleTestID?: string;
  action?: React.ReactNode;
  testID?: string;
}) {
  return (
    <View style={styles.sectionHeader} testID={testID}>
      <View style={{ flex: 1 }}>
        <AppText variant="title" accessibilityRole="header" style={styles.sectionTitle}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="muted" testID={subtitleTestID}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {action}
    </View>
  );
}

/** A group's name inside a sheet or a form: 13/18 semibold sans, muted. */
export function GroupLabel({ children, testID }: { children: React.ReactNode; testID?: string }) {
  const { colors } = useTheme();
  return (
    <AppText variant="label" color={colors.textMuted} accessibilityRole="header" testID={testID}>
      {children}
    </AppText>
  );
}

/**
 * A setting that's on or off: the whole row is the switch, at least 48 high
 * (a switch alone is 40 × 20, and the web ignores hitSlop). It's named by its
 * label and described by its description; Space or Enter toggles it (once
 * per press: a held key's repeats don't), and a screen reader says it's a
 * switch and whether it's on.
 */
export function ToggleRow({
  label,
  description,
  value,
  onValueChange,
  disabled,
  testID,
}: {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  testID?: string;
}) {
  const { colors } = useTheme();
  const descriptionId = useId();
  const toggle = () => {
    if (!disabled) onValueChange(!value);
  };
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      aria-checked={value}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={toggle}
      // react-native-web presses on Enter, but on Space only for buttons: a switch toggles on Space too.
      {...(Platform.OS === "web"
        ? ({
            "aria-describedby": description ? descriptionId : undefined,
            onKeyDown: (e: { key: string; repeat?: boolean; preventDefault: () => void }) => {
              if (e.key !== " ") return;
              e.preventDefault();
              // Held down, the key repeats: one flip per press.
              if (!e.repeat) toggle();
            },
          } as object)
        : null)}
      testID={testID}
      style={({ pressed }: { pressed: boolean }) => [styles.toggleRow, { opacity: disabled ? 0.55 : pressed ? 0.85 : 1 }]}
    >
      <View style={styles.toggleText}>
        <AppText variant="subtitle" style={{ fontSize: 15 }}>
          {label}
        </AppText>
        {description ? (
          <AppText variant="muted" nativeID={descriptionId}>
            {description}
          </AppText>
        ) : null}
      </View>
      {/* The switch's look: off, its track is a control's edge (3:1 on the page); on, primary. */}
      <View aria-hidden importantForAccessibility="no-hide-descendants" style={styles.switch}>
        <View style={[styles.track, { backgroundColor: value ? colors.primary : colors.borderStrong }]} />
        <View style={[styles.thumb, value ? styles.thumbOn : null]} />
      </View>
    </Pressable>
  );
}

export function Divider() {
  const { colors } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: spacing.sm }} />;
}

const styles = StyleSheet.create({
  container: { width: "100%", alignSelf: "center" },
  card: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.lg },
  rowCard: { paddingVertical: 0 },
  hairline: { height: StyleSheet.hairlineWidth },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56, paddingVertical: spacing.md },
  rowText: { flex: 1, gap: spacing.xs },
  rowTitle: { fontSize: 15 },
  pageTitle: { fontSize: 36, lineHeight: 40 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.md },
  sectionTitle: { fontSize: 24, lineHeight: 28 },
  toggleRow: { flexDirection: "row", alignItems: "center", minHeight: 48, paddingVertical: spacing.md },
  toggleText: { flex: 1, paddingRight: spacing.md },
  // As react-native-web drew Switch: a 40 × 20 box, a 14 px track and a 20 px white thumb.
  switch: { width: 40, height: 20, justifyContent: "center" },
  track: { height: 14, borderRadius: 7 },
  thumb: { position: "absolute", left: 0, width: 20, height: 20, borderRadius: 10, backgroundColor: "#FFFFFF", ...shadow("sm") },
  thumbOn: { left: 20 },
});
