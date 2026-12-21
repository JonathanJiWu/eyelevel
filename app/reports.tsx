/**
 * The editors' Reports screen: open reports, newest first, with the reported
 * text, who reported whom, and the two ways to act on one.
 */
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { userHref } from "@/src/components/diary/EntryViews";
import { EditorGate } from "@/src/components/editorial/EditorGate";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Card, ScrollScreen } from "@/src/components/ui/Layout";
import { TextLink } from "@/src/components/ui/LinkPressable";
import { EmptyState, ErrorState, LoadingState } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useTheme } from "@/src/context/ThemeContext";
import { deleteReportedComment, markReportHandled } from "@/src/data/safety";
import { REPORT_REASON_LABELS, type Profile, type Report } from "@/src/data/types";
import { useProfiles } from "@/src/hooks/useProfiles";
import { useOpenReports } from "@/src/hooks/useReports";
import { friendlyError } from "@/src/lib/errors";
import { getFirebase } from "@/src/lib/firebase";
import { radius, spacing } from "@/src/theme/colors";

const KIND_LABELS: Record<Report["kind"], string> = { comment: "Comment", review: "Review", person: "Person" };

export default function ReportsScreen() {
  return (
    <EditorGate>
      <ScrollScreen narrow>
        <Reports />
      </ScrollScreen>
    </EditorGate>
  );
}

function Reports() {
  const { reports, loading, error } = useOpenReports();
  const profiles = useProfiles(reports.flatMap((r) => [r.reporter, r.subject]));
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <View style={{ gap: spacing.md, paddingVertical: spacing.md }}>
      <AppText variant="display" accessibilityRole="header" style={{ fontSize: 32, lineHeight: 38 }}>
        Reports
      </AppText>
      {loading ? (
        <LoadingState label="Loading the reports…" />
      ) : error ? (
        <ErrorState message={error} />
      ) : reports.length === 0 ? (
        <EmptyState icon="check" title="No open reports" message="Nothing needs a look right now." testID="reports-empty" />
      ) : (
        reports.map((report) => <ReportCard key={report.id} report={report} profiles={profiles} busy={busy} setBusy={setBusy} />)
      )}
    </View>
  );
}

/** "@username" linking to the profile, or a neutral label when the account is gone (or still loading). */
function Person({ uid, profile }: { uid: string; profile: Profile | null | undefined }) {
  const router = useRouter();
  if (profile === undefined) return <AppText variant="label">…</AppText>;
  if (!profile) return <AppText variant="label">a deleted account</AppText>;
  return (
    <AppText variant="label">
      <TextLink href={userHref(uid)} onPress={() => router.push({ pathname: "/user/[uid]", params: { uid } })} accessibilityLabel={`@${profile.username}`}>
        @{profile.username}
      </TextLink>
    </AppText>
  );
}

function ReportCard({
  report,
  profiles,
  busy,
  setBusy,
}: {
  report: Report;
  profiles: Record<string, Profile | null>;
  busy: string | null;
  setBusy: (id: string | null) => void;
}) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const { toast } = useFeedback();
  const acting = busy === report.id;
  const when = report.createdAt ? report.createdAt.toDate().toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";

  const act = async (run: (editor: string) => Promise<void>, done: string) => {
    if (!user || busy) return;
    setBusy(report.id);
    try {
      await run(user.uid);
      toast(done);
    } catch (e) {
      toast(friendlyError(e, "Couldn't update this report."), { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card testID={`report-${report.id}`}>
      <View style={styles.head}>
        <AppText variant="eyebrow" color={colors.primary}>
          {KIND_LABELS[report.kind]} · {REPORT_REASON_LABELS[report.reason]}
        </AppText>
        {when ? <AppText variant="caption">{when}</AppText> : null}
      </View>
      <AppText variant="muted" style={{ marginTop: spacing.xs }} testID="report-who">
        <Person uid={report.reporter} profile={profiles[report.reporter]} /> reported <Person uid={report.subject} profile={profiles[report.subject]} />
      </AppText>
      {report.text ? (
        <View style={[styles.quote, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
          <AppText selectable>{report.text}</AppText>
        </View>
      ) : null}
      {report.note ? (
        <AppText variant="muted" style={{ marginTop: spacing.sm }}>
          Note: {report.note}
        </AppText>
      ) : null}
      <View style={styles.actions}>
        {report.kind === "comment" ? (
          <Button
            title="Delete comment"
            icon="delete-forever"
            variant="outline"
            size="sm"
            loading={acting}
            disabled={Boolean(busy)}
            onPress={() => act((editor) => deleteReportedComment(getFirebase().db, report, editor), "Comment deleted")}
            testID="report-delete-comment"
          />
        ) : null}
        <Button
          title="Mark handled"
          icon="check"
          variant="secondary"
          size="sm"
          disabled={Boolean(busy)}
          onPress={() => act((editor) => markReportHandled(getFirebase().db, report.id, editor), "Marked handled")}
          testID="report-handled"
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: spacing.sm, flexWrap: "wrap" },
  quote: { marginTop: spacing.sm, padding: spacing.md, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  actions: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap", marginTop: spacing.md },
});
