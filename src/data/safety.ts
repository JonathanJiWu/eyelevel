/**
 * Blocks and reports.
 *
 * Invariants (also enforced server-side by firestore.rules):
 *  - a block can't exist alongside a friendship or a friend request between
 *    the two, so the block is written in one batch that ends both;
 *  - a block is never changed, only created or removed;
 *  - a report holds a copy of the reported text, which the rules check against
 *    the real content, so the text is passed through exactly as stored.
 */
import {
  addDoc,
  collectionGroup,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from "@/src/lib/firestore";
import type { Firestore, FirestoreError, Unsubscribe } from "firebase/firestore";
import { sanitizeMultiline } from "@/src/lib/validation";
import { refs, toReport } from "./refs";
import { pairId, REPORT_LIMITS, requestId, type Report, type ReportKind, type ReportReason } from "./types";

type OnError = (error: FirestoreError) => void;

export const OPEN_REPORTS_LIMIT = 50;

/** Their comments on the diary entries of `me` go too, in batches. */
async function deleteCommentsBy(db: Firestore, me: string, other: string) {
  const found = await getDocs(query(collectionGroup(db, "comments"), where("entryOwner", "==", me), where("author", "==", other)));
  const comments = found.docs.map((d) => d.ref);
  for (let i = 0; i < comments.length; i += 400) {
    const batch = writeBatch(db);
    for (const ref of comments.slice(i, i + 400)) batch.delete(ref);
    await batch.commit();
  }
}

/**
 * Block someone: ends any friendship and friend requests between you, and
 * deletes their comments on your entries. The rules want the block and the
 * end of the friendship and requests in one write; blocking a stranger just
 * deletes what isn't there.
 */
export async function blockPerson(db: Firestore, me: string, other: string): Promise<void> {
  // Their comments go first, so if that fails nothing is blocked yet and
  // blocking can simply be tried again...
  await deleteCommentsBy(db, me, other);
  // A block can't be written twice (a double tap, a second device), and
  // nothing can be friends with someone blocked: then the clean-up was all.
  const existing = await getDoc(refs.blocked(db, me, other));
  if (existing.exists()) return;
  const batch = writeBatch(db);
  batch.set(refs.blocked(db, me, other), { createdAt: serverTimestamp() });
  batch.delete(refs.friendship(db, pairId(me, other)));
  batch.delete(refs.friendRequest(db, requestId(me, other)));
  batch.delete(refs.friendRequest(db, requestId(other, me)));
  await batch.commit();
  // ...and again once they can't comment any more, for any posted meanwhile.
  await deleteCommentsBy(db, me, other);
}

/** Unblock. They don't become friends again. */
export async function unblockPerson(db: Firestore, me: string, other: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(refs.blocked(db, me, other));
  await batch.commit();
}

export function subscribeBlocked(db: Firestore, me: string, onChange: (uids: string[]) => void, onError: OnError): Unsubscribe {
  return onSnapshot(refs.blockedList(db, me), (snap) => onChange(snap.docs.map((d) => d.id)), onError);
}

export interface ReportInput {
  reporter: string;
  kind: ReportKind;
  subject: string;
  path: string | null;
  text: string;
  reason: ReportReason;
  note?: string;
}

/** Report a comment, a review or a person. `text` is the content exactly as stored. */
export async function reportContent(db: Firestore, input: ReportInput): Promise<void> {
  const note = sanitizeMultiline(input.note ?? "", REPORT_LIMITS.note);
  await addDoc(refs.reports(db), {
    reporter: input.reporter,
    kind: input.kind,
    subject: input.subject,
    path: input.path,
    text: input.text,
    reason: input.reason,
    ...(note ? { note } : {}),
    createdAt: serverTimestamp(),
    status: "open",
  });
}

/** The open reports, newest first (editors only). */
export function subscribeOpenReports(db: Firestore, onChange: (reports: Report[]) => void, onError: OnError): Unsubscribe {
  return onSnapshot(
    query(refs.reports(db), where("status", "==", "open"), orderBy("createdAt", "desc"), limit(OPEN_REPORTS_LIMIT)),
    (snap) => onChange(snap.docs.map(toReport).filter((r): r is Report => r !== null)),
    onError,
  );
}

const handled = (editor: string) => ({ status: "handled", handledBy: editor, handledAt: serverTimestamp() });

export async function markReportHandled(db: Firestore, reportId: string, editor: string): Promise<void> {
  const batch = writeBatch(db);
  batch.update(refs.report(db, reportId), handled(editor));
  await batch.commit();
}

/** An editor removes the reported comment and marks the report handled, in one write (fine if the comment is already gone). */
export async function deleteReportedComment(db: Firestore, report: Report, editor: string): Promise<void> {
  const parts = report.path?.split("/") ?? [];
  const isComment = report.kind === "comment" && parts.length === 6 && parts[0] === "users" && parts[2] === "diary" && parts[4] === "comments";
  if (!isComment) throw new Error("This report isn't about a comment.");
  const batch = writeBatch(db);
  batch.delete(refs.comment(db, parts[1], parts[3], parts[5]));
  batch.update(refs.report(db, report.id), handled(editor));
  await batch.commit();
}
