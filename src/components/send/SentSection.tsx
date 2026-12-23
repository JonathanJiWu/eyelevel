/** A list's "Sent" section: its sends, each with when it was sent, who started and finished, Stop sharing, and a way to open it. */
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { keptText, peopleCounts, useSendPicks, useStopSharing } from "@/src/components/send/SendStatus";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import MaterialIcons from "@/src/components/ui/icons";
import { RowCard, SectionHeader } from "@/src/components/ui/Layout";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { useTheme } from "@/src/context/ThemeContext";
import { useAuth } from "@/src/context/AuthContext";
import { subscribeMySends } from "@/src/data/sends";
import type { Send } from "@/src/data/types";
import { withFirebase } from "@/src/lib/firebase";
import { sendState } from "@/src/lib/sends";
import { useNow } from "@/src/hooks/useNow";
import { spacing } from "@/src/theme/colors";

/** The sends made from this list or collection, newest first (for its page: the Sent section, and what deleting it stops). */
export function useSentFrom(listId: string): Send[] {
  const { user } = useAuth();
  const uid = user?.uid;
  const [sends, setSends] = useState<Send[]>([]);
  useEffect(() => {
    if (!uid) return;
    // Sends can't be read where the rules aren't published: no section then.
    return withFirebase(
      ({ db }) => subscribeMySends(db, uid, setSends, () => setSends([])),
      () => setSends([]),
    );
  }, [uid]);
  return sends.filter((s) => s.from.listId === listId);
}

/** A list's sends (useSentFrom): one card with a row for each, who started and finished, and Stop sharing. */
export function SentSection({ sends }: { sends: Send[] }) {
  if (!sends.length) return null;
  return (
    <View testID="list-sends">
      <SectionHeader title="Sent" />
      <RowCard testID="list-sends-card">
        {sends.map((send) => (
          <SentRow key={send.code} send={send} />
        ))}
      </RowCard>
    </View>
  );
}

const STATE_LABEL = { open: "Open", stopped: "Stopped", expired: "Expired", full: "Full" } as const;

/** A send: the row opens its page, and Stop sharing, while it's open, is at its end. */
function SentRow({ send }: { send: Send }) {
  const router = useRouter();
  const { colors } = useTheme();
  const picks = useSendPicks(send);
  const { stop, stopping } = useStopSharing(send);
  const now = useNow();
  const state = sendState(send, new Date(now));
  const finished = picks?.filter((p) => p.done) ?? [];
  // (Being written, it has no time from the server yet: it's today.)
  const sentOn = (send.createdAt?.toDate() ?? new Date(now)).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  return (
    <View style={styles.row} testID={`list-send-${send.code}`}>
      <LinkPressable
        href={`/pick/${send.code}`}
        accessibilityLabel={`Open the link to “${send.title}”`}
        onPress={() => router.push({ pathname: "/pick/[code]", params: { code: send.code } })}
        style={styles.link}
      >
        <View style={styles.text}>
          <AppText variant="subtitle">
            {STATE_LABEL[state]} · {send.filmCount} film{send.filmCount === 1 ? "" : "s"}
          </AppText>
          <AppText variant="caption">{`Sent ${sentOn} · ${peopleCounts(picks, send)}`}</AppText>
          {finished.length ? <AppText variant="caption">{finished.map((p) => `${p.name} ${keptText(p.kept.length)}`).join(" · ")}</AppText> : null}
        </View>
        <MaterialIcons name="chevron-right" size={22} color={colors.textMuted} />
      </LinkPressable>
      {state === "open" ? <Button title="Stop sharing" variant="secondary" onPress={stop} loading={stopping} testID={`list-send-stop-${send.code}`} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.sm, paddingVertical: spacing.sm },
  link: { flex: 1, minWidth: 200, minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing.md },
  text: { flex: 1, gap: spacing.xs },
});
