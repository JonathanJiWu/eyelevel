import React from "react";
import { type GestureResponderEvent, Linking, Platform, Pressable, type PressableProps, type StyleProp, Text, type TextStyle } from "react-native";
import { useTheme } from "@/src/context/ThemeContext";
import { fonts } from "@/src/theme/fonts";

type PressEvent = GestureResponderEvent | React.MouseEvent<HTMLAnchorElement, MouseEvent>;

/**
 * Whether a click on a web link should be handled by the app. A plain left
 * click navigates in place; ⌘/Ctrl/Shift/Alt clicks and other buttons are left
 * to the browser (new tab, new window, …).
 */
export function isPlainClick(e: PressEvent): boolean {
  const event = e as React.MouseEvent<HTMLAnchorElement, MouseEvent>;
  const modified = event.metaKey || event.altKey || event.ctrlKey || event.shiftKey;
  const leftClick = event.button == null || event.button === 0;
  return !modified && leftClick;
}

type LinkPressableProps = Omit<PressableProps, "onPress" | "role" | "accessibilityRole"> & {
  /** Where the link goes, as a path ("/movie/603"): the <a href> on the web. */
  href: string;
  /** Navigates in the app (on a plain click, and on native). */
  onPress: () => void;
};

/**
 * A pressable that is a real link on the web: an <a href> the browser can open
 * in a new tab and show on hover, while a plain click navigates in the app.
 * On native it is a pressable with the link role.
 */
export function LinkPressable({ href, onPress, style, ...rest }: LinkPressableProps) {
  const web = Platform.OS === "web";
  return (
    <Pressable
      {...rest}
      role="link"
      // react-native-web renders an <a href> when given `href`.
      {...(web ? ({ href } as object) : null)}
      onPress={(e) => {
        if (web) {
          if (!isPlainClick(e)) return;
          e.preventDefault();
        }
        onPress();
      }}
      style={(state) => [web ? { cursor: "pointer" } : null, typeof style === "function" ? style(state) : style]}
    />
  );
}

/**
 * A link inside a line of text (nest it in an AppText): it keeps the line's
 * style and wraps with it, underlined. A real <a href> on the web.
 */
export function TextLink({
  href,
  onPress,
  children,
  accessibilityLabel,
  testID,
  style,
  hoverUnderline,
}: {
  href: string;
  onPress: () => void;
  children: React.ReactNode;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<TextStyle>;
  /** Underlined only while hovered or focused (on the web; the page's styles do it), as names and titles in a feed are. */
  hoverUnderline?: boolean;
}) {
  const { colors } = useTheme();
  const web = Platform.OS === "web";
  return (
    <Text
      role="link"
      {...(web ? ({ href } as object) : null)}
      {...(web && hoverUnderline ? ({ dataSet: { hoverUnderline: "" } } as object) : null)}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      onPress={(e) => {
        if (web) {
          if (!isPlainClick(e)) return;
          e.preventDefault();
        }
        onPress();
      }}
      style={[{ textDecorationLine: hoverUnderline ? "none" : "underline", textDecorationColor: colors.textMuted }, web ? ({ cursor: "pointer" } as TextStyle) : null, style]}
    >
      {children}
    </Text>
  );
}

/**
 * An email address inside a line of text (nest it in an AppText), shown in
 * full and linked with mailto: to start an email to it. On the web a real
 * <a href> the browser opens itself; in the apps, the phone's email app.
 */
export function EmailLink({ address, testID }: { address: string; testID?: string }) {
  const { colors } = useTheme();
  const url = `mailto:${address}`;
  const web = Platform.OS === "web";
  return (
    <Text
      role="link"
      {...(web ? ({ href: url } as object) : null)}
      onPress={web ? undefined : () => void Linking.openURL(url)}
      testID={testID}
      style={{ color: colors.primary, fontFamily: fonts.sansSemiBold }}
    >
      {address}
    </Text>
  );
}
