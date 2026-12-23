import MaterialIcons from "@/src/components/ui/icons";
import React from "react";
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "@/src/context/ThemeContext";
import { radius, spacing, type Palette } from "@/src/theme/colors";
import { AppText } from "./AppText";
import { useFrozenLook } from "./FrozenLook";
import { legacyButtonLook, type LegacyVariant } from "./legacyLook";

export type IconName = React.ComponentProps<typeof MaterialIcons>["name"];

/**
 * The button set: Main (filled; one per screen), Secondary (an edge) and Quiet
 * (words only). The names from before the declutter draw the same looks:
 * primary is Main, outline is Secondary, ghost is Quiet, and danger is Main in
 * the danger tone. Inside FrozenLook every name draws its pre-declutter look.
 */
type Variant = "main" | "secondary" | "quiet" | "primary" | "outline" | "ghost" | "danger";
type Look = "main" | "secondary" | "quiet";

const LOOKS: Record<Variant, Look> = { main: "main", primary: "main", danger: "main", secondary: "secondary", outline: "secondary", quiet: "quiet", ghost: "quiet" };
/** What each name drew before the declutter, for the frozen regions. */
const LEGACY: Record<Variant, LegacyVariant> = { main: "primary", primary: "primary", danger: "danger", secondary: "secondary", outline: "outline", quiet: "ghost", ghost: "ghost" };

export interface ButtonProps extends Omit<PressableProps, "style" | "children"> {
  title: string;
  variant?: Variant;
  /** "danger" for what deletes or removes: Main in a darker red, Secondary and Quiet in red. */
  tone?: "default" | "danger";
  /** @deprecated Buttons have one size now (Main 48, Secondary and Quiet 44). It's read only inside FrozenLook, which keeps the old sizes. */
  size?: "sm" | "md" | "lg";
  icon?: IconName;
  loading?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Main 48 high, Secondary and Quiet 44: their touch target is their box (the web ignores hitSlop). */
function buttonLook(colors: Palette, look: Look, danger: boolean) {
  const shared = { borderWidth: 0, border: "transparent", iconSize: 18, text: "subtitle" as const };
  if (look === "main") {
    return {
      ...shared,
      height: 48,
      paddingHorizontal: 20, // spacing-ok: Main's own padding, from the spec's button set
      bg: danger ? colors.dangerStrong : colors.primary,
      fg: danger ? "#FFFFFF" : colors.primaryText,
      fontSize: 16,
    };
  }
  if (look === "secondary") {
    const edge = danger ? colors.danger : colors.borderStrong;
    return { ...shared, height: 44, paddingHorizontal: spacing.lg, borderWidth: 1, border: edge, bg: "transparent", fg: danger ? colors.danger : colors.textStrong, fontSize: 15 };
  }
  return { ...shared, height: 44, paddingHorizontal: spacing.md, bg: "transparent", fg: danger ? colors.danger : colors.primary, fontSize: 15 };
}

export function Button({
  title,
  variant = "primary",
  tone = "default",
  size = "md",
  icon,
  loading,
  disabled,
  fullWidth,
  style,
  ...rest
}: ButtonProps) {
  const { colors } = useTheme();
  const danger = tone === "danger" || variant === "danger";
  // In a frozen region, the look the name had, at its size (Main in the danger tone was "danger").
  const look = useFrozenLook()
    ? legacyButtonLook(colors, danger && LOOKS[variant] === "main" ? "danger" : LEGACY[variant], size)
    : buttonLook(colors, LOOKS[variant], danger);
  const isDisabled = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      aria-disabled={!!isDisabled}
      aria-busy={!!loading}
      disabled={isDisabled}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.base,
        {
          height: look.height,
          paddingHorizontal: look.paddingHorizontal,
          borderWidth: look.borderWidth,
          backgroundColor: look.bg,
          borderColor: look.border,
          opacity: isDisabled ? 0.55 : pressed ? 0.85 : hovered ? 0.92 : 1,
        },
        fullWidth && { alignSelf: "stretch" },
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator size="small" color={look.fg} />
      ) : (
        <View style={styles.row}>
          {icon ? <MaterialIcons name={icon} size={look.iconSize} color={look.fg} /> : null}
          <AppText variant={look.text} color={look.fg} style={{ fontSize: look.fontSize }}>
            {title}
          </AppText>
        </View>
      )}
    </Pressable>
  );
}

/**
 * A button that opens a page on another site: on the web a real link that
 * opens in a new tab, and in the apps the phone's browser. `onOpen` runs too,
 * as it opens (on the web alongside the link).
 */
export function ExternalLinkButton({ url, onOpen, ...props }: Omit<ButtonProps, "onPress"> & { url: string; onOpen?: () => void }) {
  const web = Platform.OS === "web";
  return (
    <Button
      {...props}
      accessibilityRole="link"
      {...(web ? ({ href: url, hrefAttrs: { target: "_blank", rel: "noopener noreferrer" } } as object) : null)}
      onPress={
        web
          ? onOpen
          : () => {
              void Linking.openURL(url);
              onOpen?.();
            }
      }
    />
  );
}

export interface IconButtonProps extends Omit<PressableProps, "style" | "children"> {
  icon: IconName;
  label: string;
  size?: number;
  color?: string;
  background?: string;
  style?: StyleProp<ViewStyle>;
}

/** A 44 px square at least (a bigger icon gets a bigger box), round, with the icon in `text`. */
export function IconButton({ icon, label, size = 22, color, background, style, disabled, ...rest }: IconButtonProps) {
  const { colors } = useTheme();
  const box = Math.max(44, size + 16);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      disabled={disabled}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.icon,
        { width: box, height: box, backgroundColor: background ?? (hovered ? colors.primarySoft : "transparent") },
        { opacity: disabled ? 0.4 : pressed ? 0.7 : 1 },
        style,
      ]}
      {...rest}
    >
      <MaterialIcons name={icon} size={size} color={color ?? colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  icon: { alignItems: "center", justifyContent: "center", borderRadius: radius.pill },
});
