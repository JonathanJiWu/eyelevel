import { useRouter } from "expo-router";
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Avatar } from "@/src/components/ui/Avatar";
import { Button } from "@/src/components/ui/Button";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import type { Profile } from "@/src/data/types";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useSocial, type Relationship } from "@/src/context/SocialContext";
import { useTheme } from "@/src/context/ThemeContext";
import { friendlyError } from "@/src/lib/errors";

/**
 * Relationship-aware action buttons (add / cancel / accept / decline / remove).
 * On a person's own page Add friend and Accept are the Main; `inRow` (a list of
 * people: search results, waiting requests, people nearby) makes them
 * Secondary, so a list of several has no filled buttons.
 */
export function RelationshipActions({ uid, name, inRow = false }: { uid: string; name: string; inRow?: boolean }) {
  const social = useSocial();
  const { toast, confirm } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const relation: Relationship = social.relationship(uid);
  const main = inRow ? "secondary" : "main";

  const run = async (key: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(key);
    try {
      await fn();
      toast(success);
    } catch (error) {
      toast(friendlyError(error, error instanceof Error && error.name === "FriendError" ? error.message : "That didn't work. Please try again."), {
        type: "error",
      });
    } finally {
      setBusy(null);
    }
  };

  switch (relation) {
    case "self":
      return null;
    case "friend":
      return (
        <Button
          title="Friends"
          icon="check"
          variant="secondary"
          loading={busy === "remove"}
          testID={`remove-friend-${uid}`}
          onPress={async () => {
            const ok = await confirm({
              title: `Remove ${name}?`,
              message: "You'll stop seeing each other's shared watchlists. You can add each other again later.",
              confirmLabel: "Remove friend",
              destructive: true,
            });
            if (ok) await run("remove", () => social.removeFriend(uid), `Removed ${name} from your friends`);
          }}
        />
      );
    case "incoming":
      return (
        <View style={styles.actions}>
          <Button
            title="Accept"
            variant={main}
            loading={busy === "accept"}
            testID={`accept-${uid}`}
            onPress={() => run("accept", () => social.acceptRequest(uid), `You and ${name} are now friends`)}
          />
          <Button
            title="Decline"
            variant="secondary"
            loading={busy === "decline"}
            testID={`decline-${uid}`}
            onPress={() => run("decline", () => social.declineRequest(uid), "Request declined")}
          />
        </View>
      );
    case "outgoing":
      return (
        <Button
          title="Cancel request"
          variant="secondary"
          loading={busy === "cancel"}
          testID={`cancel-${uid}`}
          onPress={() => run("cancel", () => social.cancelRequest(uid), "Request cancelled")}
        />
      );
    default:
      return (
        <Button
          title="Add friend"
          icon="person-add"
          variant={main}
          loading={busy === "add"}
          testID={`add-friend-${uid}`}
          onPress={() =>
            run(
              "add",
              async () => {
                const result = await social.sendRequest(uid);
                if (result === "accepted") throw Object.assign(new Error(`You and ${name} are now friends`), { name: "Accepted" });
              },
              `Friend request sent to ${name}`,
            ).catch(() => undefined)
          }
        />
      );
  }
}

export function UserRow({ profile, subtitle, right }: { profile: Profile; subtitle?: string; right?: React.ReactNode }) {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <View style={[styles.row, { borderBottomColor: colors.border }]} testID={`user-row-${profile.username}`}>
      <LinkPressable
        href={`/user/${encodeURIComponent(profile.uid)}`}
        accessibilityLabel={`${profile.displayName}, @${profile.username}`}
        onPress={() => router.push({ pathname: "/user/[uid]", params: { uid: profile.uid } })}
        style={styles.identity}
      >
        <Avatar name={profile.displayName} color={profile.avatarColor} size={44} />
        <View style={{ flex: 1 }}>
          <AppText variant="subtitle" numberOfLines={1}>
            {profile.displayName}
          </AppText>
          <AppText variant="caption" numberOfLines={1}>
            @{profile.username}
            {subtitle ? ` · ${subtitle}` : ""}
          </AppText>
        </View>
      </LinkPressable>
      {right ?? <RelationshipActions uid={profile.uid} name={profile.displayName} inRow />}
    </View>
  );
}

const styles = StyleSheet.create({
  // A person is a row, not a box: a hairline under it, so a list of them can sit in a card or on the page.
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, flexWrap: "wrap" },
  identity: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1, minWidth: 180 },
  // Accept (48 on a person's page) and Decline (44) on one centre line.
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
});
