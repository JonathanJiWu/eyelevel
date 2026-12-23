/**
 * Send a list or collection by link: a note if you like, then the link with
 * its share panel. The form only exists while the sheet is open, so each
 * opening starts fresh.
 */
import React, { useMemo, useState } from "react";
import { View } from "react-native";
import { ShareLinkPanel } from "@/src/components/share/ShareLinkPanel";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Sheet } from "@/src/components/ui/Sheet";
import { Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { useAuth } from "@/src/context/AuthContext";
import { createSend, SendsOffError } from "@/src/data/sends";
import type { ListSummary } from "@/src/context/LibraryContext";
import { LIMITS, type LibraryEntry } from "@/src/data/types";
import { friendlyError } from "@/src/lib/errors";
import { loadFirebase } from "@/src/lib/firebase";
import { pickLink, sendFilms, sendSizeNote } from "@/src/lib/sends";
import { spacing } from "@/src/theme/colors";

interface SendSheetProps {
  visible: boolean;
  list: ListSummary;
  entries: LibraryEntry[];
  onClose: () => void;
}

export function SendSheet(props: SendSheetProps) {
  return props.visible ? <SendForm {...props} /> : null;
}

/** What the sheet says when sending fails. */
function sendError(e: unknown): string {
  return e instanceof SendsOffError ? "Sending lists is coming soon" : friendlyError(e, "We couldn't send this list.");
}

function SendForm({ list, entries, onClose }: SendSheetProps) {
  const { user, profile } = useAuth();
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const { films, total } = useMemo(() => sendFilms(entries), [entries]);
  const sizeNote = sendSizeNote(total);
  const senderName = profile?.displayName ?? "";
  const kind = list.collection ? "collection" : "list";

  const create = async () => {
    if (!user) return;
    setSending(true);
    setError(null);
    try {
      const { db } = await loadFirebase();
      setCode(await createSend(db, user.uid, { senderName, title: list.name, note, films, from: { kind, listId: list.id } }));
    } catch (e) {
      setError(sendError(e));
    } finally {
      setSending(false);
    }
  };

  const url = code ? pickLink(code) : null;
  return (
    <Sheet
      visible
      onClose={onClose}
      title={url ? "Your link" : `Send this ${kind}`}
      testID="send-sheet"
      footer={
        url ? (
          <Button title="Done" onPress={onClose} testID="send-done" />
        ) : (
          <>
            <Button title="Cancel" variant="outline" onPress={onClose} />
            <Button title="Send" icon="send" onPress={create} loading={sending} disabled={!films.length} testID="send-create" />
          </>
        )
      }
    >
      {url ? (
        <View style={{ gap: spacing.md }}>
          <AppText variant="muted">
            Anyone with this link can go through “{list.name}”, keeping or skipping each film. Each person who finishes gets a collection with you.
          </AppText>
          <AppText selectable testID="send-link">
            {url}
          </AppText>
          <ShareLinkPanel url={url} message={`${senderName} sent you “${list.name}” on eyelevel: pick the films you want to watch. ${url}`} title="A list from eyelevel" qrSize={160} />
        </View>
      ) : (
        <>
          <AppText variant="muted">
            Sends {films.length} film{films.length === 1 ? "" : "s"} from “{list.name}” as they are now. Whoever opens the link keeps or skips each film.
          </AppText>
          {sizeNote ? (
            <Notice tone="info" testID="send-size-note">
              {sizeNote}
            </Notice>
          ) : null}
          <TextField
            label="A note (optional)"
            value={note}
            onChangeText={(t) => {
              setNote(t);
              setError(null);
            }}
            placeholder="e.g. Friday night, pick what you'd watch"
            maxLength={LIMITS.sendNote}
            testID="send-note"
          />
          {error ? <Notice tone="danger">{error}</Notice> : null}
        </>
      )}
    </Sheet>
  );
}
