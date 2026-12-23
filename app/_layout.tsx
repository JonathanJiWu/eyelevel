import { useFonts } from "expo-font";
import { AccountChecks } from "@/src/components/auth/AccountChecks";
import { UpdateNotice } from "@/src/components/UpdateNotice";
import { Stack, usePathname } from "expo-router";
import type { NativeStackHeaderProps } from "expo-router/native-stack";
import { StatusBar } from "expo-status-bar";
import React, { useEffect } from "react";
import { Platform } from "react-native";
import { SafeAreaProvider, type Metrics } from "react-native-safe-area-context";
import { AutoHideStackHeader, HeaderActions, Wordmark } from "@/src/components/AppChrome";
import { AutoHideBarsProvider } from "@/src/components/AutoHideBars";
import { RulesAgreementProvider } from "@/src/components/safety/RulesAgreement";
import { AuthProvider } from "@/src/context/AuthContext";
import { DiaryProvider } from "@/src/context/DiaryContext";
import { FeedbackProvider } from "@/src/context/FeedbackContext";
import { LibraryProvider } from "@/src/context/LibraryContext";
import { ReferenceDataProvider } from "@/src/context/ReferenceDataContext";
import { SaveMovieProvider } from "@/src/context/SaveMovieContext";
import { SocialProvider } from "@/src/context/SocialContext";
import { StreamingProvider } from "@/src/context/StreamingContext";
import { ThemeProvider, useTheme } from "@/src/context/ThemeContext";
import { useCollectSends } from "@/src/hooks/useCollectSends";
import { pageTitle } from "@/src/lib/pageMetadata";
import { FONT_ASSETS, ICON_FONTS, fonts } from "@/src/theme/fonts";

// On phones, the header of every page opened from the tabs slides away while
// scrolling down, like the tabs' (on the web; the native apps keep their
// platform header).
const AUTO_HIDE_HEADER = Platform.OS === "web" ? { header: (props: NativeStackHeaderProps) => <AutoHideStackHeader {...props} /> } : {};

/**
 * On the web, names the browser tab for the page on screen. The tab starts
 * with the title in the loaded page's HTML, which would otherwise stay as the
 * app moves to other pages (src/lib/pageMetadata.ts).
 */
function DocumentTitle() {
  const pathname = usePathname();
  useEffect(() => {
    document.title = pageTitle(pathname);
  }, [pathname]);
  return null;
}

/** Makes your copy of each collection someone finished from a list you sent (see useCollectSends). */
function CollectSends() {
  useCollectSends();
  return null;
}

function ThemedStack() {
  const { colors, isDark } = useTheme();
  return (
    <>
      <StatusBar style={isDark ? "light" : "dark"} />
      {Platform.OS === "web" ? <DocumentTitle /> : null}
      <AutoHideBarsProvider>
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.textStrong,
            headerTitleStyle: { fontFamily: fonts.display, fontSize: 23 },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: colors.background },
            // Every page shows the wordmark (a link to Discover), so a page
            // opened straight from a shared link has a way in; each page has its
            // own heading. (DocumentTitle names the browser tab.)
            headerTitle: () => <Wordmark />,
            headerBackButtonDisplayMode: "minimal",
            headerRight: () => <HeaderActions />,
            ...AUTO_HIDE_HEADER,
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: "eyelevel" }} />
          {/* Your profile: opened from the top bar's picture, over the page you were on. */}
          <Stack.Screen name="profile" options={{ title: "Profile" }} />
          <Stack.Screen name="movie/[id]" options={{ title: "Movie" }} />
          <Stack.Screen name="list/[id]" options={{ title: "Watchlist" }} />
          <Stack.Screen name="user/[uid]" options={{ title: "Profile" }} />
          <Stack.Screen name="invite/[uid]" options={{ title: "Invitation" }} />
          <Stack.Screen name="log/[uid]/[id]" options={{ title: "Diary entry" }} />
          <Stack.Screen name="diary/[uid]" options={{ title: "Diary" }} />
          <Stack.Screen name="import" options={{ title: "Import" }} />
          <Stack.Screen name="shared/[uid]/[listId]" options={{ title: "Shared list" }} />
          <Stack.Screen name="compare" options={{ title: "Watch together" }} />
          <Stack.Screen name="swipe/index" options={{ title: "Swipe together" }} />
          <Stack.Screen name="swipe/[code]" options={{ title: "Swipe together" }} />
          <Stack.Screen name="pick/[code]" options={{ title: "Sent list" }} />
          <Stack.Screen name="editors-choice/index" options={{ title: "Editor’s Choice" }} />
          <Stack.Screen name="editors-choice/[slug]" options={{ title: "Editor’s Choice" }} />
          <Stack.Screen name="editor/index" options={{ title: "Editor’s desk" }} />
          <Stack.Screen name="editor/[slug]" options={{ title: "Edit list" }} />
          <Stack.Screen name="reports" options={{ title: "Reports" }} />
          <Stack.Screen name="login" options={{ title: "Sign in" }} />
          <Stack.Screen name="register" options={{ title: "Create account" }} />
          <Stack.Screen name="forgot-password" options={{ title: "Reset password" }} />
          <Stack.Screen name="privacy" options={{ title: "Privacy" }} />
          <Stack.Screen name="rules" options={{ title: "Community rules" }} />
          <Stack.Screen name="+not-found" options={{ title: "Not found" }} />
        </Stack>
      </AutoHideBarsProvider>
    </>
  );
}

// The server has no window: give react-navigation the same frame during
// static rendering and the first client render (it re-measures after mount),
// otherwise header layout differs and React hydration fails.
const WEB_INITIAL_METRICS: Metrics = {
  frame: { x: 0, y: 0, width: 1024, height: 768 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

export default function RootLayout() {
  // Load the icon and text fonts during static rendering too: the server then
  // embeds their @font-face rules in the HTML, so the first client render
  // matches (otherwise hydration fails for icons in lazily hydrated screens).
  // On the web rendering is not blocked while they load; native apps wait so
  // text never flashes in a fallback face.
  const [fontsLoaded, fontError] = useFonts({ ...ICON_FONTS, ...FONT_ASSETS });
  if (Platform.OS !== "web" && !fontsLoaded && !fontError) return null;
  return (
    <SafeAreaProvider initialMetrics={Platform.OS === "web" ? WEB_INITIAL_METRICS : undefined}>
      <ThemeProvider>
        <FeedbackProvider>
          <ReferenceDataProvider>
            <AuthProvider>
              <StreamingProvider>
                <LibraryProvider>
                  <SocialProvider>
                    <SaveMovieProvider>
                      <RulesAgreementProvider>
                        <DiaryProvider>
                          <ThemedStack />
                          <CollectSends />
                          <AccountChecks />
                          <UpdateNotice />
                        </DiaryProvider>
                      </RulesAgreementProvider>
                    </SaveMovieProvider>
                  </SocialProvider>
                </LibraryProvider>
              </StreamingProvider>
            </AuthProvider>
          </ReferenceDataProvider>
        </FeedbackProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
