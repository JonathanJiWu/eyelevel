/** The open reports, live, for editors (the query is limited to the 50 newest). */
import { useEffect, useState } from "react";
import { subscribeOpenReports } from "@/src/data/safety";
import type { Report } from "@/src/data/types";
import { friendlyError } from "@/src/lib/errors";
import { canUseFirebase, withFirebase } from "@/src/lib/firebase";
import { useEditorStatus } from "./useEditorial";

export function useOpenReports(): { reports: Report[]; loading: boolean; error: string | null } {
  const { status } = useEditorStatus();
  const enabled = status === "editor";
  const [state, setState] = useState<{ reports: Report[]; ready: boolean; error: string | null }>({ reports: [], ready: false, error: null });
  useEffect(() => {
    if (!enabled || !canUseFirebase()) return;
    return withFirebase(({ db }) =>
      subscribeOpenReports(
        db,
        (reports) => setState({ reports, ready: true, error: null }),
        (e) => setState({ reports: [], ready: true, error: friendlyError(e, "Couldn't load the reports.") }),
      ),
    );
  }, [enabled]);
  return { reports: state.reports, loading: enabled && !state.ready, error: state.error };
}
