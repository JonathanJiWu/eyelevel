/**
 * A send as its sender sees it: who has started and finished going through
 * it, how many films each kept and your collection with each, Remove for
 * anyone, Stop sharing, and the link's share panel while it's open to new
 * people.
 */
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ShareLinkPanel } from "@/src/components/share/ShareLinkPanel";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { PageTitle, RowCard } from "@/src/components/ui/Layout";
import { TextLink } from "@/src/components/ui/LinkPressable";
import { Notice } from "@/src/components/ui/States";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useNow } from "@/src/hooks/useNow";
import { removePick, stopSend, subscribeSendPicks } from "@/src/data/sends";
import type { Send, SendPick } from "@/src/data/types";
import { friendlyError } from "@/src/lib/errors";
import { getFirebase, withFirebase } from "@/src/lib/firebase";
import { pickLink, sendState } from "@/src/lib/sends";
import { spacing } from "@/src/theme/colors";

/** The people going through a send, live (null until they've loaded, or when they can't be read). */
export function useSendPicks(send: Send): SendPick[] | null {
  const [picks, setPicks] = useState<SendPick[] | null>(null);
  useEffect(
    () =>
      withFirebase(
        ({ db }) => subscribeSendPicks(db, send.code, send.createdBy, setPicks, () => setPicks(null)),
        () => setPicks(null),
      ),
    [send.code, send.createdBy],
  );
  return picks;
}

/** "3 started · 1 finished". */
export const peopleCounts = (picks: SendPick[] | null, send: Send) =>
  `${picks ? picks.length : send.pickerCount} started · ${picks ? picks.filter((p) => p.done).length : 0} finished`;

export const keptText = (kept: number) => (kept === 0 ? "kept nothing" : `kept ${kept} film${kept === 1 ? "" : "s"}`);

/**
 * Stops sharing, once asked (it can't be undone), saying so on failure (the
 * send's own live listener shows the result).
 */
export function useStopSharing(send: Send) {
  const { toast, confirm } = useFeedback();
  const [stopping, setStopping] = useState(false);
  const stop = async () => {
    const ok = await confirm({
      title: "Stop sharing?",
      message: "New people can't start going through it. Anyone already going through it can still finish.",
      confirmLabel: "Stop sharing",
      destructive: true,
    });
    if (!ok) return;
    setStopping(true);
    try {
      await stopSend(getFirebase().db, send.code);
    } catch (e) {
      toast(friendlyError(e, "We couldn't stop sharing."), { type: "error" });
    } finally {
      setStopping(false);
    }
  };
  return { stop, stopping };
}

export function SendStatus({ send }: { send: Send }) {
  const router = useRouter();
  const { toast, confirm } = useFeedback();
  const library = useLibrary();
  const picks = useSendPicks(send);
  const now = useNow();
  const { stop, stopping } = useStopSharing(send);
  const state = sendState(send, new Date(now));
  const url = pickLink(send.code);

  const remove = async (pick: SendPick) => {
    const ok = await confirm({
      title: `Remove ${pick.name}?`,
      message: "Their picks are deleted and they can't start or carry on with this link again.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!ok) return;
    try {
      await removePick(getFirebase().db, send.code, send.createdBy, pick.uid);
      toast(`${pick.name} is removed`);
    } catch (e) {
      toast(friendlyError(e, "We couldn't remove them."), { type: "error" });
    }
  };

  return (
    <View style={{ gap: spacing.lg }} testID="send-status">
      <View style={{ gap: 4 }}>
        <PageTitle>{send.title}</PageTitle>
        <AppText variant="muted" testID="send-counts">
          {peopleCounts(picks, send)}
        </AppText>
        {send.note ? <AppText>“{send.note}”</AppText> : null}
      </View>

      {picks && picks.length === 0 ? <AppText variant="muted">Nobody has started yet.</AppText> : null}
      {picks?.length ? (
        <RowCard testID="send-people">
          {picks.map((pick) => {
            // Your collection with them, once your app has made it (known by their picks' token).
            const collection = pick.done && pick.kept.length ? library.lists.find((l) => l.id === pick.token || l.collection?.source === pick.token) : undefined;
            return (
              <View key={pick.uid} style={styles.person} testID={`send-person-${pick.uid}`}>
                <View style={styles.personText}>
                  <AppText variant="subtitle">{pick.name}</AppText>
                  <AppText variant="caption">
                    {pick.done ? "Finished" : "Still going"} · {keptText(pick.kept.length)}
                  </AppText>
                  {collection ? (
                    <AppText variant="caption">
                      {"Your collection: "}
                      <TextLink
                        href={`/list/${collection.id}`}
                        onPress={() => router.push({ pathname: "/list/[id]", params: { id: collection.id } })}
                        testID={`send-collection-${pick.uid}`}
                      >
                        {collection.name}
                      </TextLink>
                    </AppText>
                  ) : null}
                </View>
                <Button title="Remove" variant="quiet" tone="danger" onPress={() => remove(pick)} testID={`send-remove-${pick.uid}`} />
              </View>
            );
          })}
        </RowCard>
      ) : null}

      {state === "open" ? (
        <>
          <ShareLinkPanel url={url} message={`${send.senderName} sent you “${send.title}” on eyelevel: pick the films you want to watch. ${url}`} title="A list from eyelevel" />
          <Button title="Stop sharing" variant="secondary" onPress={stop} loading={stopping} testID="send-stop" style={{ alignSelf: "flex-start" }} />
        </>
      ) : (
        <Notice tone="info">
          {state === "stopped" ? "Sharing is stopped. People who already started can still finish." : state === "full" ? "50 people have started, so the link is closed to new people." : "This link has expired for new people."}
        </Notice>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  person: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 56, paddingVertical: spacing.md },
  personText: { flex: 1, gap: spacing.xs },
});
