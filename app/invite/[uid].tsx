import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { PageTitle, ScrollScreen } from "@/src/components/ui/Layout";
import { EmptyState, LoadingState } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { isUserId } from "@/src/lib/invite";
import { spacing } from "@/src/theme/colors";

/**
 * Where invite links lead (/invite/<uid>, from Friends → Add friends → Invite link).
 * Signed in, it opens the profile of whoever sent the link, to add them as a
 * friend. Signed out, it welcomes the visitor and brings them back to that
 * profile once they've created an account or signed in. (Profiles are only
 * for signed-in members, so the inviter isn't named here.)
 */
export default function InviteScreen() {
  const { uid } = useLocalSearchParams<{ uid: string }>();
  const { user, initializing } = useAuth();
  const router = useRouter();
  // First, so the pre-rendered page (made without a real link) and the first
  // render in the browser match.
  if (initializing) return <LoadingState />;
  if (!isUserId(uid)) {
    return (
      <ScrollScreen narrow testID="invite-screen">
        <EmptyState icon="link-off" title="This invite link isn't complete" message="Ask your friend to send it again." />
      </ScrollScreen>
    );
  }
  if (user) return <Redirect href={{ pathname: "/user/[uid]", params: { uid } }} />;

  const redirect = `/user/${uid}`;
  return (
    <ScrollScreen narrow testID="invite-screen">
      <View style={{ gap: spacing.md }}>
        <PageTitle>Watch with friends on eyelevel</PageTitle>
        <AppText variant="muted">A friend invited you. Create an account to see who and add them as a friend.</AppText>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm }}>
          <Button title="Create account" onPress={() => router.push({ pathname: "/register", params: { redirect } })} testID="invite-register" />
          <Button title="Sign in" variant="secondary" onPress={() => router.push({ pathname: "/login", params: { redirect } })} testID="invite-sign-in" />
        </View>
      </View>
    </ScrollScreen>
  );
}
