import MaterialIcons from "@/src/components/ui/icons";
import { Tabs } from "expo-router/tabs";
import React from "react";
import type { ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TabHeader } from "@/src/components/AppChrome";
import { TabBarButton } from "@/src/components/TabBarButton";
import { useSocial } from "@/src/context/SocialContext";
import { useTheme } from "@/src/context/ThemeContext";
import { useResponsive } from "@/src/hooks/useResponsive";
import { fonts } from "@/src/theme/fonts";

type IconName = React.ComponentProps<typeof MaterialIcons>["name"];

function TabIcon({ name, color, size }: { name: IconName; color: ColorValue; size: number }) {
  // The tab bar passes the tint colors set below (always strings).
  return <MaterialIcons name={name} size={size} color={typeof color === "number" || color == null ? undefined : color} />;
}

export default function TabLayout() {
  const { colors } = useTheme();
  const { incoming } = useSocial();
  const pending = incoming.length;
  const insets = useSafeAreaInsets();
  const { isPhone } = useResponsive();
  return (
    <Tabs
      screenOptions={{
        // Discover's cards set headerTransparent: the title bar floats over them.
        header: (props) => <TabHeader floating={props.options.headerTransparent} />,
        sceneStyle: { backgroundColor: colors.background },
        tabBarStyle: {
          backgroundColor: colors.tabBar,
          borderTopColor: colors.border,
          height: 64 + insets.bottom,
          paddingTop: 4,
          paddingBottom: 4 + insets.bottom,
        },
        tabBarActiveTintColor: colors.tabActive,
        tabBarInactiveTintColor: colors.tabInactive,
        tabBarLabelStyle: { fontFamily: fonts.mono, fontSize: 11, lineHeight: 16, letterSpacing: 1.2, textTransform: "uppercase" },
        // A fixed label position keeps server-rendered HTML identical to the
        // first client render (the default depends on window width).
        tabBarLabelPosition: "below-icon",
        // Tab links point at the tab itself, without the current query string,
        // so statically rendered HTML and the browser agree on the href.
        tabBarButton: (props) => <TabBarButton {...props} />,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Discover",
          // Discover opens on its cards, with the title bar floating over them (the
          // page keeps this up to date): so it is in the statically rendered HTML too.
          headerTransparent: true,
          tabBarButtonTestID: "tab-discover",
          tabBarIcon: (props) => <TabIcon name="explore" {...props} />,
        }}
      />
      <Tabs.Screen
        name="together"
        options={{
          title: "Watch together",
          // Five tabs leave little room on phones.
          tabBarLabel: isPhone ? "Together" : "Watch together",
          tabBarButtonTestID: "tab-together",
          tabBarAccessibilityLabel: "Watch together",
          tabBarIcon: (props) => <TabIcon name="join-inner" {...props} />,
        }}
      />
      <Tabs.Screen
        name="lists"
        options={{
          title: "My Lists",
          tabBarButtonTestID: "tab-lists",
          tabBarIcon: (props) => <TabIcon name="movie" {...props} />,
        }}
      />
      <Tabs.Screen
        name="friends"
        options={{
          title: "Friends",
          tabBarButtonTestID: "tab-friends",
          tabBarIcon: (props) => <TabIcon name="group" {...props} />,
          tabBarBadge: pending > 0 ? pending : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.danger, color: "#FFFFFF", fontFamily: fonts.sansSemiBold },
          tabBarAccessibilityLabel: pending > 0 ? `Friends, ${pending} pending friend request${pending === 1 ? "" : "s"}` : "Friends",
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarButtonTestID: "tab-profile",
          tabBarIcon: (props) => <TabIcon name="person" {...props} />,
        }}
      />
    </Tabs>
  );
}
