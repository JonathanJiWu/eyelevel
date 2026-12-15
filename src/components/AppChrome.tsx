import { usePathname, useRouter } from "expo-router";
import type { NativeStackHeaderProps } from "expo-router/native-stack";
import { getHeaderTitle, Header } from "expo-router/react-navigation";
import React from "react";
import { StyleSheet, View } from "react-native";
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
    >
      <AppText style={[styles.wordmark, { color: colors.textStrong }]}>
        eye<AppText style={[styles.wordmark, { color: colors.primary }]}>level</AppText>
      </AppText>
    </LinkPressable>
  );
}

/**
 * Header for the tab screens. Rendered by us (instead of react-navigation's
 * Header) because that one sizes itself from a window measurement taken at
 * module load, which differs between static rendering and the browser and
 * breaks hydration. On phones it slides away while scrolling down.
 */
export function TabHeader() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top, backgroundColor: colors.background }} {...({ role: "banner" } as object)}>
      <AutoHideBar style={{ backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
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

/** Header right side: theme toggle + account shortcut. */
export function HeaderActions() {
  const { isDark, toggle } = useTheme();
  const { user, profile, initializing } = useAuth();
  const router = useRouter();
  const { showTab } = useTabNavigation();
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
        <LinkPressable href="/profile" accessibilityLabel="Your profile" onPress={() => showTab("/profile")} testID="header-profile" style={{ marginLeft: 4 }}>
          <Avatar name={profile?.displayName ?? user.email ?? "You"} color={profile?.avatarColor} size={32} />
        </LinkPressable>
      ) : (
        <Button
          title="Sign in"
          size="sm"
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
  actions: { flexDirection: "row", alignItems: "center", gap: 4, marginRight: 12 },
  tabHeader: { height: 64, flexDirection: "row", alignItems: "center", paddingLeft: 16 },
});
