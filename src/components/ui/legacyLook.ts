/**
 * Button's and Chip's looks from before the declutter, verbatim, for the
 * frozen regions: read only inside <FrozenLook> (FrozenLook.tsx). They keep
 * their old values on purpose, off the spacing scale too: the frozen guard
 * compares those regions with shots of the old build, pixel by pixel.
 */
import { StyleSheet } from "react-native";
import { radius, type Palette } from "@/src/theme/colors";

/** Button's variants before the declutter. */
export type LegacyVariant = "primary" | "secondary" | "ghost" | "danger" | "outline";
export type LegacySize = "sm" | "md" | "lg";

/** Button, for a variant and size. */
export function legacyButtonLook(colors: Palette, variant: LegacyVariant, size: LegacySize) {
  const palette: Record<LegacyVariant, { bg: string; fg: string; border: string }> = {
    primary: { bg: colors.primary, fg: colors.primaryText, border: colors.primary },
    secondary: { bg: colors.surfaceAlt, fg: colors.textStrong, border: colors.surfaceAlt },
    ghost: { bg: "transparent", fg: colors.primary, border: "transparent" },
    outline: { bg: "transparent", fg: colors.text, border: colors.border },
    danger: { bg: colors.danger, fg: "#FFFFFF", border: colors.danger },
  };
  return {
    ...palette[variant],
    height: size === "sm" ? 34 : size === "lg" ? 50 : 42,
    paddingHorizontal: size === "sm" ? 12 : 18,
    borderWidth: 1,
    iconSize: size === "sm" ? 16 : 18,
    text: size === "sm" ? ("label" as const) : ("subtitle" as const),
    fontSize: size === "sm" ? 13 : 15,
  };
}

/** Chip: selected, excluded (a filter that removes matches), or neither, and hovered. */
export function legacyChipLook(colors: Palette, { selected, excluded }: { selected?: boolean; excluded: boolean }) {
  return {
    style: legacyStyles.chip,
    fg: excluded ? colors.danger : selected ? colors.primaryText : colors.text,
    background: (hovered?: boolean) => (excluded ? colors.dangerSoft : selected ? colors.primary : hovered ? colors.surfaceAlt : "transparent"),
    border: excluded ? colors.danger : selected ? colors.primary : colors.border,
    iconSize: 14,
  };
}

const legacyStyles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
});
