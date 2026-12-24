/**
 * Reporting a comment, a friend's review or a person: a reason, an optional
 * note, and "Block them too". A report holds a copy of the content exactly as
 * stored, which the rules compare with the real thing: they refuse it when the
 * content changed or went (or the reporter can no longer see it) after the
 * screen showed it.
 */
import React, { useRef, useState } from "react";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Chip, ChipRow } from "@/src/components/ui/Chip";
import { ToggleRow } from "@/src/components/ui/Layout";
import { Sheet } from "@/src/components/ui/Sheet";
import { Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useSocial } from "@/src/context/SocialContext";
import { reportContent } from "@/src/data/safety";
import {
  REPORT_LIMITS,
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  type DiaryComment,
  type DiaryEntry,
  type Profile,
  type ReportKind,
  type ReportReason,
} from "@/src/data/types";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { getFirebase } from "@/src/lib/firebase";
import { BLOCK_EXPLAINED } from "./useBlockPerson";

/** What's reported, and whose it is. `text` is the comment or review exactly as stored; empty for a person. */
export type ReportTarget = { kind: ReportKind; subject: string; subjectName: string; path: string | null; text: string };

/** A comment on a diary entry (its path is under the entry's owner, whoever wrote it). */
export function commentTarget(entry: Pick<DiaryEntry, "uid" | "id">, comment: DiaryComment, authorName: string): ReportTarget {
  return { kind: "comment", subject: comment.author, subjectName: authorName, path: `users/${entry.uid}/diary/${entry.id}/comments/${comment.id}`, text: comment.text };
}

/** A friend's review: the whole review, on their entry. */
export function reviewTarget(entry: Pick<DiaryEntry, "uid" | "id" | "review">, ownerName: string): ReportTarget {
  return { kind: "review", subject: entry.uid, subjectName: ownerName, path: `users/${entry.uid}/diary/${entry.id}`, text: entry.review };
}

export function personTarget(profile: Pick<Profile, "uid" | "displayName">): ReportTarget {
  return { kind: "person", subject: profile.uid, subjectName: profile.displayName, path: null, text: "" };
}

const REFUSED = "We couldn't send this: it may have been changed or deleted.";

function title({ kind, subjectName }: ReportTarget) {
  if (kind === "comment") return `Report ${subjectName}'s comment`;
  if (kind === "review") return `Report ${subjectName}'s review`;
  return `Report ${subjectName}`;
}

/** Open while there's a target; each opening starts afresh. */
export function ReportSheet({ target, onClose }: { target: ReportTarget | null; onClose: () => void }) {
  return target ? <ReportForm target={target} onClose={onClose} /> : null;
}

function ReportForm({ target, onClose }: { target: ReportTarget; onClose: () => void }) {
  const { user } = useAuth();
  const social = useSocial();
  const { toast } = useFeedback();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Ignores a second tap before the button shows it's busy: one report, one block.
  const inFlight = useRef(false);
  const canBlock = !social.isBlocked(target.subject);

  const send = async () => {
    if (!user || !reason || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError(null);
    try {
      const { kind, subject, path, text } = target;
      await reportContent(getFirebase().db, { reporter: user.uid, kind, subject, path, text, reason, note });
    } catch (e) {
      setError(errorCode(e) === "permission-denied" ? REFUSED : friendlyError(e, "We couldn't send this. Please try again."));
      inFlight.current = false;
      setSending(false);
      return;
    }
    // Ticking "Block them too" was the go-ahead: no second confirmation.
    let blockError: string | null = null;
    if (alsoBlock && canBlock) {
      try {
        await social.block(target.subject);
      } catch (e) {
        blockError = friendlyError(e, `We couldn't block ${target.subjectName}. Please try again.`);
      }
    }
    toast("Thanks for telling us. We'll take a look.");
    if (blockError) toast(blockError, { type: "error" });
    onClose();
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title={title(target)}
      testID="report-sheet"
      footer={
        <>
          <Button title="Cancel" variant="secondary" onPress={onClose} />
          <Button title="Send" onPress={send} loading={sending} disabled={!reason} testID="report-send" />
        </>
      }
    >
      <AppText variant="label">What&apos;s wrong?</AppText>
      <ChipRow>
        {REPORT_REASONS.map((r) => (
          <Chip key={r} label={REPORT_REASON_LABELS[r]} selected={reason === r} onPress={() => setReason(r)} testID={`report-reason-${r}`} />
        ))}
      </ChipRow>
      <TextField
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        placeholder="Anything else we should know?"
        multiline
        maxLength={REPORT_LIMITS.note}
        testID="report-note"
      />
      {canBlock ? <ToggleRow label="Block them too" description={BLOCK_EXPLAINED} value={alsoBlock} onValueChange={setAlsoBlock} testID="report-block" /> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </Sheet>
  );
}
