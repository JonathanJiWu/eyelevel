/**
 * The Discover programme, live: the published one (for everyone) and the
 * draft (for editors), and starting a draft.
 */
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { useFeedback } from "@/src/context/FeedbackContext";
import { EditorialError } from "@/src/data/editorial";
import { createProgrammeDraft, subscribeProgramme, subscribeProgrammeDraft } from "@/src/data/programme";
import type { Programme } from "@/src/data/types";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { canUseFirebase, loadFirebase, withFirebase } from "@/src/lib/firebase";
import { defaultProgramme, programmeContent } from "@/src/lib/programme";
import { useCurated } from "./useCurated";

export interface PublishedProgramme {
  /** False until the database has answered (or couldn't). */
  ready: boolean;
  /** Null when no programme is published: Discover shows the built-in one. */
  programme: Programme | null;
}

// The last programme seen (undefined: none yet), so screens mounted later show
// it at once. Only filled in after hydration, so the first render still
// matches the static HTML.
let lastProgramme: Programme | null | undefined;

/**
 * How long Discover holds the programme's place. If the database hasn't
 * answered by then, the built-in programme shows until the published one
 * arrives.
 */
const WAIT_MS = 4000;

export function usePublishedProgramme(): PublishedProgramme {
  const [state, setState] = useState<PublishedProgramme>(() =>
    lastProgramme === undefined ? { ready: false, programme: null } : { ready: true, programme: lastProgramme },
  );
  useEffect(() => {
    if (!canUseFirebase()) {
      setState({ ready: true, programme: null });
      return;
    }
    const timer = setTimeout(() => setState((current) => (current.ready ? current : { ready: true, programme: null })), WAIT_MS);
    const onError = (e: unknown) => {
      // Until the database rules that include the programme are published,
      // reading it is refused: Discover keeps its built-in programme.
      const refused = errorCode(e) === "permission-denied";
      setState({ ready: true, programme: refused ? null : (lastProgramme ?? null) });
    };
    const stop = withFirebase(
      ({ db }) =>
        subscribeProgramme(
          db,
          (programme) => {
            lastProgramme = programme;
            setState({ ready: true, programme });
          },
          onError,
        ),
      onError,
    );
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);
  return state;
}

export interface ProgrammeDraft {
  ready: boolean;
  draft: Programme | null;
  error: string | null;
  /** The database rules don't include the programme yet. */
  missingRules: boolean;
}

/** The programme draft (only call for editors). */
export function useProgrammeDraft(enabled: boolean): ProgrammeDraft {
  const [state, setState] = useState<ProgrammeDraft>({ ready: false, draft: null, error: null, missingRules: false });
  useEffect(() => {
    if (!enabled || !canUseFirebase()) return;
    return withFirebase(({ db }) =>
      subscribeProgrammeDraft(
        db,
        (draft) => setState({ ready: true, draft, error: null, missingRules: false }),
        (e) => {
          const refused = errorCode(e) === "permission-denied";
          setState({
            ready: true,
            draft: null,
            error: refused ? "The database rules don’t include the Discover programme yet." : friendlyError(e, "Couldn't load the programme."),
            missingRules: refused,
          });
        },
      ),
    );
  }, [enabled]);
  return state;
}

/**
 * Starts the programme draft from what Discover shows now (the published
 * programme, or else the built-in heading and lenses) and, with `open`, goes
 * to the programme editor. Nothing changes on Discover until it's published.
 */
export function useStartProgramme() {
  const router = useRouter();
  const { toast } = useFeedback();
  const curated = useCurated();
  const published = usePublishedProgramme();
  const [busy, setBusy] = useState(false);
  const { programme } = published;
  // Without the built-in lenses (still loading, or the request failed) a new
  // draft would start with none, so wait for them.
  const ready = published.ready && (programme !== null || curated.lenses.length > 0);
  const { lenses } = curated;
  const start = useCallback(
    async ({ open }: { open: boolean }) => {
      setBusy(true);
      try {
        const { db } = await loadFirebase();
        await createProgrammeDraft(db, programme ? programmeContent(programme) : defaultProgramme(lenses));
      } catch (e) {
        // An EditorialError means there is a draft already (another tab started it): open that.
        if (!(e instanceof EditorialError)) {
          toast(friendlyError(e, "Couldn't start the programme."), { type: "error" });
          setBusy(false);
          return;
        }
      }
      setBusy(false);
      if (open) router.push("/editor/programme");
    },
    [programme, lenses, router, toast],
  );
  return { start, busy, ready };
}
