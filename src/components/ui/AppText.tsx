import React from "react";
import { Text, type TextProps, type TextStyle } from "react-native";
import { useTheme } from "@/src/context/ThemeContext";
import { fonts } from "@/src/theme/fonts";

type Variant = "display" | "title" | "heading" | "subtitle" | "body" | "label" | "caption" | "muted" | "eyebrow";

const VARIANTS: Record<Variant, TextStyle> = {
  /** Page titles: editorial serif. */
  display: { fontFamily: fonts.display, fontSize: 40, lineHeight: 44, letterSpacing: -0.4 },
  /** Section and sheet titles. */
  title: { fontFamily: fonts.display, fontSize: 27, lineHeight: 31, letterSpacing: -0.2 },
  /** Film and list names in rows and cards. */
  heading: { fontFamily: fonts.display, fontSize: 21, lineHeight: 25 },
  subtitle: { fontFamily: fonts.sansSemiBold, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22 },
  label: { fontFamily: fonts.sansSemiBold, fontSize: 13, lineHeight: 18 },
  /** Metadata (years, runtimes, counts): typewriter. */
  caption: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 16, letterSpacing: 0.2 },
  muted: { fontFamily: fonts.sans, fontSize: 13, lineHeight: 19 },
  /** Small capitals above titles, like a film credit. */
  eyebrow: { fontFamily: fonts.mono, fontSize: 11, lineHeight: 14, letterSpacing: 1.8, textTransform: "uppercase" },
};

const SANS: Variant[] = ["subtitle", "body", "label", "muted"];

export interface AppTextProps extends TextProps {
  variant?: Variant;
  color?: string;
  strong?: boolean;
  center?: boolean;
}

export function AppText({ variant = "body", color, strong, center, style, ...rest }: AppTextProps) {
  const { colors } = useTheme();
  const base =
    variant === "display" || variant === "title" || variant === "heading"
      ? colors.textStrong
      : variant === "muted" || variant === "caption" || variant === "eyebrow"
        ? colors.textMuted
        : colors.text;
  return (
    <Text
      style={[
        VARIANTS[variant],
        { color: color ?? base },
        strong && (SANS.includes(variant) ? { fontFamily: fonts.sansSemiBold } : null),
        center && { textAlign: "center" },
        style,
      ]}
      {...rest}
    />
  );
}
