/** The open reports, live, for editors (the query is limited to the 50 newest). */
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { subscribeOpenReports } from "@/src/data/safety";
import type { Report } from "@/src/data/types";
import { friendlyError } from "@/src/lib/errors";
import { canUseFirebase, withFirebase } from "@/src/lib/firebase";
import { useEditorStatus } from "./useEditorial";

export function useOpenReports(): { reports: Report[]; loading: boolean; error: string | null } {
  const { status } = useEditorStatus();
  const enabled = status === "editor";
  const [state, setState] = useState<{ reports: Report[]; ready: boolean; error: string | null }>({ reports: [], ready: false, error: null });
  // A refused listener stops (before the rules with reports are published,
  // say): coming back to the screen listens again.
  const [attempt, setAttempt] = useState(0);
  const stopped = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (stopped.current) setAttempt((n) => n + 1);
    }, []),
  );
  useEffect(() => {
    if (!enabled || !canUseFirebase()) return;
    stopped.current = false;
    return withFirebase(({ db }) =>
      subscribeOpenReports(
        db,
        (reports) => setState({ reports, ready: true, error: null }),
        (e) => {
          stopped.current = true;
          setState({ reports: [], ready: true, error: friendlyError(e, "Couldn't load the reports.") });
        },
      ),
    );
  }, [enabled, attempt]);
  return { reports: state.reports, loading: enabled && !state.ready, error: state.error };
}
