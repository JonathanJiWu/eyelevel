import { usePathname, useRouter } from "expo-router";
import type { NativeStackHeaderProps } from "expo-router/native-stack";
import { getHeaderTitle, Header, HeaderBackButton } from "expo-router/react-navigation";
import React from "react";
import { Platform, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AutoHideBar } from "@/src/components/AutoHideBars";
import { AppText } from "@/src/components/ui/AppText";
import { Avatar } from "@/src/components/ui/Avatar";
import { Button, IconButton, type IconName } from "@/src/components/ui/Button";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { EmptyState, LoadingState, Notice } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { useTheme } from "@/src/context/ThemeContext";
import { requestDiscoverReset, useTabNavigation } from "@/src/lib/navigation";
import { spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";

/**
 * The "eyelevel" wordmark at the top of every page: a link to Discover, which
 * starts over (no search, no filters, back at the top) like a front page.
 */
export function Wordmark() {
  const { showTab } = useTabNavigation();
  const { colors } = useTheme();
  return (
    <LinkPressable
      href="/"
      accessibilityLabel="eyelevel home"
      onPress={() => {
        showTab("/");
        requestDiscoverReset();
      }}
      testID="header-home"
      style={styles.home}
    >
      <AppText style={[styles.wordmark, { color: colors.textStrong }]}>
        eye<AppText style={[styles.wordmark, { color: colors.primary }]}>level</AppText>
      </AppText>
    </LinkPressable>
  );
}

const BAR_HEIGHT = 64;
/** How tall the tab screens' title bar (TabHeader) is under the status bar, the hairline under it included. */
export const TAB_HEADER_HEIGHT = BAR_HEIGHT + StyleSheet.hairlineWidth;

/** About 80% opaque: the alpha digits of a #RRGGBBAA colour (the palette's colours are #RRGGBB). */
const FLOATING_OPACITY = "CC";
/** What's behind a floating title bar is blurred (on the web). */
const BLUR = Platform.OS === "web" ? ({ backdropFilter: "blur(12px)" } as object) : null;

/**
 * Header for the tab screens. Rendered by us (instead of react-navigation's
 * Header) because that one sizes itself from a window measurement taken at
 * module load, which differs between static rendering and the browser and
 * breaks hydration. On phones it slides away while scrolling down.
 *
 * `floating` (Discover's cards): it floats over the page instead of taking
 * room, on the theme's background let through (blurred on the web). The page
 * leaves it room at the top (TAB_HEADER_HEIGHT and the status bar), so at rest
 * nothing is hidden, and what scrolls up passes under it.
 */
export function TabHeader({ floating = false }: { floating?: boolean }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        { paddingTop: insets.top, backgroundColor: colors.background },
        floating && [styles.floating, { backgroundColor: `${colors.background}${FLOATING_OPACITY}` }, BLUR],
      ]}
      {...({ role: "banner" } as object)}
    >
      <AutoHideBar
        style={{
          // Floating, the bar is see-through: the banner's background shows through it, once.
          backgroundColor: floating ? "transparent" : colors.background,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
        }}
      >
        <View style={styles.tabHeader}>
          <Wordmark />
          <View style={{ flex: 1 }} />
          <HeaderActions />
        </View>
      </AutoHideBar>
    </View>
  );
}

/**
 * The standard header of a page opened from the tabs (back button, the
 * wordmark and HeaderActions, as the stack's options set them), in a bar that
 * slides away on phones while the page scrolls down.
 */
export function AutoHideStackHeader({ back, options, route }: NativeStackHeaderProps) {
  return (
    <AutoHideBar>
      <Header
        back={back}
        // Its back button, 44 × 44: the box is the target (the web ignores hitSlop; react-navigation draws 30 × 30).
        headerLeft={back ? (props) => <HeaderBackButton {...props} style={styles.back} /> : undefined}
        title={getHeaderTitle(options, route.name)}
        headerTitle={options.headerTitle as React.ComponentProps<typeof Header>["headerTitle"]}
        headerBackButtonDisplayMode={options.headerBackButtonDisplayMode}
        headerRight={options.headerRight}
        headerStyle={options.headerStyle}
        headerTintColor={options.headerTintColor}
        headerTitleStyle={options.headerTitleStyle}
        headerShadowVisible={options.headerShadowVisible}
      />
    </AutoHideBar>
  );
}

const AUTH_ROUTES = ["/login", "/register", "/forgot-password"];

/**
 * Header right side: theme toggle + account shortcut. Your picture opens your
 * profile as a page over this one (Back returns here); on the profile it adds
 * nothing to go back through.
 */
export function HeaderActions() {
  const { isDark, toggle } = useTheme();
  const { user, profile, initializing } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  return (
    <View style={styles.actions}>
      <IconButton
        icon={isDark ? "light-mode" : "dark-mode"}
        label={isDark ? "Switch to light mode" : "Switch to dark mode"}
        onPress={toggle}
        testID="theme-toggle"
      />
      {initializing || (!user && AUTH_ROUTES.includes(pathname)) ? null : user ? (
        <LinkPressable
          href="/profile"
          accessibilityLabel="Your profile"
          onPress={() => pathname !== "/profile" && router.push("/profile")}
          testID="header-profile"
          style={styles.profile}
        >
          <Avatar name={profile?.displayName ?? user.email ?? "You"} color={profile?.avatarColor} size={32} />
        </LinkPressable>
      ) : (
        <Button
          title="Sign in"
          // Secondary: a page that needs an account has its own sign-in button as its one Main.
          variant="secondary"
          onPress={() => router.push({ pathname: "/login", params: pathname && pathname !== "/login" ? { redirect: pathname } : {} })}
          testID="header-sign-in"
        />
      )}
    </View>
  );
}

/**
 * Wraps signed-in-only content. Shows a friendly prompt when signed out and
 * a loading/error state while the account is being prepared.
 */
export function RequireAccount({
  children,
  icon = "lock",
  title,
  message,
  signedOut,
}: {
  children: React.ReactNode;
  icon?: IconName;
  title: string;
  /** One line, about 50 characters at most. */
  message: string;
  /** Shown instead of the standard sign-in prompt when signed out. */
  signedOut?: React.ReactNode;
}) {
  const { configured, initializing, user, accountReady, accountError, retrySetup } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  if (!configured) {
    return (
      <EmptyState
        icon="cloud-off"
        title="Accounts aren't configured"
        message="This deployment is missing its Firebase configuration, so sign-in and saved data are unavailable. Movie browsing still works."
      />
    );
  }
  if (initializing) return <LoadingState />;
  if (!user && signedOut) return <>{signedOut}</>;
  if (!user) {
    return (
      <EmptyState
        icon={icon}
        title={title}
        message={message}
        actionLabel="Sign in or create an account"
        onAction={() => router.push({ pathname: "/login", params: { redirect: pathname } })}
        testID="sign-in-prompt"
      />
    );
  }
  if (accountError) {
    return (
      <View style={{ padding: 24, gap: 12 }}>
        <Notice tone="danger">{accountError}</Notice>
        <Button title="Try again" onPress={retrySetup} />
      </View>
    );
  }
  if (!accountReady) return <LoadingState label="Setting up your account…" />;
  return <>{children}</>;
}

const styles = StyleSheet.create({
  wordmark: { fontFamily: fonts.displayItalic, fontSize: 30, lineHeight: 34, letterSpacing: -0.4 },
  // A 44 px target, inside the 64 px bar.
  home: { minHeight: 44, justifyContent: "center" },
  actions: { flexDirection: "row", alignItems: "center", gap: 4, marginRight: 12 },
  back: { minWidth: 44, minHeight: 44, justifyContent: "center", marginVertical: 0, marginHorizontal: spacing.xs },
  // A 44 px target around the 32 px picture.
  profile: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  tabHeader: { height: BAR_HEIGHT, flexDirection: "row", alignItems: "center", paddingLeft: 16 },
  floating: { position: "absolute", top: 0, left: 0, right: 0 },
});
